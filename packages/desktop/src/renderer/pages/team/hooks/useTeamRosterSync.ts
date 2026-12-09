/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import type { TeamAssistantInput } from '@/common/adapter/teamMapper';
import type { KaneoTeamAgent } from '@/common/types/kaneoProjects';
import type { TTeam } from '@/common/types/team/teamTypes';
import { toSessionMcpServer } from '@renderer/hooks/mcp/catalog';
import { useAuth } from '@renderer/hooks/context/AuthContext';
import { getConversationOrNull } from '@renderer/pages/conversation/utils/conversationCache';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSWRConfig } from 'swr';
import { kaneoProjectApi } from '@renderer/services/kaneoProject/api';
import { buildKaneoMcpServerForAssistant } from '@renderer/services/kaneo/kaneoSync';
import { getTeamProjectSelection } from '@renderer/services/kaneo/kaneoTeamProject';
import { resolveDefaultTeamAgentModel } from '../components/teamCreateModelResolver';
import { removeTeamAssistantWithCronCleanup } from '../utils/removeTeamAssistantWithCronCleanup';
import { planRosterMembership, rosterMembershipSignature, type RosterMemberSlot } from '../utils/rosterMembership';
import { useTeamAssistantOptions } from './useTeamAssistantOptions';
import type { TeamAssistantOption } from '../components/assistantSelectUtils';

type Options = {
  /** Local runtime that should mirror the Kaneo roster. Missing runtime = nothing to sync. */
  team?: TTeam;
  /** Authoritative Kaneo roster for `team.id`. */
  roster?: KaneoTeamAgent[];
  /** Disable while warmup or another membership mutation is in flight. */
  enabled?: boolean;
};

const slotProjection = (team: TTeam | undefined): RosterMemberSlot[] =>
  (team?.assistants ?? []).map((slot) => ({
    slot_id: slot.slot_id,
    assistant_id: slot.assistant_id,
    kaneo_agent_id: slot.kaneo_agent_id,
    role: slot.role,
  }));

async function removeSlot(team: TTeam, slot_id: string): Promise<void> {
  await removeTeamAssistantWithCronCleanup({
    team,
    slot_id,
    getConversation: getConversationOrNull,
    removeCronJob: (job_id) => ipcBridge.cron.removeJob.invoke({ job_id }),
    removeAgent: (params) => ipcBridge.team.removeAgent.invoke(params),
  });
}

async function joinRosterAgent(
  team: TTeam,
  rosterAgent: KaneoTeamAgent,
  assistant: TeamAssistantOption
): Promise<void> {
  if (!rosterAgent.role?.trim()) {
    // Roster agents created before role tracking are backfilled by the client
    // that owns the assistant; the role drives board gate routing.
    try {
      await kaneoProjectApi.addTeamAgent.invoke({
        teamId: team.id,
        assistantId: assistant.id,
        assistantName: assistant.name,
        role: assistant.agent_role,
      });
    } catch {
      // A failed role backfill leaves the roster role unknown; the board still
      // surfaces the missing role and offers a human handoff.
    }
  }
  const taskMcp = await buildKaneoMcpServerForAssistant(assistant.id, {
    teamId: team.id,
    projectId: getTeamProjectSelection(team.id) ?? null,
    agentId: rosterAgent.id,
  });
  const model = await resolveDefaultTeamAgentModel({
    assistant_id: assistant.id,
    assistant_backend: assistant.backend,
  }).catch((): undefined => undefined);
  const payload: TeamAssistantInput = {
    role: 'teammate',
    assistant_name: assistant.name,
    assistant_id: assistant.id,
    kaneo_agent_id: rosterAgent.id,
    kaneo_role: rosterAgent.role ?? assistant.agent_role,
    ...(model ? { model } : {}),
    ...(taskMcp ? { session_mcp_servers: [toSessionMcpServer(taskMcp)] } : {}),
  };
  // The add endpoint is idempotent per assistant: when a slot for this
  // assistant already exists (legacy unbound slot, leader slot, or a repeated
  // join) the backend binds the roster id in place instead of spawning a copy.
  await (taskMcp ? ipcBridge.team.addAgentWithMcp : ipcBridge.team.addAgent).invoke({
    team_id: team.id,
    assistant: payload,
  });
}

/**
 * Reconcile one local team runtime with the authoritative Kaneo roster.
 *
 * Runs from both the team runtime page and the team detail page so membership
 * changes made in either place materialize on the other: a roster add becomes a
 * local slot, a roster removal stops the local slot, and duplicate slots for
 * one assistant collapse to one. The plan is idempotent, so a converged
 * runtime produces no work.
 */
export function useTeamRosterSync({ team, roster, enabled = true }: Options): { syncing: boolean } {
  const { i18n } = useTranslation();
  const { assistants } = useTeamAssistantOptions(i18n?.language ?? 'en-US');
  const { user } = useAuth();
  const { mutate: globalMutate } = useSWRConfig();
  const [syncing, setSyncing] = useState(false);
  const runningRef = useRef(false);
  const appliedSignatureRef = useRef<string>('');

  const assistantById = useMemo(() => new Map(assistants.map((assistant) => [assistant.id, assistant])), [assistants]);
  const slots = useMemo(() => slotProjection(team), [team]);
  const availableAssistantIds = useMemo(() => new Set(assistantById.keys()), [assistantById]);
  const plan = useMemo(
    () => (team && roster ? planRosterMembership({ slots, roster, availableAssistantIds }) : undefined),
    [team, roster, slots, availableAssistantIds]
  );
  const signature = plan ? rosterMembershipSignature(plan) : '';

  useEffect(() => {
    if (!enabled || !team || !plan || !signature) return;
    if (runningRef.current || appliedSignatureRef.current === signature) return;
    appliedSignatureRef.current = signature;
    runningRef.current = true;
    setSyncing(true);

    void (async () => {
      let failed = false;
      try {
        for (const slot_id of plan.removeSlotIds) {
          try {
            await removeSlot(team, slot_id);
          } catch (error) {
            failed = true;
            console.warn('[team] failed to drop a stale or duplicate member slot', error);
          }
        }
        for (const join of plan.joins) {
          const assistant = assistantById.get(join.agent.localAssistantId ?? '');
          if (!assistant) continue;
          try {
            await joinRosterAgent(team, join.agent, assistant);
          } catch (error) {
            failed = true;
            console.warn('[team] failed to materialize a roster member', error);
          }
        }
      } finally {
        runningRef.current = false;
        setSyncing(false);
        if (failed) appliedSignatureRef.current = '';
      }
      if (plan.removeSlotIds.length > 0 || plan.joins.length > 0) {
        await globalMutate(`team/${team.id}`);
        await globalMutate(`kaneo/team-agents/${team.id}`);
        await globalMutate(`teams/${user?.id ?? 'system_default_user'}`);
      }
    })();
  }, [enabled, team, plan, signature, assistantById, globalMutate, user?.id]);

  return { syncing };
}
