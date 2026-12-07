## MODIFIED Requirements

### Requirement: Kaneo tab on the assistants home page

The assistants home page SHALL expose a dedicated **Kaneo** tab alongside the enabled / mine / official tabs. The tab SHALL list the signed-in user's Kaneo projects and agent roles and SHALL NOT render a base URL field, an API key field, or a Connect action. The assistant creation wizard (manual create flow) SHALL remain unchanged and MUST NOT embed a Kaneo section.

#### Scenario: Tab visible on the assistants home

- **WHEN** an authenticated user opens the assistants home page
- **THEN** a Kaneo tab is available and selecting it shows the project and role selectors populated from the active session

#### Scenario: Manual create flow unchanged

- **WHEN** the user opens the assistant creation wizard (manual create)
- **THEN** no Kaneo section is rendered; the wizard keeps its original identity / prompts / defaults structure

#### Scenario: Unauthenticated access

- **WHEN** the session is missing or expired
- **THEN** the assistants home page is not rendered and the login screen is shown instead

### Requirement: Role listing from Kaneo

The tab SHALL fetch agent roles and projects from the AionCore Kaneo session, without accepting a user-supplied base URL or key, and SHALL present roles as selectable cards grouped by the project that provisions their workspace.

#### Scenario: Roles listed after login

- **WHEN** the tab loads for a signed-in user whose instance defines roles `coordinator`, `coding`, and `code-review`
- **THEN** those roles appear as selectable agent role cards in the tab

#### Scenario: Project scoping

- **WHEN** the signed-in user can access projects `aionui` and `kaneo`
- **THEN** both projects are available in the project selector and only projects visible to the session are listed

#### Scenario: Session failure

- **WHEN** the session is rejected while loading roles or projects
- **THEN** the tab stops loading, shows `KANEO_NEEDS_LOGIN`, and routes the user to the login screen

### Requirement: Role provisioning does not bind a project

The user SHALL choose a role before creating a Kaneo assistant. Any project chosen in this tab SHALL provision only the initial workspace and environment context; it MUST NOT be stored as an `assistantId -> projectId` binding. The assistant's actual project SHALL be resolved at conversation or team-runtime start from its Kaneo team roster and that team's projects. The available projects SHALL come from the active AionCore session.

#### Scenario: Project selection required

- **WHEN** the user selects role `coordinator` but no project
- **THEN** the Create action stays disabled because the legacy workspace-provisioning flow needs a project, and the prompt explains that the project only provisions a workspace

#### Scenario: Context recorded without an assistant binding

- **WHEN** the user binds role `coordinator` to project `aionui` and creates the assistant
- **THEN** an assistant context exists with `{ agentRole: 'coordinator', projectId: 'aionui', workspace: '<userData>/kaneo-workspaces/aionui/coordinator/' }`, no `assistantId` field, and no API key or credential reference
- **AND** the assistant's runtime project comes from its team roster, not from that context

### Requirement: Multiple parallel instances per project per role

Each (role, project) pair SHALL support one primary assistant instance plus any number of additional parallel instances. Every instance SHALL have its own assistant, role context, and managed workspace so multiple assistants for the same role can work in parallel without sharing a checkout. The tab SHALL let the user either create a new parallel instance or explicitly select an existing instance to update in place.

#### Scenario: Distinct instances per project

- **WHEN** role `coding` is bound to project `aionui` and later to project `kaneo`
- **THEN** two assistant instances exist, each carrying its own role context and workspace

#### Scenario: Parallel instances for one role and project

- **WHEN** the user creates a second instance for role `coding` and project `aionui`
- **THEN** a new assistant named `Kaneo · aionui · coding · <instance label>` is created with a distinct context and workspace directory, while the first instance is left untouched

#### Scenario: Update an existing instance

- **WHEN** the user selects an existing instance in the instance picker and creates
- **THEN** that instance (and only that instance) is updated in place and its workspace is preserved

#### Scenario: Duplicate instance name guard

- **WHEN** the user enters an instance name already used by another instance of the same role and project
- **THEN** Create is disabled and the tab explains that the instance name is already used

#### Scenario: Instances listed under their role

- **WHEN** the user opens the Kaneo tab while at least one (role, project) assistant instance exists
- **THEN** each Kaneo assistant instance is listed under its agent role card as an assistant entry

### Requirement: Explicit agent selection is mandatory

The Create action in the Kaneo tab SHALL remain disabled until the user has explicitly selected both the agent role and the project. No implicit default role or project is allowed. The selection state SHALL be visible before Create.

#### Scenario: Create disabled without selection

- **WHEN** the tab has loaded projects and roles but the user has not picked both
- **THEN** Create is disabled and the prompt explains what is missing

#### Scenario: Create enabled with selection

- **WHEN** the user has selected a valid role and a project visible to the session
- **THEN** Create is enabled and no credential input is requested

### Requirement: Remove standalone Import from Kaneo button

The assistants home page SHALL NOT render the standalone "Import from Kaneo" button; the Kaneo import capabilities are reachable only through the Kaneo tab on the assistants home page. Legacy template-import behavior SHALL remain available inside the Kaneo tab only when the active instance lacks the project-bound bootstrap endpoint.

#### Scenario: Button absent

- **WHEN** the assistants home page renders
- **THEN** no "Import from Kaneo" action exists; Kaneo import is reachable only via the home page's Kaneo tab

#### Scenario: Legacy fallback still works in tab

- **WHEN** the connected Kaneo instance has no project-bound bootstrap endpoint (404/405)
- **THEN** the tab falls back to the legacy templates flow and its naming, without the modal and without an API key

## REMOVED Requirements

### Requirement: Credential transfer on create

**Reason**: Assistant creation no longer receives or transfers a Kaneo API key. Authorization is derived from the signed-in session and minted at session start by `kaneo-agent-token-broker`.

**Migration**: Delete the credential hand-off call from the tab. Existing contexts must be recreated after the one-time assistant reset.
