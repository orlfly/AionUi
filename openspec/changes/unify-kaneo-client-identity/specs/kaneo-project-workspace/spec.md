## MODIFIED Requirements

### Requirement: Connection and link gating

The Projects surface SHALL be gated by login and local service state, not by a user-managed Kaneo link. When no valid session exists, the renderer SHALL redirect to the login screen. When the local service is unavailable, the Projects workspace SHALL render a service panel that offers Retry and diagnostics but MUST NOT offer API URL, API key, administrator, link, re-link, or unlink controls. It MUST NOT render a blank page, an infinite spinner, or a raw upstream error.

#### Scenario: Unauthenticated access

- **WHEN** the user opens a Projects route without a valid session
- **THEN** the renderer redirects to the login screen and preserves the requested route for post-login navigation

#### Scenario: Local service unavailable

- **WHEN** the user is signed in to local mode but the local API has stopped
- **THEN** the Projects workspace shows a service-unavailable panel with Retry and diagnostics actions and no connection credential fields

#### Scenario: Expired session during use

- **WHEN** a Projects request returns `KANEO_NEEDS_LOGIN`
- **THEN** the renderer clears cached project data and redirects to the login screen with the service selection pre-filled

#### Scenario: External service unavailable

- **WHEN** an external Kaneo API is unreachable
- **THEN** the Projects workspace shows a retryable service-unavailable state without exposing an editable API address
