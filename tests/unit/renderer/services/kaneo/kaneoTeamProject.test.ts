/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Assistant project resolution: assistant -> Kaneo team roster -> team
 * projects -> selected project. The assistant must never carry a project id.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KaneoProject, KaneoTeam, KaneoTeamAgent } from '@/common/types/kaneoProjects';

const configValues = new Map<string, unknown>();
const configServiceMock = vi.hoisted(() => ({
  get: vi.fn((key: string) => configValues.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    configValues.set(key, value);
  }),
  remove: vi.fn(async (key: string) => {
    configValues.delete(key);
  }),
  subscribe: vi.fn(() => () => {}),
}));

const ensureWorkspaceMock = vi.hoisted(() =>
  vi.fn(async ({ project_slug, role }: { project_slug: string; role: string }) => {
    return `/managed/kaneo-workspaces/${project_slug}/${role}`;
  })
);

vi.mock('@/common/config/configService', () => ({ configService: configServiceMock }));
vi.mock('@/common', () => ({ ipcBridge: { kaneoWorkspace: { ensure: { invoke: ensureWorkspaceMock } } } }));

const kaneoProjectApiMock = vi.hoisted(() => ({
  teams: { invoke: vi.fn() },
  projects: { invoke: vi.fn() },
  teamAgents: { invoke: vi.fn() },
  status: { invoke: vi.fn() },
}));
vi.mock('@/renderer/services/kaneoProject/api', () => ({ kaneoProjectApi: kaneoProjectApiMock }));

import {
  getTeamProjectSelection,
  resolveAssistantKaneoRole,
  resolveAssistantProjectContext,
  setTeamProjectSelection,
} from '@/renderer/services/kaneo/kaneoTeamProject';

const team = (overrides: Partial<KaneoTeam> = {}): KaneoTeam => ({
  id: 'team-1',
  name: 'gt-dev',
  slug: 'gt-dev',
  description: null,
  role: null,
  memberCount: 1,
  projectCount: 1,
  ownerUserId: 'u1',
  createdAt: null,
  archivedAt: null,
  isDefault: true,
  ...overrides,
});

const project = (overrides: Partial<KaneoProject> = {}): KaneoProject => ({
  id: 'proj-1',
  teamId: 'team-1',
  slug: 'ki-agent-v2',
  icon: null,
  name: 'Ki Agent V2',
  description: null,
  createdAt: null,
  isPublic: null,
  archivedAt: null,
  position: null,
  lastTaskNumber: null,
  ...overrides,
});

const rosterEntry = (overrides: Partial<KaneoTeamAgent> = {}): KaneoTeamAgent => ({
  id: 'agent-1',
  name: 'Coder01',
  ownerUserId: 'u1',
  ownerName: 'me',
  joinedAt: '2026-01-01T00:00:00Z',
  isMine: true,
  localAssistantId: 'ast-1',
  ...overrides,
});

function mockTeams(teams: KaneoTeam[], rosters: Record<string, KaneoTeamAgent[]>): void {
  kaneoProjectApiMock.teams.invoke.mockResolvedValue(teams);
  kaneoProjectApiMock.teamAgents.invoke.mockImplementation(async ({ teamId }: { teamId: string }) => {
    return rosters[teamId] ?? [];
  });
}

beforeEach(() => {
  configValues.clear();
  vi.clearAllMocks();
  kaneoProjectApiMock.status.invoke.mockResolvedValue({ baseUrl: 'http://kaneo' });
  kaneoProjectApiMock.projects.invoke.mockResolvedValue({ projects: [], defaultTeamId: null });
});

describe('resolveAssistantKaneoRole', () => {
  it('reads the role from a Kaneo template id', () => {
    expect(resolveAssistantKaneoRole({ template_id: 'kaneo:testing' })).toBe('testing');
  });

  it('falls back to the preset context marker, then coding', () => {
    expect(resolveAssistantKaneoRole({ context: 'You are the Code Review Agent.' })).toBe('code-review');
    expect(resolveAssistantKaneoRole({ context: 'plain preset' })).toBe('coding');
    expect(resolveAssistantKaneoRole(null)).toBe('coding');
  });

  it('reads the role from an imported assistant name, skipping the instance label', () => {
    expect(resolveAssistantKaneoRole({ name: 'Kaneo · Ki Agent V2 · testing' })).toBe('testing');
    expect(resolveAssistantKaneoRole({ name: 'Kaneo · Ki Agent V2 · devops · Feature X' })).toBe('devops');
    expect(resolveAssistantKaneoRole({ name: 'Coder01' })).toBe('coding');
  });
});

