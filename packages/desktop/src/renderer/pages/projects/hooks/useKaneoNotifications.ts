/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import { kaneoKeys, kaneoProjectApi } from '@renderer/services/kaneoProject';
import { countUnread, normalizeNotification, type RawKaneoNotification } from '../utils/notifications';

export const useKaneoNotifications = (enabled = true) => {
  const { data, error, isLoading, mutate } = useSWR(
    enabled ? kaneoKeys.notifications() : null,
    () => kaneoProjectApi.notifications.invoke(),
    { refreshInterval: 30_000, revalidateOnFocus: true }
  );
  const notifications = ((data ?? []) as RawKaneoNotification[]).map(normalizeNotification);
  return {
    notifications,
    unreadCount: countUnread(notifications),
    loading: isLoading,
    error,
    refresh: mutate,
  };
};
