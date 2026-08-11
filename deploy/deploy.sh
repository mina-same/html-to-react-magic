#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────
# Redeploy after a code change. Run as root:  sudo bash deploy/deploy.sh
# Pulls, installs, migrates, rebuilds the client, restarts the service.
# ─────────────────────────────────────────────────────────────────────────
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$HERE/deploy.env"
[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)."; exit 1; }

RUN_AS=(sudo -u "$APP_USER" -H)

if [[ -n "${REPO_URL:-}" ]]; then
  echo "==> Pulling $REPO_BRANCH"
  "${RUN_AS[@]}" git -C "$APP_DIR" fetch --all
  "${RUN_AS[@]}" git -C "$APP_DIR" reset --hard "origin/$REPO_BRANCH"
fi

# `npm ci` deletes and reinstalls node_modules wholesale — minutes per workspace
# on a 1 vCPU box. Only pay that when the lockfile actually changed.
install_if_lock_changed() {
  local ws="$1" dir="$APP_DIR/$1" stamp="$APP_DIR/$1/.deploy-lock-hash" current stored=""
  current="$(sha256sum "$dir/package-lock.json" | cut -d" " -f1)"
  [[ -f "$stamp" ]] && stored="$(cat "$stamp")"
  if [[ "$current" == "$stored" && -d "$dir/node_modules" ]]; then
    echo "    $ws: lockfile unchanged, skipping npm ci"
    return 0
  fi
  echo "    $ws: installing (lockfile changed or node_modules missing)"
  "${RUN_AS[@]}" env -u NODE_ENV npm --prefix "$dir" ci --include=dev
  printf '%s\n' "$current" > "$stamp"
  chown "$APP_USER:$APP_USER" "$stamp"
}

echo "==> Dependencies"
install_if_lock_changed server
install_if_lock_changed client

echo "==> Schema (idempotent)"
"${RUN_AS[@]}" bash -lc "cd '$APP_DIR/server' && npm run db:migrate"

echo "==> Client build"
"${RUN_AS[@]}" bash -lc "cd '$APP_DIR/client' && env -u NODE_ENV npm run build"

echo "==> Restart"
systemctl restart saaid
sleep 3
curl -fsS localhost:4500/api/health && echo || {
  echo "Health check failed:"; journalctl -u saaid -n 40 --no-pager; exit 1;
}
echo "Deployed."
