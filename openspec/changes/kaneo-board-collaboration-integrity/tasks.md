## 1. Schema and migrations (Kaneo)

- [x] 1.1 Extend the activity schema with `project_id`, `actor_role`, `actor_agent_id`, and `source`, and make `task_id` nullable.
- [x] 1.2 Add a migration that backfills `project_id` for existing activity rows from their task, then makes `project_id` not null for task-backed rows.
- [x] 1.3 Add `task.claim_expires_at` with a nullable default and an index on `(status, claim_expires_at)` for stalled scans.
- [x] 1.4 Add a partial unique index on `agent(owner_user_id, local_assistant_id)` and a migration that merges existing duplicates, re-pointing `task.user_id` and `team_agent.agent_id` before deleting.
- [x] 1.5 Regenerate the drizzle migration set and add migration tests for backfill, duplicate merge with assignees preserved, and idempotent index creation.

## 2. Transactional task records (Kaneo)

- [x] 2.1 Generalize `recordTaskMutation` into a transactional writer that takes before/after snapshots, an actor descriptor, and a mutation kind.
- [x] 2.2 Wire the writer into create, claim, review claim, release (both kinds), pause, resume, status, assignee, priority, due date, title, description, move, and delete.
- [x] 2.3 Remove activity insertion from the event subscribers in `activity/index.ts`, keeping the subscriptions only for realtime fan-out and notifications.
- [x] 2.4 Make delete write a `deleted` record with `project_id` set and `task_id` null, and confirm task-scoped reads still work for live tasks.
- [x] 2.5 Emit exactly one record per task in bulk update and none for unchanged tasks.
- [x] 2.6 Pass the acting persona (user id, agent key id, agent role, roster agent id, source) from every controller, including move, release, pause, and resume.
- [x] 2.7 Add a record completeness test matrix: one case per mutation kind asserting record kind, actor fields, and before/after values.
- [x] 2.8 Add a test that a rejected mutation writes no record and a committed mutation is readable immediately after the response.

## 3. History read surface

- [x] 3.1 Add cursor paging to the per-task activity feed with a stable `(created_at, id)` cursor.
- [x] 3.2 Add a project activity feed filtered by `project_id` that still shows deleted tasks.
- [x] 3.3 Expose the per-task history through the board tools available to agents, without adding a new team-scoped tool.
- [x] 3.4 Render the history feed in the team board task detail, reusing the existing project workspace activity component.
- [x] 3.5 Add paging tests under concurrent appends and a test that a second client sees another client's create, claim, and submit records.

## 4. Stage gate and scope guards (Kaneo)

- [x] 4.1 Extract the transition guard from `update-task-status` into `assertStatusTransition` in `task/task-stage.ts` with unit tests covering each stage pair.
- [x] 4.2 Call the guard from move, rejecting an agent status change and rejecting a missing destination column instead of defaulting to the first column.
- [x] 4.3 Call the guard from bulk update, release, pause, and resume so no agent path changes status unguarded.
- [x] 4.4 Keep the human override path and record it as a human action with previous and next status.
- [x] 4.5 Add `assertAgentProjectScope` and route every agent-keyed read and write through it, replacing the ad hoc checks in claim-next, project-context, agent-role, and team access middleware.
- [x] 4.6 Add tests for cross-project read rejection, cross-project move rejection, and missing project identifier falling back to the bound project.
- [x] 4.7 Validate assignment targets: reject unknown or foreign identities and accept roster agents, the caller's own user, and explicit human reservations.

## 5. Claim leases

- [x] 5.1 Set `claim_expires_at` on claim and on gate claim, using a configurable lifetime with a 30 minute default.
- [x] 5.2 Renew the lease on every successful agent write for a held task.
- [x] 5.3 Add a renew endpoint and call it from the Kaneo MCP server while a task is held.
- [x] 5.4 Compute and return `stalled` in task reads, and allow the owning role to claim a stalled task without an explicit release.
- [x] 5.5 Write a record when a stalled claim is reclaimed, naming the previous claimant and the reason.
- [x] 5.6 Return a distinct `claim lost` error to the previous claimant and leave the current claimant's state unchanged.
- [x] 5.7 Add tests for expiry, healthy renewal, reclaim, and the late-write rejection.

## 6. Roster add idempotency

