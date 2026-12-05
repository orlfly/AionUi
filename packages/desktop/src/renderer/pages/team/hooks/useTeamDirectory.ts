/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef } from 'react';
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
export function mergeTeamDirectory(kaneoTeams: KaneoTeam[], localTeams: TTeam[]): TeamDirectoryEntry[] {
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
 * Kaneo is authoritative: local runtime rows that no longer have a Kaneo team
 * are removed instead of being shown as local-only teams.
 */
export function useTeamDirectory() {
  const { teams: localTeams, mutate: mutateLocal, removeTeam } = useTeamList();
  const { teams: kaneoTeams, error, isLoading, mutate: mutateKaneo } = useKaneoTeams();
  const cleanedOrphans = useRef(new Set<string>());

  const entries = useMemo(() => mergeTeamDirectory(kaneoTeams, localTeams), [kaneoTeams, localTeams]);

  useEffect(() => {
    if (isLoading || error) return;
    const kaneoIds = new Set(kaneoTeams.map((team) => team.id));
    for (const localTeam of localTeams) {
      if (kaneoIds.has(localTeam.id) || cleanedOrphans.current.has(localTeam.id)) continue;
      cleanedOrphans.current.add(localTeam.id);
      void removeTeam(localTeam.id).catch(() => {
        cleanedOrphans.current.delete(localTeam.id);
      });
    }
  }, [error, isLoading, kaneoTeams, localTeams, removeTeam]);

  const refresh = async () => {
    await Promise.all([mutateLocal(), mutateKaneo()]);
  };

  return { entries, error, isLoading, localTeams, refresh };
}
