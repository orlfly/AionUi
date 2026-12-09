# Implementation notes

## Verified behavior

- AionCore migration `051_team_kaneo_board.sql` added nullable `teams.kaneo_project_id` and `kaneo_agent_refresh_tokens.agent_id`; migration `052_drop_local_team_tasks.sql` drops both the `team_tasks` table and the `teams.kaneo_project_id` column. Tests assert the columns/table are gone and that legacy team slots survive.
- AionCore `TeamAgent`/`TeamAgentResponse` and renderer `TeamAssistant`/`TTeam` carry `kaneo_agent_id`. Neither `TeamResponse` nor `TTeam` carries a project id.
- Local runtimes are per user. `create_team_with_id` verifies the caller is an owner or an owner of at least one roster assistant. A supplied roster id must be on the team roster, owned by the caller, and bound to the supplied local assistant.
- Projects are resolved by reverse lookup: the local team id is the Kaneo team id, so `TeamBoardWorkPort::list_projects(user_id, team_id)` returns the team's projects. The board tab selects one project automatically for one-project teams; multi-project teams require an explicit choice, remembered in `kaneo.teamProjectSelections` as a local view preference (never team state).
- The team view has separate **Activity** and **Board** modes. Legacy `team-view-mode-*` values (`board`/`flow`) migrate to Activity; the new Board value uses `team-view-mode-v2-*`.
- `TeamBoardPanel` reuses the project board components and maps roster agents to assignees so remote agents show `name · owner`.
- Team roster strip shows owned slots, remote read-only agents, unavailable local bindings, and an explicit Join action. A roster refresh removes owned slots whose roster agent disappeared.
- Agent tokens carry an optional `agentId`. AionCore mints only for owned roster agents; refresh rows preserve it. Kaneo `verifyAgentToken` uses the roster id as `apiKey.id`, so two same-owner same-role assistants cannot claim each other's tasks. Legacy tokens without `agentId` remain valid until expiry.
- `TeamBoardWorkPort` + `TeamBoardWatcher` poll every 10 seconds (with backoff and a renderer `kick`), dedupe by `(task_id, status, updated_at)`, skip terminal/blocked/remote tasks, and wake only the local slot whose roster id matches. The watcher refreshes the team's project list through the reverse lookup when it is empty or every 30 ticks, then watches the union of the projects' tasks.
- There is no local task surface: `team_task_*` tools are gone from MCP, stdio, CLI and the api-types registry, and the Activity view is mailbox-only.

## Commands run

- `cargo test -p aionui-team --lib team_board_watcher` (5 passed)
- `cargo test -p aionui-team --lib board_membership_tests` (2 passed)
- `cargo test -p aionui-db --test team_kaneo_board_migration` (2 passed)
- `cargo test -p aionui-kaneo --test session_flow agent_identity_survives_refresh` (1 passed)
- `vitest run` for team view mode, storage, board panel, roster strip, team session, and create modal
- `tsc --noEmit`
- `oxlint` (0 errors)

## Packaged verification

- Built `out/AionUi-2.2.2-linux-amd64.deb` (SHA256 `1d218fc9903213f93adad835bec5a893b37fc344ed72f7f92b1ec2160b0b7f2e`).
- Confirmed the deb carries the new AionCore binary (`2a6f255a...`) and the rebuilt Kaneo API (`52cf153b...`).
- Launched `out/linux-unpacked/AionUi` with an isolated profile, signed in through the bundled Kaneo login, and reached the main workspace without renderer errors.

## Not covered yet

- Two-client packaged smoke against one live Kaneo instance (task 7.4-7.6, 8.7).

## Delivery governance follow-up (7 roles kept)

- Added `in-testing`, `in-acceptance`, and `ready-for-release` gate columns. Code work goes review -> testing -> release; artifact work (`product-design`, `architecture-design`, `ui-design`) goes review -> acceptance. Only the gate's owning role can finish it, and rejecting returns the task to `in-progress` with the rework role.
- `code-review` records `submittedRole` on submit, may run tests/builds in the attached `repo/`, and never sets `done`. Agents cannot change `status` or `requiredRole` through `PUT /api/task/{id}`; humans can.
- `requiredRole = human` reserves a task even from an agent that already holds a gate claim. A human handoff can finish the task from the web UI.
- Team roster agents persist `role`; known roles are validated at the API boundary. Roster agents created before role tracking are backfilled from the owning client's local assistant template, and the API treats a re-add with an explicit role as an idempotent role update.
- Adding an assistant on the team management page now joins it into an already-running local runtime automatically. The runtime roster and board share one SWR cache key, so a roster change is visible immediately instead of waiting for a separate refetch.
- The board warns when no roster role covers a task's `requiredRole` and offers a per-task handoff to a human. `TaskDetailPanel` exposes a `Required role` selector.
- Verification: `task-stage` (5), `delivery-gates.integration` (2), `role-definitions` (3), `team-lifecycle.integration` (3), AionCore `service_proxy` (4), `aionui-api-types` (536), team/projects renderer suites (197), `tsc --noEmit`, i18n validation.
- Packaged verification (`out/AionUi-2.2.2-linux-amd64.deb`, SHA256 `b997edb1697ed202481dd1883861f2b232610620f4d2f458e8c87af4f4ec2c33`): the board renders To Do / In Progress / In Review / In Testing / In Acceptance / Ready for Release / Done; the roster shows `coding`, `code-review`, `testing`, `devops`, and backfills a cleared role from the owning client; a task with `requiredRole = architecture-design` raises the missing-role warning, and `Hand to a human` writes `requiredRole = human` through AionCore and clears the warning. Adding a second assistant to the Kaneo roster while the runtime was open produced a new runtime tab and a `Testing` role tag without a manual Join.

