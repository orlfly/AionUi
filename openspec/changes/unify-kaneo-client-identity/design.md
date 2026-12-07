## Context

AionUi and Kaneo currently have separate identities and credential paths.

- Desktop AionUi runs AionCore in `Local` identity mode, where auth middleware injects `system_default_user` and the renderer skips login.
- Projects uses an AionCore Kaneo link that provisions a per-user Kaneo account, creates an API key, and stores it encrypted. The renderer only sees link status.
- The assistant Kaneo tab asks for a base URL and API key, validates them directly against Kaneo, stores the key in AionCore credentials, and injects `KANEO_API_KEY` into the Kaneo MCP process.
- The managed Kaneo service is development-only. Packaged builds use an external provider that can only adopt an already-running instance.
- The vendored Kaneo API still enables the better-auth API-key plugin and requires PostgreSQL.

The requested end state is one product: a login screen backed by Kaneo, a client-supervised local API, assistants that belong to a Kaneo team and resolve that team's projects at runtime, short-lived AionCore-issued tokens for agents, and an API-only Kaneo server.

## Goals / Non-Goals

**Goals:**

- Make Kaneo the only account source and the only project/task backend.
- Require login on every launch and remove the local identity bypass.
- Let local mode start a bundled Kaneo API and PostgreSQL runtime without developer tooling.
- Remove user-facing Kaneo URL, API key, administrator, link, and re-link configuration from Projects and Assistants.
- Replace API keys with short-lived, project-scoped AionCore tokens that Kaneo validates directly.
- Remove the Kaneo web UI and API-key plugin from the vendored API.
- Delete legacy assistant, context, credential, and API-key data in one idempotent migration.

**Non-Goals:**

- Preserve existing local AionUi accounts, sessions, assistants, or API keys.
- Reassign old conversations to the first Kaneo user automatically.
- Provide a full Kaneo user-management UI inside AionUi.
- Support local mode in WebUI.
- Support a remote AionCore that is not paired with the Kaneo deployment.
- Multi-tenant hosting of one local database for unrelated organizations.

## Decisions

### Decision 1: Kaneo session is the identity, mapped to an AionCore user

AionCore adds a Kaneo login endpoint. On success it:

1. Calls Kaneo `POST /api/auth/sign-in/username` or `/api/auth/sign-in/email`.
2. Reads the Kaneo user profile and session cookie from the response.
3. Derives a stable external identity key from `normalized_base_url + kaneo_user_id`.
4. Creates or updates an AionUi user with `user_type = kaneo` and `external_user_id = <identity key>`.
5. Stores the Kaneo session cookie encrypted in a new `kaneo_sessions` row.
6. Issues the existing AionCore access and refresh cookies for the mapped user.

`normalized_base_url` lowercases the scheme and host, removes the default port, removes trailing slashes, and preserves a non-root path only when the deployment is mounted under one. Two Kaneo instances with the same username therefore never collide.

**Alternatives considered:**

- Keep local accounts and bind a Kaneo account to them: rejected because the user asked for Kaneo to replace local accounts.
- Use the Kaneo username as the AionCore user id: rejected because usernames are unique only per instance.
- Pass the Kaneo session cookie to the renderer: rejected because it exposes a full-privilege credential to browser code.

### Decision 2: AionCore is a session-backed proxy and token broker

All project-management traffic continues to go through `/api/kaneo/*`. The proxy resolves the base URL and encrypted session cookie from the authenticated AionCore user, never from the request. A 401/403 from Kaneo becomes `KANEO_NEEDS_LOGIN`.

For agent runtimes, AionCore mints an HS256 JWT:

```json
{
  "iss": "aioncore",
  "aud": "kaneo",
  "sub": "<kaneo user id>",
  "sid": "<aioncore session id>",
  "jti": "<token id>",
  "projectId": "<kaneo project id>",
  "agentRole": "coding",
  "iat": 1760000000,
  "exp": 1760000900
}
```

- TTL: 15 minutes.
- Signing secret: `KANEO_AGENT_TOKEN_SECRET`, provisioned into both AionCore and the Kaneo API. Local mode generates it once and injects it into both child processes.
- Refresh: an opaque 256-bit credential stored hashed in `kaneo_agent_refresh_tokens`, bound to `(user_id, session_id, project_id, role)`, rotated on every use, and revoked on logout, session-generation change, conversation deletion, or replay detection.
- Refresh endpoint: `POST /api/kaneo/agent/refresh`, authenticated by the opaque refresh credential, not by the AionCore session cookie, so the MCP process can call it without browser cookies.

