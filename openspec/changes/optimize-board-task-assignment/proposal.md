## Why

The board is now the only shared work surface, so assignment quality depends entirely on what the dispatch carries and what the records can prove. Both are weaker than the design assumes.

Measured on the shared board (6 tasks, 42 activity rows) and in yesterday's client runs:

- Claim latency on the four claimed tasks was 224 s, 511 s, 702 s, and 726 s, and two agent-assigned tasks were never claimed at all.
- A woken member had to discover its own assignment: in one run it spent 81 s and more than ten `team_read_messages` / `team_members` calls before it claimed, because the wake message is a single sentence with no task context.
- Failure is invisible. One member hit `team batch delivery retry limit reached; messages abandoned and slot paused`: the message was dropped, the slot stopped taking work, and the task stayed assigned with nothing on the board or in the team view saying so.
- The records cannot answer "who did what". All 6 `comment` rows have `actor_role` and `source` NULL, two of them carry only an `agent_key_id` with no `actor_agent_id`, and 4 `status_changed` rows are no-op transitions (`in-review → in-review`, three of them on one task) because the status route writes a record even when the status does not change.
- Gate roles are not guaranteed to exist. Stage transitions demand `code-review`, `testing`, and `devops`, while the real roster held only `coding` (6) and `testing` (1), so work reached `in-review` with nobody able to advance it except a human.

## What Changes

- **Assignment dispatch carries context.** A board wake SHALL deliver a task snapshot (id, number, title, acceptance criteria, current status, required role, project) with the assignment, so a member can act without discovery calls.
- **One wake per task version, with a lease deadline.** A wake SHALL be deduplicated by (task, version) and SHALL state the claim deadline, so a retried or replayed assignment does not re-run a turn that already started.
- **Failure is visible and recoverable.** A paused slot or an abandoned delivery SHALL surface as a member state on the team view, and the assignment SHALL return to claimable (release the claim and record why) instead of staying assigned to a member that cannot run.
- **Gate-role readiness is enforced and recorded.** When a task enters a stage whose owning role has no roster agent, the transition SHALL record that gap, and the task SHALL be marked as requiring a human handoff rather than sitting in a gate nobody owns.
- **Records are analytically complete.** Every task activity row SHALL carry the acting persona: `actor_agent_id` when an agent acted, plus `actor_role` and `source`, including comments. A status write that would not change the status SHALL NOT write a `status_changed` record.
- **Assignment health is readable from the records.** A read-only projection SHALL derive, per project and per team member, claim latency, agent-assigned tasks with no claim, claims past their deadline, wake attempts abandoned, and gate-role coverage, and the team board SHALL show it.

## Capabilities

### New Capabilities

None. The work extends three existing capabilities rather than introducing a new surface.

### Modified Capabilities

- `kaneo-task-record-integrity`: activity rows become complete for analysis (persona on every row, comments included) and no-op transitions are no longer recorded.
- `kaneo-board-work-coverage`: the board wake becomes a dispatch with task context, a per-version dedupe key and a claim deadline, and an abandoned or paused delivery becomes a visible, recoverable state instead of a dropped message.
- `team-kaneo-board-collaboration`: gate-role readiness is enforced at assignment time and surfaced on the team board, together with an assignment-health projection derived from the records.

## Impact

- Vendored Kaneo API (`vendor/kaneo/apps/api`): `task/controllers/update-task-status.ts` (no-op guard), `activity/controllers/create-comment.ts` (persona fields), the task status/pause/release paths that must record a handoff, and the activity read routes that feed the health projection.
- AionCore: `crates/aionui-team/src/session.rs` (`wake_board_task` payload and dedupe key), `team_board_watcher.rs` (version and deadline), `work_coordinator` / `event_loop` (abandoned delivery state), team routes for member state and health.
- AionUi renderer: `TeamBoardPanel` (gate-role readiness and health strip), task assignment controls in the projects workspace, i18n keys in 13 locales.
- No schema migration is expected for attribution: `actor_agent_id`, `actor_role`, and `source` already exist on `activity`.
- Compatibility: existing boards keep working. Records written before this change stay as they are, so the health projection must treat missing persona fields as "unknown" rather than as a human actor.
