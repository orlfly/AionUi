## Context

AionUi is an Electron application with three relevant surfaces:

- **Renderer** (`packages/desktop/src/renderer/`): React 19, Arco Design, UnoCSS, SWR, i18n, `@dnd-kit`, `react-virtuoso`. It has no Node.js access and talks to AionCore through the HTTP/WS bridge in `common/adapter/ipcBridge.ts`.
- **Electron main** (`packages/desktop/src/process/`): owns window and app lifecycle, native dialogs, the AionCore child process, and filesystem/user-data paths. It is the only place that can supervise a local Kaneo API process.
- **AionCore** (`/opt/workspace/AionCore`, Rust/Axum): owns authentication, storage, assistants, MCP, conversations, and the existing encrypted Kaneo assistant credentials. It is the cross-platform backend used by desktop and WebUI.

The existing Kaneo integration treats Kaneo as an assistant/MCP backend only: `kaneo-assistant-*` specs and `renderer/services/kaneo/` cover role-bound assistants, workspaces, session MCP injection, and encrypted assistant API keys. There is no project-management UI and no managed local Kaneo service.

Kaneo (`/opt/workspace/kaneo`) is a pnpm monorepo with a Node 24 Hono API (`apps/api`), Postgres via Drizzle, and a React web app (`apps/web`). Its API exposes projects, columns, tasks (including `startDate`, `dueDate`, `priority`, `status`, `descriptionDeferred`), comments, labels, activity, notifications, time entries, teams, and an instance health endpoint. Authentication is better-auth with the `admin`, `api-key`, `bearer`, and `username` plugins; the fork seeds an administrator (`admin` / `Kingsware@123` by default) and disables public registration by default. This makes administrator-assisted account provisioning feasible without changing Kaneo.

The chosen approach is **1C + 2B + 3B**: host the local Kaneo dev service from AionUi for development, rebuild the project-management UI natively in AionUi, and link AionUi identities to Kaneo accounts automatically.

## Goals / Non-Goals

**Goals:**

- Provide a one-command development experience: AionUi starts a local Kaneo API from `/opt/workspace/kaneo`, health-checks it, and exposes it in the client.
- Make project management a first-class native AionUi surface (no iframe or embedded Kaneo web UI): projects, board, list, calendar, timeline, task detail, comments, labels, assignees, activity, notifications, and time entries.
- Link each AionUi user to a distinct Kaneo user automatically, with a manual fallback for existing Kaneo accounts.
- Keep Kaneo credentials and administrator secrets server-side in AionCore; the renderer must never receive key material.
- Keep the existing Kaneo assistant/MCP flows working unchanged.

**Non-Goals:**

- Bundling Kaneo, Node, or Postgres into production installers. Production packaging is a follow-up provider implementation.
- Reimplementing Kaneo cloud billing, instance administration, OAuth provider configuration, GitHub/Gitea/GitLab integration setup, or the full team-membership administration UI.
- Replacing the Kaneo web app or modifying the upstream Kaneo repository.
- Delivering bidirectional realtime transport in the first milestone. The event contract is defined, with polling as the initial fallback.
- Automatic Postgres lifecycle management. The service manager verifies and reports database reachability; starting the database remains an operator step in this milestone.

## Decisions

### Decision 1: AionCore is the only Kaneo HTTP client

The renderer will call a new AionCore namespace `/api/kaneo/*`. AionCore resolves the Kaneo base URL and the current user's API key server-side, forwards an allowlisted operation, normalizes the response, and maps errors.

Alternatives considered:

- **Renderer calls Kaneo directly.** Rejected: cross-origin cookie/CORS problems, API key exposure in renderer memory and devtools, and no WebUI consistency.
- **Electron main runs a local proxy.** Rejected: WebUI/remote deployments have no Electron main process, and the proxy would duplicate AionCore auth and storage.
- **Embed the Kaneo web UI in a webview.** Rejected by the selected native-UI approach and because it would keep a second visual language and login surface.

### Decision 2: The managed dev service lives in Electron main, behind a provider interface

A `KaneoServiceProvider` abstraction will have two implementations:

- `ExternalKaneoServiceProvider`: health-checks a configured base URL; never spawns a process. Used in WebUI, remote, and packaged external deployments.
- `DevKaneoServiceProvider`: preflight checks, spawns the local API, captures logs, polls readiness, and stops the child on app quit.

A future `BundledKaneoServiceProvider` can package the API and database without changing the renderer contract.