## Membership reconciliation follow-up

- The Kaneo roster is the only membership input. `planRosterMembership` turns the roster plus the local slots into an idempotent plan: bind an unbound slot in place, join members that have no slot, drop slots whose roster agent is gone, and collapse duplicate slots for one assistant. The leader is never removed.
- Both the team runtime strip and the team detail page run `useTeamRosterSync`, so adding or removing a member in either place materializes in the other. A converged runtime produces an empty plan and no requests.
- AionCore `add_agent` is idempotent per assistant: joining a roster agent for an assistant that already has a slot binds `kaneo_agent_id` on that slot instead of spawning a second copy. Joins and removals refresh the board watcher so board routing follows the current slot set.
- Removal paths delete every roster row for the assistant, otherwise the reconciler would rejoin a member that was just removed.
- One control per member: the runtime tab list deduplicates slots for one assistant while keeping genuine multi-instance slots (distinct roster ids), and the roster strip projects raw slots so a duplicate slot's binding never turns into a second `Join` button.
- Verification: `cargo test -p aionui-team --test session_service_integration add_agent_` (16 passed, including `add_agent_binds_roster_id_to_existing_slot_instead_of_duplicating`), `vitest run tests/unit/renderer/team tests/unit/renderer/pages/teamDirectory` (209 passed), `tsc --noEmit`, `oxlint` (0 errors), i18n key check across 13 locales.
- Packaged verification (`out/AionUi-2.2.2-linux-amd64.deb`, SHA256 `980cdb9df8e15c3c0254a05a0f1290692933ade8f6cf4f9294d8947f6bf013be`, bundled AionCore `2fe0e34ef49f697014b1b409d4fe208101d0fc24575cca59bc5cae21084a0927`): launched with a copy of the live profile whose team held 7 slots for 3 assistants (two unbound duplicates, one assistant bound twice, and an unbound leader). Opening the runtime page converged it to 3 slots, each bound to its roster id, with the leader role preserved; the strip showed one entry per member and the tab bar one tab per member. Adding an assistant on the team detail page produced exactly one new strip entry, role tag, and tab, and removing it on the detail page dropped the strip entry, the tab, the local slot, and the Kaneo roster row. The live profile and the shared Kaneo roster were left unchanged.

## Local team task store removed

- Final decision: tasks live only on the team's Kaneo project boards. The `team_tasks` table, `TaskBoard`, `TeamTask`/`TaskStatus`, `UpdateTaskParams`, the task activity items and `team.taskChanged` event, the `team_task_create` / `team_task_update` / `team_task_list` tools (MCP, stdio, CLI), and the stored `teams.kaneo_project_id` binding were all deleted.
- `teams.id` is the Kaneo team id (the create route passes `x-kaneo-team-id` into `create_team_with_id`), so the runtime resolves its boards through `TeamBoardWorkPort::list_projects` instead of a column, and polls every project of the team.
- Prompt guidance is static: `aionui-team-prompts::board_guidance` is the single board surface text, referenced by the governance block, role prompts, tool table and wake payload. No prompt mentions `team_task_*`; the wake payload always advertises the board tools.
- Verification: `cargo test -p aionui-team` (lib 440 + e2e 30 + mailbox 13 + mcp 39 + prompts 19 + scheduler 12 + session_service 131, plus prompts crate 12 and api-types), `cargo check -p aionui-app --bin aioncore && cargo check -p aionui-db --all-targets`. Renderer: `vitest run tests/unit/renderer/team tests/unit/common-adapter tests/unit/bootstrap` (385 passed), `tsc --noEmit`, `oxlint` (0 errors), `node scripts/check-i18n.js`.
- Packaged: `out/AionUi-2.2.2-linux-amd64.deb`, SHA256 `fc6038b0c32f7deb024a75c2045c87ce1f9361c615bd6508779aa03f0b1d2a64`, bundled AionCore `1f584b412cd6808cda9b4428dfe0e8df989d3d110a417f5e3c87eb3e2e7a495c`.
- One create flow: the sidebar's create icon and the team-management page's New Team button both open `TeamCreateModal` (name, workspace, assistant members, leader, project). The directory page no longer has its own name-only dialog, so a team created from either place gets its roster and runtime. Verified in the packaged build: the directory button renders `team-create-layout`, `team-create-name-input`, and the assistant picker.
- Packaged smoke (fresh profile, managed Kaneo on 1337): created a team through the create dialog, which stores no project id; the runtime Board tab first showed "This team has no Kaneo project yet" because the reverse lookup returned an empty project list, then rendered the full 7-column Kaneo board as soon as a project existed for that team. The Activity view's control bar renders `Newest | Oldest | All | Messages | System messages` with no task filter and no finished-task switch. The smoke team and its project were deleted from the shared Kaneo database afterwards, and the live `/opt/AionUi` instance was left untouched.

## Earlier: local task board adoption (superseded)

- The adoption pass described in the previous revision of this note was removed together with the local store it mirrored; `board_task_sync.rs`, `task_board.rs` and their integration suites are deleted.
