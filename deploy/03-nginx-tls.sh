#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────
# Publishes the app through nginx, with a Let's Encrypt certificate when
# ENABLE_TLS=true. Run as root AFTER 02-setup-app.sh:
#   sudo bash deploy/03-nginx-tls.sh
#
# Works with or without your own domain — see DOMAIN in deploy.env.
# ─────────────────────────────────────────────────────────────────────────
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$HERE/_common.sh"
load_deploy_env "$HERE"
[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)."; exit 1; }

echo "==> [1/4] Target"
resolve_public_host
echo "    serving at $BASE_URL"

echo "==> [2/4] nginx site"
sed "s|__SERVER_NAME__|$SERVER_NAMES|g" "$HERE/nginx-saaid.conf" > /etc/nginx/sites-available/saaid
ln -sfn /etc/nginx/sites-available/saaid /etc/nginx/sites-enabled/saaid
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "==> [3/4] TLS"
if [[ "$ENABLE_TLS" == "true" ]]; then
  check_dns_points_here || exit 1
  apt-get install -y certbot python3-certbot-nginx
  certbot --nginx "${CERT_DOMAINS[@]}" --non-interactive --agree-tos \
    -m "$LETSENCRYPT_EMAIL" --redirect
  systemctl reload nginx
  systemctl list-timers 'certbot*' --no-pager || true
else
  echo "    ENABLE_TLS=false — serving plain http."
  echo "    Passwords and session cookies cross the network unencrypted."
fi

echo "==> [4/4] Smoke test"
curl -fsS "$BASE_URL/api/health" && echo || \
  echo "    /api/health did not answer — check: journalctl -u saaid -n 50"

echo
echo "Live at $BASE_URL"
[[ "$ENABLE_TLS" == "true" ]] && echo "Google OAuth redirect URI: $BASE_URL/api/auth/google/callback"
