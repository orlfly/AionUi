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

- `cargo build --release -p aionui-app --bin aioncore` (4m30s incremental): `aioncore` sha256 `891ece8d29e01fba63082e1825838fc890468f224b4363e87a0aeed7aaaa5e2c`, copied to the local bundle and `resources/bundled-aioncore/linux-x64/aioncore`. The packaged copy in `out/linux-unpacked` hashes identically.
- Renderer packaging used the OOM-safe flow: `minify: false`, unminified vite build, per-chunk `esbuild --minify`, then `--skip-vite` packaging; the config was restored to `minify: !isDevelopment` afterwards. `--pack-only` does not refresh `out/linux-unpacked`, so the minified assets only reach the asar through a `--skip-vite` run.
- `out/AionUi-2.2.2-linux-amd64.deb` sha256 `dfc1abd60e24a53392869dc4a831815e9c29f7b0fa79426b0d2b1319c3584969` (344077264 bytes, unsigned, Linux amd64, Hub resources skipped). Repackaged from the current tree so it carries the same fixes plus the freshest runtime staged by `scripts/prepareKaneoRuntime.js` (`grep claim_task` = 1 in `resources/kaneo-runtime/linux-x64/mcp/dist/tools/register.js`, `"/me"` present in `api/dist/index.js`, and `claim_task` / `claim_next_task` / `renew_task_claim` present in both the packaged API and MCP bundles). The earlier `27189db1…` deb is the previous artifact from the same source.
- Packaged verification of this artifact (isolated scratch profile, Xvfb, `--remote-debugging-port=9341`): the app boots, the renderer loads `index-CsCXXI0y.js` from `app.asar`, `GET /api/kaneo/events` answers `401` without a token and `200 text/event-stream` with `?access_token=`, the first frame is `event: degraded` (`upstream_realtime_unavailable`, so the 10 s poll carries freshness as designed), and `GET /api/teams` on the bundled AionCore returns `200` with the token from `localStorage['aionui-kaneo-token']`. Packaged `aioncore` sha256 remains `891ece8d…`.
- Packaged boot smoke with an isolated scratch profile under Xvfb: the login page renders at `#/login`, the managed local Kaneo runtime reports running, and signing in as the default admin lands on `#/guid` with the app shell (teams, projects, assistants).

- Renderer: `tsc --noEmit` clean; `teamBoardPanel.dom.test.tsx` 6 passed with the unified `boardKick` bridge; `kaneoRelay.dom.test.ts` 7 passed (one shared connection, state broadcast and late-joiner state, degrade/recover, close-on-last-unsubscribe, listener isolation, no-EventSource fallback, token-carrying URL).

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
- Re-measuring after those fixes required a repackage (the first deb predated them).

## Two-client packaged smoke (second measurement, realtime confirmed)

- Probing the relay from inside the packaged renderer showed the real cause of the missing realtime path: `fetch('/api/kaneo/events')` returned **401**, and the same URL with `?access_token=<token>` returned **200** and then delivered `open`, `degraded`, `snapshot` events every 3 s. `EventSource` cannot set an `Authorization` header, so every client had been silently falling back to the board's 20 s revalidation. The smoke was measuring polling, not realtime, which is exactly why run 1 landed at 12 s / 19.6 s.
- Fix: `GET /api/kaneo/events` also accepts `?access_token=`, gated by `is_query_token_route` so no other route accepts URL credentials; `extract_token_from_query` percent-decodes and is unit tested (`aionui-auth` 167 passed). The renderer's shared relay appends the stored token and a jsdom test pins the encoded URL (7 passed).
- Run 2 (release `aioncore` with all fixes, rebuilt deb, two fresh scratch profiles, same shared board):
  - boards ready: A 0.5 s, B 0.5 s
  - create: A 2.5 s, B 3.0 s
  - rename: A 2.5 s, B 3.0 s
  - status move: A 2.5 s, B 3.0 s
  - Every update reached both clients inside the 5 s realtime target, with no lost updates and no rate limiting. The measured 2.5-3.0 s matches one 3 s relay tick, which confirms the stream, the kick, and the revalidation all work together end to end.

