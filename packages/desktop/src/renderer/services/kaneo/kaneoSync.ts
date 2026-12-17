/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// Kaneo → AionUi Assistants sync service.
//
// Upserts one AionUi Assistant per Kaneo agent role, named `Kaneo · <role>`:
//   - description  ← role description from the templates endpoint
//   - rules        ← role AGENTS.md content (via assistant-rule write API)
//   - prompts      ← a preconfigured claim-task prompt
//   - skills       ← Kaneo skills filtered by for_roles, imported as custom
//                    skills named `kaneo-<skill>`
//
// Skill import: Kaneo zips carry only SKILL.md per skill. The renderer cannot
// create directories (fs/write refuses missing parents and there is no mkdir
// endpoint), so we stage each skill as an in-memory zip (`kaneo-<skill>/SKILL.md`)
// uploaded via `POST /api/fs/upload` (multipart), then hand the uploaded path to
// `POST /api/skills/import`, which unpacks it into the user skills root.
// Re-import overwrites, so syncs are idempotent.
//
// Idempotence: assistants matching the naming convention are updated in place;
// anything else is never touched. The Kaneo API key is used in-memory only and
// never written into any Assistant field.

import { ipcBridge } from '@/common';
import { getBaseUrl } from '@/common/adapter/httpBridge';
import type { Assistant } from '@/common/types/agent/assistantTypes';
import { kaneoProjectApi } from '@/renderer/services/kaneoProject';
import {
  resolveAssistantProjectContext,
  resolveTeamProjectContext,
  type KaneoAssistantRoleHint,
} from './kaneoTeamProject';
import {
  KANEO_AGENT_ROLES,
  type KaneoConfigPackage,
  type KaneoTemplates,
  type KaneoProjectRepo,
  fetchKaneoConfigPackage,
  fetchKaneoTemplates,
  skillAppliesToRole,
  skillsForRoleFromTemplates,
} from './kaneoClient';
import type { KaneoAgentConfigPackage, KaneoAgentTemplates } from '@/common/types/kaneoProjects';
import { type KaneoEnvironmentManifest, isManifestVersionNewer, primaryRepository } from './kaneoManifest';
import {
  type KaneoContext,
  type KaneoRepoIntegration,
  type KaneoContextRepository,
  contextFromManifest,
  getKaneoContexts,
  kaneoInstanceWorkspaceSegment,
  newKaneoContextId,
  updateKaneoContext,
  upsertKaneoContext,
} from './kaneoContexts';
import type { IMcpServer } from '@/common/config/storage';

export const KANEO_ASSISTANT_NAME_PREFIX = 'Kaneo · ';
export const KANEO_SKILL_NAME_PREFIX = 'kaneo-';

export function kaneoAssistantName(role: string): string {
  return `${KANEO_ASSISTANT_NAME_PREFIX}${role}`;
}

/**
 * Project-bound assistant name: `Kaneo · <projectName> · <role>` for the
 * primary instance, with ` · <instanceLabel>` appended for parallel instances.
 */
export function kaneoProjectAssistantName(projectName: string, role: string, instanceLabel?: string | null): string {
  const base = `${KANEO_ASSISTANT_NAME_PREFIX}${projectName} · ${role}`;
  const label = instanceLabel?.trim();
  return label ? `${base} · ${label}` : base;
}

export function kaneoSkillName(skill: string): string {
  return `${KANEO_SKILL_NAME_PREFIX}${skill}`;
}

/** Build the preconfigured claim-task prompt for a role. */
export function buildClaimPrompt(role: string, baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  return (
    `Claim your next Kaneo task and complete it according to your role rules. ` +
    `Prefer the Kaneo MCP tools when they are available in this session: use them to claim a task matching your ` +
    `role, work it following the working rules in your assistant rules, then submit a PR and set the task status ` +
    `to in-review. If the Kaneo MCP tools are not available, fall back to the ${kaneoSkillName('claim-task')} ` +
    `skill. Authentication is host-managed: the runtime receives a short-lived Kaneo token automatically, so do ` +
    `not ask for a key and do not need one. Kaneo API base URL: ${base || 'http://localhost:1337'}`
  );
}

// ── Session MCP server (project-scoped env) ───────────────────────────────

export const KANEO_MCP_SERVER_NAME = 'kaneo';
export const KANEO_MCP_BUILTIN_ID = 'builtin-kaneo';

/**
 * Build the Kaneo builtin session MCP server for a stored context. AionCore
 * mints a short-lived agent token plus a rotating refresh credential for the
 * context's project/role; both are runtime-only and never persisted on the
 * assistant or the context.
 */
export async function buildKaneoMcpServerWithIdentity(
  context: KaneoContext,
  identity?: { agentId?: string; assistantId?: string }
): Promise<{ server: IMcpServer; agentId?: string }> {
  if (!context.projectId) {
    throw new Error('Kaneo project is required to start the task MCP server');
  }
  const agent = await kaneoProjectApi.agentSession.invoke({
    projectId: context.projectId,
    agentRole: context.agentRole,
    ...(identity?.agentId ? { agentId: identity.agentId } : {}),
    ...(identity?.assistantId ? { assistantId: identity.assistantId } : {}),
  });
  const refreshUrl = `${getBaseUrl()}/api/kaneo/agent/refresh`;
  // `KANEO_API_URL` remains for the `kaneo-*` skills (curl);
  // `KANEO_BASE_URL`/`KANEO_TOKEN` are what the upstream `kaneo-mcp` reads.
  // The refresh pair is AionCore-only and lets the MCP rotate on 401.
  //
  // The short-lived agent token is both the MCP credential and the process-env
  // credential: AionCore projects `KANEO_API_URL`/`KANEO_API_KEY` from this
  // snapshot into the agent process, so backends without MCP transport (e.g.
  // Jcode) reach the API through the `kaneo-*` skills' curl commands instead
  // of silently inheriting a stale key from the launcher environment.
  const env: Record<string, string> = {
    KANEO_API_URL: context.baseUrl,
    KANEO_API_KEY: agent.token,
    KANEO_PROJECT_ID: context.projectId,
    KANEO_AGENT_TOKEN: agent.token,
    KANEO_BASE_URL: context.baseUrl,
    KANEO_TOKEN: agent.token,
    KANEO_AGENT_REFRESH_URL: refreshUrl,
    KANEO_AGENT_REFRESH_TOKEN: agent.refreshToken,
  };
  // Prefer the MCP server staged next to the bundled runtime so the agent
  // does not need network access and runs the host-aware build that supports
  // token refresh. Development builds without staged assets fall back to npx.
  const runtime = await ipcBridge.kaneoService.runtime.invoke().catch((): null => null);
  const serverConfig =
    runtime?.available && runtime.nodeBinary && runtime.mcpEntry
      ? { command: runtime.nodeBinary, args: [runtime.mcpEntry], env }
      : { command: 'npx', args: ['-y', 'kaneo-mcp@latest'], env };
  const now = Date.now();
  return {
    server: {
      id: KANEO_MCP_BUILTIN_ID,
      name: KANEO_MCP_SERVER_NAME,
      description: 'Kaneo task tools bound to the imported project (session-injected).',
      enabled: true,
      builtin: true,
      transport: { type: 'stdio', command: serverConfig.command, args: serverConfig.args, env },
      original_json: JSON.stringify({ mcpServers: { [KANEO_MCP_SERVER_NAME]: serverConfig } }, null, 2),
      created_at: now,
      updated_at: now,
    },
    agentId: agent.agentId,
  };
}

