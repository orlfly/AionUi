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
const rosterSync = vi.fn();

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
  },
}));

vi.mock('@renderer/pages/team/hooks/useTeamAssistantOptions', () => ({
  useTeamAssistantOptions: () => ({
    assistants: [
      { id: 'assistant-local', name: 'Local', agent_role: 'coding' },
      { id: 'assistant-legacy', name: 'Legacy', agent_role: 'testing' },
      { id: 'assistant-new', name: 'New', agent_role: 'ui-design' },
    ],
  }),
}));

vi.mock('@/renderer/pages/team/hooks/useTeamRosterSync', () => ({
  useTeamRosterSync: (...args: unknown[]) => rosterSync(...args),
}));

vi.mock('@renderer/pages/team/hooks/TeamTabsContext', () => ({
  useTeamTabs: () => ({
    assistants: [
      { slot_id: 'slot-1', assistant_id: 'assistant-local', kaneo_agent_id: 'agent-local' },
      { slot_id: 'slot-2', assistant_id: 'assistant-legacy' },
    ],
    addAssistant,
    membershipMutationBusy: false,
  }),
}));

import TeamRosterStrip from '@/renderer/pages/team/components/TeamRosterStrip';
import type { TTeam } from '@/common/types/team/teamTypes';

const makeTeam = (id: string, assistants: TTeam['assistants'] = []): TTeam => ({
  id,
  user_id: 'u1',
  name: 'Team',
  workspace: '/tmp/team',
  workspace_mode: 'shared',
  leader_assistant_id: 'slot-1',
  assistants,
  created_at: 1,
  updated_at: 1,
});

const localSlots: TTeam['assistants'] = [
  {
    slot_id: 'slot-1',
    conversation_id: 'conv-1',
    assistant_id: 'assistant-local',
    kaneo_agent_id: 'agent-local',
    role: 'leader',
    assistant_backend: 'claude',
    assistant_name: 'Local',
    status: 'idle',
    context_reset: { supported: false, availability: 'ready' },
  },
  {
    slot_id: 'slot-2',
    conversation_id: 'conv-2',
    assistant_id: 'assistant-legacy',
    role: 'teammate',
    assistant_backend: 'claude',
    assistant_name: 'Legacy',
    status: 'idle',
    context_reset: { supported: false, availability: 'ready' },
  },
];

beforeEach(() => {
  rosterInvoke.mockReset();
  addAssistant.mockReset();
  rosterSync.mockReset();
});

test('projects the roster and hands it to the membership reconciler', async () => {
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
      localAssistantId: 'assistant-new',
      role: 'ui-design',
    },
  ]);

  render(<TeamRosterStrip team={makeTeam('t1', localSlots)} />);

  await waitFor(() =>
    expect(screen.getByTestId('team-roster-remote-agent-remote')).toHaveTextContent('Remote · Other')
  );
  expect(screen.getByTestId('team-roster-unavailable-agent-gone')).toHaveTextContent('Gone · unavailable');
  expect(screen.getByText('coding')).toBeInTheDocument();
  expect(screen.getByTestId('team-roster-join-agent-join')).toHaveTextContent('Join');
  expect(screen.queryByTestId('team-roster-join-agent-remote')).not.toBeInTheDocument();
  await waitFor(() => expect(rosterSync).toHaveBeenCalled());
  // The hook is called on every render, including the first one before the
  // roster request resolves, so assert on the last converged call.
  expect(rosterSync.mock.calls.at(-1)?.[0]).toMatchObject({
    team: expect.objectContaining({ id: 't1' }),
    roster: expect.arrayContaining([expect.objectContaining({ id: 'agent-local' })]),
  });
});

test('treats a legacy unbound slot as an existing member', async () => {
  rosterInvoke.mockResolvedValue([
    {
      id: 'agent-legacy',
      name: 'Legacy',
      ownerUserId: 'u1',
      ownerName: 'Me',
      isMine: true,
      localAssistantId: 'assistant-legacy',
      role: 'testing',
    },
  ]);

  // A distinct team id keeps SWR from serving the previous test's cached roster.
  render(<TeamRosterStrip team={makeTeam('t2', localSlots)} />);

  await waitFor(() => expect(screen.getByTestId('team-roster-member-agent-legacy')).toHaveTextContent('Legacy'));
  expect(screen.queryByTestId('team-roster-join-agent-legacy')).not.toBeInTheDocument();
});
