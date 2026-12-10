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

## Final design details (second pass)

### One status policy

- `task/task-stage.ts` now owns `checkStatusTransition`, `assertStatusTransition`, and `resumeTargetStatus`. `updateTaskStatus`, `pauseTask`, `resumeTask`, and `releaseTask` all call it, so no agent path changes a stage unguarded. Handing work back (`paused`, `to-do`) is always allowed unless another agent holds the gate.
- Resuming restores the paused stage instead of forcing `in-progress`, which previously let an agent park a gate task, resume it, and skip the gate. Resume also resets the column, the required role, and the claimant's lease.
- Bulk agent stage changes stay closed (stricter than the guard) because a bulk advance could skip several gates at once.

### Leases

- Every successful agent write on a task the caller holds renews the lease from a `task` router middleware, so a working agent never loses a claim to the clock. `POST /api/task/claim/{id}/renew` remains for long reads without writes, and the MCP server exposes it as `renew_task_claim`.
- The claim record now carries `oldStatus`/`newStatus`, so a claim's stage move is visible in the durable history.

### Testable discovery loop

- The watcher loop now takes a `BoardWakeSink` (team id, stopped flag, wake delivery) instead of a concrete `TeamSession`, so a test can drive real discovery with a recording sink and a counting board port.
- Two virtual-time tests pin the freshness contract: a kick polls before any time advances (and does not re-wake an unchanged task), and a change with no kick is picked up by exactly one poll interval.

### Incremental reads end to end

- `TeamBoardWorkPort::list_changes` hits `GET /api/task/changes/{projectId}` and maps `{ tasks, removed, nextCursor, resync }` into `TeamBoardChanges`.
- `aionui_kaneo::board_task` owns the row mapping for both payload shapes (board card with `assigneeId`, database row with `userId`) plus paused/blocked detection, with offline unit tests.
- `DeltaBoardPlan` keeps a `known` version map per task plus pending retries. `team_board_watcher` keeps one cursor per project and `board_watch` keeps one per (user, project); a `resync` or unusable cursor reads that project set as a snapshot and plans it as one.
- A cursor is published only after a project answered, so a failed read retries from its old position. An empty page echoes the caller's cursor instead of returning `null`, which would have forced a resync on every idle poll.

### Realtime freshness

- `KaneoRouterState` carries a `board_events` broadcast channel. The SSE relay publishes one `BoardChangeNotice` per _new_ notification that names a team or project (deduped by notification id, so the repeated 50-row snapshot does not re-kick).
- `spawn_board_change_kicks` listens and kicks the team watcher (ownership-checked) and the project watch. Poll intervals stay at 10 s as the degraded-mode fallback.
- `POST /api/board/kick` is the renderer entry point: `{ teamId?, projectId?, agentId?, conversationId? }`. `TeamBoardPanel` and `ProjectWorkspacePage` call it on relay events; `TeamBoardPanel` also calls it after a local mutation. `TeamRosterStrip` revalidates the roster query on relay events so a remote membership change is bound or joined promptly.
- `services/kaneo/kaneoRelay.ts` holds one relay connection for the whole renderer: the first subscriber opens it, every consumer shares it, and the last unsubscribe closes it. `useKaneoRealtime` is now a thin subscriber with a per-consumer throttle, so a board and its roster no longer double the polling behind the stream.

## Verification

- `vendor/kaneo/apps/api`: `tsc --noEmit` clean.
- Kaneo test suite against a disposable PG (port 55433, migrations applied) and a live API on 1337: **46 passed, 0 failed, 0 skipped**, including the new board-integrity suite (8 cases: record completeness and deletion survival, move guard, bulk guard, project scope, claim lease and renewal, two-key claim race, roster idempotency, incremental reads) and the schema suite (5 cases: attribution columns, `set null` task FK, `project_id` backfill, owner/assistant unique index, lease and feed indexes).
- `cargo test -p aionui-team --lib --offline`: 450 passed, including the delta-planner tests (new version, removal, full-snapshot reset, retry, reassignment cancellation, per-member isolation, reconnect no-replay) and the two virtual-time freshness tests.
- `cargo test -p aionui-kaneo --lib --offline`: 38 passed, including relay notice dedupe, id-less notification filtering, dedupe-set trimming, and the board row mapping for both payload shapes.
- `cargo check -p aionui-app --offline`: clean.

