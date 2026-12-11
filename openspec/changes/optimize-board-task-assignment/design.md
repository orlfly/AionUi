## Context

The board is the only shared work surface, and three separate layers decide whether an assignment actually lands:

```
 assign (human/UI)      wake (client watcher)        claim (member turn)        record (server)
 ─────────────────      ─────────────────────        ───────────────────        ──────────────
 task.assignee_agent_id  BoardWake{key,task,slot}    claim_task via roster token  activity row
 required_role stage     mailbox row + work intent   status move to in-progress   status_changed
                         event loop delivery
```

Measured on the real board and in the client runs from today:

| Observation | Value |
| --- | --- |
| Claim latency, four claimed tasks | 224 s, 511 s, 702 s, 726 s |
| Agent-assigned tasks never claimed | 2 of 6 |
| Wake to claim in a controlled run (context-free wake) | 12.1 s wake, 18.1 s claim |
| Tool calls before the claim in that run | 10+ (`team_read_messages`, `team_members`) |
| Activity rows for 6 tasks | 42, of which 4 are no-op `in-review → in-review` |
| Comment rows with `actor_role` and `source` NULL | 6 of 6 |
| Abandoned deliveries | 1 (`retry limit reached; messages abandoned and slot paused`) |
| Roster roles vs gate roles | coding 6, testing 1; gates need `code-review`, `testing`, `devops` |

The record layer already exists and is transactional, so this change does not add a new store. It makes the dispatch carry enough to act, makes failure legible, and makes the records answer "who, when, what" without client state.

## Goals / Non-Goals

**Goals:**

- A woken member starts with the task snapshot: no discovery calls before the claim.
- A wake whose claim does not happen is reported, not silently retried.
- Abandoned or paused delivery returns work to the board instead of parking it on a dead member.
- Every activity row carries the same persona triple (`agent_key_id`, `actor_role`, `actor_agent_id`) plus `source`, comments included.
- No-op status writes stop creating records.
- Assignment health is computable from the board records alone, per project and per window.
- A task entering a gate whose role has no roster agent is visibly marked for human handoff.

**Non-Goals:**

- No new analytics store, no warehouse export, no cross-project dashboards.
- No change to claim atomicity, the stage gate rules, or who may advance a stage.
- No backfill of historical records; legacy rows stay as they are and are reported as unknown.
- No automatic model or provider selection for a member.
- No change to the single-agent (non-team) project board beyond the shared record and no-op fixes.

## Decisions

### D1. The wake carries a structured task snapshot, built by the watcher

The board watcher already holds the discovered task. It composes the wake as a bounded block (target 2 KB) with `id`, `number`, `title`, status, `required_role`, project id, the claim deadline, and the acceptance-criteria slice of the description. The mailbox row keeps the same content so a member that reads messages later sees the identical text.

`Acceptance` extraction is a small helper (markdown heading match on `Acceptance Criteria` / `验收标准`, first N bytes, ellipsis marker) living next to the wake builder so both the wake and the task detail can use it.

*Alternative rejected*: a new `board_task_context` tool the member calls first. It costs a round trip, and the measured problem is precisely that the member burns turns discovering what it was assigned.

*Alternative rejected*: send the whole description. Descriptions can be large and would dominate the model context; a bounded slice keeps the wake predictable.

### D2. The dedupe key gains the claim deadline, nothing else

`BoardWake.key` becomes `(status, updated_at, claim_deadline)`. The plan's in-flight set still suppresses a second delivery while a batch is active, so a retry within the same lease is free, and an expired claim produces a genuinely new delivery.

*Alternative rejected*: a server-side wake ledger. It would duplicate the client's in-flight state and needs a new table for no measurable gain; the client is the only producer of wakes for its own slots.

### D3. "Stalled" is derived on the server from task state, not from client logs

A task is stalled when it is assigned to an agent, is in a claimable stage, and either has no `claimed` record within the dispatch window or its `claim_expires_at` has passed. This is computed from `task` plus `activity`, so any client can show the same answer.

*Alternative rejected*: reporting stalled wakes from the client's in-memory ledger in the health response. It would make health client-specific, which contradicts "a client that never assigned the work computes the same summary".

### D4. Retry exhaustion releases the claim through the board, with a record

On the event loop's retry-exhaustion path the runtime, in order: marks the slot `paused` with the failure reason, publishes the member state, and calls the board release with the member's roster token, recording `released` with `reason: delivery_abandoned`. The release is compare-and-set on the claim identity, so a recovered member that re-claims in between is not clobbered.

A paused slot receives no new board wakes until resumed; resume is an explicit user action in the team view (and is also attempted automatically when the member runtime reports ready again).

