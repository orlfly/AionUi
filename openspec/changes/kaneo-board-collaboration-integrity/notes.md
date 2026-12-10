# Implementation notes

Status: partially implemented. 42 of 58 tasks are done; the rest are listed at
the end with the reason.

## Shipped in this pass

### Durable task records (Kaneo)

- `activity` gained `project_id`, `actor_role`, `actor_agent_id`, and `source`; `task_id` is nullable with `on delete set null`, so a deletion record keeps its project scope after the task row is gone. Migration `0058_board_collaboration_integrity.sql` adds the columns, the foreign keys, the two new indexes, and backfills `project_id` from each task.
- `task.claim_expires_at` plus `(status, claim_expires_at)` index.
- New transactional writer `writeTaskRecord` (`src/task/controllers/task-record.ts`). It is called inside the mutation transaction by create, create-from-import, claim, review claim, reclaim, claim renewal, status, assignee, priority, due date, title, description, generic update, move, pause, resume, both release paths, delete, and every bulk operation.
- `activity/index.ts` no longer inserts records from event subscribers. Events remain for realtime and integrations only, so a crash after commit cannot lose the record.
- `GET /api/activity/{taskId}` keeps returning the full array. Added `GET /api/activity/history/{taskId}` (cursor paged) and `GET /api/activity/project/{projectId}` (project feed that still shows deleted tasks). `list_task_activity` in the MCP server now reads the durable records.

### Guards and leases

- `POST /api/task/move/{id}` rejects an agent move whose destination column differs from the current status. A human session keeps the override.
- Bulk `updateStatus` rejects an agent caller when any task would change stage.
- New `agentProjectScope()` middleware mounted on the task, project, comment, and activity routers resolves the target project (directly or through the task/activity id) and enforces the key's project binding. This closes the cross-project read/write gap for every agent route instead of the four ad hoc checks.
- Claim sets a 30 minute lease (configurable through `KANEO_CLAIM_LEASE_MS`). `isStalledClaim` marks expired claims in task reads. A stalled task is claimable by the owning role through a compare-and-swap on the old claimant. `POST /api/task/claim/{id}/renew` extends the lease for the holder only; anyone else gets `409 claim lost`. Status writes from the holder renew the lease too.
- Roster add is idempotent: a repeated add returns the existing agent, and a concurrent insert race is caught on the unique violation (`23505`) and resolved to the existing row.

### Incremental reads

- `GET /api/task/changes/{projectId}?since=&limit=` returns `{ tasks, removed, nextCursor, resync }`. Removals come from deletion records in the window, so no tombstone table is needed. A missing, unparsable, or older-than-7-days cursor returns `resync: true`.

### Single-assistant coverage (AionCore + renderer)

- `aionui_team::BoardPlan` is now public, so a second host can feed the same planner.
- New `aionui-app/src/router/board_watch.rs`: one watcher per (user, project), shared across conversations, polling the project board through the Kaneo board port. Wakes are delivered as a normal conversation message, so the assistant claims with its own roster token and the actor identity stays correct. Registering is idempotent and kicks an immediate poll; a deleted conversation drops its mapping and an empty watch stops.
- Routes: `POST /api/board/watch`, `POST /api/board/watch/unregister`, `POST /api/board/watch/kick`, all behind auth.
- Renderer: `ipcBridge.team.boardWatchRegister` / `boardWatchUnregister`. `buildKaneoMcpServerWithIdentity` exposes the roster agent id from the minted session, and `useGuidSend` registers the conversation right before navigating into it, for both the aionrs and the ACP branches.

### Prompt guidance

- `BOARD_USAGE_SECTION` now states that history is the durable record (`list_task_activity`) and that `claim lost` requires a re-read before writing.

## Verification

- `tsc --noEmit -p tsconfig.json` in `vendor/kaneo/apps/api`: clean.
- `vitest run` (Kaneo API config): 18 passed, 12 integration tests skipped without a live API (they cover record completeness, move/bulk guards, project scope, leases, roster idempotency, and incremental reads).
- `cargo test -p aionui-team-prompts --offline`: 12 passed.
- Not run: the new integration suite against a live Kaneo (the disposable PG/API has to be started), and the AionCore team suites.

## Remaining tasks

- `1.5` migration tests: the migration and snapshot exist; no DB-level migration test was added.
- `4.1` extract the status guard into `assertStatusTransition`: the guard still lives inside `update-task-status` and is not yet shared.
- `4.3` release/pause/resume do not additionally run the stage guard (release is ownership-guarded, pause/resume were already role-agnostic).
- `5.2` lease renewal covers status writes and the explicit endpoint, not every agent write.
- `5.3` the Kaneo MCP client does not call the renew endpoint yet.
- `7.7` the project watch host has no dedicated test yet; its dedupe behaviour is covered indirectly by the planner tests.
- `8.1` to `8.5` realtime kick wiring and latency tests: not started. The board view still revalidates through SWR.
- `9.4` the cursor is not threaded through the AionCore board port.
- `10.1` to `10.3`, `10.5`: the multi-client race and end-to-end solo/team tests were not run.
- The renderer registers the watch but does not unregister on conversation deletion; the runtime cleans the mapping on the first failed delivery.

## Known follow-ups discovered during implementation

- `updateTask` (generic `PUT /task/{id}`) records field changes but still allows a human to change status without the delivery gate; that is intended, and the record marks it as a human action.
- The OpenAPI snapshot in `apps/api/openapi.json` is generated separately and was not regenerated here.
