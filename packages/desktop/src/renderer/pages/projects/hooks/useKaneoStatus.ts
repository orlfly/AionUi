/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import { kaneoProjectApi, kaneoKeys } from '@renderer/services/kaneoProject';
import type { KaneoLinkStatus } from '@/common/types/kaneoProjects';

export type UseKaneoStatusResult = {
  status: KaneoLinkStatus | undefined;
  loading: boolean;
  error: unknown;
  refresh: () => Promise<KaneoLinkStatus | undefined>;
};

export const useKaneoStatus = (): UseKaneoStatusResult => {
  const { data, error, isLoading, mutate } = useSWR(kaneoKeys.status(), () => kaneoProjectApi.status.invoke(), {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  });

  return {
    status: data,
    loading: isLoading,
    error,
    refresh: () => mutate(),
  };
};
