/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// Tests for useKaneoCreateTab after the session-only refactor: AionCore owns
// the Kaneo login session, so the tab auto-connects without base URL or API
// key, loads projects/roles through the AionCore bridge, and never stores
// credential material.

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const assistantsCreate = vi.fn(async (req: { name: string }) => {
  createdCount += 1;
  return { id: `assistant-${createdCount}`, name: req.name };
});
const assistantsUpdate = vi.fn(async (req: { id: string }) => ({ id: req.id }));
let createdCount = 0;

const defaultTemplates = {
  roles: [
    { name: 'coding', description: 'Coding role' },
    { name: 'testing', description: 'Testing role' },
  ],
  skills: [],
  agentRole: 'coding' as string | null,
};

const defaultProjects = {
  projects: [{ id: 'proj-1', teamId: 'team-1', name: 'AionUi', slug: 'aionui', description: null }],
  defaultTeamId: 'team-1',
};

let templatesResponse = defaultTemplates;
let projectsResponse = defaultProjects;
let bootstrapError: Error | null = null;

vi.mock('@/common', () => ({
  ipcBridge: {
    assistants: {
      create: { invoke: (...args: unknown[]) => assistantsCreate(...(args as [never])) },
      update: { invoke: (...args: unknown[]) => assistantsUpdate(...(args as [never])) },
    },
    fs: {
      listAvailableSkills: { invoke: async () => [] },
      importSkills: { invoke: async () => ({ skill_names: [] }) },
      writeAssistantRule: { invoke: async () => true },
      upload: { invoke: async () => '/tmp/aionui/general/x.zip' },
    },
    kaneoWorkspace: {
      ensure: {
        invoke: async ({ project_slug, role }: { project_slug: string; role: string }) => ({
          path: `/ws/${project_slug}/${role}/`,
          created: true,
        }),
      },
    },
    kaneoProjects: {
      agentBootstrap: {
        invoke: async () => {
          if (bootstrapError) throw bootstrapError;
          return {
            identity: {
              user_id: 'user-1',
              username: 'admin',
              email: 'admin@example.com',
              base_url: 'http://localhost:1337',
              kaneo_user_id: 'kaneo-1',
            },
            teams: [{ id: 'team-1', name: 'Team', slug: 'team', role: 'owner', memberCount: 1, isDefault: true }],
            baseUrl: 'http://localhost:1337',
          };
        },
      },
      agentTemplates: { invoke: async () => templatesResponse },
      agentConfigPackage: {
        invoke: async () => ({
          roles: {
            coding: 'CODING-AGENTS-MD-BODY',
            testing: 'TESTING-AGENTS-MD-BODY',
          },
          skills: {},
        }),
      },
      teams: { invoke: async () => [{ id: 'team-1', name: 'Team' }] },
      projects: { invoke: async () => projectsResponse },
    },
    acpConversation: {
      getManagedAgents: { invoke: async () => [] },
    },
  },
}));

const configValues = new Map<string, unknown>();
vi.mock('@/common/config/configService', () => ({
  configService: {
    get: (key: string) => configValues.get(key),
    set: async (key: string, value: unknown) => void configValues.set(key, value),
    remove: async (key: string) => void configValues.delete(key),
    subscribe: () => () => undefined,
  },
}));

import {
  normalizeConfigPackage,
  normalizeTemplates,
  useKaneoCreateTab,
} from '@/renderer/pages/settings/AssistantSettings/useKaneoCreateTab';
import type { Assistant } from '@/common/types/agent/assistantTypes';
import { getKaneoContexts, setKaneoContexts } from '@/renderer/services/kaneo/kaneoContexts';

const mkAssistant = (id: string, name: string): Assistant => ({ id, name }) as unknown as Assistant;

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  createdCount = 0;
  assistantsCreate.mockClear();
  assistantsUpdate.mockClear();
  templatesResponse = defaultTemplates;
  projectsResponse = defaultProjects;
  bootstrapError = null;
  configValues.clear();
  setKaneoContexts([]);
});

const renderConnected = async (existing: Assistant[] = []) => {
  const hook = renderHook(() => useKaneoCreateTab({ existing }));
  await waitFor(() => expect(hook.result.current.phase).toBe('connected'));
  await waitFor(() => expect(hook.result.current.projects.length).toBeGreaterThan(0));
  return hook;
};

