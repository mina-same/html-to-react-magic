# Deploying Saaid to the VPS

Target box, read live from the Hostinger API:

| | |
|---|---|
| IP | `187.127.83.216` |
| Hostname | `srv1660075.hstgr.cloud` (already resolves to the IP) |
| Plan | KVM 1 — **1 vCPU**, 4 GB RAM, 51 GB disk |
| OS | Ubuntu 24.04 LTS |

Everything below runs **on the VPS**, over SSH, as root. Four scripts, in order.

## The domain

The app is deployed to **`saaid-platform.com`** (apex, plus `www`). Set this in
`deploy/deploy.env`:

```
DOMAIN=saaid-platform.com
ENABLE_TLS=true
```

The apex A record must point at `187.127.83.216` **before** you run
`03-nginx-tls.sh` — certbot proves ownership over port 80 and the script aborts
with a clear message if DNS is not there yet. Verify with:

```
dig +short A saaid-platform.com
```

`www` is a CNAME to the apex, so it follows automatically; the scripts detect
that and include it on the certificate.

**This replaces the Arabic landing page** that Hostinger shared hosting was
serving at `46.202.142.101`. Its files remain on the shared hosting untouched —
setting the A record back restores it.

Hostinger's DNS API returns 403 for this domain (its zone is managed by the
shared-hosting website), so the A record must be changed in **hPanel → Domains
→ saaid-platform.com → DNS Records**, not through the API.

### If you ever need to deploy without a domain

Leave `DOMAIN` empty and the scripts fall back to `srv1660075.hstgr.cloud` —
this VPS's own Hostinger hostname, which already resolves here, so Let's Encrypt
will still issue a certificate and you still get working HTTPS.

That fallback matters because session cookies are `Secure` in production: on
plain HTTP the browser accepts the login cookie and never sends it back, so
every login appears to succeed and instantly logs out. If you truly need plain
HTTP, set `ENABLE_TLS=false` and the scripts set `COOKIE_SECURE=false` to keep
logins working.

## What the deployed system looks like

```
            https://saaid-platform.com
               │
          ┌────▼─────┐   TLS, 550M upload cap, 15-min timeouts
          │  nginx    │
          └────┬─────┘
               │ proxy → 127.0.0.1:4500
     ┌─────────▼──────────┐
     │ saaid.service      │  systemd, runs as the `saaid` user, restarts on crash
     │  Express API       │  /api/*
     │  + built SPA       │  client/dist served by Express in production
     │  + Remotion CLI    │  spawns Chrome Headless Shell per render
     │  + ffmpeg          │  /usr/bin/ffmpeg (apt)
     └────┬──────────┬────┘
          │          │
   Postgres      server/storage/  (uploads, projects, rendered MP4s)
  (localhost)
```

One origin, one process. The client is **not** deployed separately — Express
serves `client/dist` when `NODE_ENV=production`, so there is no CORS to
configure, no second host, and no API URL baked into the bundle. That last part
is why switching domains later costs nothing.

## Before you start

1. **SSH access**: `ssh root@187.127.83.216`
2. **Your API keys** to hand: `OPENAI_API_KEY` (required — transcription and AI
   features) and `PEXELS_API_KEY` (stock B-roll).
3. The apex A record for `saaid-platform.com` pointing at `187.127.83.216`
   (see "The domain" above).

**On the 1 vCPU:** the app itself is comfortable, but Remotion renders are
CPU-bound and will be slow — a minute of video can take several minutes to
render, and the box will be pegged while it does. `MAX_CONCURRENT_RENDERS=1` is
already set, which is correct here; don't raise it. If rendering throughput
becomes the bottleneck, that's a reason to size up the VPS, not to tune configs.

## Step 1 — Get the code onto the VPS

**Option A — from git (recommended).** Push this repo somewhere the VPS can
reach and set `REPO_URL` in `deploy.env`. The scripts clone and pull for you.

**Option B — no git remote.** Copy it from your Mac, skipping what gets rebuilt
on the server anyway:

```bash
rsync -av --delete --exclude node_modules --exclude .git --exclude dist --exclude 'server/storage' --exclude '.env' --exclude 'deploy/deploy.env' --exclude '.deploy-lock-hash' "/Users/xontel/Downloads/mina work/saaid/" root@187.127.83.216:/srv/saaid/
```

Leave `REPO_URL` empty, and re-run this rsync before each redeploy.

One line on purpose: zsh without `interactive_comments` (the default on this
Mac) treats a pasted `#` as a command and errors out. Either paste commands
without comments, or run `echo 'setopt interactive_comments' >> ~/.zshrc` once.

The excludes are not optional. `--delete` makes the VPS mirror the repo, and
`deploy/deploy.env`, `server/.env` and `server/storage/` are all absent from the
repo by design — without excluding them, a deploy would delete your host config,
your secrets and every user upload. rsync protects excluded paths from deletion,
which is exactly why they are listed.

Note macOS ships **openrsync**, not GNU rsync, so flags like `--info=stats2` do
not exist there. The flags above work on both.

## Step 2 — Fill in deploy.env

