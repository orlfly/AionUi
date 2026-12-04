## ADDED Requirements

### Requirement: Team section is sourced from Kaneo

The AionUi Team section SHALL list teams from Kaneo: teams the user owns and teams where the user owns at least one roster agent. AionCore local team rows SHALL be runtime projections keyed by the Kaneo team id and MUST NOT introduce teams that do not exist in Kaneo.

#### Scenario: Owned and member teams listed

- **WHEN** the user owns team Alpha and has an assistant on team Beta's roster
- **THEN** the Team section lists Alpha as owned and Beta as a member team

#### Scenario: Local-only team removed

- **WHEN** a local AionCore team row has no matching Kaneo team
- **THEN** the entry is not shown and the orphan runtime row is cleaned up

#### Scenario: Team without local runtime

- **WHEN** the user owns a Kaneo team that has never been opened in this installation
- **THEN** the team is listed with a not-yet-started state and a create-runtime action

### Requirement: Owner-only local runtime materialization

A local Team Mode runtime SHALL be materialized only for a team the user owns, and its id SHALL equal the Kaneo team id. Local assistant slots SHALL be created only from the owner's own assistants. Assistants contributed by other users SHALL be displayed as remote members and MUST NOT be spawned, messaged, or attached by the local runtime.

#### Scenario: Owner materializes team

- **WHEN** the owner opens a team and starts collaboration with two local assistants
- **THEN** a local runtime row keyed by the Kaneo team id exists with exactly those two slots

#### Scenario: Remote member displayed

- **WHEN** another user's assistant is on the roster
- **THEN** the Team page lists it as a remote member with its owner name and does not create a local slot for it

#### Scenario: Leader must be local

- **WHEN** the owner selects a team leader
- **THEN** only the owner's local assistants are selectable and a remote agent cannot become the leader

#### Scenario: Member team has no chat

- **WHEN** a member-role user opens the team page
- **THEN** the roster and projects are read-only and no chat, run, attach, or warmup controls are offered

### Requirement: Team creation flow

Creating a team in AionUi SHALL first create the Kaneo team, then add the selected local assistants to its roster, then materialize the local runtime. If roster creation fails, the Kaneo team SHALL remain and the client SHALL offer to retry from the team page. A team with no local assistants SHALL be usable as an empty roster but SHALL NOT offer collaboration chat.

#### Scenario: Create with assistants

- **WHEN** the user creates team "Alpha" with local assistants A1 and A2 and selects A1 as leader
- **THEN** Kaneo has team Alpha with two roster agents, the local runtime has two slots, and opening the team shows the chat with A1 as leader

#### Scenario: Create without assistants

- **WHEN** the user creates a team without selecting any assistant
- **THEN** the Kaneo team exists with an empty roster and the team page offers an add-assistant action instead of chat

#### Scenario: Roster failure after team creation

- **WHEN** the Kaneo team is created but adding an assistant fails
- **THEN** the team remains listed, the client shows the failure, and the user can add the assistant again from the team page

#### Scenario: Local materialization failure

- **WHEN** all roster agents are added but the local runtime cannot start
- **THEN** the Kaneo team and roster remain intact, the client shows a runtime error, and a retry does not duplicate the Kaneo team

### Requirement: Team management actions stay authoritative in Kaneo

Renaming, archiving, deleting a team, removing an agent, and accepting an invitation SHALL be sent to Kaneo first. The local runtime projection SHALL be updated only after Kaneo succeeds. When Kaneo is unreachable, management actions SHALL be disabled with an error and no local-only change SHALL be committed.

#### Scenario: Rename team

- **WHEN** the owner renames a team while Kaneo is reachable
- **THEN** the Kaneo team name changes and the local runtime row and Team section show the new name

#### Scenario: Rename failure

- **WHEN** the Kaneo rename fails
- **THEN** the local name is unchanged and the client shows an error

#### Scenario: Delete team

- **WHEN** the owner deletes a team with no active projects
- **THEN** the Kaneo team is deleted and the local runtime rows, slots, mailbox, and team task rows are removed

#### Scenario: Delete blocked by projects

- **WHEN** the owner attempts to delete a team that still has active projects
- **THEN** the client shows the Kaneo conflict and keeps both the team and the local runtime

#### Scenario: Archive from the sider

- **WHEN** the user archives a team from the Team section
- **THEN** the archive is recorded in Kaneo and the team disappears from the active list only after the Kaneo call succeeds

### Requirement: Invitation handling in the client

The client SHALL expose pending team invitations to the invitee, allow the invitee to pick exactly one local assistant or reject, and refresh the Team section after acceptance. The owner SHALL see and manage pending invitations for owned teams.

#### Scenario: Invitee accepts with an assistant

- **WHEN** the invitee selects local assistant A3 and accepts the invitation
- **THEN** A3 is added to the Kaneo roster, the team appears in the invitee's Team section as a member team, and no local chat runtime is created for the invitee

#### Scenario: Invitee has no assistant

- **WHEN** the invitee has no local assistants
- **THEN** the acceptance dialog explains that an assistant must be created first and offers the create-assistant action

#### Scenario: Invitee rejects

- **WHEN** the invitee rejects the invitation
- **THEN** the invitation disappears from the pending list and the team is not added

#### Scenario: Owner sees pending invitations

- **WHEN** the owner opens team settings
- **THEN** pending invitations with invitee email, creation time, and expiry are listed and can be cancelled

### Requirement: Local runtime reset during migration

The migration to Kaneo-managed teams SHALL snapshot the local database, then delete local team rows, team assistant slots, mailbox rows, and team task rows. Assistants, conversations, and conversation messages SHALL remain. No team SHALL be created during or after the migration.

#### Scenario: Snapshot before reset

- **WHEN** the migration starts
- **THEN** a consistent database snapshot exists before any team row is deleted

#### Scenario: Team runtime cleared

- **WHEN** the migration completes
- **THEN** the Team section shows no local-only teams and the user can create a team or accept an invitation

#### Scenario: Assistants preserved

- **WHEN** the migration completes
- **THEN** every assistant record, its rules, skills, avatars, and workspace configuration still exist

#### Scenario: Conversations preserved

- **WHEN** the migration completes
- **THEN** existing conversation records and messages remain readable

### Requirement: Team availability errors

When Kaneo is unavailable, the Team section SHALL show an error with a retry action and SHALL NOT present stale local teams as authoritative. A retry SHALL reload the Kaneo team list and reconcile local runtime rows.

#### Scenario: Kaneo unavailable on load

- **WHEN** the team list request fails
- **THEN** the Team section shows the error and retry action, and management controls are disabled

#### Scenario: Retry succeeds

- **WHEN** the user retries after Kaneo becomes available
- **THEN** the Kaneo teams are listed and local runtime rows are matched or cleaned up

#### Scenario: Session expired

- **WHEN** the team list request returns an authentication failure
- **THEN** the client routes to the login screen instead of showing an empty team list
