/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  KaneoGiteaIntegration,
  KaneoGithubIntegration,
  KaneoGitlabIntegration,
  KaneoIntegrationProvider,
  KaneoIntegrationUpsertInput,
  KaneoIntegrationVerification,
  KaneoProjectIntegration,
} from '@/common/types/kaneoIntegrations';

export type IntegrationFormValues = {
  baseUrl: string;
  accessToken: string;
  repositoryOwner: string;
  repositoryName: string;
};

export const emptyIntegrationForm = (): IntegrationFormValues => ({
  baseUrl: '',
  accessToken: '',
  repositoryOwner: '',
  repositoryName: '',
});

type CredentialIntegration = KaneoGitlabIntegration | KaneoGiteaIntegration;

export const isCredentialIntegration = (
  integration: KaneoProjectIntegration | undefined
): integration is CredentialIntegration =>
  Boolean(integration && ('baseUrl' in integration || 'maskedAccessToken' in integration));

export const integrationFormValues = (
  provider: KaneoIntegrationProvider,
  integration?: KaneoProjectIntegration
): IntegrationFormValues => {
  if (!integration) return emptyIntegrationForm();
  if (provider === 'github') {
    return {
      ...emptyIntegrationForm(),
      repositoryOwner: integration.repositoryOwner,
      repositoryName: integration.repositoryName,
    };
  }
  return {
    baseUrl: isCredentialIntegration(integration) ? integration.baseUrl : '',
    accessToken: '',
    repositoryOwner: integration.repositoryOwner,
    repositoryName: integration.repositoryName,
  };
};

/** Build a create/update body while keeping an entered token ephemeral. */
export const integrationUpsertInput = (
  provider: KaneoIntegrationProvider,
  values: IntegrationFormValues
): KaneoIntegrationUpsertInput => {
  const base: KaneoIntegrationUpsertInput = {
    repositoryOwner: values.repositoryOwner.trim(),
    repositoryName: values.repositoryName.trim(),
  };
  if (provider === 'github') return base;
  const baseUrl = values.baseUrl.trim().replace(/\/$/, '');
  const accessToken = values.accessToken.trim();
  return {
    ...base,
    baseUrl,
    ...(accessToken ? { accessToken } : {}),
  };
};

export const isAbsoluteHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

export const validateIntegrationForm = (
  provider: KaneoIntegrationProvider,
  values: IntegrationFormValues,
  existing: boolean
): Partial<Record<keyof IntegrationFormValues, string>> => {
  const errors: Partial<Record<keyof IntegrationFormValues, string>> = {};
  if (provider !== 'github') {
    if (!values.baseUrl.trim()) errors.baseUrl = 'required';
    else if (!isAbsoluteHttpUrl(values.baseUrl)) errors.baseUrl = 'invalidUrl';
    if (!existing && !values.accessToken.trim()) errors.accessToken = 'required';
  }
  if (!values.repositoryOwner.trim()) errors.repositoryOwner = 'required';
  if (!values.repositoryName.trim()) errors.repositoryName = 'required';
  return errors;
};

export const commentTaskLink = (provider: KaneoIntegrationProvider, integration?: KaneoProjectIntegration): boolean => {
  if (!integration) return false;
  if (provider === 'github') return (integration as KaneoGithubIntegration).commentTaskLinkOnGitHubIssue !== false;
  if (provider === 'gitlab') {
    return (integration as KaneoGitlabIntegration).commentTaskLinkOnGitLabIssue !== false;
  }
  return (integration as KaneoGiteaIntegration).commentTaskLinkOnGiteaIssue !== false;
};

export const verificationSucceeded = (
  _provider: KaneoIntegrationProvider,
  verification?: KaneoIntegrationVerification
): boolean => {
  if (!verification) return false;
  return verification.isInstalled && verification.hasRequiredPermissions && verification.repositoryExists === true;
};

export const verificationMessage = (verification?: KaneoIntegrationVerification): string => verification?.message ?? '';

export const missingPermissions = (verification?: KaneoIntegrationVerification): string[] =>
  verification?.missingPermissions ?? [];

export const integrationRepositoryLabel = (integration?: KaneoProjectIntegration): string =>
  integration ? `${integration.repositoryOwner}/${integration.repositoryName}` : '';

export const importedIssueCount = (
  result: { imported: number; updated: number; skipped: number } | undefined
): number => (result ? result.imported + result.updated + result.skipped : 0);