**Alternatives considered:**

- Keep API keys but hide them in the UI: rejected because the API-key module itself is to be removed.
- Asymmetric keys with JWKS: stronger key separation, but adds key distribution and a JWKS fetch path for local and external deployments. Shared HMAC is acceptable because both ends are operated by the same trust domain. Revisit if a hosted multi-tenant Kaneo service is introduced.
- AionCore agent gateway that mimics the whole Kaneo API: rejected because the official Kaneo MCP and skill instructions already target Kaneo paths; validating AionCore tokens in Kaneo is smaller and preserves those paths.

### Decision 3: Kaneo validates AionCore tokens and drops API keys

The vendored Kaneo API's `authenticateApiRequest` keeps its existing order but replaces `verifyApiKey` with `verifyAionCoreToken`:

1. Parse a bearer token.
2. If the token has the AionCore issuer/audience, verify HS256, expiry, and required claims.
3. Resolve the Kaneo user by `sub`, attach the user, role, project id, and token id to the Hono context.
4. If it is not an AionCore token, fall back to the better-auth session cookie or bearer session token.
5. Reject everything else with 401.

`c.get("apiKey")` becomes `c.get("agentToken")` with `{ id, userId, projectId, agentRole, sessionId }`. The project-access and role middleware read the same fields but no longer expect key metadata. The `@better-auth/api-key` plugin, its database hooks, the `x-api-key` fallback, `/api-key/*` routes, and `verify-api-key.ts` are deleted. Legacy keys fail because no verifier remains.

**Alternatives considered:**

- Keep the API-key plugin for compatibility: rejected; the requirement explicitly removes the module.
- Validate AionCore tokens at a separate gateway: rejected because it would require every MCP tool path to be re-exposed and maintained.

### Decision 4: API-only Kaneo build

The vendored Kaneo source drops `apps/web` and the all-in-one image. The API image continues to build `apps/api`, workspace packages, migrations, and agent templates. This reduces image size and removes every browser-facing login, signup, and API-key surface.

`KANEO_CLIENT_URL` becomes optional and is used only for absolute links in emails or device flows; no browser UI is served. `KANEO_API_URL` remains the public API origin. Session login remains enabled because AionCore uses it to establish the user session.

### Decision 5: Local runtime bundles API, Node, and PostgreSQL

Packaged desktop builds add `resources/kaneo-runtime/<platform>-<arch>/` containing:

- `api/` — the built Kaneo API bundle, production `node_modules`, migrations, and agent templates.
- `node/` — the platform Node runtime (reuse the managed-resources Node where the version satisfies Kaneo).
- `postgres/` — `initdb`, `pg_ctl`, `postgres`, and required shared libraries for the platform.
- `manifest.json` — version, hashes, entrypoints, and supported architectures.

At first local start the client:

1. Creates `<userData>/kaneo-runtime/`.
2. Generates a 32-byte database password, a 32-byte `AUTH_SECRET`, and a 32-byte `KANEO_AGENT_TOKEN_SECRET`, stored in a `0600` file.
3. Runs `initdb` into `<userData>/kaneo-runtime/pgdata`.
4. Starts PostgreSQL on a free loopback port with a Unix socket directory under the data root.
5. Creates the `kaneo` role and database.
6. Starts the API with `DATABASE_URL`, `AUTH_SECRET`, `KANEO_AGENT_TOKEN_SECRET`, and a free loopback API port.
7. Waits for `/api/health` and the migration completion marker.
8. Returns the resolved base URL to the login screen.

The runtime is supervised by a new local provider. It stops API then PostgreSQL on quit, restarts each at most three times with backoff, and redacts secrets in logs. The existing external provider remains for external mode.

**Alternatives considered:**

- Require Docker: rejected because desktop installs cannot assume Docker.
- Require a system PostgreSQL: rejected because the request is that the client owns the local service.
- Replace PostgreSQL with SQLite: rejected because the Kaneo schema, migrations, and queries depend on PostgreSQL semantics.
- Download PostgreSQL at first run: rejected for offline installs and supply-chain determinism.

### Decision 6: Login screen owns service selection

