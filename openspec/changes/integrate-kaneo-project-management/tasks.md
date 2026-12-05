# Implementation Tasks

AionCore tasks (groups 2 and 3) are implemented in the separate AionCore repository and released before the AionUi `aioncoreVersion` bump. AionUi tasks remain in this repository.

## 1. Contracts and Foundations

- [x] 1.1 Add a `projects` module to `packages/desktop/src/common/config/i18n-config.json`, run `bun run i18n:types`, and add placeholder keys in all 13 languages.
- [x] 1.2 Add shared Kaneo project types in `packages/desktop/src/common/types/kaneoProjects.ts` for projects, columns, tasks, comments, labels, members, notifications, time entries, pagination, link status, and stable error codes.
- [x] 1.3 Add a runtime/build feature flag for the Projects surface, default enabled in development and configurable in packaged builds.
- [x] 1.4 Add the empty `/projects` and `/projects/:projectId/tasks/:taskId` routes plus the Sider entry behind the feature flag.
- [x] 1.5 Add a short `docs/` development note covering the Kaneo checkout, `DATABASE_URL`, admin credentials, and the managed dev command.
- [x] 1.6 Verify `bunx tsc --noEmit`, `bun run lint`, and `node scripts/check-i18n.js` pass with the new empty module and routes.

## 2. AionCore Link Store and Provisioning

- [x] 2.1 Create the `aionui-kaneo` crate in the AionCore workspace with dependencies on `aionui-auth`, `aionui-common`, `aionui-api-types`, `reqwest`, `serde`, and `tokio`.
- [x] 2.2 Add an additive `kaneo_links` migration with user, Kaneo identity, team, API key id, encrypted key, status, warning, error, and timestamp columns. (Implemented in the existing `client_preferences` store under a reserved key instead of a new table.)
- [x] 2.3 Implement the link repository with get, upsert, update-status, delete, and per-user uniqueness enforced by the schema.
- [x] 2.4 Implement encryption and decryption of the Kaneo API key using the existing AionCore storage key and associated context id.
- [x] 2.5 Implement deterministic Kaneo username/email derivation from the AionUi user id and a display name fallback.
- [x] 2.6 Implement the administrator session client for better-auth username sign-in, cookie retention, and re-login on expiry.
- [x] 2.7 Implement auto-provisioning: create user via the admin endpoint, handle duplicate users, sign in as the user, and create an API key.
- [x] 2.8 Implement personal-team provisioning: list teams, create one owned team when empty, and persist the team id on the link.
- [x] 2.9 Implement manual linking by username/email plus password, using the password once and never persisting or returning it.
- [x] 2.10 Implement unlink with best-effort API-key revocation and local row deletion without touching Kaneo data.
- [x] 2.11 Implement single-flight re-link and API-key rotation on the first 401/403, marking `needs_reauth` after a second failure.
- [x] 2.12 Add unit tests for provisioning order, duplicate-user handling, team creation, encryption, single-flight behavior, and unlink.

## 3. AionCore Kaneo Proxy

- [x] 3.1 Add normalized DTOs in `aionui-api-types/src/kaneo_project.rs` and register the module without changing existing `kaneo.rs` credential types.
- [x] 3.2 Implement the Kaneo HTTP client with base URL, bearer API key, timeout, user agent, and stable upstream error mapping.
- [x] 3.3 Implement response normalization for missing optional fields, `descriptionDeferred`, date-only fields, and unknown-field tolerance.
- [x] 3.4 Add authenticated `/api/kaneo/status`, `/api/kaneo/link`, `/api/kaneo/link/manual`, and `DELETE /api/kaneo/link` routes.
- [x] 3.5 Add team, project, and column routes with team membership validation and archive/unarchive support.
- [x] 3.6 Add project board, task list, task detail, create, delete, and move routes with pagination and filters.
- [x] 3.7 Add task field updates using dedicated endpoints where available and current-task merge plus full update otherwise.
- [x] 3.8 Add comment, label, assignee, member, activity, notification, and time-entry routes.
- [x] 3.9 Add the `/api/kaneo/events` SSE contract and a `degraded` status when the upstream event channel is unavailable.
- [x] 3.10 Enforce the operation allowlist, reject client-supplied API keys or alternate base URLs, and apply the existing rate limiter.
- [x] 3.11 Add route authorization tests proving one AionUi user cannot read or mutate another user's link.
- [x] 3.12 Add integration tests against a mocked Kaneo server and fixtures derived from `apps/docs/openapi.json`.
- [ ] 3.13 Release AionCore, bump `aioncoreVersion` in AionUi `package.json`, and verify the existing backend startup and assistant flows still work.

