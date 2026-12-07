/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * DOM tests for the Kaneo Guide integration hook: assistant -> team -> project
 * resolution, workspace preselection (user override preserved), badge state
 * (degradation, expiry window) and project selection.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KaneoContext } from '@/renderer/services/kaneo/kaneoContexts';
import type { KaneoProject, KaneoTeam } from '@/common/types/kaneoProjects';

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
vi.mock('@/common/config/configService', () => ({ configService: configServiceMock }));

const resolveAssistantProjectContextMock = vi.hoisted(() => vi.fn());
const setTeamProjectSelectionMock = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/renderer/services/kaneo/kaneoTeamProject', () => ({
  resolveAssistantProjectContext: resolveAssistantProjectContextMock,
  setTeamProjectSelection: setTeamProjectSelectionMock,
}));

import {
  KANEO_EXPIRY_WARN_WINDOW_MS,
  bumpKaneoContextsVersion,
  markKaneoContextDegraded,
  useKaneoGuideContext,
} from '@/renderer/pages/guid/hooks/useKaneoGuideContext';

const team: KaneoTeam = {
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
};

const project: KaneoProject = {
  id: 'p1',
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
};

function baseContext(overrides: Partial<KaneoContext>): KaneoContext {
  return {
    id: 'kctx-1',
    baseUrl: 'http://kaneo',
    agentRole: 'coding',
    projectId: 'p1',
    projectName: 'Ki Agent V2',
    projectSlug: 'ki-agent-v2',
    workspace: '/managed/kaneo-workspaces/ki-agent-v2/coding',
    manifestSummary: { envHash: 'h1', manifestVersion: 1 },
    keyExpiresAt: null,
    degraded: false,
    degradedReason: null,
    ...overrides,
  };
}

function resolved(context: KaneoContext) {
  return { status: 'resolved' as const, team, projects: [project], project, context };
}

function setContexts(contexts: KaneoContext[]): void {
  configValues.set('kaneo.contexts', contexts);
  bumpKaneoContextsVersion();
}

type HookOptions = {
  selectedAssistant: { id: string; template_id?: string; context?: string } | null;
  dir: string;
  setDir: (dir: string) => void;
};

function renderKaneoGuide(options: HookOptions) {
  return renderHook((opts: HookOptions) => useKaneoGuideContext(opts), {
    initialProps: options,
  });
}

