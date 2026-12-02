# Kaneo Project Management

AionUi integrates Kaneo as a native project-management workspace. This guide covers the development setup: a locally managed Kaneo API, the AionCore proxy, and the desktop UI. For a production deployment, see [kaneo-production-deployment.md](./kaneo-production-deployment.md).

## Architecture

```mermaid
flowchart LR
  Renderer[AionUi renderer\nProjects UI] -->|/api/kaneo/*| AionCore
  AionCore -->|Bearer API key| KaneoAPI[Kaneo API\nPostgres]
  Main[Electron main\nKaneoServiceManager] -->|pnpm dev| KaneoAPI
  AionCore -->|encrypted link| CoreDB[(AionCore SQLite)]
```

- **AionCore** owns the Kaneo account link, API key encryption, and the allowlisted proxy.
- **Electron main** starts/stops a local Kaneo dev process in development. Packaged builds use an external provider that only health-checks an already-running instance.
- **Renderer** never receives Kaneo API keys or administrator credentials.

## Prerequisites

- AionUi checks out with `bun install`.
- Rust toolchain for building AionCore from source.
- A Kaneo checkout. The repository vendors the API source at `vendor/kaneo`; set `KANEO_DEV_CHECKOUT` to use another checkout.
- Node 24 and pnpm for the Kaneo API.
- PostgreSQL reachable through the Kaneo checkout's `.env.local` or `.env`.

Start Postgres from the Kaneo repository:

```bash
cd vendor/kaneo
docker compose -f compose.local.yml up -d postgres
```

## Build and run

Build AionCore from the local checkout and point AionUi at the binary:

```bash
cd /opt/workspace/AionCore
cargo build -p aionui-app

cd /opt/workspace/AionUi
AIONUI_BACKEND_BIN=/opt/workspace/AionCore/target/debug/aioncore \
KANEO_API_URL=http://127.0.0.1:1337 \
KANEO_DEV_CHECKOUT=/opt/workspace/kaneo \
bun run dev
```

Open **Projects** in the sidebar. If the service is stopped, use **Start**. Then use **Create or reconnect** to provision a dedicated Kaneo user for the current AionUi account.

## Environment variables

| Variable               | Default                                                    | Purpose                                                            |
| ---------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------ |
| `KANEO_API_URL`        | `http://127.0.0.1:1337`                                    | Kaneo API base URL used by AionCore and the renderer status panel. |
| `KANEO_ADMIN_USERNAME` | `admin`                                                    | Kaneo administrator used only for account provisioning.            |
| `KANEO_ADMIN_PASSWORD` | `Kingsware@123`                                            | Kaneo administrator password. Change it for shared instances.      |
| `KANEO_DEV_CHECKOUT`   | `vendor/kaneo` (when present), else `/opt/workspace/kaneo` | Local Kaneo checkout started by the desktop service manager.       |
| `KANEO_DEV_COMMAND`    | `pnpm --filter @kaneo/api dev`                             | Reserved override for the dev command.                             |
| `AIONUI_BACKEND_BIN`   | bundled binary                                             | Local AionCore binary containing the `/api/kaneo/*` routes.        |

Stored configuration takes precedence over environment variables, which in turn fall back to the defaults above.

Set `KANEO_PROJECTS_ENABLED=false` to hide the Projects routes and sidebar entry. Assistants and the existing Kaneo credential flow keep working, which is the rollback path for this feature.

## Service configuration

Use **Configure** in the Projects connection panel to store the API base URL, Kaneo checkout, administrator username, and dev command. The administrator password and database URL are optional write-only secrets.

- Settings live in `kaneo-service-config.json` in the AionUi user-data directory with mode `0600`.
- Secrets are encrypted with the Electron `safeStorage` keychain and never returned over IPC; the UI only reports whether a value exists.
- When the OS keychain is unavailable, the secret fields are disabled and environment variables remain the fallback.
- Restart the managed service after changing connection settings so the child process picks up the new environment. The UI reminds you when a save happens while the service is running.
- Packaged builds cannot spawn Kaneo. Point the base URL at an external instance; **Start** then only verifies reachability.