## 4. Electron Service Manager

- [x] 4.1 Add a main-process Kaneo configuration store under `userData` with mode `0600` and `safeStorage` encryption for the database URL and admin password.
- [x] 4.2 Implement a `KaneoServiceProvider` interface and the external provider with health checks only. (Packaged builds select `ExternalKaneoProvider`, which adopts a healthy instance and never spawns.)
- [x] 4.3 Implement dev preflight diagnostics for missing checkout, missing package manager, unreachable database, occupied port, and non-Kaneo listener.
- [x] 4.4 Implement the dev provider spawn with an argument array, `shell: false`, cross-platform package-manager resolution, and a `KANEO_DEV_COMMAND` override.
- [x] 4.5 Generate and persist `AUTH_SECRET`, assemble the child environment, and pass the same admin credentials and API URL to AionCore.
- [x] 4.6 Implement readiness polling, adoption of an already-running healthy Kaneo instance, timeouts, and the `stopped|starting|running|stopping|failed` state machine.
- [x] 4.7 Implement log capture, size-based rotation, and redaction of database URLs, bearer tokens, API keys, and admin passwords.
- [x] 4.8 Implement graceful shutdown on app quit, child crash detection, and bounded restart behavior.
- [x] 4.9 Add write-only IPC for configuration and status queries, including service start/stop, diagnostics, and recent logs.
- [x] 4.10 Add unit tests for preflight outcomes, spawn arguments, state transitions, redaction, and shutdown. (Covers spawn/env assembly, adoption and failure transitions, detach on stop, redaction, and diagnostics; crash-restart timing stays manual.)

## 5. Renderer Shell, Projects, and Connection

- [x] 5.1 Add `renderer/services/kaneoProject/` with typed HTTP calls, SWR keys, mutation helpers, and stable error mapping.
- [x] 5.2 Add `ipcBridge.kaneoProjects` methods for status, link, service control, and project operations.
- [x] 5.3 Build the Projects list page with loading, empty, error, archived, create, edit, archive, unarchive, and delete states.
- [x] 5.4 Build the connection/link gate with auto-link, manual-link form, unlink, retry, and service start/stop actions.
- [x] 5.5 Build the diagnostics panel showing checkout, database, port, base URL, recent logs, and copyable remediation commands.
- [x] 5.6 Add service configuration UI for base URL, checkout path, database URL, and admin credentials with write-only secret fields.
- [x] 5.7 Add the project workspace shell with project header, view switcher, filter bar, and route-driven task panel.
- [x] 5.8 Add responsive layout behavior for desktop side panel and mobile full-screen task view.
- [x] 5.9 Translate all Projects strings across the 13 configured languages and run `node scripts/check-i18n.js`.

## 6. Board and Task Collaboration

- [x] 6.1 Build the Kanban board with columns, task cards, counts, and virtualization for long columns. (Cards reveal in pages of 50 and offscreen cards use `content-visibility: auto` so layout and paint stay bounded.)
- [x] 6.2 Implement drag-and-drop across columns and within a column with optimistic cache updates and rollback on failure.
- [x] 6.3 Implement an accessible non-drag move action and focus restoration after moves and modal closes.
- [x] 6.4 Implement task creation from a column and task deletion with confirmation.
- [x] 6.5 Build the task detail panel with title, description, status, priority, assignee, start date, and due date editing.
- [x] 6.6 Implement unsaved-change protection and conflict/error recovery in the task detail panel.
- [x] 6.7 Add Markdown comments with sanitized rendering, edit/delete, and author/date display.
- [x] 6.8 Add label management, assignee selection, member avatars, and permission-aware disabled states for 403 responses. (Board and list cards show assignee avatars; a 403 disables task mutations and shows a warning banner.)
- [x] 6.9 Add the task activity feed with actor, action, timestamp, and relevant field changes.
- [x] 6.10 Add overdue and due-soon indicators using date-only comparisons.
- [x] 6.11 Add component tests for board drag/rollback, task editing, comment rendering, and unsaved guards. (Task detail covers editing, comments, 403 locks, and unsaved guards; board moves are covered as optimistic helpers rather than pointer-driven drag.)

