/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoAdminUser } from '@/common/types/kaneoProjects';
import { useAuth } from '@/renderer/hooks/context/AuthContext';
import { kaneoErrorMessage, kaneoProjectApi } from '@/renderer/services/kaneoProject';
import { formatDateTime } from '@/renderer/services/i18n/format';
import SettingsPageHeader from '@/renderer/pages/settings/components/SettingsPageHeader';
import SettingsPageWrapper from '@/renderer/pages/settings/components/SettingsPageWrapper';
import {
  Alert,
  Button,
  Empty,
  Input,
  Message,
  Modal,
  Space,
  Table,
  Tag,
  type TableColumnProps,
} from '@arco-design/web-react';
import { Delete, Edit, Lock, Plus, Refresh, Search } from '@icon-park/react';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import CreateUserModal from './CreateUserModal';
import EditUserModal from './EditUserModal';
import ResetPasswordModal from './ResetPasswordModal';
import { useKaneoAdminUsers } from './useKaneoAdminUsers';

const UserManagementPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { user: currentUser } = useAuth();
  const { users, error, isLoading, refresh } = useKaneoAdminUsers(Boolean(currentUser?.isAdmin));
  const [search, setSearch] = useState('');
  const [createVisible, setCreateVisible] = useState(false);
  const [editing, setEditing] = useState<KaneoAdminUser | null>(null);
  const [resetting, setResetting] = useState<KaneoAdminUser | null>(null);

  const adminCount = useMemo(() => users.filter((item) => item.role === 'admin').length, [users]);
  const isBuiltInAdmin = (item: KaneoAdminUser) =>
    item.username === 'admin' || (item.role === 'admin' && adminCount <= 1);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return users;
    return users.filter((item) =>
      [item.username, item.displayUsername, item.name, item.email, item.role]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))
    );
  }, [search, users]);

  const formatCreatedAt = (value: string | null) => {
    if (!value) return '-';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : formatDateTime(date, i18n.language);
  };

  const handleDelete = (item: KaneoAdminUser) => {
    Modal.confirm({
      title: t('settings.usersDeleteTitle', { defaultValue: 'Delete user' }),
      content: t('settings.usersDeleteContent', {
        defaultValue: 'Delete {{username}}? This cannot be undone.',
        username: item.username ?? item.name,
      }),
      okText: t('settings.usersDelete', { defaultValue: 'Delete' }),
      cancelText: t('settings.usersCancel', { defaultValue: 'Cancel' }),
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        try {
          await kaneoProjectApi.deleteAdminUser.invoke({ userId: item.id });
          Message.success(t('settings.usersDeleted', { defaultValue: 'User deleted' }));
          await refresh();
        } catch (deleteError) {
          Message.error(kaneoErrorMessage(deleteError));
          throw deleteError;
        }
      },
    });
  };

  const columns: TableColumnProps<KaneoAdminUser>[] = [
    {
      title: t('settings.usersUsername', { defaultValue: 'Username' }),
      dataIndex: 'username',
      render: (_value, record) => (
        <div className='flex flex-col gap-2px'>
          <span className='font-500 text-t-primary'>{record.username ?? '-'}</span>
          {record.id === currentUser?.id ? (
            <span className='text-11px text-t-tertiary'>{t('settings.usersCurrentUser', { defaultValue: 'You' })}</span>
          ) : null}
        </div>
      ),
    },
    {
      title: t('settings.usersDisplayName', { defaultValue: 'Display name' }),
      dataIndex: 'name',
    },
    {
      title: t('settings.usersEmail', { defaultValue: 'Email' }),
      dataIndex: 'email',
      render: (value) => value || '-',
    },
    {
      title: t('settings.usersRole', { defaultValue: 'Role' }),
      dataIndex: 'role',
      render: (role: KaneoAdminUser['role']) => (
        <Tag color={role === 'admin' ? 'arcoblue' : 'gray'}>
          {role === 'admin'
            ? t('settings.usersRoleAdmin', { defaultValue: 'Administrator' })
            : t('settings.usersRoleUser', { defaultValue: 'User' })}
        </Tag>
      ),
    },
    {
      title: t('settings.usersStatus', { defaultValue: 'Status' }),
      dataIndex: 'banned',
      render: (banned: boolean) => (
        <Tag color={banned ? 'red' : 'green'}>
          {banned
            ? t('settings.usersStatusDisabled', { defaultValue: 'Disabled' })
            : t('settings.usersStatusActive', { defaultValue: 'Active' })}
        </Tag>
      ),
    },
    {
      title: t('settings.usersCreatedAt', { defaultValue: 'Created' }),
      dataIndex: 'createdAt',
      render: (value: string | null) => formatCreatedAt(value),
    },
    {
      title: t('settings.usersActions', { defaultValue: 'Actions' }),
      key: 'actions',
      width: 210,
      render: (_value, record) => {
        const cannotDelete = record.role === 'admin' || record.id === currentUser?.id;
        return (
          <Space size='mini' wrap>
            <Button type='text' size='small' icon={<Edit />} onClick={() => setEditing(record)}>
              {t('settings.usersEdit', { defaultValue: 'Edit' })}
            </Button>
            <Button type='text' size='small' icon={<Lock />} onClick={() => setResetting(record)}>
              {t('settings.usersResetPassword', { defaultValue: 'Reset password' })}
            </Button>
            <Button
              type='text'
              status='danger'
              size='small'
              icon={<Delete />}
              disabled={cannotDelete}
              title={
                cannotDelete
                  ? t('settings.usersCannotDeleteAdmin', {
                      defaultValue: 'Administrators and the current account cannot be deleted here.',
                    })
                  : undefined
              }
              onClick={() => handleDelete(record)}
            >
              {t('settings.usersDelete', { defaultValue: 'Delete' })}
            </Button>
          </Space>
        );
      },
    },
  ];

  return (
    <SettingsPageWrapper contentClassName='max-w-1024px'>
      <SettingsPageHeader
        title={t('settings.usersTitle', { defaultValue: 'User management' })}
        description={t('settings.usersDescription', {
          defaultValue: 'Create accounts and manage access for this Kaneo instance.',
        })}
        actions={
          <Button type='primary' icon={<Plus />} onClick={() => setCreateVisible(true)}>
            {t('settings.usersCreate', { defaultValue: 'Create user' })}
          </Button>
        }
      />

      <div className='mt-18px flex flex-wrap items-center gap-10px'>
        <Input
          allowClear
          className='max-w-360px'
          prefix={<Search />}
          placeholder={t('settings.usersSearchPlaceholder', {
            defaultValue: 'Search users by name, username, or email',
          })}
          value={search}
          onChange={setSearch}
        />
        <Button icon={<Refresh />} loading={isLoading} onClick={() => void refresh()}>
          {t('settings.usersRetry', { defaultValue: 'Refresh' })}
        </Button>
      </div>

      {error ? (
        <Alert
          className='mt-16px'
          type='error'
          content={kaneoErrorMessage(error)}
          action={
            <Button size='small' onClick={() => void refresh()}>
              {t('settings.usersRetry', { defaultValue: 'Refresh' })}
            </Button>
          }
        />
      ) : null}

      <div className='mt-16px rounded-12px bg-1'>
        <Table
          rowKey='id'
          columns={columns}
          data={filtered}
          loading={isLoading}
          pagination={false}
          borderCell
          scroll={{ x: 860 }}
          noDataElement={
            <Empty
              description={
                search.trim()
                  ? t('settings.usersEmptySearch', { defaultValue: 'No user matches this search.' })
                  : t('settings.usersEmpty', { defaultValue: 'No users yet.' })
              }
            />
          }
        />
      </div>

      <CreateUserModal
        visible={createVisible}
        onCancel={() => setCreateVisible(false)}
        onCreated={() => {
          setCreateVisible(false);
          void refresh();
        }}
      />
      <EditUserModal
        visible={Boolean(editing)}
        user={editing}
        isBuiltInAdmin={editing ? isBuiltInAdmin(editing) : false}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void refresh();
        }}
      />
      <ResetPasswordModal
        visible={Boolean(resetting)}
        user={resetting}
        onCancel={() => setResetting(null)}
        onReset={() => {
          setResetting(null);
          void refresh();
        }}
      />
    </SettingsPageWrapper>
  );
};

export default UserManagementPage;