## Live solo wake run (agent runtime reachable)

An agent runtime did turn out to be reachable in this environment (the built-in `opencode` ACP agent plus a configured model provider), so the solo path was driven end to end against a packaged client instead of only in unit tests. It found four defects that unit tests could not, because every one of them lives at a boundary the fakes had modelled differently from the real service.

- `GET /task/tasks/{project}` answers `{ data: { columns }, pagination }`. `parse_board_task_rows` read a top-level `columns`, so the resync snapshot was always empty and no watcher ever produced a wake; the delta path could not recover either, because a fresh read always starts with `resync: true`. Fixed to accept both shapes, with a test.
- A conversation that was already running a turn rejected the next wake with `Conversation is busy`. The watcher retried every pending task on every poll, which produced 122 warnings in a minute. The pass now stops at the first busy rejection and leaves the rest pending.
- The wake text said "claim it if it is still unassigned to you". A board assignment always sets the assignee, so that condition was never true and the agent never claimed. Both the solo and team texts now say the task is already assigned, ask for a claim so the lease is recorded, and tell the agent to stop rather than claim something else.
- An agent could not tell who it was: the MCP `whoami` tool calls `GET /api/user/me` for API-key callers and the route did not exist. The agent looped on identity lookups instead of working. The route now exists and returns the roster agent for agent tokens and the signed-in user for sessions; three integration tests pin both.

Measured after those fixes, with a packaged client watching a live board: the wake message reached the conversation **3.0 s** after the task was created, and the agent then reached the Kaneo MCP tools through its minted roster token (verified by the tool calls in the transcript and by `GET /user/me` returning `{id: <roster agent>, role: coding}`).

The claim itself stayed unproven here for one reason: no funded model was reachable through the agent, so every turn after the wake failed before the agent could call the claim tool. `10.2` therefore stays open, with the remaining gap narrowed to the model turn itself.

What the model experiments established, in order:

- The default (`opencode/flint-v1.1-free`) answers every turn with `provider.quota` once its free allowance is spent.
- `minimax-cn-coding-plan/MiniMax-M4` is not in the catalog the agent advertises at session start, so the runtime dropped it (`value_not_selectable`) and silently ran the free default instead. The same id *is* accepted later through the live config-option route.
- `ollama/kimi-k3:cloud` is likewise rejected at startup and accepted on a live session.
- `gitlab/duo-chat-*` models are accepted, and with `GITLAB_TOKEN` in the app environment they reach the gateway, which answered `429 Too Many Requests` for every attempt.

So no funded model was reachable here. The harness now pins the model through the live config option and fails loudly when it does not stick, which is what turned a silent fallback into an explicit error.

## Solo end-to-end run: assign → wake → claim → submit (10.2 closed)

With the network back and a model the agent could actually select (`ollama/kimi-k3:cloud`), `scripts/smoke-board-solo-wake.mjs` ran the whole chain against the packaged app and exited 0:

- the board task was created and assigned to the roster agent by a human identity;
- the wake reached the agent conversation after 10.0 s (the 10 s watcher poll is the fallback path; no renderer was on that board, so no relay kick shortened it);
- the agent **claimed** the task at 14.1 s: `claimedBy` is the roster agent id, the lease runs 30 minutes, and the status moved `to-do` → `in-progress`;
- the agent then moved it to `in-review` and set `requiredRole` to `code-review`, so the next stage is routed to the reviewer role.
The activity record is fully attributable and shows the three steps with the agent identity:

```text
created        | (human, web)                       | {"assigneeAgentId":"biorp5v5psv9gmemwlr6fupl"}
claimed        | agent=biorp5v5psv9gmemwlr6fupl, role=coding | {"kind":"implementation","oldStatus":"to-do","newStatus":"in-progress"}
status_changed | agent=biorp5v5psv9gmemwlr6fupl, role=coding | {"oldStatus":"in-progress","newStatus":"in-review"}
```

### The gap this run exposed: the MCP had no claim tool

