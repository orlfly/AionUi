## ADDED Requirements

### Requirement: View switcher and persistence

Each project workspace SHALL offer Board, List, Calendar, and Timeline views. The selected view, filters, sort, and scroll position SHALL be persisted per project and restored when the project is reopened. Switching views SHALL reuse the same project data cache and MUST NOT discard unsaved task-detail edits without confirmation.

#### Scenario: Switch and return

- **WHEN** the user switches from Board to List and returns to the project later
- **THEN** the List view and its filters are restored

#### Scenario: Unsaved edits warning

- **WHEN** the user switches views while the task detail has unsaved edits
- **THEN** the UI asks whether to keep editing or discard before switching

### Requirement: List view

The List view SHALL render tasks in a table with title, number, status, priority, assignee, labels, start date, and due date. It SHALL support sorting by supported columns, inline editing of status, priority, assignee, and due date, row selection, and bulk actions for status, priority, assignee, label, and delete.

#### Scenario: Sort by due date

- **WHEN** the user sorts by due date ascending
- **THEN** tasks without a due date appear after dated tasks and the order is persisted for the project

#### Scenario: Inline status edit

- **WHEN** the user changes a task's status directly in the list row
- **THEN** the task is persisted with the new status and the row reflects it without a full page reload

#### Scenario: Bulk update

- **WHEN** the user selects several tasks and applies a priority change
- **THEN** all selected tasks are updated and rows that failed show a per-row error

#### Scenario: Empty filtered list

- **WHEN** filters match no tasks
- **THEN** the list shows a clear no-results state with a Clear filters action

### Requirement: Calendar view

The Calendar view SHALL place tasks on their due dates in a month grid and SHALL support month and week navigation. Selecting a task SHALL open its detail. Tasks without a due date SHALL appear in an unscheduled panel rather than being fabricated onto a date.

#### Scenario: Month grid

- **WHEN** the user opens Calendar view for a month
- **THEN** tasks appear on their due dates and tasks spanning the month are reachable from the grid

#### Scenario: Unscheduled tasks

- **WHEN** a task has no due date
- **THEN** it appears in the unscheduled panel and not on an arbitrary calendar day

#### Scenario: Navigate months

- **WHEN** the user moves to the next month
- **THEN** the grid loads that month's tasks and preserves the active project filters

### Requirement: Timeline view

The Timeline view SHALL render tasks as bars positioned by their start date and due date, using the task's available date fields. When a task has only one of the two dates, the bar SHALL render from the available date with a clear marker and MUST NOT invent the missing date. Undated tasks SHALL appear in an unscheduled panel.

#### Scenario: Full date range

- **WHEN** a task has both a start date and a due date
- **THEN** the timeline renders a bar spanning that range with the task title and number

#### Scenario: Missing start date

- **WHEN** a task has a due date but no start date
- **THEN** the timeline shows a single-date marker at the due date and labels the missing start date instead of fabricating one

#### Scenario: Zoom and scroll

- **WHEN** the user zooms the timeline
- **THEN** the visible date range changes while task selection and filters remain active

### Requirement: Time entries view

The project workspace SHALL provide a time view that lists time entries with task, member, date, duration, and description, and SHALL show totals for the current filter. It SHALL support filtering by member and date range and SHALL allow editing or deleting entries when permitted.

#### Scenario: Filter time by member

- **WHEN** the user filters the time view to one member
- **THEN** only that member's entries are listed and the total reflects the filter

#### Scenario: Total updates

- **WHEN** the user deletes a time entry
- **THEN** the entry disappears and the filter total decreases accordingly

### Requirement: Export

The project workspace SHALL allow exporting the current filtered task set to a CSV or equivalent tabular file using the fields available in the list view. The export SHALL use the same filters as the visible view and SHALL report the exported row count.

#### Scenario: Export filtered tasks

- **WHEN** the user exports while a filter is active
- **THEN** the downloaded file contains only matching tasks and the UI reports how many rows were exported

#### Scenario: Empty export

- **WHEN** the user exports with no matching tasks
- **THEN** the UI explains that there is nothing to export and does not download an empty file

### Requirement: Large project performance

List, Calendar, and Timeline views SHALL remain responsive for projects with at least 1,000 tasks by using pagination or virtualization, and SHALL load additional data only when needed. Switching views MUST NOT refetch already cached data unnecessarily.

#### Scenario: Large project list

- **WHEN** a project contains 1,000 tasks and the user opens List view
- **THEN** the initial render completes without rendering all rows at once and scrolling loads additional rows smoothly

#### Scenario: Cache reuse

- **WHEN** the user switches from Board to List within the cache window
- **THEN** shared project and task data is reused and the switch does not trigger a full duplicate fetch

### Requirement: Realtime consistency across views

When a realtime event reports a task or project change, the active view SHALL update the affected item in place without resetting filters, sort, scroll position, or unsaved task-detail drafts.

#### Scenario: Remote update in Calendar

- **WHEN** another client changes a task's due date while Calendar view is open
- **THEN** the task moves to the new date and the current month and filters remain unchanged

#### Scenario: Remote deletion

- **WHEN** another client deletes a task that is visible
- **THEN** the item is removed from the active view and an open detail for that task shows a not-found state with a close action
