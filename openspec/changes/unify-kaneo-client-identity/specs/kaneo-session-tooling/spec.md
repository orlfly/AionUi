## MODIFIED Requirements

### Requirement: Session-level Kaneo MCP injection

When a conversation is created from a Kaneo assistant bound to a project, the session configuration SHALL include a session MCP server entry for the official Kaneo MCP (stdio), resolved without requiring global installation, and SHALL supply a short-lived project-scoped access token plus the AionCore refresh channel. The configuration MUST NOT contain a Kaneo API key or a user-supplied Kaneo base URL.

#### Scenario: Session started with a valid login session

- **WHEN** the user starts a conversation from a project-bound Kaneo assistant while signed in
- **THEN** the session's MCP set includes the kaneo server, the spawn environment contains a short-lived access token and refresh endpoint, and claim/status/comment/VCS tools are callable

#### Scenario: MCP server fails to resolve

- **WHEN** the kaneo-mcp binary or npx resolution fails at session start
- **THEN** the session is still created, a visible warning explains that Kaneo tools are unavailable, and the adapted skill instructions remain as fallback

#### Scenario: Token refresh

- **WHEN** the MCP process receives a 401 because its access token expired
- **THEN** it refreshes through the AionCore refresh endpoint, replaces the in-memory token, and retries the request once

#### Scenario: Session ends

- **WHEN** the conversation is deleted or the user logs out
- **THEN** outstanding refresh credentials for that session are revoked and the MCP process is stopped

### Requirement: Skill content adaptation

At import time, Kaneo SKILL.md content SHALL be adapted before staging: a precedence note SHALL be prepended stating that Kaneo MCP tools take precedence over curl-based instructions when available, and that authentication is provided by the host through a short-lived token rather than `KANEO_API_KEY`. The upstream Kaneo files are not modified.

#### Scenario: Adapted import

- **WHEN** a Kaneo skill containing curl instructions is imported
- **THEN** the installed SKILL.md begins with the precedence note, followed by the original content

#### Scenario: Legacy key reference

- **WHEN** an imported skill references `KANEO_API_KEY`
- **THEN** the adaptation replaces the reference with host-managed authentication guidance

### Requirement: Config contexts and Guide filtering

Kaneo contexts SHALL be stored as a list (`kaneo.contexts`) with an `activeContextId` pointer, scoped to the signed-in AionUi user. A context SHALL identify only the project, role, instance label, and workspace; it MUST NOT contain a base URL, API key, or credential reference. The Guide SHALL, for the active context, hide Kaneo assistants of other roles within the same project while keeping Kaneo assistants of other projects and all non-Kaneo assistants visible.

#### Scenario: Multiple projects

- **WHEN** two project contexts exist and context A is active
- **THEN** the Guide shows A's bound-role assistant and hides A's other-role assistants, while B's assistants remain visible

#### Scenario: Legacy context reset

- **WHEN** the application upgrades with legacy `kaneo.contexts` data
- **THEN** the one-time assistant reset removes those contexts and no legacy base URL or credential reference is read

#### Scenario: Different users

- **WHEN** two users sign in on the same installation
- **THEN** each user's contexts are stored separately and neither sees the other's active context
