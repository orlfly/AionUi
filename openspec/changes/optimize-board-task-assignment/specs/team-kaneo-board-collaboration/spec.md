## MODIFIED Requirements

### Requirement: Board failures are non-destructive

When the board cannot be loaded or a mutation conflicts with newer server state, the Team view SHALL preserve unsaved text, show a retryable error, and refresh the affected task. Agents MUST NOT claim or complete work from a stale board snapshot after a write conflict. A member whose board work was abandoned because its runtime kept failing SHALL be shown as paused with the failure reason, so a reader can tell "nobody was assigned" apart from "the assigned member could not run".

#### Scenario: Board unavailable

- **WHEN** the project board request fails
- **THEN** the Team view shows an error with retry and the runtime does not start new board work

#### Scenario: Concurrent status change

- **WHEN** an assistant updates a task whose status changed since it was read
- **THEN** the update is rejected, the task refreshes, and the assistant sees the current status before retrying

#### Scenario: Permission denied

- **WHEN** a board mutation is forbidden for the assistant's roster identity
- **THEN** the UI or tool reports the permission failure, keeps the task visible, and does not discard local drafts

#### Scenario: Paused member is distinguishable from an idle one

- **WHEN** a member's deliveries were abandoned and the member was paused
- **THEN** the member is shown as paused with the failure reason, and its assigned-but-unclaimed work is visible instead of looking like work nobody started

## ADDED Requirements

### Requirement: Gate roles are ready before work enters a gate

A board stage that only its owning role can advance SHALL be entered only when that role is present in the team roster. When a task would enter such a stage and no roster agent holds the role, the board SHALL record the gap and mark the task for explicit human handoff, and the team view SHALL show the task as needing a person. Assignment to an agent whose roster role does not cover the stage the task is entering MUST be flagged before the task is left in that stage.

#### Scenario: No reviewer on the roster

- **WHEN** a task moves to a review stage and no roster agent holds the review role
- **THEN** the gap is recorded, the task is marked for human handoff, and the team board shows it as awaiting a person

#### Scenario: Role present advances normally

- **WHEN** a task moves to a stage whose role has a roster agent
- **THEN** no handoff is recorded and the normal wake and claim path applies

#### Scenario: Assignee role does not cover the next stage

- **WHEN** a task is assigned to a roster agent whose role cannot advance the stage the task is entering
- **THEN** the assignment surfaces the mismatch instead of leaving the task to stall silently

### Requirement: Assignment health is visible from the records

The team board SHALL show, per selected project, an assignment-health summary derived only from the durable board records: claim latency for claimed tasks, agent-assigned tasks with no claim, claims past their deadline, wakes abandoned or stalled, and gate-role coverage. Records written before persona fields existed MUST be counted as unknown rather than as a human actor, and the summary MUST state which window it covers.

#### Scenario: Latency and unclaimed work are shown

- **WHEN** a project has claimed and agent-assigned-unclaimed tasks
- **THEN** the summary shows the claim latency distribution and the count of unclaimed agent-assigned tasks, each traceable to a task

#### Scenario: Health needs no client logs

- **WHEN** a client that never assigned the work opens the board
- **THEN** it computes the same summary from the board records alone

#### Scenario: Legacy records are counted as unknown

- **WHEN** records without persona fields fall inside the window
- **THEN** they are reported as unknown attribution and are not counted as human actions
