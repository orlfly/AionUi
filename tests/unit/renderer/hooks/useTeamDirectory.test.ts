/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import type { KaneoTeam } from '@/common/types/kaneoProjects';
import type { TTeam } from '@/common/types/team/teamTypes';
import { mergeTeamDirectory } from '@renderer/pages/team/hooks/useTeamDirectory';

const kaneoTeam = (overrides: Partial<KaneoTeam> = {}): KaneoTeam =>
  ({
    id: 'team-1',
    name: 'Kaneo Team',
    slug: 'kaneo-team',
    description: null,
    role: 'owner',
    memberCount: 2,
    projectCount: 3,
    ownerUserId: 'user-1',
    createdAt: null,
    archivedAt: null,
    isDefault: false,
    ...overrides,
  }) as KaneoTeam;

const localTeam = (overrides: Partial<TTeam> = {}): TTeam =>
  ({
    id: 'team-1',
    user_id: 'user-1',
    name: 'Local Team',
    workspace: '/tmp/team',
    workspace_mode: 'shared',
    leader_assistant_id: 'assistant-1',
    assistants: [],
    created_at: 0,
    updated_at: 0,
    ...overrides,
  }) as TTeam;

describe('mergeTeamDirectory', () => {
  it('uses the Kaneo row as authoritative and attaches the local runtime', () => {
    const [entry] = mergeTeamDirectory([kaneoTeam()], [localTeam()], false);

    expect(entry.name).toBe('Kaneo Team');
    expect(entry.role).toBe('owner');
    expect(entry.localTeam?.name).toBe('Local Team');
    expect(entry.notStarted).toBe(false);
  });

  it('marks an owner team without a local runtime as not started', () => {
    const [entry] = mergeTeamDirectory([kaneoTeam()], [], false);

    expect(entry.notStarted).toBe(true);
    expect(entry.localTeam).toBeNull();
  });

  it('keeps member teams read-only even when a local runtime exists', () => {
    const [entry] = mergeTeamDirectory([kaneoTeam({ role: 'member' })], [localTeam()], false);

    expect(entry.role).toBe('member');
    expect(entry.localTeam).not.toBeNull();
  });

  it('falls back to local teams only when Kaneo is unavailable', () => {
    const entries = mergeTeamDirectory([], [localTeam()], true);

    expect(entries).toHaveLength(1);
    expect(entries[0].role).toBe('owner');
    expect(entries[0].projectCount).toBe(0);
    expect(entries[0].notStarted).toBe(false);
  });

  it('never falls back to local teams when Kaneo returned rows', () => {
    const entries = mergeTeamDirectory([kaneoTeam()], [localTeam({ id: 'orphan' })], true);

    expect(entries.map((entry) => entry.id)).toEqual(['team-1']);
  });

  it('falls back to local assistant counts when Kaneo omits them', () => {
    const [entry] = mergeTeamDirectory(
      [kaneoTeam({ memberCount: null, projectCount: null })],
      [localTeam({ assistants: [{ slot_id: 's1' }] as TTeam['assistants'] })],
      false
    );

    expect(entry.memberCount).toBe(1);
    expect(entry.projectCount).toBe(0);
  });

  it('returns an empty directory when both sources are empty', () => {
    expect(mergeTeamDirectory([], [], false)).toEqual([]);
  });
});
