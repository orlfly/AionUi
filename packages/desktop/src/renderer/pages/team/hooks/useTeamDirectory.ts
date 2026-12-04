/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useMemo } from 'react';
import type { KaneoTeam } from '@/common/types/kaneoProjects';
import type { TTeam } from '@/common/types/team/teamTypes';
import { useKaneoTeams } from '@renderer/pages/teamDirectory/hooks/useKaneoTeams';
import { useTeamList } from './useTeamList';

/** One row in the team directory: Kaneo identity plus optional local runtime. */
export type TeamDirectoryEntry = {
  id: string;
  name: string;
  role: 'owner' | 'member';
  memberCount: number;
  projectCount: number;
  localTeam: TTeam | null;
  /** Owner team without a materialized local runtime. */
  notStarted: boolean;
};

/** Merge the authoritative Kaneo rows with local runtime rows by team id. */
export function mergeTeamDirectory(
  kaneoTeams: KaneoTeam[],
  localTeams: TTeam[],
  useLocalFallback: boolean
): TeamDirectoryEntry[] {
  if (useLocalFallback && kaneoTeams.length === 0) {
    return localTeams.map((team) => ({
      id: team.id,
      name: team.name,
      role: 'owner',
      memberCount: team.assistants.length,
      projectCount: 0,
      localTeam: team,
      notStarted: false,
    }));
  }
  const localById = new Map(localTeams.map((team) => [team.id, team]));
  return kaneoTeams.map((team) => {
    const localTeam = localById.get(team.id) ?? null;
    return {
      id: team.id,
      name: team.name,
      role: team.role === 'owner' ? 'owner' : 'member',
      memberCount: team.memberCount ?? localTeam?.assistants.length ?? 0,
      projectCount: team.projectCount ?? 0,
      localTeam,
      notStarted: !localTeam,
    };
  });
}

/**
 * Merge the authoritative Kaneo team list with local runtime rows by team id.
 *
 * Falls back to local teams only when Kaneo is unavailable, so an offline
 * client still shows existing runtimes instead of an empty section.
 */
export function useTeamDirectory() {
  const { teams: localTeams, mutate: mutateLocal } = useTeamList();
  const { teams: kaneoTeams, error, isLoading, mutate: mutateKaneo } = useKaneoTeams();

  const useLocalFallback = (error || isLoading) && kaneoTeams.length === 0;
  const entries = useMemo(
    () => mergeTeamDirectory(kaneoTeams, localTeams, useLocalFallback),
    [kaneoTeams, localTeams, useLocalFallback]
  );

  const refresh = async () => {
    await Promise.all([mutateLocal(), mutateKaneo()]);
  };

  return { entries, isLoading, localTeams, refresh };
}
