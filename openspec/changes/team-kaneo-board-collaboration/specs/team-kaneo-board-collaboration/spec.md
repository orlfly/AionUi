## ADDED Requirements

### Requirement: Team Mode exposes the selected Kaneo project board

When a team has a selected Kaneo project, the Team view SHALL expose that project's Kaneo board, including columns, task cards, task detail, comments, assignees, priority, dates, labels, blockers, and activity. When the team has no selected project, the Team view SHALL show the existing project-selection state and MUST NOT present a local task board as a substitute.

#### Scenario: Team with one project

- **WHEN** the selected team owns exactly one Kaneo project
- **THEN** the Team view opens that project's board without asking the user to choose again

#### Scenario: Team with multiple projects

- **WHEN** the selected team owns more than one Kaneo project and no project is selected
- **THEN** the Team view shows the project selector and no task tools are available until a project is selected

#### Scenario: Team with no project

- **WHEN** the selected team owns no Kaneo project
- **THEN** the Team view explains that a project is required and offers the project-create path

### Requirement: Task assignees are roster agent identities

Every board task assignee SHALL be an agent on the project team's Kaneo roster, identified by its roster agent id. The board SHALL display the agent name and owner name. Assignment SHALL NOT accept a user id, a local slot id, or an assistant id.

#### Scenario: Assign an owned agent

- **WHEN** a user assigns a task to an agent owned by the signed-in user
- **THEN** the task stores that roster agent id and the local runtime can map it to the corresponding local assistant

#### Scenario: Assign a remote agent

- **WHEN** a user assigns a task to another user's roster agent
- **THEN** the task stores that roster agent id, the card shows the remote owner, and no local slot is created on the assigning client

#### Scenario: Reject a non-roster assignee

- **WHEN** a client submits a user id, slot id, or assistant id as the assignee
- **THEN** the request is rejected without changing the task

### Requirement: Agent sessions carry the acting roster identity

A Kaneo agent session used by Team Mode SHALL be bound to exactly one roster agent id in addition to the user, project, and role. Task claim, status, comment, and assignment operations SHALL authorize against that roster agent identity. A token for one assistant MUST NOT act as another assistant of the same owner and role.

#### Scenario: Token identifies one assistant

- **WHEN** a local assistant opens a board session
- **THEN** its token carries that assistant's roster agent id and the server resolves board actions to that identity

#### Scenario: Same owner, same role, different assistants

- **WHEN** two assistants of the same owner and role are both on the roster
- **THEN** a task assigned to one cannot be claimed or completed by the other through its own token

#### Scenario: Refresh preserves identity

- **WHEN** an agent token is refreshed
- **THEN** the replacement token keeps the same roster agent id and project scope

#### Scenario: Removed roster agent

- **WHEN** an agent is removed from the team roster
- **THEN** new board actions using that agent's token are rejected and the local runtime stops the owned slot

### Requirement: Board work wakes the assigned local assistant

The local team runtime SHALL monitor the selected project board for tasks assigned to its own roster agents. When an assigned task becomes actionable, the runtime SHALL enqueue one board work item to the matching local slot. The runtime SHALL NOT wake a slot for remote agents, completed tasks, deleted tasks, or tasks whose blockers are still open.

#### Scenario: Remote client assigns a task

- **WHEN** another client creates or reassigns a task to a local roster agent in an actionable status
- **THEN** this client wakes the matching local assistant once with the task id and current board state

#### Scenario: Duplicate board events

- **WHEN** the same task change is delivered more than once
- **THEN** the local runtime deduplicates it and does not enqueue a second work item for the same task version

#### Scenario: Blocked task

- **WHEN** a task assigned to a local agent still has an open blocker
- **THEN** the runtime does not wake the agent and wakes it when the last blocker completes

#### Scenario: Remote assignee

- **WHEN** a task is assigned to another user's roster agent
- **THEN** this client displays the card and does not wake any local assistant

### Requirement: Board claim is atomic and identity-aware

A local assistant SHALL claim board work through the Kaneo claim operation. The claim SHALL succeed only when the task is assigned to that assistant's roster agent id, is in a claimable status, and has no open blocker. A failed claim SHALL leave the task unchanged and MUST NOT produce a local in-progress state.

