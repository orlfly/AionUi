## ADDED Requirements

### Requirement: Team Mode exposes the selected Kaneo project board

The Team view SHALL expose a board from the projects the team owns on Kaneo, including columns, task cards, task detail, comments, assignees, priority, dates, labels, blockers, and activity. The projects SHALL be resolved by reverse lookup from the team's Kaneo identity; no project binding SHALL be stored on the local team row. When the team owns no project, the Team view SHALL explain that a project is required and MUST NOT present a local task board as a substitute.

#### Scenario: Team with one project

- **WHEN** the selected team owns exactly one Kaneo project
- **THEN** the Team view opens that project's board without asking the user to choose again
- **AND** the choice is remembered as a local view preference only

#### Scenario: Team with multiple projects

- **WHEN** the selected team owns more than one Kaneo project and no local preference is stored
- **THEN** the Team view shows the project selector and the board stays empty until a project is selected
- **AND** the team runtime still watches every project of the team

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

### Requirement: The team task store lives only on Kaneo

There SHALL be no local team task store. `team_tasks` rows, task types, task events, task activity items, and the `team_task_create` / `team_task_update` / `team_task_list` tools are removed from the runtime, the API, and the team MCP surface. Task tracking SHALL use the Kaneo board tools already injected into each member conversation.

A local team id SHALL be the Kaneo team id. The runtime SHALL resolve the team's projects by reverse lookup (`TeamBoardWorkPort::list_projects`) instead of reading a stored project binding, and SHALL poll the tasks of every project the team owns.

#### Scenario: No local task tools

- **WHEN** a team assistant lists the team MCP surface
- **THEN** no `team_task_*` tool is present and the prompt points at `create_task`, `list_tasks`, `get_task`, `claim_task`, `claim_next_task`, and `update_task_status`

#### Scenario: Runtime start with several projects

- **WHEN** a runtime starts for a team that owns several Kaneo projects
- **THEN** the board watcher refreshes the project list through the team reverse lookup and watches the union of their tasks

#### Scenario: Project list refresh

- **WHEN** a project is added to or removed from the Kaneo team while the runtime is running
- **THEN** the watcher picks the change up on its next project refresh without a restart

#### Scenario: Legacy local task rows

- **WHEN** an existing database still has the local task table or a stored project binding
- **THEN** the migration drops both and the team keeps its members, workspace, and conversations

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