describe('resolveAssistantProjectContext', () => {
  it('finds the assistant through the team roster and resolves its only project', async () => {
    mockTeams([team()], { 'team-1': [rosterEntry()] });
    kaneoProjectApiMock.projects.invoke.mockResolvedValue({
      projects: [project()],
      defaultTeamId: 'team-1',
    });

    const result = await resolveAssistantProjectContext('ast-1', { template_id: 'kaneo:coding' });

    expect(result.status).toBe('resolved');
    expect(result.team?.id).toBe('team-1');
    expect(result.project?.id).toBe('proj-1');
    expect(result.context).toMatchObject({
      baseUrl: 'http://kaneo',
      projectId: 'proj-1',
      projectName: 'Ki Agent V2',
      projectSlug: 'ki-agent-v2',
      agentRole: 'coding',
      workspace: '/managed/kaneo-workspaces/ki-agent-v2/coding',
    });
    expect(kaneoProjectApiMock.projects.invoke).toHaveBeenCalledWith({ teamId: 'team-1' });
    expect(ensureWorkspaceMock).toHaveBeenCalledWith({ project_slug: 'ki-agent-v2', role: 'coding' });
  });

  it('returns no-team when the assistant is on no roster', async () => {
    mockTeams([team()], { 'team-1': [rosterEntry({ localAssistantId: 'other' })] });

    const result = await resolveAssistantProjectContext('ast-1');

    expect(result.status).toBe('no-team');
    expect(result.project).toBeNull();
    expect(result.context).toBeNull();
  });

  it('returns no-project for an empty team and asks for a selection for many projects', async () => {
    mockTeams([team()], { 'team-1': [rosterEntry()] });

    const empty = await resolveAssistantProjectContext('ast-1');
    expect(empty.status).toBe('no-project');
    expect(empty.projects).toEqual([]);

    kaneoProjectApiMock.projects.invoke.mockResolvedValue({
      projects: [project(), project({ id: 'proj-2', slug: 'other', name: 'Other' })],
      defaultTeamId: 'team-1',
    });
    const many = await resolveAssistantProjectContext('ast-1');
    expect(many.status).toBe('needs-selection');
    expect(many.projects).toHaveLength(2);
    expect(many.project).toBeNull();
    expect(many.context).toBeNull();
  });

  it('returns unlinked when no Kaneo base URL is available', async () => {
    mockTeams([team()], { 'team-1': [rosterEntry()] });
    kaneoProjectApiMock.projects.invoke.mockResolvedValue({ projects: [project()], defaultTeamId: 'team-1' });
    kaneoProjectApiMock.status.invoke.mockResolvedValue({ baseUrl: '' });

    const result = await resolveAssistantProjectContext('ast-1');

    expect(result.status).toBe('unlinked');
    expect(result.context).toBeNull();
    expect(ensureWorkspaceMock).not.toHaveBeenCalled();
  });

  it('uses the persisted team project selection', async () => {
    mockTeams([team()], { 'team-1': [rosterEntry()] });
    kaneoProjectApiMock.projects.invoke.mockResolvedValue({
      projects: [project(), project({ id: 'proj-2', slug: 'other', name: 'Other' })],
      defaultTeamId: 'team-1',
    });
    await setTeamProjectSelection('team-1', 'proj-2');

    const result = await resolveAssistantProjectContext('ast-1');

    expect(getTeamProjectSelection('team-1')).toBe('proj-2');
    expect(result.status).toBe('resolved');
    expect(result.project?.id).toBe('proj-2');
    expect(result.context?.projectId).toBe('proj-2');
  });

  it('ignores a stale selection that no longer belongs to the team', async () => {
    mockTeams([team()], { 'team-1': [rosterEntry()] });
    kaneoProjectApiMock.projects.invoke.mockResolvedValue({
      projects: [project(), project({ id: 'proj-2', slug: 'other', name: 'Other' })],
      defaultTeamId: 'team-1',
    });
    await setTeamProjectSelection('team-1', 'deleted-project');

    const result = await resolveAssistantProjectContext('ast-1');

    expect(result.status).toBe('needs-selection');
  });

  it('reuses an existing context workspace instead of re-ensuring it', async () => {
    mockTeams([team()], { 'team-1': [rosterEntry()] });
    kaneoProjectApiMock.projects.invoke.mockResolvedValue({ projects: [project()], defaultTeamId: 'team-1' });
    configValues.set('kaneo.contexts', [
      {
        id: 'kctx-1',
        baseUrl: 'http://kaneo',
        agentRole: 'coding',
        instanceId: null,
        instanceLabel: null,
        projectId: 'proj-1',
        projectName: 'Ki Agent V2',
        projectSlug: 'ki-agent-v2',
        workspace: '/existing/workspace',
        manifestSummary: null,
        repositories: null,
        repoIntegration: null,
        keyExpiresAt: null,
        degraded: false,
        degradedReason: null,
      },
    ]);

    const result = await resolveAssistantProjectContext('ast-1', { template_id: 'kaneo:coding' });

    expect(result.context?.workspace).toBe('/existing/workspace');
    expect(ensureWorkspaceMock).not.toHaveBeenCalled();
  });
});
