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

## Group 5: gate-role readiness

`src/task/handoff.ts` derives the flag on read (`needsHumanHandoff`) and on the
transition that enters a gate (`handoffGap`):

- the stage owner comes from `task-stage.ts` (`code-review`, `testing`,
  `product-design`/`devops`), so the flag cannot drift from the guard;
- the gap is roster coverage only: a stage whose owning role has no roster
  agent (`5.3`). An earlier rule also flagged an assignee whose role could not
  advance the stage, but a task entering a gate still carries the previous
  stage's assignee, so that rule fired on every submission (103 `handoff_required`
  records, `ready-for-release` tasks badged "needs a person" while a devops agent
  claimed them minutes later) and was removed;
- a task already marked `requiredRole === 'human'` is not flagged again;
- a single-agent roster never flags: there is no team to hand work around, and
  the person working the project is the fallback already.

The transition writes a `handoff_required` record with `{status, role}` and
still moves the task (`5.2`). Read-time derivation means the badge cannot go
stale in storage.

## Group 6: renderer surface

`AssignmentHealthStrip` sits above the team board, states the window, and shows
claim latency (p50/p90), unclaimed past the deadline, releases with the
abandoned share, uncovered gate roles and the unattributed record count. It
hides itself when the core has no answer, so an older core degrades to "no
strip". The board card carries a handoff badge that hands the task to a person
in one click, and a paused marker naming the reason for an assignee whose slot
is paused. All strings are in `team.board.*` across the 13 locales.

## Before / after (gate database, 15 files / 63 tests green)

| Measure | Before | After |
| --- | --- | --- |
| `status_changed` rows whose `oldStatus` equals `newStatus` | every repeated agent status write | 0 |
| Records carrying persona (`actor_role`) | comments only, project dropped | 104 of 104 with `project_id` |
| Wake content | "task assigned to you" | id, number, title, stage, role, project, acceptance slice, claim deadline |
| Wake key | status + updated_at | status + updated_at + claim deadline + lapsed | 
| Lapsed claim | no further delivery | exactly one more delivery |
| Undeliverable member | stayed queued, held its claim | paused with reason, claim released as that agent (`delivery_abandoned`), no further wakes |
| Claim latency / unclaimed | not observable | `GET /project/{id}/assignment-health` |
| Uncovered gate stage | warning in one client | flag on the board read + `handoff_required` record |

Claim-latency numbers come from the endpoint itself, computed from `claimed`
records against the assignment time, so they are reproducible for any project
and window instead of being a one-off measurement here.

## Group 7: end-to-end verification

Packaged client (deb 2.2.2 rebuilt with the new Kaneo runtime, core and
renderer), a copy of the live profile for provider credentials, and the live
local Kaneo on 1337.

`scripts/smoke-team-board-e2e.mjs`, two members (Coding01 / Testing01):

- both members woke on their own task (9.05 s and 12.1 s) and neither
  conversation carried the other member's task id;
- each wake message is the new snapshot: task id, `#number`, title, status,
  required role, project, and `Claim by: <deadline>`;
- the lead claimed its own task at 57.3 s (`ownClaim: true`, status
  `in-progress`) with no `team_read_messages` and no `team_members` call: the
  only team tool use before the claim is one `aioncore team capabilities`
  listing;
- the tester could not claim because its model provider returned `502 Bad
  Gateway` from `http://localhost:11434` for every turn; AionCore re-nudged it
  with "Your board task is still in to-do and unclaimed", which is the retry
  path working, and the wake text itself was correct.

`scripts/smoke-board-cross-client.mjs`, two packaged clients on one board:

- create / rename / status change propagated to both clients in 2507-2511 ms
  (A) and 3008-3011 ms (B).

Health and handoff agreement between clients is structural rather than
measured: both numbers come from the same server-side read of the board
records (`handoffRequired` is derived in the board read from the roster,
`assignment-health` recomputes from `activity` on every request), so there is
no client-side copy to drift. A two-account shared project was not stood up:
each client's core reads Kaneo as its own signed-in user, so a project created
by one was not readable by the other, and that is access scoping, not a
disagreement.

## Group 6 — final gates own human handoff and MR creation

- `in-review` / `in-testing` are agent gates: Kaneo `stageOwningRole` now only
  returns a role for `ready-for-release` (`devops`) and `in-acceptance` (the
  submitted artifact role), so entering an uncovered review or testing gate no
  longer records `handoff_required` or sets `handoffRequired`.
- The team board `missingRoleTasks` list and the card handoff tag
  (`isHumanHandoffStage`) apply only at those two final gates.
- MR/PR creation moved out of the step that submits work to `in-review`: role
  templates and skills now commit and push a branch only, `code-review` reviews
  the branch diff, and the MR is created at `ready-for-release` (`devops`) or
  `in-acceptance` (artifact role). `submit-pr` also serves the artifact roles.
- Tests: Kaneo `handoff-readiness` (5), `role-definitions` (7), full gate suite
  74 tests; AionUi team board DOM tests (missing-role filter + handoff badge).

## Group 8 — existing assistants sync role rules and skills

- Existing Kaneo assistants created from earlier bundles kept their old
  `AGENTS.md` rules, role skill list and installed `kaneo-<skill>` bodies.
  `syncKaneoAssistantTemplates` now refreshes them against the linked Kaneo
  role templates: stale `kaneo-<skill>` bodies are re-imported, missing role
  skills are appended to `custom_skill_names` (user custom skills kept), and
  role rules are rewritten preserving any appended project-environment
  segment. Only `template_id = kaneo:<role>` and `Kaneo · … · <role>`
  assistants are touched; unlinked/offline installs stay quiet.
- Runs once on app start (`Main` effect after auth ready, then invalidates
  `assistants.list`) and again for the active assistant before the editor
  loads its resources, so a stale install also catches up when opened.
- Tests: new `kaneoAssistantTemplateSync` suite (11 cases: rules refresh,
  custom-skill preservation, env-segment preservation, explicit-binding names,
  missing-skill skip, package fallback, stale skill body refresh, per-assistant
  failure isolation, startup list mutation) plus editor DOM tests for
  sync-before-detail and non-Kaneo skip.
