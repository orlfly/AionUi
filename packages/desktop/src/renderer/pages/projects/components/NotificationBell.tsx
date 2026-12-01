/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Badge, Button, Drawer, Empty, Message, Popconfirm, Spin, Tooltip } from '@arco-design/web-react';
import { Check, Close, Delete, Remind } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { KaneoNotification } from '@/common/types/kaneoProjects';
import { kaneoErrorMessage, kaneoProjectApi } from '@renderer/services/kaneoProject';
import { formatDateTime } from '../utils/dates';
import { useKaneoNotifications } from '../hooks/useKaneoNotifications';

type NotificationBellProps = {
  enabled?: boolean;
  /** Optional deep-link handler; defaults to navigating to the project/task route. */
  onOpen?: (notification: KaneoNotification) => void;
};

const NotificationBell: React.FC<NotificationBellProps> = ({ enabled = true, onOpen }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { notifications, unreadCount, loading, refresh } = useKaneoNotifications(enabled);
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const visibleNotifications = notifications.filter((item) => !dismissed.has(item.id));

  const openNotification = (item: KaneoNotification) => {
    setVisible(false);
    if (onOpen) {
      onOpen(item);
      return;
    }
    if (item.projectId && item.taskId) {
      navigate(`/projects/${item.projectId}/tasks/${item.taskId}`);
    } else if (item.projectId) {
      navigate(`/projects/${item.projectId}`);
    }
  };

  const markRead = async (item: KaneoNotification) => {
    try {
      await kaneoProjectApi.readNotification.invoke({ notificationId: item.id });
      await refresh();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    }
  };

  const markAllRead = async () => {
    try {
      await kaneoProjectApi.readAllNotifications.invoke();
      await refresh();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    }
  };

  const clearAll = async () => {
    try {
      await kaneoProjectApi.clearNotifications.invoke();
      await refresh();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    }
  };

  return (
    <>
      <Tooltip content={t('projects.notifications.title')}>
        <Badge count={unreadCount} maxCount={99}>
          <Button
            type='text'
            icon={<Remind size={17} />}
            aria-label={t('projects.notifications.title')}
            onClick={() => setVisible(true)}
          />
        </Badge>
      </Tooltip>
      <Drawer
        width={380}
        visible={visible}
        title={t('projects.notifications.title')}
        onCancel={() => setVisible(false)}
        footer={null}
      >
        <div className='mb-10px flex flex-wrap items-center gap-8px'>
          <Button
            size='mini'
            icon={<Check size={13} />}
            onClick={() => void markAllRead()}
            disabled={unreadCount === 0}
          >
            {t('projects.notifications.markAllRead')}
          </Button>
          <div className='flex-1' />
          <Popconfirm
            title={t('projects.notifications.clearConfirm')}
            okButtonProps={{ status: 'danger' }}
            onOk={() => void clearAll()}
            disabled={visibleNotifications.length === 0}
          >
            <Button
              size='mini'
              status='danger'
              type='text'
              icon={<Delete size={13} />}
              disabled={visibleNotifications.length === 0}
            >
              {t('projects.notifications.clear')}
            </Button>
          </Popconfirm>
        </div>
        {loading && visibleNotifications.length === 0 ? (
          <div className='flex justify-center py-30px'>
            <Spin />
          </div>
        ) : visibleNotifications.length === 0 ? (
          <Empty description={t('projects.notifications.empty')} />
        ) : (
          <div className='space-y-6px'>
            {visibleNotifications.map((item) => (
              <div
                key={item.id}
                className={`group rounded-8px border border-solid p-10px transition-colors ${
                  item.read
                    ? 'border-[var(--color-border-2)] bg-[var(--color-bg-2)]'
                    : 'border-[rgb(var(--primary-3))] bg-[var(--color-primary-light-1)]'
                }`}
              >
                <div className='flex items-start gap-6px'>
                  <button
                    type='button'
                    className='min-w-0 flex-1 border-0 bg-transparent p-0 text-left'
                    onClick={() => openNotification(item)}
                  >
                    <div className='truncate text-13px font-medium text-t-primary'>{item.title}</div>
                    {item.content && (
                      <div className='mt-2px line-clamp-2 text-11px text-t-secondary'>{item.content}</div>
                    )}
                    <div className='mt-4px text-10px text-t-tertiary'>
                      {formatDateTime(item.createdAt, i18n.language)}
                    </div>
                  </button>
                  {!item.read && (
                    <Tooltip content={t('projects.notifications.markRead')}>
                      <Button
                        type='text'
                        size='mini'
                        icon={<Check size={13} />}
                        aria-label={t('projects.notifications.markRead')}
                        onClick={() => void markRead(item)}
                      />
                    </Tooltip>
                  )}
                  <Button
                    type='text'
                    size='mini'
                    icon={<Close size={13} />}
                    aria-label={t('projects.notifications.dismiss')}
                    onClick={() => setDismissed((current) => new Set(current).add(item.id))}
                    className='opacity-0 group-hover:opacity-100'
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Drawer>
    </>
  );
};

export default NotificationBell;
