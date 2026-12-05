# Project Integrations Verification Notes

Date: 2026-12-05

## Artifacts

| Artifact                                                                 | SHA256                                                             | Size              |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------ | ----------------- |
| `out/AionUi-2.2.2-linux-amd64.deb`                                       | `956f861c57f2ff307c496b440e2d6a206da1e66a43ad06fd86b86b2c546d8156` | 343,822,816 bytes |
| `out/linux-unpacked/resources/bundled-aioncore/linux-x64/aioncore`       | `8481c090e3a4df0feae7a83d2d922754f6999c74eba9c7984f785a62b92d09ff` | 116,684,544 bytes |
| `out/linux-unpacked/resources/kaneo-runtime/linux-x64/api/dist/index.js` | `20cf08f72f2da7d677e108a95ce31ad27d6938de47e0ac48f1b55d12d523af49` | -                 |

The packaged renderer contains the lazy settings page at
`out/renderer/assets/ProjectSettingsPage-BZXmOpHO.js`.

## Automated Verification

- `node_modules/.bin/tsc --noEmit` exited 0.
- `node_modules/.bin/vitest run tests/unit/projects/IntegrationCards.dom.test.tsx`
  passed 9 tests.
- Full `node_modules/.bin/vitest run` passed after the final UI fix:
  558 files and 5,260 tests passed, 3 files and 10 tests skipped, exit 0.
- `cargo test -p aionui-kaneo --offline` passed 28 tests.
- Kaneo API callback and team-role tests passed with
  `node_modules/.bin/vitest run` from `vendor/kaneo/apps/api`.
- `node scripts/check-i18n.js` passed with only the pre-existing
  `settings.json` warnings in `fa-IR`, `uk-UA`, `pt-BR`, and `de-DE`.
- `oxfmt` and `oxlint` on the changed files reported 0 warnings and 0 errors.

## Packaged Smoke

The rebuilt Linux package was launched from `out/linux-unpacked/AionUi` under
`xvfb-run` with isolated `HOME` and `XDG_*` directories in
`/home/cc/.jcode/scratch/smoke-integrations-1`.

The managed local Kaneo runtime started on PostgreSQL port 55432 and API port 1337. After signing in as the default local admin, a team and a project were
created through the AionCore Kaneo routes, and the app navigated to
`#/projects/{projectId}/settings`.

Observed results:

- The settings page rendered the project header, integrations tab, and all
  three provider cards (`integration-github-card`, `integration-gitlab-card`,
  `integration-gitea-card`).
- GitHub showed "GitHub integration is not configured on this Kaneo server",
  listed `GITHUB_APP_ID`, `GITHUB_APP_NAME`, `GITHUB_APP_PRIVATE_KEY`,
  `GITHUB_OAUTH_CLIENT_ID`, and `GITHUB_OAUTH_CLIENT_SECRET`, and offered no
  connect or verify actions.
- GitLab and Gitea showed the not-connected credential forms with server URL,
  access token, owner/namespace, repository name, browse, verify, and connect
  controls.
- Pristine credential forms no longer display required or invalid-URL help.
  Validation help appears only after a field is touched or an action is
  attempted. A regression test covers this behavior.
- No disposable GitLab or Gitea instance was available, so a live
  connect/disconnect round trip was not exercised in the packaged app.

## Build Chain

1. `pnpm --filter @kaneo/api build` rebuilt the vendored Kaneo API.
2. `node scripts/prepareKaneoRuntime.js` restaged the bundled runtime.
3. `CARGO_BUILD_JOBS=2 cargo build --release -p aionui-app --bin aioncore
--offline` rebuilt AionCore.
4. The binary was copied to `.cache/aioncore-local-bundle/aioncore` and
   `resources/bundled-aioncore/linux-x64/aioncore`.
5. `node scripts/build-with-builder.js auto --linux` produced the final deb.

The Linux package is unsigned. Windows and macOS packages were not built.
