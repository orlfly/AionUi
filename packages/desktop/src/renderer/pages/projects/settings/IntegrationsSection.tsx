/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Alert, Typography } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import { CredentialIntegrationCard } from './CredentialIntegrationCard';
import { GithubIntegrationCard } from './GithubIntegrationCard';
import type { ProjectIntegrationsState } from './useProjectIntegrations';

type IntegrationsSectionProps = {
  state: ProjectIntegrationsState;
  canManage: boolean;
};

export const IntegrationsSection: React.FC<IntegrationsSectionProps> = ({ state, canManage }) => {
  const { t } = useTranslation();

  return (
    <section className='flex flex-col gap-16px' aria-labelledby='project-integrations-title'>
      <div className='flex flex-col gap-4px'>
        <Typography.Title id='project-integrations-title' heading={5} className='!m-0'>
          {t('projects.integrations.title')}
        </Typography.Title>
        <Typography.Text type='secondary'>{t('projects.integrations.description')}</Typography.Text>
      </div>
      {!canManage ? <Alert type='info' content={t('projects.integrations.ownerOnly')} /> : null}
      <div data-testid='integration-github-card'>
        <GithubIntegrationCard
          projectId={state.projectId!}
          integration={state.github.integration}
          loading={state.github.loading}
          error={state.github.error}
          refresh={state.github.refresh}
          appInfo={state.githubAppInfo}
          appInfoLoading={state.githubAppInfoLoading}
          appInfoError={state.githubAppInfoError}
          refreshAppInfo={state.refreshGithubAppInfo}
          canManage={canManage}
        />
      </div>
      <div data-testid='integration-gitlab-card'>
        <CredentialIntegrationCard
          projectId={state.projectId!}
          provider='gitlab'
          integration={state.gitlab.integration}
          loading={state.gitlab.loading}
          error={state.gitlab.error}
          refresh={state.gitlab.refresh}
          canManage={canManage}
        />
      </div>
      <div data-testid='integration-gitea-card'>
        <CredentialIntegrationCard
          projectId={state.projectId!}
          provider='gitea'
          integration={state.gitea.integration}
          loading={state.gitea.loading}
          error={state.gitea.error}
          refresh={state.gitea.refresh}
          canManage={canManage}
        />
      </div>
    </section>
  );
};
