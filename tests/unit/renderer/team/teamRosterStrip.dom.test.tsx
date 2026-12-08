/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';

const rosterInvoke = vi.fn();
const addAssistant = vi.fn();
const addTeamAgentInvoke = vi.fn();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; name?: string; owner?: string }) =>
      (options?.defaultValue || key)
        .replace('{{name}}', options?.name ?? '')
        .replace('{{owner}}', options?.owner ?? ''),
    i18n: { language: 'en-US' },
  }),
}));

vi.mock('@renderer/services/kaneoProject', () => ({
  kaneoProjectApi: {
    teamAgents: { invoke: (...args: unknown[]) => rosterInvoke(...args) },
    addTeamAgent: { invoke: (...args: unknown[]) => addTeamAgentInvoke(...args) },
  },
}));

vi.mock('@renderer/pages/team/hooks/useTeamAssistantOptions', () => ({
  useTeamAssistantOptions: () => ({
    assistants: [{ id: 'assistant-local', name: 'Local', agent_role: 'coding' }],
  }),
}));

vi.mock('@renderer/pages/team/hooks/TeamTabsContext', () => ({
  useTeamTabs: () => ({
    assistants: [{ slot_id: 'slot-1', kaneo_agent_id: 'agent-local' }],
    addAssistant,
    membershipMutationBusy: false,
  }),
}));

import TeamRosterStrip from '@/renderer/pages/team/components/TeamRosterStrip';
import type { TTeam } from '@/common/types/team/teamTypes';

const team: TTeam = {
  id: 't1',
  user_id: 'u1',
  name: 'Team',
  workspace: '/tmp/team',
  workspace_mode: 'shared',
  leader_assistant_id: 'slot-1',
  assistants: [],
  created_at: 1,
  updated_at: 1,
};

beforeEach(() => {
  rosterInvoke.mockReset();
  addAssistant.mockReset();
  addTeamAgentInvoke.mockReset();
  addTeamAgentInvoke.mockResolvedValue({});
});

test('renders roster members and auto-joins an owned assistant missing from the runtime', async () => {
  rosterInvoke.mockResolvedValue([
    {
      id: 'agent-local',
      name: 'Local',
      ownerUserId: 'u1',
      ownerName: 'Me',
      isMine: true,
      localAssistantId: 'assistant-local',
      role: 'coding',
    },
    {
      id: 'agent-remote',
      name: 'Remote',
      ownerUserId: 'u2',
      ownerName: 'Other',
      isMine: false,
      localAssistantId: null,
      role: 'ui-design',
    },
    { id: 'agent-gone', name: 'Gone', ownerUserId: 'u1', ownerName: 'Me', isMine: true, localAssistantId: 'deleted' },
    {
      id: 'agent-join',
      name: 'Joinable',
      ownerUserId: 'u1',
      ownerName: 'Me',
      isMine: true,
      localAssistantId: 'assistant-local',
    },
  ]);

  render(<TeamRosterStrip team={team} />);

  await waitFor(() =>
    expect(screen.getByTestId('team-roster-remote-agent-remote')).toHaveTextContent('Remote · Other')
  );
  expect(screen.getByTestId('team-roster-unavailable-agent-gone')).toHaveTextContent('Gone · unavailable');
  expect(screen.getByText('coding')).toBeInTheDocument();
  expect(screen.getByText('ui-design')).toBeInTheDocument();
  expect(screen.getByTestId('team-roster-join-agent-join')).toHaveTextContent('Join');
  expect(screen.queryByTestId('team-roster-join-agent-remote')).not.toBeInTheDocument();
  await waitFor(() =>
    expect(addTeamAgentInvoke).toHaveBeenCalledWith({
      teamId: 't1',
      assistantId: 'assistant-local',
      assistantName: 'Local',
      role: 'coding',
    })
  );
  await waitFor(() =>
    expect(addAssistant).toHaveBeenCalledWith({
      role: 'teammate',
      assistant_name: 'Local',
      assistant_id: 'assistant-local',
      kaneo_agent_id: 'agent-join',
      kaneo_role: 'coding',
    })
  );
});
