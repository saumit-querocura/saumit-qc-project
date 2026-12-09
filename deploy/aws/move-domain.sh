#!/bin/bash
# Move Agram to a new web address on the AWS server, keeping the old one working for apps already installed.
#
#   Run in Systems Manager → Run Command → AWS-RunShellScript (as root):
#   curl -fsSL https://raw.githubusercontent.com/saumit-querocura/saumit-qc-project/main/deploy/aws/move-domain.sh | bash -s -- agram.work agram.querocura.com
#
# After it runs:
#   - https://NEW (and www.NEW, forwarded) is Agram's address: website, app, emails and links use it.
#   - https://OLD keeps serving the app and its server connections (installed Windows, Mac and Android apps,
#     and people signed in at OLD/app). Its website pages forward to NEW.
set -euo pipefail
NEW="${1:?usage: move-domain.sh new.domain [old.domain ...]}"; shift
valid='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
[[ "$NEW" =~ $valid ]] || { echo "Not a domain: $NEW"; exit 1; }
for old in "$@"; do [[ "$old" =~ $valid ]] || { echo "Not a domain: $old"; exit 1; }; done
CONF=/etc/agram/agram.conf
[ -f "$CONF" ] || { echo "This is not the Agram server ($CONF is missing)."; exit 1; }
cp "$CONF" "$CONF.bak.$(date +%s)"
cp /etc/agram/Caddyfile "/etc/agram/Caddyfile.bak.$(date +%s)"
sed -i "s/^DOMAIN=.*/DOMAIN=$NEW/" "$CONF"
. "$CONF"

{
  printf '{\n\temail {$ACME_EMAIL}\n}\n'
  printf 'www.%s {\n\tredir https://%s{uri} permanent\n}\n' "$NEW" "$NEW"
  printf '%s {\n\tencode zstd gzip\n\treverse_proxy agram:4300 {\n\t\tflush_interval -1\n\t}\n}\n' "$NEW"
  for old in "$@"; do
    printf '%s {\n\tencode zstd gzip\n' "$old"
    printf '\t@website path / /home.html /pricing.html /android.html /mac.html /privacy.html /terms.html\n'
    printf '\tredir @website https://%s{uri} permanent\n' "$NEW"
    printf '\treverse_proxy agram:4300 {\n\t\tflush_interval -1\n\t}\n}\n'
  done
} > /etc/agram/Caddyfile.new
mv /etc/agram/Caddyfile.new /etc/agram/Caddyfile

# Restart HTTPS and Agram with the new address (QC_PUBLIC_URL follows DOMAIN)
docker rm -f caddy >/dev/null 2>&1 || true
/usr/local/bin/agram-run
sleep 5
echo "Caddyfile:"; cat /etc/agram/Caddyfile
echo
echo "Agram now uses https://$NEW. Certificates are fetched in a minute or two once DNS points here."
for host in "$NEW" "$@"; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "https://$host/api/health" || true)
  echo "https://$host/api/health → ${code:-no answer}"
done
