/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TeamAssistant, TTeam } from '@/common/types/team/teamTypes';
import type { KaneoTeamAgent } from '@/common/types/kaneoProjects';

const addAgent = vi.fn();
const addAgentWithMcp = vi.fn();
const removeAgent = vi.fn();
const removeSlotWithCleanup = vi.fn();
const mutate = vi.fn();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }),
}));

vi.mock('@/common', () => ({
  ipcBridge: {
    team: {
      addAgent: { invoke: (...args: unknown[]) => addAgent(...args) },
      addAgentWithMcp: { invoke: (...args: unknown[]) => addAgentWithMcp(...args) },
      removeAgent: { invoke: (...args: unknown[]) => removeAgent(...args) },
    },
    cron: { removeJob: { invoke: vi.fn() } },
  },
}));

vi.mock('swr', () => ({
  useSWRConfig: () => ({ mutate }),
}));

vi.mock('@/renderer/services/kaneoProject/api', () => ({
  kaneoProjectApi: {
    addTeamAgent: { invoke: vi.fn(async () => ({ id: 'unused' })) },
  },
}));

vi.mock('@/renderer/services/kaneo/kaneoSync', () => ({
  buildKaneoMcpServerForAssistant: vi.fn(async () => null),
}));

vi.mock('@/renderer/hooks/mcp/catalog', () => ({
  toSessionMcpServer: (server: unknown) => server,
}));

vi.mock('@/renderer/hooks/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}));

vi.mock('@/renderer/pages/conversation/utils/conversationCache', () => ({
  getConversationOrNull: () => null,
}));

vi.mock('@/renderer/pages/team/utils/removeTeamAssistantWithCronCleanup', () => ({
  removeTeamAssistantWithCronCleanup: (...args: unknown[]) => removeSlotWithCleanup(...args),
}));

vi.mock('@/renderer/pages/team/components/teamCreateModelResolver', () => ({
  resolveDefaultTeamAgentModel: vi.fn(async () => 'claude-sonnet-4-5'),
}));

vi.mock('@/renderer/pages/team/hooks/useTeamAssistantOptions', () => ({
  useTeamAssistantOptions: () => ({
    assistants: [
      { id: 'assistant-a', name: 'Alpha', agent_role: 'coding', backend: 'claude' },
      { id: 'assistant-b', name: 'Beta', agent_role: 'testing', backend: 'claude' },
    ],
  }),
}));

import { useTeamRosterSync } from '@/renderer/pages/team/hooks/useTeamRosterSync';

const slot = (overrides: Partial<TeamAssistant>): TeamAssistant => ({
  slot_id: 'slot',
  conversation_id: 'conv',
  role: 'teammate',
  assistant_backend: 'claude',
  assistant_name: 'Agent',
  status: 'idle',
  context_reset: { supported: false, availability: 'ready' },
  ...overrides,
});

const team = (assistants: TeamAssistant[]): TTeam => ({
  id: 'team-1',
  user_id: 'user-1',
  name: 'Team',
  workspace: '/tmp/team',
  workspace_mode: 'shared',
  leader_assistant_id: 'leader',
  assistants,
  created_at: 1,
  updated_at: 1,
  kaneo_project_id: 'project-1',
});

const rosterAgent = (overrides: Partial<KaneoTeamAgent>): KaneoTeamAgent => ({
  id: 'roster',
  name: 'Agent',
  ownerUserId: 'user-1',
  ownerName: 'Me',
  isMine: true,
  localAssistantId: null,
  role: 'coding',
  ...overrides,
});

beforeEach(() => {
  addAgent.mockReset().mockResolvedValue({ slot_id: 'added' });
  addAgentWithMcp.mockReset().mockResolvedValue({ slot_id: 'added' });
  removeAgent.mockReset().mockResolvedValue(undefined);
  removeSlotWithCleanup.mockReset().mockResolvedValue(undefined);
  mutate.mockReset().mockResolvedValue(undefined);
});

test('a converged runtime performs no membership work', async () => {
  const runtime = team([
    slot({ slot_id: 'leader', role: 'leader', assistant_id: 'assistant-a', kaneo_agent_id: 'roster-a' }),
    slot({ slot_id: 'member', assistant_id: 'assistant-b', kaneo_agent_id: 'roster-b' }),
  ]);

  renderHook(() =>
    useTeamRosterSync({
      team: runtime,
      roster: [
        rosterAgent({ id: 'roster-a', localAssistantId: 'assistant-a' }),
        rosterAgent({ id: 'roster-b', localAssistantId: 'assistant-b', role: 'testing' }),
      ],
    })
  );

  await waitFor(() => expect(mutate).not.toHaveBeenCalled());
  expect(addAgent).not.toHaveBeenCalled();
  expect(addAgentWithMcp).not.toHaveBeenCalled();
  expect(removeSlotWithCleanup).not.toHaveBeenCalled();
});

test('joins a roster member that has no local slot yet and binds the leader in place', async () => {
  const runtime = team([slot({ slot_id: 'leader', role: 'leader', assistant_id: 'assistant-a' })]);

  renderHook(() =>
    useTeamRosterSync({
      team: runtime,
      roster: [
        rosterAgent({ id: 'roster-a', localAssistantId: 'assistant-a' }),
        rosterAgent({ id: 'roster-b', localAssistantId: 'assistant-b', role: 'testing' }),
      ],
    })
  );

  // Two joins: the leader's unbound slot takes the leader's roster id, and the
  // second roster member is materialized as a new slot.
  await waitFor(() => expect(addAgent).toHaveBeenCalledTimes(2));
  expect(addAgent.mock.calls[0][0]).toMatchObject({
    team_id: 'team-1',
    assistant: { assistant_id: 'assistant-a', kaneo_agent_id: 'roster-a', role: 'teammate' },
  });
  expect(addAgent.mock.calls[1][0]).toMatchObject({
    team_id: 'team-1',
    assistant: {
      assistant_id: 'assistant-b',
      kaneo_agent_id: 'roster-b',
      kaneo_role: 'testing',
      role: 'teammate',
    },
  });
});

test('drops a local slot whose roster agent was removed', async () => {
  const runtime = team([
    slot({ slot_id: 'leader', role: 'leader', assistant_id: 'assistant-a', kaneo_agent_id: 'roster-a' }),
    slot({ slot_id: 'stale', assistant_id: 'assistant-b', kaneo_agent_id: 'roster-gone' }),
  ]);

  renderHook(() =>
    useTeamRosterSync({
      team: runtime,
      roster: [rosterAgent({ id: 'roster-a', localAssistantId: 'assistant-a' })],
    })
  );

  await waitFor(() => expect(removeSlotWithCleanup).toHaveBeenCalledTimes(1));
  expect(removeSlotWithCleanup.mock.calls[0][0]).toMatchObject({ slot_id: 'stale', team: { id: 'team-1' } });
  expect(addAgent).not.toHaveBeenCalled();
});

test('does nothing while disabled', async () => {
  const runtime = team([slot({ slot_id: 'leader', role: 'leader', assistant_id: 'assistant-a' })]);

  renderHook(() =>
    useTeamRosterSync({
      team: runtime,
      roster: [rosterAgent({ id: 'roster-b', localAssistantId: 'assistant-b', role: 'testing' })],
      enabled: false,
    })
  );

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(addAgent).not.toHaveBeenCalled();
  expect(removeSlotWithCleanup).not.toHaveBeenCalled();
});
