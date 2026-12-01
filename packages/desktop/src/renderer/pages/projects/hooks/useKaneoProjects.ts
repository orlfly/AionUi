/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import { kaneoKeys, kaneoProjectApi } from '@renderer/services/kaneoProject';
import type { KaneoLabel, KaneoProject, KaneoProjectList, KaneoTeam } from '@/common/types/kaneoProjects';

export const useKaneoTeams = (enabled = true) => {
  const { data, error, isLoading, mutate } = useSWR(
    enabled ? kaneoKeys.teams() : null,
    () => kaneoProjectApi.teams.invoke(),
    {
      revalidateOnFocus: false,
    }
  );
  return {
    teams: (data ?? []) as KaneoTeam[],
    loading: isLoading,
    error,
    refresh: mutate,
  };
};

export const useKaneoProjects = (teamId?: string | null, includeArchived = false, enabled = true) => {
  const key = enabled ? kaneoKeys.projects(teamId, includeArchived) : null;
  const { data, error, isLoading, mutate } = useSWR(key, () =>
    kaneoProjectApi.projects.invoke({ teamId: teamId ?? undefined, includeArchived })
  );
  return {
    projects: (data?.projects ?? []) as KaneoProject[],
    defaultTeamId: (data?.defaultTeamId ?? null) as string | null,
    loading: isLoading,
    error,
    refresh: mutate,
  };
};

export const useKaneoMembers = (teamId?: string | null, enabled = true) => {
  const { data, error, isLoading } = useSWR(enabled && teamId ? kaneoKeys.members(teamId) : null, () =>
    kaneoProjectApi.members.invoke({ teamId: teamId! })
  );
  return { members: data ?? [], loading: isLoading, error };
};

export const useKaneoTeamLabels = (teamId?: string | null, enabled = true) => {
  const { data, error, isLoading, mutate } = useSWR(enabled && teamId ? kaneoKeys.teamLabels(teamId) : null, () =>
    kaneoProjectApi.teamLabels.invoke({ teamId: teamId! })
  );
  return { labels: (data ?? []) as KaneoLabel[], loading: isLoading, error, refresh: mutate };
};

export type { KaneoProjectList };
