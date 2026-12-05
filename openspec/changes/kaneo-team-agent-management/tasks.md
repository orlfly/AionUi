## 1. Kaneo schema and migration

- [x] 1.1 Add a Drizzle migration that adds `team.owner_user_id` as a nullable FK, backfills it from the earliest `team_member` row with role `owner` (fallback: earliest member, then instance admin), and sets it `NOT NULL`
- [x] 1.2 Add the `agent` table (`owner_user_id`, `local_assistant_id`, `name`, timestamps) with `unique(owner_user_id, local_assistant_id)` and an owner index
- [x] 1.3 Add the `team_agent` table (`team_id`, `agent_id`, `added_by_user_id`, `joined_at`) with `unique(team_id, agent_id)` and lookup indexes
- [x] 1.4 Add the `team_invitation` table (`team_id`, `inviter_user_id`, `invitee_user_id`, `invitee_email`, `status`, `expires_at`, `responded_at`, `accepted_agent_id`) with pending-lookup indexes
- [x] 1.5 Add `task.assignee_agent_id`, set every existing `assignee` to null, drop the user-based `assignee` column and its indexes, and add the agent FK/index
- [x] 1.6 Update `src/database/schema.ts` and `src/database/index.ts` with the new tables, relations, and exports; remove `teamMemberTable` exports after all references are migrated
- [x] 1.7 Drop the legacy `team_member` table in a follow-up migration after the code no longer references it
- [x] 1.8 Verify the migration creates no team rows and seeds no owner beyond existing teams

## 2. Kaneo access helpers

- [x] 2.1 Implement `resolveTeamRole(userId, teamId)` returning `owner`, `member`, or `null` from `team.owner_user_id` plus `team_agent`/`agent` ownership
- [x] 2.2 Rewrite `team-access-middleware.ts` to use `resolveTeamRole` and set `teamId`/`teamRole` for downstream handlers
- [x] 2.3 Update `require-team-role.ts` to accept only `owner`/`member` and reject unknown roles
- [x] 2.4 Replace `teamMemberTable` membership checks in `notification-preferences/service.ts` with `resolveTeamRole`
- [x] 2.5 Replace the active-team lookup in `auth.ts` with the first accessible team (owned or agent-member) or null; never create a team
- [x] 2.6 Update `user/controllers/delete-account-data.ts` to delete owned teams and rely on FK cascade for the user's agent identities and roster rows
- [x] 2.7 Rewrite `task/validate-assignee.ts` to require a `team_agent` row on the project's team
- [x] 2.8 Audit the API for remaining `teamMemberTable`/`team_member` references and remove them

## 3. Kaneo team API

- [x] 3.1 Change `GET /api/team` to return owned teams plus teams where the caller owns a roster agent, with `role`, `memberCount`, and project count
- [x] 3.2 Change `POST /api/team` to create a team with `owner_user_id = caller` and no roster rows
- [x] 3.3 Add owner-only `PATCH /api/team/:teamId` for name and description
- [x] 3.4 Add owner-only `DELETE /api/team/:teamId` that rejects with a conflict while active projects exist
- [x] 3.5 Add `GET /api/team/:teamId/agents` returning agent id, name, owner id, owner display name, `joinedAt`, `isMine`, and `localAssistantId` only for the caller's agents
- [x] 3.6 Add owner-only `POST /api/team/:teamId/agents` accepting `{assistantId, assistantName}`, reusing an existing identity and rejecting duplicates
- [x] 3.7 Add owner-only `DELETE /api/team/:teamId/agents/:agentId` that removes any roster row and deletes an orphan identity
- [x] 3.8 Add `POST /api/team/leave` accepting `{assistantId}`, removing all of the caller's roster rows for that assistant, deleting the orphan identity, and returning the affected team ids
- [x] 3.9 Add `PATCH /api/agent/:agentId/name` for the identity owner to update the display name
- [x] 3.10 Add owner-only `GET/POST /api/team/:teamId/invitations` and `DELETE /api/team/:teamId/invitations/:invitationId` with email resolution, self-invite rejection, duplicate rejection, expiry, and cancellation
- [x] 3.11 Add `GET /api/team/invitations`, `POST /api/team/invitations/:id/accept`, and `POST /api/team/invitations/:id/reject` for the invitee
- [x] 3.12 Make acceptance transactional: verify pending status and expiry, create or reuse the agent identity, insert the roster row, and mark the invitation accepted with `accepted_agent_id`
- [x] 3.13 Register literal routes (`/leave`, `/invitations`, `/active`) before `/:teamId` and add valibot request/response schemas
- [x] 3.14 Publish the new operations through the OpenAPI registry and remove stale organization invitation documentation if it is no longer accurate

