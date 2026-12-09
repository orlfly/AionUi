## Context

AionCore Team Mode is a local runtime: `teams`, `mailbox`, and `team_tasks` live in the client's SQLite database. The renderer merges the Kaneo team directory with that local runtime, but the current projection assumes one owner client: only the owner can materialize a runtime, member teams are read-only, and the in-team board is the local message/task activity view.

Kaneo already provides the shared multi-user surface this change needs:

- Teams own projects and roster agents.
- Tasks are assigned to roster agent ids (`agent.id`), not user ids.
- The project board has columns, status, assignee, priority, dates, comments, blockers, and activity.
- `useProjectBoard`, `BoardView`, `TaskDetailPanel`, and the Kaneo realtime relay are reusable in the renderer.

The missing pieces are ownership-scoped local membership, an exact agent identity in board tokens, and a board-driven work loop. Without them, two clients running the same team cannot see each other's work, and any assistant of the same owner and role can act as another assistant.

## Goals / Non-Goals

**Goals:**

- Make the Kaneo project board the shared coordination plane for Team Mode.
- Keep every client's local runtime limited to the signed-in user's own assistants.
- Let any participant with an owned roster assistant run a local runtime for the team.
- Assign board work to an exact roster agent identity and wake only the matching local assistant.
- Preserve the local mailbox for a client's own assistants without pretending it is cross-client chat.
- Reuse the existing Kaneo board UI and API instead of building a second task system.

**Non-Goals:**

- Distributed team chat or remote execution of another user's assistant.
- A global leader election across clients.
- Replicating local mailboxes between clients.
- Moving assistant prompts, skills, models, or workspaces into Kaneo.
- Replacing the existing Kanban board with a new task model.
- Migrating historical local `team_tasks` rows into Kaneo.

## Decisions

### Decision 1: Local runtime membership is per user, not per team owner

A local team runtime is a per-user projection of a shared Kaneo team. Any user with at least one owned roster assistant may materialize it. The runtime row remains keyed by the Kaneo team id and is scoped by the client's local user id; each client has its own SQLite database, so two clients can hold the same team id without conflict.

On materialization and roster refresh, the client:

- Resolves the roster from `GET /api/kaneo/teams/{teamId}/agents`.
- Keeps only entries with `isMine: true` and a non-null `localAssistantId` that exists in the local assistant store.
- Maps each kept entry to one local slot and records its roster agent id.
- Displays every other entry as a remote member with owner name and no local controls.

Team management endpoints remain owner-only. The renderer must not infer collaboration permission from management permission.

**Alternatives considered:**

- Keep owner-only materialization: rejected because member assistants could never work locally and the board would only ever have one client's agents.
- Materialize remote agents as empty slots: rejected because there is no remote execution path and an empty slot would misrepresent the runtime.
- Treat the local team row as the global team: rejected because it would reintroduce dual ownership and cross-client locking.

### Decision 2: Add an explicit roster-agent binding to local slots

`TeamAgent` and its API response gain `kaneo_agent_id` (the `team_agent.agent.id`). The local runtime stores this value beside `assistant_id` and uses it to:

- Map board assignees to local slots.
- Authorize which local assistant may act on a board task.
- Reconcile a roster refresh without matching by display name.

A roster entry that is owned but has no local assistant is shown as unavailable and produces no slot. A local assistant that is not on the roster is not a team member and cannot receive board work.

**Alternatives considered:**

- Match by assistant name: rejected because names are editable and not unique.
- Match by local assistant id only: rejected because the shared board assigns roster agent ids, not client-local ids.

### Decision 3: Team projects are resolved by reverse lookup

A local team id IS the Kaneo team id: the create route passes `x-kaneo-team-id` into `create_team_with_id`. The team row therefore stores no project binding; `teams.kaneo_project_id` was dropped.

The runtime asks Kaneo which projects the team owns (`TeamBoardWorkPort::list_projects(user_id, team_id)`) and watches the union of their tasks. The renderer resolves the same list and remembers the board the user is looking at as a local view preference (`kaneo.teamProjectSelections[teamId]`), never as team state:

