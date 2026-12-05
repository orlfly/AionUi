/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/** VCS providers exposed by the project settings integration surface. */
export type KaneoIntegrationProvider = 'github' | 'gitlab' | 'gitea';

/** Common fields returned for every connected integration. */
export type KaneoIntegrationBase = {
  id: string;
  projectId: string;
  repositoryOwner: string;
  repositoryName: string;
  branchPattern?: string;
  isActive: boolean | null;
  createdAt: string;
  updatedAt: string;
};

export type KaneoGithubImportResult = {
  runId: string;
  pending: boolean;
  imported: number;
  updated: number;
  skipped: number;
};

export type KaneoGithubIntegration = KaneoIntegrationBase & {
  installationId: number | null;
  requiresVerification: boolean;
  importProgress?: KaneoGithubImportResult;
  commentTaskLinkOnGitHubIssue?: boolean;
};

export type KaneoGitlabIntegration = KaneoIntegrationBase & {
  baseUrl: string;
  maskedAccessToken: string;
  webhookUrl?: string;
  webhookSecret?: string;
  commentTaskLinkOnGitLabIssue?: boolean;
};

export type KaneoGiteaIntegration = KaneoIntegrationBase & {
  baseUrl: string;
  maskedAccessToken: string;
  webhookUrl?: string;
  webhookSecret?: string;
  commentTaskLinkOnGiteaIssue?: boolean;
};

export type KaneoProjectIntegration = KaneoGithubIntegration | KaneoGitlabIntegration | KaneoGiteaIntegration;

export type KaneoGithubAppInfo = {
  accountConnected: boolean;
  accountLinkingAvailable: boolean;
  appName: string | null;
};

export type KaneoGithubVerification = {
  isInstalled: boolean;
  installationId: number | null;
  repositoryExists: boolean | null;
  repositoryPrivate: boolean | null;
  permissions: Record<string, string> | null;
  hasRequiredPermissions: boolean;
  missingPermissions: string[];
  message: string;
  settingsUrl?: string;
  installationUrl?: string;
};

export type KaneoGitlabVerification = {
  isInstalled: boolean;
  hasRequiredPermissions: boolean;
  repositoryExists: boolean;
  repositoryPrivate: boolean | null;
  missingPermissions: string[];
  authenticatedAs: {
    id: number;
    username: string;
    name: string | null;
    avatarUrl: string | null;
    bot: boolean;
  } | null;
  tokenScopes: string[];
  message: string;
  failureReason: 'not_a_gitlab_instance' | 'redirected' | 'repository_not_found' | null;
};

export type KaneoGiteaVerification = {
  isInstalled: boolean;
  hasRequiredPermissions: boolean;
  repositoryExists: boolean;
  repositoryPrivate: boolean | null;
  missingPermissions: string[];
  message: string;
  failureReason: 'not_a_gitea_instance' | 'redirected' | 'repository_not_found' | null;
};

export type KaneoIntegrationVerification = KaneoGithubVerification | KaneoGitlabVerification | KaneoGiteaVerification;

export type KaneoGithubRepository = {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  owner: { login: string; avatar_url: string; type: string };
  description: string | null;
  html_url: string;
  permissions?: { admin: boolean; push: boolean; pull: boolean };
  updated_at: string;
  installation_id: number;
};

export type KaneoGithubRepositoryList = {
  repositories: KaneoGithubRepository[];
  installations: {
    id: number;
    account: { login: string; type: string } | null;
    repositories: string[];
  }[];
  total: number;
  nextPage: { installationPage: number; repositoryPage: number } | null;
};

export type KaneoGitRepository = {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  private: boolean;
  html_url: string;
};

export type KaneoRepositoryList = {
  repositories: KaneoGitRepository[];
};

export type KaneoRepository = KaneoGithubRepository | KaneoGitRepository;

export type KaneoIssueImportResult = {
  imported: number;
  updated: number;
  skipped: number;
  errors?: string[];
};

/** GitHub adds resumable fields; GitLab/Gitea return only the common counts. */
export type KaneoIntegrationImportResult = KaneoIssueImportResult & {
  runId?: string;
  pending?: boolean;
};

export type KaneoIntegrationUpsertInput = {
  baseUrl?: string;
  accessToken?: string;
  repositoryOwner: string;
  repositoryName: string;
};

export type KaneoIntegrationVerifyInput = {
  baseUrl?: string;
  accessToken?: string;
  repositoryOwner: string;
  repositoryName: string;
};

export type KaneoIntegrationUpdateInput = {
  isActive?: boolean;
  commentTaskLink?: boolean;
};

export type KaneoIntegrationRepositoryInput = {
  baseUrl?: string;
  accessToken?: string;
  installationPage?: number;
  repositoryPage?: number;
};

export type KaneoIntegrationImportInput = {
  runId?: string;
};

export type KaneoGithubLinkResult = {
  url?: string;
  [key: string]: unknown;
};

/** Provider-specific integration fields used by the settings cards. */
export type KaneoGithubIntegrationView = KaneoGithubIntegration;
export type KaneoGitlabIntegrationView = KaneoGitlabIntegration;
export type KaneoGiteaIntegrationView = KaneoGiteaIntegration;
