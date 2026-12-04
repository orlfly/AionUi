/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// Regression tests for the unified assistant template gallery: the home surface
// exposes enabled/mine/templates tabs, the legacy Official and Kaneo tabs are
// gone, and the template pane renders only after its tab is selected.

import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import AssistantHomeTabs from '@/renderer/pages/settings/AssistantSettings/home/AssistantHomeTabs';
import type { AssistantTemplatesController } from '@/renderer/pages/settings/AssistantSettings/useAssistantTemplates';

vi.mock('@/renderer/hooks/context/LayoutContext', () => ({
  useLayoutContext: () => ({ isMobile: false }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => {
      void key;
      return typeof fallback === 'string' ? fallback : key;
    },
    i18n: { language: 'en' },
  }),
}));

vi.mock('@/renderer/pages/settings/AssistantSettings/home/EnabledAssistantsList', () => ({
  default: () => <div data-testid='enabled-list' />,
}));
vi.mock('@/renderer/pages/settings/AssistantSettings/templates', () => ({
  default: () => <div data-testid='templates-pane' />,
}));
vi.mock('@/renderer/pages/settings/components/SettingsPageHeader', () => ({
  default: (props: { tabs?: Array<{ key: string; label: string }>; onTabChange?: (key: string) => void }) => (
    <div>
      {(props.tabs ?? []).map((tab) => (
        <button
          key={tab.key}
          type='button'
          data-testid={`settings-tab-${tab.key}`}
          onClick={() => props.onTabChange?.(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  ),
}));
vi.mock('@/renderer/components/base', () => ({
  AionSearchInput: () => <input placeholder='search' readOnly />,
}));
vi.mock('@/renderer/components/base/TalkToButlerButton', () => ({ default: () => <div /> }));

const fakeController = {
  templates: [],
  instancesByTemplate: new Map(),
  loading: false,
  error: null,
  kaneoError: null,
  refresh: async () => undefined,
  createFromTemplate: async () => ({}) as never,
} as unknown as AssistantTemplatesController;

const renderHome = (overrides?: { templates?: AssistantTemplatesController }) =>
  render(
    <AssistantHomeTabs
      assistants={[]}
      assistantOrder={[]}
      localeKey='en'
      onOpenDetail={() => undefined}
      onDelete={() => undefined}
      onToggleEnabled={() => undefined}
      onReorderEnabled={() => undefined}
      onStartChat={() => undefined}
      templates={overrides?.templates}
    />
  );

describe('AssistantHomeTabs (template gallery)', () => {
  it('renders enabled, mine, and templates tabs without legacy tabs', () => {
    renderHome({ templates: fakeController });

    expect(screen.getByTestId('assistant-home-shell')).toBeDefined();
    expect(screen.getByTestId('settings-tab-enabled')).toBeDefined();
    expect(screen.getByTestId('settings-tab-mine')).toBeDefined();
    expect(screen.getByTestId('settings-tab-templates')).toBeDefined();
    expect(screen.queryByTestId('settings-tab-official')).toBeNull();
    expect(screen.queryByTestId('settings-tab-kaneo')).toBeNull();
    expect(screen.queryByTestId('templates-pane')).toBeNull();
  });

  it('shows the template pane when the templates tab is selected', () => {
    renderHome({ templates: fakeController });

    fireEvent.click(screen.getByTestId('settings-tab-templates'));

    expect(screen.getByTestId('templates-pane')).toBeDefined();
  });

  it('renders an empty tab body when no template controller is provided', () => {
    renderHome();

    fireEvent.click(screen.getByTestId('settings-tab-templates'));

    expect(screen.queryByTestId('templates-pane')).toBeNull();
  });
});