#### Scenario: Successful claim

- **WHEN** a local assistant claims a task assigned to its roster agent id
- **THEN** the board records the claim, the task moves to the role's in-progress state, and the local slot reports the task as active

#### Scenario: Concurrent claim

- **WHEN** two clients attempt to claim the same task at the same time
- **THEN** at most one claim succeeds and the other receives a non-destructive conflict

#### Scenario: Wrong identity

- **WHEN** an assistant attempts to claim a task assigned to another roster agent
- **THEN** the claim is rejected with a permission error and the task is unchanged

### Requirement: Cross-client coordination uses board state

Two clients projecting the same team SHALL coordinate through the Kaneo board, not through local mailboxes. Task creation, assignment, status, comments, blockers, and completion made on one client SHALL become visible to the other client through board refresh or realtime events.

#### Scenario: Task created on client A reaches client B

- **WHEN** client A creates a task assigned to client B's local agent
- **THEN** client B's team view shows the task and its runtime wakes the assigned assistant

#### Scenario: Progress visible across clients

- **WHEN** an assistant on client B moves a task to in-progress or posts a comment
- **THEN** client A's board shows the new status and comment without a local mailbox message

#### Scenario: No cross-client mailbox

- **WHEN** client A sends a team-chat message
- **THEN** the message stays in client A's local mailbox and is not presented as a board event or a message from client B

### Requirement: Local team task tools never compete with the board

When a team runtime is bound to a Kaneo project, the `team_task_create`, `team_task_update`, and `team_task_list` tools SHALL either operate on the Kaneo board or be omitted from that runtime. They MUST NOT write authoritative rows to the local `team_tasks` store while a project is bound. When no project is bound, the existing local task behavior SHALL remain available.

#### Scenario: Create through team task tool

- **WHEN** a team assistant creates a task through `team_task_create` while a project is bound
- **THEN** either a Kaneo board task is created with the requested owner mapped to a roster agent id, or the tool is unavailable and the agent uses the Kaneo task tools

#### Scenario: List through team task tool

- **WHEN** a team assistant lists tasks with an owner filter
- **THEN** the result is read from the Kaneo board and uses roster agent ids

#### Scenario: Unbound team fallback

- **WHEN** a team runtime has no Kaneo project
- **THEN** the team task tools keep using the local task store

#### Scenario: Local tasks exist when the project is bound

- **WHEN** a team that already planned work on the local task board is bound to a Kaneo project
- **THEN** every non-deleted local task without a recorded board id is created on that board exactly once, with the local status mapped to a board column, the owner slot mapped to its roster agent id as assignee, and each local `blocked_by` edge mirrored as a board `blocks` relation
- **AND** the local row records the board task id so re-binding, restarting, or another client never creates a duplicate

#### Scenario: Local mirror follows the board status

- **WHEN** a local task is linked to a board task and the board later changes its status
- **THEN** the next synchronization pass maps the board status back (`done` → `completed`, any active gate stage → `in_progress`, `archived` → `deleted`) so the two stores cannot disagree

#### Scenario: Runtime start converges a team bound elsewhere

- **WHEN** a runtime starts for a team whose bound project already exists and whose local rows are not yet linked
- **THEN** the adoption pass runs in the background and links them without blocking session startup

### Requirement: Board failures are non-destructive

When the board cannot be loaded or a mutation conflicts with newer server state, the Team view SHALL preserve unsaved text, show a retryable error, and refresh the affected task. Agents MUST NOT claim or complete work from a stale board snapshot after a write conflict.

#### Scenario: Board unavailable

- **WHEN** the project board request fails
- **THEN** the Team view shows an error with retry and the runtime does not start new board work

#### Scenario: Concurrent status change

- **WHEN** an assistant updates a task whose status changed since it was read
- **THEN** the update is rejected, the task refreshes, and the assistant sees the current status before retrying

#### Scenario: Permission denied

- **WHEN** a board mutation is forbidden for the assistant's roster identity
- **THEN** the UI or tool reports the permission failure, keeps the task visible, and does not discard local drafts
