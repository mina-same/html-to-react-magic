# Sourced by the other deploy scripts. Not executable on its own.
# Resolves which hostname and scheme this deployment is reachable at.
set -euo pipefail

load_deploy_env() {
  local here="$1"
  [[ -f "$here/deploy.env" ]] || {
    echo "Missing $here/deploy.env — copy deploy.env.example and fill it in."; exit 1;
  }
  # shellcheck disable=SC1091
  source "$here/deploy.env"
  : "${ENABLE_TLS:=true}"
  : "${DOMAIN:=}"
}

# Sets PUBLIC_HOST, SCHEME, BASE_URL, COOKIE_SECURE.
#
# With DOMAIN empty we fall back to the hostname Hostinger assigns every VPS
# (srvNNNNNNN.hstgr.cloud). It is a real, publicly resolving name, so Let's
# Encrypt can issue a certificate for it — which means HTTPS, and therefore
# working session cookies, without owning a domain yet.
resolve_public_host() {
  if [[ -n "$DOMAIN" ]]; then
    PUBLIC_HOST="$DOMAIN"
  else
    PUBLIC_HOST="$(hostname -f 2>/dev/null || hostname)"
    echo "    DOMAIN is empty — using this VPS's own hostname: $PUBLIC_HOST"
  fi

  if [[ "$ENABLE_TLS" == "true" ]]; then
    SCHEME=https
    COOKIE_SECURE=true
  else
    SCHEME=http
    # Plain HTTP: a Secure cookie would be accepted by the browser and never
    # sent back, so every login would instantly "log out".
    COOKIE_SECURE=false
  fi
  BASE_URL="$SCHEME://$PUBLIC_HOST"

  # An apex domain is almost always reached via www too (Hostinger's default
  # zone CNAMEs www to the apex), so serve and certify both — otherwise www
  # lands on this box and trips a certificate-name mismatch. Only when www
  # actually resolves here: a certbot -d for a name that does not point at this
  # machine fails the whole issuance.
  SERVER_NAMES="$PUBLIC_HOST"
  CERT_DOMAINS=("-d" "$PUBLIC_HOST")
  if [[ -n "$DOMAIN" && "$(tr -dc '.' <<<"$DOMAIN" | wc -c)" -eq 1 ]]; then
    local www_ip this_ip
    www_ip="$(getent hosts "www.$DOMAIN" | awk '{print $1}' | head -1 || true)"
    this_ip="$(curl -fsS https://api.ipify.org || echo unknown)"
    if [[ -n "$www_ip" && "$www_ip" == "$this_ip" ]]; then
      SERVER_NAMES="$PUBLIC_HOST www.$PUBLIC_HOST"
      CERT_DOMAINS+=("-d" "www.$DOMAIN")
      echo "    including www.$DOMAIN (resolves here)"
    else
      echo "    skipping www.$DOMAIN (resolves to ${www_ip:-nothing}, not $this_ip)"
    fi
  fi
}

# Confirms PUBLIC_HOST actually points at this machine — certbot's HTTP-01
# challenge cannot succeed otherwise.
check_dns_points_here() {
  local resolved public_ip
  resolved="$(getent hosts "$PUBLIC_HOST" | awk '{print $1}' | head -1 || true)"
  public_ip="$(curl -fsS https://api.ipify.org || echo unknown)"
  echo "    $PUBLIC_HOST -> ${resolved:-<nothing>}   this VPS -> $public_ip"
  if [[ -z "$resolved" ]]; then
    echo "    $PUBLIC_HOST does not resolve. Add the DNS A record first."; return 1
  fi
  if [[ "$resolved" != "$public_ip" && "$public_ip" != "unknown" ]]; then
    echo "    WARNING: they differ. If DNS is proxied (Cloudflare orange cloud),"
    echo "    set it to 'DNS only' for the certificate to be issued."
    read -r -p "    Continue anyway? [y/N] " ok; [[ "$ok" == "y" ]] || return 1
  fi
  return 0
}

# Rewrites a KEY=value line in server/.env, adding it if absent. Done in pure
# shell rather than `sed -i` so it behaves identically wherever it is tested,
# and so a value containing sed-special characters cannot corrupt the file.
set_env_var() {
  local file="$1" key="$2" value="$3" line found=0 tmp
  tmp="$(mktemp)"
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" == "${key}="* ]]; then
      printf '%s=%s\n' "$key" "$value" >> "$tmp"
      found=1
    else
      printf '%s\n' "$line" >> "$tmp"
    fi
  done < "$file"
  [[ "$found" -eq 1 ]] || printf '%s=%s\n' "$key" "$value" >> "$tmp"
  # Preserve the original ownership and 600 mode — this file holds secrets.
  cat "$tmp" > "$file"
  rm -f "$tmp"
}
