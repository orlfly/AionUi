import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { TeamAssistant, TeammateStatus } from '@/common/types/team/teamTypes';
import type { TeamAssistantInput } from '@/common/adapter/teamMapper';
import {
  readStoredSiderOrder,
  sortSiderItemsByStoredOrder,
  writeStoredSiderOrder,
} from '@renderer/components/layout/Sider/siderOrder';
import { useTeamMemberColors } from '../identity/useTeamMemberColors';

type AgentStatusInfo = {
  slot_id: string;
  status: TeammateStatus;
  last_message?: string;
};

export type TeamTabsContextValue = {
  assistants: TeamAssistant[];
  activeSlotId: string;
  statusMap: Map<string, AgentStatusInfo>;
  team_id: string;
  switchTab: (slot_id: string) => void;
  renameAssistant?: (slot_id: string, new_name: string) => Promise<void>;
  removeAssistant?: (slot_id: string) => void;
  addAssistant?: (assistant: TeamAssistantInput) => Promise<TeamAssistant>;
  membershipMutationBusy: boolean;
  reorderAssistants: (fromSlotId: string, toSlotId: string) => void;
  /** 成员实例身份色（仅团队详情页展示用）。 */
  colorOf: (slot_id: string | undefined) => string;
  /** 会话对应成员的身份色（消息侧按 conversation_id 取色）。 */
  colorOfConversation: (conversation_id: string | undefined) => string;
};

const TeamTabsContext = createContext<TeamTabsContextValue | null>(null);
const TEAM_ASSISTANT_ORDER_STORAGE_PREFIX = 'team-assistant-order-';

const getTeamAssistantOrderStorageKey = (team_id: string): string => `${TEAM_ASSISTANT_ORDER_STORAGE_PREFIX}${team_id}`;

/**
 * Collapse duplicate tabs for the same local assistant.
 *
 * Slots bound to *distinct* roster agents are genuine separate members and are
 * all kept. Duplicates come from legacy joins that created a second slot for an
 * assistant that already had one: those slots are unbound or share a roster id,
 * so the leader wins (removing it would leave the runtime leaderless), then one
 * slot per roster id, then a single unbound slot.
 */
export const dedupeTeamAssistants = (assistants: TeamAssistant[]): TeamAssistant[] => {
  const groups = new Map<string, TeamAssistant[]>();
  for (const assistant of assistants) {
    const key = assistant.assistant_id?.trim() || assistant.slot_id;
    const group = groups.get(key);
    if (group) group.push(assistant);
    else groups.set(key, [assistant]);
  }
  const dropped = new Set<string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const leader = group.find((assistant) => assistant.role === 'leader');
    // The leader is the same local assistant, so every other slot in its group
    // is a duplicate of the leader's own membership.
    if (leader) {
      for (const assistant of group) {
        if (assistant.slot_id !== leader.slot_id) dropped.add(assistant.slot_id);
      }
      continue;
    }
    const keptRosterIds = new Set<string>();
    for (const assistant of group) {
      const rosterId = assistant.kaneo_agent_id?.trim();
      if (!rosterId) continue;
      if (keptRosterIds.has(rosterId)) {
        dropped.add(assistant.slot_id);
        continue;
      }
      keptRosterIds.add(rosterId);
    }
    const unbound = group.filter((assistant) => !assistant.kaneo_agent_id?.trim());
    // An unbound slot is a stale duplicate whenever the assistant is already
    // represented by a roster-bound slot.
    const keepFirstUnbound = keptRosterIds.size === 0;
    for (const [index, assistant] of unbound.entries()) {
      if (keepFirstUnbound && index === 0) continue;
      dropped.add(assistant.slot_id);
    }
  }
  return dropped.size === 0 ? assistants : assistants.filter((assistant) => !dropped.has(assistant.slot_id));
};

const sortTeamAssistants = (
  assistants: TeamAssistant[],
  team_id: string,
  fallbackOrder?: string[]
): TeamAssistant[] => {
  const unique = dedupeTeamAssistants(assistants);
  const leadAssistant = unique.find((assistant) => assistant.role === 'leader');
  const teammateAssistants = unique.filter((assistant) => assistant.role !== 'leader');
  const storedOrder = fallbackOrder ?? readStoredSiderOrder(getTeamAssistantOrderStorageKey(team_id));
  const orderedTeammates = sortSiderItemsByStoredOrder({
    items: teammateAssistants,
    storedOrder,
    getId: (assistant) => assistant.slot_id,
  });

  return leadAssistant ? [leadAssistant, ...orderedTeammates] : orderedTeammates;
};

