/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  importedPaths: [] as string[],
  templates: { roles: [], skills: [] } as { roles: unknown[]; skills: Array<{ name: string }> },
  configPackage: { roles: {}, skills: {} } as { roles: Record<string, string>; skills: Record<string, string> },
  templatesFails: false,
  packageFails: false,
  packageCalls: 0,
  templateCalls: 0,
}));

vi.mock('@/common', () => ({
  ipcBridge: {
    fs: {
      importSkills: {
        invoke: vi.fn(async ({ skill_path }: { skill_path: string }) => {
          state.importedPaths.push(skill_path);
          return { skill_name: 'imported', skill_names: ['imported'] };
        }),
      },
    },
  },
}));

vi.mock('@/common/adapter/httpBridge', () => ({
  getBaseUrl: () => 'http://core.test',
  getAuthToken: () => 'token',
}));

vi.mock('@/common/config/configService', () => ({
  configService: {
    get: vi.fn(async () => undefined),
    set: vi.fn(async () => undefined),
    setLocal: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    subscribe: vi.fn(() => () => {}),
  },
}));

vi.mock('@/renderer/services/kaneoProject', () => ({
  kaneoProjectApi: {
    agentTemplates: {
      invoke: vi.fn(async () => {
        state.templateCalls += 1;
        if (state.templatesFails) throw new Error('not linked');
        return state.templates;
      }),
    },
    agentConfigPackage: {
      invoke: vi.fn(async () => {
        state.packageCalls += 1;
        if (state.packageFails) throw new Error('not linked');
        return state.configPackage;
      }),
    },
  },
}));

const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('/api/fs/upload')) {
    return new Response(JSON.stringify({ success: true, data: '/tmp/aionui/general/skill.zip' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  throw new Error(`Unexpected fetch in test: ${url}`);
});

import { syncKaneoSkillCatalog } from '@/renderer/services/kaneo/kaneoSync';

beforeEach(() => {
  state.importedPaths.length = 0;
  state.templates = {
    roles: [],
    skills: [{ name: 'claim-task' }, { name: 'openspec-propose' }, { name: 'openspec-apply-change' }],
  };
  state.configPackage = {
    roles: {},
    skills: {
      'claim-task': '---\nname: claim-task\n---\nclaim',
      'openspec-propose': '---\nname: openspec-propose\n---\npropose body',
      'openspec-apply-change': '---\nname: openspec-apply-change\n---\napply body',
    },
  };
  state.templatesFails = false;
  state.packageFails = false;
  state.packageCalls = 0;
  state.templateCalls = 0;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('syncKaneoSkillCatalog', () => {
  it('imports only the template skills missing from the local catalog', async () => {
    const imported = await syncKaneoSkillCatalog([{ name: 'kaneo-claim-task' }]);

    expect(imported).toEqual(['kaneo-openspec-propose', 'kaneo-openspec-apply-change']);
    expect(state.importedPaths).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does nothing when the catalog already has every template skill', async () => {
    const imported = await syncKaneoSkillCatalog([
      { name: 'kaneo-claim-task' },
      { name: 'kaneo-openspec-propose' },
      { name: 'kaneo-openspec-apply-change' },
    ]);

    expect(imported).toEqual([]);
    expect(state.packageCalls).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('counts non-Kaneo skills without interfering with the prefixed catalogue names', async () => {
    // A local skill that happens to drop the prefix is not a Kaneo import.
    const imported = await syncKaneoSkillCatalog([{ name: 'openspec-propose' }]);

    expect(imported).toEqual(['kaneo-claim-task', 'kaneo-openspec-propose', 'kaneo-openspec-apply-change']);
  });

  it('skips template skills without packaged content', async () => {
    state.configPackage.skills = { 'claim-task': 'claim body', 'openspec-apply-change': '   ' };

    const imported = await syncKaneoSkillCatalog([]);

    expect(imported).toEqual(['kaneo-claim-task']);
  });

  it('leaves the catalog untouched when Kaneo is unreachable or unlinked', async () => {
    state.templatesFails = true;
    expect(await syncKaneoSkillCatalog([])).toEqual([]);

    state.templatesFails = false;
    state.packageFails = true;
    expect(await syncKaneoSkillCatalog([])).toEqual([]);
    expect(state.importedPaths).toHaveLength(0);
  });
});
