/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import { kaneoKeys } from '@renderer/services/kaneoProject';
import { loadProjectBoard } from '@renderer/services/kaneoProject/board';
import type { KaneoBoard } from '@/common/types/kaneoProjects';

export const useProjectBoard = (projectId?: string | null, query?: string) => {
  const { data, error, isLoading, mutate } = useSWR(
    projectId ? kaneoKeys.board(projectId, query) : null,
    // Reads every page: one page holds at most 100 tasks, so a bigger project
    // would otherwise hide its newest work.
    () => loadProjectBoard(projectId!, query),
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
