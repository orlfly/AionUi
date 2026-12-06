# Kaneo Team and Agent Management — Release Notes

## Breaking changes

- **Kaneo is the only team directory.** Local team runtime rows are projections keyed by the
  Kaneo team id. A local row without a matching Kaneo team is deleted, never shown as a
  local-only team.
- **Team ownership and membership follow Kaneo.** Owners come from `team.owner_user_id`.
  A user is a member only while they own at least one agent on the roster. Members get a
  read-only team page; owners manage roster, projects, and team metadata.
- **Removing the leader no longer fails.** The team becomes leaderless: `lead_agent_id` is
  cleared, the team runtime stops, and chat is blocked until an owner selects a replacement
  with `PUT /api/teams/{id}/leader` (`team.setLeader` in the renderer).
- **Task assignees are agent ids from the project team roster.** Plain user ids and agents
  from another team are rejected with `400`. Assignees must belong to the project's team.
- **Assistant deletion fails closed.** Deleting an assistant first removes it from every
  Kaneo team roster (`POST /team/{id}/leave`). If Kaneo is unavailable the delete fails and
  the assistant and memberships stay intact; retry after Kaneo recovers.
- **Assistant rename** is best-effort against Kaneo. The local rename is kept and a
  non-blocking `team.renameSyncFailed` warning is shown when the remote sync fails.

## Local data reset

Upgrading across the team-mode cut-over runs `047_reset_team_runtime.sql`. Before the
migration the database is snapshotted with `VACUUM INTO` to:

```
<database>.pre-kaneo-team.<milliseconds>.bak
```

The migration clears `teams`, `mailbox`, `team_tasks`, and `user_order`, and seeds no
replacement team. Assistants, assistant rules/skills/avatars, conversations, messages,
cron jobs, and provider configuration are preserved. The snapshot is never deleted by the
migration; keep it until you have confirmed the upgrade.

Member and assignee state that referenced removed local teams is reset. Recreate teams from
Kaneo and reassign tasks to agents on the new roster.

## Verification

| Check                   | Command                                                                                                                                                                                               | Result                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Rust formatting         | `rustfmt --edition 2024` on changed files                                                                                                                                                             | clean                                                   |
| Rust type check         | `cargo check --offline -p aionui-team -p aionui-db -p aionui-api-types -p aionui-kaneo -p aionui-app`                                                                                                 | pass                                                    |
| Team service tests      | `cargo test --offline -p aionui-team --test session_service_integration`                                                                                                                              | pass (see task 14.3)                                    |
| DB reset migration      | `cargo test --offline -p aionui-db --test team_reset_migration`                                                                                                                                       | pass                                                    |
| Kaneo crate             | `cargo test --offline -p aionui-kaneo`                                                                                                                                                                | 4 session tests + 22 unit tests pass                    |
| Auth crate              | `cargo test --offline -p aionui-auth`                                                                                                                                                                 | pass                                                    |
| Renderer types          | `bunx tsc --noEmit`                                                                                                                                                                                   | pass                                                    |
| Full Vitest             | `bunx vitest run`                                                                                                                                                                                     | 554 files / 5235 tests pass, 3 files / 10 tests skipped |
| Team renderer tests     | `useTeamDirectory`, `TeamSiderSection`, `TeamPageWarmup`, `useTeamSessionCronCleanup`                                                                                                                 | pass                                                    |
| i18n                    | `node scripts/generate-i18n-types.js`, `node scripts/check-i18n.js`                                                                                                                                   | pass with pre-existing `assistantTemplate*` warnings    |
| Kaneo API unit tests    | `pnpm --filter @kaneo/api test -- --run`                                                                                                                                                              | 7 pass                                                  |
| Kaneo integration suite | `KANEO_BASE_URL=… KANEO_ADMIN_USERNAME=admin KANEO_ADMIN_PASSWORD=… npx vitest run --config vitest.config.ts ../../tests/api/team-lifecycle.integration.test.ts` against a disposable bundled runtime | 3 tests pass                                            |

## Known limitations

