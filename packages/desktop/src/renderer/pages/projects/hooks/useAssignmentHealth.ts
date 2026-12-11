/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import useSWR from 'swr';
import type {
  KaneoAssignmentHealth,
  KaneoAssignmentHealthWindow,
} from '@/common/types/kaneoProjects';
import { kaneoKeys, kaneoProjectApi } from '@renderer/services/kaneoProject';

/** Window the team board shows when the user has not picked one. */
export const DEFAULT_ASSIGNMENT_HEALTH_WINDOW: KaneoAssignmentHealthWindow = '24h';

export const ASSIGNMENT_HEALTH_WINDOWS: KaneoAssignmentHealthWindow[] = ['1h', '6h', '24h', '7d', '30d'];

/**
 * Assignment health for a board. The endpoint answers from the board records
 * alone, so every client of the same team shows the same numbers; this hook only
 * caches and refreshes them.
 *
 * A failure is not fatal: `health` stays undefined and the strip hides itself, so
 * an older core without the endpoint degrades to "no strip".
 */
export const useAssignmentHealth = (
  projectId?: string | null,
  window: KaneoAssignmentHealthWindow = DEFAULT_ASSIGNMENT_HEALTH_WINDOW,
  // Bumped by the caller after a change so the numbers do not lag a full poll.
  refreshToken?: number
) => {
  const { data, error, isLoading, mutate } = useSWR(
    projectId ? [...kaneoKeys.assignmentHealth(projectId, window), refreshToken ?? 0] : null,
    () => kaneoProjectApi.assignmentHealth.invoke({ projectId: projectId!, window }),
    {
      refreshInterval: 30_000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    }
  );

  const refresh = useCallback(() => mutate(), [mutate]);

  return {
    health: data as KaneoAssignmentHealth | undefined,
    loading: isLoading,
    error,
    refresh,
  };
};
