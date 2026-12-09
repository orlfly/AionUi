## Context

The board became the only shared task surface in `team-kaneo-board-collaboration`. Its correctness rests on three properties that are currently weaker than the design assumes:

1. **Records are not part of the mutation.** `update-task-status`, `claim-task`, and `task-mutation-effects` publish an in-process event, and a subscriber in `activity/index.ts` inserts the activity row afterwards. A crash between commit and subscriber loses the record. Several mutations (`move`, `release`, `pause`, `resume`, `update-task-assignee`, `update-task-description`) publish without `agentKeyId`, so the acting persona disappears. Deletion cascades the activity rows away.
2. **Work discovery is team-only.** `team_board_watcher` is spawned per team runtime and maps `kaneo_agent_id` to a local slot. A project-scoped assistant has no watcher and is never woken by an assignment. The kick channel exists but nothing calls it.
3. **Claims are permanent.** `claimedBy` is cleared only by an explicit release or a gate transition. A client that dies mid-task blocks the task forever.

Kaneo already has the primitives this change needs: a transactional DB, stage-gate helpers in `task/task-stage.ts`, an activity table, an event bus for fan-out, and a task table with `updatedAt`. AionCore already has the dedupe planner (`BoardPlan`), the mailbox wake path (`wake_board_task`), and the kick channel. This change reuses both instead of inventing parallel machinery.

## Goals / Non-Goals

**Goals:**

- Make the record the mutation: one activity row per mutation, same transaction, actor identity always present.
- Give the record a home that survives task deletion, so project history is not truncated.
- Extend discovery from "team runtime only" to one contract that covers a single project-scoped assistant, a team, and several clients.
- Close the bypasses that let an agent leave the stage gates, and make project scoping a single assertion.
- Bound claims with a renewable lease so a dead client cannot hold work.
- Keep cost bounded with incremental reads and a realtime accelerator that has a polling fallback.

**Non-Goals:**

- Offline board snapshots or any local task replica. The answer to "offline" stays "board unavailable", not "local copy".
- Cross-region replication, multi-tenancy changes, or packaging.
- New agent-facing tools. The Kaneo tool surface stays as it is; lease renewal is implicit plus a server endpoint.
- Reworking the seven-role model or the gate chain itself.

## Decisions

### D1. Activity rows are written inside the mutation transaction

Replace the "publish then insert" pair with a transactional writer, `recordTaskMutation(tx, before, after, actor, kind)`, called by every mutating controller before it returns. `publishEvent` stays, but only for fan-out (realtime, notifications, relation refresh); correctness no longer depends on it.

Alternatives considered: making the subscriber transactional (impossible, it runs after commit), an outbox with replay (more moving parts than the value here), or a database trigger (opaque, and actor identity is not available in the trigger context).

### D2. Activity becomes a project-scoped audit feed

Add `projectId` (backfilled), `actorRole`, `actorAgentId`, and `source` to `activity`, keep `eventData` for before and after values, and make `taskId` nullable. A deletion writes a row with `projectId` set and `taskId` null, so the project feed keeps the record after the task row is gone. `GET /activity/{taskId}` keeps its shape; a project feed and a per-task cursor are added.

Alternatives considered: a separate `task_audit` table (duplicates the surface and splits history), or soft-deleting tasks (changes delete semantics for every consumer).

### D3. One stage-gate function, called by every write path

Extract the guard currently embedded in `update-task-status.ts` into `assertStatusTransition(existingTask, nextStatus, actor)` in `task/task-stage.ts`. Call it from status, move, bulk update, release, pause, and resume. For `move`, an agent caller may not change status: the destination column must equal the current status, otherwise the request is rejected. If the destination project has no matching column, the move is rejected instead of defaulting to the first column. Human sessions keep the override and the record marks it as a human action.

Alternatives considered: forbidding agent moves entirely (rejects a legitimate "misfiled task" case), or only guarding `done` (leaves the testing and acceptance gates open).

### D4. One project scope assertion

Add `assertAgentProjectScope(apiKey, projectId)` and route every agent-keyed read and write through it. Semantics: a bound key with no requested project uses its bound project; a requested project that differs is rejected; an unbound key is unchanged. Replace the ad hoc checks in `claim-next-task`, `agent/project-context`, `utils/agent-role.ts`, and `utils/team-access-middleware`.

Alternative considered: leaving the four sites as they are. Rejected because every new route is a chance to forget one, which is exactly how the current `move` gap appeared.

### D5. Claims become leases with explicit renewal

Add `claimExpiresAt` to `task`. Claiming sets it to now plus the configured lifetime (default 30 minutes). Any successful agent write for the task, and a periodic renewal from the MCP server while a task is held, extends it. A task whose lease elapsed and which is still in an actionable stage is computed as `stalled: true` in reads and can be claimed by the owning role without an explicit release. Because write authorization compares `claimedBy` to the caller's key, the old claimant's later writes fail as soon as another key reclaims, with a `claim lost` message. Reclaiming writes a record naming the previous claimant.