- One project: select it automatically.
- Several projects: require a selection, remembered locally.
- No project: the runtime may still chat locally, but the board tab is empty until a project exists.

**Alternatives considered:**

- Keep a stored `kaneo_project_id`: rejected because it duplicates state Kaneo already owns and goes stale when the project is renamed, moved, or deleted in Kaneo.
- Resolve the project only in the renderer: rejected because the AionCore board watcher must keep working while the window is backgrounded.

### Decision 4: The Team view reuses the project board components

Add a `TeamBoardPanel` that composes the existing project-board pieces with the team's selected project:

- `useProjectBoard` for board data.
- `useKaneoRealtime` plus the existing SWR refresh interval for updates.
- `BoardView`, `FilterBar`, `TaskDetailPanel`, and `NewTaskDialog`.
- The team roster instead of the project member hook when resolving assignee names and avatars.

The current `board` view stays as the local message/task activity view, relabeled **Activity**. A new view mode **Board** hosts `TeamBoardPanel`. Stored `team-view-mode-*` values migrate: legacy `board`/`flow` become `activity`, and the new mode is only written when the user chooses it.

**Alternatives considered:**

- Replace the activity view in place: rejected because local mailbox messages and shared board tasks answer different questions.
- Build a team-specific Kanban: rejected because it duplicates the project board and diverges on permissions, filters, and task detail.

### Decision 5: Agent tokens carry the exact roster agent identity

The AionCore agent token gains an `agentId` claim. The mint request supplies a roster agent id and AionCore verifies, through the linked Kaneo session, that:

- The project belongs to the expected team.
- The agent is on that team's roster.
- The agent is owned by the calling user.

The refresh row stores `agent_id`. A legacy token without `agentId` keeps its current behavior until it expires; new Team Mode sessions always mint with an agent id.

Kaneo's agent-token verifier maps the token to `apiKey.id = agentId` and keeps the JWT id in metadata. Existing task controllers already authorize claims through `apiKey.id`, so claim, review lock, and task ownership become exact per-assistant semantics without a second authorization path.

**Alternatives considered:**

- Keep the role-only token: rejected because two assistants of the same owner and role would be interchangeable, which breaks multi-client assignment.
- Add a new controller-only `agentId` field: rejected because every task route would need a second authorization path and old callers could bypass it.
- Mint tokens per conversation in the renderer: rejected because the renderer is not the trust boundary and refresh must survive renderer reloads.

### Decision 6: AionCore watches the board and wakes the matching local slot

`aionui-team` gains a `TeamBoardWorkPort` trait, implemented in `aionui-app` with the existing Kaneo service:

- List the team's projects (`list_projects`) and their actionable tasks.
- Return task id, status, assignee agent id, update timestamp, and open blocker count.
- Fetch a single task when a wake needs the latest detail.

A `TeamBoardWatcher` runs only while a team runtime is active. It polls every 10 seconds, backs off on errors, and exposes a `kick()` that the renderer calls when the realtime relay fires. The watcher resolves the team's projects first (refreshing the list when empty or every 30 ticks), then reads the tasks of each project:

- Keeps only tasks assigned to roster agent ids that map to a local slot.
- Skips completed, deleted, and blocked tasks.
- Deduplicates by `(task_id, status, updated_at)` and keeps an in-flight set.
- Enqueues one `WorkSource::BoardTask` item to the matching slot with the task id and a short instruction to use the Kaneo task tools.
- Does not auto-claim. The assistant claims through its own token so the board records the correct agent identity and concurrent clients resolve the race atomically.

A task that becomes blocked again or is reassigned away before a slot starts is removed from the pending set.

**Alternatives considered:**

- Renderer-only watcher: rejected because the runtime must make progress when the window is backgrounded or the board tab is closed.
- Auto-claim before waking: rejected because it creates local in-progress state before an assistant has accepted the work and makes failure recovery harder.
- Poll every second: rejected because board reads are network-bound and the realtime relay already shortens latency.

### Decision 7: Cross-client coordination is board state, not mailbox replication

