/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Empty, Spin, Tag, Typography } from '@arco-design/web-react';
import { ArrowLeft, Refresh, SettingTwo } from '@icon-park/react';
import { useKaneoTeams } from './hooks/useKaneoProjects';
import { IntegrationsSection } from './settings/IntegrationsSection';
import { useProjectIntegrations } from './settings/useProjectIntegrations';
import { integrationErrorInfo, isIntegrationSessionError } from './settings/integrationErrors';

const ProjectSettingsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { projectId } = useParams<{ projectId: string }>();
  const state = useProjectIntegrations(projectId);
  const { teams } = useKaneoTeams(Boolean(projectId));
  const team = teams.find((candidate) => candidate.id === state.project?.teamId);
  const canManage = team?.role === 'owner';
  const projectErrorInfo = state.projectError ? integrationErrorInfo(state.projectError) : null;
  const notFound = projectErrorInfo?.kind === 'not_found';
  const sessionError = state.projectError ? isIntegrationSessionError(state.projectError) : false;

  const backToWorkspace = () => navigate(`/projects/${projectId}`);

  if (!projectId) {
    return (
      <div className='flex size-full items-center justify-center'>
        <Empty description={t('projects.workspace.notFound')} />
        <Button className='ml-12px' onClick={() => navigate('/projects')}>
          {t('projects.workspace.back')}
        </Button>
      </div>
    );
  }

  return (
    <div className='flex size-full min-h-0 flex-col'>
      <div className='flex flex-wrap items-center gap-10px border-b border-solid border-[var(--color-border-2)] px-20px py-12px md:px-32px'>
        <Button
          type='text'
          icon={<ArrowLeft size={16} />}
          onClick={backToWorkspace}
          aria-label={t('projects.settings.backToWorkspace')}
        />
        <span className='flex h-30px w-30px items-center justify-center rounded-8px bg-[var(--color-fill-2)] text-16px'>
          {state.project?.icon || '📋'}
        </span>
        <div className='min-w-0'>
          <div className='truncate text-16px font-medium text-t-primary'>
            {state.project?.name || t('projects.settings.title')}
          </div>
          <div className='flex items-center gap-6px text-11px text-t-secondary'>
            <SettingTwo size={11} />
            <span>{t('projects.settings.title')}</span>
            {state.project?.slug ? <span>· {state.project.slug}</span> : null}
          </div>
        </div>
        <span className='flex-1' />
        <Tag size='small'>{t('projects.settings.integrationsTab')}</Tag>
      </div>

      <div className='min-h-0 flex-1 overflow-y-auto px-20px py-20px md:px-32px'>
        <div className='mx-auto flex w-full max-w-980px flex-col gap-20px'>
          {state.projectError ? (
            <div className='flex flex-col gap-12px'>
              <Alert
                type={notFound ? 'warning' : 'error'}
                content={
                  notFound
                    ? t('projects.workspace.notFound')
                    : sessionError
                      ? t('projects.integrations.errors.link_required')
                      : t(`projects.integrations.errors.${projectErrorInfo?.kind ?? 'unknown'}`)
                }
              />
              <div className='flex flex-wrap gap-8px'>
                <Button onClick={() => navigate('/projects')}>{t('projects.workspace.back')}</Button>
                {sessionError ? (
                  <Button type='primary' onClick={() => navigate('/login', { state: { from: location } })}>
                    {t('common.kaneoLogin.signIn')}
                  </Button>
                ) : (
                  <Button type='primary' icon={<Refresh size={14} />} onClick={() => void state.refreshProject()}>
                    {t('projects.list.retry')}
                  </Button>
                )}
              </div>
            </div>
          ) : state.projectLoading && !state.project ? (
            <div className='flex min-h-240px items-center justify-center'>
              <Spin size={32} />
            </div>
          ) : !state.project ? (
            <Empty description={t('projects.workspace.notFound')} />
          ) : (
            <>
              <div className='flex flex-col gap-4px'>
                <Typography.Title heading={4} className='!m-0'>
                  {state.project.name}
                </Typography.Title>
                {state.project.description ? (
                  <Typography.Text type='secondary'>{state.project.description}</Typography.Text>
                ) : null}
              </div>
              <IntegrationsSection state={state} canManage={canManage} />
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProjectSettingsPage;
