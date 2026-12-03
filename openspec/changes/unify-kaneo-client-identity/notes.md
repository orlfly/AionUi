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

| Check                                                               | Result                                                                                        |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `bunx tsc --noEmit`                                                 | pass                                                                                          |
| `bunx oxlint`                                                       | 0 errors (942 pre-existing warnings)                                                          |
| `bunx vitest run`                                                   | 545 files, 5196 tests passed, 10 skipped                                                      |
| `node scripts/check-i18n.js`                                        | pass                                                                                          |
| Packaged Linux app: login page copy and **Start** button            | translations render, status reaches Running, `/api/health` 200, quit stops API and PostgreSQL |
| Packaged Linux app: invalid and valid credentials                   | error alert visible; valid login reaches `#/guid`                                             |
| `cargo fmt --all -- --check`                                        | pass                                                                                          |
| `cargo test -p aionui-kaneo -p aionui-auth --offline`               | pass                                                                                          |
| `cargo test -p aionui-db --test kaneo_identity_migration --offline` | 4 tests pass                                                                                  |
| `openspec validate unify-kaneo-client-identity`                     | valid                                                                                         |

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

`out/AionUi-2.2.2-linux-amd64.deb` 343,687,556 bytes, SHA256
`0a59eec5def9aa478308606fd60d50fdef491e7896ebf2e9c29b53f005dfe8c7`.

The full Vitest run reports one `EnvironmentTeardownError` from
`ChatConversation.legacy.dom.test.tsx` after all 5196 tests pass; it is a
worker-teardown warning, not a failing test.
