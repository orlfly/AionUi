/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { BackendHttpError } from '@/common/adapter/httpBridge';
import type { KaneoGitlabIntegration } from '@/common/types/kaneoIntegrations';
import {
  commentTaskLink,
  integrationUpsertInput,
  validateIntegrationForm,
  verificationSucceeded,
} from '@/renderer/pages/projects/settings/integrationForm';
import { integrationErrorInfo } from '@/renderer/pages/projects/settings/integrationErrors';

describe('project integration form helpers', () => {
  it('keeps an entered token ephemeral and omits a blank replacement token', () => {
    const created = integrationUpsertInput('gitlab', {
      baseUrl: ' https://gitlab.example.com/ ',
      accessToken: ' glpat-secret ',
      repositoryOwner: ' acme ',
      repositoryName: ' app ',
    });
    expect(created).toEqual({
      baseUrl: 'https://gitlab.example.com',
      accessToken: 'glpat-secret',
      repositoryOwner: 'acme',
      repositoryName: 'app',
    });

    const updated = integrationUpsertInput('gitea', {
      baseUrl: 'https://gitea.example.com',
      accessToken: '   ',
      repositoryOwner: 'acme',
      repositoryName: 'app',
    });
    expect(updated).toEqual({
      baseUrl: 'https://gitea.example.com',
      repositoryOwner: 'acme',
      repositoryName: 'app',
    });
    expect(updated).not.toHaveProperty('accessToken');
  });

  it('requires credentials for a new integration but not for an existing one', () => {
    expect(
      validateIntegrationForm(
        'gitlab',
        { baseUrl: '', accessToken: '', repositoryOwner: '', repositoryName: '' },
        false
      )
    ).toMatchObject({ baseUrl: 'required', accessToken: 'required', repositoryOwner: 'required' });

    expect(
      validateIntegrationForm(
        'gitlab',
        {
          baseUrl: 'https://gitlab.example.com',
          accessToken: '',
          repositoryOwner: 'acme',
          repositoryName: 'app',
        },
        true
      )
    ).toEqual({});
  });

  it('treats an absent comment toggle as enabled and requires all verification checks', () => {
    const integration = {
      id: 'i1',
      projectId: 'p1',
      baseUrl: 'https://gitlab.example.com',
      repositoryOwner: 'acme',
      repositoryName: 'app',
      maskedAccessToken: 'glpa••••cret',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    } satisfies KaneoGitlabIntegration;
    expect(commentTaskLink('gitlab', integration)).toBe(true);
    expect(commentTaskLink('gitlab', { ...integration, commentTaskLinkOnGitLabIssue: false })).toBe(false);

    expect(
      verificationSucceeded('gitlab', {
        isInstalled: true,
        hasRequiredPermissions: true,
        repositoryExists: true,
        repositoryPrivate: false,
        missingPermissions: [],
        authenticatedAs: null,
        tokenScopes: [],
        message: 'ok',
        failureReason: null,
      })
    ).toBe(true);
    expect(
      verificationSucceeded('gitlab', {
        isInstalled: true,
        hasRequiredPermissions: false,
        repositoryExists: true,
        repositoryPrivate: false,
        missingPermissions: ['api'],
        authenticatedAs: null,
        tokenScopes: [],
        message: 'missing api',
        failureReason: null,
      })
    ).toBe(false);
  });

  it('classifies provider failures for actionable UI states', () => {
    const error = new BackendHttpError({
      method: 'POST',
      path: '/api/kaneo/projects/p1/integrations/gitlab',
      status: 409,
      body: { code: 'KANEO_CONFLICT', error: 'changed' },
    });
    expect(integrationErrorInfo(error).kind).toBe('conflict');

    const forbidden = new BackendHttpError({
      method: 'POST',
      path: '/api/kaneo/projects/p1/integrations/gitlab',
      status: 403,
      body: { error: 'forbidden' },
    });
    expect(integrationErrorInfo(forbidden).kind).toBe('forbidden');

    const session = new BackendHttpError({
      method: 'GET',
      path: '/api/kaneo/projects/p1',
      status: 428,
      body: { code: 'KANEO_SESSION_REQUIRED', error: 'sign in' },
    });
    expect(integrationErrorInfo(session).kind).toBe('link_required');
  });
});
