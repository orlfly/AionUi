/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  installed: [] as Array<{ name: string; location?: string }>,
  skillFiles: {} as Record<string, string>,
  rules: {} as Record<string, string>,
  importedPaths: [] as string[],
  templates: { templates: [], roles: [], skills: [] } as unknown as {
    templates?: Array<Record<string, unknown>>;
    roles: unknown[];
    skills: Array<{ name: string; description?: string; forRoles: string[] | null }>;
  },
  configPackage: { roles: {}, skills: {} } as {
    roles: Record<string, string>;
    skills: Record<string, string>;
  },
  updateCalls: [] as Array<Record<string, unknown>>,
  writeCalls: [] as Array<Record<string, unknown>>,
  mutateCalls: [] as string[],
  assistants: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/common', () => ({
  ipcBridge: {
    assistants: {
      list: { invoke: vi.fn(async () => state.assistants) },
      update: {
        invoke: vi.fn(async (payload: Record<string, unknown>) => {
          state.updateCalls.push(payload);
          return { id: payload.id };
        }),
      },
    },
    fs: {
      listAvailableSkills: { invoke: vi.fn(async () => state.installed) },
      readFile: {
        invoke: vi.fn(async ({ path }: { path: string }) => {
          if (path in state.skillFiles) return state.skillFiles[path];
          throw new Error(`missing file ${path}`);
        }),
      },
      readAssistantRule: {
        invoke: vi.fn(async ({ assistant_id }: { assistant_id: string }) => state.rules[assistant_id] ?? ''),
      },
      writeAssistantRule: {
        invoke: vi.fn(async (payload: Record<string, unknown>) => {
          state.writeCalls.push(payload);
          state.rules[String(payload.assistant_id)] = String(payload.content);
          return true;
        }),
      },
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
      invoke: vi.fn(async () => state.templates),
    },
    agentConfigPackage: {
      invoke: vi.fn(async () => state.configPackage),
    },
  },
}));