describe('useKaneoCreateTab', () => {
  it('normalizes the legacy template array shape', () => {
    const normalized = normalizeTemplates({
      templates: [
        { id: 'planner', name: 'Planner', prompt: 'Plan work' },
        { id: 'worker', name: 'Worker', prompt: 'Do work' },
      ],
      skills: [],
    } as never);

    expect(normalized.roles).toEqual([
      { name: 'Planner', description: 'Plan work' },
      { name: 'Worker', description: 'Do work' },
    ]);
  });

  it('normalizes a legacy role-name array into a prompt map', () => {
    const roles = [
      { name: 'planner', description: 'Plan the project' },
      { name: 'worker', description: 'Implement the task' },
    ];
    const config = normalizeConfigPackage({ roles: ['planner', 'worker'], skills: [] } as never, roles);

    expect(config.roles).toEqual({ planner: 'Plan the project', worker: 'Implement the task' });
    expect(config.skills).toEqual({});
  });

  it('auto-connects and narrows roles to the session role binding', async () => {
    const hook = await renderConnected();

    const selectable = hook.result.current.roles.filter((role) => role.selectable);
    expect(selectable.map((role) => role.name)).toEqual(['coding']);
    expect(hook.result.current.roles.find((role) => role.name === 'testing')?.selectable).toBe(false);
    expect(hook.result.current).not.toHaveProperty('apiKey');
    expect(hook.result.current).not.toHaveProperty('baseUrl');
  });

  it('auto-selects the first project so create is ready', async () => {
    const hook = await renderConnected();

    expect(hook.result.current.selectedProjectId).toBe('proj-1');
    expect(hook.result.current.canCreate).toBe(true);
    act(() => hook.result.current.selectProject(null));
    await act(async () => {});
    expect(hook.result.current.canCreate).toBe(false);
  });

  it('creates an assistant without any credential hand-off', async () => {
    const hook = await renderConnected();
    act(() => hook.result.current.selectProject('proj-1'));

    await act(async () => {
      await hook.result.current.create();
    });

    expect(assistantsCreate).toHaveBeenCalledTimes(1);
    expect(hook.result.current.lastResult?.status).toBe('created');
    expect(getKaneoContexts()).toHaveLength(1);
  });

  it('surfaces a connect failure with retryable state', async () => {
    bootstrapError = new Error('session expired');
    const hook = renderHook(() => useKaneoCreateTab({ existing: [] }));

    await waitFor(() => expect(hook.result.current.phase).toBe('error'));
    expect(hook.result.current.connectError).toContain('session expired');
  });

  it('creates a second parallel instance for the same role and project with its own workspace', async () => {
    const primaryContext = {
      id: 'ctx-primary',
      baseUrl: 'http://localhost:1337',
      agentRole: 'coding',
      instanceId: null,
      instanceLabel: null,
      projectId: 'proj-1',
      projectName: 'AionUi',
      projectSlug: 'aionui',
      workspace: '/ws/aionui/coding/',
      assistantId: 'assistant-primary',
      manifestSummary: null,
      repositories: null,
      repoIntegration: null,
      keyExpiresAt: null,
      degraded: false,
      degradedReason: null,
    };
    await setKaneoContexts([primaryContext]);
    const hook = await renderConnected([mkAssistant('assistant-primary', 'Kaneo · AionUi · coding')]);
    act(() => hook.result.current.selectProject('proj-1'));
    await act(async () => {});

    expect(hook.result.current.existingInstances).toHaveLength(1);
    expect(hook.result.current.defaultInstanceLabel).toBe('Instance 2');

    act(() => hook.result.current.setInstanceLabel('Feature X'));
    await act(async () => {
      await hook.result.current.create();
    });

    expect(assistantsCreate).toHaveBeenCalledTimes(1);
    expect(assistantsCreate.mock.calls[0]?.[0]).toMatchObject({ name: 'Kaneo · AionUi · coding · Feature X' });
    const contexts = getKaneoContexts();
    expect(contexts).toHaveLength(2);
    const created = contexts.find((context) => context.instanceLabel === 'Feature X');
    expect(created?.instanceId).toBeTruthy();
    expect(created?.workspace).toBeTruthy();
    expect(created?.workspace).not.toBe(primaryContext.workspace);
  });

  it('disables create when the instance name collides with an existing instance', async () => {
    const extraContext = {
      id: 'ctx-extra',
      baseUrl: 'http://localhost:1337',
      agentRole: 'coding',
      instanceId: 'inst-extra',
      instanceLabel: 'Feature X',
      projectId: 'proj-1',
      projectName: 'AionUi',
      projectSlug: 'aionui',
      workspace: '/ws/aionui/coding-feature-x-instextra/',
      assistantId: 'assistant-extra',
      manifestSummary: null,
      repositories: null,
      repoIntegration: null,
      keyExpiresAt: null,
      degraded: false,
      degradedReason: null,
    };
    await setKaneoContexts([extraContext]);
    const hook = await renderConnected([mkAssistant('assistant-extra', 'Kaneo · AionUi · coding · Feature X')]);
    act(() => hook.result.current.selectProject('proj-1'));
    act(() => hook.result.current.setInstanceLabel('Feature X'));
    await act(async () => {});

    expect(hook.result.current.instanceNameConflict).toBe(true);
    expect(hook.result.current.canCreate).toBe(false);
  });

  it('offers the full role grid when the session has no role binding', async () => {
    templatesResponse = { ...defaultTemplates, agentRole: null };
    const hook = await renderConnected();

    expect(hook.result.current.roles.map((role) => role.selectable)).toEqual([true, true]);
  });
});
