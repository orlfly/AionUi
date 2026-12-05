## ADDED Requirements

### Requirement: Project settings navigation

AionUi SHALL provide a project settings route at `/projects/<projectId>/settings` and SHALL open it from the project workspace settings action. The settings page SHALL show the project identity, a route back to the workspace, and an Integrations section. Direct navigation to the route SHALL load the settings page without first visiting the project list.

#### Scenario: Open settings from the workspace

- **WHEN** the user activates the settings action in a project workspace
- **THEN** AionUi navigates to `/projects/<projectId>/settings` and renders the project Integrations section

#### Scenario: Direct deep link

- **WHEN** the user opens `/projects/<projectId>/settings` directly
- **THEN** the settings page loads the project identity and integrations without requiring a prior visit to the project list

#### Scenario: Unknown project

- **WHEN** the project id does not exist or the user cannot access it
- **THEN** the page shows an actionable not-found or permission message with a route back to the project list

### Requirement: Integration overview

The Integrations section SHALL present separate GitHub, GitLab, and Gitea cards. Each card SHALL show whether that provider is configured, connected, or unavailable, the linked repository when present, and the current active state when the server reports it. Card loading, empty, and error states SHALL be independent so one provider failure does not hide the other cards.

#### Scenario: No integration configured

- **WHEN** a provider has no integration for the project
- **THEN** its card shows a not-connected state and the provider's connect form or action

#### Scenario: Provider request fails

- **WHEN** one provider's status request fails
- **THEN** that card shows the provider-specific error and retry action while the other cards remain usable

#### Scenario: Connected integration

- **WHEN** a provider integration exists
- **THEN** its card shows the repository owner/name, connection status, and the actions valid for that provider

### Requirement: GitHub repository integration

The GitHub card SHALL read the Kaneo GitHub App and account-link state before enabling management actions. When the server has no GitHub App configured, the card SHALL explain that GitHub integration is unavailable and MUST NOT offer verify, browse, connect, or import actions. When the App is configured but the user's GitHub account is not linked, the card SHALL offer an account-link action. When the account is linked, the card SHALL support repository verification, repository browsing, connect/update, disconnect, the issue-comment back-link toggle, and issue import.

#### Scenario: GitHub App not configured

- **WHEN** the server reports no GitHub App name
- **THEN** the GitHub card shows an unavailable explanation and disables all GitHub management actions

#### Scenario: GitHub account not linked

- **WHEN** the GitHub App is configured but the user has no linked GitHub account
- **THEN** the card offers a Connect GitHub account action and does not enable repository verification until the account is linked

#### Scenario: Verify installation

- **WHEN** the user verifies a repository owner and name
- **THEN** the card reports whether the App is installed, whether required permissions are present, and the missing permissions when they are not

#### Scenario: Connect a repository

- **WHEN** verification succeeds and the user connects the repository
- **THEN** the integration is stored and the card shows the connected repository

#### Scenario: Switch repositories safely

- **WHEN** the user tries to connect a different repository while an integration already exists
- **THEN** the card explains that the current integration must be disconnected first and preserves the existing integration

#### Scenario: Toggle issue comments

- **WHEN** the user toggles the issue-comment back-link setting
- **THEN** the setting is persisted for the GitHub integration and the control reflects the saved value

#### Scenario: Disconnect

- **WHEN** the user confirms disconnect
- **THEN** the GitHub integration is removed and the card returns to the not-connected state

### Requirement: GitLab and Gitea repository integration

The GitLab and Gitea cards SHALL accept a server base URL, an access token, a repository owner/namespace, and a repository name. The token SHALL be optional when updating an existing integration so the stored token can be kept. Each card SHALL support verification, repository browsing with the current form credentials, connect/update, disconnect, the provider-specific issue-comment back-link toggle, webhook URL/secret display, and issue import. The base URL SHALL be validated as an absolute URL and invalid credentials or unsupported instances SHALL produce provider-specific guidance.

#### Scenario: Verify GitLab access

- **WHEN** the user provides a GitLab base URL, token, and repository
- **THEN** the card reports whether the instance is reachable, the repository exists, and the token has the required permissions

#### Scenario: Verify Gitea access

- **WHEN** the user provides a Gitea base URL, token, and repository
- **THEN** the card reports whether the instance is a Gitea instance, the repository exists, and the token has the required permissions

#### Scenario: Update without retyping the token

- **WHEN** an integration exists and the user saves changes without entering a new token
- **THEN** the stored token is retained and only the changed fields are updated

#### Scenario: Webhook details

- **WHEN** a GitLab or Gitea integration is connected and the server returns webhook details
- **THEN** the card shows the webhook URL and the secret masked by default with explicit reveal and copy actions

#### Scenario: Disconnect

- **WHEN** the user confirms disconnect for GitLab or Gitea
- **THEN** that provider's integration is removed and its card returns to the not-connected state

### Requirement: Repository selection

