# Notes — optimize board task assignment

Running record of evidence and findings. Numbers are from the live managed Kaneo
(6 team tasks / 42 activity rows) unless a run is named explicitly.

## Baseline (before)

| Signal | Value |
| --- | --- |
| Comment rows with `actor_role`/`source` NULL | 6 of 6 |
| `status_changed` rows whose `old_status = new_status` | 4 of 42 |
| Claim latency on board wakes | 224 s, 511 s, 702 s, 726 s |
| Agent-assigned tasks never claimed | 2 of 6 |
| Roster roles vs gate roles | `coding`×6 + `testing`×1, no `code-review`, no `devops` |
| Delivery outcome | one `team batch delivery retry limit reached; messages abandoned and slot paused` |

## Group 1 — records (done)

Findings that changed the plan:

1. `createComment` and `createActivity` inserted rows with `project_id` NULL. The
   backfill in the schema migration only covers rows that existed at migration
   time, so every comment written after a boot was invisible to the
   project-scoped history (`GET /api/activity/project/{id}`) and broke the
   `schema-integrity` invariant. Both controllers now resolve the task's project
   first and persist it. `tests/api/schema-integrity.integration.test.ts` covers
   the invariant.
2. The router-level middleware in `src/task/index.ts` already renews the caller's
   lease after every successful agent write. The early return for a repeated
   status therefore needs no update of its own; the only thing left to fix was
   that `renewHeldClaim` bumped `updated_at` through the column's `$onUpdate`,
   which made the incremental board read re-send a task nobody changed. It now
   keeps `updated_at` (`sql\`${taskTable.updatedAt}\``).
3. `POST /api/task/claim/{id}` writes exactly one `claimed` record carrying
   `oldStatus`/`newStatus`; it never emits a separate `status_changed` row. The
   duplicate same-status rows in the baseline came from the agent re-affirming
   `in-progress` after the claim, which the early return now swallows.

After (disposable Postgres 55433 + API from source on 1338, 13 files / 55 tests
green):

| Signal | Value |
| --- | --- |
| Agent comment persona (`agent_key_id`, `actor_role`, `actor_agent_id`, `source`) | populated, `source = agent` |
| Web comment persona | `source = web`, key/role/agent NULL |
| Records written by a repeated status write | 0 |
| `updated_at` / delta cursor after a repeated write | unchanged |
| `status_changed` rows with `old_status = new_status` on new writes | 0 |
| Claim latency (suite, first claim after wake) | n/a in this group |

Open follow-ups noticed while working here (not in this change's scope):

- The GitHub/GitLab/Gitea import and webhook comment inserts also omit
  `project_id`, so imported comments stay out of the project feed. Same one-line
  fix, different call sites.

## Group 2 — assignment health (done)

`GET /api/project/{projectId}/assignment-health?window=1h|6h|24h|7d|30d`
(`window` defaults to `7d`) returns:

- `claimLatency`: first claim per task minus the hand-off that produced it
  (`created`/`assignee_changed`, falling back to the task's own creation), with
  buckets `under-60s`, `1-5m`, `5-15m`, `over-15m` and nearest-rank p50/p90.
- `unclaimed`: agent-assigned tasks with no claim in a claimable stage, with
  `waitingSeconds` and `stalled` (60 s claim deadline).
- `pastDeadline`: claims whose lease already elapsed.
- `releases`: every `released` record with its reason, and how many were
  `delivery_abandoned`.
- `gateCoverage`: the four gate roles, roster coverage, and the tasks waiting on
  each; `covered` only judges roles that actually have work waiting.
- `attribution`: human/agent/system/unknown plus the raw `bySource` counts.

Findings:

1. The `timestamp` columns hold the writer's wall clock and the driver reads them
   as UTC, so a window boundary taken from `new Date()` sits eight hours away
   from the rows in `Asia/Shanghai`. The controller reads the clock from the
   database (`extract(epoch from now()::timestamp - '1970-01-01')`, a number on
   purpose) so every comparison happens in the frame the rows were written in.
   `db.execute` on a parameterless statement uses the simple query protocol,
   which is why a `now()` column arrives as a string and was silently in a
   different frame.
2. Coverage rows exist for gate roles only (`code-review`, `testing`,
   `product-design`, `devops`); `coding` is not a gate role and is never
   reported as covering a gate.
3. The route's workspace middleware answers 400 for an unknown project before
   the controller's 404 path can run, matching the other project routes.

Migration `0059_assignment_health_index.sql` adds
`activity_task_created_type_idx (task_id, created_at, type)`.

Proxy and renderer: `GET /api/kaneo/projects/{id}/assignment-health` in
AionCore (`service.assignment_health` passes the window through),
`ipcBridge.kaneoProjects.assignmentHealth`, `kaneoKeys.assignmentHealth`, and
`useAssignmentHealth` (30 s refresh, no retry on error, so an older core just
shows no strip).
