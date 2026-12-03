# Kaneo Project Management

AionUi integrates Kaneo as a native project-management workspace and as the
account backend for the desktop client. Users sign in with a Kaneo account;
AionCore keeps that login session, proxies project operations, and mints
short-lived tokens for assistant runtimes. API keys and administrator-assisted
account provisioning are no longer part of the flow.

## Architecture

```mermaid
flowchart LR
  Renderer[AionUi renderer\nLogin, Projects, Assistants] -->|AionCore session| AionCore
  AionCore -->|Kaneo session cookie| KaneoAPI[Kaneo API\nPostgres]
  AionCore -->|short-lived agent token| MCP[Kaneo MCP]
  Main[Electron main\nKaneoServiceManager] -->|dev checkout| KaneoAPI
  AionCore --> CoreDB[(AionCore SQLite\nusers, sessions, refresh tokens)]
```

- **AionCore** owns the Kaneo login session, the allowlisted project proxy, and
  the agent-token broker. The Kaneo session cookie is encrypted at rest.
- **Electron main** starts and stops a local Kaneo development checkout, or
  connects to an external instance.
- **Renderer** never receives the Kaneo password, Kaneo session cookie, API
  key, or administrator credentials.
- **MCP processes** receive a short-lived agent token and a rotating refresh
  credential at spawn time; neither is stored on the assistant.

## Prerequisites

- AionUi checks out with `bun install`.
- Rust toolchain for building AionCore from source.
- A Kaneo checkout for development. The repository vendors the API source at
  `vendor/kaneo`; set `KANEO_DEV_CHECKOUT` to use another checkout. Packaged
  builds use the staged runtime in `resources/kaneo-runtime/`, which contains
  Node, the API bundle, the MCP server, and portable PostgreSQL binaries.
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
KANEO_AGENT_TOKEN_SECRET=dev-only-change-me \
KANEO_DEV_CHECKOUT=/opt/workspace/kaneo \
bun run dev
```

Open the app. The login page checks the configured Kaneo instance: when it is
stopped, use **Start** to launch the managed development service, then sign in
with a Kaneo username/email and password. First-run instances with no users
offer account creation instead.

After login, **Projects** lists the projects visible to that Kaneo account.
Creating a Kaneo assistant asks only for a project and a role.

## Environment variables

| Variable                   | Default                                                    | Purpose                                                         |
| -------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------- |
| `KANEO_API_URL`            | `http://127.0.0.1:1337`                                    | Default Kaneo API base URL used by AionCore and the login page. |
| `KANEO_AGENT_TOKEN_SECRET` | required                                                   | HS256 secret shared by AionCore and the Kaneo API.              |
| `KANEO_DEV_CHECKOUT`       | `vendor/kaneo` (when present), else `/opt/workspace/kaneo` | Local Kaneo checkout started by the desktop service manager.    |
| `KANEO_DEV_COMMAND`        | `pnpm --filter @kaneo/api dev`                             | Reserved override for the dev command.                          |
| `AIONUI_BACKEND_BIN`       | bundled binary                                             | Local AionCore binary containing the `/api/kaneo/*` routes.     |
| `AIONUI_KANEO_RUNTIME_DIR` | packaged `resources/kaneo-runtime`                         | Override the staged Node/API/PostgreSQL runtime directory.      |

Set `KANEO_PROJECTS_ENABLED=false` to hide the Projects routes and sidebar
entry. Login and assistant creation continue to work.

## Service configuration

The local service stores its settings in `kaneo-service-config.json` in the
AionUi user-data directory with mode `0600`.

- The database URL and administrator password are optional write-only secrets,
  encrypted with the Electron `safeStorage` keychain.
- When the OS keychain is unavailable, the secret fields are disabled and
  environment variables remain the fallback.
- Restart the managed service after changing connection settings so the child
  process picks up the new environment.
- Packaged builds start the staged Node/API/PostgreSQL runtime, initialize a
  loopback database on first use, and stop both processes on quit. Build the
  runtime with `node scripts/prepareKaneoRuntime.js` before packaging.
