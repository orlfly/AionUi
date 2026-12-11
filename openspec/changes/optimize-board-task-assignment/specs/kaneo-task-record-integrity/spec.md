## MODIFIED Requirements

### Requirement: Records name the acting persona

Each record SHALL carry the acting user id, the agent key id when the caller is an agent, the caller's agent role, and the roster agent id when the caller is bound to one. Several personas that share one human user MUST be distinguishable in the history. Comments and review actions MUST carry the same persona fields as task mutations; a record MUST NOT carry an agent key with an empty role and an empty roster agent id when the acting identity had them.

#### Scenario: Two personas of one owner are distinguishable

- **WHEN** two agent keys belonging to the same human user perform separate claims on the same board
- **THEN** the two claim records carry different agent key ids and the role each key holds

#### Scenario: Human action has no agent identity

- **WHEN** a human operator changes a task in the web UI
- **THEN** the record has the user id set and the agent key id and agent role empty

#### Scenario: Comment names the acting persona

- **WHEN** an agent key bound to a roster agent posts a comment
- **THEN** the comment record carries the agent key id, the agent role, the roster agent id, and the source, exactly like a status record written by that same key

#### Scenario: Comment from the web UI is not attributed to an agent

- **WHEN** a human posts a comment from the web UI
- **THEN** the comment record has the user id and the source set, and the agent key id and agent role empty

## ADDED Requirements

### Requirement: A status write that changes nothing records nothing

A status write whose target status equals the task's current status SHALL NOT create a `status_changed` record and SHALL NOT change the task's version. The write MAY still renew the caller's claim lease, and any decision it triggers (approval, review lock) MUST still be evaluated as it is today.

#### Scenario: Repeated stage write is silent

- **WHEN** an agent or a human writes the status a task already has
- **THEN** no `status_changed` record is created and the task version is unchanged

#### Scenario: Same-status write still renews the lease

- **WHEN** the current claimant writes the status a task already has before its claim expires
- **THEN** the claim lease is renewed and no `status_changed` record is created

### Requirement: Assignment analysis is derivable from the record stream

The record stream alone SHALL be sufficient to compute, per task, when it was created, when it was claimed, by which persona, and whether it ever changed stage, without reading client logs or local state. A record stream MUST NOT contain transitions that did not happen.

#### Scenario: Claim latency is computed from records only

- **WHEN** a task is created and later claimed by an agent
- **THEN** the difference between the `created` and `claimed` records is the claim latency, and no extra field is needed to obtain it

#### Scenario: Unclaimed agent work is detectable

- **WHEN** a task is assigned to a roster agent and no `claimed` record exists for it
- **THEN** the task is identifiable as agent-assigned but never claimed, without consulting the client that assigned it

#### Scenario: Records contain no phantom transitions

- **WHEN** a task's history is read
- **THEN** every `status_changed` record has a different `oldStatus` and `newStatus`
