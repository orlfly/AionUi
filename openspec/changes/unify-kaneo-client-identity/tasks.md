## 1. Data Model and Destructive Reset

- [x] 1.1 Add `kaneo` to the AionCore `UserType` enum and map it through the user repository, API DTOs, and type strings.
- [x] 1.2 Add the `kaneo_sessions` table for encrypted base URL, Kaneo user id, profile fields, cookie ciphertext, and expiry.
- [x] 1.3 Add the `kaneo_agent_refresh_tokens` table with hashed token, family id, scope, and expiry columns.
- [x] 1.4 Write the one-shot reset migration that deletes assistant records, Kaneo contexts, links, credentials, cached manifests, and API-key ciphertexts.
- [x] 1.5 Mark `system_default_user` non-loginable while retaining its JWT and encryption secret columns for internal key storage.
- [x] 1.6 Add a migration marker so the reset cannot run twice.
- [x] 1.7 Add migration tests covering a fresh database, a legacy local database, and a second startup after reset.
- [x] 1.8 Add a pre-upgrade backup prompt and a documented manual backup path before the reset runs. (Implemented as a fail-closed automatic snapshot plus a documented restore path.)

## 2. AionCore Kaneo Login and Session

- [x] 2.1 Add `POST /api/auth/kaneo/login` accepting service mode, optional external base URL, and username/email plus password.
- [x] 2.2 Implement Kaneo sign-in by username and by email, capturing the session cookie and profile without persisting the password.
- [x] 2.3 Implement base URL normalization and the `normalized_base_url|kaneo_user_id` external identity key.
- [x] 2.4 Create or update the mapped AionUi user with `user_type = kaneo`.
- [x] 2.5 Encrypt and persist the Kaneo session cookie; never return it over IPC or HTTP.
- [x] 2.6 Issue the existing AionCore access and refresh cookies for the mapped user.
- [x] 2.7 Add `GET /api/auth/kaneo/session` returning mapped user, service mode, base URL, and readiness.
- [x] 2.8 Add `POST /api/auth/kaneo/logout` clearing AionCore cookies, deleting the Kaneo session, and revoking agent refresh tokens.
- [x] 2.9 Add `POST /api/auth/kaneo/register` for first-run local account creation only when the instance reports no users.
- [ ] 2.10 Remove the desktop `AuthIdentityMode::Local` authentication bypass and make desktop use user-session middleware.
- [x] 2.11 Remove administrator-assisted provisioning, manual linking, automatic re-link, link status, and credential storage code paths.
- [ ] 2.12 Add login rate limiting keyed by mapped identity and client address, with `Retry-After` responses.
- [ ] 2.13 Add tests for valid login, invalid login, unreachable service, first-run account creation, repeated login mapping, two users, and logout.

## 3. AionCore Token Broker

- [x] 3.1 Implement HS256 access-token signing with issuer `aioncore`, audience `kaneo`, and claims `sub`, `sid`, `jti`, `projectId`, `agentRole`, `iat`, `exp`.
- [x] 3.2 Set the access-token TTL to 15 minutes and require `KANEO_AGENT_TOKEN_SECRET` at startup for local mode and external mode.
- [x] 3.3 Add `POST /api/kaneo/agent/sessions` that mints an access token and opaque refresh credential for a project/role/instance.
- [x] 3.4 Add `POST /api/kaneo/agent/refresh` that validates, rotates, and returns a new access token and refresh credential.
- [x] 3.5 Store refresh credentials only as hashes and bind them to user, AionCore session id, project, role, and family.
- [x] 3.6 Revoke refresh families on logout, session-generation change, conversation deletion, and replay detection.
- [x] 3.7 Add token redaction to logs, diagnostics, and error payloads.
- [ ] 3.8 Add tests for issuance, expiry, cross-project rejection, refresh rotation, replay detection, logout revocation, and forbidden role.

## 4. Vendored Kaneo API Changes

- [x] 4.1 Add `verifyAionCoreToken` that validates issuer, audience, HS256 signature, expiry, and required claims.
- [x] 4.2 Replace API-key verification in `authenticateApiRequest` with AionCore token validation while preserving session-cookie fallback.
- [ ] 4.3 Replace the `apiKey` Hono context variable with `agentToken` and update project/role middleware consumers.
- [x] 4.4 Remove the `@better-auth/api-key` plugin, database hooks, `/api-key/*` routes, `x-api-key` fallback, and `verify-api-key.ts`.
- [ ] 4.5 Remove the Kaneo web app from the vendored source and API image; keep API, migrations, workspace packages, and agent templates.
- [ ] 4.6 Remove API-key management screens, routes, and settings from the vendored web assets if any remain.
- [ ] 4.7 Add `KANEO_AGENT_TOKEN_SECRET` and optional `KANEO_API_URL` configuration with fail-closed startup validation.
- [ ] 4.8 Add tests for valid token, forged signature, wrong issuer/audience, expired token, cross-project access, legacy API key rejection, and session login.
- [ ] 4.9 Update the vendored Kaneo image build to produce an API-only image and verify `/api/health` plus an authenticated project call.

## 5. Local Runtime and PostgreSQL

