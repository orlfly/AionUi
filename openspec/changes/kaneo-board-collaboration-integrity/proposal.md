## Why

The board is now the only shared task surface, but three guarantees the design depends on are not yet delivered. Task history is written by an in-process event subscriber after the mutation commits, so a crash between the two loses the record, and several mutations never send the acting persona at all. Board work only reaches a team runtime: a single project-scoped assistant is never woken by an assignment. And a client that claims a task and dies leaves an unreclaimable claim, while the realtime kick path has no caller and every client pays a full board poll.

Closing these gaps is what makes the stated goal true rather than aspirational: every task has a record, and a single agent, a team, and several clients can all develop a project from the same board.

## What Changes

- Every task mutation SHALL write exactly one durable activity record inside the same database transaction as the mutation, covering creation, claim, review claim, release, status transition, pause/resume, assignee, priority, due date, title, description, move, and delete, with the actor identity (user id, agent key id, roster agent role) and the previous and next values.
- Task history SHALL be readable as a stable, ordered, per-task feed that does not depend on any client being online, and SHALL be surfaced in the team board task detail as well as the project workspace.
- Board work discovery SHALL cover three deployment shapes with the same rules: a single project-scoped assistant, a team runtime with several members, and several clients watching the same team at once.
- A project-scoped assistant SHALL be woken when a board task assigned to its own identity becomes actionable, with the same deduplication and in-flight rules the team watcher already uses.
- **BREAKING**: an agent-authenticated status move SHALL be rejected when it would leave the stage the caller's role owns, including the cross-project `move` path that currently writes any requested column.
- Agent-authenticated requests SHALL pass a single project scope assertion, so a key minted for one project cannot read or mutate another project's board through any route.
- A claim that has not progressed within a bounded window SHALL be reported as stalled and SHALL be reclaimable by the owning role without direct database surgery.
- A roster agent SHALL be unique per (owner, local assistant), and repeated roster adds SHALL be idempotent instead of creating duplicate roster rows.
- Board reads SHALL support an incremental cursor so a client polls only tasks changed since its last pass, keeping cost bounded as projects and clients grow.
- Board freshness SHALL have a wired realtime accelerator with polling as the correctness fallback, and the perceived staleness target SHALL be stated and tested.

## Capabilities

### New Capabilities

- `kaneo-task-record-integrity`: durable, atomic, attributable task history for every mutation path, readable per task and independent of client state.
- `kaneo-board-work-coverage`: one work-discovery contract for a single agent, a team, and concurrent clients, including project-scoped wake, realtime acceleration, and incremental reads.
- `kaneo-board-mutation-guards`: invariants that no caller can bypass, covering stage gates, project scope, claim liveness, and roster identity uniqueness.

### Modified Capabilities

<!-- None. The base board collaboration behaviour lives in the pending change team-kaneo-board-collaboration, which this change builds on without re-specifying it. -->

## Impact

- Vendored Kaneo API: task controllers (`move`, `release`, `pause`, `resume`, `update-task-assignee`, `update-task-description`, `bulk-update-tasks`, `delete-task`), activity writers, stage gate helpers, and a schema migration adding the roster uniqueness constraint.
- AionCore: a project-scoped board watcher that shares the team watcher's planner, a board kick route that clients call after board mutations, and the incremental cursor plumbing.
- Renderer: team board task detail gains the record feed, board and roster refresh react to mutations instead of waiting for the next poll.
- Tests: record completeness matrix over every mutation path, multi-client claim races, single-agent wake, stalled claim recovery, and cursor pagination.
- Out of scope: offline read-only board snapshots, cross-region replication, and packaging changes.