Earlier runs showed tasks appearing on the board without a claim: `claimedBy` stayed null while the status moved. The transcript explained why: the agent reported "no dedicated claim tool exists" and improvised with `update_task_status`. The Kaneo MCP package registered forty-odd tools and none of them was `claim_task`, `claim_next_task`, or `renew_task_claim`, even though the API has `POST /task/claim/{id}`, `/task/claim-next`, and `/task/claim/{id}/renew`. Without them an agent could not take a lease, the board could not show who owned the work, and stall detection had nothing to read.

They are now registered in `packages/mcp/src/tools/register.ts` with tests, and the wake prompt names the claim tool explicitly. The run above is the first one where `claimedBy`, `claimedAt`, and `claimExpiresAt` are all set by the agent itself.

## Team run: per-member wakes (10.3 partial)

The same packaged client carried a local team bound to the Kaneo team (`x-kaneo-team-id` on create), with two members:

- lead: roster agent `biorp5v5psv9gmemwlr6fupl` (role `coding`), conversation `c769cc64`
- teammate: roster agent `kpwfn85lyfjicbt2s5d291f7` (role `testing`), conversation `d15a45a0`

Each member carried its own Kaneo task MCP server with its own minted roster token. Two board tasks were created, one assigned to each roster agent.

What the run proved:

- the lead member woke on its own task and **claimed it 9.1 s** after the task was created, recorded against its roster agent id;
- its conversation contains its own task id and **not** the teammate's task id, so the wake mapping is per member and not a broadcast;
- the team watcher enqueued background work for the teammate slot only for the teammate's assignment (log `team work enqueue committed` carries the slot id).

What it could not prove, and why `10.3` stays open:

- the teammate's turn failed every time with the provider quota (`you (xiaoxf) have reached your session usage limit`), because the members were created with `ollama/kimi-k3:cloud` and the solo runs above had spent that allowance;
- the team member's model cannot be repointed afterwards: the conversation-scoped config route refuses team conversations (`TEAM_RUNTIME_REQUIRED`, "use the team runtime session") and there is no per-member model route on the team router, so the only fix is to recreate the team.

That last point is a product gap worth its own change: a member whose provider runs out is stuck until the team is recreated. The likely shape is a `PUT /api/teams/{id}/agents/{slot_id}/model` that updates the member conversation and the team session together.

## Remaining tasks

- `8.7` is closed: run 2 of the two-client packaged smoke measured 2.5-3.0 s on both clients for create, rename, and status, against a 5 s target. The measurement is only meaningful with the query-token relay auth in place; without it the board falls back to 20 s polling and still converges, just slowly.
- `10.2` is closed with the run above.
- `10.3` is partially validated: per-member wakes and isolation are proven for the lead member, and the teammate's wake was enqueued for its own slot, but its claim needs a funded model. The team member model cannot be changed after creation, so the re-run needs a fresh team with a working model.
- The renderer registers the watch but does not unregister on conversation deletion; the runtime drops the mapping on the first failed delivery.
- `vendor/kaneo` does not track a generated `openapi.json` (the exporter writes to `apps/docs`, which is not vendored), so there was no snapshot to regenerate.

## Known follow-ups discovered during implementation

- `updateTask` (generic `PUT /task/{id}`) records field changes but still allows a human to change status without the delivery gate; that is intended, and the record marks it as a human action.
- The OpenAPI snapshot lives outside the vendored tree, so it was not regenerated here.
- The relay degrades to polling whenever no token is available (first run before sign-in), which is deliberate: the board keeps working, it is only slower until the session exists.
- A model pinned on a new conversation can be silently dropped at session start. `AcpSession::resolve_pending_startup_config_seeds` compares the requested value against the catalog the agent advertises in `session/new`, and when it is missing it clears the preference and only logs `reconcile_session: startup config seed not applied` (`value_not_selectable`). The narrower catalog is real: `ollama/kimi-k3:cloud` and `minimax-cn-coding-plan/MiniMax-M4` are rejected at startup yet accepted by `PUT /api/conversations/{id}/config-options/model` once the session is live, so the conversation then runs the provider default and the user's choice is lost without a visible notice. Changing the seed resolution to keep the value pending and retry on the next catalog refresh needs a model-compatible environment to validate, so it is recorded here rather than changed blind. `scripts/smoke-board-solo-wake.mjs` works around it by pinning the model through the live config option and failing loudly if it does not stick.

