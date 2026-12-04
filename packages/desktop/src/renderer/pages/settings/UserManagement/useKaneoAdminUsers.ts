/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { kaneoProjectApi } from '@/renderer/services/kaneoProject';
import useSWR from 'swr';

export const KANEO_ADMIN_USERS_KEY = 'kaneo-admin-users';

export function useKaneoAdminUsers(enabled = true) {
  const { data, error, isLoading, mutate } = useSWR(enabled ? KANEO_ADMIN_USERS_KEY : null, () =>
    kaneoProjectApi.adminUsers.invoke()
  );

  return {
    users: data?.users ?? [],
    error,
    isLoading,
    refresh: mutate,
  };
}