/** Convenience wrapper for callers that only need the MCP server entry. */
export async function buildKaneoMcpServer(
  context: KaneoContext,
  identity?: { agentId?: string; assistantId?: string }
): Promise<IMcpServer> {
  return (await buildKaneoMcpServerWithIdentity(context, identity)).server;
}

/**
 * Build the project-scoped Kaneo task MCP server for a team assistant.
 *
 * Team members are created by AionCore rather than the Guid send path, so the
 * renderer resolves the project up front: assistant -> Kaneo team roster ->
 * team projects -> selected project. There is no assistant-owned project.
 * Missing team/project or a failed token mint is non-fatal: the member keeps
 * only its regular MCP set.
 */
export async function buildKaneoMcpServerForAssistant(
  assistant: (KaneoAssistantRoleHint & { id: string }) | string | null | undefined,
  options?: { teamId?: string; projectId?: string | null; agentId?: string }
): Promise<IMcpServer | null> {
  const hint = typeof assistant === 'string' ? null : assistant;
  const assistantId = typeof assistant === 'string' ? assistant.trim() : assistant?.id?.trim();
  if (!assistantId) return null;
  try {
    const resolution = options?.teamId
      ? await (async () => {
          const teams = await kaneoProjectApi.teams.invoke();
          const team = teams.find((candidate) => candidate.id === options.teamId);
          return team ? resolveTeamProjectContext(team, hint, options.projectId) : null;
        })()
      : await resolveAssistantProjectContext(assistantId, hint, options?.projectId);
    if (!resolution || resolution.status !== 'resolved') return null;
    return await buildKaneoMcpServer(resolution.context, {
      agentId: options?.agentId,
      assistantId,
    });
  } catch (error) {
    console.warn('[kaneo] failed to prepare team task MCP server', error);
    return null;
  }
}

// ── Project environment segment (rendered from the manifest) ────────────────

export const KANEO_ENV_SEGMENT_START = '<!-- kaneo-project-environment -->';
export const KANEO_ENV_SEGMENT_END = '<!-- /kaneo-project-environment -->';

/**
 * Render the project environment segment from a manifest: repository and
 * branch guidance, the task status machine, and boundaries. Deterministic for
 * a given manifest so identical envHash ⇒ identical segment.
 *
 * Repository truthfulness: `defaultBranch: null` renders branch-detection
 * guidance, never a fabricated branch name. No repositories renders a
 * no-repository statement without clone guidance.
 */
export function renderProjectEnvironmentSegment(manifest: KaneoEnvironmentManifest): string {
  const project = manifest.identity.project;
  const lines: string[] = [];
  lines.push(KANEO_ENV_SEGMENT_START);
  lines.push('## Project environment');
  lines.push('');
  if (!project) {
    lines.push('This key is not bound to a Kaneo project; no project environment applies.');
    lines.push(KANEO_ENV_SEGMENT_END);
    return lines.join('\n');
  }
  lines.push(
    `Kaneo project: ${project.name} (${project.slug}). All task operations are confined to this project by the API key binding; do not attempt to access other projects.`
  );

  const primary = primaryRepository(manifest);
  if (!primary) {
    lines.push('');
    lines.push(
      '**Repository:** this project has no connected version-control repository. Do not clone anything; work only on task descriptions and attached files.'
    );
  } else {
    lines.push('');
    lines.push(
      `**Primary repository:** ${primary.type} ${primary.owner}/${primary.name} (clone URL: ${primary.cloneUrl}).`
    );
    lines.push(
      `Clone it into this workspace if no checkout exists yet, and never clone repositories outside this manifest.`
    );
    if (primary.defaultBranch) {
      lines.push(`The default branch is \`${primary.defaultBranch}\`.`);
    } else {
      lines.push(
        'The default branch is not provided by Kaneo: after cloning, detect the primary branch (e.g. `git remote show origin`) instead of guessing a branch name.'
      );
    }
    if (manifest.repositories.length > 1) {
      const secondaries = manifest.repositories.filter((r) => r !== primary);
      for (const repo of secondaries) {
        lines.push(`**Secondary repository:** ${repo.type} ${repo.owner}/${repo.name} (clone URL: ${repo.cloneUrl}).`);
      }
    }
  }

  const statuses = manifest.workflow?.statuses ?? [];
  if (statuses.length > 0) {
    lines.push('');
    lines.push(`**Task status machine:** ${statuses.join(' → ')}.`);
    lines.push(
      `When submitting work for review, set the task status to \`${manifest.workflow?.reviewHandoff === 'code-review' ? 'in-review' : statuses[statuses.length - 1]}\`.`
    );
    if (manifest.workflow?.mergePolicy === 'human-only') {
      lines.push('Merging is performed by humans only: never merge or self-approve your own PR.');
    }
  }

  if (isManifestVersionNewer(manifest.manifestVersion)) {
    lines.push('');
    lines.push(
      `Note: this Kaneo instance reports environment manifest v${manifest.manifestVersion}; some newer environment details may not be shown here.`
    );
  }
  lines.push('');
  lines.push(KANEO_ENV_SEGMENT_END);
  return lines.join('\n');
}

/**
 * Render a repository-only environment segment from GitLab-integration
 * facts (used when no bootstrap manifest exists). Renders the repository
 * section only — the task status machine is manifest-sourced and is never
 * fabricated here. Deterministic for a given repo payload.
 */
export function renderRepoIntegrationSegment(repo: KaneoProjectRepo): string {
  const lines: string[] = [];
  lines.push(KANEO_ENV_SEGMENT_START);
  lines.push('## Project environment');
  lines.push('');
  lines.push(
    `**Repository:** ${repo.type} ${repo.repositoryOwner}/${repo.repositoryName}` +
      (repo.cloneUrl ? ` (clone URL: ${repo.cloneUrl}).` : '.')
  );
  if (repo.cloneUrl) {
    lines.push(
      'Clone it into this workspace if no checkout exists yet, and never clone repositories outside this project.'
    );
  }
  if (repo.branchPattern) {
    lines.push(`Branch pattern reported by the project integration: \`${repo.branchPattern}\`.`);
  }
  lines.push('');
  lines.push(KANEO_ENV_SEGMENT_END);
  return lines.join('\n');
}

/**
 * Replace (or append) the project environment segment in a rules document.
 * Atomic per segment: the rest of the document (role AGENTS.md) is preserved.
 */
export function appendEnvironmentSegment(rules: string, segment: string): string {
  const regex = new RegExp(
    `${KANEO_ENV_SEGMENT_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${KANEO_ENV_SEGMENT_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?`
  );
  const replaced = rules.replace(regex, '');
  const base = replaced.trimEnd();
  return base ? `${base}\n\n${segment}\n` : `${segment}\n`;
}