- [x] 6.1 Turn the roster add path into an upsert that returns the existing agent for a repeated add.
- [x] 6.2 Make concurrent adds of the same assistant produce one agent and one membership row.
- [x] 6.3 Keep two different assistants of one owner as distinct roster agents.
- [x] 6.4 Update the renderer roster sync to treat an idempotent add response as success without a second refresh.

## 7. Discovery coverage in AionCore

- [x] 7.1 Extract the watch planner and wake sink so a host can supply its own identity set and wake callback without changing `BoardPlan`.
- [x] 7.2 Keep the team watcher as one host and prove its behaviour is unchanged with the existing tests.
- [x] 7.3 Add a project-scoped watch host keyed by (user, project) that starts when a conversation binds to a Kaneo project with an agent identity.
- [x] 7.4 Resolve the solo identity set from the bound agent id, roster agents bound to the assistant, and the user id for human-assigned work.
- [x] 7.5 Enqueue solo wakes into the conversation work queue with the same dedupe and in-flight rules as the team wake.
- [x] 7.6 Stop the solo watch when the conversation closes, and share one poll across conversations on the same project.
- [x] 7.7 Add tests for single-assistant wake, team assignee isolation, busy-assistant queuing, and reassignment cancelling a pending wake.

## 8. Board freshness

- [x] 8.1 Kick the team watcher when a board event arrives for its team, and kick the project watch when an event arrives for its project.
- [x] 8.2 Kick immediately after a local board mutation from the renderer.
- [x] 8.3 Revalidate the board and roster queries on a kick instead of waiting for the next poll.
- [x] 8.4 Add latency tests that measure wake time with realtime connected and with realtime disabled, asserting the targets from the spec.
- [x] 8.5 Confirm reconnection does not replay completed, remotely claimed, or non-actionable work.
- [x] 8.6 Two-client packaged smoke on one shared board: a create, a rename, and a stage change made through the API reached both clients with no lost updates (`scripts/smoke-board-cross-client.mjs`).
- [x] 8.7 Repackage with the 3 s relay, the raised proxy budget, and query-token relay auth; the second two-client smoke measured board readiness at 0.5 s on both clients and create/rename/status convergence at 2.5-3.0 s, inside the 5 s realtime target. Run 1 (12-20 s) was polling because `EventSource` cannot send an `Authorization` header and the relay answered 401.

## 9. Incremental board reads

- [x] 9.1 Add `updatedSince` and `limit` to the project task list and return `{ tasks, nextCursor, removed }`.
- [x] 9.2 Derive `removed` from deletion records inside the cursor window and define the retention window.
- [x] 9.3 Return a clear signal when the cursor is too old or unparsable, and fall back to a full read.
- [x] 9.4 Thread the cursor through the AionCore board port and both watch hosts.
- [x] 9.5 Add paging tests for changed-only results, deletions, and cursor invalidation.

## 10. Verification and documentation

- [x] 10.1 Add a multi-client race test where two keys claim the same task and exactly one wins, with the loser's wake not repeating.
- [x] 10.2 End-to-end single-agent run against a packaged client: the board task was created and assigned, the wake reached the agent conversation, the agent claimed it with a lease, and it moved the task to in-review. Measurements and attribution in the notes; the run also found that the Kaneo MCP had no claim tool at all, which is fixed.
- [x] 10.3 Add an end-to-end team test: two members, separate assignments, each wakes only its own task and both records are attributable. `scripts/smoke-team-board-e2e.mjs` covers the whole flow (Kaneo team and roster, per-member roster tokens, local team with per-member Kaneo MCP servers, model pinning, one task per member, then a per-member wake/claim/attribution check). A packaged run passed with two Aion CLI members on a funded model: both woke on their own task in ~12.1 s, both claimed it as their own roster agent in ~18.1 s, neither conversation carried the other member's task id, and each task recorded exactly one claim by its own agent. Getting there exposed three real defects, all fixed: a snapshot-mode board pass re-woke every assigned task on every poll, a dormant teammate never woke on a board assignment (the intent queued for a slot with no event loop), and the first member attach erased the project-scoped Kaneo MCP server, so members had no claim tool. See the notes for the run record.
- [x] 10.4 Update the board guidance text to state that history is the durable record and that a lost claim requires a re-read before writing.
- [x] 10.5 Run the vendored Kaneo test suite, the AionCore team suites, and the renderer suites, and record the results in the change notes.