The renderer adds an unauthenticated `/login` route outside the main layout. The auth provider no longer bypasses desktop. It calls `GET /api/auth/kaneo/session` and renders the login gate until authenticated.

The login screen has:

- Mode switch: Local / External.
- External base URL field with validation.
- Service readiness indicator and Retry when local mode is selected.
- Username/email and password fields.
- First-run account creation when local `/api/instance/status` reports `hasUsers: false`.
- A link to diagnostics and a local data reset action.

Local mode calls an Electron IPC method that starts the runtime and returns the resolved loopback base URL. External mode sends the normalized URL to AionCore. WebUI hides local mode.

The selected mode and external URL persist in AionCore login preferences for pre-filling, but the password is never stored.

### Decision 7: Assistants resolve projects from their Kaneo team

An assistant never owns a project. The authoritative chain is:

1. `team_agent.localAssistantId` finds the assistant on a Kaneo team roster.
2. `project.team_id` lists that team's projects.
3. The conversation or team runtime selects one project (automatically when the team has one, otherwise from a persisted per-team selection).

`assistantId` is not stored on a Kaneo context: an old `assistantId -> projectId` row must be purged, not read. A context remains the `(projectId, agentRole, instanceId)` execution configuration and workspace cache.

The Kaneo assistant tab calls AionCore endpoints backed by the active session:

- `GET /api/kaneo/projects` for accessible projects.
- `GET /api/kaneo/agent/roles` for roles and templates.
- `GET /api/kaneo/agent/bootstrap?projectId=...` for the manifest.
- `POST /api/kaneo/agent/sessions` to mint the token and refresh credential for a conversation.

Contexts store `{ projectId, projectName, projectSlug, agentRole, instanceLabel, workspace, envHash }`. They store no API key or credential reference; the base URL is derived from the active session. Workspace allocation remains `<userData>/kaneo-workspaces/<projectSlug>/<role>/` with parallel-instance suffixes.

At conversation start AionCore mints the access token, writes the refresh credential to the conversation runtime, and injects:

- `KANEO_API_URL` — the selected Kaneo base URL.
- `KANEO_AGENT_TOKEN` — the short-lived access token.
- `KANEO_AGENT_REFRESH_URL` — AionCore's local refresh endpoint.
- `KANEO_AGENT_REFRESH_TOKEN` — the opaque refresh credential.

The Kaneo MCP reads these variables, sends `Authorization: Bearer $KANEO_AGENT_TOKEN`, and on 401 refreshes once. `KANEO_API_KEY` is no longer read or injected.

### Decision 8: Destructive reset, conversations preserved

Migration `046_kaneo_identity_reset.sql` runs once and:

- Deletes all rows from Kaneo credential, link, context, and cached manifest tables.
- Deletes assistant records and assistant-owned skill bindings created by the legacy Kaneo flow.
- Deletes all stored API-key ciphertexts.
- Marks the legacy `system_default_user` as non-loginable and leaves it only as the internal secret holder.
- Does not delete conversation rows, messages, or files.

Conversations that referenced deleted assistants remain in the database but are not listed for any Kaneo user until a future reassignment tool exists. The application records the reset marker so it cannot run twice.

**Alternatives considered:**

- Adopt all local data into the first Kaneo login (the existing AionPro adoption path): rejected because the user asked to delete assistant data and because account ownership would be ambiguous.
- Delete conversations too: rejected because the request names assistant data, not conversation history.

### Decision 9: Logout, re-login, and failure semantics

- Logout: clear AionCore cookies, delete `kaneo_sessions`, revoke refresh token families, stop the local runtime only if the user chose "stop local service on logout".
- Kaneo 401/403: return `KANEO_NEEDS_LOGIN`; the renderer clears caches, preserves the current route, and shows login.
- Local service failure: return `KANEO_SERVICE_UNAVAILABLE`; login and Projects show diagnostics and Retry.
- Wrong credentials: generic `invalid_credentials`, rate limited by the existing AionCore login limiter keyed by user and client address.
- Session generation change: invalidate AionCore tokens and all agent refresh credentials.

## API Surface

