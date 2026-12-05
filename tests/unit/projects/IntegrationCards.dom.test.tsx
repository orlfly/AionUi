/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfigProvider, Message } from '@arco-design/web-react';
import type {
  KaneoGithubAppInfo,
  KaneoGithubIntegration,
  KaneoGitlabIntegration,
  KaneoProjectIntegration,
} from '@/common/types/kaneoIntegrations';
import { GithubIntegrationCard } from '@/renderer/pages/projects/settings/GithubIntegrationCard';
import { CredentialIntegrationCard } from '@/renderer/pages/projects/settings/CredentialIntegrationCard';
import { IntegrationsSection } from '@/renderer/pages/projects/settings/IntegrationsSection';
import type { ProjectIntegrationsState } from '@/renderer/pages/projects/settings/useProjectIntegrations';

const api = vi.hoisted(() => ({
  githubLink: { invoke: vi.fn() },
  verifyIntegration: { invoke: vi.fn() },
  connectIntegration: { invoke: vi.fn() },
  updateIntegration: { invoke: vi.fn() },
  disconnectIntegration: { invoke: vi.fn() },
  integrationRepositories: { invoke: vi.fn() },
  importIntegrationIssues: { invoke: vi.fn() },
}));

vi.mock('@/renderer/services/kaneoProject', () => ({
  kaneoProjectApi: api,
  kaneoErrorCode: (error: unknown) =>
    error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '',
  kaneoErrorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  isKaneoLinkRequired: (error: unknown) =>
    Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'KANEO_LINK_REQUIRED'),
}));

