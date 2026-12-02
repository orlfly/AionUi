## MODIFIED Requirements

### Requirement: Bootstrap manifest retrieval

The AionUi Kaneo client SHALL request the project environment manifest through AionCore using the active login session. The client SHALL NOT supply a base URL or API key. AionCore SHALL attempt `GET /api/agent/agents-config/bootstrap` upstream and SHALL return the manifest (manifestVersion, generatedAt, envHash, identity{agentRole, project, server}, repositories[], workflow, workspacePolicy) when the endpoint responds successfully.

#### Scenario: Project-bound session

- **WHEN** the signed-in user loads the Kaneo assistant tab and the bootstrap endpoint returns a complete manifest
- **THEN** the client exposes the manifest with `identity.agentRole`, `identity.project` (id, teamId, name, slug, description), and `repositories` populated from the server response

#### Scenario: Endpoint absent on older Kaneo

- **WHEN** the bootstrap endpoint responds 404 or 405
- **THEN** AionCore reports the fallback condition to the client, the client uses `GET /api/agent/agents-config/templates`, and no project-scoped features are offered

#### Scenario: Session rejected

- **WHEN** the upstream bootstrap request returns 401 or 403
- **THEN** AionCore returns `KANEO_NEEDS_LOGIN` and the client routes to the login screen

#### Scenario: Client-supplied credential ignored

- **WHEN** the request body or query contains a base URL or API key
- **THEN** AionCore ignores it and uses only the active session

### Requirement: Templates agentRole contract

While the legacy templates flow remains supported, the client SHALL read `agentRole` from the templates response when present and SHALL NOT assume the field's presence (preserving the existing role-missing warning path). The request SHALL be authenticated by the AionCore session, not by an API key.

#### Scenario: Templates response includes agentRole

- **WHEN** the fallback templates flow receives a response containing a string `agentRole`
- **THEN** the import flow uses it to lock the sync to that role, matching the bootstrap behavior

#### Scenario: Templates response omits agentRole

- **WHEN** the fallback templates response has no `agentRole`
- **THEN** the client shows the existing role-missing warning and requires the user to select a role explicitly

#### Scenario: Session rejected during templates

- **WHEN** the templates request returns 401 or 403
- **THEN** AionCore returns `KANEO_NEEDS_LOGIN` and the client routes to the login screen
