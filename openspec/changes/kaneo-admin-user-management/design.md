## Context

Kaneo is the account authority for AionUi. The vendor API already exposes a complete instance-admin user API under `/api/admin/users`, and it already rejects non-administrators. AionCore only proxies team, project, and task operations, and its Kaneo identity stores the user id, username, and email but not the system role. The renderer therefore has no trustworthy way to decide whether to show user administration.

## Goals / Non-Goals

**Goals:**

- Make the Kaneo system role available to the renderer after sign-in.
- Proxy user list, create, update, reset-password, and delete through AionCore with server-side administrator checks.
- Add an administrator-only user management page under Settings.
- Allow a user created through that page to sign in with the new credentials.
- Keep the existing security model: the Kaneo cookie never leaves AionCore.

**Non-Goals:**

- Team membership management. Teams are assistant-based and owned by their creators.
- Bulk import, invitations, email verification, SSO, or password policy beyond Kaneo's 8-character minimum.
- Deleting or demoting the built-in administrator.
- Audit logging, sessions-per-user, or forced sign-out after password reset.
- Changing Kaneo's admin API shape.

## Decisions

### Kaneo `user.role` is the only admin authority

The role is read from the Kaneo `get-session` profile (`admin` or `user`) at sign-in and stored as `system_role` on the AionCore Kaneo session record. Team roles such as `owner` and `member` are unrelated and MUST NOT unlock this page.

Alternative considered: treat the built-in `admin` username as the only administrator. Rejected because Kaneo supports promoting other users to `admin`, and the admin API already enforces the database role.

### Persist the role in the session store

Add an additive `system_role` column to `kaneo_sessions` with default `user`. Existing sessions remain non-administrator until re-login. This avoids an upstream call on every session probe and keeps the page gate stable offline.

Alternative considered: call `/api/auth/get-session` on every probe. Rejected because it adds latency and fails when Kaneo is temporarily unavailable, even though the AionCore session remains valid.

### Server-side gate before the upstream call

AionCore reads the stored `system_role` before proxying any admin route and returns 403 for non-administrators without contacting Kaneo. The user's own Kaneo cookie is used for the upstream request, so Kaneo performs the final authorization check as well. Upstream 403 and 409 responses are mapped to the same status and message instead of becoming a generic 500.

Alternative considered: rely only on upstream 403. Rejected because it would make every non-admin attempt reach Kaneo and would produce a less clear client error.

### UI lives at `/settings/users` as an admin-only Settings tab

The page is added as a built-in Settings tab and rendered only when the session role is `admin`. The route guard renders a non-admin state if an ordinary user navigates directly. This keeps administration out of the chat-first sidebar while still being discoverable.

Alternative considered: a top-level sidebar item. Rejected because account administration is infrequent and belongs with system configuration.

### Use the existing Unauthenticated Kaneo cookie, not the admin service account

The proxy uses the caller's stored Kaneo session cookie. The AionCore `KaneoConfig` admin credentials remain for bootstrap and local recovery only. This preserves per-caller attribution in Kaneo and avoids silently granting every AionCore caller the built-in administrator identity.

### Forms mirror the Kaneo contract

Create collects username, display name, optional email, password, and role (default `user`). Edit collects display name, role, and disabled state. Reset collects a new password with a confirmation. Delete requires explicit confirmation and surfaces backend conflicts for team owners. The built-in administrator and the current user's destructive actions are disabled in the UI as a second layer, while the backend remains authoritative.

## Risks / Trade-offs

- **Role promotion requires re-login for the new admin** → the page shows that a role change takes effect on next sign-in; login refreshes the stored role.
- **Stale role after demotion while signed in** → every admin operation still passes through the upstream 403 check, so the UI gate is convenience, not the security boundary.
- **Password material in renderer state** → password fields are local component state, cleared on success, cancel, and close, and never included in logs or list responses.
- **Built-in administrator lockout** → Kaneo already blocks demoting, disabling, and deleting the built-in administrator; the UI disables those actions for the same account.
- **Deleting a team owner would cascade** → Kaneo returns a conflict; the page shows the ownership-transfer message and keeps the user.
- **Migration of existing sessions** → the additive column defaults to `user`, so administrators must sign in once after upgrading; this is recorded in release notes.

## Migration Plan

1. Add migration `048_kaneo_session_system_role.sql` with `ALTER TABLE kaneo_sessions ADD COLUMN system_role TEXT NOT NULL DEFAULT 'user'`.
2. Extend session save/load and identity serialization.
3. On sign-in, write the profile role. On session probe, return the stored role.
4. After deployment, an administrator signs out and back in once to unlock the page.
5. Rollback: the extra column is harmless if the feature is reverted; no data migration is required.

## Open Questions

- None blocking. The initial scope assumes role changes apply on next sign-in rather than forcing an immediate session refresh.