## Team board e2e (task 10.3) and the wake storm it found

`scripts/smoke-team-board-e2e.mjs` drives the whole team path against a running packaged client: it creates a Kaneo team and its board project, registers one roster agent per member, mints a roster-scoped token per member, materializes the local team under the same Kaneo team id with a per-member project MCP server, pins each member's model on the live team conversation, assigns one board task per member, and then checks three invariants at once: each member wakes on its own task, no member conversation ever carries the other member's task id, and each task records the claim of its own agent.

What the run proved:

- Per-member routing works. The lead woke on its own task after 9.1 s, its conversation never contained the teammate's task id, and the board recorded the assignment (`created`, human/web, `{"assigneeAgentId": …}`).
- `PATCH /api/teams/{id}/agents/{slot_id}/model` exists and persists the preference; the earlier note that a member's model cannot be changed after creation was wrong. What the route does not do is make an ACP session accept a model its startup catalog does not list, so the script pins the value again through `PUT /api/teams/{id}/conversations/{conversation_id}/config-options/model` and fails loudly if it does not stick.

What blocked the claim half, both environmental:

- This build's agent registry reports `supports_team: false` for OpenCode (`53861a53`), so `POST /api/teams` rejects it with "Assistant is not available for team mode". Only Aion CLI (`632f31d2`, aionrs) is team-capable among installed agents. The earlier successful team creation used an assistant row from a build where that flag was still true.
- The Kaneo user the smoke client logs in as has no model provider configured (`GET /api/providers` returns `[]`), so a member runtime starts and then fails every turn. A two-member team on Aion CLI reaches `POST /api/teams/{id}/session` and answers `409 TEAM_MEMBER_RUNTIME_FAILED`.

The run did expose a real defect, now fixed:

- Symptom: with a team whose two tasks were assigned and unclaimed, the app logged two `team work enqueue committed` lines every 10 s, one per slot, until the lead slot held 36 queued background intents and `runtime/restart` answered `TEAM_MEMBER_BUSY`. 68 intents had accumulated when the run was cut.
- Cause: `/task/changes/{project}` answers `resync: true` while no usable cursor exists, so both board watchers take a full snapshot and set the cursor back to `None` — permanently snapshot mode. Both watchers also called `plan.reset()` on that path, which cleared `known`, so every actionable task looked new on every pass and was re-woken every 10 s.
- Fix: `apply(tasks, removed, full = true)` already reconciles the plan against a snapshot (absent tasks are dropped, unchanged ones stay known), so the `reset()` call was removed from `team_board_watcher::run` and from `board_watch`'s snapshot branch. Retries are now also bounded: `DeltaBoardPlan` tracks the attempt count per task version and stops after `MAX_WAKE_ATTEMPTS` (3), so a paused or unreachable slot stops collecting intents until the task actually changes.
- Tests: `delta_plan_full_pass_does_not_rewake_a_confirmed_task` and `delta_plan_stops_retrying_a_wake_whose_delivery_keeps_failing` (the latter also asserts that a new task version wakes again). `cargo test -p aionui-team --lib --offline`: **452 passed**. `cargo check -p aionui-app --offline`: clean.

### Artifacts after the fix

- `aioncore` sha256 `93c6c824fbe26bd79bda299565f2dff9bf33ca598b564d467e7021e698d1dee3` (117062776 bytes), copied to `.cache/aioncore-local-bundle/aioncore` and `resources/bundled-aioncore/linux-x64/aioncore`; the packaged copy in `out/linux-unpacked` hashes identically.
- `out/AionUi-2.2.2-linux-amd64.deb` sha256 `bcc8302d9a335a9173f3c4022cef05de2e97b7b91e7181540dba51bd22444f03` (344069492 bytes, unsigned, Linux amd64, Hub resources skipped). It supersedes `dfc1abd6…`, which predates the wake-storm fix.
- Packaged smoke on this artifact: the app boots, `GET /api/kaneo/events` answers `401` without a token and `200 text/event-stream` with `?access_token=` (first frame `event: degraded`, `upstream_realtime_unavailable`), and the bundled AionCore serves `/api/teams`, `/api/assistants` and `/api/agents/management` with the session token.