*Alternative rejected*: leave the claim in place and only mark the member paused. The task then looks owned, its roles cannot claim it, and the board shows work in progress that nobody is doing, which is exactly the silent stall this change removes.

### D5. Gate readiness is a derived flag, not a new column

For a task in a gate stage (`in-review`, `in-testing`, `ready-for-release`), `handoff_required` is true when the stage's owning role has no roster agent in the project's team. It is derived on read (the board read already fetches the roster for the team), so there is no migration and no state to keep in sync.

When true, the board read marks the task and the team view shows "needs a person". The transition itself is still allowed, so an agent can submit for review even on a roster without a reviewer, and the gap is recorded rather than hidden.

*Alternative rejected*: reject the transition with `GATE_ROLE_UNAVAILABLE`. It converts a visible stall into a hard failure and blocks submitters from doing the right thing.

### D6. Comments use the same persona helper as mutations

`writeTaskRecord` already takes an `actor` with `user_id`, `agent_key_id`, `actor_role`, `actor_agent_id`, `source`. The comment controller is refactored to build the actor through `actorFrom(...)` (the same helper the status route uses) and to persist `actor_role`, `actor_agent_id`, and `source`. No schema change: the columns exist.

*Alternative rejected*: derive the role at read time by joining the agent key. It cannot work for deleted keys and keeps the "who" ambiguous exactly where the analysis needs it.

### D7. A same-status write is a lease renewal, not a transition

`update-task-status.ts` returns early when `status === existingTask.status`: it still evaluates the review-lock and human-handoff guards, still renews `claim_expires_at` when the caller holds the claim, but writes no `status_changed` record and does not bump `updated_at`.

This also removes the "claim then move to the same status" duplicate that the MCP `claim_task` path produces after a successful claim.

*Alternative rejected*: filter no-op rows at read time. It hides real writes from every other consumer and leaves the append-only stream lying about what happened.

### D8. Health is one server-side aggregate endpoint

`GET /api/project/{projectId}/assignment-health?window=7d` returns: claim latency buckets and p50/p90, agent-assigned tasks with no claim, claims past deadline, abandoned releases, gate-role coverage per role, and attribution split (human, agent, unknown). Every number carries the task ids behind it so the UI can drill in. AionCore proxies it like the other board reads; the renderer shows it as a summary strip on the team board.

Query cost is bounded by the window and by an index on `activity(task_id, created_at, type)`; the implementation adds that index if it is missing.

*Alternative rejected*: compute in the renderer from the task list. The board list is task-shaped, not record-shaped, and it would need every task's full history to compute latency.

## Risks / Trade-offs

- **[Wake payload grows the prompt]** → bounded to ~2 KB with a truncation marker; acceptance slice only, no full description.
- **[Auto-release can race a recovering member]** → compare-and-set on the claim identity; a release that does not match the observed claim is a no-op and is reported as such.
- **[Pausing a member hides work]** → the same response also releases the claim and records why, so the task returns to the claimable pool, and the team view shows the paused member next to it.
- **[Health query on a large project]** → window bound, aggregate SQL, one index; the endpoint is read-only and cacheable per window.
- **[No-op guard changes observable behavior]** → clients that relied on `status_changed` to confirm a write will see no record; the write still returns the updated task, and the MCP claim path already returns success.
- **[Derived `handoff_required` costs a roster read]** → the team board already fetches the roster; single-agent projects fall back to "no roster" and never show the flag.
- **[Legacy records skew health]** → explicit unknown bucket, stated in the response, never counted as human.
- **[Paused/resumed state is per client]** → a paused slot is local runtime state; another client of the same team sees the task as claimable, which is correct and is why the release is recorded on the board.

## Migration Plan

1. Vendored Kaneo first (additive): persona on comments, no-op guard, health endpoint and its index. Existing clients keep working; the only behavior change is fewer no-op records.
2. AionCore second: wake payload, dedupe key with deadline, release-on-abandon, paused member state. Requires the Kaneo release reason field that step 1 already ships.
3. Renderer last: health strip, handoff badge, paused member state. Feature-visible only when the endpoint answers, so an older core degrades to no strip.
4. Rollback: revert the renderer, then AionCore; the Kaneo additions are inert without them and need no data rollback. No schema migration means no down-migration.

## Open Questions

- Claim window: reuse the existing `nextClaimExpiry()` default, or make it per project? Proposal assumes the existing default with the deadline shown in the wake.
- Should health compare agent claim latency against human-assigned tasks in the same window? Leaning yes, as a second column, since it makes "agents are slower" falsifiable.
- Resume of a paused member: user action only, or also automatic when the runtime reports ready? Proposal assumes both, with the automatic path rate-limited.
- Do we want a compact `assignment_health` tool for agents, or is the HTTP endpoint enough for now?