### Release artifacts

- `cargo build --release -p aionui-app --bin aioncore` (8m37s): `aioncore` sha256 `c218544d011972ef…`, copied to the local bundle and `resources/bundled-aioncore/linux-x64/aioncore`. The packaged copy in `out/linux-unpacked` hashes identically.
- Renderer packaging used the OOM-safe flow: `minify: false`, unminified vite build (`--pack-only`, 8 456 modules), per-chunk `esbuild --minify` (130 chunks), then `--skip-vite` packaging; the config was restored to `minify: !isDevelopment` afterwards.
- `out/AionUi-2.2.2-linux-amd64.deb` sha256 `707eedc79175684e…` (unsigned, Linux amd64, Hub resources skipped). The packaged chunks are byte-identical to the fresh build and contain `/api/board/kick` and `/api/kaneo/events`, so the new kick and relay code really ships.
- Packaged boot smoke with an isolated scratch profile under Xvfb: the login page renders at `#/login`, the managed local Kaneo runtime reports running, and signing in as the default admin lands on `#/guid` with the app shell (teams, projects, assistants). The two-client run is still the open part of `8.7`.

- Renderer: `tsc --noEmit` clean; `teamBoardPanel.dom.test.tsx` 6 passed with the unified `boardKick` bridge; `kaneoRelay.test.ts` 6 passed (one shared connection, state broadcast and late-joiner state, degrade/recover, close-on-last-unsubscribe, listener isolation, no-EventSource fallback).

## Two-client packaged smoke (first real measurement)

- `scripts/smoke-board-cross-client.mjs` drives two packaged clients over CDP, points both at one project board, then creates, renames, and moves a task through the Kaneo API and measures how long each client takes to show it.
- Run 1 (release build, 15 s relay, one shared external Kaneo, two scratch profiles):
  - create: A 12.0 s, B 19.6 s
  - rename: A 12.5 s, B 20.1 s
  - status move: A 12.5 s, B 20.1 s
  - No update was lost, so cross-client convergence works; the latencies match the board's 20 s revalidation, not the 5 s realtime target.
- The same smoke exposed two real defects, both fixed with tests:
  - Normal board navigation could show "Rate limited": the Kaneo proxy reused the public 60-request/minute limiter. `RateLimiter::proxy()` now allows 600/minute and is the only limiter the proxy uses.
  - The SSE relay polled `/notification` every 15 s, which cannot meet a 5 s freshness target. It now defaults to 3 s (`KANEO_RELAY_POLL_MS`, clamped to 1-60 s).
- Re-measuring after those fixes requires a repackage (the current deb predates them). A debug `aioncore` was swapped into `out/linux-unpacked` for a trial run: boards rendered in ~0.5 s with no rate limiting, but the observed convergence still matched the polling path, so whether the packaged renderer actually receives relay snapshots is the next thing to verify (the board header shows a `Polling` indicator).

## Remaining tasks

- `8.4` latency is asserted structurally rather than with wall-clock sleeps: with virtual time paused, a kick causes a second poll before any time advances, while a change that arrives without a kick is picked up by exactly one interval (10 s, well inside the 20 s ceiling). A real two-client wall-clock measurement still belongs to the packaged smoke (`8.7`).
- `10.2` / `10.3` end-to-end solo and team runs need a packaged app plus a working agent runtime: this environment has no local model or agent credentials, so the assistant turn itself cannot run. Everything up to the wake is covered (planner, kick loop, delivery into the conversation), and the API-level equivalents (assign, claim, submit, attribute, race) run in the integration suite.
- The renderer registers the watch but does not unregister on conversation deletion; the runtime drops the mapping on the first failed delivery.
- `vendor/kaneo` does not track a generated `openapi.json` (the exporter writes to `apps/docs`, which is not vendored), so there was no snapshot to regenerate.

## Known follow-ups discovered during implementation

- `updateTask` (generic `PUT /task/{id}`) records field changes but still allows a human to change status without the delivery gate; that is intended, and the record marks it as a human action.
- The OpenAPI snapshot in `apps/api/openapi.json` is generated separately and was not regenerated here.
