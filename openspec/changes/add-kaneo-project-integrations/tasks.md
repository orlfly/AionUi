## 1. AionCore proxy

- [x] 1.1 Add `KaneoIntegrationProvider` and normalized request/response types for project integration status, upsert, verify, repository listing, update, and issue import.
- [x] 1.2 Add a `GET /api/kaneo/projects/{project_id}` proxy for the project settings header.
- [x] 1.3 Add provider mapping helpers that translate the normalized provider and project id into Kaneo paths and bodies for GitHub, GitLab, and Gitea.
- [x] 1.4 Add `GET/POST/PATCH/DELETE /api/kaneo/projects/{project_id}/integrations/{provider}` handlers and register them on the authenticated Kaneo router.
- [x] 1.5 Add `POST /api/kaneo/projects/{project_id}/integrations/{provider}/verify`, `/repositories`, and `/import-issues` handlers, including GitHub's paged repository query and optional `runId`.
- [x] 1.6 Map normalized `comment_task_link` updates to each provider's provider-specific update field.
- [x] 1.7 Add `GET /api/kaneo/integrations/github/app-info` and `POST /api/kaneo/integrations/github/link`, using the stored Kaneo session for better-auth `link-social`.
- [x] 1.8 Ensure integration proxy routes never log request bodies containing access tokens or webhook secrets.
- [x] 1.9 Add AionCore tests for provider path/body mapping, normalized update fields, GitHub paging, `runId` forwarding, 403/409 mapping, and the GitHub link response.
- [x] 1.10 Add a test that provider tokens and webhook secrets are absent from captured proxy logs.

## 2. Kaneo callback support

- [x] 2.1 Add a public `GET /github-integration/link-callback` route to vendored Kaneo returning a minimal HTML completion page.
- [x] 2.2 Register the callback route outside the authenticated project-integration routes.
- [x] 2.3 Add a Kaneo API test for the callback page response and content type.

## 3. Renderer contracts and bridge

- [x] 3.1 Add `common/types/kaneoIntegrations.ts` with provider, status, verification, repository, update, and import result types.
- [x] 3.2 Add `kaneoProjects` bridge methods for project detail, per-provider status/upsert/update/delete, verify, repository listing, import issues, GitHub app info, and GitHub account link.
- [x] 3.3 Add SWR keys and a `useProjectIntegrations` hook that loads the project header and all three provider statuses independently.
- [x] 3.4 Add provider-specific form state helpers that keep access tokens ephemeral, prefill non-secret fields, and omit a blank token when updating.
- [x] 3.5 Add shared integration error helpers for 403, 409, 429, 502, and Kaneo link/session failures.

## 4. Project settings UI

- [x] 4.1 Add the `/projects/:projectId/settings` lazy route and `ProjectSettingsPage`.
- [x] 4.2 Change the project workspace settings action to open the settings route instead of returning to the project list.
- [x] 4.3 Build the settings header with project icon/name, workspace back action, and the Integrations section.
- [x] 4.4 Build the GitHub card with app-info states, account-link action, verify, repository picker, connect/update, comment toggle, disconnect, and resumable issue import.
- [x] 4.5 Build the GitLab card with base URL/token/owner/repo form, verification, repository picker, connect/update, comment toggle, webhook URL/secret reveal-copy, disconnect, and issue import.
- [x] 4.6 Build the Gitea card with the same GitLab workflow and Gitea-specific failure guidance.
- [x] 4.7 Build the shared repository picker modal with provider-specific loading, search, paging, empty, and error states.
- [x] 4.8 Gate management controls for non-owner team members and render a read-only owner-only explanation.
- [x] 4.9 Add loading, empty, conflict, unavailable-provider, and retry states without replacing rendered data with a global error.
- [x] 4.10 Add accessible labels, focus handling for modals, and mobile stacking for cards and forms.

## 5. Localization and verification

- [x] 5.1 Add `projects.integrations.*` keys to every configured locale and run the i18n type generator.
- [x] 5.2 Add renderer tests for settings navigation, per-card states, GitHub unconfigured/account-link states, GitLab/Gitea verification and save, webhook reveal/copy, owner gating, and import resume.
- [x] 5.3 Add hook tests for ephemeral token handling and blank-token update payloads.
- [x] 5.4 Run `bun run lint:fix`, `bun run format`, `bunx tsc --noEmit`, `node scripts/check-i18n.js`, and the full Vitest suite.
- [x] 5.5 Run the AionCore proxy and Kaneo callback tests.
- [x] 5.6 Packaged smoke on Linux: open project settings, verify the GitHub unconfigured guidance, and connect/disconnect a disposable GitLab or Gitea instance if one is available.
- [x] 5.7 Rebuild the Linux installer and record the artifact hash in the change notes.
- [x] 5.8 Verify a real internal GitLab project, support private-network destinations for the managed runtime, and fix GitLab issue import state mapping.
