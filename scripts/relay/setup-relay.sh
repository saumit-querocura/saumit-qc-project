#!/usr/bin/env bash
# Agram call relay (TURN) on a fresh Ubuntu server, e.g. Oracle Cloud "Always Free" in Mumbai.
#
#   sudo bash setup-relay.sh relay.querocura.com admin@querocura.com
#
# Before running: point relay.querocura.com (DNS only, grey cloud) at this server's public IP, and allow
# TCP 80, TCP 443, TCP+UDP 3478 and UDP 49152-65535 in the cloud firewall (Oracle: the VCN security list).
#
# What it sets up:
#   - coturn on UDP/TCP 3478 and TLS on TCP 443 (gets through most office firewalls; looks like HTTPS)
#   - short-lived logins made by Agram from a shared secret (nothing to manage here)
#   - a free Let's Encrypt certificate that renews by itself
#   - protection against misuse: no relaying to private/internal addresses, per-person and total limits
# Safe to run again (keeps the same secret, refreshes everything else).
set -euo pipefail

DOMAIN="${1:-}"; EMAIL="${2:-}"
[[ -n "$DOMAIN" && -n "$EMAIL" ]] || { echo "Usage: sudo bash $0 relay.yourdomain.com you@yourdomain.com"; exit 1; }
[[ $EUID -eq 0 ]] || { echo "Run with sudo."; exit 1; }
SKIP_CERT="${SKIP_CERT:-}"; SKIP_SERVICE="${SKIP_SERVICE:-}"  # for testing only
say() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

say "Installing the relay software"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
echo iptables-persistent iptables-persistent/autosave_v4 boolean true | debconf-set-selections
echo iptables-persistent iptables-persistent/autosave_v6 boolean true | debconf-set-selections
apt-get install -y -qq coturn certbot iptables-persistent curl openssl dnsutils iproute2 >/dev/null

say "Finding this server's addresses"
PRIVATE_IP="${PRIVATE_IP:-$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')}"
PUBLIC_IP="${PUBLIC_IP:-$(curl -4 -fsS --max-time 10 https://ifconfig.me || curl -4 -fsS --max-time 10 https://api.ipify.org)}"
echo "Public IP:  $PUBLIC_IP"
echo "Private IP: $PRIVATE_IP"
if [[ -z "$SKIP_CERT" ]]; then
  RESOLVED="$(dig +short A "$DOMAIN" @1.1.1.1 | tail -n1)"
  if [[ "$RESOLVED" != "$PUBLIC_IP" ]]; then
    echo "$DOMAIN points to '${RESOLVED:-nothing}', but this server is $PUBLIC_IP."
    echo "In Cloudflare DNS, add an A record: name '${DOMAIN%%.*}', IPv4 $PUBLIC_IP, Proxy status: DNS only (grey cloud). Then run this again."
    exit 1
  fi
fi

say "Opening the server's own firewall (Oracle's Ubuntu blocks everything except SSH)"
open() { iptables -C INPUT -p "$1" --dport "$2" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p "$1" --dport "$2" -j ACCEPT; }
open tcp 80; open tcp 443; open tcp 3478; open udp 3478; open udp 49152:65535
netfilter-persistent save >/dev/null 2>&1

mkdir -p /etc/coturn/certs
if [[ -z "$SKIP_CERT" ]]; then
  say "Getting a free HTTPS certificate for $DOMAIN"
  cat > /etc/letsencrypt/renewal-hooks/deploy/agram-coturn.sh <<HOOK
#!/bin/sh
install -o turnserver -g turnserver -m 0640 /etc/letsencrypt/live/$DOMAIN/fullchain.pem /etc/coturn/certs/fullchain.pem
install -o turnserver -g turnserver -m 0600 /etc/letsencrypt/live/$DOMAIN/privkey.pem /etc/coturn/certs/privkey.pem
systemctl restart coturn 2>/dev/null || true
HOOK
  chmod +x /etc/letsencrypt/renewal-hooks/deploy/agram-coturn.sh
  systemctl stop coturn 2>/dev/null || true   # frees port 443 for the check
  certbot certonly --standalone --non-interactive --agree-tos -m "$EMAIL" -d "$DOMAIN" --keep-until-expiring \
    --pre-hook "systemctl stop coturn" --post-hook "systemctl start coturn"
  /etc/letsencrypt/renewal-hooks/deploy/agram-coturn.sh