| Method | Path                              | Auth                         | Purpose                                                                   |
| ------ | --------------------------------- | ---------------------------- | ------------------------------------------------------------------------- |
| POST   | `/api/auth/kaneo/login`           | none                         | Authenticate against local/external Kaneo and create the AionCore session |
| POST   | `/api/auth/kaneo/register`        | none, local first-run only   | Create the first local Kaneo administrator                                |
| GET    | `/api/auth/kaneo/session`         | AionCore session             | Return mapped user, service mode, base URL, and readiness                 |
| POST   | `/api/auth/kaneo/logout`          | AionCore session             | Clear AionCore and Kaneo sessions and revoke agent tokens                 |
| POST   | `/api/kaneo/agent/sessions`       | AionCore session             | Mint a project-scoped access token and refresh credential                 |
| POST   | `/api/kaneo/agent/refresh`        | agent refresh credential     | Rotate the refresh credential and return a new access token               |
| GET    | `/api/kaneo/agent/roles`          | AionCore session             | List roles available to the signed-in user                                |
| GET    | `/api/kaneo/agent/bootstrap`      | AionCore session             | Return the project manifest through the session                           |
| GET    | `/api/kaneo/agent/templates`      | AionCore session             | Return legacy role templates                                              |
| GET    | `/api/kaneo/agent/config-package` | AionCore session             | Return the role config package                                            |
| POST   | `/api/kaneo/service/local/start`  | local IPC only               | Start the bundled runtime before login                                    |
| GET    | `/api/kaneo/service/status`       | none                         | Report local/external readiness for the login screen                      |
| POST   | `/api/kaneo/service/reset`        | local session + confirmation | Remove the local data directory                                           |

The existing `/api/kaneo/*` project routes remain, but resolve their credential from `kaneo_sessions`.

## Data Model

`users` gains `user_type = kaneo`. The `external_user_id` column stores `<normalized_base_url>|<kaneo_user_id>`.

```sql
CREATE TABLE kaneo_sessions (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  base_url TEXT NOT NULL,
  kaneo_user_id TEXT NOT NULL,
  kaneo_username TEXT,
  kaneo_email TEXT,
  cookie_ciphertext BLOB NOT NULL,
  expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE kaneo_agent_refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  token_hash BLOB NOT NULL UNIQUE,
  family_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  rotated_at INTEGER
);
```

`kaneo_sessions` never leaves AionCore. `kaneo_agent_refresh_tokens` stores only hashes; the plaintext is returned once to the runtime.

## Risks / Trade-offs

- **Bundling PostgreSQL increases installer size and platform work** → Build and verify per platform, publish hashes in `manifest.json`, and keep external mode available if the local runtime is incomplete.
- **HS256 shared secret** → Both ends are in the same trust domain; document rotation and keep the secret out of logs. Move to asymmetric keys if a hosted Kaneo service is introduced.
- **15-minute access tokens and long-running agents** → MCP refresh on 401, rotate refresh credentials, and cap refresh family lifetime at the AionCore session.
- **Local HTTP is unencrypted** → Bind API and PostgreSQL to loopback only, use random ports, and never expose them on a LAN interface.
- **Destructive migration** → Require a pre-upgrade backup prompt, record a one-shot marker, and document that rollback restores the previous database and client version.
- **Conversation ownership after reset** → Conversations remain but are not listed. Provide a future reassignment tool rather than silently assigning them to the first login.
- **Kaneo API token validation divergence** → Keep a single verifier module and contract tests that compare AionCore-issued claims with Kaneo's required claims.
- **External deployments need the shared secret** → Document `KANEO_AGENT_TOKEN_SECRET` as a required deployment value and fail closed when it is missing.
- **Removing the web UI** → Users can no longer self-serve signup or password reset through a browser. External deployments need an admin path for account lifecycle; local mode creates its first account in the client.

## Migration Plan

1. Ship the new client and AionCore with the reset migration behind a database schema version check.
2. On first launch, show a blocking notice that local accounts, assistants, Kaneo links, credentials, and API keys will be deleted; require confirmation and offer a database backup path.
3. Run the reset, delete legacy Kaneo tables/rows, and mark `system_default_user` non-loginable.
4. Show the login screen. Local users create the first local account or sign in; external users sign in with existing Kaneo accounts.
5. Keep external mode available so an operator can verify the Kaneo deployment before creating local data.
6. Rollback requires restoring the pre-upgrade AionUi database and the previous client version. Kaneo project data is unaffected because the reset only touches AionCore-local identity and assistant rows.

## Open Questions

- None blocking.
- Future work: a conversation reassignment tool and an in-client Kaneo user administration surface for local multi-user installations.
