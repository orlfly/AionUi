## ADDED Requirements

### Requirement: Task comments

The task detail SHALL list comments in chronological order with author display name, avatar when available, and localized timestamp. Users SHALL be able to create comments, edit their own comments, and delete their own comments. Comment bodies SHALL support the Markdown subset that Kaneo stores and SHALL render safely without executing embedded HTML or scripts.

#### Scenario: Create a comment

- **WHEN** the user submits a non-empty comment on a task
- **THEN** the comment appears optimistically in the thread and is persisted with the current user as author

#### Scenario: Edit and delete own comment

- **WHEN** the user edits or deletes a comment they authored
- **THEN** the change is persisted and the thread reflects it without reloading the whole project

#### Scenario: Unsafe comment content

- **WHEN** a comment body contains raw HTML or a script tag
- **THEN** the rendered comment shows the text safely and does not execute the markup

### Requirement: Labels

The task detail SHALL show the task's labels and SHALL allow assigning existing project labels and removing assigned labels. A user with permission SHALL be able to create a project label with a name and color. Label changes SHALL be reflected on the board card.

#### Scenario: Assign a label

- **WHEN** the user selects a project label on a task
- **THEN** the label is added to the task and appears on the board card

#### Scenario: Remove a label

- **WHEN** the user removes a label from a task
- **THEN** the label is removed from the task and from the board card without deleting the project label

#### Scenario: Create a project label

- **WHEN** the user creates a label with a duplicate name in the same project
- **THEN** the request is rejected with a non-destructive validation message and no duplicate is created

### Requirement: Assignees and members

The task detail SHALL allow assigning the task to a project member and clearing the assignee. The member list SHALL come from the project's team membership and SHALL show display name and avatar when available. When the member list cannot be loaded, the detail SHALL still show the currently assigned user and SHALL NOT fabricate members.

#### Scenario: Assign a member

- **WHEN** the user selects a project member as assignee
- **THEN** the task shows that member and the board card shows the assignee name or avatar

#### Scenario: Clear assignee

- **WHEN** the user selects the unassigned option
- **THEN** the task's assignee is cleared in Kaneo and the board card shows no assignee

#### Scenario: Member list unavailable

- **WHEN** loading project members fails
- **THEN** the assignee picker keeps showing the current assignee and offers Retry instead of an empty fabricated list

### Requirement: Priority and scheduling

The task detail SHALL allow setting priority to one of Kaneo's supported values, setting or clearing a start date and a due date, and SHALL display overdue state relative to the user's local time. Date changes SHALL be sent in a format Kaneo accepts and SHALL preserve the user's intended calendar date across timezones.

#### Scenario: Set priority

- **WHEN** the user selects the Urgent priority
- **THEN** the task priority is persisted and the board card displays the urgent indicator

#### Scenario: Clear due date

- **WHEN** the user clears the due date
- **THEN** the task is persisted without a due date and is removed from date-based views

#### Scenario: Overdue task

- **WHEN** a task's due date is before today in the user's timezone
- **THEN** the task displays an overdue indicator without changing the stored due date

### Requirement: Search and filters

The project workspace SHALL provide text search and filters for status, priority, assignee, label, and due-date range. Filters SHALL be applied server-side through the proxy, SHALL be reflected in the URL or persisted per project, and SHALL be clearable in one action. The active filter set SHALL be visible so the user can tell why tasks are hidden.

#### Scenario: Combine filters

- **WHEN** the user filters by assignee and label and enters a search term
- **THEN** the board or list shows only tasks matching all active criteria and displays the active filters

#### Scenario: Clear filters

- **WHEN** the user clears all filters
- **THEN** the view returns to the unfiltered task set for the project

#### Scenario: Filter persistence

- **WHEN** the user leaves a project and returns later
- **THEN** the project's last active filters and view are restored

### Requirement: Activity feed

The project workspace SHALL provide an activity feed that lists task and project events with event type, actor, affected task when applicable, and localized timestamp. The feed SHALL support incremental loading and SHALL not duplicate events across pages.

#### Scenario: Activity pagination

- **WHEN** the user scrolls to the end of the loaded activity
- **THEN** the next page loads and previously shown events are not repeated

#### Scenario: Activity event opens task

- **WHEN** the user activates an activity event that references a task
- **THEN** the corresponding task detail opens

### Requirement: Notifications

AionUi SHALL show an unread Kaneo notification count, a notification list with title, summary, type, and timestamp, and actions to mark one notification read, mark all read, and clear all. Activating a notification that references a task or project SHALL deep-link to that resource.

#### Scenario: Unread badge

- **WHEN** the user has unread Kaneo notifications
- **THEN** the Projects entry or workspace shows the unread count

#### Scenario: Mark all read

- **WHEN** the user chooses Mark all read
- **THEN** all visible notifications become read and the unread badge disappears

#### Scenario: Notification deep link

- **WHEN** the user activates a notification for a task
- **THEN** the project workspace opens with that task detail visible

### Requirement: Time tracking

The task detail SHALL show recorded time entries and their total. A user with permission SHALL be able to create, edit, and delete a time entry with a duration and date. Total time SHALL update after each mutation and SHALL be formatted for the active locale.

#### Scenario: Add time entry

- **WHEN** the user records 30 minutes on a task
- **THEN** the entry appears in the task's time list and the total increases by 30 minutes

#### Scenario: Invalid duration

- **WHEN** the user submits a zero or negative duration
- **THEN** the entry is rejected with a validation message and no request is sent to Kaneo

### Requirement: Permission-aware actions

The UI SHALL disable or hide mutations that the linked Kaneo identity cannot perform when that information is available, and SHALL map server permission failures to a clear non-destructive message. A permission failure MUST NOT discard the user's current edits or navigate away from the task.

#### Scenario: Forbidden mutation

- **WHEN** the linked Kaneo identity lacks permission to delete a task and the user attempts it
- **THEN** the UI reports that the action is not permitted and keeps the task open

#### Scenario: Hidden action

- **WHEN** the project membership reports that the user has a read-only role
- **THEN** create, edit, and delete controls are disabled with an explanation

### Requirement: Conflict handling

When a mutation conflicts with a newer server state, the UI SHALL refresh the affected task, preserve any user-entered text that has not been saved, and ask the user to review the refreshed values before retrying.

#### Scenario: Concurrent edit

- **WHEN** a save fails with a conflict because another client changed the task
- **THEN** the detail reloads the task, keeps the user's unsaved draft visible, and explains which values changed
