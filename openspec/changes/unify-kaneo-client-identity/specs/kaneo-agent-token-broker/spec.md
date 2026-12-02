## ADDED Requirements

### Requirement: Short-lived project-scoped token issuance

AionCore SHALL issue a signed Kaneo access token for each assistant runtime that calls Kaneo. The token SHALL be scoped to one AionUi user, one Kaneo project, and one agent role, and SHALL expire within a short bounded lifetime.

#### Scenario: Start a project-bound assistant

- **WHEN** a conversation starts from an assistant bound to project `P` and role `coding`
- **THEN** AionCore issues a token whose claims bind the signed-in Kaneo user, project `P`, role `coding`, and an expiration of at most 15 minutes

#### Scenario: No project binding

- **WHEN** a runtime requests a token without a project binding
- **THEN** AionCore rejects the request and no Kaneo token is minted

#### Scenario: Human role rejected

- **WHEN** a token request carries the reserved `human` role
- **THEN** AionCore rejects it with a validation error

### Requirement: Kaneo-side token validation

The vendored Kaneo API SHALL accept an AionCore-signed token as its bearer credential and SHALL establish the same user and project scope that an API key previously provided. It SHALL reject tokens with an invalid signature, wrong issuer or audience, expired lifetime, or unsupported scope.

#### Scenario: Valid agent token

- **WHEN** the Kaneo MCP sends `Authorization: Bearer <AionCore token>` for project `P`
- **THEN** Kaneo authenticates the mapped user and restricts task, label, comment, and search operations to project `P`

#### Scenario: Cross-project request

- **WHEN** a token scoped to project `P` requests a task from project `Q`
- **THEN** Kaneo returns 403 without reading or mutating project `Q`

#### Scenario: Expired token

- **WHEN** an agent token's expiration has passed
- **THEN** Kaneo returns 401 and the agent runtime attempts one refresh

#### Scenario: Forged token

- **WHEN** a token signature, issuer, or audience does not match the configured AionCore values
- **THEN** Kaneo returns 401 and does not create a session

### Requirement: Agent token refresh

AionCore SHALL expose a refresh operation for agent runtimes that exchanges a valid opaque refresh credential for a new short-lived access token. Refresh credentials SHALL be rotated on use and SHALL be bound to the same user, project, role, and AionCore session.

#### Scenario: Refresh before expiry

- **WHEN** the agent runtime presents a valid refresh credential
- **THEN** AionCore returns a new access token and a rotated refresh credential with the same scope

#### Scenario: Refresh after logout

- **WHEN** the user logs out or the AionCore session is revoked
- **THEN** subsequent refresh attempts fail with `401` and no new token is issued

#### Scenario: Refresh replay

- **WHEN** an already-rotated refresh credential is presented again
- **THEN** AionCore rejects it and revokes the token family

### Requirement: Token revocation and expiry bound

AionCore SHALL revoke all outstanding agent tokens and refresh credentials for a session when the user logs out, the AionCore session is revoked, or the user changes. Access tokens SHALL remain usable no longer than their short TTL after revocation.

#### Scenario: Logout revocation

- **WHEN** the user logs out
- **THEN** refresh credentials are deleted immediately and no new access token can be minted for that session

#### Scenario: Session generation change

- **WHEN** the AionCore session generation changes
- **THEN** previously issued refresh credentials are invalid and access tokens are rejected by AionCore refresh and introspection paths

### Requirement: Token isolation

Agent tokens, refresh credentials, and signing secrets MUST NOT be returned to the renderer, stored in assistant records, written to prompts, or logged. The MCP process SHALL receive them only through its spawn environment or a local refresh channel.

#### Scenario: Renderer inspection

- **WHEN** the renderer loads an assistant or conversation
- **THEN** no access token, refresh credential, or signing secret is present in the payload

#### Scenario: Log redaction

- **WHEN** an agent token or refresh credential appears in captured service output
- **THEN** it is replaced by a redaction marker before the log is exposed

### Requirement: API-key retirement

The Kaneo API SHALL NOT expose API-key creation, listing, deletion, or validation endpoints, and the Kaneo MCP SHALL NOT require an API key. API keys issued by earlier versions SHALL be rejected.

#### Scenario: Removed endpoint

- **WHEN** a client calls a Kaneo API-key management route
- **THEN** the route returns 404 or 405 and no key is created or returned

#### Scenario: Legacy key rejected

- **WHEN** a client presents a previously issued Kaneo API key
- **THEN** Kaneo returns 401 and records no authenticated user

#### Scenario: MCP without key

- **WHEN** the Kaneo MCP starts for a signed-in assistant
- **THEN** it authenticates with the AionCore access token and does not require `KANEO_API_KEY`