describe('useKaneoGuideContext', () => {
  beforeEach(() => {
    configValues.clear();
    vi.clearAllMocks();
    resolveAssistantProjectContextMock.mockResolvedValue(resolved(baseContext({})));
  });

  it('resolves the project through the assistant team and exposes the context', async () => {
    const { result } = renderKaneoGuide({
      selectedAssistant: { id: 'ast-1', template_id: 'kaneo:coding' },
      dir: '',
      setDir: vi.fn(),
    });

    await waitFor(() => expect(result.current.context?.id).toBe('kctx-1'));
    expect(resolveAssistantProjectContextMock).toHaveBeenCalledWith('ast-1', {
      name: undefined,
      template_id: 'kaneo:coding',
      context: undefined,
    });
    expect(result.current.status).toBe('resolved');
    expect(result.current.team?.id).toBe('team-1');
    expect(result.current.project?.id).toBe('p1');
    expect(result.current.expired).toBe(false);
    expect(result.current.expiringSoon).toBe(false);
  });

  it('returns no context for an assistant without a team membership', async () => {
    resolveAssistantProjectContextMock.mockResolvedValue({
      status: 'no-team',
      team: null,
      projects: [],
      project: null,
      context: null,
    });
    const { result } = renderKaneoGuide({
      selectedAssistant: { id: 'other-ast' },
      dir: '',
      setDir: vi.fn(),
    });

    await waitFor(() => expect(result.current.status).toBe('no-team'));
    expect(result.current.context).toBeUndefined();
  });

  it('preselects the resolved project workspace when dir is empty', async () => {
    const setDir = vi.fn();
    renderKaneoGuide({ selectedAssistant: { id: 'ast-1' }, dir: '', setDir });
    await waitFor(() => expect(setDir).toHaveBeenCalledWith('/managed/kaneo-workspaces/ki-agent-v2/coding'));
  });

  it('preserves an explicit user workspace override', async () => {
    const setDir = vi.fn();
    renderKaneoGuide({
      selectedAssistant: { id: 'ast-1' },
      dir: '/home/user/other-project',
      setDir,
    });
    await waitFor(() => expect(resolveAssistantProjectContextMock).toHaveBeenCalled());
    expect(setDir).not.toHaveBeenCalled();
  });

  it('keeps the preselection when the current dir is another Kaneo workspace (auto value)', async () => {
    setContexts([baseContext({}), baseContext({ id: 'kctx-2', projectId: 'p2', workspace: '/ws/other' })]);
    const setDir = vi.fn();
    renderKaneoGuide({ selectedAssistant: { id: 'ast-1' }, dir: '/ws/other', setDir });
    await waitFor(() => expect(setDir).toHaveBeenCalledWith('/managed/kaneo-workspaces/ki-agent-v2/coding'));
  });

  it('flags degraded from the active context', async () => {
    const context = baseContext({ degraded: true, degradedReason: 'key-expired-or-revoked' });
    setContexts([context]);
    configValues.set('kaneo.activeContextId', 'kctx-1');
    resolveAssistantProjectContextMock.mockResolvedValue(resolved(context));
    const { result } = renderKaneoGuide({
      selectedAssistant: { id: 'ast-1' },
      dir: '',
      setDir: vi.fn(),
    });

    await waitFor(() => expect(result.current.context?.id).toBe('kctx-1'));
    expect(result.current.activeContextDegraded).toBe(true);
  });

  it('warns within the 7-day expiry window and flags expired keys', async () => {
    const soon = new Date(Date.now() + KANEO_EXPIRY_WARN_WINDOW_MS - 24 * 60 * 60 * 1000).toISOString();
    resolveAssistantProjectContextMock.mockResolvedValue(resolved(baseContext({ keyExpiresAt: soon })));
    const { result } = renderKaneoGuide({
      selectedAssistant: { id: 'ast-1' },
      dir: '',
      setDir: vi.fn(),
    });

    await waitFor(() => expect(result.current?.expiringSoon).toBe(true));
    expect(result.current?.expired).toBe(false);

    const past = new Date(Date.now() - 1000).toISOString();
    resolveAssistantProjectContextMock.mockResolvedValue(resolved(baseContext({ keyExpiresAt: past })));
    // Re-resolve by switching assistant id.
    const { result: pastResult } = renderKaneoGuide({
      selectedAssistant: { id: 'ast-2' },
      dir: '',
      setDir: vi.fn(),
    });
    await waitFor(() => expect(pastResult.current?.expired).toBe(true));
  });

  it('ignores invalid expiry values', async () => {
    resolveAssistantProjectContextMock.mockResolvedValue(resolved(baseContext({ keyExpiresAt: 'not-a-date' })));
    const { result } = renderKaneoGuide({
      selectedAssistant: { id: 'ast-1' },
      dir: '',
      setDir: vi.fn(),
    });

    await waitFor(() => expect(result.current.context?.id).toBe('kctx-1'));
    expect(result.current.expiringSoon).toBe(false);
    expect(result.current.expired).toBe(false);
  });

  it('persists an explicit project choice and re-resolves', async () => {
    const { result } = renderKaneoGuide({
      selectedAssistant: { id: 'ast-1' },
      dir: '',
      setDir: vi.fn(),
    });
    await waitFor(() => expect(result.current.status).toBe('resolved'));

    await act(async () => {
      await result.current.selectProject('p2');
    });

    expect(setTeamProjectSelectionMock).toHaveBeenCalledWith('team-1', 'p2');
    await waitFor(() => expect(resolveAssistantProjectContextMock).toHaveBeenCalledTimes(2));
  });
});

describe('markKaneoContextDegraded', () => {
  beforeEach(() => {
    configValues.clear();
  });

  it('persists the degraded flag with a reason', async () => {
    setContexts([baseContext({})]);
    await markKaneoContextDegraded('kctx-1', 'key-expired-or-revoked');
    const stored = configValues.get('kaneo.contexts') as KaneoContext[];
    expect(stored[0].degraded).toBe(true);
    expect(stored[0].degradedReason).toBe('key-expired-or-revoked');
  });
});
