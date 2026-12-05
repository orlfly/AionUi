## Why

Kaneo projects can already be linked to GitHub, GitLab, or Gitea from Kaneo's Project Integrations page, but AionUi's project workspace only reaches Kaneo through AionCore and exposes no integration management. Users therefore cannot connect a repository, verify access, import issues, or inspect webhook settings from AionUi, even though the underlying Kaneo API already supports all three providers.

## What Changes

- Add a project settings route at `/projects/<projectId>/settings`, reachable from the project workspace settings action, with a dedicated Integrations section.
- Add GitHub, GitLab, and Gitea integration cards showing connection status, linked repository, active state, and provider-specific actions.
- Support the full existing Kaneo workflow for each provider:
  - verify credentials or installation;
  - browse and select an accessible repository;
  - connect, update, and disconnect the integration;
  - toggle issue-comment back-links;
  - display GitLab/Gitea webhook URL and masked secret with reveal/copy;
  - import provider issues as AionUi/Kaneo tasks, including GitHub's resumable page-wise import.
- Add AionCore proxy routes under `/api/kaneo/*` that map a normalized project integration surface to Kaneo's provider-specific endpoints without exposing the stored Kaneo session cookie.
- Surface GitHub App configuration and GitHub account-link state. When the server has no GitHub App or OAuth credentials, the GitHub card SHALL explain that the integration is unavailable and MUST NOT offer actions that cannot succeed.
- Keep integration management owner-only: team members may view status where Kaneo permits it, but create/update/delete/import actions are disabled or rejected.
- Localize all new user-facing text and keep provider tokens out of renderer persistence, logs, and all non-ephemeral state.

## Capabilities

### New Capabilities

- `kaneo-project-integrations`: project settings navigation plus GitHub, GitLab, and Gitea repository integration management through AionCore's Kaneo proxy.

### Modified Capabilities

None.

## Impact

- Renderer: new project settings page, integration cards/forms, repository picker modal, hooks, types, routes, and i18n keys in all configured locales.
- AionCore: new `/api/kaneo` proxy routes and request mapping for three providers, plus the GitHub account-link handoff.
- Kaneo (vendored): a small same-origin GitHub link callback page for the desktop external-browser flow; no changes to integration business logic.
- Tests: AionCore proxy mapping/error tests, renderer component/hook tests, i18n validation, and a packaged smoke test against a disposable GitLab/Gitea instance where available.
- No new third-party runtime dependency is required; provider tokens remain server-side in Kaneo.
