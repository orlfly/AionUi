## Why

AionUi currently has two unrelated team systems. The left-hand Team section stores teams in AionCore SQLite with user ids and assistant slots, while Kaneo stores project teams whose members are users. Neither system can invite a user to contribute an assistant, only the project team is connected to projects, and project creation accepts any team the caller belongs to. This duplicates management, leaves no single source of truth, and makes "team membership" mean two different things.

Kaneo must become the only manager of users, teams, and projects, with assistants as the only team members. Owners create teams, invite users, and decide which assistants join; invited users accept by designating one of their local assistants; projects can only be created against a team the caller created.

## What Changes

- **Kaneo team ownership**: every team records its creator (`owner_user_id`). Only the creator can rename or delete the team, invite or cancel invitations, add assistants, and remove members.
- **Agent-only membership**: the user-based `team_member` table is removed. A new `agent` identity record represents one locally created AionUi assistant (`owner_user_id` + `local_assistant_id` + display name), and a new `team_agent` table is the team roster. A user joins a team only by contributing an assistant.
- **Team invitations**: owners invite an existing Kaneo user by email. The invitee lists pending invitations and accepts by selecting exactly one local assistant, or rejects. Acceptance atomically creates/reuses the agent identity, adds the roster row, and closes the invitation. Expired, cancelled, rejected, duplicate, and self invitations cannot be accepted.
- **Project-team binding**: project creation requires a `teamId` and the caller must be that team's owner. Users whose assistants are members can read the team, its roster, and its projects, and can work on tasks, but cannot change project metadata. Project listing requires an explicit team.
- **Task assignees are assistants**: a task is assigned to a `team_agent` of the project's team (or left unassigned), never to a user. Assignment notifications go to the assistant's owner.
- **Team Mode is projected from Kaneo**: the Team section lists Kaneo teams. Local AionCore team rows are runtime-only, keyed by the Kaneo team id, and exist only for teams the user owns. Owned teams run local assistant slots; assistants contributed by other users are shown as remote, read-only members and are never executed locally. Member-role teams are read-only in AionUi.
- **Assistant deletion leaves teams first**: deleting a local assistant calls the Kaneo team-leave endpoint. If the call fails, the local deletion is aborted, so no team keeps a membership pointing at a deleted assistant.
- **No default team**: no team is seeded at installation, registration, first login, or migration. Every team selection is explicit, and empty states prompt the user to create a team.
- **BREAKING**: existing AionCore local teams, team memberships, team chat runtime rows, and team task rows are deleted by a one-time migration. Existing Kaneo teams keep their creator, non-owner user memberships are removed, and user-based task assignees are cleared. Assistants and conversations are preserved.

## Capabilities

### New Capabilities

- `kaneo-team-management`: team ownership, agent-only rosters, invitations, owner-only management, visibility, and the no-default-team rule.
- `kaneo-project-team-binding`: project creation restricted to owned teams, team-scoped project visibility, owner-only metadata changes, and assistant-based task assignment.
- `kaneo-assistant-team-identity`: thin Kaneo identity records for locally created assistants, name propagation, and mandatory team-leave before local deletion.
- `kaneo-team-runtime-projection`: AionCore Team Mode runtime state keyed by Kaneo teams, owner-only local execution, remote member display, and the one-time local reset.

### Modified Capabilities

None. The existing Kaneo assistant, credential, manifest, and session specs keep their requirements; the team, project-team, and assistant-identity behavior is introduced by the new capabilities above.

## Impact

- **Vendored Kaneo API**: new schema and migration for `team.owner_user_id`, `agent`, `team_agent`, `team_invitation`, and task `assignee_agent_id`; removal of `team_member` usage; new team/invitation endpoints; rewritten team access middleware, project permissions, assignee validation, notification preferences, account deletion, and active-team session logic; no team seeding.
- **AionCore**: new Kaneo proxy routes for team CRUD, roster, invitations, agent identity, and leave-teams; project list/create must pass an explicit team; Team Mode runtime rows keyed by Kaneo team id and validated against Kaneo ownership; assistant delete orchestration that fails closed; local migration that clears team runtime data behind a database snapshot.
- **AionUi renderer**: Team section and page read Kaneo teams, owner-only management controls, invitation inbox with assistant picker, remote member display, project team selector limited to owned teams and empty-state team creation, assistant-based assignee picker, delete flow that surfaces leave failures, and i18n for all 13 locales.
- **Compatibility**: local team chat history and team task rows are not migrated; Kaneo projects, users, assistants, conversations, and task history remain. Existing Kaneo teams lose non-owner user members and keep their creator as owner.
