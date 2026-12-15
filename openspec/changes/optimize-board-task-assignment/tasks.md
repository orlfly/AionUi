## 1. Records: complete persona and no phantom transitions

- [x] 1.1 Route comment creation through the shared `actorFrom` helper so `actor_role`, `actor_agent_id`, and `source` are persisted with the comment.
- [x] 1.2 Pass the roster agent id and role from the MCP comment tool and the API-key middleware into the comment controller.
- [x] 1.3 Add the same-status early return to `update-task-status.ts`: evaluate the review-lock and human-handoff guards, renew the lease, write no `status_changed` record, do not bump `updated_at`.
- [x] 1.4 Confirm the MCP `claim_task` path no longer produces a duplicate same-status record after a claim.
- [x] 1.5 Tests: comment from an agent key carries key, role, roster agent, and source; comment from web carries user and source only.
- [x] 1.6 Tests: same-status write records nothing but renews the lease; review-lock and human-handoff guards still apply.
- [x] 1.7 Tests: every `status_changed` row read back has `oldStatus != newStatus` for the new writes.

## 2. Assignment health projection

- [x] 2.1 Add the index on `activity(task_id, created_at, type)` if it is missing.
- [x] 2.2 Implement `GET /api/project/{projectId}/assignment-health?window=...` with claim latency buckets and p50/p90, unclaimed agent-assigned tasks, claims past deadline, abandoned releases, gate-role coverage, and the attribution split.
- [x] 2.3 Return the task ids behind every number and state the window and the unknown-attribution count in the response.
- [x] 2.4 Proxy the endpoint through AionCore next to the other board reads and expose it to the renderer.
- [x] 2.5 Tests: latency, unclaimed, stalled, and unknown buckets on a seeded project; window boundaries; empty project.

## 3. Dispatch: the wake carries the assignment

- [x] 3.1 Add the acceptance-criteria slicer with a byte bound and a truncation marker, keyed on `Acceptance Criteria` / `验收标准`.
- [x] 3.2 Build the wake payload from the discovered task: id, number, title, status, required role, project, acceptance slice, claim deadline.
- [x] 3.3 Write the same payload into the mailbox row so a later read sees identical text.
- [x] 3.4 Extend the wake dedupe key with the claim deadline and keep the in-flight suppression for an active batch.
- [x] 3.5 Tests: wake contains the snapshot; oversized acceptance is truncated; same version plus same deadline dedupes; expired claim produces a new wake.

## 4. Recoverable failure

- [x] 4.1 On delivery retry exhaustion, mark the slot paused with the failure reason and publish the member state.
- [x] 4.2 Release the claim through the board with the member's roster token, recording `released` with `reason: delivery_abandoned`, compare-and-set on the claim identity.
- [x] 4.3 Suppress new board wakes for a paused slot and report the pause in the member state payload.
- [x] 4.4 Resume a paused slot on explicit user action and when the runtime reports ready again, rate-limited.
- [x] 4.5 Tests: retry exhaustion pauses the slot, releases the claim, and records the reason; a released task is claimable by its role; a paused slot gets no wakes; resume wakes it again.
- [x] 4.6 Tests: a release that races a recovered member's claim does not clobber the new claim.

## 5. Gate-role readiness

- [x] 5.1 Derive `handoff_required` on the board read for gate stages whose owning role has no roster agent in the project's team.
- [x] 5.2 Record the gap on the transition that enters such a stage, without rejecting it.
- [x] 5.3 Keep the flag to roster coverage only: an assignee whose role cannot advance the stage is not flagged while a roster agent holds that role (the stricter rule fired on every gate entry and was removed).
- [x] 5.4 Tests: no reviewer on the roster marks the task for handoff; a covered stage is unaffected; single-agent projects never show the flag.

## 6. Renderer surface

- [x] 6.1 Show the assignment-health strip on the team board for the selected project, with the window and the unknown-attribution count.
- [x] 6.2 Show paused members with their reason next to the tasks they were assigned.
- [x] 6.3 Show the handoff badge on tasks that need a person, with a one-click assignment to a human.
- [x] 6.4 Add i18n keys for the strip, the paused state, and the handoff badge across all locales.

## 7. Verification

- [x] 7.1 `cargo test -p aionui-team --lib --offline` and `cargo test -p aionui-conversation --lib --offline` stay green.
- [x] 7.2 Kaneo gate tests for comments, same-status writes, health, and handoff run against a disposable Postgres.
- [x] 7.3 Renderer tests for the health strip, paused members, and the handoff badge.
- [x] 7.4 Re-run `scripts/smoke-team-board-e2e.mjs` and confirm the claim happens without any `team_read_messages` or `team_members` call.
- [x] 7.5 Re-run `scripts/smoke-board-cross-client.mjs` and confirm health and handoff agree between two clients.
- [x] 7.6 Record before/after numbers (claim latency, tool calls before claim, no-op row count) in the change notes.
