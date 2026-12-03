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

| Check                                                               | Result                                  |
| ------------------------------------------------------------------- | --------------------------------------- |
| `bunx tsc --noEmit`                                                 | pass                                    |
| `bunx oxlint`                                                       | 0 errors (942 pre-existing warnings)    |
| `bunx vitest run`                                                   | 544 files, 5191 tests passed, 9 skipped |
| `node scripts/check-i18n.js`                                        | pass                                    |
| `cargo fmt --all -- --check`                                        | pass                                    |
| `cargo test -p aionui-kaneo -p aionui-auth --offline`               | pass                                    |
| `cargo test -p aionui-db --test kaneo_identity_migration --offline` | 4 tests pass                            |
| `openspec validate unify-kaneo-client-identity`                     | valid                                   |

## Known gaps

- `cargo test -p aionui-app` cannot compile offline because
  `assert-json-diff v2.0.2` is unavailable in the local cargo cache.
- No end-to-end test has been run against a live Kaneo + PostgreSQL stack.
- The bundled local Kaneo/PostgreSQL runtime is not implemented, so the login
  **Start** button reports `checkout_missing` in packaged builds.
- The MCP command still resolves `kaneo-mcp@latest` from npm. The vendored
  refresh implementation takes effect only when the MCP is shipped locally.
- Linux amd64 was packaged earlier, but the current change has not been
  smoke-tested in a rebuilt installer; Windows and macOS installers were not
  built.