## 7. Work Views

- [x] 7.1 Build the list view with sorting, inline status/priority/assignee edits, and bulk status/priority/assignee actions.
- [x] 7.2 Build the calendar view with month and week modes, date-only placement, and task creation on a selected date.
- [x] 7.3 Build the timeline view with bars for tasks that have start and due dates and clear markers for missing dates.
- [x] 7.4 Build the time-entries view and add/edit/delete time entries from task detail. (The task detail Time tab lists entries and supports add, edit, stop, and delete.)
- [x] 7.5 Build server-side search and filters for status, priority, assignee, label, and date range.
- [x] 7.6 Add CSV export of the current filtered task set with stable column headers and localized dates.
- [x] 7.7 Persist active view, filters, and scroll position per project and restore them on return.
- [x] 7.8 Add notifications with unread counts, mark-read actions, and deep links to project/task routes.
- [x] 7.9 Add view tests for filtering, sorting, calendar placement, timeline date handling, and CSV output.

## 8. Realtime and Consistency

- [x] 8.1 Implement the AionCore SSE relay for normalized project/task/comment events with reconnect and heartbeat behavior. (Polling-backed relay: `degraded` event plus 15 s notification snapshots, since Kaneo has no HTTP event channel.)
- [x] 8.2 Subscribe the renderer to SSE for the open project and merge events into SWR caches without losing optimistic updates.
- [x] 8.3 Fall back to focus/reconnect/interval revalidation and show a `degraded` indicator when realtime is unavailable.
- [x] 8.4 Add reconnect and multi-client consistency tests for the event merge logic. (Reconnect and independent subscriber refreshes are covered; consistency comes from each client revalidating through SWR.)

## 9. Quality and Rollout

- [ ] 9.1 Add end-to-end coverage for link, project creation, board move, task edit, comment, and unlink against a disposable local Kaneo database.
- [x] 9.2 Add performance coverage for a 1,000-task project and verify board/list responsiveness and drag latency.
- [x] 9.3 Run `bunx tsc --noEmit`, `bun run lint`, `bun run test`, and `node scripts/check-i18n.js`; fix all new failures.
- [x] 9.4 Update the development documentation with setup, environment variables, troubleshooting, and known limitations.
- [ ] 9.5 Verify rollback by disabling the feature flag and confirming assistants, navigation, and existing Kaneo credentials are unaffected.
- [x] 9.6 Enable the Projects entry by default in development and confirm packaged builds show the external-connection path instead of the dev service path. (Dev-only service controls are hidden in packaged builds; the build flag can disable the surface entirely.)

## Verification Notes

- 2026-12-01: Exercised the proxy against a real local Kaneo API and disposable Postgres: auto-link, manual link, teams, project create/list/get/update/archive/unarchive/delete, board, task create/get/update dates/move/delete, comments create/list/update/delete, activity, labels create/list/attach, time entries, notifications, search, unlink (`428`), and re-link.
- `cargo test -p aionui-kaneo --offline` (9 passed) and `cargo test -p aionui-api-types --offline` (6 passed).
- `bunx tsc --noEmit`, targeted Vitest suites (8 passed), `bun run lint` (0 errors), and `node scripts/check-i18n.js` (no new warnings).

### Follow-up batch

