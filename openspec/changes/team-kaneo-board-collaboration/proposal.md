## Why

Team Mode currently runs a local mailbox and a local task board. That works for one client, but it cannot coordinate two clients that open the same Kaneo team: their local mailboxes are isolated, their local task rows are separate, and assistants from other users have no local runtime. The shared Kaneo project board is already the durable, multi-user surface, but Team Mode does not use it as the collaboration plane.

## What Changes

- A client SHALL materialize a team runtime only for assistants owned by the signed-in user and present in the local assistant list. Assistants owned by other users remain visible as read-only roster entries and are never spawned, messaged, attached, or assigned a local slot.
- Any team participant with at least one roster assistant SHALL be able to run a local team runtime for that team. Team management (rename, archive, delete, invitations, roster changes) remains owner-only.
- Team work mode SHALL use the team's Kaneo project boards as the shared work surface: board tasks, assignees, status, comments, blockers, and activity are the cross-client source of truth. The team's projects are resolved by reverse lookup from its Kaneo identity, not from a stored binding.
- The team view SHALL expose the Kaneo board alongside the local team chat, with project selection shared with the Guide project resolver.
- Task assignment SHALL use the Kaneo roster agent identity, and a local runtime SHALL map its own roster agent id to the corresponding local assistant slot.
- Kaneo agent sessions used by Team Mode SHALL carry the acting agent identity so a task assigned to one assistant cannot be claimed by another assistant of the same owner and role.
- Board changes made by other clients SHALL be reflected in the local team view and SHALL wake the assigned local assistant when it has actionable work.
- The local mailbox remains the transport for a client's own assistants. It SHALL NOT be treated as the cross-client transport; cross-client coordination SHALL happen through the board.
- The local team task store SHALL be deleted. `team_tasks`, the local task types, events, activity items, and the `team_task_*` tools are removed in favor of the Kaneo board tools already injected into each member conversation.

## Capabilities

### New Capabilities

- `team-local-runtime-membership`: per-user local runtime membership, own-assistant-only slots, remote roster visibility, and multi-client coexistence.
- `team-kaneo-board-collaboration`: Kaneo board integration in Team Mode, agent-identity assignment, board-driven wake/claim, and cross-client synchronization.

### Modified Capabilities

<!-- No spec-level changes to capabilities already present under openspec/specs/. -->

## Impact

- Renderer Team page, team roster, team creation materialization, and the mailbox-only team activity view.
- AionCore team projection and provisioning: local slots filtered by assistant ownership and mapped to Kaneo roster agent ids.
- AionCore Kaneo token broker: agent tokens gain an exact agent identity for task assignment.
- Kaneo API: agent-token authentication exposes the acting agent identity to task claim/update routes.
- Kaneo task board: assignment, claim, status, comment, and activity endpoints become part of the Team Mode runtime.
- Local `team_tasks` data: removed, together with the `teams.kaneo_project_id` binding, by migration `052_drop_local_team_tasks.sql` and the legacy desktop database's migration v27.
