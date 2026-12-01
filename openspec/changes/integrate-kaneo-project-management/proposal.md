## Why

AionUi can already create Kaneo-backed assistants, but it cannot show or operate the project management surface those assistants work on. Users must leave the desktop app, open a separately deployed Kaneo web UI, and sign in again to see projects, boards, and tasks. The backend also has no managed local Kaneo service, so trying the integration during development requires manual `docker compose` and `pnpm dev` steps outside AionUi.

This change makes Kaneo project management a first-class AionUi capability: AionUi owns the local Kaneo service lifecycle in development, links AionUi users to Kaneo accounts automatically, and ships native Arco/React project views backed by the Kaneo REST API.

## What Changes

- Add a **Kaneo service lifecycle manager** in the Electron main process. Development builds can start, stop, health-check, and tail a local Kaneo API from a configurable checkout (default `/opt/workspace/kaneo`); production packaging is deliberately out of scope for this milestone, but the provider interface reserves it.
- Add **AionUi-to-Kaneo account linking** in AionCore. On first use, AionCore provisions a Kaneo user for the current AionUi identity through the Kaneo admin account, stores a durable Kaneo API key encrypted at rest, and transparently re-links when the key is revoked or expires.
- Add an **authenticated Kaneo API proxy** in AionCore (`/api/kaneo/*`). The renderer never receives Kaneo session cookies or API keys; AionCore injects credentials, maps errors, and scopes every request to the current AionUi user.
- Add a native **Projects workspace** in the renderer: a top-level Projects entry, project list and creation, Kanban board with column/task drag-and-drop, task detail (title, description, status, priority, assignee, due date, labels), and task comments.
- Add **work views and collaboration** on top of the core workspace: list view, search and filters, activity feed, notifications, and optional time entries.
- Preserve the existing Kaneo assistant, MCP, and credential flows unchanged; the new project surface is additive and reuses the same Kaneo instance/base URL configuration.
- **Non-goals**: bundling Postgres/Kaneo artifacts into production installers, replacing AionCore, reimplementing Kaneo cloud billing/admin/SSO provider configuration, or modifying the upstream Kaneo repository.

## Capabilities

### New Capabilities

- `kaneo-service-lifecycle`: Managed local Kaneo API service for development, including configuration, startup/shutdown, health checks, log capture, and failure diagnostics.
- `kaneo-account-linking`: Mapping between AionUi identities and Kaneo users, admin-assisted provisioning, encrypted credential storage, re-linking, and sign-out.
- `kaneo-project-api`: AionCore-owned authenticated proxy and typed domain API for Kaneo projects, tasks, columns, labels, comments, activity, and notifications.
- `kaneo-project-workspace`: Native Projects navigation, project list/create/edit/archive, Kanban board, and task detail editing.
- `kaneo-task-collaboration`: Task comments, labels, assignees, priority/due date, search/filter, activity feed, and notifications inside the native workspace.
- `kaneo-work-views`: Alternative work views (list, calendar, Gantt) and time entries for the native workspace.

### Modified Capabilities

None. Existing `kaneo-assistant-create-tab`, `kaneo-assistant-workspace`, `kaneo-credential-storage`, `kaneo-environment-manifest`, and `kaneo-session-tooling` requirements remain valid; the new project surface is additive.

## Impact

- **AionUi renderer**: new `renderer/pages/projects/` feature, Sider entry, Router route, SWR-based Kaneo project service, Arco components, dnd-kit board, i18n module `projects` across all supported languages.
- **AionUi main process**: new Kaneo service manager under `process/` with child-process supervision, log capture, health polling, config persistence, and shutdown handling.
- **AionCore (cross-repo dependency)**: new Kaneo link store, admin bootstrap, API-key provisioning, proxy routes, typed DTOs, error mapping, and database migration; requires a new AionCore release and an `aioncoreVersion` bump in `package.json`.
- **Kaneo upstream**: no code changes. Development requires a Kaneo checkout (`/opt/workspace/kaneo` by default), Node 24, `pnpm`, and a reachable Postgres instance configured through `DATABASE_URL`.
- **Security**: Kaneo API keys and admin credentials stay in AionCore/main-process storage; renderer traffic is same-origin AionCore HTTP only. Admin credentials are never exposed to the renderer.
- **Compatibility**: Existing assistant/MCP behavior and stored Kaneo credentials are untouched; disabling the new Projects entry restores the current UI.
