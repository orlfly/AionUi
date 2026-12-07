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