Each provider SHALL offer a repository picker when credentials or installation access allow listing. The GitHub picker SHALL page through installations and repositories and SHALL let the user filter the current page. The GitLab and Gitea pickers SHALL list repositories reachable with the current form credentials. Selecting a repository SHALL fill the owner/name fields and invalidate any previous verification result.

#### Scenario: GitHub repository list

- **WHEN** the user opens the GitHub picker with a linked account and installed App
- **THEN** the picker lists accessible repositories with paging and a current-page filter

#### Scenario: No accessible repositories

- **WHEN** the provider returns an empty repository list
- **THEN** the picker shows an empty state and, for GitHub with an App name, an install-App action

#### Scenario: Select a repository

- **WHEN** the user selects a repository in the picker
- **THEN** the picker closes, the owner and name fields are populated, and prior verification state is cleared

### Requirement: Issue import

Connected integrations SHALL support importing provider issues as project tasks. The UI SHALL report imported, updated, and skipped counts and any provider errors. GitHub imports SHALL support the resumable `runId` flow and SHALL show a resume action while progress is pending. Issue import SHALL be disabled when the integration is not connected, not verified, or the user lacks permission.

#### Scenario: Import summary

- **WHEN** an issue import completes
- **THEN** the card reports how many issues were imported, updated, and skipped

#### Scenario: Resume a pending GitHub import

- **WHEN** a GitHub import response reports pending progress with a run id
- **THEN** the card offers Resume import and sends the same run id until the import completes

#### Scenario: Import unavailable

- **WHEN** the integration is disconnected or unverified
- **THEN** the import action is disabled with an explanation of what must be completed first

### Requirement: Integration permission gating

Integration management SHALL be limited to users who can manage the project's workspace settings. Users without that permission SHALL see a read-only integration state and MUST NOT be able to connect, update, disconnect, or import. A backend permission rejection SHALL be shown as an actionable message rather than a raw error.

#### Scenario: Team member opens project settings

- **WHEN** a non-owner team member opens the Integrations section
- **THEN** integration status is read-only and management controls are disabled with an owner-only explanation

#### Scenario: Backend rejects management

- **WHEN** a management request is rejected for insufficient permission
- **THEN** the UI keeps the current data, shows a permission message, and does not retry automatically

### Requirement: Credential and webhook safety

Provider access tokens SHALL exist only in ephemeral form state while the user is editing. AionUi MUST NOT write provider tokens to local storage, configuration files, assistant or conversation fields, analytics, or logs. Existing tokens SHALL be displayed only as the masked value returned by Kaneo. Webhook secrets SHALL be hidden by default, revealable only through an explicit action, and copied only on user request.

#### Scenario: Token never persisted

- **WHEN** the user enters a GitLab or Gitea token and saves the integration
- **THEN** the token is sent to the server and the renderer retains no token after the form is reset or the page is left

#### Scenario: Masked existing token

- **WHEN** an integration already exists
- **THEN** the UI shows only the server-provided masked token and an empty input for a replacement token

#### Scenario: Webhook secret hidden

- **WHEN** a webhook secret is available
- **THEN** the secret is masked until the user explicitly reveals it

### Requirement: Error handling and resilience

Provider requests SHALL surface actionable, localized messages for invalid credentials, missing permissions, repository conflicts, provider unavailability, rate limits, and an unlinked Kaneo session. A failed background refresh MUST NOT replace already rendered integration data with an error state. A conflict response SHALL require a refresh before retrying the mutation.

#### Scenario: Provider unavailable

- **WHEN** a provider request fails because the upstream service is unreachable
- **THEN** the card keeps the user's form values, shows a retryable message, and does not discard the integration

#### Scenario: Conflict

- **WHEN** the server reports that the integration changed or another repository is already linked
- **THEN** the card asks the user to refresh and does not overwrite the server state automatically

#### Scenario: Kaneo session expired

- **WHEN** an integration request reports that the Kaneo session or link is invalid
- **THEN** AionUi routes the user to the existing login/re-link flow while preserving a return path to project settings

### Requirement: Localization, responsiveness, and accessibility

All integration text SHALL use i18n keys and SHALL be translated for every configured AionUi language. The settings page, cards, forms, and repository picker SHALL remain usable at mobile widths, every control SHALL have an accessible label, and dialogs SHALL trap and restore focus.

#### Scenario: Non-English locale

- **WHEN** the active locale is not English
- **THEN** labels, helper text, validation messages, statuses, and confirmations render localized text rather than English fallbacks

#### Scenario: Mobile layout

- **WHEN** the settings page is rendered at the mobile breakpoint
- **THEN** cards and forms stack vertically without horizontal overflow and actions remain reachable

#### Scenario: Keyboard navigation

- **WHEN** a keyboard-only user opens a repository picker or disconnect confirmation
- **THEN** focus enters the dialog, all actions are keyboard reachable, and focus returns to the originating control when the dialog closes
