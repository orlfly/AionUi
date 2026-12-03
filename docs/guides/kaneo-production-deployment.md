# Deploying the Kaneo API for AionUi

This guide deploys the Kaneo API that AionUi's Projects workspace uses in production. It runs the API-only image from `vendor/kaneo`, PostgreSQL, and an optional TLS reverse proxy. The Kaneo web frontend is not required: AionCore is the only client.

For local development with a managed Kaneo checkout, see [kaneo-projects.md](./kaneo-projects.md).

## Architecture

```mermaid
flowchart LR
  UI[AionUi renderer] -->|localhost /api/kaneo/*| Core[AionCore]
  Core -->|HTTPS + Bearer| Proxy[nginx / load balancer]
  Proxy --> API[Kaneo API container<br/>port 1337]
  API --> PG[(PostgreSQL 16)]
```

- Users sign in with a Kaneo account. AionCore stores the encrypted better-auth session cookie and proxies every project call server-side.
- The renderer never receives the Kaneo cookie, the administrator password, or a direct Kaneo URL.
- Assistants receive 15-minute agent JWTs minted by AionCore and verified by Kaneo with the shared `KANEO_AGENT_TOKEN_SECRET`.
- The API container has no web frontend. It serves `/api/*` and is built from the vendored Kaneo source at `vendor/kaneo`.

## Requirements

- Docker Engine 24+ with the Compose plugin.
- A DNS name for the API, for example `kaneo-api.example.com`.
- 1 vCPU / 1 GB RAM minimum for small teams.
- A TLS certificate, or a load balancer that terminates TLS.
- Outbound HTTPS from the AionUi host to the API host.

## 1. Configure the environment

The deployment files live in `deploy/kaneo-api`:

```bash
cd deploy/kaneo-api
cp .env.example .env
```

Edit `.env` and replace every `change-me` value:

```dotenv
POSTGRES_DB=kaneo
POSTGRES_USER=kaneo
POSTGRES_PASSWORD=<openssl rand -hex 24>

AUTH_SECRET=<openssl rand -hex 32>
KANEO_AGENT_TOKEN_SECRET=<openssl rand -hex 32>
KANEO_ADMIN_USERNAME=admin
KANEO_ADMIN_PASSWORD=<a strong password>
KANEO_PUBLIC_URL=https://kaneo-api.example.com
KANEO_API_BIND=127.0.0.1
KANEO_API_PORT=1337
CORS_ORIGINS=
DISABLE_REGISTRATION=true
KANEO_CLIENT_URL=
DATABASE_POOL_MAX=10
```

| Variable                                        | Purpose                                                                                            |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`                                   | Session signing key. At least 32 characters; must stay stable across restarts.                     |
| `KANEO_AGENT_TOKEN_SECRET`                      | Shared HS256 key. Must exactly match AionCore's `KANEO_AGENT_TOKEN_SECRET`; rotates agent tokens.  |
| `KANEO_ADMIN_USERNAME` / `KANEO_ADMIN_PASSWORD` | Built-in administrator seeded on first boot only. AionCore uses it to provision per-user accounts. |
| `KANEO_PUBLIC_URL`                              | Public API origin, without `/api`. AionCore appends `/api`.                                        |
| `KANEO_API_BIND`                                | Host interface for the published port. Keep `127.0.0.1` and proxy through TLS.                     |
| `CORS_ORIGINS`                                  | Only needed when a browser talks to this API directly. Leave empty for AionCore-only deployments.  |
| `DISABLE_REGISTRATION=true`                     | Blocks public sign-up. AionCore provisions accounts with the administrator.                        |
| `KANEO_CLIENT_URL`                              | Optional Kaneo web frontend URL. Leave empty when only AionUi uses the API.                        |

Keep `.env` at mode `0600` and never commit it.

## 2. Build and start

From the repository root:

```bash
docker compose --env-file deploy/kaneo-api/.env \
  -f deploy/kaneo-api/compose.yml up -d --build
