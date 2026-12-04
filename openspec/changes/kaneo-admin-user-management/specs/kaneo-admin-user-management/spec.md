## ADDED Requirements

### Requirement: Session identity exposes the Kaneo system role

The AionCore Kaneo session identity SHALL include the signed-in account's system role, using the values `admin` and `user` from the Kaneo user record.

#### Scenario: Administrator signs in
- **WHEN** a user whose Kaneo role is `admin` signs in
- **THEN** the login response and session probe report `system_role: "admin"`

#### Scenario: Ordinary user signs in
- **WHEN** a user whose Kaneo role is `user` signs in
- **THEN** the login response and session probe report `system_role: "user"`

#### Scenario: Existing session without a stored role
- **WHEN** a session created before this change is probed
- **THEN** the client treats it as non-administrator until the user signs in again

### Requirement: User management APIs are administrator-only

AionCore SHALL expose Kaneo user management through authenticated routes and MUST reject callers whose stored system role is not `admin` with HTTP 403.

#### Scenario: Administrator lists users
- **WHEN** an administrator requests `GET /api/kaneo/admin/users`
- **THEN** AionCore returns the Kaneo user list and never exposes password material

#### Scenario: Ordinary user calls an admin route
- **WHEN** a non-administrator requests any `/api/kaneo/admin/users` route
- **THEN** AionCore returns HTTP 403 without calling Kaneo

#### Scenario: No Kaneo session
- **WHEN** an unauthenticated or unlinked caller requests an admin route
- **THEN** AionCore returns the existing link-required error

#### Scenario: Upstream rejects an operation
- **WHEN** Kaneo returns 403 or a conflict error for an admin operation
- **THEN** AionCore maps the status and message without converting it to a generic server error

### Requirement: Administrators can create ordinary users

The client SHALL let an administrator create a Kaneo user with a username, display name, optional email, password, and optional system role, defaulting to `user`.

#### Scenario: Create an ordinary user
- **WHEN** an administrator submits a unique username, display name, and a password of at least 8 characters
- **THEN** the user is created with role `user` and the list refreshes

#### Scenario: Duplicate or invalid username
- **WHEN** the submitted username is taken or contains unsupported characters
- **THEN** the page shows the backend validation message and keeps the form open

#### Scenario: Short password
- **WHEN** the submitted password is shorter than 8 characters
- **THEN** creation is rejected with an actionable message

#### Scenario: Created user can sign in
- **WHEN** the administrator-created user opens the login page and submits the same username and password
- **THEN** sign-in succeeds and the ordinary user does not see user management

### Requirement: Administrators can update user profile and status

The client SHALL let an administrator change a user's display name, system role, and disabled status.

#### Scenario: Promote a user
- **WHEN** an administrator changes a user's role from `user` to `admin`
- **THEN** the updated role is persisted and shown in the list

#### Scenario: Disable a user
- **WHEN** an administrator marks a user as disabled
- **THEN** the user's subsequent sign-in is rejected by Kaneo

#### Scenario: Built-in administrator protection
- **WHEN** an administrator attempts to demote or disable the built-in `admin` account
- **THEN** the page surfaces the rejection and leaves the account unchanged

### Requirement: Administrators can reset passwords and delete users

The client SHALL let an administrator reset a user's password and delete a user who is neither an administrator nor a team owner.

#### Scenario: Reset password
- **WHEN** an administrator submits a new password of at least 8 characters
- **THEN** the password is replaced and the user can sign in with the new password

#### Scenario: Delete an ordinary user
- **WHEN** an administrator confirms deletion of a user without owned teams
- **THEN** the user is removed and disappears from the list

#### Scenario: Delete is blocked
- **WHEN** the target is an administrator or owns a team
- **THEN** the page shows the backend reason and keeps the user

### Requirement: User management UI is restricted to administrators

The renderer SHALL show the user management navigation entry and page only when the signed-in identity has `system_role: "admin"`.

#### Scenario: Administrator sees the entry
- **WHEN** an administrator signs in
- **THEN** the sidebar shows `User management` and the route loads the list

#### Scenario: Ordinary user sees no entry
- **WHEN** an ordinary user signs in
- **THEN** the sidebar omits `User management` and direct navigation is denied with a non-admin state

#### Scenario: Role changes after login
- **WHEN** the signed-in role is no longer admin on the next session probe
- **THEN** the entry and page are hidden

### Requirement: User management page exposes account state

The page SHALL show a searchable list containing username, display name, email, role, disabled status, and creation time, with loading, empty, and error states.

#### Scenario: Search users
- **WHEN** the administrator types into the search field
- **THEN** the list filters by username, display name, or email

#### Scenario: Empty instance
- **WHEN** only the built-in administrator exists
- **THEN** the list still renders that account and the create action remains available

#### Scenario: Load failure
- **WHEN** the user list cannot be loaded
- **THEN** the page shows the backend message and a retry action

### Requirement: Passwords are handled transiently

The client MUST send passwords only in create and reset requests and MUST NOT persist or redisplay them after submission.

#### Scenario: Create form closes
- **WHEN** a user is created successfully
- **THEN** the password field is cleared and no password appears in the list or logs

#### Scenario: Reset dialog closes
- **WHEN** a password reset succeeds or is cancelled
- **THEN** the password fields are cleared
