## Why

Kaneo accounts are now the only accounts for the client, but there is no in-client way to create or manage them. Administrators must use the CLI or external tools, and ordinary users cannot be onboarded from AionUi. The client needs an administrator-only user management surface so a system administrator can create accounts that can immediately sign in.

## What Changes

- Expose the signed-in Kaneo account's system role (`admin` or `user`) through the AionCore session identity.
- Add administrator-only AionCore proxy routes for Kaneo user management:
  - list users
  - create a user with username, display name, optional email, password, and role
  - update display name, role, and disabled state
  - reset a user's password
  - delete a non-administrator user
- Gate every proxy route on the caller's Kaneo system role and propagate upstream `403` responses instead of proxying them as server errors.
- Add a `User management` page and sidebar entry that render only for administrators.
- Show a searchable user list with username, display name, email, role, status, and creation time.
- Provide create, edit, reset-password, and delete flows with explicit confirmations.
- Keep team membership out of this page: teams are assistant-based and managed by team owners.
- Reject direct navigation to the page and direct API calls for non-administrators.
- Verify that a user created through the page can sign in with the new credentials through the existing login page.

## Capabilities

### New Capabilities

- `kaneo-admin-user-management`: administrator-only account administration in the client, including role exposure, protected proxy routes, the user management UI, and login of newly created users.

### Modified Capabilities

<!-- No existing main-spec capability changes: account linking and identity specs are still inside unarchived changes. -->

## Impact

- AionCore: `crates/aionui-kaneo` session identity, service, routes, and API types; new admin authorization checks and error mapping.
- AionUi shared layer: IPC bridge and Kaneo user types.
- AionUi renderer: new user management page, router entry, sidebar visibility, admin guard, dialogs, and i18n keys in all supported locales.
- Tests: AionCore route and authorization tests, renderer visibility and CRUD tests, and a login smoke test for a created ordinary user.
- No database migration and no change to Kaneo's existing admin API contract.
