/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Assistant, AssistantTemplate } from '@/common/types/agent/assistantTypes';
import TemplatesPane from '@/renderer/pages/settings/AssistantSettings/templates';
import type { AssistantTemplatesController } from '@/renderer/pages/settings/AssistantSettings/useAssistantTemplates';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string } & Record<string, unknown>) => {
      let text = options?.defaultValue ?? key;
      for (const [name, value] of Object.entries(options ?? {})) {
        if (name === 'defaultValue') continue;
        text = text.replaceAll(`{{${name}}}`, String(value));
      }
      return text;
    },
  }),
}));

vi.mock('@/renderer/pages/settings/AssistantSettings/home/RuntimeBadge', () => ({
  default: () => <span data-testid='runtime-badge' />,
}));

const template: AssistantTemplate = {
  id: 'kaneo:coding',
  source: 'kaneo',
  role: 'coding',
  name: 'Coding Agent',
  name_i18n: {},
  description: 'Implements tasks',
  description_i18n: {},
  avatar: '🛠️',
  skills: ['claim-task', 'code-search'],
  prompts: ['Implement the task'],
  prompts_i18n: {},
  content: '# Coding Agent',
  sort_order: 0,
};

const assistant = (id: string, workspace: string): Assistant =>
  ({
    id,
    source: 'user',
    template_id: template.id,
    workspace,
    name: `Coding ${id}`,
    name_i18n: {},
    description: '',
    description_i18n: {},
    enabled: true,
    sort_order: 0,
    agent_id: 'aionrs',
    enabled_skills: [],
    custom_skill_names: [],
    disabled_builtin_skills: [],
    context: '',
    context_i18n: {},
    prompts: [],
    prompts_i18n: {},
    models: [],
    agent_status: 'online',
    team_selectable: true,
    deletable: true,
  }) as Assistant;

describe('TemplatesPane', () => {
  it('renders templates whose optional collections are absent from the wire payload', () => {
    const sparse = {
      id: 'official:builtin-office',
      source: 'official',
      role: null,
      name: 'Office',
      description: 'General assistant',
      avatar: '📎',
      content: '',
      sort_order: 1,
    } as unknown as AssistantTemplate;
    const controller = {
      templates: [sparse],
      instancesByTemplate: new Map(),
      loading: false,
      error: null,
      kaneoError: null,
      refresh: async () => undefined,
      createFromTemplate: async () => assistant('one', '/data/one'),
    } as AssistantTemplatesController;

    render(
      <TemplatesPane
        controller={controller}
        assistants={[]}
        localeKey='en-US'
        onOpenInstance={() => undefined}
        onStartInstanceChat={() => undefined}
        onToggleInstance={() => undefined}
        onCreated={() => undefined}
      />
    );

    expect(screen.getByTestId('assistant-template-official:builtin-office')).toBeDefined();
    expect(screen.getByText(/0 skills/)).toBeDefined();
    expect(screen.getByText(/0 assistants/)).toBeDefined();
  });

  it('groups every assistant created from one template and shows its workspace', () => {
    const instances = [
      assistant('one', '/data/assistant-workspaces/one'),
      assistant('two', '/data/assistant-workspaces/two'),
    ];
    const controller = {
      templates: [template],
      instancesByTemplate: new Map([[template.id, instances]]),
      loading: false,
      error: null,
      kaneoError: null,
      refresh: async () => undefined,
      createFromTemplate: async () => instances[0]!,
    } as AssistantTemplatesController;

    render(
      <TemplatesPane
        controller={controller}
        assistants={instances}
        localeKey='en-US'
        onOpenInstance={() => undefined}
        onStartInstanceChat={() => undefined}
        onToggleInstance={() => undefined}
        onCreated={() => undefined}
      />
    );

    expect(screen.getByTestId('assistant-template-kaneo:coding')).toBeDefined();
    expect(screen.getByTestId('template-instance-one')).toBeDefined();
    expect(screen.getByTestId('template-instance-two')).toBeDefined();
    expect(screen.getByText('/data/assistant-workspaces/one')).toBeDefined();
    expect(screen.getByText('/data/assistant-workspaces/two')).toBeDefined();
    expect(screen.getByText(/2 assistants/)).toBeDefined();
  });
});
