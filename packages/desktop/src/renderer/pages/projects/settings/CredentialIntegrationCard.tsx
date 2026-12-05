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
  Spin,
  Switch,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type {
  KaneoGiteaIntegration,
  KaneoGiteaVerification,
  KaneoGitlabIntegration,
  KaneoGitlabVerification,
  KaneoIntegrationImportResult,
  KaneoIntegrationProvider,
  KaneoRepository,
  KaneoRepositoryList,
} from '@/common/types/kaneoIntegrations';
import { kaneoProjectApi } from '@renderer/services/kaneoProject';
import { copyText } from '@renderer/utils/ui/clipboard';
import { RepositoryPickerModal } from './RepositoryPickerModal';
import { integrationErrorInfo } from './integrationErrors';
import {
  commentTaskLink,
  integrationFormValues,
  integrationUpsertInput,
  validateIntegrationForm,
  verificationMessage,
  verificationSucceeded,
  type IntegrationFormValues,
} from './integrationForm';

type CredentialIntegration = KaneoGitlabIntegration | KaneoGiteaIntegration;
type CredentialVerification = KaneoGitlabVerification | KaneoGiteaVerification;

type CredentialIntegrationCardProps = {
  projectId: string;
  provider: Extract<KaneoIntegrationProvider, 'gitlab' | 'gitea'>;
  integration?: CredentialIntegration;
  loading: boolean;
  error: unknown;
  refresh: () => Promise<unknown>;
  canManage: boolean;
};

