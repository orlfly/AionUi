/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoTeamAgent } from '@/common/types/kaneoProjects';
import type { TeamAssistant } from '@/common/types/team/teamTypes';

/** Minimal slot projection needed to reconcile a runtime against the Kaneo roster. */
export type RosterMemberSlot = Pick<TeamAssistant, 'slot_id' | 'assistant_id' | 'kaneo_agent_id' | 'role'>;

export type RosterJoin = {
  agent: KaneoTeamAgent;
  /** Existing unbound (or stale-bound) slot that must absorb this roster id. */
  bindSlotId?: string;
};

export type RosterMembershipPlan = {
  /** Duplicate or stale local slots that must leave the runtime. */
  removeSlotIds: string[];
  /** Roster agents that must be bound or joined into this runtime. */
  joins: RosterJoin[];
};

type PlanInput = {
  slots: RosterMemberSlot[];
  roster: KaneoTeamAgent[];
  /** Local assistant ids installed on this client. */
  availableAssistantIds: Set<string>;
};

const hasAgentId = (slot: RosterMemberSlot): boolean => Boolean(slot.kaneo_agent_id?.trim());

/**
 * Keep exactly one slot per local assistant.
 *
 * Team runtimes created before Kaneo roster bindings existed (and earlier
 * auto-join races) can hold several slots for the same assistant. The leader
 * slot always wins because removing it would leave the runtime leaderless;
 * otherwise a slot already bound to a live roster agent wins.
 */
function dedupeSlots(
  slots: RosterMemberSlot[],
  rosterById: Map<string, KaneoTeamAgent>
): RosterMembershipPlan['removeSlotIds'] {
  const groups = new Map<string, RosterMemberSlot[]>();
  for (const slot of slots) {
    const key = slot.assistant_id?.trim() || slot.slot_id;
    const group = groups.get(key);
    if (group) group.push(slot);
    else groups.set(key, [slot]);
  }

  const removeSlotIds: string[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const preferred =
      group.find((slot) => slot.role === 'leader') ??
      group.find((slot) => slot.kaneo_agent_id && rosterById.has(slot.kaneo_agent_id)) ??
      group[0];
    for (const slot of group) {
      if (slot.slot_id !== preferred.slot_id) removeSlotIds.push(slot.slot_id);
    }
  }
  return removeSlotIds;
}

/**
 * Derive the membership work needed to make one local runtime match the
 * authoritative Kaneo roster.
 *
 * The plan is idempotent: an empty plan means the runtime and roster agree.
 * Roster agents owned by other users, roster agents whose local assistant is no
 * longer installed, and roster agents still bound to another live slot are left
 * alone.
 */
export function planRosterMembership({ slots, roster, availableAssistantIds }: PlanInput): RosterMembershipPlan {
  const rosterById = new Map(roster.map((agent) => [agent.id, agent]));
  const removed = new Set(dedupeSlots(slots, rosterById));

  // A slot bound to a roster agent that no longer exists is stale. The leader
  // slot survives so the runtime keeps a lead, and is rebound below if the
  // roster re-registers that assistant.
  for (const slot of slots) {
    if (removed.has(slot.slot_id) || slot.role === 'leader') continue;
    if (!hasAgentId(slot)) continue;
    if (!rosterById.has(slot.kaneo_agent_id!)) removed.add(slot.slot_id);
  }

  const active = slots.filter((slot) => !removed.has(slot.slot_id));
  const boundAgentIds = new Set(active.map((slot) => slot.kaneo_agent_id).filter((id): id is string => Boolean(id)));
  const claimedSlotIds = new Set<string>();
  const joins: RosterJoin[] = [];

  for (const agent of roster) {
    if (!agent.isMine || !agent.localAssistantId) continue;
    if (!availableAssistantIds.has(agent.localAssistantId)) continue;
    if (boundAgentIds.has(agent.id)) continue;

    const sameAssistant = active.filter(
      (slot) => slot.assistant_id === agent.localAssistantId && !claimedSlotIds.has(slot.slot_id)
    );
    const bindTarget =
      sameAssistant.find((slot) => !hasAgentId(slot)) ??
      sameAssistant.find((slot) => slot.kaneo_agent_id && !rosterById.has(slot.kaneo_agent_id));

    if (bindTarget) {
      claimedSlotIds.add(bindTarget.slot_id);
      boundAgentIds.add(agent.id);
      joins.push({ agent, bindSlotId: bindTarget.slot_id });
      continue;
    }
    // Another live roster agent already represents this assistant locally;
    // two roster ids for one local assistant would fight over the same slot.
    if (sameAssistant.length > 0) continue;
    joins.push({ agent });
  }

  return { removeSlotIds: [...removed].sort(), joins };
}

/** Stable identity of a plan, used to stop reconciliation from looping. */
export function rosterMembershipSignature(plan: RosterMembershipPlan): string {
  const removals = [...plan.removeSlotIds].sort();
  const joins = plan.joins.map((join) => `${join.agent.id}->${join.bindSlotId ?? 'new'}`).sort();
  return [...removals, ...joins].join('|');
}
