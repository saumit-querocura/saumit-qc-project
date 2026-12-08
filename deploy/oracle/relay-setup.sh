#!/bin/bash
# First-start setup of Agram's call relay (runs once, as root, when Oracle creates the server).
# Filled in by Terraform: only the relay secret, its address and the per-connection cap are substituted.
# (Shell variables here are written $NAME, never with braces, so Terraform leaves them alone.)
set -euxo pipefail
exec > >(tee -a /var/log/agram-relay-setup.log) 2>&1
export DEBIAN_FRONTEND=noninteractive

DOMAIN='${turn_domain}'
MAX_BPS=$(( ${max_kbps} * 125 ))  # coturn counts bytes per second

apt-get update
apt-get install -y coturn certbot iptables-persistent unattended-upgrades curl

# Oracle's Ubuntu images block everything but SSH in the server's own firewall. Open the relay's ports.
for rule in "-p tcp --dport 80" "-p tcp --dport 443" "-p tcp --dport 3478" "-p udp --dport 3478" "-p udp --dport 49152:65535"; do
  iptables -C INPUT $rule -j ACCEPT 2>/dev/null || iptables -I INPUT 1 $rule -j ACCEPT
done
netfilter-persistent save

# ---- relay settings ----------------------------------------------------------------------------------------
install -d -m 750 -o root -g turnserver /etc/agram-relay /etc/agram-relay/certs
umask 027
cat > /etc/agram-relay/base.conf <<EOF
# Agram call relay. Logins are short-lived and made by the Agram server with the shared secret below.
use-auth-secret
static-auth-secret=${turn_secret}
realm=$DOMAIN
server-name=$DOMAIN
fingerprint
listening-port=3478
tls-listening-port=443
min-port=49152
max-port=65535
max-bps=$MAX_BPS
# Per person: enough for an 8-person call over UDP and TCP; in total, well inside 2 Gbit/s
user-quota=24
total-quota=4000
cipher-list="ECDHE+AESGCM:ECDHE+CHACHA20"
stale-nonce=600
no-cli
no-multicast-peers
no-tlsv1
no-tlsv1_1
simple-log
log-file=syslog
# Never relay into private, local or cloud-internal addresses (this server's own network, Oracle's metadata service)
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.0.0.0-192.0.0.255
denied-peer-ip=192.0.2.0-192.0.2.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=198.18.0.0-198.19.255.255
denied-peer-ip=198.51.100.0-198.51.100.255
denied-peer-ip=203.0.113.0-203.0.113.255
denied-peer-ip=224.0.0.0-255.255.255.255
denied-peer-ip=::1
denied-peer-ip=64:ff9b::-64:ff9b::ffff:ffff
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
EOF
chown root:turnserver /etc/agram-relay/base.conf
chmod 640 /etc/agram-relay/base.conf
umask 022

# Each start: find this server's addresses (Oracle maps a public IP onto the private one) and add the certificate.
cat > /usr/local/bin/agram-relay-config <<'EOF'
#!/bin/bash
set -eu
PRIVATE=$(hostname -I | awk '{print $1}')
PUBLIC=$(curl -fsS --max-time 10 https://checkip.amazonaws.com 2>/dev/null | tr -d '[:space:]' || true)
if [ -n "$PUBLIC" ]; then echo "$PUBLIC" > /etc/agram-relay/public-ip; else PUBLIC=$(cat /etc/agram-relay/public-ip); fi
{
  cat /etc/agram-relay/base.conf
  echo "listening-ip=$PRIVATE"
  echo "relay-ip=$PRIVATE"
  echo "external-ip=$PUBLIC/$PRIVATE"
  echo "allowed-peer-ip=$PRIVATE"
  if [ -s /etc/agram-relay/certs/fullchain.pem ]; then
    echo "cert=/etc/agram-relay/certs/fullchain.pem"
    echo "pkey=/etc/agram-relay/certs/privkey.pem"
  else
    echo "no-tls"
    echo "no-dtls"
  fi
} > /etc/turnserver.conf.new
chown root:turnserver /etc/turnserver.conf.new
chmod 640 /etc/turnserver.conf.new
mv /etc/turnserver.conf.new /etc/turnserver.conf
EOF
chmod 755 /usr/local/bin/agram-relay-config

install -d /etc/systemd/system/coturn.service.d
cat > /etc/systemd/system/coturn.service.d/agram.conf <<'EOF'
[Service]
ExecStartPre=+/usr/local/bin/agram-relay-config
AmbientCapabilities=CAP_NET_BIND_SERVICE
LimitNOFILE=1048576
Restart=always
RestartSec=3
EOF
[ -f /etc/default/coturn ] && sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn || true

# ---- HTTPS certificate for the relay's address (needs the DNS record; tried every 20 minutes until it works) --
cat > /usr/local/bin/agram-relay-cert-installed <<'EOF'
#!/bin/bash
set -eu
DOMAIN=$(sed -n 's/^realm=//p' /etc/agram-relay/base.conf)
install -m 640 -o root -g turnserver /etc/letsencrypt/live/$DOMAIN/fullchain.pem /etc/agram-relay/certs/fullchain.pem
install -m 640 -o root -g turnserver /etc/letsencrypt/live/$DOMAIN/privkey.pem /etc/agram-relay/certs/privkey.pem
systemctl restart coturn
EOF
chmod 755 /usr/local/bin/agram-relay-cert-installed
install -d /etc/letsencrypt/renewal-hooks/deploy
ln -sf /usr/local/bin/agram-relay-cert-installed /etc/letsencrypt/renewal-hooks/deploy/agram-relay

cat > /usr/local/bin/agram-relay-cert <<'EOF'
#!/bin/bash
set -u
DOMAIN=$(sed -n 's/^realm=//p' /etc/agram-relay/base.conf)
[ -s /etc/letsencrypt/live/$DOMAIN/fullchain.pem ] && exit 0
certbot certonly --standalone --non-interactive --agree-tos --register-unsafely-without-email \
  -d "$DOMAIN" --deploy-hook /usr/local/bin/agram-relay-cert-installed || echo "Certificate not issued yet: check the DNS record for $DOMAIN points here."
EOF
chmod 755 /usr/local/bin/agram-relay-cert
cat > /etc/systemd/system/agram-relay-cert.service <<'EOF'
[Unit]
Description=Get the HTTPS certificate for Agram's call relay
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/bin/agram-relay-cert
EOF
cat > /etc/systemd/system/agram-relay-cert.timer <<'EOF'
[Unit]
Description=Try for the relay certificate until it is issued
[Timer]
OnBootSec=2min
OnUnitActiveSec=20min
[Install]
WantedBy=timers.target
EOF

# ---- security updates install themselves; reboot at 04:30 IST if one needs it ------------------------------
cat > /etc/apt/apt.conf.d/52agram-relay <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "23:00";
EOF
timedatectl set-timezone UTC || true

systemctl daemon-reload
systemctl enable coturn agram-relay-cert.timer
systemctl restart coturn
systemctl start agram-relay-cert.timer
/usr/local/bin/agram-relay-cert || true
echo "Agram relay ready."