```

The Compose file builds `aionui-kaneo-api:2.27.0` from `vendor/kaneo` using `vendor/kaneo/deploy/Dockerfile.api`, and starts PostgreSQL with a named volume.

Check status and health:

```bash
docker compose --env-file deploy/kaneo-api/.env -f deploy/kaneo-api/compose.yml ps
curl -fsS http://127.0.0.1:1337/api/health
```

Both services should become `healthy`. If the API container restarts, inspect `docker compose logs kaneo-api`; the usual cause is a missing `AUTH_SECRET` or an unreachable database.

On a constrained network, point the build at local mirrors with `APK_MIRROR` and `NPM_REGISTRY` in `.env` (for example `mirrors.aliyun.com` and `https://registry.npmmirror.com`). The Dockerfile defaults to the upstream Alpine and npm registries.

### How the image is built

`vendor/kaneo/deploy/Dockerfile.api` runs three stages:

1. `builder` installs the pnpm workspace, builds `@kaneo/permissions`, and bundles the API with `tsup`.
2. `prod-deps` installs production dependencies.
3. `runtime` copies the bundle, migrations, permissions package, and agent templates into a non-root `appuser` image.

The image runs `node dist/index.js` on port `1337`. Migrations run at startup.

## 3. Terminate TLS

Expose only the reverse proxy to the internet. The Compose file binds the published port to loopback by default:

```yaml
ports:
  - '${KANEO_API_BIND:-127.0.0.1}:${KANEO_API_PORT:-1337}:1337'
```

Set `KANEO_API_BIND=0.0.0.0` only when another trusted host must reach the API without a reverse proxy.

Example nginx site for `kaneo-api.example.com`:

```nginx
server {
    listen 443 ssl http2;
    server_name kaneo-api.example.com;

    ssl_certificate     /etc/letsencrypt/live/kaneo-api.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/kaneo-api.example.com/privkey.pem;

    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:1337;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 300s;
    }
}

server {
    listen 80;
    server_name kaneo-api.example.com;
    return 301 https://$host$request_uri;
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
curl -fsS https://kaneo-api.example.com/api/health
```

Do not send the administrator password or session cookies over plain HTTP.

## 4. Point AionCore at the API

AionCore reads the Kaneo settings from its environment once at startup. Set them on the AionUi process (systemd unit, container, or launch shell):

```bash
export KANEO_API_URL=https://kaneo-api.example.com
export KANEO_AGENT_TOKEN_SECRET='<the same value used by the Kaneo API>'
export KANEO_PROJECTS_ENABLED=true
```

For a systemd unit, store the values in an `EnvironmentFile=` with mode `0600`. Restart AionUi after changing them.

| Variable                   | Production value                | Purpose                                                    |
| -------------------------- | ------------------------------- | ---------------------------------------------------------- |
| `KANEO_API_URL`            | `https://kaneo-api.example.com` | API origin. AionCore appends `/api`.                       |
| `KANEO_AGENT_TOKEN_SECRET` | matching value from `.env`      | Signs short-lived assistant tokens; must match the API.    |
| `KANEO_PROJECTS_ENABLED`   | `true`                          | Set `false` to hide the Projects UI without deleting data. |

Packaged builds connect to the external API. The login page reports whether the
configured instance is reachable, and **Start** only works when a bundled local
runtime is present. The service configuration is for development checkouts; it
does not override the `KANEO_API_URL` that AionCore already received at startup.

Then in AionUi:

1. Sign in with a Kaneo account. First-run instances offer account creation.
2. Open **Projects** and create a project and a task.
3. Create a Kaneo assistant by choosing only a project and a role.

## 5. Operations

### Backups

Back up PostgreSQL and `.env` together:

```bash
cd deploy/kaneo-api
docker compose --env-file .env -f compose.yml exec -T postgres \
  pg_dump -U kaneo -Fc kaneo > "kaneo-$(date +%F).dump"
```