vi.mock('@/renderer/utils/platform', () => ({
  openExternalUrl: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/renderer/utils/ui/clipboard', () => ({
  copyText: vi.fn(() => Promise.resolve()),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const liveAppInfo: KaneoGithubAppInfo = {
  appName: 'aionui-app',
  accountConnected: true,
  accountLinkingAvailable: true,
};

const githubVerification = {
  isInstalled: true,
  installationId: 42,
  repositoryExists: true,
  repositoryPrivate: false,
  permissions: { contents: 'write' },
  hasRequiredPermissions: true,
  missingPermissions: [],
  message: 'GitHub installation verified',
};

const gitlabVerification = {
  isInstalled: true,
  hasRequiredPermissions: true,
  repositoryExists: true,
  repositoryPrivate: false,
  missingPermissions: [],
  authenticatedAs: { id: 1, username: 'acme', name: 'Acme', avatarUrl: null, bot: false },
  tokenScopes: ['api'],
  message: 'GitLab access verified',
  failureReason: null,
};

const githubIntegration: KaneoGithubIntegration = {
  id: 'gh-1',
  projectId: 'p1',
  repositoryOwner: 'acme',
  repositoryName: 'app',
  installationId: 42,
  requiresVerification: false,
  commentTaskLinkOnGitHubIssue: true,
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const gitlabIntegration: KaneoGitlabIntegration = {
  id: 'gl-1',
  projectId: 'p1',
  baseUrl: 'https://gitlab.example.com',
  repositoryOwner: 'acme',
  repositoryName: 'app',
  maskedAccessToken: 'glpa••••cret',
  webhookUrl: 'https://kaneo.example.com/api/gitlab-integration/webhook/gl-1',
  webhookSecret: 'webhook-secret',
  commentTaskLinkOnGitLabIssue: true,
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const renderWithProvider = (node: React.ReactNode) => render(<ConfigProvider>{node}</ConfigProvider>);

const cardProps = {
  projectId: 'p1',
  loading: false,
  error: null,
  refresh: vi.fn(() => Promise.resolve()),
  canManage: true,
};

const emptyQuery = (integration?: KaneoProjectIntegration) => ({
  integration,
  loading: false,
  error: null,
  refresh: vi.fn(() => Promise.resolve()),
});

const createState = (overrides: Partial<ProjectIntegrationsState> = {}): ProjectIntegrationsState =>
  ({
    projectId: 'p1',
    project: {
      id: 'p1',
      teamId: 't1',
      slug: 'alpha',
      icon: '📋',
      name: 'Alpha',
      description: null,
      createdAt: null,
      isPublic: false,
      archivedAt: null,
      position: null,
      lastTaskNumber: null,
    },
    projectLoading: false,
    projectError: null,
    refreshProject: vi.fn(),
    github: emptyQuery(),
    gitlab: emptyQuery(),
    gitea: emptyQuery(),
    githubAppInfo: liveAppInfo,
    githubAppInfoLoading: false,
    githubAppInfoError: null,
    refreshGithubAppInfo: vi.fn(),
    ...overrides,
  }) as ProjectIntegrationsState;

beforeEach(() => {
  vi.clearAllMocks();
  for (const method of ['success', 'error', 'info', 'warning'] as const) {
    Object.defineProperty(Message, method, { configurable: true, value: vi.fn() });
  }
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
  api.verifyIntegration.invoke.mockResolvedValue(githubVerification);
  api.connectIntegration.invoke.mockResolvedValue(githubIntegration);
  api.updateIntegration.invoke.mockResolvedValue(githubIntegration);
  api.disconnectIntegration.invoke.mockResolvedValue({ success: true });
  api.importIntegrationIssues.invoke.mockResolvedValue({ imported: 1, updated: 0, skipped: 0 });
  api.integrationRepositories.invoke.mockResolvedValue({
    repositories: [],
    installations: [],
    total: 0,
    nextPage: null,
  });
});

describe('GitHub integration card', () => {
  it('explains an unconfigured GitHub App without offering actions', () => {
    renderWithProvider(
      <GithubIntegrationCard
        {...cardProps}
        appInfo={{ appName: null, accountConnected: false, accountLinkingAvailable: false }}
        appInfoLoading={false}
        appInfoError={null}
        refreshAppInfo={vi.fn()}
      />
    );

    expect(screen.getByText('projects.integrations.github.appNotConfigured')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'projects.integrations.verify' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'projects.integrations.github.linkAccount' })).not.toBeInTheDocument();
  });

  it('starts the external account-link flow when GitHub OAuth is available', async () => {
    api.githubLink.invoke.mockResolvedValue({ url: 'https://github.com/login/oauth/authorize?client_id=x' });
    const { openExternalUrl } = await import('@/renderer/utils/platform');
    renderWithProvider(
      <GithubIntegrationCard
        {...cardProps}
        appInfo={{ appName: 'aionui-app', accountConnected: false, accountLinkingAvailable: true }}
        appInfoLoading={false}
        appInfoError={null}
        refreshAppInfo={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'projects.integrations.github.linkAccount' }));
    await waitFor(() => expect(api.githubLink.invoke).toHaveBeenCalled());
    await waitFor(() =>
      expect(openExternalUrl).toHaveBeenCalledWith('https://github.com/login/oauth/authorize?client_id=x')
    );
  });

  it('verifies the installation and connects a repository', async () => {
    renderWithProvider(
      <GithubIntegrationCard
        {...cardProps}
        appInfo={liveAppInfo}
        appInfoLoading={false}
        appInfoError={null}
        refreshAppInfo={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText('projects.integrations.repository.owner'), {
      target: { value: 'acme' },
    });
    fireEvent.change(screen.getByLabelText('projects.integrations.repository.name'), {
      target: { value: 'app' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'projects.integrations.verify' }));

    await waitFor(() =>
      expect(api.verifyIntegration.invoke).toHaveBeenCalledWith({
        projectId: 'p1',
        provider: 'github',
        repositoryOwner: 'acme',
        repositoryName: 'app',
      })
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'projects.integrations.connect' })).not.toBeDisabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'projects.integrations.connect' }));

    await waitFor(() =>
      expect(api.connectIntegration.invoke).toHaveBeenCalledWith({
        projectId: 'p1',
        provider: 'github',
        repositoryOwner: 'acme',
        repositoryName: 'app',
      })
    );
  });

  it('resumes a pending GitHub import with the stored run id', async () => {
    renderWithProvider(
      <GithubIntegrationCard
        {...cardProps}
        integration={{
          ...githubIntegration,
          importProgress: { runId: 'run-1', pending: true, imported: 1, updated: 0, skipped: 0 },
        }}
        appInfo={liveAppInfo}
        appInfoLoading={false}
        appInfoError={null}
        refreshAppInfo={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'projects.integrations.import.resume' }));
    await waitFor(() =>
      expect(api.importIntegrationIssues.invoke).toHaveBeenCalledWith({
        projectId: 'p1',
        provider: 'github',
        runId: 'run-1',
      })
    );
  });
});

