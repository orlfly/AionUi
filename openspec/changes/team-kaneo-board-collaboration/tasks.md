## 1. Data Contracts and Storage

- [x] 1.1 Add `kaneo_agent_id` to AionCore `TeamAgent` and `TeamAgentResponse`, defaulting to `null` for legacy rows.
- [x] 1.2 Persist `kaneo_agent_id` beside `assistant_id` when materializing or reconciling local team slots.
- [x] 1.3 Add nullable `kaneo_project_id` to the local team row, DB model, repository params, and team API response.
- [x] 1.4 Add nullable `agent_id` to `kaneo_agent_refresh_tokens` and to the AionCore agent token claims.
- [x] 1.5 Update renderer team types (`TeamAssistant`, `TTeam`) and any fixtures for the new fields.
- [x] 1.6 Add migration tests for legacy team rows with no agent/project binding.

## 2. Owned-Assistant Runtime Membership

- [x] 2.1 Reject local slot creation when the assistant is not owned by the signed-in user.
- [x] 2.2 Reject slot creation for a remote roster agent id, a local slot id passed as an agent id, or an assistant missing from the local store.
- [x] 2.3 Materialize runtime slots only from `isMine` roster entries whose `localAssistantId` resolves locally.
- [x] 2.4 Allow member-role users with an owned roster assistant to materialize a runtime while keeping team management owner-only.
- [x] 2.5 Render remote roster members with owner name, read-only state, and no send/attach/warmup/leader/delete controls.
- [x] 2.6 Reconcile roster refresh: stop and remove departed owned slots, show an explicit join action for newly added owned agents, and update remote rows without creating slots.
- [x] 2.7 Add server-side tests for remote-agent rejection, member materialization, and owner management separation.
- [x] 2.8 Add renderer tests for owned/remote rendering, missing local assistant, and the join action.

## 3. Project Binding for Team Runtime

- [x] 3.1 Resolve the team project during runtime materialization using the existing team project resolver and persisted selection.
- [x] 3.2 Persist `kaneo_project_id` on the local team runtime and expose it in the team API.
- [x] 3.3 Validate that a bound project still belongs to the Kaneo team before starting board watch or board UI.
- [x] 3.4 Disable board, task tools, and board wake when no project is bound, while keeping local chat available.
- [x] 3.5 Add a project selector to the team runtime when the team owns several projects, reusing `kaneo.teamProjectSelections`.
- [x] 3.6 Add tests for one-project auto-selection, multi-project selection, missing project, and stale project binding.

## 4. Agent-Identity Tokens

- [x] 4.1 Extend the agent-session mint request with `agentId` and keep it optional for legacy callers.
- [x] 4.2 Verify the agent belongs to the project's team and is owned by the calling user before minting.
- [x] 4.3 Store `agent_id` in the refresh row and preserve it across token refresh.
- [x] 4.4 Add `agentId` to AionCore token claims and include it in the token response.
- [x] 4.5 Update Kaneo `verifyAgentToken` to expose the agent id as the acting key id while retaining the JWT id in metadata.
- [x] 4.6 Keep legacy tokens without `agentId` working until expiry and add a clear rejection for removed roster agents.
- [x] 4.7 Add tests proving two same-owner same-role assistants cannot claim each other's tasks.
- [x] 4.8 Add token refresh tests proving the agent id survives rotation and logout revokes it.

## 5. Board Work Port and Watcher

- [x] 5.1 Define a `TeamBoardWorkPort` in `aionui-team` for listing actionable tasks and fetching task detail.
- [x] 5.2 Implement the port in `aionui-app` using the Kaneo project board/task service and the team reverse lookup for its projects.
- [x] 5.3 Add `WorkSource::BoardTask` with its priority and mailbox semantics.
- [x] 5.4 Implement `TeamBoardWatcher` with a 10-second poll, exponential backoff, and a renderer-triggered `kick()`.
- [x] 5.5 Deduplicate board work by `(task_id, status, updated_at)` and keep an in-flight set.
- [x] 5.6 Skip completed, deleted, blocked, and remote-assignee tasks.
- [x] 5.7 Map assignee agent ids to local slots and enqueue one task-specific wake message to the matching slot.
- [x] 5.8 Remove pending work when a task is reassigned or becomes blocked before the slot starts.
- [x] 5.9 Start and stop the watcher with the team runtime lifecycle.
- [x] 5.10 Add tests for wake once, duplicate events, blocked tasks, remote tasks, reassignment, and watcher shutdown.

## 6. Board UI in Team Mode

- [x] 6.1 Add a `TeamBoardPanel` that reuses `useProjectBoard`, `useKaneoRealtime`, `BoardView`, `FilterBar`, `TaskDetailPanel`, and `NewTaskDialog`.
- [x] 6.2 Add a `Board` view mode and relabel the existing local activity view as `Activity`.
- [x] 6.3 Migrate persisted `team-view-mode-*` values so legacy `board`/`flow` open the activity view.
- [x] 6.4 Render the board only when the runtime has a valid project binding, with selector, empty, loading, error, and retry states.
- [x] 6.5 Resolve assignee display from the roster so remote agents show their owner and owned agents show their local slot.
- [x] 6.6 Wire task create, move, assign, comment, and status changes to the existing Kaneo APIs and refresh the board.
- [x] 6.7 Call the runtime board `kick()` on realtime events and after local board mutations.
- [x] 6.8 Preserve unsaved task text and show a non-destructive conflict message when the board changes under the user.
- [ ] 6.9 Add renderer tests for the board tab, project selection, remote assignee display, permission errors, and view-mode migration.

## 7. Cross-Client Coordination and Local Task Retirement

- [x] 7.1 Delete `team_task_create`, `team_task_update`, and `team_task_list` from the MCP, stdio, CLI, and api-types tool registry.
- [x] 7.2 Drop the `team_tasks` table, its repository methods, and `teams.kaneo_project_id`; resolve boards through `TeamBoardWorkPort::list_projects`.
- [x] 7.3 Make the team activity view mailbox-only and remove the local task card, dependency resolver, and `team.taskChanged` event.
- [ ] 7.4 Add a two-client integration test: client A creates a task for client B's agent, client B wakes and claims it, client A sees the status.
- [ ] 7.5 Add a concurrent-claim integration test proving only one client records in-progress work.
- [ ] 7.6 Add a test proving local mailbox messages are not delivered to another client's runtime.

## 8. Documentation and Verification

- [x] 8.1 Add i18n keys for the Board/Activity tabs, project selection, remote member labels, unavailable member, join action, board errors, and conflict messages.
- [x] 8.2 Update the team runtime and Kaneo board documentation in `openspec/changes/team-kaneo-board-collaboration/notes.md` after implementation evidence exists.
- [x] 8.3 Run `bunx tsc --noEmit` and fix type errors.
- [x] 8.4 Run `bun run lint` and `bun run format` on changed files.
- [x] 8.5 Run targeted AionCore Rust tests for provisioning, token identity, and board watcher.
- [x] 8.6 Run targeted renderer Vitest suites for team membership, board panel, view mode, and task tools.
- [ ] 8.7 Run the packaged app with two isolated profiles against one Kaneo instance and verify cross-client board collaboration.
