/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// Assistant project resolution.
//
// An assistant never owns a project. The authoritative chain is:
//   assistant -> Kaneo team roster -> team projects -> selected project
// A context remains a (project, role) execution configuration and workspace
// cache, but it is no longer an `assistantId -> projectId` binding.

import { ipcBridge } from '@/common';
import { configService } from '@/common/config/configService';
import type { KaneoProject, KaneoTeam, KaneoTeamAgent } from '@/common/types/kaneoProjects';
import { kaneoProjectApi } from '@/renderer/services/kaneoProject/api';
import { getKaneoContexts, newKaneoContextId, upsertKaneoContext, type KaneoContext } from './kaneoContexts';

export type KaneoAssistantRoleHint = {
  template_id?: string;
  context?: string;
  name?: string;
};

export type KaneoAssistantProjectResolution =
  | { status: 'no-team'; team: null; projects: []; project: null; context: null }
  | { status: 'unlinked'; team: KaneoTeam; projects: []; project: null; context: null }
  | { status: 'no-project'; team: KaneoTeam; projects: []; project: null; context: null }
  | { status: 'needs-selection'; team: KaneoTeam; projects: KaneoProject[]; project: null; context: null }
  | { status: 'resolved'; team: KaneoTeam; projects: KaneoProject[]; project: KaneoProject; context: KaneoContext };

const KANEO_ROLES = new Set([
  'coding',
  'product-design',
  'architecture-design',
  'ui-design',
  'devops',
  'testing',
  'code-review',
]);

const PRESET_ROLE_MARKERS: Array<[RegExp, string]> = [
  [/code\s*review\s*agent/i, 'code-review'],
  [/architecture\s*design\s*agent/i, 'architecture-design'],
  [/product\s*design\s*agent/i, 'product-design'],
  [/ui\s*design\s*agent/i, 'ui-design'],
  [/devops\s*agent/i, 'devops'],
  [/testing\s*agent/i, 'testing'],
  [/coding\s*agent/i, 'coding'],
];

/**
 * Resolve the Kaneo agent role for an assistant.
 *
 * The role is execution metadata, not a project binding. Kaneo-created
 * assistants carry `template_id = kaneo:<role>`. Custom assistants fall back to
 * the role marker in their preset context, then to `coding`.
 */
export function resolveAssistantKaneoRole(assistant?: KaneoAssistantRoleHint | null): string {
  const templateId = assistant?.template_id?.trim();
  const templateRole = templateId?.startsWith('kaneo:') ? templateId.slice('kaneo:'.length) : undefined;
  if (templateRole && KANEO_ROLES.has(templateRole)) return templateRole;

  const preset = assistant?.context ?? '';
  for (const [marker, role] of PRESET_ROLE_MARKERS) {
    if (marker.test(preset)) return role;
  }
  // Imported assistants are named `Kaneo · <project> · <role>[ · <label>]`.
  // Scan from the right so an instance label cannot mask the role.
  const segments = (assistant?.name ?? '').split('·').map((segment) => segment.trim().toLowerCase());
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    if (KANEO_ROLES.has(segments[index])) return segments[index];
  }
  return 'coding';
}

export function getTeamProjectSelection(teamId: string): string | undefined {
  const selections = configService.get('kaneo.teamProjectSelections');
  return selections?.[teamId];
}

export async function setTeamProjectSelection(teamId: string, projectId: string): Promise<void> {
  const selections = { ...configService.get('kaneo.teamProjectSelections') };
  selections[teamId] = projectId;
  await configService.set('kaneo.teamProjectSelections', selections);
}

function pickProject(
  team: KaneoTeam,
  projects: KaneoProject[],
  preferredProjectId?: string | null
): KaneoProject | null {
  const wanted = preferredProjectId ?? getTeamProjectSelection(team.id);
  if (wanted) {
    const selected = projects.find((project) => project.id === wanted);
    if (selected) return selected;
  }
  return projects.length === 1 ? projects[0] : null;
}