fi

say "Writing the relay settings"
SECRET_FILE=/etc/coturn/agram-secret
[[ -s $SECRET_FILE ]] || (umask 077; openssl rand -hex 32 > $SECRET_FILE)
SECRET="$(cat $SECRET_FILE)"
cat > /etc/turnserver.conf <<CONF
# Agram call relay. Written by setup-relay.sh; run it again rather than editing by hand.
listening-port=3478
tls-listening-port=443
listening-ip=$PRIVATE_IP
relay-ip=$PRIVATE_IP
external-ip=$PUBLIC_IP/$PRIVATE_IP
min-port=49152
max-port=65535
realm=$DOMAIN
server-name=$DOMAIN
fingerprint

# Logins: Agram makes short-lived ones from this secret (coturn REST API scheme)
use-auth-secret
static-auth-secret=$SECRET

# TLS on 443: modern versions and ciphers only
cert=/etc/coturn/certs/fullchain.pem
pkey=/etc/coturn/certs/privkey.pem
no-tlsv1
no-tlsv1_1
cipher-list="ECDHE+AESGCM:ECDHE+CHACHA20"

# Never relay into private networks or this machine (stops the relay being used to reach internal services)
no-multicast-peers
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=224.0.0.0-255.255.255.255
# ...except itself, so two people who both need the relay can still reach each other
allowed-peer-ip=$PRIVATE_IP

# Fair use: at most 12 relayed streams per login, 2000 in total
user-quota=12
total-quota=2000
stale-nonce=600

no-cli
syslog
simple-log
CONF
chmod 640 /etc/turnserver.conf; chgrp turnserver /etc/turnserver.conf

if [[ -z "$SKIP_SERVICE" ]]; then
  say "Starting the relay (and on every boot)"
  sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn 2>/dev/null || true
  mkdir -p /etc/systemd/system/coturn.service.d
  cat > /etc/systemd/system/coturn.service.d/agram.conf <<UNIT
[Service]
# Port 443 needs this; plenty of open connections for many calls
AmbientCapabilities=CAP_NET_BIND_SERVICE
LimitNOFILE=1048576
Restart=always
RestartSec=3
UNIT
  systemctl daemon-reload
  systemctl enable coturn >/dev/null 2>&1
  systemctl restart coturn
  sleep 2
  systemctl is-active --quiet coturn || { journalctl -u coturn -n 30 --no-pager; echo "The relay did not start (see above)."; exit 1; }
fi

say "Checking"
ss -lntup 2>/dev/null | grep -E 'turnserver' | grep -E ':(3478|443) ' >/dev/null && echo "✓ Listening on 3478 (UDP/TCP) and 443 (TLS)" || echo "! Not listening yet; check: journalctl -u coturn"
if [[ -z "$SKIP_CERT" ]]; then
  echo | openssl s_client -connect "$DOMAIN:443" -servername "$DOMAIN" -verify_return_error 2>/dev/null | grep -q 'Verify return code: 0' \
    && echo "✓ TLS certificate is valid" || echo "! TLS check failed from here (if Oracle's firewall isn't open yet, that's why)"
fi

cat <<DONE

============================================================================
 Relay ready. Set these two values on the AGRAM server (not here):

   QC_TURN_URL=turn:$DOMAIN:3478?transport=udp,turn:$DOMAIN:3478?transport=tcp,turns:$DOMAIN:443?transport=tcp
   QC_TURN_SECRET=$SECRET

 Windows (Command Prompt), then quit Agram from the tray and reopen it:
   setx QC_TURN_URL "turn:$DOMAIN:3478?transport=udp,turn:$DOMAIN:3478?transport=tcp,turns:$DOMAIN:443?transport=tcp"
   setx QC_TURN_SECRET "$SECRET"

 Keep the secret private. To see it again later: sudo cat $SECRET_FILE
============================================================================
DONE
