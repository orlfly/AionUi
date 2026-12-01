/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import { kaneoKeys, kaneoProjectApi } from '@renderer/services/kaneoProject';
import type { KaneoBoard } from '@/common/types/kaneoProjects';

export const useProjectBoard = (projectId?: string | null, query?: string) => {
  const { data, error, isLoading, mutate } = useSWR(
    projectId ? kaneoKeys.board(projectId, query) : null,
    () => kaneoProjectApi.board.invoke({ projectId: projectId!, query: query || undefined }),
    {
      refreshInterval: 20_000,
      revalidateOnFocus: true,
    }
  );
  return {
    board: data as KaneoBoard | undefined,
    loading: isLoading,
    error,
    refresh: mutate,
  };
};