export const CredentialIntegrationCard: React.FC<CredentialIntegrationCardProps> = ({
  projectId,
  provider,
  integration,
  loading,
  error,
  refresh,
  canManage,
}) => {
  const { t } = useTranslation();
  const [form, setForm] = useState<IntegrationFormValues>(() => integrationFormValues(provider, integration));
  const [touched, setTouched] = useState<Partial<Record<keyof IntegrationFormValues, boolean>>>({});
  const [verification, setVerification] = useState<CredentialVerification | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [importResult, setImportResult] = useState<KaneoIntegrationImportResult | undefined>();
  const [secretVisible, setSecretVisible] = useState(false);

  useEffect(() => {
    setForm(integrationFormValues(provider, integration));
    setTouched({});
    setVerification(undefined);
    setImportResult(undefined);
    setSecretVisible(false);
  }, [integration, provider]);

  const connected = Boolean(integration);
  const verificationOk = verificationSucceeded(provider, verification);
  const fieldErrors = validateIntegrationForm(provider, form, connected);
  const errorInfo = error ? integrationErrorInfo(error) : null;
  const credentialReady = Boolean(form.baseUrl.trim() && form.accessToken.trim());
  const repositoryReady = Boolean(form.repositoryOwner.trim() && form.repositoryName.trim());
  const providerLabel = provider === 'gitlab' ? 'GitLab' : 'Gitea';

  const setField = (field: keyof IntegrationFormValues, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setTouched((current) => ({ ...current, [field]: true }));
    setVerification(undefined);
  };

  const revealFieldErrors = () => {
    setTouched({ baseUrl: true, accessToken: true, repositoryOwner: true, repositoryName: true });
  };

  const fieldError = (field: keyof IntegrationFormValues) => (touched[field] ? fieldErrors[field] : undefined);

  const verify = async () => {
    revealFieldErrors();
    setBusy('verify');
    try {
      const result = await kaneoProjectApi.verifyIntegration.invoke({
        projectId,
        provider,
        baseUrl: form.baseUrl.trim(),
        accessToken: form.accessToken.trim(),
        repositoryOwner: form.repositoryOwner.trim(),
        repositoryName: form.repositoryName.trim(),
      });
      setVerification(result as CredentialVerification);
    } catch (err) {
      setVerification(undefined);
      Message.error(t(`projects.integrations.errors.${integrationErrorInfo(err).kind}`));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    revealFieldErrors();
    if (Object.keys(fieldErrors).length > 0) return;
    if (!connected && !verificationOk) return;
    setBusy('save');
    try {
      await kaneoProjectApi.connectIntegration.invoke({
        projectId,
        provider,
        ...integrationUpsertInput(provider, form),
      });
      setConfigTokenEmpty();
      await refresh();
      Message.success(connected ? t('projects.integrations.updated') : t('projects.integrations.connected'));
    } catch (err) {
      Message.error(t(`projects.integrations.errors.${integrationErrorInfo(err).kind}`));
    } finally {
      setBusy(null);
    }
  };

  const setConfigTokenEmpty = () => {
    setForm((current) => ({ ...current, accessToken: '' }));
    setVerification(undefined);
  };

  const disconnect = () => {
    Modal.confirm({
      title: t('projects.integrations.disconnectTitle'),
      content: t('projects.integrations.disconnectConfirm', {
        repository: `${integration?.repositoryOwner}/${integration?.repositoryName}`,
      }),
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        await kaneoProjectApi.disconnectIntegration.invoke({ projectId, provider });
        setConfigTokenEmpty();
        setImportResult(undefined);
        await refresh();
        Message.success(t('projects.integrations.disconnected'));
      },
    });
  };

  const toggleComments = async (checked: boolean) => {
    setBusy('comments');
    try {
      await kaneoProjectApi.updateIntegration.invoke({
        projectId,
        provider,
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

  const importIssues = async () => {
    setBusy('import');
    try {
      const result = await kaneoProjectApi.importIntegrationIssues.invoke({ projectId, provider });
      setImportResult(result);
      Message.success(t('projects.integrations.import.done'));
      await refresh();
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
        provider,
        baseUrl: form.baseUrl.trim(),
        accessToken: form.accessToken.trim(),
        installationPage: page?.installationPage,
        repositoryPage: page?.repositoryPage,
      })
      .then((result) => result as KaneoRepositoryList);

  const selectRepository = (repository: KaneoRepository) => {
    const owner = 'owner' in repository ? repository.owner.login : '';
    setForm((current) => ({
      ...current,
      repositoryOwner: owner,
      repositoryName: repository.name,
    }));
    setVerification(undefined);
  };

  const copy = (value: string) => {
    void copyText(value)
      .then(() => Message.success(t('projects.integrations.copied')))
      .catch(() => Message.error(t('projects.integrations.copyFailed')));
  };

  const failureReasonKey =
    verification && 'failureReason' in verification && verification.failureReason
      ? `projects.integrations.${provider}.failure.${verification.failureReason}`
      : null;

  const header = (
    <div className='flex w-full flex-wrap items-center gap-8px'>
      <span className='text-14px font-medium text-t-primary'>{providerLabel}</span>
      {connected ? (
        <Tag size='small' color='green'>
          {t('projects.integrations.status.connected')}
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
        <Button size='small' onClick={() => void refresh()}>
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

        {connected && integration ? (
          <div className='flex flex-col gap-10px'>
            <div className='flex flex-wrap items-center gap-8px'>
              <Tag color='arcoblue'>
                {integration.repositoryOwner}/{integration.repositoryName}
              </Tag>
              <Typography.Text type='secondary' className='!text-11px'>
                {integration.baseUrl}
              </Typography.Text>
            </div>
            <div className='flex flex-wrap items-center gap-8px text-12px text-t-secondary'>
              <span>{integration.maskedAccessToken}</span>
              {integration.webhookUrl ? (
                <>
                  <span className='text-t-primary'>{t('projects.integrations.webhook.url')}</span>
                  <Typography.Text code>{integration.webhookUrl}</Typography.Text>
                  <Button size='mini' onClick={() => copy(integration.webhookUrl!)}>
                    {t('projects.integrations.copy')}
                  </Button>
                  <span className='text-t-primary'>{t('projects.integrations.webhook.secret')}</span>
                  <Typography.Text code>{secretVisible ? integration.webhookSecret || '' : '••••••••'}</Typography.Text>
                  <Button size='mini' onClick={() => setSecretVisible((value) => !value)}>
                    {secretVisible
                      ? t('projects.integrations.webhook.hideSecret')
                      : t('projects.integrations.webhook.revealSecret')}
                  </Button>
                  {integration.webhookSecret ? (
                    <Button size='mini' onClick={() => copy(integration.webhookSecret!)}>
                      {t('projects.integrations.copy')}
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
            <div className='flex flex-wrap items-center gap-10px'>
              <span className='text-13px text-t-primary'>{t('projects.integrations.commentTaskLink')}</span>
              <Switch
                checked={commentTaskLink(provider, integration)}
                loading={busy === 'comments'}
                disabled={!canManage}
                onChange={(checked) => void toggleComments(checked)}
                aria-label={t('projects.integrations.commentTaskLink')}
              />
            </div>
            <div className='flex flex-wrap items-center gap-8px'>
              <Button loading={busy === 'import'} disabled={!canManage} onClick={() => void importIssues()}>
                {t('projects.integrations.import.start')}
              </Button>
              <Button status='danger' disabled={!canManage} onClick={disconnect}>
                {t('projects.integrations.disconnect')}
              </Button>
            </div>
            {importResult ? (
              <Alert
                type='success'
                content={t('projects.integrations.import.summary', {
                  imported: importResult.imported,
                  updated: importResult.updated,
                  skipped: importResult.skipped,
                })}
              />
            ) : null}
          </div>
        ) : null}

        <Form layout='vertical'>
          <div className='grid grid-cols-1 gap-10px md:grid-cols-2'>
            <Form.Item
              label={t('projects.integrations.credentials.baseUrl')}
              validateStatus={fieldError('baseUrl') ? 'error' : undefined}
              help={
                fieldError('baseUrl') === 'invalidUrl'
                  ? t('projects.integrations.credentials.invalidUrl')
                  : fieldError('baseUrl')
                    ? t('projects.integrations.credentials.required')
                    : undefined
              }
            >
              <Input
                value={form.baseUrl}
                onChange={(value) => setField('baseUrl', value)}
                placeholder={provider === 'gitlab' ? 'https://gitlab.com' : 'https://gitea.example.com'}
                aria-label={t('projects.integrations.credentials.baseUrl')}
                disabled={!canManage}
              />
            </Form.Item>
            <Form.Item
              label={t('projects.integrations.credentials.accessToken')}
              validateStatus={fieldError('accessToken') ? 'error' : undefined}
              help={
                fieldError('accessToken')
                  ? t('projects.integrations.credentials.tokenRequired')
                  : connected
                    ? t('projects.integrations.credentials.tokenKeepHint')
                    : undefined
              }
            >
              <Input.Password
                value={form.accessToken}
                onChange={(value) => setField('accessToken', value)}
                placeholder={
                  connected
                    ? t('projects.integrations.credentials.tokenPlaceholderExisting')
                    : t('projects.integrations.credentials.tokenPlaceholder')
                }
                aria-label={t('projects.integrations.credentials.accessToken')}
                disabled={!canManage}
              />
            </Form.Item>
            <Form.Item
              label={t('projects.integrations.repository.owner')}
              validateStatus={fieldError('repositoryOwner') ? 'error' : undefined}
              help={fieldError('repositoryOwner') ? t('projects.integrations.credentials.required') : undefined}
            >
              <Input
                value={form.repositoryOwner}
                onChange={(value) => setField('repositoryOwner', value)}
                placeholder='owner'
                aria-label={t('projects.integrations.repository.owner')}
                disabled={!canManage}
              />
            </Form.Item>
            <Form.Item
              label={t('projects.integrations.repository.name')}
              validateStatus={fieldError('repositoryName') ? 'error' : undefined}
              help={fieldError('repositoryName') ? t('projects.integrations.credentials.required') : undefined}
            >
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
          <Button size='small' disabled={!canManage || !credentialReady} onClick={() => setPickerVisible(true)}>
            {t('projects.integrations.repository.browse')}
          </Button>
          <Button
            size='small'
            loading={busy === 'verify'}
            disabled={!canManage || !credentialReady || !repositoryReady}
            onClick={() => void verify()}
          >
            {t('projects.integrations.verify')}
          </Button>
          <Button
            type='primary'
            size='small'
            loading={busy === 'save'}
            disabled={!canManage || !repositoryReady || (!connected && !verificationOk)}
            onClick={() => void save()}
          >
            {connected ? t('projects.integrations.update') : t('projects.integrations.connect')}
          </Button>
        </div>
        {!connected && !verificationOk ? (
          <span className='text-11px text-t-secondary'>
            {t('projects.integrations.verifyFirst', { provider: providerLabel })}
          </span>
        ) : null}
        {verification ? (
          <Alert
            type={verificationOk ? 'success' : 'warning'}
            content={
              <div className='flex flex-col gap-4px'>
                <span>{verificationMessage(verification)}</span>
                {failureReasonKey ? <span>{t(failureReasonKey)}</span> : null}
                {'authenticatedAs' in verification && verification.authenticatedAs ? (
                  <span className='text-11px text-t-secondary'>
                    {t('projects.integrations.gitlab.authenticatedAs', {
                      username: verification.authenticatedAs.username,
                    })}
                  </span>
                ) : null}
              </div>
            }
          />
        ) : null}
      </div>
      <RepositoryPickerModal
        visible={pickerVisible}
        provider={provider}
        onClose={() => setPickerVisible(false)}
        onSelect={selectRepository}
        load={loadRepositories}
      />
    </Card>
  );
};
