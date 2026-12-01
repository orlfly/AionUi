## ADDED Requirements

### Requirement: Authenticated proxy boundary

AionCore SHALL expose the Kaneo project-management surface under `/api/kaneo/*` and SHALL be the only component that calls the Kaneo API. Every request SHALL resolve the Kaneo base URL from server configuration and the credential from the current user's link; client-supplied base URLs, user ids, or API keys MUST be ignored or rejected. The proxy SHALL expose an explicit allowlist of project-management operations rather than a wildcard path passthrough.

#### Scenario: Allowed request

- **WHEN** a linked user requests `GET /api/kaneo/projects`
- **THEN** AionCore forwards the request to the configured Kaneo base URL with the user's stored API key and returns normalized JSON

#### Scenario: Unlinked request

- **WHEN** an unlinked user requests any `/api/kaneo/*` project endpoint
- **THEN** AionCore returns a structured `KANEO_LINK_REQUIRED` error without contacting Kaneo

#### Scenario: Client-supplied credential rejected

- **WHEN** a request body or query contains a Kaneo API key or an alternate base URL
- **THEN** AionCore ignores that value and uses only the stored link and server configuration

### Requirement: Project and column operations

The proxy SHALL support listing the teams the linked user belongs to, listing, reading, creating, updating, archiving, unarchiving, and deleting projects, and listing, creating, updating, reordering, and deleting columns. Project creation SHALL require a team id that the linked user belongs to. Project responses SHALL include id, name, slug, description, icon, archived state, and task counts when Kaneo provides them.

#### Scenario: List accessible teams

- **WHEN** the user opens the project creation form
- **THEN** the proxy returns only teams the linked Kaneo identity belongs to and marks the default personal team

#### Scenario: Create project

- **WHEN** the user submits a valid project name and description
- **THEN** AionCore creates the project in Kaneo and returns the normalized project with its id and slug

#### Scenario: Archive and restore

- **WHEN** the user archives a project
- **THEN** the default project list excludes it and the archived list includes it with its archived timestamp

#### Scenario: Reorder columns

- **WHEN** the user reorders columns in a project
- **THEN** AionCore persists the new order through Kaneo and returns the columns in the new order

### Requirement: Task operations

The proxy SHALL support listing tasks and board data, reading a task, creating tasks, updating title, description, status, priority, assignee, start date, and due date, moving tasks between columns or projects, and deleting tasks. Task responses SHALL preserve the Kaneo task id, per-project number, column slug, priority, dates, assignee, labels, and the `descriptionDeferred` marker when the description is omitted by the upstream list payload.

#### Scenario: Board payload

- **WHEN** the user opens a project board
- **THEN** the proxy returns columns in order with their tasks, including task labels and assignee display names when available

#### Scenario: Move task

- **WHEN** the user moves a task from one column to another
- **THEN** the proxy updates the Kaneo task status and position and returns the updated task without losing labels, assignee, or dates

#### Scenario: Deferred description

- **WHEN** the task list omits a large description and marks it deferred
- **THEN** the proxy preserves the marker and the renderer loads the full description from the task detail endpoint before editing

#### Scenario: Partial update

- **WHEN** the user changes only the priority
- **THEN** the proxy sends only the priority mutation and does not overwrite title, description, or dates with stale values

### Requirement: Collaboration data

The proxy SHALL expose project labels, task label assignment, task comments, task and project activity, notifications, time entries, and project member lists. Comment and activity payloads SHALL include author identity, body or event type, and timestamps.

#### Scenario: Task comments

- **WHEN** the user opens a task with existing comments
- **THEN** the proxy returns the comments in chronological order with author and timestamp metadata

#### Scenario: Notification state

- **WHEN** the user marks one notification read
- **THEN** the proxy updates that notification and returns its new read state

#### Scenario: Time entries

- **WHEN** the user records time on a task
- **THEN** the proxy creates the entry and returns it with duration and date fields

### Requirement: Search and pagination

The proxy SHALL support server-side task search and filtering by text, status, priority, assignee, label, due-date range, and page/limit, and SHALL return pagination metadata. The renderer MUST NOT be required to download an entire project to apply a filter.

#### Scenario: Filtered task list

- **WHEN** the user filters by assignee and priority
- **THEN** the proxy forwards the filters to Kaneo and returns only matching tasks plus pagination metadata

#### Scenario: Pagination

- **WHEN** a project contains more tasks than one page
- **THEN** the proxy returns a next-page cursor or page number and the renderer can request the next page without refetching earlier pages

### Requirement: Error and conflict mapping

The proxy SHALL map upstream failures to structured AionCore errors with stable codes: authentication failures to `KANEO_NEEDS_REAUTH`, missing resources to `KANEO_NOT_FOUND`, validation failures to `KANEO_INVALID`, permission failures to `KANEO_FORBIDDEN`, conflicts to `KANEO_CONFLICT`, rate limits to `KANEO_RATE_LIMITED`, and network failures to `KANEO_UNAVAILABLE`. Error payloads MUST NOT include the Kaneo API key, administrator password, or raw upstream response bodies that contain credentials.

#### Scenario: Upstream unauthorized

- **WHEN** Kaneo returns 401 for a proxied request
- **THEN** AionCore attempts the single re-link path and, if it fails, returns `KANEO_NEEDS_REAUTH`

#### Scenario: Conflict

- **WHEN** a task update conflicts with a concurrent change
- **THEN** AionCore returns `KANEO_CONFLICT` and the renderer refreshes the task before retrying

#### Scenario: Network failure

- **WHEN** the Kaneo API is unreachable
- **THEN** AionCore returns `KANEO_UNAVAILABLE` with a retryable flag and does not expose internal network details

### Requirement: Realtime event stream

AionCore SHALL expose a normalized event stream under `/api/kaneo/events` that reports task, comment, project, and notification changes for the current user's Kaneo identity. When the upstream realtime channel is unavailable, the proxy SHALL report the stream as degraded and the renderer SHALL fall back to polling without surfacing a hard error.

#### Scenario: Task changed elsewhere

- **WHEN** a task is updated by another Kaneo client while the user has the board open
- **THEN** AionCore emits a normalized task-change event and the board refreshes that task

#### Scenario: Realtime unavailable

- **WHEN** the upstream WebSocket cannot be reached
- **THEN** the event stream reports `degraded` and the renderer continues with periodic revalidation

### Requirement: Upstream compatibility

The proxy SHALL tolerate unknown fields in Kaneo responses and SHALL NOT fail a request solely because a newer Kaneo version adds fields. Required fields that are missing or have an unexpected type SHALL produce `KANEO_INCOMPATIBLE` with the affected operation, rather than a panic or an empty success.

#### Scenario: Newer Kaneo adds fields

- **WHEN** Kaneo returns additional task fields unknown to AionCore
- **THEN** the proxy ignores the unknown fields and returns the known normalized shape

#### Scenario: Removed required field

- **WHEN** Kaneo stops returning a required task id or status field
- **THEN** the proxy returns `KANEO_INCOMPATIBLE` and the renderer shows a compatibility notice instead of corrupt data