vi.mock('swr', () => ({
  mutate: vi.fn(async (key: string) => {
    state.mutateCalls.push(key);
    return undefined;
  }),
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

import {
  extractKaneoEnvironmentSegment,
  kaneoAssistantTemplateRole,
  renderInstalledKaneoSkillContent,
  syncExistingKaneoAssistants,
  syncKaneoAssistantTemplates,
} from '@/renderer/services/kaneo/kaneoSync';

const assistantOf = (overrides: Record<string, unknown>) =>
  ({
    id: 'a1',
    name: 'Coding01',
    source: 'user',
    template_id: 'kaneo:coding',
    custom_skill_names: [],
    ...overrides,
  }) as unknown as Parameters<typeof syncKaneoAssistantTemplates>[0]['assistants'][number];

beforeEach(() => {
  state.installed = [
    { name: 'kaneo-claim-task' },
    { name: 'kaneo-openspec-apply-change' },
    { name: 'kaneo-write-prd' },
    { name: 'local-custom' },
  ];
  state.skillFiles = {};
  state.rules = {};
  state.importedPaths.length = 0;
  state.updateCalls.length = 0;
  state.writeCalls.length = 0;
  state.mutateCalls.length = 0;
  state.assistants.length = 0;
  state.templates = {
    templates: [
      {
        id: 'kaneo:coding',
        source: 'kaneo',
        role: 'coding',
        name: 'Coding Agent',
        description: 'Coding Agent',
        avatar: '🧩',
        prompts: [],
        skills: ['claim-task', 'openspec-apply-change'],
        content: '# Coding Agent\n\nNew final-gate rules.\n',
        sortOrder: 1,
      },
      {
        id: 'kaneo:product-design',
        source: 'kaneo',
        role: 'product-design',
        name: 'Product Design Agent',
        description: 'Product Design Agent',
        avatar: '🧩',
        prompts: [],
        skills: ['write-prd'],
        content: '# Product Design Agent rules',
        sortOrder: 2,
      },
    ],
    roles: [],
    skills: [
      { name: 'claim-task', description: 'Claim', forRoles: null },
      { name: 'openspec-apply-change', description: 'Apply', forRoles: ['coding'] },
      { name: 'write-prd', description: 'PRD', forRoles: ['product-design'] },
    ],
  };
  state.configPackage = { roles: {}, skills: {} };
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('kaneoAssistantTemplateRole', () => {
  it('resolves roles from template_id and explicit-binding names only', () => {
    expect(kaneoAssistantTemplateRole({ template_id: 'kaneo:coding', name: 'Coding01' } as never)).toBe('coding');
    expect(kaneoAssistantTemplateRole({ name: 'Kaneo · Demo · code-review · extra' } as never)).toBe('code-review');
    expect(kaneoAssistantTemplateRole({ name: 'Coding Agent' } as never)).toBeNull();
    expect(kaneoAssistantTemplateRole({ template_id: 'official:butler', name: 'Butler' } as never)).toBeNull();
  });
});

describe('extractKaneoEnvironmentSegment', () => {
  it('returns the rendered environment segment when present', () => {
    const segment =
      '<!-- kaneo-project-environment -->\n## Project environment\n\nbody\n<!-- /kaneo-project-environment -->';
    expect(extractKaneoEnvironmentSegment(`# Rules\n\n${segment}\n`)).toBe(segment);
    expect(extractKaneoEnvironmentSegment('# Rules')).toBeNull();
  });
});

describe('syncKaneoAssistantTemplates', () => {
  it('refreshes stale rules and adds newly shipped role skills while keeping custom skills', async () => {
    state.rules.a1 = '# Coding Agent\n\nOld rules.\n';
    const assistant = assistantOf({ custom_skill_names: ['kaneo-claim-task', 'local-custom'] });

    const result = await syncKaneoAssistantTemplates({ assistants: [assistant], locale: 'zh-CN' });

    expect(result.updatedAssistants).toEqual(['a1']);
    expect(state.updateCalls).toEqual([
      {
        id: 'a1',
        custom_skill_names: ['kaneo-claim-task', 'local-custom', 'kaneo-openspec-apply-change'],
      },
    ]);
    expect(state.writeCalls).toEqual([
      {
        assistant_id: 'a1',
        content: '# Coding Agent\n\nNew final-gate rules.\n',
        locale: 'zh-CN',
      },
    ]);
  });

  it('leaves up-to-date assistants untouched (CRLF and trailing whitespace tolerated)', async () => {
    state.rules.a1 = '# Coding Agent\r\n\r\nNew final-gate rules.\r\n';
    const assistant = assistantOf({
      custom_skill_names: ['kaneo-claim-task', 'kaneo-openspec-apply-change'],
    });

    const result = await syncKaneoAssistantTemplates({ assistants: [assistant], locale: 'zh-CN' });

    expect(result.updatedAssistants).toEqual([]);
    expect(state.updateCalls).toEqual([]);
    expect(state.writeCalls).toEqual([]);
  });

  it('never touches assistants that are not bound to Kaneo', async () => {
    state.rules.plain = 'My custom rules';
    const assistants = [
      assistantOf({ id: 'plain', name: 'My Assistant', template_id: undefined, custom_skill_names: [] }),
    ];

    const result = await syncKaneoAssistantTemplates({ assistants, locale: 'zh-CN' });

    expect(result.updatedAssistants).toEqual([]);
    expect(state.updateCalls).toEqual([]);
    expect(state.writeCalls).toEqual([]);
  });

  it('preserves an appended project environment segment on explicit-binding assistants', async () => {
    const segment =
      '<!-- kaneo-project-environment -->\n## Project environment\n\nProject: Demo\n<!-- /kaneo-project-environment -->';
    state.rules.a1 = `# Coding Agent\n\nOld rules.\n\n${segment}\n`;
    const assistant = assistantOf({
      name: 'Kaneo · Demo · coding',
      template_id: undefined,
      custom_skill_names: ['kaneo-claim-task', 'kaneo-openspec-apply-change'],
    });

    await syncKaneoAssistantTemplates({ assistants: [assistant], locale: 'zh-CN' });

    expect(state.writeCalls).toHaveLength(1);
    expect(state.writeCalls[0].content).toBe(`# Coding Agent\n\nNew final-gate rules.\n\n${segment}\n`);
  });

  it('does not enable role skills that are missing from the installed catalog', async () => {
    state.installed = [{ name: 'kaneo-openspec-apply-change' }];
    state.configPackage = { roles: {}, skills: {} };
    // Claim-task is listed by the template but has no packaged content and is not installed.
    state.templates.skills = [];
    state.rules.a1 = '# Coding Agent\n\nOld rules.\n';
    const assistant = assistantOf({ custom_skill_names: ['local-custom'] });

    await syncKaneoAssistantTemplates({ assistants: [assistant], locale: 'zh-CN' });

    expect(state.updateCalls).toEqual([
      { id: 'a1', custom_skill_names: ['local-custom', 'kaneo-openspec-apply-change'] },
    ]);
  });

  it('falls back to the config package content and forRoles metadata when rich templates are absent', async () => {
    state.templates = {
      templates: [],
      roles: [{ name: 'product-design', description: 'Product Design Agent' }],
      skills: [{ name: 'write-prd', description: 'PRD', forRoles: ['product-design'] }],
    };
    state.configPackage = {
      roles: { 'product-design': '# Product Design Agent rules' },
      skills: { 'write-prd': '---\nname: write-prd\n---\nprd' },
    };
    state.rules.a1 = '# Old PD rules';
    const assistant = assistantOf({
      name: 'PD01',
      template_id: 'kaneo:product-design',
      custom_skill_names: [],
    });

    const result = await syncKaneoAssistantTemplates({ assistants: [assistant], locale: 'en-US' });

    expect(result.updatedAssistants).toEqual(['a1']);
    expect(state.updateCalls).toEqual([{ id: 'a1', custom_skill_names: ['kaneo-write-prd'] }]);
    expect(state.writeCalls).toEqual([
      { assistant_id: 'a1', content: '# Product Design Agent rules', locale: 'en-US' },
    ]);
  });

  it('refreshes stale installed skill bodies while leaving current ones untouched', async () => {
    const currentSource = '---\nname: claim-task\n---\ncurrent body';
    const staleSource = '---\nname: submit-pr\n---\nold body';
    state.installed.push(
      { name: 'kaneo-claim-task', location: '/skills/kaneo-claim-task' },
      { name: 'kaneo-submit-pr', location: '/skills/kaneo-submit-pr' }
    );
    state.skillFiles['/skills/kaneo-claim-task/SKILL.md'] = renderInstalledKaneoSkillContent(
      'kaneo-claim-task',
      currentSource
    );
    state.skillFiles['/skills/kaneo-submit-pr/SKILL.md'] = renderInstalledKaneoSkillContent(
      'kaneo-submit-pr',
      staleSource
    );
    state.configPackage = {
      roles: {},
      skills: {
        'claim-task': currentSource,
        'submit-pr': '---\nname: submit-pr\n---\nnew body',
      },
    };
    state.templates.templates[0].skills = ['claim-task', 'submit-pr'];
    state.templates.skills.push({ name: 'submit-pr', description: 'Submit', forRoles: ['coding'] });
    state.rules.a1 = '# Coding Agent\n\nNew final-gate rules.\n';
    const assistant = assistantOf({ custom_skill_names: ['kaneo-claim-task'] });

    const result = await syncKaneoAssistantTemplates({ assistants: [assistant], locale: 'zh-CN' });

    expect(result.importedSkills).toEqual(['kaneo-submit-pr']);
    expect(state.importedPaths).toEqual(['/tmp/aionui/general/skill.zip']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('continues with the remaining assistants when one sync fails', async () => {
    state.rules.a1 = '# Coding Agent old';
    state.rules.a2 = '# Old PD rules';
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = assistantOf({ id: 'a1', template_id: 'kaneo:coding', custom_skill_names: [] });
    const second = assistantOf({
      id: 'a2',
      name: 'PD01',
      template_id: 'kaneo:product-design',
      custom_skill_names: [],
    });
    // Fail only the first update, leaving the second syncable.
    const { ipcBridge } = await import('@/common');
    vi.mocked(ipcBridge.assistants.update.invoke).mockImplementationOnce(async () => {
      throw new Error('boom');
    });

    const result = await syncKaneoAssistantTemplates({ assistants: [first, second], locale: 'en' });

    expect(result.updatedAssistants).toEqual(['a2']);
    expect(consoleWarnSpy).toHaveBeenCalled();
    consoleWarnSpy.mockRestore();
  });
});

describe('syncExistingKaneoAssistants', () => {
  it('syncs the assistant catalog and revalidates the list after updates', async () => {
    state.assistants = [
      assistantOf({ id: 'a1', custom_skill_names: ['kaneo-claim-task'] }) as unknown as Record<string, unknown>,
    ];
    state.rules.a1 = '# Coding Agent old';

    const result = await syncExistingKaneoAssistants('zh-CN');

    expect(result.updatedAssistants).toEqual(['a1']);
    expect(state.mutateCalls).toContain('assistants.list');
  });
});
