/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import type { TTeam } from '@/common/types/team/teamTypes';
import { kaneoProjectApi } from '@renderer/services/kaneoProject';
import { getConversationOrNull } from '@/renderer/pages/conversation/utils/conversationCache';
import { removeTeamWithCronCleanup } from './removeTeamAssistantWithCronCleanup';

/**
 * Delete a team and everything that belongs to it.
 *
 * A team's board projects are part of the team as far as the user is concerned:
 * they were created with it and carry no meaning without it. The service refuses
 * a plain delete while an active project remains, so this asks for the cascade
 * and then removes the local runtime row (sessions, slots, cron jobs) for the
 * same id.
 *
 * The local removal is best effort. A running runtime can refuse to shut down
 * mid-turn; the directory sweep prunes the row on its next pass once Kaneo no
 * longer lists the team, so the client never keeps a team the service dropped.
 */
export async function deleteTeamWithProjects(teamId: string, localTeam: TTeam | null): Promise<void> {
  await kaneoProjectApi.deleteTeam.invoke({ teamId, cascade: true });
  if (!localTeam) return;
  try {
    await removeTeamWithCronCleanup({
      team: localTeam,
      getConversation: getConversationOrNull,
      removeCronJob: (job_id) => ipcBridge.cron.removeJob.invoke({ job_id }),
      removeTeam: (params) => ipcBridge.team.remove.invoke(params),
    });
    localStorage.removeItem(`team-active-slot-${teamId}`);
  } catch (error) {
    console.warn('team deleted in Kaneo but the local runtime cleanup failed', error);
  }
}
