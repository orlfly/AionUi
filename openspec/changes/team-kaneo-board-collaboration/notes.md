# Implementation notes

## Verified behavior

- AionCore migration `051_team_kaneo_board.sql` adds nullable `teams.kaneo_project_id` and `kaneo_agent_refresh_tokens.agent_id`. Legacy rows read back `NULL`; migration tests cover legacy teams and refresh rows.
- AionCore `TeamAgent`/`TeamAgentResponse` and renderer `TeamAssistant`/`TTeam` carry `kaneo_agent_id`; `TeamResponse` carries `kaneo_project_id`.
- Local runtimes are per user. `create_team_with_id` verifies the caller is an owner or an owner of at least one roster assistant. A supplied roster id must be on the team roster, owned by the caller, and bound to the supplied local assistant.
- Team runtime creation resolves one project automatically for one-project teams; multi-project teams require an explicit choice in the materialization modal. The choice is persisted through `kaneo.teamProjectSelections`.
- The team view has separate **Activity** and **Board** modes. Legacy `team-view-mode-*` values (`board`/`flow`) migrate to Activity; the new Board value uses `team-view-mode-v2-*`.
- `TeamBoardPanel` reuses the project board components and maps roster agents to assignees so remote agents show `name · owner`.
- Team roster strip shows owned slots, remote read-only agents, unavailable local bindings, and an explicit Join action. A roster refresh removes owned slots whose roster agent disappeared.
- Agent tokens carry an optional `agentId`. AionCore mints only for owned roster agents; refresh rows preserve it. Kaneo `verifyAgentToken` uses the roster id as `apiKey.id`, so two same-owner same-role assistants cannot claim each other's tasks. Legacy tokens without `agentId` remain valid until expiry.
- `TeamBoardWorkPort` + `TeamBoardWatcher` poll every 10 seconds (with backoff and a renderer `kick`), dedupe by `(task_id, status, updated_at)`, skip terminal/blocked/remote tasks, and wake only the local slot whose roster id matches.
- Bound teams hide `team_task_*` tools; unbound teams keep the local task board. The Activity view hides local task rows once a project is bound.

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

## Local task board adoption onto the bound Kaneo board

- A team can plan work on the local Team task board before it is bound to a Kaneo project. From the moment a project is bound, the board is the only shared task surface: the runtime hides `team_task_create` / `team_task_update` / `team_task_list`, the governance block and role prompts point at the Kaneo tools, and the wake payload stops rendering local rows. Without adoption that planned work would disappear from the assistants' view.
- `AionCore` now adopts every non-deleted local task that has no board link: it creates the board task (title guard for the board's 8-character/readability rule, description plus a provenance footer, `userId` set to the owner slot's roster agent id so the watcher wakes that teammate) and stores `kaneo_task_id` / `kaneo_project_id` / `kaneo_synced_at` in the row metadata. The pass is idempotent, so re-binding, restarting, or a second client cannot duplicate a task.
- Local `blocked_by` edges become board `blocks` relations from the blocker to the dependent task, so a dispatched chain keeps its order on the board.
- Status mapping keeps one vocabulary: `pending` <-> `to-do`, `in_progress` <-> any active stage (`in-progress`, `in-review`, `in-testing`, `in-acceptance`, `ready-for-release`, `paused`), `completed` <-> `done`, `deleted` <-> `archived`. Adoption runs on `bind_kaneo_project` and, as a background pass, on every runtime start; linked rows take their status from the board so the local mirror cannot disagree with it.
- Verification: `cargo test -p aionui-team-prompts` (15 passed, including board-bound prompt filtering), `cargo test -p aionui-team` (502 lib tests plus the new `board_task_sync_integration`: adoption with mapped status/assignee, dependency relation, idempotent second pass, and board-to-local status mirror), `cargo check -p aionui-app --bin aioncore`.
- Fix during verification: `spawn_agent_in_session` held a `sessions` read guard across the spawn await while welcome-write compensation re-entered the service through `remove_agent` and took `sessions.get_mut`, which deadlocked the shard. The session is now cloned out of the map before awaiting; `session_service_integration` runs 134/134 again.
- Packaged: `out/AionUi-2.2.2-linux-amd64.deb`, SHA256 `d2dbb9e4d7e303d0a36d91d2aedf5b50f8a2cfec8cabcff68c7e8c915b8dc8b8`, bundled AionCore `1f585e36b1e4347cadfa5a80dee9b3d0da4bc496464d759f0272ceee7905a486` (contains the adoption strings and the deadlock fix). `openspec validate team-kaneo-board-collaboration` passes.
