## Why

AionUi and Kaneo currently behave as two disconnected systems. Users must configure a Kaneo API URL and API key in the assistant tab and again in the Projects panel, AionCore keeps a second local account model, and packaged builds cannot start a local Kaneo API. This duplicates identity, leaks credential-management work to the user, and prevents the Projects workspace from feeling like a native part of AionUi.

This change makes Kaneo the single account and project backend for AionUi, with AionCore as the trusted token broker and local service supervisor.

## What Changes

- **Login gate at startup**: AionUi shows a Kaneo login screen before the main UI. The user chooses a local or external service, enters the API address for an external service, and signs in with Kaneo credentials. Local mode starts the bundled Kaneo API and its local PostgreSQL runtime before authentication.
- **Kaneo accounts replace local AionUi accounts**: AionCore maps each Kaneo user to an AionUi user, stores the Kaneo session encrypted, and issues the existing AionCore access/refresh session. The desktop `system_default_user` authentication bypass and the administrator-assisted Kaneo provisioning flow are removed.
- **Short-lived agent tokens**: AionCore signs project-scoped, short-lived tokens for assistant runtimes. The vendored Kaneo API validates those tokens directly; agent MCP processes refresh them through AionCore. API-key creation and validation are removed from the Kaneo API.
- **Assistants belong to teams, projects belong to teams**: The Kaneo assistant creation tab no longer asks for a base URL or API key. Assistants carry only their role and team membership; the project is resolved from the team's projects when a conversation or team runtime starts.
- **Projects need no connection settings**: The Projects workspace uses the current login session. It no longer renders base URL, API key, administrator, link, or re-link controls. Losing the session sends the user back to the login screen.
- **API-only Kaneo server**: The vendored Kaneo web UI and API-key plugin are removed. The server keeps session login for AionCore and accepts AionCore-signed tokens for agent traffic.
- **Packaged local runtime**: The client bundles the Kaneo API server, Node runtime, and a local PostgreSQL runtime so local mode works without Docker, pnpm, or a system Postgres install. Service lifecycle, health, logs, crash restart, and shutdown are owned by the client.
- **BREAKING**: Existing local AionUi accounts are no longer usable for login. Legacy assistant records, Kaneo contexts, credential records, and API-key records are deleted by a one-time migration. Existing conversations remain on disk but are not reassigned to a Kaneo account.

## Capabilities

### New Capabilities

- `kaneo-identity-session`: Startup login gate, local/external service selection, Kaneo credential authentication, AionCore user mapping, session lifecycle, logout, and session-loss handling.
- `kaneo-agent-token-broker`: AionCore-signed short-lived project-scoped tokens for assistant/MCP access, refresh and revocation, and Kaneo-side validation.
- `kaneo-local-service-runtime`: Packaged local Kaneo API and PostgreSQL runtime, first-run data directory provisioning, startup before login, health, restart, shutdown, and diagnostics.

### Modified Capabilities

- `kaneo-account-linking`: Administrator-assisted linking, manual linking, API-key storage, and automatic re-link are replaced by the Kaneo login session.
- `kaneo-credential-storage`: API-key persistence in AionCore is removed. Session credential storage is owned by `kaneo-identity-session`.
- `kaneo-assistant-create-tab`: The base URL and API-key fields, key validation, and key hand-off are removed. Project and role selection use the active session.
- `kaneo-environment-manifest`: Manifest, template, and config-package reads use the AionCore session and no longer accept an API key or user-supplied base URL.
- `kaneo-project-api`: The proxy resolves credentials from the logged-in Kaneo session instead of a per-user link and API key; re-link is replaced by re-login.
- `kaneo-project-workspace`: The connection panel no longer exposes API URL, link, or re-link controls. Login state and local service state gate the workspace.
- `kaneo-service-lifecycle`: Local mode supports packaged API and PostgreSQL provisioning, starts before login, and exposes user-facing service status without development checkout assumptions.
- `kaneo-session-tooling`: Agent MCP configuration carries a short-lived Kaneo token and refresh capability instead of an API-key env reference.

## Impact

- **AionUi renderer**: new login route and auth gate, removal of connection/config panels, assistant tab simplification, i18n for all 13 locales.
- **Electron main**: packaged Kaneo API runtime, bundled PostgreSQL lifecycle, service configuration reduced to local/external selection, new IPC for login-time service start.
- **AionCore auth**: Kaneo login endpoint, user mapping, session cookie storage, removal of local identity bypass and admin provisioning, one-time destructive migration.
- **AionCore Kaneo**: session-backed proxy, token broker endpoints, token refresh/revocation, removal of API-key/link flows.
- **Vendored Kaneo API**: API-only build, API-key plugin removal, AionCore token verification, session login retained, web UI deleted.
- **Packaging**: additional Node/Kaneo/PostgreSQL resources per platform, installer size increase, first-run database initialization.
- **Compatibility**: existing local accounts, API keys, Kaneo links, and assistant definitions are not migrated. WebUI uses the same Kaneo login flow; each browser session has its own login.

## Open Questions

- None blocking. WebUI uses the same identity flow as desktop; each session is independent.
