/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import { mutate } from 'swr';

/**
 * Promote one slot to team leader.
 *
 * The service demotes every other slot, rewrites the stored lead id, and stops
 * the running session so the next start picks the new leader. Both SWR entries
 * that carry slot roles are invalidated afterwards, so the team runtime and the
 * team directory agree immediately instead of waiting for a poll.
 */
export async function switchTeamLeader(teamId: string, slotId: string): Promise<void> {
  await ipcBridge.team.setLeader.invoke({ team_id: teamId, slot_id: slotId });
  await Promise.all([
    mutate(`team/${teamId}`),
    mutate((key) => typeof key === 'string' && key.startsWith('teams/')),
  ]);
}