## Account linking

Auto-provisioning:

1. Signs in as the configured Kaneo administrator.
2. Creates a deterministic Kaneo user (`aionui_<hash>`) if it does not exist.
3. Signs in as that user and creates an API key.
4. Creates a personal team when the user has no team.
5. Stores the API key encrypted in AionCore.

Manual linking accepts an existing Kaneo username/email and password. The password is used once and is never persisted.

## API surface

The renderer calls `/api/kaneo/*`; AionCore forwards only the allowlisted operations. Key routes:

- `GET /api/kaneo/status`
- `POST /api/kaneo/link`
- `POST /api/kaneo/link/manual`
- `DELETE /api/kaneo/link`
- `GET /api/kaneo/teams`
- `GET/POST /api/kaneo/projects`
- `GET/PATCH/DELETE /api/kaneo/projects/{id}`
- `GET /api/kaneo/projects/{id}/board`
- `POST /api/kaneo/projects/{id}/tasks`
- `GET/PATCH/DELETE /api/kaneo/tasks/{id}`
- `PATCH /api/kaneo/tasks/bulk`
- `POST /api/kaneo/tasks/{id}/move`
- `GET /api/kaneo/events` (SSE)
- Comments, labels, activity, notifications, time entries, and search.

See the change design for the full mapping: `openspec/changes/integrate-kaneo-project-management/design.md`.

## Behaviour notes

- **Realtime**: Kaneo exposes changes through an internal emitter rather than an HTTP event channel, so AionCore's `/api/kaneo/events` stream reports `degraded` and relays notification snapshots every 15 seconds. The renderer keeps using SWR focus/reconnect/interval revalidation (board 20 s, notifications 30 s), so the UI does not depend on the stream.
- **Views** include board, list, calendar (month/week), and timeline. The list view supports inline status/priority/assignee edits, bulk actions, and CSV export of the selected or filtered set.
- **Large boards** render columns incrementally (50 cards, then "Show more") and skip layout/paint for cards outside the scrollport, so a 1,000-task project stays responsive.
- **Permissions**: a `403` from Kaneo locks task mutations in the detail panel and shows a warning instead of retrying silently.
- **Filters** for status, priority, assignee, and date range are sent to Kaneo; text search and label filters are applied to the loaded board because Kaneo's task list endpoint does not accept them. Filters persist per project.
- **Labels** can be created and reviewed from the label drawer in the project header and attached or detached from task detail.
- **Diagnostics**: the connection panel can check the checkout, package manager, database reachability, API port, and whether the listener responds like Kaneo. The managed service also persists an `AUTH_SECRET`, detects crashes, and restarts up to three times with a two-second backoff.
- **Task descriptions**: Kaneo rejects API-key-created descriptions without an Acceptance Criteria section. The UI and AionCore both add a minimal section when one is missing at creation time; edit the description afterwards to replace it.
- **Dates** are stored as calendar dates, sent to Kaneo at midnight UTC, and parsed without timezone conversion to avoid drift.
- **Feature flag**: `KANEO_PROJECTS_ENABLED` in `packages/desktop/src/common/config/constants.ts` hides the routes and nav when disabled.

## Troubleshooting

| Symptom                   | Fix                                                                              |
| ------------------------- | -------------------------------------------------------------------------------- |
| `KANEO_UNAVAILABLE`       | Start Kaneo, or check `KANEO_API_URL`.                                           |
| `KANEO_LINK_REQUIRED`     | Use **Create or reconnect** in the Projects connection panel.                    |
| `checkout_missing`        | Set `KANEO_DEV_CHECKOUT` to a Kaneo checkout containing `package.json`.          |
| `start_timeout`           | Check the recent logs in the connection panel; usually Postgres is unreachable.  |
| Administrator login fails | Set `KANEO_ADMIN_USERNAME` / `KANEO_ADMIN_PASSWORD` to match the Kaneo instance. |
| `KANEO_INCOMPATIBLE`      | The Kaneo API shape changed; check the pinned Kaneo version and the proxy DTOs.  |