The service manager will run `pnpm --filter @kaneo/api dev` by default (overridable with `KANEO_DEV_COMMAND`), with `node apps/api/dist/index.js` as an explicit alternative. It will use `spawn` with an argument array and `shell: false`, resolve the package manager per platform, and never interpolate user input into a shell command.

State machine: `stopped -> starting -> running -> stopping -> stopped`, with `failed` reachable from `starting` or `running`. Readiness polls `GET /instance/status` with a bounded timeout. If the configured port is already serving a healthy Kaneo instance, the manager adopts it as `running` instead of spawning a second process; if it is occupied by something else, it fails with `port_in_use` and leaves the process alone.

Configuration lives in a main-process file under `userData` (mode `0600`). The database URL and administrator password are stored encrypted with Electron `safeStorage` when available. The renderer may write them through a write-only IPC call and receives only booleans/redacted values. The same administrator username/password and generated `AUTH_SECRET` are passed to the Kaneo child and to AionCore as environment variables at startup; changing them requires restarting the app, which the settings UI states explicitly.

### Decision 3: AionCore owns the identity link and provisions Kaneo users

A new `kaneo_links` table will store one row per AionUi user:

| Column                     | Purpose                                             |
| -------------------------- | --------------------------------------------------- |
| `user_id`                  | AionUi user id (primary key)                        |
| `kaneo_user_id`            | Kaneo user id                                       |
| `kaneo_username`           | Deterministic Kaneo username                        |
| `kaneo_email`              | Deterministic Kaneo email                           |
| `team_id`                  | Default/personal team id                            |
| `api_key_id`               | Kaneo API key id for revocation                     |
| `api_key_ciphertext`       | Encrypted API key                                   |
| `status`                   | `linked`, `needs_reauth`, or `error`                |
| `warning`                  | Non-blocking warning such as default admin password |
| `last_error`               | Last stable error code                              |
| `created_at`, `updated_at` | Timestamps                                          |

Provisioning sequence for an unlinked user:

1. Sign in to Kaneo as the configured administrator with better-auth username/password and retain the admin cookie.
2. `POST /api/auth/admin/create-user` with deterministic username/email, a random password, display name, and role `user`. If the user already exists, look it up instead of failing.
3. Sign in as the new user and `POST /api/auth/api-key/create` to obtain a durable key.
4. `GET /team`; if the user has no team, `POST /team` to create a personal team owned by that user.
5. Encrypt and store the API key and key id; discard the generated password and admin cookie.

Manual linking uses the same step 3 onward after a user-initiated username/email + password sign-in. The password is used once and never stored.

On upstream 401/403, AionCore performs one single-flight re-link per user (in-memory lock keyed by user id), rotates the API key, and retries once. A second failure marks the link `needs_reauth`. Unlinking deletes the API key where possible and removes the local row without touching Kaneo project data.

Alternatives considered:

- **Store the user's Kaneo password.** Rejected: long-lived secret, no revocation granularity.
- **Use better-auth bearer sessions.** Rejected: expiry and refresh churn; API keys are already supported and used by the assistant flow.
- **Share one admin API key across AionUi users.** Rejected: destroys per-user attribution and isolation.
- **OIDC/SSO between AionUi and Kaneo.** Rejected for this milestone: requires Kaneo provider configuration and is not available in the built-in local setup.

### Decision 4: Explicit proxy endpoints and normalized DTOs

A new AionCore crate (`aionui-kaneo`) will own the Kaneo client, link store, provisioning, and routes. New DTOs go in `aionui-api-types/src/kaneo_project.rs`; the existing `kaneo.rs` credential types remain unchanged.

The proxy is an explicit allowlist, not a wildcard. Representative mapping:

| AionCore route                                | Kaneo operation                                          |
| --------------------------------------------- | -------------------------------------------------------- |
| `GET /api/kaneo/status`                       | `GET /instance/status` plus link state                   |
| `GET /api/kaneo/link`                         | local link state                                         |
| `POST /api/kaneo/link`                        | auto-provision                                           |
| `POST /api/kaneo/link/manual`                 | sign in and issue key                                    |
| `DELETE /api/kaneo/link`                      | revoke and delete                                        |
| `GET /api/kaneo/teams`                        | `GET /team`                                              |
| `GET /api/kaneo/projects`                     | `GET /project`                                           |
| `POST /api/kaneo/projects`                    | `POST /project`                                          |
| `GET /api/kaneo/projects/{id}`                | `GET /project/{id}`                                      |
| `PATCH /api/kaneo/projects/{id}`              | `PUT /project/{id}` (merge current)                      |
| `POST /api/kaneo/projects/{id}/archive`       | `PUT /project/{id}/archive`                              |
| `POST /api/kaneo/projects/{id}/unarchive`     | `PUT /project/{id}/unarchive`                            |
| `DELETE /api/kaneo/projects/{id}`             | `DELETE /project/{id}`                                   |
| `GET /api/kaneo/projects/{id}/board`          | `GET /task/tasks/{projectId}`                            |
| `GET /api/kaneo/projects/{id}/tasks`          | `GET /task/tasks/{projectId}` with filters               |
| `POST /api/kaneo/projects/{id}/tasks`         | `POST /task/{projectId}`                                 |
| `GET /api/kaneo/tasks/{id}`                   | `GET /task/{id}`                                         |
| `PATCH /api/kaneo/tasks/{id}`                 | field endpoints or merged `PUT /task/{id}`               |
| `POST /api/kaneo/tasks/{id}/move`             | `PUT /task/move/{id}`                                    |
| `DELETE /api/kaneo/tasks/{id}`                | `DELETE /task/{id}`                                      |
| `GET/POST /api/kaneo/tasks/{id}/comments`     | `GET/POST /comment/{taskId}`                             |
| `GET /api/kaneo/projects/{id}/columns`        | `GET /column/{projectId}`                                |
| `GET /api/kaneo/teams/{id}/members`           | `GET /team/{teamId}/members`                             |
| `GET /api/kaneo/projects/{id}/activity`       | `GET /activity/{taskId}` per task or project aggregation |
| `GET/PATCH /api/kaneo/notifications`          | `/notification*`                                         |
| `GET/POST /api/kaneo/tasks/{id}/time-entries` | `/time-entry*`                                           |

Field updates use Kaneo's dedicated field endpoints where they exist (status, priority, assignee, due date, title, description). For fields without a dedicated endpoint (for example `startDate`), AionCore fetches the current task, merges the patch, and sends the full update, so concurrent fields are not clobbered by stale client payloads.

Error codes are stable AionCore codes (`KANEO_LINK_REQUIRED`, `KANEO_NEEDS_REAUTH`, `KANEO_NOT_FOUND`, `KANEO_INVALID`, `KANEO_FORBIDDEN`, `KANEO_CONFLICT`, `KANEO_RATE_LIMITED`, `KANEO_UNAVAILABLE`, `KANEO_INCOMPATIBLE`). Unknown upstream fields are ignored; missing required fields produce `KANEO_INCOMPATIBLE` rather than a partial success.

### Decision 5: Native renderer feature with URL-driven state

New feature root: `packages/desktop/src/renderer/pages/projects/` with a small number of children to respect the directory-size rule:

```
pages/projects/
  index.tsx                 # route entry and feature gate
  ProjectsPage.tsx          # project list
  ProjectWorkspacePage.tsx  # view switcher + board/list/calendar/timeline
  components/               # board, list, calendar, timeline, task detail, connection panel
  hooks/                    # SWR hooks, view-state, link state, notifications
  utils/                    # mappers, date-only helpers, optimistic helpers
  styles/                   # CSS Modules for complex layout
```

Data access lives in `renderer/services/kaneoProject/` (`api.ts`, `types.ts`, `keys.ts`, `mutations.ts`) and is exposed through `ipcBridge.kaneoProjects.*` HTTP helpers.

State rules:

- Project id, task id, active view, and filters live in the URL so deep links, back/forward, and notifications work.
- Scroll position and the last active view are persisted per project in `localStorage`; no sensitive data is stored there.
- SWR handles caching, focus/reconnect revalidation, and mutation. Optimistic updates apply to drag-and-drop and inline field edits, with rollback by cache snapshot or revalidation.
- Task detail is a route-driven side panel on desktop and a full-screen view under the mobile breakpoint.
- Board uses `@dnd-kit`; list uses Arco `Table` with virtualization via `react-virtuoso`; calendar and timeline are custom Arco/React layouts.
- Markdown comments reuse the sanitized renderer already used by conversations; raw HTML is not executed.
- All new text goes through a new `projects` i18n module across the 13 configured languages.
- The Projects entry is enabled by default in development and can be disabled with a build/runtime flag; disabling it only hides the UI.

### Decision 6: Realtime contract first, polling first implementation

