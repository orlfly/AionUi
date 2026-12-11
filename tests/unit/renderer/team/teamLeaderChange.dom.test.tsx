/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TTeam } from '@/common/types/team/teamTypes';

const setLeaderInvoke = vi.fn();
const onChanged = vi.fn();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}));

vi.mock('@/common', () => ({
  ipcBridge: {
    team: {
      setLeader: { invoke: (...args: unknown[]) => setLeaderInvoke(...args) },
    },
  },
}));

vi.mock('@arco-design/web-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@arco-design/web-react')>();
  return {
    ...actual,
    Message: { ...actual.Message, success: vi.fn(), error: vi.fn() },
  };
});

vi.mock('swr', () => ({
  mutate: vi.fn(async () => undefined),
}));

import TeamLeaderModal from '@/renderer/pages/team/components/TeamLeaderModal';

const team = (): TTeam => ({
  id: 't1',
  user_id: 'u1',
  name: 'Team',
  workspace: '/tmp/team',
  workspace_mode: 'shared',
  leader_assistant_id: 'a1',
  assistants: [
    {
      slot_id: 'slot-a',
      assistant_id: 'a1',
      assistant_name: 'Alpha',
      assistant_backend: 'acp',
      role: 'leader',
      kaneo_agent_id: 'agent-a',
    },
    {
      slot_id: 'slot-b',
      assistant_id: 'a2',
      assistant_name: 'Beta',
      assistant_backend: 'acp',
      role: 'teammate',
      kaneo_agent_id: 'agent-b',
    },
  ],
  created_at: 1,
  updated_at: 1,
});

/** Open the Arco select inside the dialog and pick one option by name. */
async function pickMember(name: string): Promise<void> {
  const view = document.querySelector('[data-testid="team-leader-select"] .arco-select-view');
  expect(view).toBeTruthy();
  fireEvent.click(view as HTMLElement);
  const options = await screen.findAllByText(name);
  fireEvent.click(options[options.length - 1]);
}

beforeEach(() => {
  setLeaderInvoke.mockReset();
  setLeaderInvoke.mockResolvedValue({ id: 't1' });
  onChanged.mockReset();
});

test('switches the leader of a team that already has one', async () => {
  render(<TeamLeaderModal team={team()} visible onCancel={vi.fn()} onChanged={onChanged} />);

  // Nothing is preselected, so the confirm stays inert until a member is picked.
  const confirm = screen.getByRole('button', { name: 'Set leader' });
  expect(confirm).toBeDisabled();

  await pickMember('Beta');
  expect(confirm).not.toBeDisabled();
  fireEvent.click(confirm);

  await waitFor(() => expect(setLeaderInvoke).toHaveBeenCalledWith({ team_id: 't1', slot_id: 'slot-b' }));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
});

test('offers every member as a candidate', async () => {
  render(<TeamLeaderModal team={team()} visible onCancel={vi.fn()} />);

  const view = document.querySelector('[data-testid="team-leader-select"] .arco-select-view');
  fireEvent.click(view as HTMLElement);

  await waitFor(() => {
    expect(screen.getAllByText('Alpha').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Beta').length).toBeGreaterThan(0);
  });
});