Alternatives considered: auto-release on expiry (silently loses attribution and races with a slow but healthy agent), or no lease at all (current state, blocks work).

### D6. Roster uniqueness by partial unique index

Add a partial unique index on `agent(owner_user_id, local_assistant_id)` where `local_assistant_id IS NOT NULL`, and turn the add path into an idempotent upsert that returns the existing row. A migration reconciles existing duplicates by keeping the earliest row, re-pointing `task.userId` and `team_agent` to it, and deleting the rest inside one transaction.

Alternatives considered: unique on `(owner, name)` (breaks on rename), or client-side dedupe only (already exists and is exactly what failed).

### D7. Discovery is a scope-agnostic planner with two hosts

`BoardPlan` already encodes the dedupe contract (version key, pending, in-flight, terminal reset). Keep it unchanged and introduce two hosts that feed it:

- `TeamBoardWatch`: current watcher, membership mapping from roster agent to local slot.
- `ProjectBoardWatch`: one watch per (user, project, assistant), started when a conversation binds to a Kaneo project with an agent identity, stopped when the conversation closes or goes idle. It resolves its own identity set as the bound agent id, plus roster agents bound to that assistant, plus the user id for human-assigned work.

Both hosts call the same `plan()` and the same wake sink (`wake_board_task` for team slots, a conversation work enqueue for solo). Watches are keyed by project so two conversations on one project share a single poll.

Alternative considered: reusing `TeamSession` with a synthetic team. Rejected because it would create local team rows for non-team users.

### D8. Realtime accelerates, polling guarantees

Wire the existing kick channel: the Kaneo event stream (already relayed to the renderer) triggers a kick for the affected team or project, and a board mutation performed locally kicks immediately. Polling intervals stay as the correctness fallback (10 s watcher, 20 s board view). Freshness targets in the spec (5 s with realtime, 20 s without) are asserted in tests by measuring wake latency, not by inspecting implementation.

Alternative considered: long-poll or websocket delivery of tasks to AionCore. Rejected for now because it duplicates the relay that the renderer already consumes and adds reconnection state that polling makes unnecessary.

### D9. Incremental reads with cursor and derived tombstones

Add `updatedSince` and `limit` to the project task list, returning `{ tasks, nextCursor, removed }`. The cursor is `updatedAt|id`. Removals are derived from the deletion records introduced in D2 inside the cursor window, so no new tombstone table is needed. A cursor older than the retention window (7 days) or unparsable triggers a full reconciliation and a fresh cursor.

Alternative considered: a dedicated tombstone table (one more table to keep consistent), or ETags per task (many requests).

## Risks / Trade-offs

- **Record insert now fails the mutation** → the failure mode becomes "write rejected" instead of "record lost". Acceptable: losing an audit record on a claimed mutation is the worse outcome, and the insert is a single row in the same transaction.
- **Lease reclaim can steal slow work** → 30 minute default, renewal on every agent write, explicit record on reclaim, and a `claim lost` error that preserves the new claimant's state.
- **Move restriction is breaking for agent flows** → error messages name the stage rule and the correct tool (`update_task_status`), and the release notes call it out.
- **Project watcher adds poll load** → watches keyed by project, shared across conversations, and incremental reads bound the payload.
- **Nullable `taskId` weakens the task foreign key** → project id becomes the required scope for audit queries; task-scoped queries still filter by `taskId`, and the migration backfills `projectId` for every existing row.
- **Two discovery hosts could drift** → both must go through `BoardPlan` and a shared test suite that runs the same scenarios against each host.

## Migration Plan

1. Schema: activity columns plus backfill of `projectId`, `task.claimExpiresAt`, and the partial unique index with duplicate reconciliation. All additive except the index, which is guarded by the dedupe step.
2. Records first (D1, D2): no behavior change for callers, and the new feed is additive.
3. Guards (D3, D4, D6): D3 is the only breaking step. D4 and D6 are tightening.
4. Coverage (D7): project-scoped watch ships behind the existing board availability check; no local data.
5. Freshness and scale (D8, D9): kick wiring and cursor reads, each independently revertible to full polling.

Rollback: steps 1 and 2 are additive. Step 3 can be reverted per guard. Steps 4 and 5 are client-side scheduling plus an optional query parameter, so reverting them restores the previous polling behavior.

## Open Questions

- Should a stalled claim auto-release after a second, longer window, or stay reclaimable forever? Current design: reclaimable, never auto-released.
- Does the project audit feed need a UI beyond the per-task history, or is API plus per-task enough for the first iteration?
- Should the solo watcher run while the conversation is backgrounded, or only while it is open? Current design: while the conversation is open and for a short grace period after.