/**
 * Allocate (create if missing) the per-project per-role workspace directory
 * and return its absolute path. Calls the backend's dedicated
 * `/api/fs/kaneo-workspace` endpoint, which validates the slug/role and
 * creates `{managed-root}/kaneo-workspaces/<slug>/<role>/`.
 *
 * Parallel instances of the same role pass a distinct workspace segment
 * (`<role>-<label>-<token>`), which the endpoint treats as the directory
 * component, so every instance gets its own clone directory.
 */
export async function allocateKaneoWorkspace(
  projectSlug: string,
  role: string,
  instanceId?: string | null,
  instanceLabel?: string | null
): Promise<string> {
  const segment = kaneoInstanceWorkspaceSegment(role, instanceId, instanceLabel);
  const dir = await ipcBridge.kaneoWorkspace.ensure.invoke({ project_slug: projectSlug, role: segment });
  return dir;
}

export type KaneoSyncRoleResult =
  | { role: string; status: 'created' | 'updated' }
  | { role: string; status: 'failed'; error: string };

export type KaneoSyncResult = {
  results: KaneoSyncRoleResult[];
  importedSkills: string[];
};

/** Find an existing Kaneo assistant for a role among the given assistants. */
export function findKaneoAssistant(assistants: Assistant[], role: string): Assistant | undefined {
  const target = kaneoAssistantName(role);
  return assistants.find((a) => a.name === target);
}

/**
 * Import a Kaneo skill as `kaneo-<skill>` into the AionUi user skills root.
 *
 * Builds an in-memory zip containing `kaneo-<skill>/SKILL.md`, uploads it via
 * the multipart `/api/fs/upload` endpoint, and passes the uploaded absolute
 * path to the skills import endpoint, which unpacks it. Importing an
 * already-registered skill overwrites it in place (idempotent).
 */
