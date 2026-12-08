// src/renderer/pages/team/hooks/useTeamSession.ts
import { ipcBridge } from '@/common';
import { Message } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import { normalizeTeamStatus } from '@/common/adapter/teamMapper';
import type { TeamAssistantInput } from '@/common/adapter/teamMapper';
import type {
  ITeamAgentRemovedEvent,
  ITeamAgentRenamedEvent,
  ITeamAgentRuntimeStatusEvent,
  ITeamAgentSpawnedEvent,
  ITeamAgentStatusEvent,
  ITeamSessionChangedEvent,
  ITeamSessionStatusChangedEvent,
  ITeamTaskChangedEvent,
  TeamAssistant,
  TeammateStatus,
  TTeam,
} from '@/common/types/team/teamTypes';
import { useCallback, useEffect, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { revalidateAcpConfigOptions } from '@/renderer/hooks/agent/useAcpConfigOptions';
import { getConversationOrNull } from '@/renderer/pages/conversation/utils/conversationCache';
import { toSessionMcpServer } from '@/renderer/hooks/mcp/catalog';
import { buildKaneoMcpServerForAssistant } from '@/renderer/services/kaneo/kaneoSync';
import { removeTeamAssistantWithCronCleanup } from '../utils/removeTeamAssistantWithCronCleanup';
import { kaneoProjectApi } from '@renderer/services/kaneoProject/api';
import {
  applyTeamRuntimeStatusToMembershipMutationState,
  applyTeamSessionStatusToMembershipMutationState,
  createTeamMembershipMutationState,
  isTeamMembershipMutationBusy,
} from './teamMembershipMutationBusy';
import type { TeamWarmupPhase } from './useTeamWarmup';

type AgentStatusInfo = {
  slot_id: string;
  status: TeammateStatus;
  last_message?: string;
};

export function useTeamSession(team: TTeam, warmupPhase?: TeamWarmupPhase) {
  const { t } = useTranslation();
  const { mutate: globalMutate } = useSWRConfig();
  const { mutate: mutateTeam } = useSWR(team.id ? `team/${team.id}` : null, () =>
    ipcBridge.team.get.invoke({ id: team.id })
  );

  const [statusMap, setStatusMap] = useState<Map<string, AgentStatusInfo>>(() => {
    return new Map(team.assistants.map((a) => [a.slot_id, { slot_id: a.slot_id, status: a.status }]));
  });
  const [membershipMutationState, setMembershipMutationState] = useState(createTeamMembershipMutationState);
  const membershipMutationBusy = isTeamMembershipMutationBusy(membershipMutationState);

  useEffect(() => {
    if (warmupPhase === 'ready' || warmupPhase === 'error') {
      setMembershipMutationState(createTeamMembershipMutationState());
    }
  }, [team.id, warmupPhase]);

  useEffect(() => {
    const unsubStatus = ipcBridge.team.agentStatusChanged.on((event: ITeamAgentStatusEvent) => {
      if (event.team_id !== team.id) return;
      setStatusMap((prev) => {
        const next = new Map(prev);
        next.set(event.slot_id, {
          slot_id: event.slot_id,
          status: normalizeTeamStatus(event.status),
          last_message: event.last_message,
        });
        return next;
      });
    });

    const unsubSpawned = ipcBridge.team.agentSpawned.on((event: ITeamAgentSpawnedEvent) => {
      if (event.team_id !== team.id) return;
      void mutateTeam();
    });

    const unsubRemoved = ipcBridge.team.agentRemoved.on((event: ITeamAgentRemovedEvent) => {
      if (event.team_id !== team.id) return;
      void mutateTeam();
    });

    const unsubRenamed = ipcBridge.team.agentRenamed.on((event: ITeamAgentRenamedEvent) => {
      if (event.team_id !== team.id) return;
      void mutateTeam();
    });

    const unsubRuntimeStatus = ipcBridge.team.agentRuntimeStatusChanged.on((event: ITeamAgentRuntimeStatusEvent) => {
      if (event.team_id !== team.id) return;
      setMembershipMutationState((prev) =>
        applyTeamRuntimeStatusToMembershipMutationState(prev, event.slot_id, event.status)
      );
      // Dormant is the only runtime state with no other status source, so
      // surface it on the badge directly. pending/ready/failed stay driven by
      // agentStatusChanged plus the send-box runtime gate as before.
      if (event.status === 'dormant') {
        setStatusMap((prev) => {
          const next = new Map(prev);
          next.set(event.slot_id, { slot_id: event.slot_id, status: normalizeTeamStatus('dormant') });
          return next;
        });
        return;
      }
      if (event.status !== 'ready') return;
      void revalidateAcpConfigOptions(event.conversation_id);
    });

    const unsubSessionStatus = ipcBridge.team.sessionStatusChanged.on((event: ITeamSessionStatusChangedEvent) => {
      if (event.team_id !== team.id) return;
      setMembershipMutationState((prev) => applyTeamSessionStatusToMembershipMutationState(prev, event.status));
    });

    const unsubTaskChanged = ipcBridge.team.taskChanged.on((event: ITeamTaskChangedEvent) => {
      if (event.team_id !== team.id) return;
      void mutateTeam();
    });

    const unsubSessionChanged = ipcBridge.team.sessionChanged.on((event: ITeamSessionChangedEvent) => {
      if (event.team_id !== team.id) return;
      void mutateTeam();
    });

    return () => {
      unsubStatus();
      unsubSpawned();
      unsubRemoved();
      unsubRenamed();
      unsubRuntimeStatus();
      unsubSessionStatus();
      unsubTaskChanged();
      unsubSessionChanged();
    };
  }, [team.id, mutateTeam]);

  const addAssistant = useCallback(
    async (assistant: TeamAssistantInput): Promise<TeamAssistant> => {
      // A caller that already resolved the roster identity (roster sync, manual
      // Join) must not register the assistant a second time. Only a brand-new
      // member from the picker has to create the roster row first.
      const requestedAgentId = assistant.kaneo_agent_id?.trim();
      const rosterAgentId =
        requestedAgentId ||
        (
          await kaneoProjectApi.addTeamAgent.invoke({
            teamId: team.id,
            assistantId: assistant.assistant_id,
            assistantName: assistant.assistant_name,
            role: assistant.kaneo_role,
          })
        ).id;
      const taskMcp = await buildKaneoMcpServerForAssistant(assistant.assistant_id, {
        teamId: team.id,
        projectId: team.kaneo_project_id,
        agentId: rosterAgentId,
      });
      const payload = {
        ...assistant,
        kaneo_agent_id: rosterAgentId,
        ...(taskMcp ? { session_mcp_servers: [toSessionMcpServer(taskMcp)] } : {}),
      };
      const created = taskMcp
        ? await ipcBridge.team.addAgentWithMcp.invoke({ team_id: team.id, assistant: payload })
        : await ipcBridge.team.addAgent.invoke({ team_id: team.id, assistant: payload });
      await mutateTeam();
      await globalMutate(`kaneo/team-agents/${team.id}`);
      return created;
    },
    [team.id, mutateTeam, globalMutate]
  );

  const renameAssistant = useCallback(
    async (slot_id: string, new_name: string) => {
      await ipcBridge.team.renameAgent.invoke({ team_id: team.id, slot_id, new_name });
      const slot = team.assistants.find((assistant) => assistant.slot_id === slot_id);
      if (slot?.assistant_id) {
        try {
          const roster = await kaneoProjectApi.teamAgents.invoke({ teamId: team.id });
          const identity = roster.find((agent) => agent.isMine && agent.localAssistantId === slot.assistant_id);
          if (identity) {
            await kaneoProjectApi.renameTeamAgent.invoke({ agentId: identity.id, name: new_name });
          }
        } catch (error) {
          console.warn('Failed to sync assistant rename to Kaneo', error);
          Message.warning(t('team.renameSyncFailed'));
        }
      }
      await mutateTeam();
    },
    [team, mutateTeam, t]
  );

  const removeAssistant = useCallback(
    async (slot_id: string) => {
      const slot = team.assistants.find((assistant) => assistant.slot_id === slot_id);
      if (slot?.assistant_id) {
        const roster = await kaneoProjectApi.teamAgents.invoke({ teamId: team.id });
        // A legacy team can hold more than one roster row for the same local
        // assistant. Removing only one of them would leave the roster claiming
        // the member is still here, so the membership reconciler would rejoin it.
        const identities = roster.filter(
          (agent) =>
            agent.isMine &&
            (agent.id === slot.kaneo_agent_id ||
              Boolean(slot.assistant_id && agent.localAssistantId === slot.assistant_id))
        );
        for (const identity of identities) {
          await kaneoProjectApi.removeTeamAgent.invoke({ teamId: team.id, agentId: identity.id });
        }
      }
      await removeTeamAssistantWithCronCleanup({
        team,
        slot_id,
        getConversation: getConversationOrNull,
        removeCronJob: (job_id) => ipcBridge.cron.removeJob.invoke({ job_id }),
        removeAgent: (params) => ipcBridge.team.removeAgent.invoke(params),
      });
      await mutateTeam();
      await globalMutate(`kaneo/team-agents/${team.id}`);
    },
    [team, mutateTeam, globalMutate]
  );

  return { statusMap, membershipMutationBusy, addAssistant, renameAssistant, removeAssistant, mutateTeam };
}
