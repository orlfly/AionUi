/**
 * @license
 * Copyright 2026 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KaneoTeam } from '@/common/types/kaneoProjects';
import type { TTeam } from '@/common/types/team/teamTypes';

const mocks = vi.hoisted(() => ({
  localTeams: [] as TTeam[],
  kaneoTeams: [] as KaneoTeam[],
  removeTeam: vi.fn(),
  mutateLocal: vi.fn(),
  mutateKaneo: vi.fn(),
}));

vi.mock('@renderer/pages/team/hooks/useTeamList', () => ({
  useTeamList: () => ({
    teams: mocks.localTeams,
    mutate: mocks.mutateLocal,
    removeTeam: mocks.removeTeam,
  }),
}));

vi.mock('@renderer/pages/teamDirectory/hooks/useKaneoTeams', () => ({
  useKaneoTeams: () => ({
    teams: mocks.kaneoTeams,
    error: undefined,
    isLoading: false,
    mutate: mocks.mutateKaneo,
  }),
}));

import { useTeamDirectory } from '@renderer/pages/team/hooks/useTeamDirectory';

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

describe('useTeamDirectory orphan pruning', () => {
  beforeEach(() => {
    mocks.localTeams = [localTeam()];
    mocks.kaneoTeams = [];
    mocks.removeTeam.mockReset().mockResolvedValue(undefined);
    mocks.mutateLocal.mockReset();
    mocks.mutateKaneo.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('keeps a local runtime row the cached team list has not caught up with', async () => {
    // Regression: the `kaneo/teams` SWR cache is empty (another client just
    // created the team), but the team does exist in Kaneo. Pruning on the cache
    // deleted the live runtime row, its conversations and its roster bindings.
    mocks.mutateKaneo.mockResolvedValue([kaneoTeam()]);

    renderHook(() => useTeamDirectory());

    await waitFor(() => expect(mocks.mutateKaneo).toHaveBeenCalledTimes(1));
    expect(mocks.removeTeam).not.toHaveBeenCalled();
  });

  it('prunes a local runtime row that a revalidated team list still omits', async () => {
    mocks.mutateKaneo.mockResolvedValue([]);

    renderHook(() => useTeamDirectory());

    await waitFor(() => expect(mocks.removeTeam).toHaveBeenCalledWith('team-1'));
    expect(mocks.mutateKaneo).toHaveBeenCalledTimes(1);
  });

  it('leaves an orphan unswept, and retryable, when revalidation fails', async () => {
    mocks.mutateKaneo.mockRejectedValue(new Error('kaneo unreachable'));

    const { rerender } = renderHook(() => useTeamDirectory());

    await waitFor(() => expect(mocks.mutateKaneo).toHaveBeenCalledTimes(1));
    expect(mocks.removeTeam).not.toHaveBeenCalled();

    // A later pass (a refreshed team list) retries the same team once Kaneo
    // answers again, because a failed attempt is not remembered as done.
    mocks.mutateKaneo.mockResolvedValue([]);
    mocks.kaneoTeams = [];
    rerender();
    await waitFor(() => expect(mocks.removeTeam).toHaveBeenCalledWith('team-1'));
  });
});
