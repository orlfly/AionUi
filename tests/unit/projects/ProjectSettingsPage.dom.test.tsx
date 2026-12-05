/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProjectSettingsPage from '@/renderer/pages/projects/ProjectSettingsPage';
import ProjectWorkspacePage from '@/renderer/pages/projects/ProjectWorkspacePage';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/renderer/pages/projects/settings/useProjectIntegrations', () => ({
  useProjectIntegrations: () => ({
    projectId: 'p1',
    project: {
      id: 'p1',
      teamId: 't1',
      slug: 'alpha',
      icon: '📋',
      name: 'Alpha',
      description: 'Alpha project',
      createdAt: null,
      isPublic: false,
      archivedAt: null,
      position: null,
      lastTaskNumber: null,
    },
    projectLoading: false,
    projectError: null,
    refreshProject: vi.fn(),
    github: { integration: undefined, loading: false, error: null, refresh: vi.fn() },
    gitlab: { integration: undefined, loading: false, error: null, refresh: vi.fn() },
    gitea: { integration: undefined, loading: false, error: null, refresh: vi.fn() },
    githubAppInfo: { appName: null, accountConnected: false, accountLinkingAvailable: false },
    githubAppInfoLoading: false,
    githubAppInfoError: null,
    refreshGithubAppInfo: vi.fn(),
  }),
}));

vi.mock('@/renderer/pages/projects/settings/IntegrationsSection', () => ({
  IntegrationsSection: () => <div data-testid='integrations-section' />,
}));

vi.mock('@/renderer/pages/projects/hooks/useKaneoProjects', () => ({
  useKaneoTeams: () => ({
    teams: [{ id: 't1', name: 'Team', role: 'owner' }],
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
  useKaneoMembers: () => ({ members: [], loading: false, error: null }),
  useKaneoTeamLabels: () => ({ labels: [], loading: false, error: null, refresh: vi.fn() }),
}));

vi.mock('@/renderer/pages/projects/hooks/useProjectBoard', () => ({
  useProjectBoard: () => ({
    board: {
      project: {
        id: 'p1',
        name: 'Alpha',
        slug: 'alpha',
        icon: '📋',
        description: null,
        isPublic: false,
        teamId: 't1',
      },
      columns: [],
      archivedTasks: [],
      plannedTasks: [],
      pagination: { total: 0, page: 1, pageSize: 20, totalPages: 0 },
    },
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock('@/renderer/pages/projects/hooks/useKaneoRealtime', () => ({
  useKaneoRealtime: () => ({ degraded: false }),
}));

vi.mock('@/renderer/hooks/context/LayoutContext', () => ({
  useLayoutContext: () => ({ isMobile: false }),
}));

vi.mock('@/renderer/pages/projects/components/BoardView', () => ({ default: () => null }));
vi.mock('@/renderer/pages/projects/components/ListView', () => ({ default: () => null }));
vi.mock('@/renderer/pages/projects/components/CalendarView', () => ({ default: () => null }));
vi.mock('@/renderer/pages/projects/components/TimelineView', () => ({ default: () => null }));
vi.mock('@/renderer/pages/projects/components/FilterBar', () => ({ default: () => null }));
vi.mock('@/renderer/pages/projects/components/NotificationBell', () => ({ default: () => null }));
vi.mock('@/renderer/pages/projects/components/LabelManagerDrawer', () => ({ default: () => null }));
vi.mock('@/renderer/pages/projects/components/TaskDetailPanel', () => ({ default: () => null }));
vi.mock('@/renderer/pages/projects/components/NewTaskDialog', () => ({ default: () => null }));

vi.mock('@/renderer/services/kaneoProject', () => ({
  kaneoErrorMessage: (error: unknown) => String(error),
  kaneoProjectApi: {
    moveTask: { invoke: vi.fn() },
    updateTask: { invoke: vi.fn() },
    bulkTasks: { invoke: vi.fn() },
    createTask: { invoke: vi.fn() },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

const renderSettings = () =>
  render(
    <MemoryRouter initialEntries={['/projects/p1/settings']}>
      <Routes>
        <Route path='/projects/:projectId/settings' element={<ProjectSettingsPage />} />
        <Route path='/projects/:projectId' element={<div data-testid='workspace-route' />} />
      </Routes>
    </MemoryRouter>
  );

describe('project settings navigation', () => {
  it('loads the settings page from a direct deep link', () => {
    renderSettings();
    expect(screen.getAllByText('Alpha').length).toBeGreaterThan(0);
    expect(screen.getByText('Alpha project')).toBeInTheDocument();
    expect(screen.getByTestId('integrations-section')).toBeInTheDocument();
  });

  it('returns to the project workspace from the settings header', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'projects.settings.backToWorkspace' }));
    expect(screen.getByTestId('workspace-route')).toBeInTheDocument();
  });

  it('opens settings from the workspace gear action', () => {
    render(
      <MemoryRouter initialEntries={['/projects/p1']}>
        <Routes>
          <Route path='/projects/:projectId' element={<ProjectWorkspacePage />} />
          <Route path='/projects/:projectId/settings' element={<div data-testid='settings-route' />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'projects.settings.open' }));
    expect(screen.getByTestId('settings-route')).toBeInTheDocument();
  });
});
