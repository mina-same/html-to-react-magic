#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────
# Switch the live deployment to your own domain, later.
#
#   1. Point an A record for the domain at this VPS's IP.
#   2. Set DOMAIN (and ENABLE_TLS=true) in deploy/deploy.env.
#   3. sudo bash deploy/04-set-domain.sh
#
# Updates CLIENT_URL, COOKIE_SECURE and the Google redirect URI in server/.env,
# re-points nginx, and issues a certificate for the new name. No rebuild needed
# — the client is served from the same origin, so nothing is baked into it.
# ─────────────────────────────────────────────────────────────────────────
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$HERE/_common.sh"
load_deploy_env "$HERE"
[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)."; exit 1; }
[[ -n "$DOMAIN" ]] || { echo "Set DOMAIN in deploy.env first — that is the point of this script."; exit 1; }

resolve_public_host
echo "==> Switching to $BASE_URL"

ENV_FILE="$APP_DIR/server/.env"
set_env_var "$ENV_FILE" CLIENT_URL "$BASE_URL"
set_env_var "$ENV_FILE" COOKIE_SECURE "$COOKIE_SECURE"
set_env_var "$ENV_FILE" GOOGLE_REDIRECT_URI "$BASE_URL/api/auth/google/callback"

bash "$HERE/03-nginx-tls.sh"
systemctl restart saaid
sleep 3
curl -fsS "$BASE_URL/api/health" && echo || echo "    check: journalctl -u saaid -n 50"

echo
echo "Now on $BASE_URL"
echo "If Google login is configured, update the redirect URI in Google Cloud Console to:"
echo "  $BASE_URL/api/auth/google/callback"
echo "Existing sessions stay valid; users on the old hostname must log in again."