## 4. Kaneo project and task binding

- [x] 4.1 Require `teamId` on project creation and reject callers who are not the team owner with `TEAM_NOT_OWNED`
- [x] 4.2 Require an explicit `teamId` on project list and allow the team owner or a user with a roster agent
- [x] 4.3 Restrict project update, archive, unarchive, delete, and reorder to the team owner
- [x] 4.4 Keep task, comment, label, column, time-entry, and board operations available to team participants
- [x] 4.5 Map the task `assignee` wire field to `assignee_agent_id`, reject user ids and agents outside the team, and allow clearing the assignee
- [x] 4.6 Resolve assignment notifications to `agent.owner_user_id` on create and reassignment
- [x] 4.7 Remove AionCore-side and Kaneo-side implicit default-team selection from project listing
- [x] 4.8 Update MCP tool schemas/descriptions so assignee parameters document agent ids and project parameters require `teamId`

## 5. Kaneo tests

- [x] 5.1 Unit-test `resolveTeamRole` for owner, member with one/multiple agents, and non-member
- [x] 5.2 Integration-test team create/list/get/update/delete, including member-role read access and owner-only mutations
- [x] 5.3 Integration-test roster add/remove, identity reuse across teams, duplicate rejection, and orphan cleanup
- [ ] 5.4 Integration-test invite/accept/reject/cancel/expire/duplicate/self/unknown-email paths and single-use acceptance
- [x] 5.5 Integration-test project create/list/update permissions and public project reads
- [x] 5.6 Integration-test task assignment to own, remote, foreign-team, and user-id assignees plus notification ownership
- [ ] 5.7 Migration test: owner backfill, `team_member` removal, assignee clearing, project/board preservation, and zero seeded teams

## 6. AionCore Kaneo proxy

- [x] 6.1 Extend the Kaneo team response types with `role`, `memberCount`, `ownerUserId`, and project count
- [x] 6.2 Add the agent roster response type with `isMine` and optional `localAssistantId`
- [x] 6.3 Add proxy routes for team create/update/delete and roster list/add/remove
- [x] 6.4 Add proxy routes for invitation create/list/cancel and invitee list/accept/reject
- [x] 6.5 Add proxy routes for `team/leave` and agent rename
- [x] 6.6 Require `teamId` on the project list and create proxy and remove the `default_team_id` fallback
- [x] 6.7 Extend the IPC bridge and shared types for the new team, roster, invitation, leave, and rename calls
- [x] 6.8 Add proxy tests covering success, 401/403 mapping, 409 conflicts, and explicit team requirement

## 7. AionCore team runtime projection

- [x] 7.1 Accept a Kaneo team id on `POST /api/teams` and store it as `teams.id`
- [x] 7.2 Verify caller ownership through a Kaneo team port before inserting a local runtime row
- [x] 7.3 Keep local slots limited to the caller's own assistants and reject assistant ids not owned by the caller
- [x] 7.4 Return a leaderless state when the leader slot is removed, and block chat start until a local leader is selected
- [x] 7.5 Add a cleanup endpoint/service that removes an assistant from all local team slots, stops its runs, and clears the leader when needed
- [x] 7.6 Wire the assistant delete route through an `AssistantTeamPort` that calls Kaneo `team/leave` and then the local team cleanup
- [x] 7.7 Map leave failures to a retryable 502/503 and leave the assistant and memberships intact
- [x] 7.8 Add tests for id-based runtime creation, non-owner rejection, leaderless behavior, and fail-closed delete

## 8. AionCore local migration

- [x] 8.1 Add a pre-migration `VACUUM INTO` snapshot named `aionui.db.pre-kaneo-team.<ms>.bak` and fail closed if it cannot be written
- [x] 8.2 Delete `mailbox`, `team_tasks`, and `teams` rows without inserting a replacement team
- [x] 8.3 Verify assistants, assistant rules/skills/avatars, conversations, messages, cron jobs, and provider config remain intact
- [x] 8.4 Add a migration test that asserts the snapshot, the cleared tables, preserved assistants/conversations, and zero teams

