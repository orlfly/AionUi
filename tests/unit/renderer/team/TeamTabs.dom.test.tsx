import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TeamAssistant } from '@/common/types/team/teamTypes';

vi.mock('@/renderer/pages/team/components/AgentStatusBadge', () => ({
  default: ({ testId }: { testId: string }) => <span data-testid={testId} />,
}));

vi.mock('@/renderer/pages/team/components/TeamAgentIdentity', () => ({
  default: ({ assistant_name, nameTestId }: { assistant_name: string; nameTestId?: string }) => (
    <span data-testid={nameTestId}>{assistant_name}</span>
  ),
}));

vi.mock('@/renderer/pages/team/components/memberPicker/TeamAddMemberPopover', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import TeamTabs from '@/renderer/pages/team/components/TeamTabs';
import { dedupeTeamAssistants, TeamTabsProvider } from '@/renderer/pages/team/hooks/TeamTabsContext';

const renameAssistantMock = vi.fn();

const assistants: TeamAssistant[] = [
  {
    slot_id: 'lead-slot',
    conversation_id: 'lead-conv',
    role: 'leader',
    assistant_backend: 'claude',
    assistant_name: 'Lead',
    status: 'idle',
  },
  {
    slot_id: 'worker-slot',
    conversation_id: 'worker-conv',
    role: 'teammate',
    assistant_backend: 'claude',
    assistant_name: 'Worker',
    status: 'idle',
  },
];

const renderTabs = (warmingUp: boolean) =>
  render(
    <TeamTabsProvider
      assistants={assistants}
      statusMap={new Map()}
      defaultActiveSlotId='lead-slot'
      team_id='team-1'
      renameAssistant={renameAssistantMock}
    >
      <TeamTabs warmingUp={warmingUp} />
    </TeamTabsProvider>
  );

describe('TeamTabs', () => {
  beforeEach(() => {
    renameAssistantMock.mockReset();
    localStorage.clear();
  });

  it('does not allow tab rename while the team is still warming up', () => {
    renderTabs(true);

    fireEvent.doubleClick(screen.getByTestId('team-tab-worker-slot'));

    expect(screen.queryByTestId('team-tab-edit-worker-slot')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('Worker')).not.toBeInTheDocument();
    expect(renameAssistantMock).not.toHaveBeenCalled();
  });

  it('allows member ops once warmup has ended (ready or failed)', () => {
    renderTabs(false);

    // hover reveals the rename affordance and double-click enters edit mode
    fireEvent.mouseEnter(screen.getByTestId('team-tab-worker-slot'));
    fireEvent.doubleClick(screen.getByTestId('team-tab-worker-slot'));

    expect(screen.getByDisplayValue('Worker')).toBeInTheDocument();
  });

  it('reveals a drag handle on teammate hover but never on the leader', () => {
    renderTabs(false);

    fireEvent.mouseEnter(screen.getByTestId('team-tab-worker-slot'));
    expect(screen.getByTestId('team-tab-drag-worker-slot')).toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByTestId('team-tab-lead-slot'));
    expect(screen.queryByTestId('team-tab-drag-lead-slot')).not.toBeInTheDocument();
  });

  it('does not switch tabs when the drag handle is clicked', () => {
    renderTabs(false);

    // Active tab starts as the leader
    expect(screen.getByTestId('team-tab-lead-slot')).toHaveAttribute('data-active', 'true');

    fireEvent.mouseEnter(screen.getByTestId('team-tab-worker-slot'));
    fireEvent.click(screen.getByTestId('team-tab-drag-worker-slot'));

    expect(screen.getByTestId('team-tab-lead-slot')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('team-tab-worker-slot')).toHaveAttribute('data-active', 'false');
  });
});

describe('dedupeTeamAssistants', () => {
  const slot = (overrides: Partial<TeamAssistant>): TeamAssistant => ({
    slot_id: 'slot',
    conversation_id: 'conv',
    role: 'teammate',
    assistant_backend: 'claude',
    assistant_name: 'Agent',
    status: 'idle',
    ...overrides,
  });

  it('drops a legacy unbound slot for an assistant that is already roster-bound', () => {
    const kept = dedupeTeamAssistants([
      slot({ slot_id: 'bound', assistant_id: 'assistant-a', kaneo_agent_id: 'agent-a' }),
      slot({ slot_id: 'legacy', assistant_id: 'assistant-a' }),
    ]);

    expect(kept.map((item) => item.slot_id)).toEqual(['bound']);
  });

  it('never drops the leader slot', () => {
    const kept = dedupeTeamAssistants([
      slot({ slot_id: 'leader', assistant_id: 'assistant-a', role: 'leader' }),
      slot({ slot_id: 'copy', assistant_id: 'assistant-a', kaneo_agent_id: 'agent-a' }),
    ]);

    expect(kept.map((item) => item.slot_id)).toEqual(['leader']);
  });

  it('keeps separate members that share an assistant but carry different roster ids', () => {
    const kept = dedupeTeamAssistants([
      slot({ slot_id: 'one', assistant_id: 'assistant-a', kaneo_agent_id: 'agent-one' }),
      slot({ slot_id: 'two', assistant_id: 'assistant-a', kaneo_agent_id: 'agent-two' }),
    ]);

    expect(kept.map((item) => item.slot_id)).toEqual(['one', 'two']);
  });

  it('keeps one unbound slot when the assistant has no roster binding at all', () => {
    const kept = dedupeTeamAssistants([
      slot({ slot_id: 'first', assistant_id: 'assistant-a' }),
      slot({ slot_id: 'second', assistant_id: 'assistant-a' }),
    ]);

    expect(kept.map((item) => item.slot_id)).toEqual(['first']);
  });
});