## Explorer panel fixes (collapsed-all, open-with menu, directory contents)

Three reported defects, one shared root cause:

- **"Collapse all" appeared dead, and expanded directories showed no files.** The renderer was fine; AionCore resolved every websocket token to `system_default_user` in local mode, so every user-scoped `fs` frame was rejected with `fs subscribe rejected … code "out_of_scope"`. The tree could only ever hold the root snapshot, which made a collapse look like a no-op (there was nothing else to collapse) and made an expanded directory look empty.
  - AionCore `build_ws_state` (`crates/aionui-app/src/router/state.rs`) now validates a presented JWT exactly like non-local mode: verify -> `find_active_by_id` -> session-generation match. The `"local"` sentinel survives only for token-less local tooling, and `token_extractor` falls back to it. Commit `d7cd0dc`, with test `build_ws_state_local_mode_resolves_a_presented_token_instead_of_the_default_user`.
  - The renderer side of the same defect is the token transport: a browser `WebSocket` cannot set headers, so the session token now travels as `Sec-WebSocket-Protocol` (accepted and echoed by `extract_token_from_ws_headers`), and `setAuthToken` re-opens the socket only when the value changes, retiring the old socket so its `close` does not reconnect. Commits `7a054a05b` plus `tests/unit/renderer/httpBridgeWsAuth.dom.test.ts` (4 tests).
- **Open-with menu.** VS Code and the in-app browser were removed; only Terminal and File Explorer remain, a stale stored preference falls back to the first remaining tool, and a temporary workspace renders nothing. `tests/unit/renderer/workspaceOpenButton.dom.test.tsx` (5 tests).

