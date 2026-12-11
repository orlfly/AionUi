## ADDED Requirements

### Requirement: Board wake carries the assignment context

A board wake SHALL deliver the assignment with its context: task id, task number, title, the acceptance-criteria section of the description, current status, required role, project id, and the claim deadline. A woken member MUST NOT need to read the mailbox, list team members, or re-query the board in order to learn what it was assigned and what "done" means for it.

#### Scenario: First turn already has the task

- **WHEN** a local assistant is woken for a task assigned to its roster agent
- **THEN** its first turn carries the task id, title, status, required role, and acceptance criteria without any `team_read_messages`, `team_members`, or board read call

#### Scenario: Acceptance criteria are included

- **WHEN** the task description contains an acceptance-criteria section
- **THEN** that section is included in the wake, truncated at a stated bound when it is longer than the wake budget

#### Scenario: Wake states the claim deadline

- **WHEN** a member is woken for a claimable task
- **THEN** the wake states the deadline by which the claim must be made, so the member can decide to claim immediately

### Requirement: Dispatch to claim is bounded

With a ready local runtime and a usable model, a board wake SHALL result in a claim within 60 seconds. A wake whose claim does not happen within its stated deadline SHALL be reported as stalled, with the task, the member, and the last delivery outcome, instead of being retried silently.

#### Scenario: Claim follows the wake

- **WHEN** a member is woken for a task its roster agent owns and the runtime is ready
- **THEN** the board records the claim within 60 seconds of the wake

#### Scenario: Stalled wake is reported

- **WHEN** a wake's claim deadline passes without a claim
- **THEN** the wake is reported as stalled with its task, member, and last outcome, and it is not silently re-delivered on every discovery pass

### Requirement: An abandoned or paused delivery returns the work to the board

When a board delivery is abandoned after its retry limit, or a member is paused because its runtime keeps failing, the runtime SHALL publish the member state and SHALL return the work to the board: release the claim if one was held, record why, and leave the task claimable by its owning role. Work MUST NOT stay assigned to a member that cannot run, and a paused member MUST NOT receive new board wakes until it is resumed.

#### Scenario: Retry exhaustion releases the claim

- **WHEN** a batch for one member reaches its delivery retry limit
- **THEN** the member state becomes paused with the failure reason, the claim it held is released, and a record explains the release

#### Scenario: Paused member receives no new wakes

- **WHEN** a member is paused and a new task becomes actionable for its role
- **THEN** the runtime does not enqueue a wake for that member until it is resumed

#### Scenario: Resuming picks the work back up

- **WHEN** a paused member is resumed and its role owns claimable tasks
- **THEN** the normal discovery pass wakes it for that work again

### Requirement: One wake per task version, with the claim deadline in the key

The wake dedupe key SHALL include the claim deadline together with the task version, so a wake re-delivered after a claim expiry is a new delivery, while a retry of the same still-valid assignment is not. A wake that has been delivered and claimed MUST NOT be re-delivered for the same task version.

#### Scenario: Claimed version is not re-woken

- **WHEN** a task version was woken and claimed
- **THEN** no further wake is produced for that version

#### Scenario: Expired claim wakes again

- **WHEN** a claim expires and the task is still assigned and actionable
- **THEN** a new wake is produced for the same version with the new deadline