- [ ] 5.1 Add a `kaneo-runtime` packaging pipeline that stages the API bundle, production dependencies, migrations, templates, Node runtime, and PostgreSQL binaries per platform.
- [ ] 5.2 Add `manifest.json` with runtime version, file hashes, entrypoints, and supported platform/architecture pairs.
- [ ] 5.3 Implement first-run data directory creation and `0600` secret generation for database, `AUTH_SECRET`, and `KANEO_AGENT_TOKEN_SECRET`.
- [ ] 5.4 Implement `initdb`, PostgreSQL start/stop, role/database creation, and loopback port selection.
- [ ] 5.5 Implement API start/stop with resolved `DATABASE_URL`, `AUTH_SECRET`, `KANEO_AGENT_TOKEN_SECRET`, and loopback base URL.
- [ ] 5.6 Implement readiness that waits for migrations and `/api/health` before enabling login.
- [ ] 5.7 Implement bounded restart for API and PostgreSQL with backoff and degraded-state reporting.
- [ ] 5.8 Implement shutdown ordering that stops the API before PostgreSQL and terminates process trees on quit.
- [ ] 5.9 Implement diagnostics for runtime assets, data directory, ports, migrations, health, and last error.
- [ ] 5.10 Implement a confirmed local data reset action.
- [ ] 5.11 Keep the external provider for external mode and ensure it never spawns local processes.
- [ ] 5.12 Add tests for first run, subsequent run, occupied ports, missing assets, API crash, database crash, shutdown order, and reset.
- [ ] 5.13 Verify packaged installers on Linux, macOS, and Windows for local mode start, login, project access, and quit cleanup.

## 6. Renderer Login and Auth Gate

- [x] 6.1 Add an unauthenticated `/login` route outside the main layout and route unauthenticated users there.
- [x] 6.2 Remove the desktop `isDesktopRuntime` short-circuit from `AuthContext`; call `GET /api/auth/kaneo/session` in all modes.
- [x] 6.3 Implement the login form with Local/External mode, external URL validation, username/email, password, and submit state.
- [ ] 6.4 Start the local runtime through Electron IPC when local mode is selected and show readiness until healthy.
- [x] 6.5 Show first-run account creation when local mode reports `hasUsers: false`.
- [ ] 6.6 Persist and pre-fill the last service mode and external URL without storing the password.
- [ ] 6.7 Handle `KANEO_NEEDS_LOGIN` globally by clearing session-dependent caches and redirecting to login with the current route preserved.
- [ ] 6.8 Add logout to the account menu and clear renderer caches on success.
- [ ] 6.9 Add login/logout/route-guard tests for desktop and WebUI modes.
- [x] 6.10 Add all login, service, error, and reset strings to all 13 locales and run the i18n validation.

## 7. Assistants and Projects Without Credentials

- [x] 7.1 Remove base URL, API key, Connect, key validation, and credential hand-off from the Kaneo assistant tab.
- [x] 7.2 Load projects and roles through AionCore session endpoints.
- [ ] 7.3 Create contexts with project, role, instance label, workspace, and manifest hash only.
- [ ] 7.4 Remove `baseUrl`, `apiKey`, and credential references from existing context and assistant DTOs and storage.
- [x] 7.5 Remove the Projects connection panel's URL, API key, administrator, link, re-link, and unlink controls.
- [ ] 7.6 Gate Projects by login and service state; show Retry and diagnostics on service failure.
- [x] 7.7 Remove administrator, link, and credential IPC providers and renderer hooks.
- [x] 7.8 Update assistant creation, workspace allocation, and project workspace tests for the session-only model.
- [ ] 7.9 Remove the old connection/credential strings from all locales and add service-only replacements.
- [ ] 7.10 Verify project create/list/board/task flows work with only a login session.

## 8. MCP and Agent Runtime

- [x] 8.1 Change session MCP configuration to inject `KANEO_API_URL`, `KANEO_AGENT_TOKEN`, `KANEO_AGENT_REFRESH_URL`, and `KANEO_AGENT_REFRESH_TOKEN`.
- [ ] 8.2 Remove `KANEO_API_KEY` and `envRef` credential resolution from MCP spawn paths.
- [x] 8.3 Update the vendored Kaneo MCP to read the access token and refresh once on 401.
- [x] 8.4 Ensure refresh credentials are written to a runtime-only location, not assistant records or prompts.
- [ ] 8.5 Revoke and stop the MCP process on conversation deletion and logout.
- [x] 8.6 Update skill adaptation text to reference host-managed authentication instead of `KANEO_API_KEY`.
- [ ] 8.7 Add tests for token injection, refresh-on-401, refresh failure, session end, and log redaction.

## 9. Verification, Documentation, and Rollout

- [ ] 9.1 Run `cargo fmt --all` and `cargo test -p aionui-auth -p aionui-kaneo -p aionui-app --offline`.
- [x] 9.2 Run `bunx tsc --noEmit`, `bun run lint`, `bun run test`, and `node scripts/check-i18n.js`.
- [x] 9.3 Validate `openspec validate "unify-kaneo-client-identity"`.
- [ ] 9.4 Add an end-to-end test covering local start, first-run account creation, login, project create, assistant create, MCP tool call, token refresh, logout, and re-login.
- [ ] 9.5 Add an external-mode end-to-end test covering login, project access, assistant creation, token refresh, and logout.
- [x] 9.6 Update `docs/guides/kaneo-projects.md` and `docs/guides/kaneo-production-deployment.md` for login, token-broker, API-only, and local-runtime behavior.
- [x] 9.7 Document `KANEO_AGENT_TOKEN_SECRET` distribution for external deployments and secret rotation.
- [x] 9.8 Document the destructive reset, backup requirement, rollback limits, and conversation ownership limitation.
- [ ] 9.9 Build and smoke-test Linux, macOS, and Windows installers with the bundled runtime.
- [x] 9.10 Record verification evidence in the change's notes before requesting archive.
