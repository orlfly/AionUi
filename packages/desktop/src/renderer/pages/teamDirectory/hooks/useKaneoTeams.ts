/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import { kaneoProjectApi } from '@renderer/services/kaneoProject/api';
import type { KaneoTeam, KaneoTeamAgent, KaneoTeamInvitation } from '@/common/types/kaneoProjects';

/** Kaneo teams the signed-in account can see. Kaneo is authoritative. */
export function useKaneoTeams() {
  const { data, error, isLoading, mutate } = useSWR<KaneoTeam[]>('kaneo/teams', () => kaneoProjectApi.teams.invoke(), {
    revalidateOnFocus: false,
  });
  return { teams: data ?? [], isLoading, error, mutate };
}

/** Pending invitations addressed to the signed-in account. */
export function useKaneoInvitations() {
  const { data, isLoading, mutate } = useSWR<KaneoTeamInvitation[]>(
    'kaneo/team-invitations',
    () => kaneoProjectApi.teamInvitationsInbox.invoke(),
    { revalidateOnFocus: false }
  );
  return { invitations: data ?? [], isLoading, mutate };
}

/** Roster for a single team. */
export function useKaneoTeamAgents(teamId: string | undefined) {
  const { data, isLoading, mutate } = useSWR<KaneoTeamAgent[]>(
    teamId ? `kaneo/team-agents/${teamId}` : null,
    () => kaneoProjectApi.teamAgents.invoke({ teamId: teamId! }),
    { revalidateOnFocus: false }
  );
  // `data` stays undefined until the first fetch resolves; callers that treat
  // the roster as authoritative must not read that as "empty roster".
  return { agents: data ?? [], data, isLoading, mutate };
}

/** Invitations sent from a single team (owner only). */
export function useKaneoTeamInvitations(teamId: string | undefined) {
  const { data, isLoading, mutate } = useSWR<KaneoTeamInvitation[]>(
    teamId ? `kaneo/team-invitations/${teamId}` : null,
    () => kaneoProjectApi.teamInvitations.invoke({ teamId: teamId! }),
    { revalidateOnFocus: false }
  );
  return { invitations: data ?? [], isLoading, mutate };
}
