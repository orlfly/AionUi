## MODIFIED Requirements

### Requirement: Authenticated proxy boundary

AionCore SHALL expose the Kaneo project-management surface under `/api/kaneo/*` and SHALL be the only component that calls the Kaneo API for the signed-in user. Every request SHALL resolve the Kaneo base URL and session credential from the authenticated AionCore session; client-supplied base URLs, user ids, or credentials MUST be ignored or rejected. The proxy SHALL expose an explicit allowlist of project-management operations rather than a wildcard path passthrough.

#### Scenario: Allowed request

- **WHEN** a signed-in user requests `GET /api/kaneo/projects`
- **THEN** AionCore forwards the request to the session's Kaneo base URL with the stored session credential and returns normalized JSON

#### Scenario: Unauthenticated request

- **WHEN** a request has no valid AionCore session
- **THEN** AionCore returns `401` before contacting Kaneo

#### Scenario: Expired Kaneo session

- **WHEN** the stored Kaneo session is rejected upstream
- **THEN** AionCore returns `KANEO_NEEDS_LOGIN` without exposing the upstream response body

#### Scenario: Client-supplied credential rejected

- **WHEN** a request body or query contains a Kaneo base URL, API key, or user id
- **THEN** AionCore ignores that value and uses only the authenticated session

### Requirement: Error and conflict mapping

The proxy SHALL map upstream failures to structured AionCore errors with stable codes: authentication failures to `KANEO_NEEDS_LOGIN`, missing resources to `KANEO_NOT_FOUND`, validation failures to `KANEO_INVALID`, permission failures to `KANEO_FORBIDDEN`, conflicts to `KANEO_CONFLICT`, rate limits to `KANEO_RATE_LIMITED`, and network failures to `KANEO_UNAVAILABLE`. Error payloads MUST NOT include session cookies, agent tokens, passwords, or raw upstream response bodies that contain credentials.

#### Scenario: Upstream unauthorized

- **WHEN** Kaneo returns 401 for a proxied request because the session expired or was revoked
- **THEN** AionCore returns `KANEO_NEEDS_LOGIN` and the renderer routes to the login screen

#### Scenario: Conflict

- **WHEN** a task update conflicts with a concurrent change
- **THEN** AionCore returns `KANEO_CONFLICT` and the renderer refreshes the task before retrying

#### Scenario: Network failure

- **WHEN** the Kaneo API is unreachable
- **THEN** AionCore returns `KANEO_UNAVAILABLE` with a retryable flag and does not expose internal network details

#### Scenario: Forbidden

- **WHEN** the signed-in Kaneo user lacks permission for an operation
- **THEN** AionCore returns `KANEO_FORBIDDEN` and the renderer disables the corresponding mutation
