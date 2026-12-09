## ADDED Requirements

### Requirement: No agent path changes status outside the stage gates

Every agent-authenticated path that can change a task status SHALL apply the same stage rules as the status endpoint, including the cross-project move path, bulk update, release, pause, and resume. A path that is allowed to set an arbitrary status bypasses the review, testing, acceptance, and release gates and MUST NOT exist for agent callers. Human operators MAY retain an explicit override, and that override SHALL be recorded as a human action.

#### Scenario: Move cannot skip a gate

- **WHEN** a coding agent moves a task to another project with a destination status of `done` while the task is in `in-review`
- **THEN** the request is rejected with a message naming the stage rule and the task is unchanged

#### Scenario: Move cannot discard the current stage

- **WHEN** an agent moves a task to a project whose workflow has no matching column for the current status
- **THEN** the request is rejected instead of silently resetting the task to the destination project's first column

#### Scenario: Human override stays possible

- **WHEN** a human operator deliberately overrides a stage in the web UI
- **THEN** the change succeeds and the history records it as a human action with the previous and next status

### Requirement: One project scope assertion for agent credentials

Every agent-authenticated request SHALL pass a single project scope assertion before reading or mutating board data, so a credential minted for one project cannot reach another project through any route. Omitting a project identifier MUST NOT widen access.

#### Scenario: Cross-project read is rejected

- **WHEN** a key minted for project A requests tasks or activity of project B
- **THEN** the request is rejected and no project B data is returned

#### Scenario: Cross-project move is rejected

- **WHEN** a key minted for project A attempts to move a task into project B
- **THEN** the request is rejected even when both projects belong to the same team

#### Scenario: Missing project identifier does not widen scope

- **WHEN** an agent calls a board endpoint without a project identifier
- **THEN** the credential's bound project is used, never a union of accessible projects

### Requirement: Claims have a bounded lifetime and can be reclaimed

A claim SHALL be renewable and SHALL expire when the claimant stops renewing it, so a client that disappears cannot hold work forever. Expired claims SHALL be reported as stalled to every client and SHALL be claimable by the role that owns the task, without direct database access. A claimant whose claim expired MUST NOT be able to write further state to that task, and reclaiming SHALL leave a history record naming the previous claimant and the reason.

#### Scenario: Disappeared client does not block work

- **WHEN** a client claims a task and stops renewing for longer than the configured claim lifetime
- **THEN** the task is reported as stalled and the owning role can claim it

#### Scenario: Healthy long work keeps its claim

- **WHEN** a claimant keeps renewing while performing a long task
- **THEN** the claim does not expire and no other caller can take the task

#### Scenario: Late write from the old claimant is rejected

- **WHEN** the original claimant returns after its claim was reclaimed and tries to update the task
- **THEN** the write is rejected with a message that the claim was lost, and the current claimant's state is unchanged

### Requirement: Roster identity is unique per owner and local assistant

A roster agent SHALL be unique per owner and local assistant. Adding an assistant that is already on the roster SHALL return the existing roster agent instead of creating a duplicate, and SHALL NOT create a second membership row. Existing duplicates SHALL be reconciled without losing task assignments.

#### Scenario: Repeated add is idempotent

- **WHEN** the same assistant is added to the same team twice, including two concurrent add requests
- **THEN** exactly one roster agent and one membership row exist and both responses name that agent

#### Scenario: Legacy duplicates reconcile

- **WHEN** a team already contains duplicate roster agents for one owner and local assistant
- **THEN** the duplicates are merged into one identity, existing task assignments point at the surviving identity, and no task loses its assignee

#### Scenario: Distinct assistants stay distinct

- **WHEN** one owner adds two different local assistants to the same team
- **THEN** the roster contains two distinct agents and assignments remain unambiguous

### Requirement: Assignment targets a resolvable identity

Assigning a task SHALL accept only an identity the caller can address: a roster agent of the team, the caller's own user, or an explicit human reservation. Assigning to an unknown or foreign identity MUST be rejected, and assigning to a roster agent SHALL be what triggers that member's work discovery.

#### Scenario: Unknown identity is rejected

- **WHEN** an agent assigns a task to an id that is not a roster agent of the task's team
- **THEN** the request is rejected and the task keeps its previous assignee

#### Scenario: Assignment triggers discovery

- **WHEN** a task is assigned to a roster agent whose client is watching the board
- **THEN** that client's discovery pass treats the task as actionable for that agent
