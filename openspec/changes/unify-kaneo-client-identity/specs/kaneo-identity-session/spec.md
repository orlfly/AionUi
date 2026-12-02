## ADDED Requirements

### Requirement: Startup authentication gate

AionUi SHALL require a successful Kaneo login before rendering any authenticated application surface, including conversations, assistants, Projects, settings, and scheduled tasks. The renderer MUST NOT fall back to a local `system_default_user` identity in desktop mode.

#### Scenario: Cold start without a session

- **WHEN** the application starts with no valid AionCore session
- **THEN** the login screen is shown and no authenticated route or navigation is rendered

#### Scenario: Cold start with a valid session

- **WHEN** the application starts with a valid AionCore session cookie
- **THEN** the requested route renders without showing the login screen

#### Scenario: Stale local identity

- **WHEN** a desktop installation previously used the local default identity and starts after this change
- **THEN** the login screen is shown and the local identity cannot be selected or restored

### Requirement: Service selection on login

The login screen SHALL let the user choose between a local Kaneo service and an external Kaneo service. Local mode SHALL start the bundled service and hide the API address field. External mode SHALL require a valid HTTP or HTTPS base URL.

#### Scenario: Local service selected

- **WHEN** the user selects local mode
- **THEN** the client starts the bundled API and PostgreSQL runtime, shows its readiness state, and enables the credentials form only after the API is healthy

#### Scenario: External service selected

- **WHEN** the user selects external mode and enters a valid base URL
- **THEN** the credentials form is enabled and the client does not spawn a local API process

#### Scenario: Invalid external address

- **WHEN** the user enters a malformed or non-HTTP base URL
- **THEN** the form shows a validation error and does not submit credentials

#### Scenario: Local startup failure

- **WHEN** the bundled service fails to start
- **THEN** the login screen shows the service error, offers Retry and diagnostics, and keeps external mode available

### Requirement: Kaneo credential authentication

AionCore SHALL authenticate the submitted username or email and password against the selected Kaneo instance and SHALL create an AionCore session only after Kaneo accepts the credentials. AionCore MUST NOT persist the submitted password.

#### Scenario: Valid credentials

- **WHEN** the user submits valid Kaneo credentials
- **THEN** AionCore stores the resulting Kaneo session encrypted, creates the mapped AionUi user, sets the AionCore access and refresh cookies, and returns the user profile

#### Scenario: Invalid credentials

- **WHEN** Kaneo rejects the credentials
- **THEN** the login screen shows a generic invalid-credentials error and no AionCore session is created

#### Scenario: Unreachable service

- **WHEN** the selected Kaneo instance cannot be reached
- **THEN** the login screen reports a service-unavailable error without creating a session

#### Scenario: Password not persisted

- **WHEN** authentication succeeds
- **THEN** no log, API response, database row, or renderer store contains the submitted password

### Requirement: Kaneo-to-AionUi user mapping

AionCore SHALL map each authenticated Kaneo identity to exactly one AionUi user, keyed by the normalized Kaneo base URL and Kaneo user id. The mapped user SHALL be the identity used for all user-scoped data and API authorization.

#### Scenario: First login

- **WHEN** a Kaneo user signs in for the first time
- **THEN** AionCore creates an AionUi user whose profile records the Kaneo user id, username, email, and base URL, and returns the mapped user id

#### Scenario: Repeated login

- **WHEN** the same Kaneo user signs in again
- **THEN** AionCore reuses the existing AionUi user id and updates the stored profile metadata

#### Scenario: Distinct users

- **WHEN** two Kaneo users sign in
- **THEN** each receives a distinct AionUi user id and neither can read the other's conversations, assistants, or projects

#### Scenario: Same username on different services

- **WHEN** two Kaneo instances both return a user named `admin`
- **THEN** AionCore treats them as separate identities because the normalized base URL differs

### Requirement: Encrypted session credential storage

AionCore SHALL store the Kaneo session credential encrypted at rest and SHALL use it only for server-side requests to the selected Kaneo instance. The credential MUST NOT be returned to the renderer, logs, crash reports, or assistant prompts.

#### Scenario: Stored session

- **WHEN** login succeeds
- **THEN** the Kaneo session cookie is stored as ciphertext bound to the AionUi user id and base URL

#### Scenario: Renderer inspection

- **WHEN** the renderer requests the current session or user profile
- **THEN** the response contains only safe profile and status fields and no cookie or token material

#### Scenario: Restart

- **WHEN** AionUi restarts while the AionCore session is still valid
- **THEN** the stored Kaneo session is reused without asking for the password again

### Requirement: Session loss and logout

AionCore SHALL return a stable `KANEO_NEEDS_LOGIN` condition when the stored Kaneo session expires or is rejected. Logout SHALL clear the AionCore session and the stored Kaneo session.

#### Scenario: Expired Kaneo session

- **WHEN** any proxied Kaneo request returns 401 or 403 because the session expired
- **THEN** AionCore returns `KANEO_NEEDS_LOGIN` and the renderer returns to the login screen with the previous service selection pre-filled

#### Scenario: Explicit logout

- **WHEN** the user logs out
- **THEN** AionCore clears the access and refresh cookies, deletes the stored Kaneo session, and revokes outstanding agent tokens for that session

#### Scenario: Local service stopped

- **WHEN** the local Kaneo service stops while the user is signed in
- **THEN** the renderer shows the service-unavailable state and does not treat the AionCore session as valid for project operations

### Requirement: Legacy local data reset

The upgrade to this identity model SHALL perform a one-time destructive reset of data owned by the retired local account model: assistant records, Kaneo contexts, credential records, and API-key records. Conversation records and files SHALL NOT be deleted by this migration, but they MUST NOT be automatically reassigned to a Kaneo user.

#### Scenario: Upgrade from local identity

- **WHEN** an installation with local-account data starts after this change
- **THEN** assistant records, Kaneo contexts, credential records, and API-key records are removed before the login screen is shown

#### Scenario: Conversation preservation

- **WHEN** the reset completes
- **THEN** existing conversation rows and files remain present but are not attached to any Kaneo user's list

#### Scenario: Idempotence

- **WHEN** the application restarts after the reset
- **THEN** no additional deletion runs and no recreated assistant or credential data appears

### Requirement: WebUI session parity

WebUI SHALL use the same Kaneo login and session model as desktop. Each browser session SHALL authenticate independently and SHALL NOT inherit another browser's Kaneo identity.

#### Scenario: Two WebUI sessions

- **WHEN** two browsers sign in with different Kaneo accounts
- **THEN** each browser receives its own AionCore session and user-scoped data

#### Scenario: WebUI without local service

- **WHEN** AionUi runs in WebUI mode
- **THEN** the login screen offers only external service mode and does not attempt to spawn a local API process

### Requirement: First-run local account creation

When local mode reports that the Kaneo instance has no users, the login screen SHALL offer a local account creation form. AionCore SHALL create the first Kaneo user through the instance's initial sign-up path and then establish the normal AionCore session. The created account SHALL become the local instance administrator.

#### Scenario: Empty local instance

- **WHEN** local mode reports `hasUsers: false`
- **THEN** the login screen offers account creation instead of credential login

#### Scenario: First account created

- **WHEN** the user submits a valid username, email, and password for an empty local instance
- **THEN** Kaneo creates the first administrator, AionCore maps and signs in the user, and the main UI opens

#### Scenario: Existing users

- **WHEN** local mode reports `hasUsers: true`
- **THEN** the login screen offers credential login only and does not expose public sign-up
