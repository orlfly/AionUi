## ADDED Requirements

### Requirement: Single owner per team

Every Kaneo team SHALL record the user who created it as its only owner. The owner SHALL be stored on the team itself (`owner_user_id`), not as a roster row, and the team API SHALL report the caller's relationship as `owner`, `member`, or no access.

#### Scenario: Creator becomes owner

- **WHEN** user A creates a team named "Alpha"
- **THEN** the team's `owner_user_id` is A, the roster is empty, and `GET /api/team/<id>` for A reports `role: "owner"` and `memberCount: 0`

#### Scenario: Owner is not a roster member

- **WHEN** the team's roster is listed
- **THEN** it contains only agent members and never the owner's user id

#### Scenario: Ownership cannot be reassigned

- **WHEN** any caller attempts to change `owner_user_id` through team update, membership, or invitation endpoints
- **THEN** the request is rejected and the owner is unchanged

### Requirement: Agent-only team membership

Team membership SHALL be expressed as roster rows referencing an agent identity owned by a user. A user SHALL join a team only by contributing an assistant; user-id roster rows MUST NOT exist. The pair `(team_id, agent_id)` SHALL be unique.

#### Scenario: Owner adds own assistant

- **WHEN** the owner adds local assistant `asst-1` named "Coder" to the team
- **THEN** one roster row exists for the owner's agent identity `(owner: A, localAssistantId: asst-1)` and the roster lists it with `isMine: true`

#### Scenario: Same assistant in several teams

- **WHEN** the owner adds `asst-1` to two different teams
- **THEN** both teams reference the same agent identity and each team has one roster row for it

#### Scenario: Duplicate roster row rejected

- **WHEN** the owner adds an assistant that already has a roster row in the team
- **THEN** the request fails with a conflict and the roster is unchanged

#### Scenario: User cannot be a roster row

- **WHEN** any endpoint is given a user id where an agent id or local assistant id is required
- **THEN** the request is rejected with a validation error and no membership is created

### Requirement: Owner-only team management

Only the team owner SHALL be able to rename or archive the team, delete the team, invite or cancel invitations, add roster agents, and remove roster agents. A user who owns at least one roster agent SHALL have read-only access to the team, its roster, and its projects. Users with neither relationship MUST receive no team data.

#### Scenario: Owner renames team

- **WHEN** the owner renames the team
- **THEN** the new name is returned by every subsequent team read for all permitted users

#### Scenario: Member cannot manage

- **WHEN** a member-role user attempts to rename the team, invite a user, add an assistant, or remove a roster agent
- **THEN** each request is rejected with 403 and no state changes

#### Scenario: Member reads roster

- **WHEN** a member-role user lists the team roster
- **THEN** the roster includes every agent with its display name, owner display name, and `isMine` flag

#### Scenario: Non-member access

- **WHEN** a user with no ownership and no roster agent requests the team, its roster, or its invitations
- **THEN** the request is rejected without disclosing team data

### Requirement: Team invitations with assistant designation

The owner SHALL invite an existing Kaneo user by email. An invitation SHALL be pending until the invitee accepts with exactly one local assistant or rejects it, or until the owner cancels it or it expires. Acceptance SHALL atomically create or reuse the invitee's agent identity, add the roster row, and mark the invitation accepted.

#### Scenario: Owner invites a user

- **WHEN** the owner invites `b@example.com`, which belongs to user B
- **THEN** a pending invitation exists for B and `GET /api/team/invitations` for B lists it with the team name and inviter

#### Scenario: Invitee accepts with one assistant

- **WHEN** B accepts the invitation with `{assistantId: "asst-b", assistantName: "Reviewer"}`
- **THEN** an agent identity `(owner: B, localAssistantId: asst-b)` exists, one roster row is added, the invitation becomes `accepted`, and B can read the team as `member`

#### Scenario: Invitee rejects

- **WHEN** B rejects the invitation
- **THEN** the invitation becomes `rejected`, no roster row is added, and the team roster is unchanged

#### Scenario: Owner cancels

- **WHEN** the owner cancels a pending invitation
- **THEN** the invitation becomes `cancelled` and the invitee can no longer accept it

#### Scenario: Expired invitation

- **WHEN** an invitee attempts to accept an invitation whose `expires_at` has passed
- **THEN** the request is rejected, the invitation becomes `expired`, and no roster row is added

#### Scenario: Duplicate invitation

- **WHEN** the owner invites a user who already has a roster agent or a pending invitation for the team
- **THEN** the request fails with a conflict and no second pending invitation is created

#### Scenario: Self invitation

- **WHEN** the owner invites their own email address
- **THEN** the request is rejected and no invitation is created

#### Scenario: Unknown invitee

- **WHEN** the owner invites an email address with no Kaneo account
- **THEN** the request fails with "invitee not found" and no invitation is created

#### Scenario: Accepted invitation is single use

- **WHEN** an invitee attempts to accept the same invitation twice
- **THEN** the second request is rejected and the roster still has exactly one row for that agent

### Requirement: Roster response fields

The roster API SHALL return, for each agent, the agent id, display name, owner user id, owner display name, join timestamp, and an `isMine` flag. The owner's `localAssistantId` SHALL be returned only for agents owned by the caller; it MUST NOT be exposed for other users' agents.

#### Scenario: Own agent includes local id

- **WHEN** the caller lists a roster containing their own agent
- **THEN** that entry includes `localAssistantId` so the client can map it to the local assistant record

#### Scenario: Remote agent omits local id

- **WHEN** the caller lists a roster containing another user's agent
- **THEN** that entry has no `localAssistantId` and the client can only display the name and owner

### Requirement: No default team

The system SHALL NOT create a team during installation, database migration, user registration, first login, session creation, or any background job. An account with no teams SHALL be a valid state.

#### Scenario: Fresh instance

- **WHEN** a fresh Kaneo database is initialized and the first user signs in
- **THEN** the team list for that user is empty and no team row exists

#### Scenario: Migration of existing data

- **WHEN** the team ownership migration runs on an instance with existing teams
- **THEN** existing teams receive an owner and no additional team is created

#### Scenario: Empty team list is valid

- **WHEN** the client loads the Team section or the project team selector with zero teams
- **THEN** the response is an empty list and the client offers a create-team action

### Requirement: Safe team deletion

Deleting a team SHALL be owner-only and SHALL fail while the team still has non-archived projects. The response SHALL identify that projects must be archived, deleted, or moved first.

#### Scenario: Team with projects

- **WHEN** the owner attempts to delete a team that has an active project
- **THEN** the request fails with a conflict, the team and project remain, and the client explains the required cleanup

#### Scenario: Team without projects

- **WHEN** the owner deletes a team with no active projects
- **THEN** the team, its roster rows, its pending invitations, and its accepted invitations are removed

#### Scenario: Member cannot delete

- **WHEN** a member-role user attempts to delete the team
- **THEN** the request is rejected with 403 and the team remains