- The Kaneo integration suite in `vendor/kaneo/tests/api/team-lifecycle.integration.test.ts`
  was run against a disposable bundled PostgreSQL + API instance on loopback. It still needs
  `KANEO_BASE_URL`, `KANEO_ADMIN_USERNAME`, and `KANEO_ADMIN_PASSWORD` when run manually.
- Packaged smoke tests were run against the Linux unpacked build. Windows and macOS
  installers were not built in this environment.
- `check-i18n` still reports the pre-existing missing `assistantTemplate*` keys in some
  locales; the new team keys are present in all 13 locales.

## Packaged smoke (Linux unpacked build)

Run with fresh `XDG_CONFIG_HOME`/`XDG_DATA_HOME`/`XDG_CACHE_HOME`/`HOME` and a disposable profile:

- App started at `#/login`; the configured local runtime (bundled PostgreSQL + rebuilt API) reached `running`.
- Logged in as the seeded local administrator; the app navigated to `#/guid`.
- Teams directory showed no teams, with a working **New Team** action.
- Created an empty team from the dialog; the team detail page showed the owner badge, zero
  assistant members, team settings, and invite controls.
- Deleted the team from the owner action; the directory returned to the empty state.
- Quit through the browser endpoint; AionCore, PostgreSQL, the Kaneo API, and all Electron
  processes stopped, and ports 1337/55432 were released.

Artifacts:

- `out/AionUi-2.2.2-linux-amd64.deb` — 343,878,992 bytes,
  SHA256 `b29f72cc8149303e520d21b2a07773150aaa07eb40d9bdd02636d6f8bb508286`.
- Bundled AionCore — SHA256 `915c9f2f2fa5b7371b2216d21f49c02f9a8801e95b992232fe4450ed3e9ca4c5`.
- Bundled Kaneo API — SHA256 `0cf231e9bcad6f1256efa151979b7a3482e11d251bc6525395d959b97f220484`.

## Assistant avatar fix

AionCore serves assistant avatars from the session-authenticated route
`/api/assistants/{id}/avatar`. The desktop renderer runs from `file://`, so a
plain `<img src>` request carried neither the bearer token nor a cookie and the
route answered 401. Every official template avatar (and every builtin assistant
avatar) rendered as a broken image.

- `useProtectedAssetUrl` detects avatar routes, fetches them with the session
  `Authorization` header, and returns a blob URL for rendering.
- `ThemedLogo` uses it for all image logos; the remaining avatar `<img>` sites
  (builtin picker, assistant editor preview, inline agent editor) now render
  through `ThemedLogo` as well.
- Verified in the rebuilt Linux unpacked app: all official template images
  report `naturalWidth: 1024`, builtin assistant avatars load, and no template
  image is broken.

## Role skill migration fix

Kaneo role templates already declared their skill names, but AionCore returned an empty
`skills` map from `/api/kaneo/agent/config-package`, so creating an assistant from a role
template imported no skill content unless the skill happened to be installed already.

- Kaneo now exposes `GET /api/agent/agents-config/skills` (optional `?role=`), returning each
  bundled `SKILL.md` source keyed by skill name.
- AionCore proxies that map into the config package and returns real skill metadata from
  `/api/kaneo/agent/templates`.
- The assistant template flow now imports `claim-task`, `run-tests`, `accessibility`, and the
  other role-scoped skills into the assistant workspace.
- Verified with the bundled runtime smoke: `claim-task` contains `KANEO_AGENT_TOKEN`, the
  coding role excludes `accessibility`, and the UI-design role includes it.

## Role skill import follow-up

The config-package fix was necessary but not sufficient: assistant avatar and skill uploads
still went out without the AionCore session token.

- `POST /api/fs/upload` is authenticated. The skill-import staging upload (and the shared
  chat-file upload) now send `Authorization: Bearer <session>` with `credentials: include`.
- The assistant editor now lists `custom_skill_names` in its skill selector and includes them
  in the selected values, so imported `kaneo-*` skills are visible and removable.
- AionCore merges `custom_skill_names` into the resolved conversation skill list, including
  when `default_skills_mode = auto`, so imported role skills are actually materialized.
- Verified with the packaged runtime: staging upload with the session token returns 200, the
  import endpoint installs `kaneo-claim-task`, `/api/skills` lists it as a custom skill, and a
  newly created Coding Agent instance shows all six role skills selected in its editor.

