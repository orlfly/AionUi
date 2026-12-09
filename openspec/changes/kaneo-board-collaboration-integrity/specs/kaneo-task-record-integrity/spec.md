## ADDED Requirements

### Requirement: Task mutations record atomically

Every task mutation SHALL write exactly one activity record inside the same database transaction as the mutation, so a committed mutation always has a record and a failed mutation leaves none. The record SHALL identify the mutation kind, the task, the actor, and the previous and next values for the changed fields. Record writing MUST NOT depend on an in-process event subscriber, a client being connected, or a follow-up request.

#### Scenario: Committed status transition has a record

- **WHEN** an agent submits a task through the status endpoint and the update commits
- **THEN** the task history contains exactly one record of kind `status_changed` with the previous and next status and the acting identity
- **AND** reading the history immediately after the response returns that record

#### Scenario: Rejected mutation leaves no record

- **WHEN** a status transition is rejected because the stage gate forbids it, or the target column does not exist
- **THEN** the transaction rolls back and the task history is unchanged

#### Scenario: Process interruption cannot split the pair

- **WHEN** the service is stopped after the mutation commits and before any subscriber runs
- **THEN** the record is still present, because it committed with the mutation

### Requirement: Every mutation kind is recorded

The recorded set SHALL cover task creation, claim, review claim, release of an implementation claim, release of a review lock, pause, resume, status transition, assignee change, priority change, due date change, title change, description change, project move, and deletion. A mutation kind that changes task state and produces no record is a defect.

#### Scenario: Creation is recorded with its creator

- **WHEN** a task is created from the web UI, an agent tool, or an import
- **THEN** its history contains one creation record naming the creator identity and the creation source

#### Scenario: Move is recorded with both projects

- **WHEN** a task is moved to another project, with or without a destination status
- **THEN** the history contains one move record with the source project, destination project, previous status, and next status
- **AND** the record names the destination status only when the caller was allowed to choose it

#### Scenario: Bulk update records each task

- **WHEN** a bulk operation changes several tasks
- **THEN** each changed task receives its own record and an unchanged task receives none

#### Scenario: Deletion stays auditable

- **WHEN** a task is deleted
- **THEN** a deletion record naming the actor and the task identity remains queryable from the project history after the task row is gone

### Requirement: Records name the acting persona

Each record SHALL carry the acting user id, the agent key id when the caller is an agent, the caller's agent role, and the roster agent id when the caller is bound to one. Several personas that share one human user MUST be distinguishable in the history.

#### Scenario: Two personas of one owner are distinguishable

- **WHEN** two agent keys belonging to the same human user perform separate claims on the same board
- **THEN** the two claim records carry different agent key ids and the role each key holds

#### Scenario: Human action has no agent identity

- **WHEN** a human operator changes a task in the web UI
- **THEN** the record has the user id set and the agent key id and agent role empty

### Requirement: Task history is append-only and ordered

The per-task history SHALL be append-only and returned newest first with a stable cursor, so paging cannot duplicate or skip records while new records are appended. Records MUST NOT be rewritten by later mutations. Comment edits and deletions SHALL be expressed as new history entries that reference the original comment instead of rewriting it.

#### Scenario: Paging under concurrent writes

- **WHEN** a client pages through a task history while another client appends a record
- **THEN** no record appears twice and no record that existed at the start is skipped

#### Scenario: Comment edit does not rewrite history

- **WHEN** a comment is edited or deleted
- **THEN** the original comment entry remains and a new entry records the edit or deletion with its actor

### Requirement: History is readable by every participant

The task history SHALL be readable through the board API and through the board tools available to agents, so a client or an agent that never touched the task can reconstruct earlier decisions from the server alone. Reading history MUST NOT require local client state.

#### Scenario: A second client reconstructs the task

- **WHEN** a client opens a task that was created, claimed, and submitted by another client
- **THEN** the full history is available with actor identities and timestamps in order

#### Scenario: An agent inspects prior work

- **WHEN** an assigned agent reads a task before starting work
- **THEN** the agent can read the creation, claim, rework, and comment entries through its board tools
