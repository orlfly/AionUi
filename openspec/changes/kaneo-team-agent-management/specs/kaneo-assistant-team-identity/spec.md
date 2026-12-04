## ADDED Requirements

### Requirement: Assistant configuration stays local

Assistant definitions SHALL remain local AionCore data. Kaneo SHALL store only the identity of an assistant that joins a team: the owning user, the client-generated local assistant id, and the assistant display name. Kaneo MUST NOT store prompts, models, rules, skills, avatars, provider configuration, or workspace paths.

#### Scenario: Create assistant without a team

- **WHEN** the user creates an assistant locally and never adds it to a team
- **THEN** no agent identity exists in Kaneo and no team roster references the assistant

#### Scenario: Join a team

- **WHEN** the user adds a local assistant to a team
- **THEN** Kaneo stores exactly the owner user id, local assistant id, and display name for that agent

#### Scenario: Local configuration changes

- **WHEN** the user changes an assistant's model, prompt, rules, or skills without renaming it
- **THEN** no Kaneo update is required and the team roster is unaffected

### Requirement: Identity is created on first team join and reused afterwards

The system SHALL create an agent identity when an assistant first joins a team and SHALL reuse that identity for every later team join by the same owner and local assistant id. The pair `(owner_user_id, local_assistant_id)` SHALL be unique.

#### Scenario: First join creates identity

- **WHEN** local assistant `asst-1` is added to team Alpha for the first time
- **THEN** one agent identity is created for `(owner: A, localAssistantId: asst-1)` and linked to the Alpha roster

#### Scenario: Second join reuses identity

- **WHEN** `asst-1` is later added to team Beta
- **THEN** the existing identity is reused, the Beta roster is added, and only one identity row exists for the pair

#### Scenario: Different assistants are distinct identities

- **WHEN** the same user adds `asst-1` and `asst-2` to a team
- **THEN** two agent identities and two roster rows exist

#### Scenario: Identity name follows the join payload

- **WHEN** an assistant joins a team with display name "Coder"
- **THEN** the identity's name is "Coder" and the roster shows "Coder"

### Requirement: Rename propagation

Renaming a local assistant SHALL update the display name of its Kaneo agent identities so other team participants see the new name. If the update cannot be delivered, the local rename SHALL remain successful, the client SHALL show a non-blocking warning, and the next team operation for that assistant SHALL retry the name update.

#### Scenario: Rename with Kaneo available

- **WHEN** the user renames `asst-1` from "Coder" to "Backend Coder" while Kaneo is reachable
- **THEN** the Kaneo identity name becomes "Backend Coder" and other team participants see the new name on the next roster load

#### Scenario: Rename with Kaneo unavailable

- **WHEN** the rename cannot reach Kaneo
- **THEN** the local assistant keeps the new name, the user sees a warning, and no team membership is lost

#### Scenario: Owner sees local name

- **WHEN** the owner lists a roster containing their own agent whose Kaneo name is stale
- **THEN** the client displays the current local assistant name for that entry

### Requirement: Deleting an assistant leaves every team first

Deleting a local assistant SHALL call the Kaneo team-leave endpoint with the assistant's local id before the local delete is committed. The local assistant MUST remain present when the leave call fails, and the user SHALL see the failure.

#### Scenario: Successful leave then delete

- **WHEN** the user deletes an assistant that belongs to two teams and the leave endpoint succeeds
- **THEN** both roster rows are removed, the identity is deleted if it has no remaining memberships, and the local assistant is deleted

#### Scenario: Leave failure blocks delete

- **WHEN** the leave endpoint returns an error, times out, or is unreachable
- **THEN** the local assistant is not deleted, its team memberships are unchanged, and the client shows a retryable error

#### Scenario: Assistant never joined a team

- **WHEN** the user deletes an assistant with no Kaneo identity
- **THEN** the leave endpoint is treated as a successful no-op and the local assistant is deleted

#### Scenario: Idempotent leave

- **WHEN** the leave endpoint is called twice for the same assistant
- **THEN** the second call succeeds without error and no other roster row is affected

#### Scenario: Local team slots removed

- **WHEN** an assistant that participates in an owned team's local runtime is deleted
- **THEN** its local team slot is removed and, if it was the leader, the team enters a leaderless state and requires a replacement leader before chat can start

#### Scenario: Sessions and runs stopped

- **WHEN** an assistant is deleted while it has an active team session or run
- **THEN** its local runtime is stopped and the team run no longer targets the removed assistant

### Requirement: No orphaned identities or roster rows

An agent identity SHALL be deleted when its last roster row is removed and it has no other memberships. Deleting a Kaneo user SHALL remove that user's identities and every roster row that references them.

#### Scenario: Leave last team

- **WHEN** an assistant leaves its last team
- **THEN** the identity row is deleted and no orphan identity remains

#### Scenario: Leave one of several teams

- **WHEN** an assistant leaves one of several teams
- **THEN** only that roster row is removed and the identity is kept for the remaining teams

#### Scenario: User deletion

- **WHEN** a Kaneo user account is deleted
- **THEN** every agent identity owned by that user and every associated roster row is removed
