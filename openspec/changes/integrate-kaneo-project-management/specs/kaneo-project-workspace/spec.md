## ADDED Requirements

### Requirement: Projects navigation and routes

AionUi SHALL expose a top-level Projects entry in the primary navigation and SHALL provide routes for the project list, a project workspace, and a task detail. The entry SHALL reflect the active route, SHALL be available in desktop and WebUI builds, and SHALL be hideable through a feature flag without removing stored data.

#### Scenario: Projects entry visible

- **WHEN** the Projects feature flag is enabled
- **THEN** the primary navigation shows a Projects entry and activating it opens `/projects`

#### Scenario: Deep link to a task

- **WHEN** the user opens `/projects/<projectId>/tasks/<taskId>` directly
- **THEN** the project workspace and the requested task detail load without first visiting the project list

#### Scenario: Feature flag disabled

- **WHEN** the Projects feature flag is disabled
- **THEN** the navigation entry is absent and direct project routes redirect to the default home route without deleting existing Kaneo data

### Requirement: Connection and link gating

When the Kaneo service is not running, the user link is missing, or the link requires re-authentication, the Projects surface SHALL render a connection panel that explains the state and offers the applicable actions. It MUST NOT render a blank page, an infinite spinner, or a raw upstream error.

#### Scenario: Service stopped

- **WHEN** the user opens Projects while the dev Kaneo service is stopped
- **THEN** the connection panel shows the stopped state with Start and Diagnostics actions

#### Scenario: Link requires re-authentication

- **WHEN** the link status is `needs_reauth`
- **THEN** the connection panel shows the reason and offers Re-link and manual credential actions

### Requirement: Project list and lifecycle

The Projects page SHALL list active projects with name, description, icon, and available task summary, and SHALL provide separate access to archived projects. It SHALL support creating, editing, archiving, unarchiving, and deleting a project, with confirmation before destructive actions. Empty, loading, and error states SHALL be explicit.

#### Scenario: Create a project

- **WHEN** the user submits a project name and optional description
- **THEN** the new project appears in the active list and opens its workspace

#### Scenario: Archive a project

- **WHEN** the user archives a project and confirms
- **THEN** the project leaves the active list and appears in the archived list

#### Scenario: Delete confirmation

- **WHEN** the user chooses Delete on a project
- **THEN** a confirmation names the project and requires explicit confirmation before the delete request is sent

#### Scenario: Empty state

- **WHEN** the user has no active projects
- **THEN** the page shows an empty state with a Create project action rather than an error

### Requirement: Kanban board

The project workspace SHALL render a Kanban board grouped by the project's ordered columns, showing each task's title, number, priority, assignee, due date, and labels when present. The board SHALL support dragging tasks between columns and reordering within a column, dragging columns to reorder them, and creating a task directly in a column.

#### Scenario: Move a task by drag and drop

- **WHEN** the user drops a task into another column
- **THEN** the task moves optimistically, the status and position are persisted, and the final server response reconciles the card

#### Scenario: Move failure rolls back

- **WHEN** a drag-and-drop move fails on the server
- **THEN** the card returns to its previous column and position and a non-blocking error explains that the move was not saved

#### Scenario: Create a task in a column

- **WHEN** the user confirms a quick-add title inside a column
- **THEN** a task is created in that column and the task detail opens for further editing

#### Scenario: Column reorder

- **WHEN** the user drags a column to a new position
- **THEN** the new column order is persisted and survives a page reload

### Requirement: Task detail editing

The task detail SHALL present the task number, title, description, status, priority, assignee, start date, due date, labels, and comments. The user SHALL be able to edit supported fields, save or discard changes explicitly, and close the detail without silently losing unsaved edits.

#### Scenario: Edit and save title

- **WHEN** the user edits the title and saves
- **THEN** the new title is persisted and the board card reflects it

#### Scenario: Close with unsaved changes

- **WHEN** the user closes the task detail with unsaved edits
- **THEN** a confirmation offers to keep editing or discard the edits

#### Scenario: Failed save keeps local edits

- **WHEN** a save request fails
- **THEN** the editor keeps the user's edits, shows an actionable error, and allows retrying without retyping

#### Scenario: Deferred description

- **WHEN** the board payload marks the description as deferred
- **THEN** the detail loads the full description before enabling description editing

### Requirement: Board and list refresh behavior

Project data SHALL be fetched through a cache that revalidates on focus, on reconnect, and after mutations. A failed background revalidation MUST NOT replace already rendered project or task data with an error state.

#### Scenario: Revalidate after reconnect

- **WHEN** network connectivity returns after an outage
- **THEN** the board revalidates and reconciles changed tasks without a full page reload

#### Scenario: Background refresh failure

- **WHEN** a background revalidation fails while cached data is present
- **THEN** the board keeps showing cached data with a subtle stale indicator

### Requirement: Responsive layout and accessibility

The Projects UI SHALL remain usable at mobile widths, with a horizontally scrollable board and a full-screen task detail on narrow viewports. All interactive controls SHALL be keyboard reachable and labelled, focus SHALL move into an opened task detail and return to the originating card on close, and every drag-and-drop action SHALL have a non-drag alternative.

#### Scenario: Keyboard-only task move

- **WHEN** a keyboard-only user opens a task detail and changes its status
- **THEN** the task moves without requiring drag-and-drop

#### Scenario: Focus restoration

- **WHEN** the user closes a task detail opened from a board card
- **THEN** keyboard focus returns to that card

#### Scenario: Narrow viewport

- **WHEN** the window is narrower than the mobile breakpoint
- **THEN** the board scrolls horizontally and the task detail occupies the full available content area

### Requirement: Internationalization and formatting

All user-facing Projects text SHALL be provided through i18n keys and SHALL be translated for every configured AionUi language. Dates, times, numbers, and relative timestamps SHALL be formatted for the active locale.

#### Scenario: Chinese locale

- **WHEN** the active language is `zh-CN`
- **THEN** navigation, board actions, task fields, empty states, and errors render translated Chinese text rather than English fallbacks

#### Scenario: Locale-aware date

- **WHEN** a task due date is displayed in a non-English locale
- **THEN** the date uses that locale's formatting and the user's timezone
