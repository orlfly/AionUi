/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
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
 * Confirm a local runtime row is an orphan against a freshly fetched list.
 *
 * The `kaneo/teams` SWR entry is shared and can be stale: a team created by
 * another client (or by a first-run flow that has not revalidated yet) is
 * missing from the cached list while it exists in Kaneo. Deleting on that
 * cache destroys a live runtime row, its conversations and its roster bindings,
 * so an orphan is only actioned after a revalidation that still omits it.
 */
export function shouldPruneLocalTeam(teamId: string, freshKaneoTeams: KaneoTeam[]): boolean {
  return !freshKaneoTeams.some((team) => team.id === teamId);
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

  const pruneOrphan = useCallback(
    async (teamId: string) => {
      try {
        const fresh = (await mutateKaneo()) ?? [];
        if (!shouldPruneLocalTeam(teamId, fresh)) return;
        await removeTeam(teamId);
      } catch {
        // Revalidation or removal failed: forget the attempt so a later pass
        // retries instead of leaving the row permanently unswept.
        cleanedOrphans.current.delete(teamId);
      }
    },
    [mutateKaneo, removeTeam]
  );

  useEffect(() => {
    if (isLoading || error) return;
    const kaneoIds = new Set(kaneoTeams.map((team) => team.id));
    for (const localTeam of localTeams) {
      if (kaneoIds.has(localTeam.id) || cleanedOrphans.current.has(localTeam.id)) continue;
      cleanedOrphans.current.add(localTeam.id);
      void pruneOrphan(localTeam.id);
    }
  }, [error, isLoading, kaneoTeams, localTeams, pruneOrphan]);

  const refresh = async () => {
    await Promise.all([mutateLocal(), mutateKaneo()]);
  };

  return { entries, error, isLoading, localTeams, refresh };
}
