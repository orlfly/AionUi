## ADDED Requirements

### Requirement: Project creation requires an owned team

Creating a project SHALL require an explicit `teamId`, and the caller MUST be that team's owner. A missing team id SHALL be rejected as a validation error; a team owned by someone else SHALL be rejected as forbidden. No project may be created without a team.

#### Scenario: Owner creates a project

- **WHEN** the owner of team "Alpha" creates project "Website" with `teamId` set to Alpha
- **THEN** the project is created under Alpha with the default columns and board configuration

#### Scenario: Missing team

- **WHEN** a create-project request omits `teamId`
- **THEN** the request fails with a validation error and no project is created

#### Scenario: Non-owner team

- **WHEN** a member-role user or a non-member creates a project with a team they do not own
- **THEN** the request fails with 403 `TEAM_NOT_OWNED` and no project is created

#### Scenario: Owner's other team

- **WHEN** a user owns teams Alpha and Beta and creates a project with Beta
- **THEN** the project is created under Beta and is not visible under Alpha

### Requirement: Team-scoped project visibility

Project list and read endpoints SHALL require an explicit team id and SHALL return data only to the team owner and to users who own at least one roster agent in that team. There SHALL be no implicit fallback to a default or first team.

#### Scenario: Owner lists projects

- **WHEN** the owner requests projects for an owned team
- **THEN** all non-archived projects of that team are returned

#### Scenario: Member lists projects

- **WHEN** a user whose assistant is a roster member requests projects for that team
- **THEN** the team's projects are returned with the same board data as for the owner

#### Scenario: Missing team query

- **WHEN** a project list request omits the team id
- **THEN** the request fails with a validation error instead of selecting a team automatically

#### Scenario: Non-member list

- **WHEN** a user with no ownership and no roster agent requests a team's projects
- **THEN** the request is rejected with 403 and no project data is returned

#### Scenario: Public project read

- **WHEN** an unauthenticated or unrelated viewer opens a project marked public
- **THEN** the existing public project read path returns the public project payload without exposing private team data

### Requirement: Owner-only project metadata changes

Creating, updating, archiving, unarchiving, deleting, and reordering projects SHALL be restricted to the team owner. Task, comment, label, column, and time-entry operations SHALL remain available to member-role users so invited assistants can do project work.

#### Scenario: Member edits a task

- **WHEN** a member-role user updates a task in the team's project
- **THEN** the task update succeeds and the board reflects it

#### Scenario: Member edits project metadata

- **WHEN** a member-role user attempts to rename, archive, delete, or reorder a project
- **THEN** the request is rejected with 403 and the project is unchanged

#### Scenario: Owner edits project metadata

- **WHEN** the owner renames or archives a project
- **THEN** the change succeeds and is visible to every team participant

### Requirement: Task assignment targets team agents

A task assignee SHALL be either empty or the id of an agent on the project team's roster. User ids MUST NOT be accepted as assignees. Assignees may be agents owned by any team participant, including remote users.

#### Scenario: Assign to own assistant

- **WHEN** a task is assigned to an agent the caller owns in the project's team
- **THEN** the task stores that agent id and the board shows the assistant name

#### Scenario: Assign to remote assistant

- **WHEN** a task is assigned to an agent owned by another team participant
- **THEN** the assignment succeeds and the remote owner is notified

#### Scenario: User id rejected

- **WHEN** a request sets the assignee to a Kaneo user id that is not an agent in the team
- **THEN** the request fails with a validation error and the assignee is unchanged

#### Scenario: Agent from another team rejected

- **WHEN** a request assigns a task to an agent that is not on the project team's roster
- **THEN** the request fails with a validation error and the assignee is unchanged

#### Scenario: Clear assignee

- **WHEN** a request sets the assignee to empty
- **THEN** the task becomes unassigned and no notification is produced

### Requirement: Assignment notifications follow the agent owner

When a task is assigned or reassigned, the notification SHALL be delivered to the user who owns the assigned agent, not to the assigning user and not to a user-id membership table.

#### Scenario: Remote assignment notification

- **WHEN** the team owner assigns a task to an agent owned by user B
- **THEN** user B receives the assignment notification and the team owner does not receive an assignment notification for their own action

#### Scenario: Reassignment

- **WHEN** a task moves from an agent owned by B to an agent owned by C
- **THEN** C receives the new assignment notification and B receives no new assignment notification

### Requirement: Team-scoped project data migration

The migration to agent-based membership SHALL preserve projects, boards, columns, labels, comments, and task history. User-based assignees SHALL be cleared because they cannot be mapped to an agent without user input.

#### Scenario: Existing project retained

- **WHEN** the migration runs on a database with projects and tasks
- **THEN** every project keeps its team, board, columns, labels, and tasks

#### Scenario: Legacy assignee cleared

- **WHEN** a task had a user-id assignee before the migration
- **THEN** the task remains but is unassigned and the old user-id assignee is not exposed by the API

#### Scenario: No fabricated assistant

- **WHEN** the migration encounters user-based project or team membership
- **THEN** it does not create synthetic agent identities or roster rows

### Requirement: Project empty state without a team

When the signed-in user owns no teams, the Projects surface SHALL NOT create or select a team automatically. It SHALL disable project creation and offer a create-team action that opens the team creation flow.

#### Scenario: No owned teams

- **WHEN** the user opens Projects with zero teams
- **THEN** the project list is empty, the create-project action is disabled, and a create-team action is shown

#### Scenario: Team created from empty state

- **WHEN** the user creates a team from the empty state and returns to Projects
- **THEN** the new team is selectable and project creation is enabled

#### Scenario: Member-only teams

- **WHEN** the user is a member of teams but owns none
- **THEN** those teams' projects are visible for reading, but project creation remains disabled with an explanation that only the team creator can create projects