## 9. AionUi team section and page

- [x] 9.1 Add a `useTeamDirectory` hook that merges the Kaneo team list (authoritative) with local runtime rows by team id
- [x] 9.2 Remove local-only teams from the merged list and trigger runtime-row cleanup for orphans
- [x] 9.3 Update `TeamSiderSection` to show owner/member badges, owner-only rename/delete/archive actions, and a not-started runtime state
- [x] 9.4 Update `TeamPage` to gate chat, warmup, send, attach, and run controls on owner role plus a materialized local runtime
- [x] 9.5 Add a read-only member-team page showing roster and projects with no chat controls
- [x] 9.6 Render remote roster members with owner name, no leader eligibility, and no local slot
- [x] 9.7 Update `TeamCreateModal` to create the Kaneo team, add selected assistants, then materialize the local runtime, with retryable partial-failure handling
- [x] 9.8 Allow creating an empty Kaneo team with no assistants and show an add-assistant action instead of chat
- [x] 9.9 Send rename, archive, delete, add-agent, and remove-agent actions to Kaneo before updating local state
- [x] 9.10 Show Kaneo-unavailable errors with a retry action and disable management controls

## 10. AionUi invitations

- [x] 10.1 Add renderer API helpers for invite, list pending, cancel, accept, and reject
- [x] 10.2 Add a pending-invitation entry with a count badge to the Team section
- [x] 10.3 Build the invitee acceptance dialog with a required single-assistant picker and a create-assistant path when none exist
- [x] 10.4 Build the reject action and refresh the team list after acceptance or rejection
- [x] 10.5 Add an owner invitation manager to team settings showing invitee email, created time, expiry, and cancel
- [x] 10.6 Show invite failures (unknown email, duplicate, self-invite) with actionable messages

## 11. AionUi Projects and tasks

- [x] 11.1 Limit the project team selector to teams with `role === "owner"`
- [x] 11.2 Add the no-team empty state with a create-team action and disable project creation
- [x] 11.3 Require a team in `ProjectDialog` and remove the `teams[0]`/`defaultTeamId` fallback
- [x] 11.4 Hide or disable project metadata actions for member-role users
- [x] 11.5 Change the assignee picker and task type to agent ids and display assistant names plus owner
- [x] 11.6 Support assigning to remote agents and display the remote owner
- [x] 11.7 Show an explanation when the user is a member of teams but owns none, so project creation stays disabled

## 12. AionUi assistant lifecycle

- [x] 12.1 Surface the team-leave failure from assistant deletion as a retryable error and leave the assistant in place
- [x] 12.2 Sync assistant renames to Kaneo best-effort and show a non-blocking warning on failure
- [x] 12.3 Display the current local assistant name for the caller's own roster entries even when the Kaneo name is stale
- [x] 12.4 Remove the assistant's team slots and stop its team runs after a successful delete
- [x] 12.5 Add tests for delete failure, successful delete, rename sync, and leader removal

## 13. Internationalization

- [x] 13.1 Add team ownership, member/remote member, invitation, empty state, team-required, leave failure, and rename warning texts to `en-US`
- [x] 13.2 Translate the new keys into `zh-CN`
- [x] 13.3 Translate the new keys into the remaining 11 locales
- [x] 13.4 Run `bun run i18n:types` and `node scripts/check-i18n.js`

## 14. Verification

- [x] 14.1 Add renderer unit tests for the team list merge, owner/member gating, invitation dialog, project empty state, and assignee picker
- [x] 14.2 Run `bun run lint:fix`, `bun run format`, and `bunx tsc --noEmit`
- [x] 14.3 Run the Kaneo API test suite and the AionCore tests for the affected crates
- [x] 14.4 Run the full Vitest suite
- [ ] 14.5 Run a packaged smoke test: fresh install has no team, create a team, add two assistants, invite a second user, accept with one assistant, create a project with the owned team, assign a task to a remote assistant, and delete an assistant
- [ ] 14.6 Verify the delete smoke test fails closed when Kaneo is stopped and succeeds after restart
- [x] 14.7 Document the breaking changes, snapshot location, and member/assignee reset in the release notes
