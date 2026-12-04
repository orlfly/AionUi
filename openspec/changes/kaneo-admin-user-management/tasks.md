## 1. AionCore session role

- [ ] 1.1 Add migration `048_kaneo_session_system_role.sql` with `ALTER TABLE kaneo_sessions ADD COLUMN system_role TEXT NOT NULL DEFAULT 'user'`
- [ ] 1.2 Extend `KaneoSessionRecord` and `KaneoSessionStore` save/load with `system_role`
- [ ] 1.3 Parse `role` from the Kaneo `get-session` profile during login, defaulting to `user` when absent or unknown
- [ ] 1.4 Add `system_role` to `KaneoIdentity` and return it from login and `GET /api/auth/kaneo/session`
- [ ] 1.5 Treat pre-migration sessions with the default `user` role and document the re-login requirement

## 2. AionCore admin user proxy

- [ ] 2.1 Add API types for the admin user list row, create request, update request, reset-password request, and delete result
- [ ] 2.2 Add service methods for list, create, update, reset password, and delete using the caller's stored Kaneo session cookie
- [ ] 2.3 Add an admin guard that reads `system_role` and returns 403 before any upstream call for non-administrators
- [ ] 2.4 Register `GET/POST /api/kaneo/admin/users`, `PATCH/DELETE /api/kaneo/admin/users/{id}`, and `POST /api/kaneo/admin/users/{id}/password`
- [ ] 2.5 Map upstream 400, 403, 404, and 409 responses to matching AionCore errors and preserve the backend message
- [ ] 2.6 Ensure list and mutation responses never include password or session material

## 3. AionCore tests

- [ ] 3.1 Test that login and session probe return `system_role` for admin and ordinary users
- [ ] 3.2 Test that a non-admin stored role receives 403 without an upstream request
- [ ] 3.3 Test list, create, update, reset-password, and delete proxy success paths
- [ ] 3.4 Test upstream 403 and 409 mapping, including built-in-admin and team-owner rejection messages
- [ ] 3.5 Test that an unlinked or expired Kaneo session returns the existing link-required error

## 4. Shared client contract

- [ ] 4.1 Add `KaneoAdminUser` and admin request/result types under `packages/desktop/src/common/types`
- [ ] 4.2 Extend `KaneoIdentity` in shared types with `system_role`
- [ ] 4.3 Add IPC bridge methods for list, create, update, reset password, and delete
- [ ] 4.4 Add a renderer API module that maps HTTP errors through the existing `kaneoErrorMessage` helper

## 5. Renderer data and gating

- [ ] 5.1 Add a `useKaneoAdminUsers` SWR hook with refresh and retry
- [ ] 5.2 Expose `system_role` through the existing Kaneo session/auth context used by the layout
- [ ] 5.3 Add `/settings/users` to the router behind an admin-only guard
- [ ] 5.4 Add a `User management` built-in Settings tab visible only when `system_role === "admin"`
- [ ] 5.5 Render a non-admin state when an ordinary user navigates to `/settings/users` directly

## 6. User management page

- [ ] 6.1 Build a searchable table with username, display name, email, role, status, and creation time
- [ ] 6.2 Add loading, empty, and retryable error states
- [ ] 6.3 Build the create-user modal with username, name, email, password, and role defaulting to `user`
- [ ] 6.4 Enforce the 8-character minimum before submit and show backend validation messages inline
- [ ] 6.5 Build the edit-user modal for name, role, and disabled status
- [ ] 6.6 Disable demote, disable, and delete actions for the built-in administrator and show the backend reason if attempted
- [ ] 6.7 Build the reset-password modal with confirmation and clear both fields after success or cancel
- [ ] 6.8 Build the delete confirmation and surface the team-ownership conflict without removing the row
- [ ] 6.9 Refresh the list after every successful mutation and show success feedback

## 7. Login of created users

- [ ] 7.1 Verify the create form does not trim or alter the password beyond validation
- [ ] 7.2 Add an integration test that creates an ordinary user through the admin API and signs in with the same credentials
- [ ] 7.3 Verify the created ordinary user's session reports `system_role: "user"` and the settings entry stays hidden

## 8. Internationalization

- [ ] 8.1 Add user management page, form, table, action, confirmation, and error texts to `en-US`
- [ ] 8.2 Translate the same keys into `zh-CN` and the remaining 11 locales
- [ ] 8.3 Run `bun run i18n:types` and `node scripts/check-i18n.js`

## 9. Renderer tests

- [ ] 9.1 Test that the Settings tab is rendered for admins and omitted for ordinary users
- [ ] 9.2 Test the direct-route guard for ordinary users
- [ ] 9.3 Test list rendering, search filtering, and load-error retry
- [ ] 9.4 Test create, edit, reset-password, delete, and conflict handling with mocked IPC responses
- [ ] 9.5 Test that password fields are cleared after success and cancel

## 10. Verification and release

- [ ] 10.1 Run `bun run lint:fix`, `bun run format`, and `bunx tsc --noEmit`
- [ ] 10.2 Run the AionCore tests for `aionui-kaneo`, `aionui-db`, and the affected crates
- [ ] 10.3 Run the focused Vitest suites for the new page, gating, and forms
- [ ] 10.4 Run the Kaneo HTTP integration test for admin create and ordinary-user login
- [ ] 10.5 Rebuild the bundled AionCore binary and the Kaneo runtime, then rebuild the Linux deb
- [ ] 10.6 Verify in the packaged app that an admin sees the page, creates a user, and that user signs in without seeing it
- [ ] 10.7 Add release notes covering the additive session column and the one-time re-login for administrators