async function resolveBaseUrl(): Promise<string> {
  try {
    const status = await kaneoProjectApi.status.invoke();
    if (status?.baseUrl) return status.baseUrl;
  } catch {
    // Fall through to the last known value.
  }
  return configService.get('kaneo.lastBaseUrl') ?? getKaneoContexts().find((context) => context.baseUrl)?.baseUrl ?? '';
}

async function ensureWorkspace(project: KaneoProject, role: string, existing?: KaneoContext): Promise<string | null> {
  if (existing?.workspace) return existing.workspace;
  try {
    return await ipcBridge.kaneoWorkspace.ensure.invoke({ project_slug: project.slug, role });
  } catch (error) {
    console.warn('[kaneo] failed to prepare project workspace', error);
    return null;
  }
}

async function buildProjectContext(
  project: KaneoProject,
  role: string,
  baseUrl: string,
  existing?: KaneoContext
): Promise<KaneoContext> {
  const workspace = await ensureWorkspace(project, role, existing);
  const context: KaneoContext = {
    id: existing?.id ?? newKaneoContextId(),
    baseUrl: baseUrl || existing?.baseUrl || '',
    agentRole: role,
    instanceId: existing?.instanceId ?? null,
    instanceLabel: existing?.instanceLabel ?? null,
    projectId: project.id,
    projectName: project.name,
    projectSlug: project.slug,
    workspace,
    manifestSummary: existing?.manifestSummary ?? null,
    repositories: existing?.repositories ?? null,
    repoIntegration: existing?.repoIntegration ?? null,
    keyExpiresAt: existing?.keyExpiresAt ?? null,
    degraded: false,
    degradedReason: null,
  };
  const { context: persisted } = await upsertKaneoContext(context);
  return persisted;
}

/**
 * Resolve a project for an assistant inside one known team. Team runtimes use
 * this path because the team id is already authoritative.
 */
export async function resolveTeamProjectContext(
  team: KaneoTeam,
  assistant: KaneoAssistantRoleHint | null | undefined,
  preferredProjectId?: string | null
): Promise<KaneoAssistantProjectResolution> {
  const role = resolveAssistantKaneoRole(assistant);
  const projects = (await kaneoProjectApi.projects.invoke({ teamId: team.id })).projects;
  const project = pickProject(team, projects, preferredProjectId);
  if (!project) {
    if (projects.length === 0) {
      return { status: 'no-project', team, projects: [], project: null, context: null };
    }
    return {
      status: 'needs-selection',
      team,
      projects,
      project: null,
      context: null,
    };
  }
  const baseUrl = await resolveBaseUrl();
  if (!baseUrl) {
    return { status: 'unlinked', team, projects: [], project: null, context: null };
  }
  const existing = getKaneoContexts().find(
    (context) => context.projectId === project.id && context.agentRole === role && context.baseUrl === baseUrl
  );
  const context = await buildProjectContext(project, role, baseUrl, existing);
  return { status: 'resolved', team, projects, project, context };
}

/** Resolve the assistant's team from the Kaneo roster, then its team project. */
export async function resolveAssistantProjectContext(
  assistantId: string,
  assistant?: KaneoAssistantRoleHint | null,
  preferredProjectId?: string | null
): Promise<KaneoAssistantProjectResolution> {
  const teams = await kaneoProjectApi.teams.invoke();
  const rosters = await Promise.all(
    teams.map(
      async (team): Promise<{ team: KaneoTeam; agents: KaneoTeamAgent[] }> => ({
        team,
        agents: await kaneoProjectApi.teamAgents.invoke({ teamId: team.id }).catch((): KaneoTeamAgent[] => []),
      })
    )
  );
  const memberships = rosters.filter(({ agents }) =>
    agents.some((agent) => agent.isMine && agent.localAssistantId === assistantId)
  );
  const membership = memberships.find(({ team }) => Boolean(getTeamProjectSelection(team.id))) ?? memberships[0];
  if (!membership) {
    return { status: 'no-team', team: null, projects: [], project: null, context: null };
  }
  return resolveTeamProjectContext(membership.team, assistant, preferredProjectId);
}