```bash
ssh root@187.127.83.216
cd /srv/saaid/deploy
cp deploy.env.example deploy.env
openssl rand -hex 24
nano deploy.env
chmod 600 deploy.env
```

The only file with host-specific values. Gitignored — never commit it.

## Step 3 — Provision the machine (once)

```bash
sudo bash /srv/saaid/deploy/01-provision.sh
```

Node 22, Postgres (+ the `saaid` database and role), ffmpeg, the Chrome
libraries Remotion needs, nginx, the `saaid` service user, 4 GB of swap, and a
UFW firewall allowing only SSH + HTTP/HTTPS.

## Step 4 — Install the app

```bash
sudo bash /srv/saaid/deploy/02-setup-app.sh
```

Dependencies, `server/.env`, database schema, seed admin, client build, Chrome
for Remotion, systemd service.

**Then add your keys** — the generated `.env` leaves them blank on purpose:

```bash
nano /srv/saaid/server/.env      # OPENAI_API_KEY=..., PEXELS_API_KEY=...
systemctl restart saaid
curl -s localhost:4500/api/health
```

`{"ok":true,"openaiConfigured":true}` means the API is up.

## Step 5 — Publish it

```bash
sudo bash /srv/saaid/deploy/03-nginx-tls.sh
```

nginx site, a certificate covering `saaid-platform.com` and `www`, HTTP→HTTPS
redirect, and a smoke test. Renewal is automatic via certbot's systemd timer.

Log in at `https://saaid-platform.com` with the `ADMIN_EMAIL` / `ADMIN_PASSWORD`
from `deploy.env` — **and change that password immediately.**

## Changing the domain later

If you ever move the app to a different hostname:

1. Point an A record for it at `187.127.83.216`.
2. Set `DOMAIN` in `deploy/deploy.env`.
3. `sudo bash /srv/saaid/deploy/04-set-domain.sh`

That updates `CLIENT_URL`, `COOKIE_SECURE` and the Google redirect URI,
re-points nginx, issues a certificate for the new name, and restarts. No
rebuild — the client is served same-origin, so no URL is baked into the bundle.

## Redeploying after a code change

```bash
sudo bash /srv/saaid/deploy/deploy.sh
```

Pull (or rsync first), reinstall, migrate, rebuild the client, restart. The
schema migration is idempotent.

## Day-to-day operations

```bash
systemctl status saaid              # is it running
journalctl -u saaid -f              # live logs
systemctl restart saaid

# database backup — before any risky change
sudo -u postgres pg_dump saaid | gzip > ~/saaid-$(date +%F).sql.gz

# disk: uploads and renders accumulate
du -sh /srv/saaid/server/storage/*
```

`PROJECT_RETENTION_HOURS=24` makes the app's cleanup scheduler delete projects
older than a day. Association media under `storage/uploads/` is **not**
auto-deleted — watch that directory on a 51 GB disk.

## Things that will bite you

| Symptom | Cause | Fix |
|---|---|---|
| Login succeeds then instantly logs out | `Secure` cookie sent over plain HTTP | Use the HTTPS URL. If deliberately on HTTP, `COOKIE_SECURE=false` in `server/.env` |
| Service won't start, `Missing DATABASE_URL` | `server/.env` absent or unreadable by `saaid` | `ls -l /srv/saaid/server/.env` — owned by `saaid`, mode 600 |
| Uploads fail with 413 | nginx body limit | Already 550M in `nginx-saaid.conf`; confirm the site is the enabled one |
| Renders fail with a Chrome/library error | Missing headless-Chrome libs | Re-run step 3, then `cd /srv/saaid/client && npx remotion browser ensure` |
| Renders killed silently | Out of memory | `dmesg -T \| grep -i oom`; swap is already on, otherwise size up |
| Renders just very slow | 1 vCPU | Expected on KVM 1. Size up the plan if it matters |
| Transcribe/render times out at 60s | nginx proxy timeout | Already 900s; keep `proxy_read_timeout` high if you edit the config |

## Code changes made for this deployment

Two production-only bugs, both of which would have hit you on first boot:

- **`server/src/index.ts` — the server could not start in production.** The SPA
  fallback was `app.get("*", ...)`; Express 5 (this project runs 5.2.1) rejects
  a bare `"*"` and throws `Missing parameter name` at startup. It only triggers
  under `NODE_ENV=production` — i.e. never locally, always on the VPS. Now
  `"/*splat"`, with unknown `/api/*` paths returning a real 404 instead of the
  HTML shell. Also added `trust proxy` so `req.ip`/`req.protocol` are correct
  behind nginx.
- **`server/src/auth/session.ts` — logins would have failed on plain HTTP.**
  The cookie's `Secure` flag was hardcoded to `NODE_ENV === "production"`. It
  now honours a `COOKIE_SECURE` override so an HTTP-only phase is survivable;
  the production default is unchanged.

And one thing the scripts do deliberately: **devDependencies are installed on
the server.** The API runs through `tsx` and the client builds with Vite + the
Remotion CLI — all devDependencies. `npm ci --omit=dev` breaks the deploy,
which is why every npm call in these scripts unsets `NODE_ENV`.
