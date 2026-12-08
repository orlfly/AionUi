/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, test } from 'vitest';
import { planRosterMembership, rosterMembershipSignature } from '@/renderer/pages/team/utils/rosterMembership';
import type { KaneoTeamAgent } from '@/common/types/kaneoProjects';
import type { TeamAssistant } from '@/common/types/team/teamTypes';

const agent = (overrides: Partial<KaneoTeamAgent> & Pick<KaneoTeamAgent, 'id'>): KaneoTeamAgent => ({
  name: overrides.id,
  ownerUserId: 'u1',
  ownerName: 'Me',
  isMine: true,
  localAssistantId: null,
  role: null,
  ...overrides,
});

const slot = (overrides: Partial<TeamAssistant> & Pick<TeamAssistant, 'slot_id'>): TeamAssistant => ({
  conversation_id: `conv-${overrides.slot_id}`,
  role: 'teammate',
  assistant_backend: 'acp',
  assistant_name: overrides.slot_id,
  status: 'ready',
  context_reset: { availability: 'ready' },
  ...overrides,
});

const available = new Set(['a1', 'a2', 'a3']);

describe('planRosterMembership', () => {
  test('a converged runtime needs no work', () => {
    const plan = planRosterMembership({
      slots: [slot({ slot_id: 's1', assistant_id: 'a1', kaneo_agent_id: 'k1' })],
      roster: [agent({ id: 'k1', localAssistantId: 'a1' })],
      availableAssistantIds: available,
    });
    expect(plan).toEqual({ removeSlotIds: [], joins: [] });
    expect(rosterMembershipSignature(plan)).toBe('');
  });

  test('collapses duplicate slots for one assistant and keeps the leader', () => {
    const plan = planRosterMembership({
      slots: [
        slot({ slot_id: 'leader', assistant_id: 'a1', role: 'leader' }),
        slot({ slot_id: 'dup', assistant_id: 'a1', kaneo_agent_id: 'k1' }),
      ],
      roster: [agent({ id: 'k1', localAssistantId: 'a1' })],
      availableAssistantIds: available,
    });
    expect(plan.removeSlotIds).toEqual(['dup']);
    // The surviving leader slot is unbound, so the roster id is bound in place
    // instead of spawning a third copy of the assistant.
    expect(plan.joins).toEqual([
      expect.objectContaining({ bindSlotId: 'leader', agent: expect.objectContaining({ id: 'k1' }) }),
    ]);
  });

  test('binds a legacy unbound slot instead of adding a second one', () => {
    const plan = planRosterMembership({
      slots: [slot({ slot_id: 'legacy', assistant_id: 'a1' })],
      roster: [agent({ id: 'k1', localAssistantId: 'a1' })],
      availableAssistantIds: available,
    });
    expect(plan.removeSlotIds).toEqual([]);
    expect(plan.joins).toHaveLength(1);
    expect(plan.joins[0].bindSlotId).toBe('legacy');
  });

  test('joins a roster agent whose assistant has no local slot', () => {
    const plan = planRosterMembership({
      slots: [slot({ slot_id: 'other', assistant_id: 'a1', kaneo_agent_id: 'k1' })],
      roster: [agent({ id: 'k1', localAssistantId: 'a1' }), agent({ id: 'k2', localAssistantId: 'a2' })],
      availableAssistantIds: available,
    });
    expect(plan.joins).toEqual([expect.objectContaining({ agent: expect.objectContaining({ id: 'k2' }) })]);
    expect(plan.joins[0].bindSlotId).toBeUndefined();
  });

  test('removes a slot whose roster agent was deleted, but never the leader', () => {
    const plan = planRosterMembership({
      slots: [
        slot({ slot_id: 'gone', assistant_id: 'a1', kaneo_agent_id: 'removed' }),
        slot({ slot_id: 'lead', assistant_id: 'a2', role: 'leader', kaneo_agent_id: 'removed-lead' }),
      ],
      roster: [],
      availableAssistantIds: available,
    });
    expect(plan.removeSlotIds).toEqual(['gone']);
    expect(plan.joins).toEqual([]);
  });

  test('ignores remote and unavailable roster agents', () => {
    const plan = planRosterMembership({
      slots: [],
      roster: [
        agent({ id: 'remote', localAssistantId: 'a1', isMine: false }),
        agent({ id: 'uninstalled', localAssistantId: 'missing' }),
      ],
      availableAssistantIds: available,
    });
    expect(plan).toEqual({ removeSlotIds: [], joins: [] });
  });

  test('does not fight over a slot already bound to another live roster agent', () => {
    const plan = planRosterMembership({
      slots: [slot({ slot_id: 's1', assistant_id: 'a1', kaneo_agent_id: 'k1' })],
      roster: [agent({ id: 'k1', localAssistantId: 'a1' }), agent({ id: 'k2', localAssistantId: 'a1' })],
      availableAssistantIds: available,
    });
    expect(plan).toEqual({ removeSlotIds: [], joins: [] });
  });
});
