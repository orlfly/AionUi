## Context

Kaneo already implements project VCS integrations for GitHub, GitLab, and Gitea. The vendored API exposes provider-specific routes for status, verification, repository listing, create/update/delete, and issue import. AionUi reaches Kaneo only through AionCore's `/api/kaneo/*` proxy; the renderer never holds a Kaneo cookie or provider token. The current project workspace has a settings icon that simply returns to the project list, and there is no settings route or integration surface.

Constraints:

- AionCore stores the Kaneo session cookie encrypted and proxies requests on the user's behalf.
- The desktop renderer runs from `file://`; no Kaneo web UI is bundled.
- Kaneo's GitHub integration depends on a server-configured GitHub App plus better-auth GitHub OAuth; neither is part of the default bundled runtime.
- GitLab and Gitea use user-supplied base URL and access token; Kaneo stores them server-side and returns only a masked token.
- Project management actions are restricted to workspace `manage_settings`; AionUi team members are read-only.
- All user-facing text must be localized in 13 locales.

## Goals / Non-Goals

**Goals:**

- Add a deep-linkable project settings page with GitHub, GitLab, and Gitea integration cards.
- Provide feature parity with Kaneo's Project Integrations: verify, browse, connect/update, disconnect, comment back-link toggle, webhook details, and issue import.
- Keep provider tokens and webhook secrets out of renderer persistence and logs.
- Work in packaged local runtime, external Kaneo mode, and WebUI mode through the existing HTTP bridge.
- Degrade honestly when GitHub App/OAuth is not configured.

**Non-Goals:**

- Managing GitHub App or OAuth environment variables from AionUi.
- Adding Slack, Discord, Telegram, generic webhook, or other Kaneo integrations.
- Supporting personal-access-token-only GitHub bindings when the Kaneo GitHub App is absent.
- Replacing the existing project edit dialog with a general settings form.
- Implementing provider-side repository creation or webhook auto-registration beyond what Kaneo already does.

## Decisions

### D1: Project settings is a route, not a modal

Add `/projects/:projectId/settings` and repurpose the workspace gear action to navigate there. A route supports deep links, browser back behavior, and responsive layouts better than another modal. The page header carries project identity and a back-to-workspace action; the initially available section is **Integrations**.

Alternative considered: a settings drawer inside the workspace. Rejected because a multi-provider form set would be cramped and would not survive navigation or deep links.

### D2: AionCore exposes a normalized integration surface

Add a provider enum (`github`, `gitlab`, `gitea`) and these authenticated routes:

| AionCore route                                                               | Kaneo upstream                                                                                                        |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET /api/kaneo/projects/{projectId}`                                        | `GET /project/{projectId}`                                                                                            |
| `GET /api/kaneo/projects/{projectId}/integrations/{provider}`                | `GET /{provider}-integration/project/{projectId}`                                                                     |
| `POST /api/kaneo/projects/{projectId}/integrations/{provider}`               | `POST /{provider}-integration/project/{projectId}`                                                                    |
| `PATCH /api/kaneo/projects/{projectId}/integrations/{provider}`              | `PATCH /{provider}-integration/project/{projectId}`                                                                   |
| `DELETE /api/kaneo/projects/{projectId}/integrations/{provider}`             | `DELETE /{provider}-integration/project/{projectId}`                                                                  |
| `POST /api/kaneo/projects/{projectId}/integrations/{provider}/verify`        | `POST /{provider}-integration/verify`                                                                                 |
| `POST /api/kaneo/projects/{projectId}/integrations/{provider}/repositories`  | GitHub: `GET /github-integration/repositories/{projectId}`; GitLab/Gitea: `POST /{provider}-integration/repositories` |
| `POST /api/kaneo/projects/{projectId}/integrations/{provider}/import-issues` | `POST /{provider}-integration/import-issues`                                                                          |
| `GET /api/kaneo/integrations/github/app-info`                                | `GET /github-integration/app-info`                                                                                    |
| `POST /api/kaneo/integrations/github/link`                                   | better-auth `POST /api/auth/link-social` using the stored Kaneo session                                               |

The proxy injects `projectId` into upstream bodies where the provider expects it and maps the normalized `comment_task_link` update field to `commentTaskLinkOnGitHubIssue`, `commentTaskLinkOnGitLabIssue`, or `commentTaskLinkOnGiteaIssue`. Provider responses are returned unchanged inside `ApiResponse` to avoid maintaining a second schema that can drift; renderer types mirror the Kaneo contracts. The existing `KaneoError -> ApiError` mapping supplies 400/401/403/404/409/429/502 codes.

Alternative considered: a generic free-form proxy path. Rejected because it would widen the proxy surface and make provider/path validation harder.

### D3: GitHub availability is explicit

The GitHub card first calls `app-info`:

- `appName == null` → show "GitHub App is not configured on this Kaneo server", list the required environment variable names, and disable all actions.
- `accountConnected == false` and `accountLinkingAvailable == true` → show **Connect GitHub account**.
- `accountConnected == false` and `accountLinkingAvailable == false` → show server-configuration guidance; no link action.
- `accountConnected == true` → enable verify/browse/connect/import.

The link action calls AionCore `POST /api/kaneo/integrations/github/link`. AionCore calls better-auth `link-social` with the stored session cookie and a `callbackURL` on the Kaneo origin (`/api/github-integration/link-callback`), then returns the authorization URL. The renderer opens that URL through the existing external-link bridge. A small public HTML route added to vendored Kaneo tells the user the account is linked and can be closed. The card revalidates `app-info` on window focus and while the flow is pending.

Alternative considered: perform OAuth inside the renderer. Rejected because it would expose the Kaneo session cookie or require a second OAuth client, and `file://` cannot receive a provider callback cleanly.