The local mailbox remains the transport for a client's own slots. It is not shared, forwarded, or replayed to another client. Cross-client coordination uses board tasks, assignees, status, comments, and blockers.

The local activity view shows local messages only; the board tab is the authoritative task surface.

**Alternatives considered:**

- Replicate mailbox messages through Kaneo comments: rejected because comments are user-visible task history, not an agent RPC channel.
- Run one shared runtime per team: rejected because it requires remote execution and a global leader, both out of scope.

### Decision 8: The local team task store is deleted

There is no local team task store, in any mode. The `team_tasks` table, `TaskBoard`, `TeamTask`/`TaskStatus`, `UpdateTaskParams`, the task activity items and `team.taskChanged` event, and the `team_task_create` / `team_task_update` / `team_task_list` tools (MCP, stdio, CLI) were all removed. Agents track work with the Kaneo board tools already injected into their conversations.

This is safer than a compatibility facade that would need its own Kaneo client, token, and permission model inside `aionui-team`, and safer than keeping two writable task stores that can disagree.

**Alternatives considered:**

- Keep the local store for unbound teams: rejected because it splits the mental model and keeps a second task vocabulary alive in prompts.
- Proxy local team tools through AionCore: rejected because it duplicates the Kaneo MCP surface and obscures which identity performed the write.

### Decision 9: Server-side authorization is mandatory

The UI hides remote controls, but the server remains authoritative:

- A local runtime slot creation validates that the assistant belongs to the signed-in user.
- A roster agent id is accepted only when it is on the project team's roster and owned by the token subject.
- A board mutation is authorized by the agent token, not by the fact that the renderer displayed a button.
- A remote agent id is rejected for every local slot, mailbox, attach, and runtime operation.

**Alternatives considered:**

- UI-only checks: rejected because the renderer is not a trust boundary and a stale roster can keep old ids visible.

## Risks / Trade-offs

- **Token migration risk** → add `agent_id` as nullable, keep legacy tokens valid until expiry, and only require the new claim for Team Mode board sessions.
- **Board polling load** → one board query per active team runtime per interval, exponential backoff on failure, and realtime-triggered refresh instead of a shorter poll.
- **Wake storms or duplicate work** → deduplicate by task id and update timestamp, keep an in-flight set, and rely on the atomic claim for the final race.
- **Two clients sharing one local assistant id** → they map to the same roster agent and can both be woken, but only one claim succeeds; the loser receives a conflict and stops.
- **Board unavailable** → no new claims, local chat continues, the UI shows retry, and the watcher backs off.
- **Activity/Board confusion** → explicit labels, separate tabs, and a persisted view-mode migration.
- **Project list churn** → the watcher refreshes the team's project list on a slower cadence than the task poll, so an added or removed project lands without a restart.
- **Member runtime permission mistakes** → separate management and collaboration permission checks, with server-side tests for remote and member callers.

## Migration Plan

1. Add nullable `kaneo_agent_id` to local team slot data. Migration `052_drop_local_team_tasks.sql` drops the `team_tasks` table and the `teams.kaneo_project_id` column; the legacy desktop database drops the table in migration v27.
2. Add nullable `agent_id` to Kaneo agent refresh rows and accept old tokens without the claim until they expire.
3. On first open of an existing team, resolve its projects and roster, bind owned slots, and show remote members as read-only. Legacy local task rows are dropped; their ids were never shared, so nothing references them.
4. Migrate persisted `team-view-mode-*`: legacy `board`/`flow` becomes `activity`; the new Board mode is opt-in.
5. Rollback: disable the board watcher and Board tab, keep local chat and the mailbox activity view. No Kanban data is stored locally.

## Open Questions

- Should the Board tab become the default for a team whose project is already known, or stay opt-in until users adopt it?
- Should board polling run only while the team page is open, or for every running team runtime even when the window is backgrounded?
- Should a local leader be allowed to assign a task directly to a remote agent from the board, or should cross-owner assignment require a human action?
- Should a legacy `team_task_*` prompt still be answered by a deprecation hint, or is the unknown-tool error enough?