The first milestone uses SWR revalidation on focus, reconnect, and after mutations, plus a conservative interval while a project is open. The event contract `GET /api/kaneo/events` (SSE) is defined now so the renderer can add an `EventSource` later without changing view models. AionCore will translate Kaneo WebSocket events into normalized events when the upstream channel is available and will report `degraded` otherwise.

SSE was chosen over a renderer-held WebSocket because it passes through the existing AionCore/WebUI reverse proxy, is one-way for this use case, and keeps the Kaneo credential server-side.

### Decision 7: Testing and release sequencing

- AionCore: unit tests for provisioning, encryption, re-link single-flight, error mapping, DTO normalization, and route authorization; integration tests against a mocked Kaneo HTTP server and the real Kaneo OpenAPI fixtures.
- AionUi main: state-machine tests, preflight diagnostics, spawn argument construction, log redaction, shutdown behavior.
- Renderer: hook and component tests for connection gating, board drag/rollback, task-detail unsaved guard, filter persistence, notification deep links, and i18n key coverage.
- End-to-end: Playwright flow against a local Kaneo API with a disposable database, or a mock AionCore if the database is unavailable in CI.
- Release order: AionCore release with the new crate/routes and migration → AionUi `aioncoreVersion` bump → service manager and renderer behind the feature flag → enable by default in development.

## Risks / Trade-offs

- **Kaneo admin API drift** → pin the Kaneo version used in dev, add contract tests from `apps/docs/openapi.json`, and keep the manual-link fallback.
- **Default administrator password** → surface a warning, support env overrides, and restrict automatic provisioning to explicitly configured admin credentials in non-dev environments.
- **Cross-repo release coupling** → AionCore version bump and capability negotiation; an older AionCore makes the Projects entry show a compatibility/connection error rather than crashing.
- **Native UI parity gap** → deliver in milestones (core board/detail/comments first, then list/calendar/timeline/notifications/time), document unsupported admin/integration screens, and keep the Kaneo web app available for advanced operations.
- **Postgres is still required** → preflight detects unreachable database, names `DATABASE_URL`, and shows the exact `docker compose -f compose.local.yml up -d postgres` command; production packaging is deferred.
- **Credential leakage** → API keys and admin passwords never cross the renderer boundary, are encrypted at rest, and are redacted from logs and diagnostics.
- **WebUI multi-user provisioning** → one Kaneo user per AionUi user plus a personal team; admin credentials are shared only inside AionCore. Cross-user access is tested.
- **Date-only timezone bugs** → use explicit date-only parsing/serialization for `startDate`/`dueDate`, with tests across positive and negative UTC offsets.
- **Polling load** → debounce revalidation, revalidate only the open project, and make the event stream the follow-up optimization.
- **Directory growth** → keep `pages/projects/` children under the project limit by grouping view components under `components/` subfolders.
- **i18n cost** → one `projects` module, generated types, and `node scripts/check-i18n.js` in the validation gate.

## Migration Plan

1. Add the AionCore `kaneo_links` migration and new routes; release AionCore.
2. Bump `aioncoreVersion` in AionUi and verify the existing backend startup path still works.
3. Add the main-process service manager and write-only configuration IPC.
4. Add the renderer Projects feature behind the feature flag; keep existing assistants untouched.
5. Validate against a local Kaneo checkout and a disposable database in development.
6. Enable the Projects entry by default in development; keep it configurable for packaged builds until a bundled/external production story exists.

Rollback:

- Disable the Projects feature flag. The navigation entry disappears and direct routes redirect; Kaneo data and assistant integrations are unchanged.
- Unlink is optional and only removes local credentials; it does not delete Kaneo projects or tasks.
- The database migration is additive and leaves existing tables untouched.

## Open Questions

- Should packaged builds eventually bundle Kaneo/Postgres, or always require an externally configured Kaneo instance? This decision is deferred to a follow-up provider design.
- Which Kaneo permission/role matrix should drive disabled controls in the UI? The initial implementation will rely on server-side authorization and map 403s; a full permission map can follow.
- Should a task deep-link to an AionUi assistant conversation or workspace (for example "work on this task")? This is a natural follow-up but out of scope here.
- Should the event stream use SSE at `/api/kaneo/events` or a WebSocket channel on AionCore? SSE is the working assumption; confirm during the realtime milestone.
- Should the personal team be created eagerly during linking or lazily when the first project is created? Eager creation is the working assumption because it gives the user a place to create projects immediately.