### D4: GitLab/Gitea credentials are write-only from the renderer's perspective

Forms keep `baseUrl`, `accessToken`, `repositoryOwner`, and `repositoryName` in component state only. Existing integrations prefill everything except the token and display `maskedAccessToken`. Submitting with a blank token omits the field so Kaneo retains the stored token. Verification and repository listing use the current form values, so unsaved credentials can be tested without persisting them. After save/reset, the token field is cleared.

Alternative considered: store tokens in the renderer and reuse them for later actions. Rejected on security grounds; Kaneo already owns secure server-side storage.

The managed local Kaneo runtime sets `KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS=true` so enterprise GitLab and Gitea instances on private LAN addresses can be verified and used. External Kaneo deployments keep Kaneo's default SSRF protection.

### D5: Provider cards own independent request state

Each card uses its own SWR key and mutation state. `useProjectIntegrations` fetches all three in parallel but exposes per-provider `data/error/loading/refresh`. Mutations call the AionCore route and mutate only that provider's cache. A 409 marks the card stale and requires refresh; a 502 keeps form values and offers retry.

### D6: GitHub import is resumable; GitLab/Gitea imports are one-shot

GitHub's `import-issues` may return 202 with `{ runId, pending: true, ... }`. The card stores that result and offers **Resume import**, sending `runId` until `pending` is false. GitLab/Gitea imports return one summary. All cards show imported/updated/skipped counts and provider errors.

### D7: Management is owner-gated in the UI and enforced by Kaneo

The settings page resolves the project's team and the current user's team role from the existing teams hook. Non-owners see status and repository information but management controls are disabled with an owner-only hint. Kaneo remains the authority; a 403 is rendered as a permission message and no automatic retry occurs.

### D8: Renderer module layout

- `packages/desktop/src/common/types/kaneoIntegrations.ts` — provider and response types.
- `packages/desktop/src/common/adapter/ipcBridge.ts` — `kaneoProjects` integration methods via `httpGet/httpPost/httpPatch/httpDelete`.
- `packages/desktop/src/renderer/pages/projects/ProjectSettingsPage.tsx` — route shell and project header.
- `packages/desktop/src/renderer/pages/projects/settings/` — `IntegrationsSection.tsx`, `GithubIntegrationCard.tsx`, a shared `CredentialIntegrationCard.tsx` for GitLab/Gitea, `RepositoryPickerModal.tsx`, `useProjectIntegrations.ts`, `integrationForm.ts`, `integrationErrors.ts`.
- `packages/desktop/src/renderer/components/layout/Router.tsx` — lazy route registration.
- Existing `ProjectWorkspacePage` gear action navigates to the new route.
- i18n keys under `projects.integrations.*` in `locales/*/projects.json`.

All components use Arco `Card`, `Form`, `Input`, `Input.Password`, `Button`, `Switch`, `Tag`, `Alert`, `Modal`, `Space`, and `Typography`; no raw interactive HTML.

### D9: AionCore module layout

- `crates/aionui-kaneo/src/integrations.rs` — provider enum, request structs, handlers, path/body mapping.
- `crates/aionui-kaneo/src/routes.rs` — route registration only.
- `crates/aionui-kaneo/src/service.rs` — `github_link` helper using `auth_post`.
- `crates/aionui-kaneo/src/integrations.rs` unit tests plus `crates/aionui-kaneo/tests/service_proxy.rs` — normalized mapping and GitHub link tests.
- `vendor/kaneo/apps/api/src/github-integration/link-callback.ts` and `index.ts` — public callback HTML route.

## Risks / Trade-offs

- [GitHub App/OAuth absent in the bundled runtime] → The card must state that the server operator must configure `GITHUB_APP_*` and `GITHUB_OAUTH_*`. Do not ship placeholder credentials or imply the integration works locally by default.
- [Provider tokens could leak through logs or panic output] → Never log request bodies for integration routes; add tests that tokens and webhook secrets are absent from renderer persistence and proxy logs.
- [Kaneo response shapes drift] → Pass-through responses plus renderer contract types and contract tests against the vendored API; normalize only the fields AionUi acts on.
- [GitHub account-link callback cannot reach a `file://` app] → Use a same-origin Kaneo callback page and revalidate status on app focus; keep the flow recoverable with a manual Refresh status action.
- [Long GitHub import blocks the UI] → Use the existing `runId` contract and an explicit Resume action; do not spin forever or auto-retry.
- [Owner gating mismatch] → UI gating is advisory; surface 403 from Kaneo and keep read-only data intact.
- [Settings page adds another project fetch] → Cache the project detail with SWR and reuse the board's project identity when available; do not block integration cards on project header loading.

## Migration Plan

1. Add AionCore proxy routes and tests; deploy is backward-compatible because no existing route changes.
2. Add the vendored Kaneo link-callback page; no database migration.
3. Add renderer types, bridge methods, route, and page behind the existing Projects feature flag.
4. Add i18n keys for all locales.
5. Roll back by removing the settings route and card entry points; no stored AionUi data changes because integration state remains in Kaneo.

## Open Questions

- Should a later change expose an active/inactive toggle for connected integrations? Kaneo's update API supports `isActive`, but the upstream Project Integrations UI does not surface a toggle, so this change only displays the reported state.
- Should a later change add a generic integration settings tab for Slack/Discord/Telegram/generic webhooks? Out of scope here to keep the change focused on the three requested VCS providers.
