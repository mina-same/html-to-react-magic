#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────
# One-time VPS provisioning. Run ONCE, as root, on a fresh Ubuntu 22.04/24.04
# box:   sudo bash deploy/01-provision.sh
#
# Installs: Node 22, Postgres, ffmpeg, the Chrome/Remotion system libraries,
# nginx, certbot. Creates the app user, a swapfile (if RAM < 4G), and the
# database. Does NOT touch the application code — that is 02-setup-app.sh.
# ─────────────────────────────────────────────────────────────────────────
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ -f "$HERE/deploy.env" ]] || { echo "Missing $HERE/deploy.env — copy deploy.env.example and fill it in."; exit 1; }
# shellcheck disable=SC1091
source "$HERE/deploy.env"
[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)."; exit 1; }
[[ "$DB_PASSWORD" != "CHANGE-ME" ]] || { echo "Set a real DB_PASSWORD in deploy.env first."; exit 1; }

echo "==> [1/7] Base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg git rsync ufw nginx ffmpeg \
  postgresql postgresql-contrib build-essential

echo "==> [2/7] Node.js 22 (Vite 7 and Remotion 4 need >= 20.19)"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v && npm -v

echo "==> [3/7] Chrome Headless Shell system libraries (Remotion renders with these)"
# Ubuntu 24.04 renamed several of these with a t64 suffix; try both names.
for pkg in libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libasound2 \
           libxrandr2 libxkbcommon0 libxfixes3 libxcomposite1 libxdamage1 \
           libpango-1.0-0 libcairo2 libcups2 libgbm1 fonts-liberation; do
  apt-get install -y "$pkg" 2>/dev/null || apt-get install -y "${pkg}t64" 2>/dev/null || \
    echo "    (skipped $pkg — not in this release's repos)"
done

echo "==> [4/7] Swapfile (video rendering and the Vite build are memory-hungry)"
TOTAL_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [[ "$TOTAL_MB" -lt 4000 && ! -f /swapfile ]]; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "    4G swap enabled (RAM was ${TOTAL_MB}MB)"
else
  echo "    skipped (RAM ${TOTAL_MB}MB or swapfile already present)"
fi

echo "==> [5/7] App user and directories"
id -u "$APP_USER" >/dev/null 2>&1 || adduser --system --group --home "/home/$APP_USER" --shell /bin/bash "$APP_USER"
mkdir -p "$APP_DIR"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo "==> [6/7] Postgres role and database"
systemctl enable --now postgresql
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
do \$\$
begin
  if not exists (select 1 from pg_roles where rolname = '${DB_USER}') then
    create role ${DB_USER} login password '${DB_PASSWORD}';
  else
    alter role ${DB_USER} login password '${DB_PASSWORD}';
  end if;
end
\$\$;
SQL
sudo -u postgres psql -tAc "select 1 from pg_database where datname='${DB_NAME}'" | grep -q 1 || \
  sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
# pgcrypto (schema.sql needs gen_random_uuid) must be created by a superuser.
sudo -u postgres psql -d "$DB_NAME" -v ON_ERROR_STOP=1 -c "create extension if not exists pgcrypto;"
echo "    database ${DB_NAME} ready (listening on localhost only — the default)"

echo "==> [7/7] Firewall"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
ufw status

echo
echo "Provisioning done. Next: deploy/02-setup-app.sh"