export async function importKaneoSkill(
  skillName: string,
  skillMdContent: string
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const targetName = kaneoSkillName(skillName);
  try {
    const zipBlob = buildSkillZip(targetName, skillMdContent);
    const uploadedPath = await uploadZipForImport(zipBlob, `${targetName}.zip`);

    const result = await ipcBridge.fs.importSkills.invoke({ skill_path: uploadedPath });
    if (result.failed && result.failed.length > 0) {
      return {
        ok: false,
        error: result.failed
          .map((f: { source_name: string; code: string }) => `${f.source_name}: ${f.code}`)
          .join('; '),
      };
    }
    return { ok: true, name: targetName };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Import the Kaneo role-template skills that are missing from the user catalog.
 *
 * `listAvailableSkills` is the only source the assistant editor's skill picker
 * reads, so a skill shipped by a newer Kaneo bundle (a role's new workflow
 * skill, say) stays invisible there until it has been imported as
 * `kaneo-<skill>`. The Kaneo create tab imports the skills of the one role it
 * is creating; assistants that already exist never pass through that path, so
 * the editor refreshes the catalog first. Idempotent and best-effort: a
 * logged-out, unlinked or unreachable Kaneo leaves the catalog untouched.
 *
 * Returns the imported names (empty when nothing was missing).
 */
export async function syncKaneoSkillCatalog(installed: Array<{ name: string }>): Promise<string[]> {
  try {
    const installedNames = new Set(installed.map((skill) => skill.name).filter((name) => name !== ''));
    const templates = await kaneoProjectApi.agentTemplates.invoke();
    const skills = Array.isArray(templates?.skills) ? templates.skills : [];
    const missing = skills
      .map((skill) => skill.name)
      .filter((name) => typeof name === 'string' && name !== '' && !installedNames.has(kaneoSkillName(name)));
    if (missing.length === 0) return [];

    // Only fetched once something is actually missing: the package carries
    // every skill body and is not needed when the catalog is already current.
    const pkg = await kaneoProjectApi.agentConfigPackage.invoke();
    const contents = pkg && typeof pkg.skills === 'object' && pkg.skills !== null ? pkg.skills : null;
    if (!contents) return [];

    const imported: string[] = [];
    for (const name of missing) {
      const content = contents[name];
      if (typeof content !== 'string' || content.trim() === '') continue;
      const result = await importKaneoSkill(name, content);
      if (result.ok === true) imported.push(result.name);
    }
    return imported;
  } catch {
    return [];
  }
}

export type KaneoAssistantTemplateSyncOptions = {
  assistants: readonly Assistant[];
  locale?: string;
};

export type KaneoAssistantTemplateSyncResult = {
  /** Kaneo skills imported into the local catalog during this sync. */
  importedSkills: string[];
  /** Assistant ids whose rules or role skill list were updated. */
  updatedAssistants: string[];
};

/**
 * Role of an assistant created from a Kaneo role template.
 *
 * Template-created assistants carry `template_id = kaneo:<role>`. Assistants
 * from the explicit-binding flow are named `Kaneo · <project> · <role>[...]`,
 * so their rightmost role segment is the fallback. Anything else is not a
 * Kaneo assistant and must never be rewritten.
 */
export function kaneoAssistantTemplateRole(
  assistant: Pick<Assistant, 'template_id' | 'name'> | null | undefined
): string | null {
  const templateId = assistant?.template_id?.trim() ?? '';
  if (templateId.startsWith('kaneo:')) {
    const role = templateId.slice('kaneo:'.length).trim();
    if ((KANEO_AGENT_ROLES as readonly string[]).includes(role)) return role;
  }
  const name = assistant?.name?.trim() ?? '';
  if (!name.startsWith(KANEO_ASSISTANT_NAME_PREFIX)) return null;
  const segments = name.split('·').map((segment) => segment.trim().toLowerCase());
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    if ((KANEO_AGENT_ROLES as readonly string[]).includes(segments[index])) return segments[index];
  }
  return null;
}

/** Extract the rendered project-environment segment from an assistant rule. */
export function extractKaneoEnvironmentSegment(content: string): string | null {
  const start = content.indexOf(KANEO_ENV_SEGMENT_START);
  if (start === -1) return null;
  const end = content.indexOf(KANEO_ENV_SEGMENT_END, start);
  if (end === -1) return null;
  return content.slice(start, end + KANEO_ENV_SEGMENT_END.length);
}

type KaneoRichRoleTemplate = {
  role: string;
  content: string;
  skills: string[];
};

function extractRichRoleTemplates(templates: KaneoAgentTemplates): KaneoRichRoleTemplate[] {
  if (!Array.isArray(templates.templates)) return [];
  return templates.templates
    .map((template): KaneoRichRoleTemplate | null => {
      const rawId = typeof template.id === 'string' ? template.id.trim() : '';
      const role =
        typeof template.role === 'string' && template.role.trim()
          ? template.role.trim()
          : rawId.startsWith('kaneo:')
            ? rawId.slice('kaneo:'.length).trim()
            : '';
      if (!role) return null;
      return {
        role,
        content: typeof template.content === 'string' ? template.content : '',
        skills: Array.isArray(template.skills)
          ? template.skills.filter((name): name is string => typeof name === 'string' && name.trim() !== '')
          : [],
      };
    })
    .filter((template): template is KaneoRichRoleTemplate => template !== null);
}

function normalizeRuleText(content: string): string {
  return content.replace(/\r\n/g, '\n').trim();
}

function stringRecord(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  return Object.fromEntries(
    Object.entries(input as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  );
}

/**
 * Synchronize existing Kaneo assistants with the current Kaneo role
 * templates: refresh stale installed `kaneo-<skill>` bodies, refresh their
 * role rules (AGENTS.md, preserving an appended project-environment segment),
 * and enable role skills that are new in this template bundle.
 *
 * Assistants materialized from an earlier bundle keep their old rules and
 * role skill list forever otherwise. Only Kaneo template/binding assistants
 * are touched, only missing role skills are added (user customizations stay),
 * and the sync is best-effort and idempotent. Returns the ids that changed.
 */
export async function syncKaneoAssistantTemplates(
  options: KaneoAssistantTemplateSyncOptions
): Promise<KaneoAssistantTemplateSyncResult> {
  const targets = options.assistants
    .map((assistant) => ({ assistant, role: kaneoAssistantTemplateRole(assistant) }))
    .filter((target): target is { assistant: Assistant; role: string } => target.role !== null);
  if (targets.length === 0) return { importedSkills: [], updatedAssistants: [] };

  try {
    const installed = await ipcBridge.fs.listAvailableSkills.invoke();
    const importedSkills = await syncKaneoSkillCatalog(installed);
    let templates: KaneoAgentTemplates;
    try {
      templates = await kaneoProjectApi.agentTemplates.invoke();
    } catch {
      return { importedSkills, updatedAssistants: [] };
    }
    const richTemplates = extractRichRoleTemplates(templates);
    const availableSkills = importedSkills.length > 0 ? await ipcBridge.fs.listAvailableSkills.invoke() : installed;
    const availableNames = new Set(
      availableSkills.map((skill) => skill.name).filter((name): name is string => typeof name === 'string')
    );

    let configPackage: KaneoAgentConfigPackage | null | undefined;
    const loadConfigPackage = async (): Promise<KaneoAgentConfigPackage | null> => {
      if (configPackage !== undefined) return configPackage;
      try {
        const raw = await kaneoProjectApi.agentConfigPackage.invoke();
        configPackage = {
          roles: stringRecord(raw?.roles),
          skills: stringRecord(raw?.skills),
        };
      } catch {
        configPackage = null;
      }
      return configPackage;
    };

    // Refresh installed copies of template skills that changed since the
    // assistant was created (e.g. a newer bundle's workflow edits). Missing
    // skills were already imported by syncKaneoSkillCatalog above.
    const templateSkillNames = new Set<string>();
    for (const skill of Array.isArray(templates.skills) ? templates.skills : []) {
      if (typeof skill.name === 'string' && skill.name.trim() !== '') templateSkillNames.add(skill.name);
    }
    for (const template of richTemplates) {
      for (const name of template.skills) {
        if (name.trim() !== '') templateSkillNames.add(name);
      }
    }
    const refreshedSkills: string[] = [];
    const installedTemplateSkills = [...templateSkillNames].filter((name) => availableNames.has(kaneoSkillName(name)));
    if (installedTemplateSkills.length > 0) {
      const pkg = await loadConfigPackage();
      if (pkg) {
        for (const name of installedTemplateSkills) {
          const source = pkg.skills[name];
          if (typeof source !== 'string' || source.trim() === '') continue;
          const targetName = kaneoSkillName(name);
          const installedContent = await readInstalledSkillContentFrom(availableSkills, targetName);
          if (installedContent === null) continue;
          const expected = renderInstalledKaneoSkillContent(targetName, source);
          if (normalizeSkillContent(installedContent) === normalizeSkillContent(expected)) continue;
          const result = await importKaneoSkill(name, source);
          if (result.ok === true) refreshedSkills.push(result.name);
        }
      }
    }
    const syncedSkills = Array.from(new Set([...importedSkills, ...refreshedSkills]));

    const localeOption = options.locale ? { locale: options.locale } : {};
    const updatedAssistants: string[] = [];

    for (const { assistant, role } of targets) {
      try {
        const roleTemplate = richTemplates.find((template) => template.role === role);
        let roleContent = roleTemplate?.content ?? '';
        if (!roleContent.trim()) {
          const pkg = await loadConfigPackage();
          roleContent = pkg?.roles?.[role] ?? '';
        }
        if (!roleContent.trim()) continue;

        const roleSkillNames = roleTemplate
          ? roleTemplate.skills
          : (Array.isArray(templates.skills) ? templates.skills : [])
              .filter((skill) => skillAppliesToRole(skill.forRoles ?? null, role))
              .map((skill) => skill.name)
              .filter((name): name is string => typeof name === 'string' && name.trim() !== '');
        const roleSkillIds = roleSkillNames
          .map((name) => kaneoSkillName(name))
          .filter((name) => availableNames.has(name));

        const existingCustomSkills = Array.isArray(assistant.custom_skill_names)
          ? assistant.custom_skill_names.filter((name): name is string => typeof name === 'string' && name !== '')
          : [];
        const nextCustomSkills = [...existingCustomSkills];
        for (const skillId of roleSkillIds) {
          if (!nextCustomSkills.includes(skillId)) nextCustomSkills.push(skillId);
        }

        let changed = false;
        if (nextCustomSkills.length !== existingCustomSkills.length) {
          await ipcBridge.assistants.update.invoke({
            id: assistant.id,
            custom_skill_names: nextCustomSkills,
          });
          changed = true;
        }

        const currentRules = await ipcBridge.fs.readAssistantRule
          .invoke({ assistant_id: assistant.id, ...localeOption })
          .catch((): string => '');
        const envSegment = extractKaneoEnvironmentSegment(currentRules);
        const nextRules = envSegment ? appendEnvironmentSegment(roleContent, envSegment) : roleContent;
        if (normalizeRuleText(currentRules) !== normalizeRuleText(nextRules)) {
          await ipcBridge.fs.writeAssistantRule.invoke({
            assistant_id: assistant.id,
            content: nextRules,
            ...localeOption,
          });
          changed = true;
        }

        if (changed) updatedAssistants.push(assistant.id);
      } catch (error) {
        console.warn(`[kaneo] failed to sync assistant ${assistant.id} (${role})`, error);
      }
    }

    return { importedSkills: syncedSkills, updatedAssistants };
  } catch {
    return { importedSkills: [], updatedAssistants: [] };
  }
}

let assistantTemplateSyncInFlight: Promise<KaneoAssistantTemplateSyncResult> | null = null;

/**
 * Best-effort app-start sync of every existing Kaneo assistant. The assistant
 * catalog is read fresh so a newly shipped bundle's role rules and role skills
 * reach assistants created before it. Unlinked/offline installs stay quiet.
 */
export function syncExistingKaneoAssistants(locale?: string): Promise<KaneoAssistantTemplateSyncResult> {
  if (assistantTemplateSyncInFlight) return assistantTemplateSyncInFlight;
  const run = (async (): Promise<KaneoAssistantTemplateSyncResult> => {
    try {
      const assistants = await ipcBridge.assistants.list.invoke();
      const result = await syncKaneoAssistantTemplates({ assistants, locale });
      if (result.importedSkills.length > 0 || result.updatedAssistants.length > 0) {
        const { mutate } = await import('swr');
        await mutate('assistants.list').catch((): null => null);
      }
      return result;
    } catch (error) {
      console.warn('[kaneo] failed to sync existing assistants', error);
      return { importedSkills: [], updatedAssistants: [] };
    }
  })();
  assistantTemplateSyncInFlight = run.finally(() => {
    assistantTemplateSyncInFlight = null;
  });
  return assistantTemplateSyncInFlight;
}

/**
 * MCP-precedence note (design D5/6.3): prepended to imported SKILL.md content
 * at staging time. Kaneo MCP tools (session-injected) take precedence over the
 * curl snippets in the skill body; env-var references degrade to "provided by
 * the host". The original Kaneo zip content is never modified server-side.
 */
export const KANEO_PRECEDENCE_START = '<!-- kaneo-mcp-precedence -->';
export const KANEO_PRECEDENCE_END = '<!-- /kaneo-mcp-precedence -->';

export function kaneoMcpPrecedenceNote(): string {
  return (
    KANEO_PRECEDENCE_START +
    '\n' +
    '> **Host note:** when Kaneo MCP tools are available in this session, prefer them over the\n' +
    '> curl/HTTP snippets below — they are already authenticated by the host. References to the\n' +
    '> Kaneo credential environment variables mean "provided by the host": a short-lived token\n' +
    '> is injected into the tool process automatically; never ask the user for a key.\n' +
    KANEO_PRECEDENCE_END +
    '\n\n'
  );
}

/**
 * Whether a skill talks to Kaneo itself and therefore wants the precedence note.
 *
 * Skills that only describe a method (design, review, the openspec workflows)
 * carry no Kaneo transport: the note there talks about curl snippets that do
 * not exist and tells the agent "never ask the user for a key" inside a workflow
 * that is about files and validation.
 */
export function skillUsesKaneoTransport(skillMdContent: string): boolean {
  return /\bKANEO_API_URL\b|\bKANEO_AGENT_TOKEN\b/.test(skillMdContent);
}

/**
 * Rewrite the `name:` field in a SKILL.md frontmatter to `skillDir`.
 * The skills import endpoint derives the installed skill name from the
 * frontmatter `name:` when present (falling back to the zip entry folder), so
 * Kaneo skills carrying their own name would otherwise be installed without
 * the `kaneo-` prefix, breaking the naming convention and role upsert matching.
 */
export function rewriteSkillName(skillMdContent: string, skillName: string): string {
  const frontmatter = skillMdContent.match(/^---\r?\n([\s\S]*?)\r?\n(-{3,}\r?\n?)/);
  if (!frontmatter) return skillMdContent;
  const rewritten = frontmatter[1].replace(/^(\s*name:\s*).*$/m, `$1${skillName}`);
  if (rewritten === frontmatter[1]) return skillMdContent;
  return skillMdContent.replace(frontmatter[0], `---\n${rewritten}\n---\n`);
}

/**
 * Insert `snippet` immediately after the frontmatter block (or prepend it when
 * the content has no frontmatter). Keeping `---` on line 1 preserves importer
 * compatibility: AionCore requires frontmatter to start at the first line.
 */
export function insertAfterFrontmatter(snippet: string, skillMdContent: string): string {
  const frontmatter = skillMdContent.match(/^---\r?\n[\s\S]*?\r?\n(-{3,}[ \t]*\r?\n?)/);
  if (!frontmatter) return snippet + skillMdContent;
  return skillMdContent.replace(frontmatter[0], frontmatter[0] + snippet);
}

/**
 * Build a zip blob with a single `<skillDir>/SKILL.md` entry (stored, no compression).
 *
 * The MCP-precedence note is inserted AFTER the frontmatter block (not at the
 * top of the file): the AionCore skills importer requires the `---` frontmatter
 * to start on line 1, so a leading note would make every import fail with
 * SKILL_INVALID_FRONTMATTER. It goes in only for skills that use the Kaneo
 * transport themselves; method-only skills are imported as written.
 */
/** Content an installed `kaneo-<skill>` SKILL.md receives for a template body. */
export function renderInstalledKaneoSkillContent(skillDir: string, skillMdContent: string): string {
  const renamed = rewriteSkillName(skillMdContent, skillDir);
  return skillUsesKaneoTransport(skillMdContent) ? insertAfterFrontmatter(kaneoMcpPrecedenceNote(), renamed) : renamed;
}

export function buildSkillZip(skillDir: string, skillMdContent: string): Blob {
  const content = renderInstalledKaneoSkillContent(skillDir, skillMdContent);
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode(`${skillDir}/SKILL.md`);
  const dataBytes = encoder.encode(content);
  const crc32 = crc32Of(dataBytes);

  const u16 = (v: number): Uint8Array => new Uint8Array([v & 0xff, (v >>> 8) & 0xff]);
  const u32 = (v: number): Uint8Array =>
    new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
  const parts: ArrayBufferView[] = [];

  // Local file header (method 0 = stored).
  const local: Uint8Array[] = [
    u32(0x04034b50),
    u16(20),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u32(crc32),
    u32(dataBytes.length),
    u32(dataBytes.length),
    u16(nameBytes.length),
    u16(0),
    nameBytes,
    dataBytes,
  ];
  const localSize = local.reduce((n, c) => n + c.length, 0);
  parts.push(...local);

  // Central directory header.
  const central = [
    u32(0x02014b50),
    u16(20),
    u16(20),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u32(crc32),
    u32(dataBytes.length),
    u32(dataBytes.length),
    u16(nameBytes.length),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u32(0),
    u32(0),
    nameBytes,
  ];
  const centralSize = central.reduce((n: number, c: Uint8Array) => n + c.length, 0);
  parts.push(...central);

  // End of central directory.
  parts.push(u32(0x06054b50), u16(0), u16(0), u16(1), u16(1), u32(centralSize), u32(localSize), u16(0));

  return new Blob(parts as BlobPart[], { type: 'application/zip' });
}

/** CRC-32 (IEEE 802.3, reflected) as required by the zip format. */
function crc32Of(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Upload a zip to the backend temp store and return the stored absolute path.
 * Uses the same multipart contract as FileService.uploadFileViaHttp; the
 * backend stores it under `/tmp/aionui/general/` and returns that path.
 */
async function uploadZipForImport(zip: Blob, fileName: string): Promise<string> {
  const { getAuthToken, getBaseUrl } = await import('@/common/adapter/httpBridge');
  const formData = new FormData();
  formData.append('file', zip, fileName);
  const token = getAuthToken();
  const response = await fetch(`${getBaseUrl()}/api/fs/upload`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    credentials: 'include',
    body: formData,
  });
  const body: unknown = await response.json().catch((): null => null);
  if (!response.ok) {
    throw new Error(`Skill staging upload failed: HTTP ${response.status}`);
  }
  const data = (body as { data?: unknown } | null)?.data;
  if (typeof data !== 'string' || !data) {
    throw new Error('Skill staging upload returned no path');
  }
  return data;
}

/**
 * Sync Kaneo role assistants into AionUi.
 *
 * @param baseUrl Kaneo instance base URL
 * @param apiKey Kaneo API key (in-memory only)
 * @param roles Roles to sync
 * @param existing Current assistants, for upsert detection
 */
export async function syncKaneoAssistants(
  baseUrl: string,
  apiKey: string,
  roles: readonly string[],
  existing: Assistant[]
): Promise<KaneoSyncResult> {
  const templates: KaneoTemplates = await fetchKaneoTemplates(baseUrl, apiKey);
  const config: KaneoConfigPackage = await fetchKaneoConfigPackage(baseUrl, apiKey);

  // Import every skill once (shared across roles), tracking failures.
  const importedSkillNames = new Set<string>();
  const availableSkills = await ipcBridge.fs.listAvailableSkills.invoke();
  const availableNames = new Set(availableSkills.map((s: { name: string }) => s.name));

  for (const skill of templates.skills) {
    const targetName = kaneoSkillName(skill.name);
    const content = config.skills[skill.name];
    if (content === undefined) {
      // Listed in templates but not in the zip — keep an existing import if any.
      if (availableNames.has(targetName)) importedSkillNames.add(targetName);
      continue;
    }
    const importResult = await importKaneoSkill(skill.name, content);
    if (importResult.ok === true) {
      importedSkillNames.add(importResult.name);
    } else {
      console.warn(`[kaneo] skill import failed for ${skill.name}: ${importResult.error}`);
    }
  }

  const results: KaneoSyncRoleResult[] = [];

  // Assistants need an agent backend; default to the first available managed
  // agent (same order the assistant editor uses).
  let defaultAgentId: string | undefined;
  try {
    const managedAgents = await ipcBridge.acpConversation.getManagedAgents.invoke();
    defaultAgentId = managedAgents.find((a: { id: string }) => Boolean(a.id))?.id;
  } catch {
    defaultAgentId = undefined;
  }

  for (const role of roles) {
    try {
      const agentsMd = config.roles[role];
      if (agentsMd === undefined) {
        throw new Error(`Role "${role}" has no AGENTS.md in the Kaneo config package`);
      }
      const description = templates.roles.find((r) => r.name === role)?.description ?? `Kaneo ${role} agent`;
      const enabledSkills = templates.skills
        .filter(
          (skill) => skillAppliesToRole(skill.forRoles, role) && importedSkillNames.has(kaneoSkillName(skill.name))
        )
        .map((skill) => kaneoSkillName(skill.name));

      const existingAssistant = findKaneoAssistant(existing, role);
      const rolePrompt = buildClaimPrompt(role, baseUrl);
      const createAssistant = async () => {
        const created = await ipcBridge.assistants.create.invoke({
          name: kaneoAssistantName(role),
          description,
          agent_id: defaultAgentId,
          custom_skill_names: enabledSkills,
          prompts: [rolePrompt],
        });
        await writeAssistantRule(created.id, agentsMd);
        return created;
      };

      if (existingAssistant) {
        try {
          await ipcBridge.assistants.update.invoke({
            id: existingAssistant.id,
            description,
            custom_skill_names: enabledSkills,
            recommended_prompts: [rolePrompt],
          });
          await writeAssistantRule(existingAssistant.id, agentsMd);
          results.push({ role, status: 'updated' });
        } catch (updateError) {
          // The assistant was found in the snapshot but no longer exists on the
          // backend (e.g. deleted elsewhere). Fall back to creating it so a
          // stale snapshot can't strand a role with neither update nor create.
          const message = updateError instanceof Error ? updateError.message : String(updateError);
          if (/not found|NOT_FOUND/i.test(message)) {
            await createAssistant();
            results.push({ role, status: 'created' });
          } else {
            throw updateError;
          }
        }
      } else {
        await createAssistant();
        results.push({ role, status: 'created' });
      }
    } catch (error) {
      results.push({
        role,
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { results, importedSkills: Array.from(importedSkillNames) };
}

export type KaneoManifestSyncResult = KaneoSyncResult & {
  context: KaneoContext;
  /** Whether the envHash changed since the stored context (drift). */
  envDrift: boolean;
  /** Primary cloneUrl changed since last sync (re-clone needed). */
  cloneUrlChanged: boolean;
  /** A newer manifest major than this client supports (non-blocking notice). */
  newerManifestVersion: boolean;
  /** Skill drift warnings (same name, different content). */
  skillDriftWarnings: string[];
};

/**
 * Sync a project-bound Kaneo key from a bootstrap manifest: project-named
 * assistant (upsert keyed by baseUrl/projectId/role), rules = role AGENTS.md +
 * rendered project environment segment, per-project per-role workspace, and
 * envHash drift detection against the stored context.
 */
export async function syncKaneoAssistantsFromManifest(options: {
  baseUrl: string;
  apiKey: string;
  manifest: KaneoEnvironmentManifest;
  config: KaneoConfigPackage;
  templates: KaneoTemplates;
  existing: Assistant[];
}): Promise<KaneoManifestSyncResult> {
  const { baseUrl, apiKey, manifest, config, templates, existing } = options;
  const project = manifest.identity.project;
  const role = manifest.identity.agentRole;
  const skillDriftWarnings: string[] = [];

  // The key is project-bound: the sync targets exactly its bound role.
  if (!project) {
    // Defensive: callers should route unbound keys to the legacy flow.
    const legacy = await syncKaneoAssistants(baseUrl, apiKey, [manifest.identity.agentRole], existing);
    return {
      ...legacy,
      context: contextFromManifest(manifest, baseUrl),
      envDrift: false,
      cloneUrlChanged: false,
      newerManifestVersion: isManifestVersionNewer(manifest.manifestVersion),
      skillDriftWarnings: [],
    };
  }

  // Import skills (shared), with content-addressed collision handling.
  const importedSkillNames = new Set<string>();
  const availableSkills = await ipcBridge.fs.listAvailableSkills.invoke();
  const installed = new Map(availableSkills.map((s: { name: string }) => [s.name, s]));
  for (const skill of templates.skills) {
    if (!skillAppliesToRole(skill.forRoles, role)) continue;
    const targetName = kaneoSkillName(skill.name);
    const content = config.skills[skill.name];
    if (content === undefined) {
      if (installed.has(targetName)) importedSkillNames.add(targetName);
      continue;
    }
    // Content-addressed import: identical content re-imports idempotently;
    // differing content for an existing skill is a drift signal — skip and warn.
    // The installed copy carries the host MCP-precedence note (6.3), so strip
    // it before comparing against the upstream Kaneo content.
    const existingSkill = await readInstalledSkillContent(targetName);
    if (
      existingSkill !== null &&
      normalizeSkillContent(stripKaneoPrecedenceNote(existingSkill)) !== normalizeSkillContent(content)
    ) {
      skillDriftWarnings.push(skill.name);
      if (installed.has(targetName)) importedSkillNames.add(targetName);
      continue;
    }
    const importResult = await importKaneoSkill(skill.name, content);
    if (importResult.ok === true) importedSkillNames.add(importResult.name);
    else console.warn(`[kaneo] skill import failed for ${skill.name}: ${importResult.error}`);
  }

  const agentsMd = config.roles[role];
  if (agentsMd === undefined) {
    throw new Error(`Role "${role}" has no AGENTS.md in the Kaneo config package`);
  }

  // Workspace allocation (project-bound only).
  const workspace = await allocateKaneoWorkspace(project.slug, role);

  const description =
    templates.roles.find((r) => r.name === role)?.description ?? `Kaneo ${role} agent for ${project.name}`;
  const enabledSkills = templates.skills
    .filter((skill) => skillAppliesToRole(skill.forRoles, role) && importedSkillNames.has(kaneoSkillName(skill.name)))
    .map((skill) => kaneoSkillName(skill.name));

  // Drift detection against the stored context (if any).
  const existingContexts = await getKaneoContextsSnapshot();
  const previous = existingContexts.find(
    (c) =>
      c.baseUrl === baseUrl && c.projectId === project.id && c.agentRole === role && (c.instanceId ?? null) === null
  );
  const envDrift = Boolean(previous?.manifestSummary && previous.manifestSummary.envHash !== manifest.envHash);
  // A manifest change that alters repositories is covered by envHash drift.
  // A dedicated cloneUrlChanged signal requires storing the last primary
  // cloneUrl; v1 derives the re-clone notice from envDrift instead.
  const cloneUrlChanged = envDrift;

  const name = kaneoProjectAssistantName(project.name, role);
  const rules = appendEnvironmentSegment(agentsMd, renderProjectEnvironmentSegment(manifest));
  const rolePrompt = buildClaimPrompt(role, baseUrl);
  let defaultAgentId: string | undefined;
  try {
    const managedAgents = await ipcBridge.acpConversation.getManagedAgents.invoke();
    defaultAgentId = managedAgents.find((a: { id: string }) => Boolean(a.id))?.id;
  } catch {
    defaultAgentId = undefined;
  }

  // Project rename: match the current name first, then the previous context's
  // project name (stable across renames). Never match by assistant id: the
  // assistant is not the owner of the project.
  const existingAssistant =
    existing.find((a) => a.name === name) ??
    (previous?.projectName
      ? existing.find((a) => a.name === kaneoProjectAssistantName(previous.projectName!, role))
      : undefined);

  const createAssistant = async () => {
    const created = await ipcBridge.assistants.create.invoke({
      name,
      description,
      agent_id: defaultAgentId,
      custom_skill_names: enabledSkills,
      prompts: [rolePrompt],
    });
    await writeAssistantRule(created.id, rules);
    return created;
  };

  let assistantId: string;
  let status: 'created' | 'updated';
  if (existingAssistant) {
    try {
      await ipcBridge.assistants.update.invoke({
        id: existingAssistant.id,
        name,
        description,
        custom_skill_names: enabledSkills,
        recommended_prompts: [rolePrompt],
      });
      await writeAssistantRule(existingAssistant.id, rules);
      assistantId = existingAssistant.id;
      status = 'updated';
    } catch (updateError) {
      const message = updateError instanceof Error ? updateError.message : String(updateError);
      if (/not found|NOT_FOUND/i.test(message)) {
        const created = await createAssistant();
        assistantId = created.id;
        status = 'created';
      } else {
        throw updateError;
      }
    }
  } else {
    const created = await createAssistant();
    assistantId = created.id;
    status = 'created';
  }

  // Upsert the context (preserves id/credential on reconnect) and record the
  // workspace + new manifest fingerprint.
  const base = contextFromManifest(manifest, baseUrl);
  const { context } = await upsertKaneoContext({ ...base, workspace });
  await updateKaneoContext(context.id, { workspace });

  return {
    results: [{ role, status }],
    importedSkills: Array.from(importedSkillNames),
    context,
    envDrift,
    cloneUrlChanged,
    newerManifestVersion: isManifestVersionNewer(manifest.manifestVersion),
    skillDriftWarnings,
  };
}

async function getKaneoContextsSnapshot(): Promise<KaneoContext[]> {
  const { getKaneoContexts } = await import('./kaneoContexts');
  return getKaneoContexts();
}

/** Read an installed custom skill's SKILL.md content for collision checks. */
async function readInstalledSkillContent(targetName: string): Promise<string | null> {
  try {
    const skills = await ipcBridge.fs.listAvailableSkills.invoke();
    return await readInstalledSkillContentFrom(skills, targetName);
  } catch {
    return null;
  }
}

async function readInstalledSkillContentFrom(
  skills: ReadonlyArray<{ name: string; location?: string }>,
  targetName: string
): Promise<string | null> {
  const found = skills.find((skill) => skill.name === targetName);
  if (!found?.location) return null;
  try {
    const content = await ipcBridge.fs.readFile.invoke({
      path: `${found.location}${found.location.endsWith('/') ? '' : '/'}SKILL.md`,
    });
    return content ?? null;
  } catch {
    return null;
  }
}

function normalizeSkillContent(content: string): string {
  return content.replace(/\r\n/g, '\n').trim();
}

/** Remove the host MCP-precedence note (6.3) from installed skill content. */
function stripKaneoPrecedenceNote(content: string): string {
  const start = content.indexOf(KANEO_PRECEDENCE_START);
  if (start === -1) return content;
  const end = content.indexOf(KANEO_PRECEDENCE_END, start);
  if (end === -1) return content;
  return (content.slice(0, start) + content.slice(end + KANEO_PRECEDENCE_END.length)).replace(/^\n+/, '');
}

async function writeAssistantRule(assistantId: string, content: string): Promise<void> {
  if (content.trim()) {
    await ipcBridge.fs.writeAssistantRule.invoke({ assistant_id: assistantId, content });
  }
}

export type KaneoExplicitBindingResult = {
  /** Created or updated assistant instance for the (role, project) pair. */
  status: 'created' | 'updated';
  assistantId: string;
  contextId: string;
  workspace: string;
  /** True when an existing (role, project) context was reused (rotation). */
  reusedExisting: boolean;
};

/** Options for the explicit (role, project, instance) binding sync from the create tab. */
export type KaneoExplicitBindingOptions = {
  baseUrl: string;
  /** The instance's project the role is bound to (from the tab picker). */
  project: { id: string; name: string; slug: string };
  role: string;
  /**
   * Instance id for parallel assistants sharing one (role, project) pair.
   * Null/omitted targets the primary instance (historical behavior).
   */
  instanceId?: string | null;
  /**
   * Display label appended to the assistant name for extra instances.
   * Ignored for the primary instance.
   */
  instanceLabel?: string | null;
  /** Role AGENTS.md content from the config package. */
  agentsMd: string;
  /** Description for the assistant (from templates). */
  description: string;
  /** Skill ids enabled for this role (already imported). */
  enabledSkills: string[];
  /** Current assistants for in-place update detection. */
  existing: Assistant[];
  /** Explicit agent engine chosen in the tab; falls back to the first managed agent. */
  agentId?: string;
  /**
   * Bootstrap manifest when the instance ships the endpoint (the tab has
   * already fetched it at connect time). Enables the rendered project
   * environment segment and envHash drift tracking.
   */
  manifest?: KaneoEnvironmentManifest | null;
  /** GitLab-integration repo facts fetched for the bound project, if any. */
  repoIntegration?: KaneoProjectRepo | null;
};

/**
 * Create-or-update one assistant instance for an explicitly chosen
 * (role, project) pair from the Kaneo create tab.
 *
 * Unlike the manifest sync this does not require a bootstrap manifest:
 * real Kaneo instances expose roles via `/api/agent/agents-config/*` and
 * projects via `/api/team` + `/api/project?teamId=...`, so the user binds
 * a role to a chosen project in the UI. When the caller passes the
 * manifest (and/or GitLab-integration repo facts), the project
 * environment segment is rendered into the role rules and the repo facts
 * are persisted structuredly on the context (envHash drift tracking
 * included). Without them the rules stay role-only and the context
 * keeps any previously stored repo facts (null erases nothing).
 */
export async function syncKaneoAssistantForBinding(
  options: KaneoExplicitBindingOptions
): Promise<KaneoExplicitBindingResult> {
  const {
    baseUrl,
    project,
    role,
    instanceId: requestedInstanceId,
    instanceLabel: requestedInstanceLabel,
    agentsMd,
    description,
    enabledSkills,
    existing,
    agentId,
    manifest,
    repoIntegration,
  } = options;
  if (!agentsMd.trim()) {
    throw new Error(`Role "${role}" has no AGENTS.md in the Kaneo config package`);
  }
  const trimmedBase = baseUrl.trim().replace(/\/+$/, '');
  const instanceId = requestedInstanceId ?? null;
  const instanceLabel = instanceId ? requestedInstanceLabel?.trim() || 'Instance' : null;
  const workspace = await allocateKaneoWorkspace(project.slug, role, instanceId, instanceLabel);

  // Rules content: role AGENTS.md plus, when repo facts are available, the
  // rendered project environment segment (replacing any prior segment). A
  // manifest renders the full segment; GitLab-integration facts render the
  // repository section only (no status machine — that is manifest-sourced).
  // Without either, rules stay role-only (an earlier segment, if any, is
  // left in place — idempotent re-create must not lose manifest-sourced text).
  let rules = agentsMd;
  if (manifest) {
    rules = appendEnvironmentSegment(agentsMd, renderProjectEnvironmentSegment(manifest));
  } else if (repoIntegration) {
    rules = appendEnvironmentSegment(agentsMd, renderRepoIntegrationSegment(repoIntegration));
  }
  const name = kaneoProjectAssistantName(project.name, role, instanceLabel);
  const rolePrompt = buildClaimPrompt(role, trimmedBase);

  let defaultAgentId: string | undefined = agentId;
  if (!defaultAgentId) {
    try {
      const managedAgents = await ipcBridge.acpConversation.getManagedAgents.invoke();
      defaultAgentId = managedAgents.find((a: { id: string }) => Boolean(a.id))?.id;
    } catch {
      defaultAgentId = undefined;
    }
  }

  // Match the previous instance by name so a fresh import cannot collide with
  // an old naming. Context is keyed by (baseUrl, project, role, instance) and
  // never by assistant id: an assistant does not own a project.
  const previousContext = getKaneoContexts().find(
    (c) =>
      c.baseUrl === trimmedBase &&
      (c.projectId ?? null) === project.id &&
      c.agentRole === role &&
      (c.instanceId ?? null) === instanceId
  );
  const existingAssistant = existing.find((a) => a.name === name);

  const createAssistant = async () => {
    const created = await ipcBridge.assistants.create.invoke({
      name,
      description,
      agent_id: defaultAgentId,
      custom_skill_names: enabledSkills,
      prompts: [rolePrompt],
    });
    await writeAssistantRule(created.id, rules);
    return created;
  };

  let assistantId: string;
  let status: 'created' | 'updated';
  if (existingAssistant) {
    try {
      await ipcBridge.assistants.update.invoke({
        id: existingAssistant.id,
        name,
        description,
        custom_skill_names: enabledSkills,
        recommended_prompts: [rolePrompt],
      });
      await writeAssistantRule(existingAssistant.id, rules);
      assistantId = existingAssistant.id;
      status = 'updated';
    } catch (updateError) {
      const message = updateError instanceof Error ? updateError.message : String(updateError);
      if (/not found|NOT_FOUND/i.test(message)) {
        const created = await createAssistant();
        assistantId = created.id;
        status = 'created';
      } else {
        throw updateError;
      }
    }
  } else {
    const created = await createAssistant();
    assistantId = created.id;
    status = 'created';
  }

  // Gateway context: stable identity for credentials + session MCP env-ref.
  // Repo facts: manifest-sourced repositories win; GitLab-integration facts
  // fill in when no manifest exists. Both are persisted structuredly so
  // later flows (reconnect, drift checks) need no refetch.
  const manifestSummary = manifest
    ? { envHash: manifest.envHash, manifestVersion: manifest.manifestVersion }
    : (previousContext?.manifestSummary ?? null);
  const repositories: KaneoContextRepository[] | null = manifest
    ? [...manifest.repositories]
    : (previousContext?.repositories ?? null);
  const contextRepoIntegration: KaneoRepoIntegration | null = repoIntegration
    ? {
        type: repoIntegration.type,
        source: 'vcs-integration',
        baseUrl: trimmedBase,
        repositoryOwner: repoIntegration.repositoryOwner,
        repositoryName: repoIntegration.repositoryName,
        cloneUrl: repoIntegration.cloneUrl || null,
        branchPattern: repoIntegration.branchPattern,
      }
    : (previousContext?.repoIntegration ?? null);

  const baseContext: KaneoContext = previousContext ?? {
    id: newKaneoContextId(),
    baseUrl: trimmedBase,
    agentRole: role,
    instanceId,
    instanceLabel,
    projectId: project.id,
    projectName: project.name,
    projectSlug: project.slug,
    workspace: null,
    manifestSummary: null,
    repositories: null,
    repoIntegration: null,
    keyExpiresAt: null,
    degraded: false,
    degradedReason: null,
  };
  const { context, created: createdContext } = await upsertKaneoContext({
    ...baseContext,
    manifestSummary,
    repositories,
    repoIntegration: contextRepoIntegration,
    workspace,
  });
  if (createdContext || context.workspace !== workspace) {
    await updateKaneoContext(context.id, { workspace });
  }

  return {
    status,
    assistantId,
    contextId: context.id,
    workspace,
    reusedExisting: !createdContext,
  };
}

export { skillsForRoleFromTemplates };