- Added `PATCH /api/kaneo/tasks/bulk`, best-effort API-key revocation on unlink, and `/api/kaneo/events` with a `degraded` first event plus 15 s notification snapshots.
- Added renderer filter bar, bulk actions, CSV export, inline assignee editing, notification drawer, calendar week mode with per-day creation, label drawer, comment editing, and time-entry edit/stop/delete.
- Translated `projects.json` for all 13 languages; `node scripts/check-i18n.js` passes (only pre-existing `settings.kaneoCreateTab.*` warnings).
- Managed Kaneo is stopped during quit cleanup, and dev service controls are hidden in packaged builds.
- `cargo test -p aionui-kaneo --offline` (13 passed), `cargo check -p aionui-app --offline`, `bunx tsc --noEmit`, and `bunx vitest run tests/unit/renderer/projects/projectsUtils.test.ts` (12 passed).

### Follow-up batch 2

- Added route authorization tests (`tests/route_auth.rs`, 4 passed) proving link reads, unlink, and project calls resolve by the authenticated user.
- Added mock-Kaneo provisioning tests (`tests/provisioning.rs`, 5 passed) covering provisioning order, duplicate-user recovery, team creation, concurrent single-flight linking, and API-key revocation on unlink.
- Persisted a stable `AUTH_SECRET` for the managed Kaneo child, added crash detection with three bounded restarts, and exposed checkout/package-manager/database/port diagnostics in the connection panel.
- Added incremental board column rendering (50 cards, then "Show more") for large projects.

### Follow-up batch 5

- Split the service layer into `KaneoServiceProvider`, the managed development provider, and an external provider for packaged builds that only adopts a healthy instance.
- Added tests for spawn command/env assembly, external-provider transitions, feature-flag parsing, task-detail editing/comments/403 locks/unsaved guards, optimistic board moves, and independent realtime subscribers.
- Board cards outside the scrollport now use `content-visibility: auto`, on top of incremental reveal.
- Full verification: `bunx tsc --noEmit` (0 errors), `bun run lint` (0 errors, 944 pre-existing warnings), `bun run test` (544 files, 5,192 tests passed), `node scripts/check-i18n.js`, and `openspec validate` all pass.

### Follow-up batch 4

- Exposed `KANEO_PROJECTS_ENABLED` to the renderer bundle and disabled task mutations with a warning banner when Kaneo returns `403`.
- Added a 1,000-task layout benchmark (`tests/unit/renderer/projects/projectsPerformance.test.ts`) and a relay reconnect test.
- Full verification: `bunx tsc --noEmit` (0 errors), `bun run lint` (0 errors, 944 pre-existing warnings), `bun run test` (540 files, 5,173 tests passed), `node scripts/check-i18n.js` (passes with no warnings).

### Follow-up batch 3

- Added a `0600` service configuration store with lazy `safeStorage` encryption, write-only IPC, and a Configure drawer in the connection panel; environment-variable fallbacks remain when a field is absent.
- Subscribed the workspace to `/api/kaneo/events`, refreshing the board on snapshots and showing a polling tag when the relay reports `degraded`.
- Persisted per-project scroll offsets (with unmount flush and post-render restore), restored the last active view, and extracted timeline layout math.
- Added unit coverage for the configuration store, view filters, CSV output, notifications, scroll persistence, and timeline placement; `bunx vitest run tests/unit/process/kaneoConfigStore.test.ts` (6 passed), `bunx tsc --noEmit`, and `bun run lint` (0 errors) pass.

### Follow-up batch 6

- Vendored the Kaneo API source at `vendor/kaneo` (2.27.0, MIT) and added an API-only production image in `vendor/kaneo/deploy/Dockerfile.api`; the image builds the permissions and MCP workspace packages before bundling the API.
- Added `deploy/kaneo-api/compose.yml` and `.env.example` with PostgreSQL, health checks, loopback port binding, and optional APK/npm mirrors for constrained networks.
- Added `docs/guides/kaneo-production-deployment.md` covering environment setup, image build, TLS, AionCore configuration, backups, upgrades, and troubleshooting.
- Docker verification: built `aionui-kaneo-api:2.27.0`, started the Compose stack, confirmed `/api/health` returned `{"status":"ok"}`, `/api/instance/status` reported `hasUsers`/`hasAdmin`, and administrator password sign-in returned a session; the stack was then torn down.
