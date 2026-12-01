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
  link: () => Promise<KaneoLinkStatus | undefined>;
  manualLink: (identifier: string, password: string) => Promise<KaneoLinkStatus | undefined>;
  unlink: () => Promise<boolean | undefined>;
};

export const useKaneoStatus = (): UseKaneoStatusResult => {
  const { data, error, isLoading, mutate } = useSWR(kaneoKeys.status(), () => kaneoProjectApi.status.invoke(), {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  });

  const link = async (): Promise<KaneoLinkStatus | undefined> => {
    const next = await kaneoProjectApi.autoLink.invoke();
    await mutate(next, { revalidate: false });
    return next;
  };

  const manualLink = async (identifier: string, password: string): Promise<KaneoLinkStatus | undefined> => {
    const next = await kaneoProjectApi.manualLink.invoke({ identifier, password });
    await mutate(next, { revalidate: false });
    return next;
  };

  const unlink = async (): Promise<boolean | undefined> => {
    const removed = await kaneoProjectApi.unlink.invoke();
    await mutate();
    return removed;
  };

  return {
    status: data,
    loading: isLoading,
    error,
    refresh: () => mutate(),
    link,
    manualLink,
    unlink,
  };
};
