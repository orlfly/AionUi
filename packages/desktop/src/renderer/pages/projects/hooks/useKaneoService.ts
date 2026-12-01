/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import { ipcBridge } from '@/common';
import type { KaneoServiceStatus } from '@/common/types/kaneoService';

const isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI);

export const useKaneoService = () => {
  const { data, error, isLoading, mutate } = useSWR<KaneoServiceStatus>(
    isElectron ? 'kaneo-service.status' : null,
    () => ipcBridge.kaneoService.status.invoke(),
    {
      refreshInterval: (latest) => (latest?.state === 'starting' || latest?.state === 'stopping' ? 1_000 : 5_000),
      shouldRetryOnError: false,
    }
  );

  const run = async (action: 'start' | 'stop' | 'restart'): Promise<KaneoServiceStatus | undefined> => {
    if (!isElectron) throw new Error('Kaneo service control is only available in the desktop app');
    const next = await ipcBridge.kaneoService[action].invoke();
    await mutate(next, { revalidate: false });
    return next;
  };

  return {
    supported: isElectron,
    status: data,
    loading: isLoading,
    error,
    refresh: mutate,
    start: () => run('start'),
    stop: () => run('stop'),
    restart: () => run('restart'),
    diagnostics: async () => {
      if (!isElectron) throw new Error('Kaneo diagnostics are only available in the desktop app');
      return ipcBridge.kaneoService.diagnostics.invoke();
    },
  };
};