Packaged verification (scratch profile, Xvfb, `--remote-debugging-port=9350`, real `Input.dispatchMouseEvent` rather than synthetic `click`, because Arco's switcher ignores synthetic clicks):

- `websocket connection established … user_id: "user_01a25ff9-…"` instead of `system_default_user`, and `fs subscribe … targets: 1, snapshots: 1, failed: 0`.
- Expanding `docs` renders `readme.md`; collapsing the root renders only `-:ws` with no children.
- The dropdown lists exactly `Terminal` (checked) and `File Explorer`.

Artifacts rebuilt after the core change:

- `aioncore` sha256 `f4a31a004c4281c8b327436eb546bbbfeb676c5d176da84c1616bc6afd60df4a` (117120936 bytes), staged into `.cache/aioncore-local-bundle/aioncore` and `resources/bundled-aioncore/linux-x64/aioncore`; the packaged copy in `out/linux-unpacked` hashes identically.
- `out/AionUi-2.2.2-linux-amd64.deb` sha256 `34530cc0f65f07302ab47713aef250e842f50c880f302bbe99c30e27fb0ec2d6` (344177404 bytes, unsigned, Linux amd64, Hub resources skipped). It supersedes `bcc8302d…`, which carries the old core `93c6c824…`.

## 10.3 team board e2e: pass, plus the three defects it found

`scripts/smoke-team-board-e2e.mjs` in a packaged client (scratch profile, Xvfb, core on `127.0.0.1:37945`), two Aion CLI members (`bare:632f31d2` lead, `cowork` teammate), model `MiniMax-M4` (provider `https://api.minimaxi.com/v1`). Kaneo team `wt3w1jy0xzi8z3g9mcmvsota`, board project `m3cttfkolkfd29ct0xckvge1`, one task per member.

```text
Lead Coder woke on its own task after 12094ms
Board Tester woke on its own task after 12106ms
Lead Coder: task ukbcafzzg7k6uey558t3c2o8 claimed by qfo7sam57sh9x881cldeia6v after 18148ms, status in-progress
Board Tester: task dwq4u7yd4g4dg2khm0g8p80l claimed by y55yymatpfhfjc4ua60rhcfj after 18157ms, status in-progress
Lead Coder: 1 claim record(s), own claim at 2026-12-11T00:37:00.141Z
Board Tester: 1 claim record(s), own claim at 2026-12-11T00:37:02.762Z
team board collaboration verified: each member woke on its own task and claimed it
```

Both invariants hold: `/api/conversations/{id}/messages` for each member mentions only its own task id (`foreign: false`), and each task's `/api/activity/{id}` records exactly one `claimed` entry whose `actorAgentId` is that member's roster agent. Test team, project and tasks were deleted afterwards; the board is back to the user's own `gt-dev` team and `onto-harness` project.

Three real defects had to be fixed first, all in the product, not the harness:

1. **A dormant teammate never woke on a board assignment.** `TeamSession::wake_board_task` wrote the mailbox row and enqueued the work intent, but nothing attached the runtime. Teammates start `Dormant` and own no event loop until they attach, so the intent queued for a slot nobody drives and the member only ever ran after a human wrote to it. Fixed by waking the assignment exactly like a directed delivery (`ensure_member_runtime_lazy` + `publish_runtime_constraint`) before the enqueue; `team work batch claimed` then appears for the teammate slot within milliseconds of the attach. Test `board_wake_queues_an_assignment_for_a_dormant_teammate`; `cargo test -p aionui-team --lib --offline`: **453 passed**.
2. **The first member attach erased the project-scoped Kaneo MCP server.** A member conversation is created with `session_mcp_servers: [builtin-kaneo]` (verified: the create-time row carried `mcp_servers: ["kaneo"]`), but `resolve_assistant_mcp_snapshot` rebuilt the runtime snapshot from the assistant's own MCP binding alone. `bare:632f31d2` binds no MCP, so the first attach persisted an empty snapshot and the member had no claim tool at all: the model reasoned about the assignment and never claimed. Fixed by merging the conversation's persisted session servers into the rebuilt snapshot (`merge_persisted_session_servers`), union by id or name so an assistant-owned server still wins. After the fix both member conversations keep `session_mcp_servers: ["kaneo"]` across the attach. Test `persisted_session_servers_survive_an_assistant_snapshot_rebuild`; `cargo test -p aionui-conversation --lib --offline`: **479 passed**.
3. **The sider deleted a live local team on a stale Kaneo team list.** `useTeamDirectory` pruned every local runtime row missing from the cached `kaneo/teams` SWR entry, and that entry is `revalidateOnFocus: false`, so a team created by another client (or by a run that had not revalidated yet) looked like an orphan. The prune killed the local team mid-start (`TeamSession stopping` -> `team session stopped during leader warmup`). Fixed by revalidating first and only deleting when the fresh list still omits the team; a failed revalidation leaves the row unswept and retryable. Tests `tests/unit/renderer/hooks/useTeamDirectoryPrune.dom.test.tsx` (3).

Two environment notes for the run: this build's registry marks OpenCode `supports_team: false`, so only Aion CLI is team-capable, and the zhipu coding-plan key was out of balance (`code 1113`), which is why the run uses the MiniMax coding-plan provider. The e2e now accepts `MODEL` as the bare model id (provider matching is exact) and treats the persisted slot model as authoritative for backends without a `model` ACP config option, which aionrs is (`mode` only).

Artifacts rebuilt with both core fixes:

- `aioncore` sha256 `9c985ec0a26a968769520425f0e8b97b28dc8962d5562caac851d1c2a87b50b3`, staged into `.cache/aioncore-local-bundle/aioncore` and `resources/bundled-aioncore/linux-x64/aioncore`; the packaged copy in `out/linux-unpacked` hashes identically.
- `out/AionUi-2.2.2-linux-amd64.deb` sha256 `9a3633e159f12815469e10565aece4187ba12b2e80e353c3c53f133aa6864be4` (344203116 bytes, unsigned, Linux amd64, Hub resources skipped). It supersedes `34530cc0…`, which carries the older core `d924aea0…`/`f4a31a00…`.
