/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Message,
  Modal,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type {
  KaneoGithubAppInfo,
  KaneoGithubIntegration,
  KaneoGithubLinkResult,
  KaneoGithubRepositoryList,
  KaneoGithubVerification,
  KaneoIntegrationImportResult,
  KaneoRepository,
} from '@/common/types/kaneoIntegrations';
import { kaneoProjectApi } from '@renderer/services/kaneoProject';
import { openExternalUrl } from '@renderer/utils/platform';
import { RepositoryPickerModal } from './RepositoryPickerModal';
import { integrationErrorInfo } from './integrationErrors';
import {
  commentTaskLink,
  integrationFormValues,
  integrationUpsertInput,
  verificationMessage,
  verificationSucceeded,
  type IntegrationFormValues,
} from './integrationForm';

type GithubIntegrationCardProps = {
  projectId: string;
  integration?: KaneoGithubIntegration;
  loading: boolean;
  error: unknown;
  refresh: () => Promise<unknown>;
  appInfo?: KaneoGithubAppInfo;
  appInfoLoading: boolean;
  appInfoError: unknown;
  refreshAppInfo: () => Promise<unknown>;
  canManage: boolean;
};

export const GithubIntegrationCard: React.FC<GithubIntegrationCardProps> = ({
  projectId,
  integration,
  loading,
  error,
  refresh,
  appInfo,
  appInfoLoading,
  appInfoError,
  refreshAppInfo,
  canManage,
}) => {
  const { t } = useTranslation();
  const [form, setForm] = useState<IntegrationFormValues>(() => integrationFormValues('github', integration));
  const [verification, setVerification] = useState<KaneoGithubVerification | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [linkPending, setLinkPending] = useState(false);
  const [importResult, setImportResult] = useState<KaneoIntegrationImportResult | undefined>(
    integration?.importProgress
  );

  useEffect(() => {
    setForm(integrationFormValues('github', integration));
    setVerification(undefined);
    setImportResult(integration?.importProgress);
  }, [integration]);

  useEffect(() => {
    if (!linkPending || appInfo?.accountConnected) return;
    const timer = window.setInterval(() => {
      void refreshAppInfo();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [appInfo?.accountConnected, linkPending, refreshAppInfo]);

  const connected = Boolean(integration);
  const verificationOk = verificationSucceeded('github', verification);
  const errorInfo = error ? integrationErrorInfo(error) : null;
  const appInfoErrorInfo = appInfoError ? integrationErrorInfo(appInfoError) : null;
  const pendingImport = importResult?.pending === true || integration?.importProgress?.pending === true;
  const importRunId = importResult?.runId ?? integration?.importProgress?.runId;

  const setField = (field: keyof IntegrationFormValues, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setVerification(undefined);
  };

  const verify = async () => {
    setBusy('verify');
    try {
      const result = await kaneoProjectApi.verifyIntegration.invoke({
        projectId,
        provider: 'github',
        repositoryOwner: form.repositoryOwner.trim(),
        repositoryName: form.repositoryName.trim(),
      });
      setVerification(result as KaneoGithubVerification);
    } catch (err) {
      setVerification(undefined);
      Message.error(t(`projects.integrations.errors.${integrationErrorInfo(err).kind}`));
    } finally {
      setBusy(null);
    }
  };

  const connect = async () => {
    setBusy('connect');
    try {
      await kaneoProjectApi.connectIntegration.invoke({
        projectId,
        provider: 'github',
        ...integrationUpsertInput('github', form),
      });
      await refresh();
      setVerification(undefined);
      Message.success(t('projects.integrations.github.connected'));
    } catch (err) {
      Message.error(t(`projects.integrations.errors.${integrationErrorInfo(err).kind}`));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = () => {
    Modal.confirm({
      title: t('projects.integrations.disconnectTitle'),
      content: t('projects.integrations.disconnectConfirm', {
        repository: `${integration?.repositoryOwner}/${integration?.repositoryName}`,
      }),
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        await kaneoProjectApi.disconnectIntegration.invoke({ projectId, provider: 'github' });
        await refresh();
        setImportResult(undefined);
        Message.success(t('projects.integrations.disconnected'));
      },
    });
  };

  const toggleComments = async (checked: boolean) => {
    setBusy('comments');
    try {
      await kaneoProjectApi.updateIntegration.invoke({
        projectId,
        provider: 'github',
        commentTaskLink: checked,
      });
      await refresh();
    } catch (err) {
      Message.error(t(`projects.integrations.errors.${integrationErrorInfo(err).kind}`));
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const importIssues = async (runId?: string) => {
    setBusy('import');
    try {
      const result = await kaneoProjectApi.importIntegrationIssues.invoke({
        projectId,
        provider: 'github',
        ...(runId ? { runId } : {}),
      });
      setImportResult(result);
      if (!result.pending) {
        Message.success(t('projects.integrations.import.done'));
        await refresh();
      }
    } catch (err) {
      Message.error(t(`projects.integrations.errors.${integrationErrorInfo(err).kind}`));
    } finally {
      setBusy(null);
    }
  };

  const startLink = async () => {
    setBusy('link');
    try {
      const result = (await kaneoProjectApi.githubLink.invoke()) as KaneoGithubLinkResult;
      if (!result.url) {
        Message.error(t('projects.integrations.github.linkUnavailable'));
        return;
      }
      await openExternalUrl(result.url);
      setLinkPending(true);
      Message.info(t('projects.integrations.github.linkPending'));
    } catch (err) {
      Message.error(t(`projects.integrations.errors.${integrationErrorInfo(err).kind}`));
    } finally {
      setBusy(null);
    }
  };

  const loadRepositories = (page?: { installationPage: number; repositoryPage: number }) =>
    kaneoProjectApi.integrationRepositories
      .invoke({
        projectId,
        provider: 'github',
        installationPage: page?.installationPage,
        repositoryPage: page?.repositoryPage,
      })
      .then((result) => result as KaneoGithubRepositoryList);

  const selectRepository = (repository: KaneoRepository) => {
    const owner = 'owner' in repository ? repository.owner.login : '';
    setForm((current) => ({
      ...current,
      repositoryOwner: owner,
      repositoryName: repository.name,
    }));
    setVerification(undefined);
  };

  const header = (
    <div className='flex w-full flex-wrap items-center gap-8px'>
      <span className='text-14px font-medium text-t-primary'>GitHub</span>
      {connected ? (
        <Tag size='small' color={integration?.requiresVerification ? 'orange' : 'green'}>
          {integration?.requiresVerification
            ? t('projects.integrations.status.needsVerification')
            : t('projects.integrations.status.connected')}
        </Tag>
      ) : (
        <Tag size='small'>{t('projects.integrations.status.notConnected')}</Tag>
      )}
      {integration?.isActive === false ? (
        <Tag size='small' color='gray'>
          {t('projects.integrations.status.inactive')}
        </Tag>
      ) : null}
      <span className='flex-1' />
      {connected ? (
        <Button size='small' loading={busy === 'comments'} onClick={() => void refresh()}>
          {t('projects.integrations.refresh')}
        </Button>
      ) : null}
    </div>
  );

  return (
    <Card title={header} bordered>
      <div className='flex flex-col gap-12px'>
        {loading ? (
          <div className='flex min-h-80px items-center justify-center'>
            <Spin />
          </div>
        ) : null}
        {errorInfo ? (
          <Alert
            type='error'
            content={
              <div className='flex flex-col gap-8px'>
                <span>{t(`projects.integrations.errors.${errorInfo.kind}`)}</span>
                <Button size='mini' onClick={() => void refresh()}>
                  {t('projects.integrations.retry')}
                </Button>
              </div>
            }
          />
        ) : null}
        {appInfoLoading ? (
          <div className='flex min-h-40px items-center gap-8px text-12px text-t-secondary'>
            <Spin size={14} /> {t('projects.integrations.github.readingAppInfo')}
          </div>
        ) : null}
        {appInfoErrorInfo ? (
          <Alert type='error' content={t(`projects.integrations.errors.${appInfoErrorInfo.kind}`)} />
        ) : null}
        {!appInfoLoading && appInfo && !appInfo.appName ? (
          <Alert
            type='info'
            content={
              <div className='flex flex-col gap-6px'>
                <span>{t('projects.integrations.github.appNotConfigured')}</span>
                <span className='text-11px text-t-secondary'>{t('projects.integrations.github.appEnvHint')}</span>
                <Space wrap>
                  <Typography.Text code>GITHUB_APP_ID</Typography.Text>
                  <Typography.Text code>GITHUB_APP_NAME</Typography.Text>
                  <Typography.Text code>GITHUB_APP_PRIVATE_KEY</Typography.Text>
                  <Typography.Text code>GITHUB_OAUTH_CLIENT_ID</Typography.Text>
                  <Typography.Text code>GITHUB_OAUTH_CLIENT_SECRET</Typography.Text>
                </Space>
              </div>
            }
          />
        ) : null}

        {appInfo?.appName && !appInfo.accountConnected ? (
          <Alert
            type='warning'
            content={
              <div className='flex flex-col gap-8px'>
                <span>
                  {appInfo.accountLinkingAvailable
                    ? t('projects.integrations.github.accountNotLinked')
                    : t('projects.integrations.github.accountLinkUnavailable')}
                </span>
                {canManage && appInfo.accountLinkingAvailable ? (
                  <div className='flex items-center gap-8px'>
                    <Button type='primary' size='small' loading={busy === 'link'} onClick={() => void startLink()}>
                      {t('projects.integrations.github.linkAccount')}
                    </Button>
                    <Button size='small' onClick={() => void refreshAppInfo()}>
                      {t('projects.integrations.refresh')}
                    </Button>
                  </div>
                ) : null}
                {linkPending && !appInfo.accountConnected ? (
                  <span className='text-11px text-t-secondary'>{t('projects.integrations.github.waitingForLink')}</span>
                ) : null}
              </div>
            }
          />
        ) : null}

        {connected && integration ? (
          <div className='flex flex-col gap-12px'>
            <div className='flex flex-wrap items-center gap-8px'>
              <Tag color='arcoblue'>
                {integration.repositoryOwner}/{integration.repositoryName}
              </Tag>
              <span className='text-11px text-t-secondary'>
                {t('projects.integrations.github.installation', {
                  id: integration.installationId ?? '-',
                })}
              </span>
            </div>
            {integration.requiresVerification ? (
              <Alert type='warning' content={t('projects.integrations.github.needsVerification')} />
            ) : null}
            <div className='flex flex-wrap items-center gap-10px'>
              <span className='text-13px text-t-primary'>{t('projects.integrations.commentTaskLink')}</span>
              <Switch
                checked={commentTaskLink('github', integration)}
                loading={busy === 'comments'}
                disabled={!canManage}
                onChange={(checked) => void toggleComments(checked)}
                aria-label={t('projects.integrations.commentTaskLink')}
              />
            </div>
            <div className='flex flex-wrap items-center gap-8px'>
              <Button
                loading={busy === 'import'}
                disabled={!canManage || integration.requiresVerification}
                onClick={() => void importIssues(pendingImport ? importRunId : undefined)}
              >
                {pendingImport ? t('projects.integrations.import.resume') : t('projects.integrations.import.start')}
              </Button>
              <Button status='danger' disabled={!canManage} onClick={disconnect}>
                {t('projects.integrations.disconnect')}
              </Button>
            </div>
            {importResult ? (
              <Alert
                type={importResult.pending ? 'info' : 'success'}
                content={t('projects.integrations.import.summary', {
                  imported: importResult.imported,
                  updated: importResult.updated,
                  skipped: importResult.skipped,
                })}
              />
            ) : null}
          </div>
        ) : null}

        {!connected && appInfo?.appName && appInfo.accountConnected ? (
          <div className='flex flex-col gap-12px'>
            <Form layout='vertical'>
              <div className='grid grid-cols-1 gap-10px md:grid-cols-2'>
                <Form.Item label={t('projects.integrations.repository.owner')}>
                  <Input
                    value={form.repositoryOwner}
                    onChange={(value) => setField('repositoryOwner', value)}
                    placeholder='owner'
                    aria-label={t('projects.integrations.repository.owner')}
                    disabled={!canManage}
                  />
                </Form.Item>
                <Form.Item label={t('projects.integrations.repository.name')}>
                  <Input
                    value={form.repositoryName}
                    onChange={(value) => setField('repositoryName', value)}
                    placeholder='repository'
                    aria-label={t('projects.integrations.repository.name')}
                    disabled={!canManage}
                  />
                </Form.Item>
              </div>
            </Form>
            <div className='flex flex-wrap items-center gap-8px'>
              <Button size='small' disabled={!canManage} onClick={() => setPickerVisible(true)}>
                {t('projects.integrations.repository.browse')}
              </Button>
              <Button
                size='small'
                loading={busy === 'verify'}
                disabled={!canManage || !form.repositoryOwner.trim() || !form.repositoryName.trim()}
                onClick={() => void verify()}
              >
                {t('projects.integrations.verify')}
              </Button>
              <Button
                type='primary'
                size='small'
                loading={busy === 'connect'}
                disabled={!canManage || !verificationOk}
                onClick={() => void connect()}
              >
                {t('projects.integrations.connect')}
              </Button>
            </div>
            {!verificationOk ? (
              <span className='text-11px text-t-secondary'>{t('projects.integrations.github.verifyFirst')}</span>
            ) : (
              <Alert
                type='success'
                content={verificationMessage(verification) || t('projects.integrations.verifySuccess')}
              />
            )}
            {verification && !verificationOk ? (
              <Alert type='warning' content={verificationMessage(verification)} />
            ) : null}
          </div>
        ) : null}
        {!connected && appInfo?.appName && !appInfo.accountConnected && !appInfo.accountLinkingAvailable ? (
          <Alert type='info' content={t('projects.integrations.github.noOauthHint')} />
        ) : null}
      </div>
      <RepositoryPickerModal
        visible={pickerVisible}
        provider='github'
        appName={appInfo?.appName}
        onClose={() => setPickerVisible(false)}
        onSelect={selectRepository}
        load={loadRepositories}
      />
    </Card>
  );
};