describe('credential integration card', () => {
  it('shows validation help only after a field is touched', () => {
    renderWithProvider(<CredentialIntegrationCard {...cardProps} provider='gitlab' />);

    expect(screen.queryByText('projects.integrations.credentials.required')).not.toBeInTheDocument();
    expect(screen.queryByText('projects.integrations.credentials.invalidUrl')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('projects.integrations.credentials.baseUrl'), {
      target: { value: 'not-a-url' },
    });

    expect(screen.getByText('projects.integrations.credentials.invalidUrl')).toBeInTheDocument();
  });

  it('verifies a new GitLab integration and sends the token only when entered', async () => {
    api.verifyIntegration.invoke.mockResolvedValue(gitlabVerification);
    renderWithProvider(<CredentialIntegrationCard {...cardProps} provider='gitlab' />);

    fireEvent.change(screen.getByLabelText('projects.integrations.credentials.baseUrl'), {
      target: { value: 'https://gitlab.example.com' },
    });
    fireEvent.change(screen.getByLabelText('projects.integrations.credentials.accessToken'), {
      target: { value: 'glpat-123' },
    });
    fireEvent.change(screen.getByLabelText('projects.integrations.repository.owner'), {
      target: { value: 'acme' },
    });
    fireEvent.change(screen.getByLabelText('projects.integrations.repository.name'), {
      target: { value: 'app' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'projects.integrations.verify' }));

    await waitFor(() =>
      expect(api.verifyIntegration.invoke).toHaveBeenCalledWith({
        projectId: 'p1',
        provider: 'gitlab',
        baseUrl: 'https://gitlab.example.com',
        accessToken: 'glpat-123',
        repositoryOwner: 'acme',
        repositoryName: 'app',
      })
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'projects.integrations.connect' })).not.toBeDisabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'projects.integrations.connect' }));

    await waitFor(() =>
      expect(api.connectIntegration.invoke).toHaveBeenCalledWith({
        projectId: 'p1',
        provider: 'gitlab',
        baseUrl: 'https://gitlab.example.com',
        accessToken: 'glpat-123',
        repositoryOwner: 'acme',
        repositoryName: 'app',
      })
    );
  });

  it('updates without a replacement token and masks webhook secrets by default', async () => {
    const { copyText } = await import('@/renderer/utils/ui/clipboard');
    renderWithProvider(<CredentialIntegrationCard {...cardProps} provider='gitlab' integration={gitlabIntegration} />);

    expect(screen.getByText('glpa••••cret')).toBeInTheDocument();
    expect(screen.queryByText('webhook-secret')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'projects.integrations.webhook.revealSecret' }));
    expect(screen.getByText('webhook-secret')).toBeInTheDocument();

    const copyButtons = screen.getAllByRole('button', { name: 'projects.integrations.copy' });
    fireEvent.click(copyButtons[copyButtons.length - 1]);
    await waitFor(() => expect(copyText).toHaveBeenCalledWith('webhook-secret'));

    fireEvent.click(screen.getByRole('button', { name: 'projects.integrations.update' }));
    await waitFor(() =>
      expect(api.connectIntegration.invoke).toHaveBeenCalledWith({
        projectId: 'p1',
        provider: 'gitlab',
        baseUrl: 'https://gitlab.example.com',
        repositoryOwner: 'acme',
        repositoryName: 'app',
      })
    );
  });
});

describe('integration permissions and isolation', () => {
  it('shows a read-only state to non-owners', () => {
    renderWithProvider(<IntegrationsSection state={createState()} canManage={false} />);

    expect(screen.getByText('projects.integrations.ownerOnly')).toBeInTheDocument();
    const verifyButtons = screen.getAllByRole('button', { name: 'projects.integrations.verify' });
    expect(verifyButtons.length).toBeGreaterThan(0);
    expect(verifyButtons.every((button) => button.hasAttribute('disabled'))).toBe(true);
  });

  it('keeps provider cards independent when one status request fails', () => {
    const error = new Error('upstream unavailable');
    const state = createState({
      github: { ...emptyQuery(), error },
    });
    renderWithProvider(<IntegrationsSection state={state} canManage />);
    expect(screen.getByText('projects.integrations.errors.unknown')).toBeInTheDocument();
    expect(screen.getByText('projects.integrations.title')).toBeInTheDocument();
    expect(screen.getAllByLabelText('projects.integrations.credentials.baseUrl')).toHaveLength(2);
  });
});