export const TeamTabsProvider: React.FC<{
  children: React.ReactNode;
  assistants: TeamAssistant[];
  statusMap: Map<string, AgentStatusInfo>;
  defaultActiveSlotId: string;
  team_id: string;
  renameAssistant?: (slot_id: string, new_name: string) => Promise<void>;
  removeAssistant?: (slot_id: string) => void;
  addAssistant?: (assistant: TeamAssistantInput) => Promise<TeamAssistant>;
  membershipMutationBusy?: boolean;
}> = ({
  children,
  assistants: externalAssistants,
  statusMap,
  defaultActiveSlotId,
  team_id,
  renameAssistant,
  removeAssistant,
  addAssistant,
  membershipMutationBusy = false,
}) => {
  const storageKey = `team-active-slot-${team_id}`;
  const savedSlotId = localStorage.getItem(storageKey);
  const initialSlotId =
    savedSlotId && externalAssistants.some((assistant) => assistant.slot_id === savedSlotId)
      ? savedSlotId
      : defaultActiveSlotId;
  const [activeSlotId, setActiveSlotId] = useState(initialSlotId);
  const [localAssistants, setLocalAssistants] = useState<TeamAssistant[]>(() =>
    sortTeamAssistants(externalAssistants, team_id)
  );

  // Sync external assistant list changes (e.g., new assistant added)
  useEffect(() => {
    setLocalAssistants((previousAssistants) => {
      const previousTeammateOrder = previousAssistants
        .filter((assistant) => assistant.role !== 'leader')
        .map((assistant) => assistant.slot_id);
      return sortTeamAssistants(externalAssistants, team_id, previousTeammateOrder);
    });
  }, [externalAssistants, team_id]);

  useEffect(() => {
    writeStoredSiderOrder(
      getTeamAssistantOrderStorageKey(team_id),
      localAssistants.filter((assistant) => assistant.role !== 'leader').map((assistant) => assistant.slot_id)
    );
  }, [localAssistants, team_id]);

  const assistants = localAssistants;

  const { colorOf, colorOfConversation } = useTeamMemberColors(team_id, assistants);

  // Auto-switch when active tab is removed or on first spawn
  useEffect(() => {
    if (assistants.length > 0 && !assistants.some((assistant) => assistant.slot_id === activeSlotId)) {
      // Prefer leader tab; fall back to first assistant
      const leadAssistant = assistants.find((assistant) => assistant.role === 'leader');
      const fallbackSlotId = leadAssistant?.slot_id ?? assistants[0]?.slot_id ?? '';
      setActiveSlotId(fallbackSlotId);
      localStorage.setItem(storageKey, fallbackSlotId);
    }
  }, [assistants, activeSlotId, storageKey]);

  const switchTab = useCallback(
    (slot_id: string) => {
      setActiveSlotId(slot_id);
      localStorage.setItem(storageKey, slot_id);
    },
    [storageKey]
  );

  const reorderAssistants = useCallback((fromSlotId: string, toSlotId: string) => {
    if (fromSlotId === toSlotId) return;

    setLocalAssistants((prev) => {
      const leadAssistant = prev.find((assistant) => assistant.role === 'leader');
      const teammates = prev.filter((assistant) => assistant.role !== 'leader');
      const fromIndex = teammates.findIndex((assistant) => assistant.slot_id === fromSlotId);
      const toIndex = teammates.findIndex((assistant) => assistant.slot_id === toSlotId);
      if (fromIndex === -1 || toIndex === -1) return prev;

      const nextTeammates = [...teammates];
      const [removed] = nextTeammates.splice(fromIndex, 1);
      nextTeammates.splice(toIndex, 0, removed);

      return leadAssistant ? [leadAssistant, ...nextTeammates] : nextTeammates;
    });
  }, []);

  const handleRenameAssistant = useCallback(
    async (slot_id: string, new_name: string) => {
      await renameAssistant?.(slot_id, new_name);
      setLocalAssistants((prev) =>
        prev.map((assistant) =>
          assistant.slot_id === slot_id ? { ...assistant, assistant_name: new_name } : assistant
        )
      );
    },
    [renameAssistant]
  );

  const contextValue = useMemo(
    () => ({
      assistants,
      activeSlotId,
      statusMap,
      team_id,
      switchTab,
      renameAssistant: renameAssistant ? handleRenameAssistant : undefined,
      removeAssistant,
      addAssistant,
      membershipMutationBusy,
      reorderAssistants,
      colorOf,
      colorOfConversation,
    }),
    [
      assistants,
      activeSlotId,
      statusMap,
      team_id,
      switchTab,
      renameAssistant,
      handleRenameAssistant,
      removeAssistant,
      addAssistant,
      membershipMutationBusy,
      reorderAssistants,
      colorOf,
      colorOfConversation,
    ]
  );

  return <TeamTabsContext.Provider value={contextValue}>{children}</TeamTabsContext.Provider>;
};

export const useTeamTabs = (): TeamTabsContextValue => {
  const context = useContext(TeamTabsContext);
  if (!context) {
    throw new Error('useTeamTabs must be used within TeamTabsProvider');
  }
  return context;
};
