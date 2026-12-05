/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Empty, Input, Modal, Spin, Tag, Typography } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type {
  KaneoGithubRepository,
  KaneoGithubRepositoryList,
  KaneoIntegrationProvider,
  KaneoRepository,
  KaneoRepositoryList,
} from '@/common/types/kaneoIntegrations';
import { openExternalUrl } from '@renderer/utils/platform';
import { integrationErrorInfo } from './integrationErrors';

type RepositoryPage = { installationPage: number; repositoryPage: number };

export type RepositoryPickerModalProps = {
  visible: boolean;
  provider: KaneoIntegrationProvider;
  appName?: string | null;
  onClose: () => void;
  onSelect: (repository: KaneoRepository) => void;
  load: (page?: RepositoryPage) => Promise<KaneoRepositoryList | KaneoGithubRepositoryList>;
};

const isGithubList = (value: KaneoRepositoryList | KaneoGithubRepositoryList): value is KaneoGithubRepositoryList =>
  'installations' in value;

const isGithubRepository = (value: KaneoRepository): value is KaneoGithubRepository =>
  'full_name' in value && 'owner' in value && 'type' in value.owner;

export const RepositoryPickerModal: React.FC<RepositoryPickerModalProps> = ({
  visible,
  provider,
  appName,
  onClose,
  onSelect,
  load,
}) => {
  const { t } = useTranslation();
  const [repositories, setRepositories] = useState<KaneoRepository[]>([]);
  const [nextPage, setNextPage] = useState<RepositoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState('');

  const reload = async (page?: RepositoryPage, append = false) => {
    setLoading(true);
    setError(null);
    try {
      const result = await load(page);
      const rows = result.repositories as KaneoRepository[];
      setRepositories((current) => (append ? [...current, ...rows] : rows));
      setNextPage(isGithubList(result) ? result.nextPage : null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    setQuery('');
    void reload();
    // Reload only when the modal becomes visible; credentials are captured by
    // the caller's load function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return repositories;
    return repositories.filter((repository) => repository.full_name.toLowerCase().includes(needle));
  }, [query, repositories]);

  const installApp = (name: string) => {
    void openExternalUrl(`https://github.com/apps/${encodeURIComponent(name)}/installations/new`).catch(() => {});
  };

  const errorInfo = error ? integrationErrorInfo(error) : null;

  return (
    <Modal
      title={t(`projects.integrations.${provider}.chooseRepository`)}
      visible={visible}
      onCancel={onClose}
      footer={null}
      focusLock
      autoFocus
      unmountOnExit
      style={{ width: 'min(680px, 92vw)' }}
    >
      <div className='flex flex-col gap-12px'>
        <Input
          allowClear
          value={query}
          onChange={setQuery}
          placeholder={t('projects.integrations.repository.search')}
          aria-label={t('projects.integrations.repository.search')}
        />
        {errorInfo && (
          <Alert
            type='error'
            content={
              <div className='flex flex-col gap-8px'>
                <span>{t(`projects.integrations.errors.${errorInfo.kind}`)}</span>
                <Button size='mini' onClick={() => void reload()}>
                  {t('projects.integrations.retry')}
                </Button>
              </div>
            }
          />
        )}
        {loading && repositories.length === 0 ? (
          <div className='flex min-h-180px items-center justify-center'>
            <Spin />
          </div>
        ) : filtered.length === 0 && !loading ? (
          <Empty
            description={
              <div className='flex flex-col items-center gap-8px'>
                <span>{t('projects.integrations.repository.empty')}</span>
                {provider === 'github' && appName ? (
                  <Button size='small' onClick={() => installApp(appName)}>
                    {t('projects.integrations.github.installApp', { app: appName })}
                  </Button>
                ) : null}
              </div>
            }
          />
        ) : (
          <div className='flex max-h-420px flex-col gap-6px overflow-y-auto pr-4px'>
            {filtered.map((repository) => (
              <Button
                key={`${repository.id}-${repository.full_name}`}
                type='text'
                className='!h-auto !w-full !justify-start !px-12px !py-10px'
                onClick={() => {
                  onSelect(repository);
                  onClose();
                }}
              >
                <span className='flex min-w-0 flex-col items-start gap-2px text-left'>
                  <span className='flex items-center gap-6px text-13px text-t-primary'>
                    {repository.full_name}
                    {repository.private ? (
                      <Tag size='small' color='orange'>
                        {t('projects.integrations.repository.private')}
                      </Tag>
                    ) : null}
                    {isGithubRepository(repository) && repository.owner.type === 'Organization' ? (
                      <Tag size='small'>{t('projects.integrations.repository.organization')}</Tag>
                    ) : null}
                  </span>
                  {isGithubRepository(repository) && repository.description ? (
                    <Typography.Text type='secondary' className='!text-11px'>
                      {repository.description}
                    </Typography.Text>
                  ) : null}
                </span>
              </Button>
            ))}
          </div>
        )}
        {nextPage ? (
          <div className='flex justify-center'>
            <Button loading={loading} onClick={() => void reload(nextPage, true)}>
              {t('projects.integrations.repository.loadMore')}
            </Button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
};
