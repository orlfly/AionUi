/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Alert, Button, Checkbox, Drawer, Form, Input, Message, Spin, Tag } from '@arco-design/web-react';
import { CheckOne, Link, Refresh, SettingTwo } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import type { KaneoLinkStatus } from '@/common/types/kaneoProjects';
import type {
  KaneoServiceConfig,
  KaneoServiceConfigUpdate,
  KaneoServiceDiagnostics,
} from '@/common/types/kaneoService';
import { kaneoErrorMessage } from '@renderer/services/kaneoProject';
import { useKaneoService } from '../hooks/useKaneoService';

type ConnectionPanelProps = {
  status: KaneoLinkStatus | undefined;
  loading: boolean;
  error: unknown;
  onRefresh: () => Promise<KaneoLinkStatus | undefined>;
  onLink: () => Promise<KaneoLinkStatus | undefined>;
  onManualLink: (identifier: string, password: string) => Promise<KaneoLinkStatus | undefined>;
  onUnlink: () => Promise<boolean | undefined>;
};

const ConnectionPanel: React.FC<ConnectionPanelProps> = ({
  status,
  loading,
  error,
  onRefresh,
  onLink,
  onManualLink,
  onUnlink,
}) => {
  const { t } = useTranslation();
  const [manual, setManual] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [diagnostics, setDiagnostics] = useState<KaneoServiceDiagnostics | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [configVisible, setConfigVisible] = useState(false);
  const [config, setConfig] = useState<KaneoServiceConfig | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [clearPassword, setClearPassword] = useState(false);
  const [clearDatabaseUrl, setClearDatabaseUrl] = useState(false);
  const [form] = Form.useForm();
  const [configForm] = Form.useForm();
  const service = useKaneoService();
  const serviceStateLabel = {
    stopped: t('projects.service.state.stopped'),
    starting: t('projects.service.state.starting'),
    running: t('projects.service.state.running'),
    stopping: t('projects.service.state.stopping'),
    failed: t('projects.service.state.failed'),
  } as const;

  const runService = async (action: 'start' | 'stop' | 'restart') => {
    setSubmitting(true);
    try {
      await service[action]();
      await onRefresh();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const runDiagnostics = async () => {
    setDiagnosing(true);
    try {
      setDiagnostics(await service.diagnostics());
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    } finally {
      setDiagnosing(false);
    }
  };

  const openConfig = async () => {
    setConfigVisible(true);
    try {
      const next = await service.getConfig();
      setConfig(next);
      configForm.setFieldsValue({
        baseUrl: next.baseUrl,
        checkout: next.checkout,
        adminUsername: next.adminUsername,
        devCommand: next.devCommand ?? '',
        adminPassword: '',
        databaseUrl: '',
      });
      setClearPassword(false);
      setClearDatabaseUrl(false);
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    }
  };

  const saveConfig = async (values: {
    baseUrl: string;
    checkout: string;
    adminUsername: string;
    devCommand?: string;
    adminPassword?: string;
    databaseUrl?: string;
  }) => {
    setSavingConfig(true);
    try {
      const update: KaneoServiceConfigUpdate = {
        baseUrl: values.baseUrl,
        checkout: values.checkout,
        adminUsername: values.adminUsername,
        devCommand: values.devCommand?.trim() ? values.devCommand : null,
      };
      if (clearPassword) update.adminPassword = null;
      else if (values.adminPassword) update.adminPassword = values.adminPassword;
      if (clearDatabaseUrl) update.databaseUrl = null;
      else if (values.databaseUrl) update.databaseUrl = values.databaseUrl;
      const next = await service.updateConfig(update);
      setConfig(next);
      configForm.setFieldsValue({ adminPassword: '', databaseUrl: '' });
      setClearPassword(false);
      setClearDatabaseUrl(false);
      Message.success(
        service.status?.state === 'running'
          ? `${t('projects.service.saved')} ${t('projects.service.restartHint')}`
          : t('projects.service.saved')
      );
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const run = async (action: () => Promise<unknown>) => {
    setSubmitting(true);
    try {
      await action();
      Message.success(t('projects.connect.success'));
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !status) {
    return (
      <div className='flex h-full items-center justify-center'>
        <Spin size={32} />
      </div>
    );
  }

  if (error && !status) {
    return (
      <div className='mx-auto mt-60px w-full max-w-520px px-20px'>
        <Alert
          type='error'
          title={t('projects.connect.error.title')}
          content={kaneoErrorMessage(error)}
          action={
            <Button size='small' icon={<Refresh size={14} />} onClick={() => void onRefresh()}>
              {t('projects.connect.retry')}
            </Button>
          }
        />
      </div>
    );
  }

  const linked = status?.status === 'linked';

  return (
    <div className='mx-auto mt-40px w-full max-w-560px px-16px pb-40px'>
      <div className='rounded-16px border border-solid border-[var(--color-border-2)] bg-[var(--color-bg-2)] p-24px shadow-sm'>
        <div className='mb-16px flex items-center gap-10px'>
          <span className='flex h-36px w-36px items-center justify-center rounded-10px bg-[var(--color-primary-light-1)] text-[rgb(var(--primary-6))]'>
            <Link size={20} />
          </span>
          <div className='min-w-0 flex-1'>
            <div className='text-18px font-medium text-t-primary'>{t('projects.connect.title')}</div>
            <div className='truncate text-12px text-t-secondary'>{status?.baseUrl}</div>
          </div>
          <Tag color={linked ? 'green' : status?.reachable ? 'orange' : 'red'}>
            {linked
              ? t('projects.status.linked')
              : status?.reachable
                ? t('projects.status.unlinked')
                : t('projects.status.unreachable')}
          </Tag>
        </div>

        <div className='mb-16px text-13px leading-20px text-t-secondary'>
          {linked ? t('projects.connect.linkedDescription') : t('projects.connect.description')}
        </div>

        {service.supported && service.status?.packaged === false && (
          <div className='mb-16px rounded-10px bg-[var(--color-fill-1)] p-12px'>
            <div className='flex flex-wrap items-center gap-8px'>
              <span className='text-12px font-medium text-t-primary'>{t('projects.service.title')}</span>
              <Tag
                size='small'
                color={
                  service.status?.state === 'running' ? 'green' : service.status?.state === 'failed' ? 'red' : 'gray'
                }
              >
                {serviceStateLabel[service.status?.state ?? 'stopped']}
              </Tag>
              {service.status?.adopted && <Tag size='small'>{t('projects.service.adopted')}</Tag>}
              <div className='flex-1' />
              <Button size='small' type='text' loading={diagnosing} onClick={() => void runDiagnostics()}>
                {t('projects.service.diagnostics')}
              </Button>
              <Button size='small' type='text' onClick={() => void openConfig()}>
                {t('projects.service.configure')}
              </Button>
              {service.status?.state !== 'running' ? (
                <Button
                  size='small'
                  type='outline'
                  loading={submitting || service.status?.state === 'starting'}
                  onClick={() => void runService('start')}
                >
                  {t('projects.service.start')}
                </Button>
              ) : (
                <>
                  <Button size='small' loading={submitting} onClick={() => void runService('restart')}>
                    {t('projects.service.restart')}
                  </Button>
                  {!service.status?.adopted && (
                    <Button size='small' status='danger' loading={submitting} onClick={() => void runService('stop')}>
                      {t('projects.service.stop')}
                    </Button>
                  )}
                </>
              )}
            </div>
            <div className='mt-6px truncate text-11px text-t-tertiary' title={service.status?.checkout}>
              {service.status?.checkout}
            </div>
            {service.status?.lastError && (
              <div className='mt-6px break-all text-11px text-[rgb(var(--danger-6))]'>{service.status.lastError}</div>
            )}
            {diagnostics && (
              <div className='mt-8px space-y-4px'>
                {diagnostics.checks.map((check) => (
                  <div key={check.id} className='flex items-start gap-6px text-11px'>
                    <Tag
                      size='small'
                      color={check.status === 'ok' ? 'green' : check.status === 'warn' ? 'orange' : 'red'}
                    >
                      {check.id}
                    </Tag>
                    <span className='min-w-0 flex-1 break-all text-t-secondary'>{check.detail}</span>
                  </div>
                ))}
              </div>
            )}
            {service.status?.logTail?.length ? (
              <details className='mt-6px'>
                <summary className='cursor-pointer text-11px text-t-secondary'>{t('projects.service.logs')}</summary>
                <pre className='mt-4px max-h-160px overflow-auto whitespace-pre-wrap break-all rounded-6px bg-[var(--color-bg-2)] p-8px text-10px leading-15px text-t-tertiary'>
                  {service.status.logTail.slice(-40).join('\n')}
                </pre>
              </details>
            ) : null}
          </div>
        )}

        <Drawer
          width={420}
          title={t('projects.service.configTitle')}
          visible={configVisible}
          onCancel={() => setConfigVisible(false)}
          footer={null}
        >
          <div className='mb-12px text-12px leading-18px text-t-secondary'>{t('projects.service.configHint')}</div>
          {config && !config.secretsEncrypted && (
            <Alert className='mb-12px' type='warning' content={t('projects.service.secretsUnavailable')} showIcon />
          )}
          <Form form={configForm} layout='vertical' onSubmit={(values) => void saveConfig(values)}>
            <Form.Item
              label={t('projects.service.baseUrl')}
              field='baseUrl'
              rules={[{ required: true, message: t('projects.service.baseUrl') }]}
            >
              <Input placeholder='http://127.0.0.1:1337' />
            </Form.Item>
            <Form.Item
              label={t('projects.service.checkout')}
              field='checkout'
              rules={[{ required: true, message: t('projects.service.checkout') }]}
            >
              <Input placeholder='/opt/workspace/kaneo' />
            </Form.Item>
            <Form.Item
              label={t('projects.service.adminUsername')}
              field='adminUsername'
              rules={[{ required: true, message: t('projects.service.adminUsername') }]}
            >
              <Input placeholder='admin' />
            </Form.Item>
            <Form.Item label={t('projects.service.devCommand')} field='devCommand'>
              <Input placeholder='pnpm --filter @kaneo/api dev' />
            </Form.Item>
            <Form.Item
              label={t('projects.service.adminPassword')}
              field='adminPassword'
              extra={config?.hasAdminPassword ? t('projects.service.secretStored') : undefined}
            >
              <Input.Password placeholder='••••••••' disabled={Boolean(config && !config.secretsEncrypted)} />
            </Form.Item>
            <Checkbox checked={clearPassword} onChange={setClearPassword}>
              {t('projects.service.clear')}
            </Checkbox>
            <Form.Item
              className='mt-12px'
              label={t('projects.service.databaseUrl')}
              field='databaseUrl'
              extra={config?.hasDatabaseUrl ? t('projects.service.secretStored') : undefined}
            >
              <Input.Password
                placeholder='postgres://user:password@host:5432/kaneo'
                disabled={Boolean(config && !config.secretsEncrypted)}
              />
            </Form.Item>
            <Checkbox checked={clearDatabaseUrl} onChange={setClearDatabaseUrl}>
              {t('projects.service.clear')}
            </Checkbox>
            <Button className='mt-16px' type='primary' htmlType='submit' loading={savingConfig} long>
              {t('projects.form.submit')}
            </Button>
          </Form>
        </Drawer>

        {status?.warning === 'KANEO_DEFAULT_ADMIN_PASSWORD' && (
          <Alert className='mb-16px' type='warning' content={t('projects.connect.defaultAdminWarning')} showIcon />
        )}

        {status?.lastError && (
          <Alert
            className='mb-16px'
            type='error'
            content={`${status.lastError}. ${t('projects.connect.relinkHint')}`}
            showIcon
          />
        )}

        {linked ? (
          <div className='flex flex-col gap-10px'>
            <div className='flex items-center gap-8px text-13px text-t-primary'>
              <CheckOne size={16} className='text-[rgb(var(--green-6))]' />
              <span>
                {t('projects.connect.connectedAs', {
                  username: status?.username || '',
                })}
              </span>
            </div>
            {status?.email && <div className='pl-24px text-12px text-t-secondary'>{status.email}</div>}
            <div className='mt-8px flex gap-8px'>
              <Button icon={<Refresh size={14} />} onClick={() => void onRefresh()} loading={submitting}>
                {t('projects.connect.refresh')}
              </Button>
              <Button
                status='danger'
                onClick={() => {
                  void run(async () => {
                    await onUnlink();
                  });
                }}
                loading={submitting}
              >
                {t('projects.connect.unlink')}
              </Button>
            </div>
          </div>
        ) : (
          <div className='flex flex-col gap-12px'>
            {!status?.reachable && <Alert type='warning' content={t('projects.connect.unreachableHint')} showIcon />}
            <div className='flex flex-wrap gap-8px'>
              <Button
                type='primary'
                icon={<Link size={14} />}
                loading={submitting}
                disabled={!status?.reachable}
                onClick={() => void run(onLink)}
              >
                {t('projects.connect.auto')}
              </Button>
              <Button icon={<SettingTwo size={14} />} onClick={() => setManual((value) => !value)}>
                {t('projects.connect.manual')}
              </Button>
              <Button icon={<Refresh size={14} />} onClick={() => void onRefresh()}>
                {t('projects.connect.retry')}
              </Button>
            </div>

            {manual && (
              <Form
                form={form}
                layout='vertical'
                className='mt-8px rounded-12px bg-[var(--color-fill-1)] p-16px'
                onSubmit={(values: { identifier: string; password: string }) => {
                  void run(async () => {
                    await onManualLink(values.identifier, values.password);
                    form.resetFields();
                    setManual(false);
                  });
                }}
              >
                <Form.Item
                  label={t('projects.connect.identifier')}
                  field='identifier'
                  rules={[{ required: true, message: t('projects.connect.identifierRequired') }]}
                >
                  <Input placeholder='you@example.com' />
                </Form.Item>
                <Form.Item
                  label={t('projects.connect.password')}
                  field='password'
                  rules={[{ required: true, message: t('projects.connect.passwordRequired') }]}
                >
                  <Input.Password placeholder='••••••••' />
                </Form.Item>
                <Button type='primary' htmlType='submit' loading={submitting} long>
                  {t('projects.connect.submit')}
                </Button>
              </Form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ConnectionPanel;