Restore:

```bash
docker compose --env-file .env -f compose.yml exec -T postgres \
  pg_restore -U kaneo -d kaneo --clean --if-exists < kaneo-2026-01-01.dump
```

AionCore's SQLite database stores the mapped user, the encrypted Kaneo session,
and hashed agent refresh credentials, not project data. After restoring Kaneo
from a dump, users sign in again so AionCore can create fresh sessions and
refresh-token families.

### Upgrading from local accounts

Migration 046 is destructive: it replaces local password accounts with
Kaneo-backed identities and deletes assistant records, overrides, and legacy
Kaneo credential/link rows. Conversations and workspace files are retained but
are no longer listed for the retired local identity.

Before the migration runs, AionCore takes a consistent snapshot with
`VACUUM INTO` next to the database:

```text
aionui.db.pre-kaneo-identity.<milliseconds>.bak
```

If the snapshot cannot be written, startup fails closed instead of applying the
reset. To roll back, stop AionUi, move the current database and its `-wal` /
`-shm` files aside, copy the `.bak` file back to the database path, and start
the previous AionCore build.

Create an additional manual backup before a major upgrade:

```bash
sqlite3 "$AIONUI_DATA_DIR/aionui.db" \
  ".backup '$AIONUI_DATA_DIR/aionui.manual-$(date +%F).bak'"
```

### Upgrades

```bash
git pull
docker compose --env-file deploy/kaneo-api/.env \
  -f deploy/kaneo-api/compose.yml up -d --build
docker compose --env-file deploy/kaneo-api/.env -f deploy/kaneo-api/compose.yml ps
curl -fsS https://kaneo-api.example.com/api/health
```

Update `UPSTREAM.md` in `vendor/kaneo` when bumping the Kaneo version, and re-run the AionCore proxy tests. AionCore returns `KANEO_INCOMPATIBLE` when an upstream API change breaks the proxy contract.

### Logs

```bash
docker compose --env-file deploy/kaneo-api/.env -f deploy/kaneo-api/compose.yml logs -f --tail=200 kaneo-api
docker compose --env-file deploy/kaneo-api/.env -f deploy/kaneo-api/compose.yml logs -f --tail=200 postgres
```

### Security checklist

- Use unique values for `POSTGRES_PASSWORD`, `AUTH_SECRET`, and `KANEO_AGENT_TOKEN_SECRET`; never commit `.env`.
- Keep PostgreSQL on the Compose network and do not publish `5432`.
- Terminate TLS before exposing the API.
- Day-to-day traffic uses each user's Kaneo login session; no API keys are issued.
- Rotating `KANEO_AGENT_TOKEN_SECRET` invalidates every live assistant token; users sign in again on their next refresh.
- **Sign out** in AionUi deletes the stored Kaneo session and revokes every agent refresh credential.

## Troubleshooting

| Symptom                           | Check                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `KANEO_UNAVAILABLE`               | `curl -fsS https://kaneo-api.example.com/api/health` from the AionUi host.                                                     |
| `KANEO_SESSION_REQUIRED`          | The stored Kaneo session expired or was invalidated. Sign in again.                                                            |
| Agent tools fail after 15 minutes | `KANEO_AGENT_TOKEN_SECRET` differs between AionCore and the API, so refresh cannot validate. Use the same value on both sides. |
| `KANEO_INCOMPATIBLE`              | The API version is newer than the proxy contract. Pin `vendor/kaneo` or update AionCore.                                       |
| Sessions drop after every restart | `AUTH_SECRET` is missing or changing. Set it in `.env`.                                                                        |
| `certificate verify failed`       | Use a trusted certificate chain; AionCore validates TLS.                                                                       |
| API container exits at startup    | Check `docker compose logs kaneo-api` for `AUTH_SECRET`, `DATABASE_URL`, or migration errors.                                  |
