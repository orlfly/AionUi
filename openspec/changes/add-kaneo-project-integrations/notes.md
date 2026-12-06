# Project Integrations Verification Notes

Date: 2026-12-05, updated 2026-12-06

## Artifacts

| Artifact                                                                 | SHA256                                                             | Size              |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------ | ----------------- |
| `out/AionUi-2.2.2-linux-amd64.deb`                                       | `60cae2d4e388b9bc7b3cd91a4376442337b6f39f8a6b5d6ef28863fa7ec5744d` | 343,821,712 bytes |
| `out/linux-unpacked/resources/bundled-aioncore/linux-x64/aioncore`       | `8481c090e3a4df0feae7a83d2d922754f6999c74eba9c7984f785a62b92d09ff` | 116,684,544 bytes |
| `out/linux-unpacked/resources/kaneo-runtime/linux-x64/api/dist/index.js` | `32cc906223a1c0febbc47ff87ebf876058a09d9b4009f5990b9be05331499479` | -                 |

The packaged renderer contains the lazy settings page at
`out/renderer/assets/ProjectSettingsPage-BZXmOpHO.js`.

## Automated Verification

- `node_modules/.bin/tsc --noEmit` exited 0.
- `node_modules/.bin/vitest run tests/unit/projects/IntegrationCards.dom.test.tsx`
  passed 9 tests.
- Full `node_modules/.bin/vitest run` passed after the final UI fix:
  558 files and 5,261 tests passed, 3 files and 10 tests skipped, exit 0.
- `cargo test -p aionui-kaneo --offline` passed 28 tests.
- Kaneo API callback and team-role tests passed with
  `node_modules/.bin/vitest run` from `vendor/kaneo/apps/api`.
- The GitLab issue-state regression test passed with the Kaneo API test config.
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
- No disposable Gitea instance was available, so a live Gitea
  connect/disconnect round trip was not exercised in the packaged app.

## Internal GitLab Verification

The existing `test` project (`jtykm5iqt0wm97p4r7wf75w2`) was connected to:

- Base URL: `http://gitlab.kingsware.cn`
- Namespace: `AI/project`
- Repository: `onto-harness`

The GitLab host resolves to `192.168.2.69`, so Kaneo's default SSRF policy
rejected the verification with a 502. The managed local Kaneo runtime now sets
`KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS=true`, while external Kaneo
deployments keep the default policy.

After the change:

- Verification succeeded and reported `Token verified as xiaofei`.
- The repository was connected and the UI showed `AI/project/onto-harness`,
  `http://gitlab.kingsware.cn`, and the masked token `glpa••••••ZedS`.
- Issue import initially failed because Kaneo requested GitLab issues with
  `state=open`; GitLab requires `state=opened`. The vendored client now maps
  `open` to `opened`, and a regression test covers the request URL.
- The retest completed with `imported 0, updated 0, skipped 0` because the
  repository currently has no issues.
- The integration remained connected after restarting the packaged app without
  any external environment variable.

The generated GitLab webhook URL is `http://localhost:1337/...`. The GitLab
server cannot reach the desktop's `localhost`, so webhook delivery requires an
AionUi/Kaneo endpoint reachable from the GitLab server.

## Build Chain

1. `pnpm --filter @kaneo/api build` rebuilt the vendored Kaneo API.
2. `node scripts/prepareKaneoRuntime.js` restaged the bundled runtime.
3. `CARGO_BUILD_JOBS=2 cargo build --release -p aionui-app --bin aioncore
--offline` rebuilt AionCore.
4. The binary was copied to `.cache/aioncore-local-bundle/aioncore` and
   `resources/bundled-aioncore/linux-x64/aioncore`.
5. `node scripts/build-with-builder.js auto --linux` produced the final deb.

The Linux package is unsigned. Windows and macOS packages were not built.
