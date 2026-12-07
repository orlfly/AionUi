## ADDED Requirements

### Requirement: Owned and remote roster members are distinct

The Team page SHALL classify every Kaneo roster agent as owned by the signed-in user or remote. An owned agent SHALL be eligible for a local runtime slot. A remote agent SHALL be displayed with its owner display name and SHALL NOT be spawned, messaged, attached, warmed up, deleted locally, or selected as the local leader.

#### Scenario: Roster contains both owned and remote agents

- **WHEN** the team roster contains one assistant owned by the signed-in user and one owned by another user
- **THEN** the owned assistant is shown as a local member and the other is shown as a read-only remote member with its owner name

#### Scenario: Remote member cannot be acted on

- **WHEN** the client attempts to create a local slot, send a message, attach a runtime, or select a leader using a remote agent id
- **THEN** the request is rejected and no local runtime state changes

#### Scenario: Roster response omits remote local ids

- **WHEN** the roster contains another user's agent
- **THEN** that entry does not expose a local assistant id and the client cannot map it to a local assistant

### Requirement: Local slots contain only owned assistants

A client SHALL materialize local team slots only from assistants owned by the signed-in user and present in that client's local assistant store. A roster agent with no matching local assistant SHALL be displayed as unavailable and MUST NOT produce an empty or synthetic slot.

#### Scenario: Materialize owned roster agents

- **WHEN** the user starts a local runtime for a team with two owned roster agents that both exist locally
- **THEN** the local runtime has exactly two slots mapped to those two local assistants

#### Scenario: Missing local assistant

- **WHEN** an owned roster agent points at a local assistant id that no longer exists on this client
- **THEN** the member is shown as unavailable, no slot is created, and other owned members can still run

#### Scenario: Remote agent never becomes a slot

- **WHEN** the roster refresh returns a remote agent that has no local assistant mapping
- **THEN** the client keeps it as a display-only member and does not add a runtime slot

### Requirement: Per-user runtime for team participants

Any Kaneo team participant who owns at least one roster assistant SHALL be able to materialize a local team runtime for that team. The local runtime SHALL be scoped to the signed-in user and keyed by the Kaneo team id. Team management actions SHALL remain owner-only.

#### Scenario: Member starts local collaboration

- **WHEN** a member-role user with one owned roster assistant starts Team Mode for the team
- **THEN** a local runtime is created with only that user's assistant and the user can chat with it and use the shared board

#### Scenario: Member cannot manage the team

- **WHEN** a member-role user opens team settings
- **THEN** roster, rename, archive, delete, and invitation controls are read-only or hidden

#### Scenario: User without an owned assistant

- **WHEN** a user has no assistant on the roster
- **THEN** the team remains read-only and no chat or local runtime action is offered

### Requirement: Multiple clients may project the same team independently

Two clients SHALL be able to hold independent local runtimes for the same Kaneo team id. A client SHALL NOT require, acquire, or wait for a global runtime lock, and SHALL NOT treat another client's slots or mailbox as local runtime state.

#### Scenario: Two clients open the same team

- **WHEN** client A and client B both open team `T` with different owned assistants
- **THEN** each client creates its own local runtime containing only its own assistants

#### Scenario: No mailbox replication

- **WHEN** client A sends a local chat message to its assistant
- **THEN** client B does not receive that message as a team mailbox message

#### Scenario: Runtime stop is local

- **WHEN** client A stops its team runtime
- **THEN** client B's local runtime and assistants continue running

### Requirement: Roster reconciliation preserves ownership boundaries

When the Kaneo roster changes, the client SHALL reconcile local slots and remote display entries. A departed owned agent SHALL have its local slot stopped and removed. A newly added owned agent SHALL NOT be spawned implicitly while a runtime is active; the client SHALL offer an explicit join action. Remote agents SHALL only update their display entry.

#### Scenario: Owned agent leaves the roster

- **WHEN** another client removes an agent owned by the signed-in user from the roster
- **THEN** this client stops and removes the corresponding local slot and shows the member as departed

#### Scenario: Owned agent is added elsewhere

- **WHEN** the signed-in user adds one of their assistants to the roster from another client
- **THEN** this client shows a join action for that assistant instead of spawning it automatically

#### Scenario: Remote agent is added or removed

- **WHEN** another user adds or removes a remote agent
- **THEN** only the read-only roster display changes and no local slot is created or stopped

### Requirement: Collaboration permissions are separate from management permissions

A team participant's ability to run local assistants and work on the shared board SHALL be independent of team management ownership. Management ownership SHALL be required only for team metadata, roster, invitation, and deletion operations.

#### Scenario: Member works on board

- **WHEN** a member-role user creates a task or updates an assigned task on the team project board
- **THEN** the mutation is allowed when the Kaneo project permission allows it and no team-management permission is required

#### Scenario: Owner works with own assistants

- **WHEN** the owner runs a local team runtime
- **THEN** the owner's local slots still contain only the owner's own assistants
