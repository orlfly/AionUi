# Verification notes

Recorded 2026-12-03.

## Implemented in this pass

- Session-only assistant creation: project + role, no base URL or API key.
- AionCore session endpoints for bootstrap, roles, templates, and config package.
- Removed the credential bridge, Projects link mutations, and legacy credential
  hand-off from the renderer.
- Session MCP injection with `KANEO_AGENT_TOKEN` plus rotating refresh
  credentials; vendored Kaneo MCP refreshes once on 401.
- Skill text now describes host-managed authentication.
- Automatic `VACUUM INTO` snapshot before the destructive identity reset.

## Checks run

| Check                                                               | Result                                                                                          |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `bunx tsc --noEmit`                                                 | pass                                                                                            |
| `bunx oxlint`                                                       | 0 errors (942 pre-existing warnings)                                                            |
| `bunx vitest run`                                                   | 546 files, 5199 tests passed, 10 skipped                                                        |
| `node scripts/check-i18n.js`                                        | pass                                                                                            |
| Packaged Linux app: login page copy and **Start** button            | translations render, status reaches Running, `/api/health` 200, quit stops API and PostgreSQL   |
| Packaged Linux app: invalid and valid credentials                   | error alert visible; valid login reaches `#/guid`                                               |
| Packaged Linux app: assistants Kaneo tab and Projects               | 5 role cards, create button and project selector render; project board opens; no upstream error |
| Packaged Linux app: logout                                          | logout button visible, token cleared, redirected to `#/login`                                   |
| Packaged Linux app: launch without pressing Start                   | bundled API auto-starts; Projects and Kaneo tab load without upstream errors                    |
| `cargo fmt --all -- --check`                                        | pass                                                                                            |
| `cargo test -p aionui-kaneo -p aionui-auth --offline`               | pass                                                                                            |
| `cargo test -p aionui-db --test kaneo_identity_migration --offline` | 4 tests pass                                                                                    |
| `openspec validate unify-kaneo-client-identity`                     | valid                                                                                           |

## Known gaps

- `cargo test -p aionui-app` cannot compile offline because
  `assert-json-diff v2.0.2` is unavailable in the local cargo cache.
- The packaged login page reached a healthy local API, but signing in with a
  fresh Kaneo account through the UI has not been automated end-to-end.
- The bundled runtime was smoke-tested on Linux amd64: the manager started
  PostgreSQL and the API, `/api/health` returned OK, the migration set applied,
  and both processes stopped cleanly. The staged MCP answered an
  `initialize` handshake with the bundled Node binary.
- Only Linux amd64 runtime assets can be staged today; the staging script
  rejects other platforms until PostgreSQL archives and MCP builds are added.
- Windows and macOS installers were not built.

## Artifact

`out/AionUi-2.2.2-linux-amd64.deb` 343,588,008 bytes, SHA256
`70c62e4d3211287cf78816204ba8bda3496c766efd1157f9218599c69cefffe7`.

The installer bundles AionCore
`fe4b4c685214ee5eecd2abb9069a1e4679d0d9d158ded62ff26bbb3a7a5cdf0b`, which
serves the current agent templates and config-package shapes.

## Verification update (2026-12-05)

- `cargo test --offline -p aionui-kaneo --test login_flow` covers valid login, invalid
  credentials, unreachable service, first-run registration, repeated login mapping, two
  users, logout, and base-URL-scoped identities. All 4 tests pass.
- `cargo test --offline -p aionui-kaneo` covers session storage, session expiry, refresh
  rotation/replay, logout revocation, and expiry revocation. All tests pass.
- Login throttling is keyed by client address in middleware and by the supplied
  username/email in the handler; rate-limited responses include `Retry-After: 900`.
- Fixed a real cross-server login bug found by the new tests: email uniqueness is now
  scoped to local accounts (`050_scope_email_uniqueness.sql`) instead of globally, so the
  same email on two Kaneo servers maps to two distinct AionUi users.
- The bundled runtime smoke test starts PostgreSQL and the rebuilt API, verifies
  `/api/health`, then stops both cleanly.
- Packaged Linux smoke: local runtime started, administrator login reached the main UI,
  empty team create/delete worked, and quitting released ports 1337 and 55432 with no
  leftover AionCore/PostgreSQL/Kaneo processes. Windows and macOS installers were not built.

## Assistant project resolution (2026-12-07)

- Removed the deprecated `assistantId -> projectId` marker from `KaneoContext`. Reads
  strip it defensively and renderer bootstrap rewrites persisted rows without it.
- Guide and team MCP setup resolve a project as
  `assistant -> team_agent roster -> project.team_id -> selected project`. A team with
  one project resolves automatically; a team with several shows a selector and stores
  the choice under `kaneo.teamProjectSelections[teamId]`.
- Assistants are no longer filtered or hidden by an active Kaneo project context.
- Token minting is skipped when the team has no project, the project choice is missing,
  or the Kaneo session is unlinked; a failed mint no longer blocks sending a prompt.