## Team membership UI follow-up

The team creation dialog and the team page previously exposed two membership surfaces. The
runtime start dialog asked users to select members again even though the team already had
assistant members, and the add-member picker still offered assistants that were already on
the roster.

- Team membership is now unique per assistant. Selecting the same assistant twice in the
  creation dialog is ignored, and the add-member picker hides assistants already in the team.
- Starting an existing team runtime loads the Kaneo roster into an `Assistant members` list.
  The dialog only asks for the Team Leader and workspace. Members are added or removed on the
  team page, which syncs to Kaneo before updating the local runtime.
- The team detail page marks the local runtime leader with a `Team Leader` tag.
- Copy in all locales now states that each assistant can join a team once.
- Verified with `teamCreateModal.dom.test.tsx`, `TeamAddMemberPopover.dom.test.tsx`,
  `TeamSiderSection.dom.test.tsx`, and `TeamDirectoryPage.dom.test.tsx`, plus the full
  Vitest suite (559 files / 5,267 tests passed, 10 skipped).
- Team management cards no longer open the runtime-start dialog directly. Every team card,
  expanded sider entry, and collapsed sider entry opens `/team-directory/:id`. Starting or
  opening the runtime is an explicit action on that page, so roster management and runtime
  controls live in one place.

## Team project-task MCP

Assistant chat already received the project-scoped Kaneo MCP server from the Guid send
path, but AionCore created team member conversations on its own, so team chat members had
no Kaneo task tools. Team creation and later add-member now resolve each selected
assistant's Kaneo context in the renderer, mint the same session MCP server, and pass it in
the per-agent `session_mcp_servers` field. AionCore merges those servers into the member's
normal MCP selection before the conversation is created, so every team member can list,
claim, create, and update tasks in its bound Kaneo project.

The server is best-effort: a missing Kaneo context or a failed token mint leaves the
member's regular MCP set untouched instead of blocking team creation.

Linux package rebuilt with this fix:

- `out/AionUi-2.2.2-linux-amd64.deb`
- SHA256 `6612367fcc900f575c72fcff5b09328e5bb88c86b86e65f3a459f36d464f028e`
- 343,822,576 bytes

## Assistant and team chat task collaboration

End-to-end verification exposed three gaps that unit tests did not cover:

1. **Client settings were unauthenticated.** After Kaneo-account login, `configService`
   read and wrote `/api/settings/client` without the AionCore bearer token, so the
   per-user settings map looked empty and Kaneo contexts were invisible. It now sends the
   same token as the HTTP bridge.
2. **Agent tokens were bound to the wrong user id.** AionCore minted the JWT `sub` from the
   AionCore user id, while Kaneo validates `sub` against its own `user` table. The broker
   now reads `kaneo_sessions.kaneo_user_id` and uses that for `sub`, keeping refresh rows
   keyed by the AionCore user.
3. **Jcode has no MCP transport.** Its ACP handshake advertises no MCP support, so a
   session MCP server alone left assistant and team member conversations without task
   tools. The renderer now puts the minted base URL, project id, agent token, and refresh
   pair in the snapshot stdio env, and AionCore projects them into the agent process under
   `KANEO_API_URL`, `KANEO_API_KEY`, `KANEO_PROJECT_ID`, `KANEO_AGENT_TOKEN`, and the
   refresh pair. It also replaces inherited values, so a stale launcher key cannot win.

Verified in the packaged app with Coder01 (Jcode backend):

- Assistant chat: `列出当前项目的任务` returned the single task in the bound project
  (`Smoke: list and claim by assistant`, `to-do`, medium).
- Team chat: a one-member team runtime created for Coder01 answered the same prompt with
  the same task list through the team leader conversation.

Final Linux package:

- `out/AionUi-2.2.2-linux-amd64.deb`
- SHA256 `8bf664f41da3873b883e203e55f59e2e333d1707c90f3a7c9644caf511b9a3b8`
- 343,781,796 bytes
- Bundled `aioncore` SHA256 `414b7c85788dac3d1f8bbb5a9e825735812cc0dde1075aff251a5a9bef513b85`
- Bundled `aioncore` 116,814,576 bytes
