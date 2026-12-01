## ADDED Requirements

### Requirement: Per-user identity link

AionCore SHALL maintain at most one active Kaneo link per AionUi user. The link SHALL be keyed by the authenticated AionUi user id and SHALL store the Kaneo user id, Kaneo username, Kaneo email, link status, and a credential reference. In desktop mode the authenticated identity is the built-in system user; in WebUI mode each authenticated user SHALL have an independent link.

#### Scenario: First desktop link

- **WHEN** the built-in system user opens the Projects page for the first time
- **THEN** AionCore creates a link record for that user and no other user's link is read or modified

#### Scenario: WebUI user isolation

- **WHEN** two WebUI users open Projects in separate sessions
- **THEN** each request resolves its own link and neither user's Kaneo identity or credential is used for the other

### Requirement: Automatic provisioning through the Kaneo administrator

When an AionUi user has no Kaneo link and automatic linking is enabled, AionCore SHALL authenticate to Kaneo with the configured administrator account, create a Kaneo user whose username and email are deterministically derived from the AionUi user id, set a randomly generated password, sign in as that user, create an API key, store the API key encrypted, and discard the generated password. Repeated provisioning for the same AionUi user SHALL reuse the existing Kaneo user instead of creating a duplicate.

#### Scenario: New user provisioned

- **WHEN** an unlinked AionUi user triggers linking and the Kaneo administrator credentials are valid
- **THEN** a Kaneo user is created, an API key is issued, and the link status becomes `linked`

#### Scenario: Existing Kaneo user reused

- **WHEN** a Kaneo user with the deterministic username already exists for this AionUi user
- **THEN** AionCore reuses that user, issues a new API key, and does not fail on a duplicate-user error

#### Scenario: Registration disabled on Kaneo

- **WHEN** public registration is disabled on the Kaneo instance and administrator credentials are valid
- **THEN** automatic provisioning still succeeds because user creation uses the administrator endpoint rather than public sign-up

### Requirement: Personal team provisioning

After a user is linked, AionCore SHALL ensure the Kaneo identity belongs to at least one team so project creation is possible. When the linked Kaneo user belongs to no team, AionCore SHALL create a personal team using that user's own credential and SHALL record the team id on the link. AionCore MUST NOT add the user to another user's team without an explicit invitation.

#### Scenario: Newly provisioned user has no team

- **WHEN** a newly provisioned Kaneo user has no team membership
- **THEN** AionCore creates a personal team owned by that user and project creation targets that team by default

#### Scenario: Existing team membership preserved

- **WHEN** a linked Kaneo user already belongs to one or more teams
- **THEN** AionCore does not create an additional personal team and the UI lets the user choose among accessible teams

### Requirement: Manual link for existing Kaneo accounts

AionCore SHALL allow a user to link an existing Kaneo account by supplying a Kaneo username or email and password. On success it SHALL sign in, create an API key, store the key encrypted, and discard the password. The password MUST NOT be persisted or returned in any response or log.

#### Scenario: Manual link succeeds

- **WHEN** the user submits valid existing Kaneo credentials
- **THEN** the link status becomes `linked` and subsequent project requests are authenticated by the stored API key

#### Scenario: Invalid manual credentials

- **WHEN** the user submits an incorrect password
- **THEN** AionCore returns a non-destructive authentication error, does not create a link, and does not echo the submitted password

### Requirement: Encrypted credential storage

The Kaneo API key issued during linking SHALL be encrypted at rest with the AionCore storage encryption key. API responses, renderer state, logs, and crash reports MUST contain only metadata about the link and MUST NOT contain the API key or the generated password.

#### Scenario: Link metadata response

- **WHEN** the renderer requests the link status for a linked user
- **THEN** the response contains the Kaneo user id and display metadata but no key material

#### Scenario: Database inspection

- **WHEN** the AionCore database is inspected without the encryption key
- **THEN** the stored Kaneo credential is ciphertext and no plaintext API key is present

### Requirement: Automatic re-link on authentication failure

When a proxied Kaneo request returns HTTP 401 or 403, AionCore SHALL attempt exactly one automatic re-link for the current user, rotate the stored API key, and retry the original request once. If re-linking fails, the link status SHALL become `needs_reauth` and the user SHALL receive an actionable error.

#### Scenario: Revoked API key

- **WHEN** a stored Kaneo API key has been revoked and the next project request returns 401
- **THEN** AionCore re-links the user, stores a new key, retries the request, and the user sees the successful result without an error dialog

#### Scenario: Administrator credentials invalid

- **WHEN** a request returns 401 and automatic re-linking also fails because the administrator credentials are rejected
- **THEN** the link status becomes `needs_reauth` and the error tells the user to fix the Kaneo administrator configuration or link manually

### Requirement: Link status contract

AionCore SHALL expose a link status endpoint that returns one of `unlinked`, `linked`, `needs_reauth`, or `error`, together with safe profile fields and the last error code. It SHALL expose link, unlink, and manual-link operations. Unlinking SHALL revoke or delete the Kaneo API key and remove the local link record without deleting Kaneo tasks or projects.

#### Scenario: Unlinked status

- **WHEN** no link exists for the current user
- **THEN** the status endpoint returns `unlinked` and no credential reference

#### Scenario: Unlink

- **WHEN** the user unlinks a linked account
- **THEN** the stored API key is revoked or deleted, the local link record is removed, and Kaneo project data remains intact

### Requirement: Administrator credential safety

The Kaneo administrator username and password SHALL be supplied through AionCore configuration or environment variables, SHALL never be returned to a renderer, and SHALL never be written to logs. When the built-in default administrator password is still in use, the system SHALL expose a visible warning and SHALL recommend changing it.

#### Scenario: Default administrator password

- **WHEN** automatic linking succeeds with Kaneo's built-in default administrator password
- **THEN** the link status includes a non-blocking security warning recommending a password change

#### Scenario: Missing administrator configuration

- **WHEN** automatic linking is required but no administrator credentials are configured
- **THEN** the status becomes `error` with the `admin_not_configured` code and manual linking remains available

### Requirement: Link attempt rate limiting

AionCore SHALL rate-limit manual link attempts per AionUi user and per client address. When the limit is exceeded it SHALL return HTTP 429 with a retry delay and SHALL NOT attempt further Kaneo authentication until the delay elapses.

#### Scenario: Repeated wrong passwords

- **WHEN** a user submits incorrect Kaneo credentials repeatedly beyond the configured limit
- **THEN** further attempts return 429 with `Retry-After` and the account is not locked out on the Kaneo side