- Assistant sessions prefer the bundled `mcp/dist/index.js` and `node/bin/node`
  from the same runtime, so the MCP works offline and uses the host-aware token
  refresh path. The `npx kaneo-mcp@latest` fallback is used only when a
  development build has no staged runtime.

## Login and identity

1. The login page sends the username/email and password to
   `POST /api/auth/kaneo/login`.
2. AionCore signs in to Kaneo, captures the session cookie, and stores it
   encrypted in `kaneo_sessions`.
3. The Kaneo user maps to an AionCore user with `user_type = kaneo` and
   `external_user_id = <normalized_base_url>|<kaneo_user_id>`.
4. AionCore issues its own access and refresh cookies for the desktop client.

The Kaneo password is used once and is never persisted. Signing out deletes the
stored Kaneo session and revokes every agent refresh credential for that user.

## API surface

Authentication and agent routes:

- `GET /api/auth/kaneo/instance`
- `POST /api/auth/kaneo/login`
- `POST /api/auth/kaneo/register`
- `GET /api/auth/kaneo/session`
- `POST /api/auth/kaneo/logout`
- `POST /api/kaneo/agent/sessions`
- `POST /api/kaneo/agent/refresh`
- `GET /api/kaneo/agent/roles`
- `GET /api/kaneo/agent/bootstrap`
- `GET /api/kaneo/agent/templates`
- `GET /api/kaneo/agent/config-package`

Project routes are session-authenticated and allowlisted:

- `GET /api/kaneo/status`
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

## Behaviour notes

- **Realtime**: Kaneo exposes changes through an internal emitter rather than
  an HTTP event channel, so AionCore's `/api/kaneo/events` stream reports
  `degraded` and relays notification snapshots every 15 seconds. The renderer
  keeps using SWR focus/reconnect/interval revalidation (board 20 s,
  notifications 30 s), so the UI does not depend on the stream.
- **Views** include board, list, calendar (month/week), and timeline. The list
  view supports inline status/priority/assignee edits, bulk actions, and CSV
  export of the selected or filtered set.
- **Large boards** render columns incrementally (50 cards, then "Show more")
  and skip layout/paint for cards outside the scrollport, so a 1,000-task
  project stays responsive.
- **Permissions**: a `403` from Kaneo locks task mutations in the detail panel
  and shows a warning instead of retrying silently.
- **Filters** for status, priority, assignee, and date range are sent to Kaneo;
  text search and label filters are applied to the loaded board because Kaneo's
  task list endpoint does not accept them. Filters persist per project.
- **Labels** can be created and reviewed from the label drawer in the project
  header and attached or detached from task detail.
- **Task descriptions**: Kaneo requires an Acceptance Criteria section. The UI
  and AionCore both add a minimal section when one is missing at creation time;
  edit the description afterwards to replace it.
- **Dates** are stored as calendar dates, sent to Kaneo at midnight UTC, and
  parsed without timezone conversion to avoid drift.
- **Feature flag**: `KANEO_PROJECTS_ENABLED` in
  `packages/desktop/src/common/config/constants.ts` hides the routes and nav
  when disabled.

## Troubleshooting

| Symptom                  | Fix                                                                     |
| ------------------------ | ----------------------------------------------------------------------- |
| `KANEO_UNAVAILABLE`      | Start Kaneo, or check `KANEO_API_URL`.                                  |
| `KANEO_SESSION_REQUIRED` | Sign in again; the stored Kaneo session expired.                        |
| `checkout_missing`       | Set `KANEO_DEV_CHECKOUT` to a Kaneo checkout containing `package.json`. |
| `runtime_start_failed`   | Check the service log; usually the bundled PostgreSQL or API failed.    |
| `start_timeout`          | Check the service logs; usually Postgres is unreachable.                |
| `KANEO_INCOMPATIBLE`     | The Kaneo API shape changed; check the pinned Kaneo version and DTOs.   |
