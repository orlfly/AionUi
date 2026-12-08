/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Message, Tag, Tooltip } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import { ipcBridge } from '@/common';
import type { TTeam } from '@/common/types/team/teamTypes';
import type { KaneoTeamAgent } from '@/common/types/kaneoProjects';
import { kaneoProjectApi } from '@renderer/services/kaneoProject';
import { useTeamAssistantOptions } from '../hooks/useTeamAssistantOptions';
import { useTeamTabs } from '../hooks/TeamTabsContext';
import type { TeamAssistantOption } from './assistantSelectUtils';

type Props = {
  team: TTeam;
  onChanged?: () => void;
};

/**
 * Read-only roster projection for the team runtime.
 *
 * Local tabs only contain this client's owned assistants. Remote roster agents
 * are shown here with their owner and never get send, attach, warmup, leader,
 * rename, or delete controls. An owned roster agent whose local slot is missing
 * is joined automatically, with an explicit Join fallback if materialization
 * fails.
 */
const TeamRosterStrip: React.FC<Props> = ({ team, onChanged }) => {
  const { t, i18n } = useTranslation();
  const { assistants: localSlots, addAssistant, removeAssistant, membershipMutationBusy } = useTeamTabs();
  const { assistants: localAssistants } = useTeamAssistantOptions(i18n?.language ?? 'en-US');
  const [joining, setJoining] = useState<string>();
  const { data: rosterData, mutate: mutateRoster } = useSWR(team.id ? `kaneo/team-agents/${team.id}` : null, () =>
    kaneoProjectApi.teamAgents.invoke({ teamId: team.id }).catch((): KaneoTeamAgent[] => [])
  );
  const roster = rosterData ?? [];
  const reconciledRef = useRef<string | undefined>(undefined);
  const backfilledRef = useRef<string | undefined>(undefined);
  const autoJoinedRef = useRef<string | undefined>(undefined);

  // A roster refresh is authoritative: an owned slot whose roster agent is gone
  // must stop locally instead of receiving board work for a removed identity.
  useEffect(() => {
    if (!rosterData || membershipMutationBusy || !removeAssistant) return;
    const rosterIds = new Set(rosterData.map((agent) => agent.id));
    const stale = localSlots.filter((slot) => slot.kaneo_agent_id && !rosterIds.has(slot.kaneo_agent_id));
    if (stale.length === 0) return;
    const signature = stale
      .map((slot) => slot.slot_id)
      .sort()
      .join(',');
    if (reconciledRef.current === signature) return;
    reconciledRef.current = signature;
    for (const slot of stale) removeAssistant(slot.slot_id);
  }, [localSlots, membershipMutationBusy, removeAssistant, rosterData]);

  const slotByAgent = useMemo(() => {
    const map = new Map<string, string>();
    for (const slot of localSlots) {
      if (slot.kaneo_agent_id) map.set(slot.kaneo_agent_id, slot.slot_id);
    }
    return map;
  }, [localSlots]);

  const localAssistantById = useMemo(
    () => new Map(localAssistants.map((assistant) => [assistant.id, assistant])),
    [localAssistants]
  );

  // Adding an assistant to the Kaneo roster is a team-membership change. When
  // this client owns that assistant and the runtime is already running, join
  // it here so the new member appears without a second manual step.
  useEffect(() => {
    if (!rosterData || membershipMutationBusy || !addAssistant) return;
    const pending: Array<{ agent: KaneoTeamAgent; assistant: TeamAssistantOption }> = [];
    for (const agent of rosterData) {
      if (!agent.isMine || !agent.localAssistantId || slotByAgent.has(agent.id)) continue;
      const assistant = localAssistantById.get(agent.localAssistantId);
      if (assistant) pending.push({ agent, assistant });
    }
    if (pending.length === 0) return;
    const signature = pending
      .map((entry) => `${entry.agent.id}:${entry.agent.role ?? entry.assistant.agent_role}`)
      .toSorted()
      .join(',');
    if (autoJoinedRef.current === signature) return;
    autoJoinedRef.current = signature;
    void (async () => {
      for (const entry of pending) {
        try {
          await addAssistant({
            role: 'teammate',
            assistant_name: entry.assistant.name,
            assistant_id: entry.assistant.id,
            kaneo_agent_id: entry.agent.id,
            kaneo_role: entry.agent.role ?? entry.assistant.agent_role,
          });
        } catch {
          // Keep the manual Join action available when materialization fails.
        }
      }
      await mutateRoster();
      onChanged?.();
    })();
  }, [
    rosterData,
    membershipMutationBusy,
    slotByAgent,
    localAssistantById,
    addAssistant,
    mutateRoster,
    onChanged,
    team.id,
  ]);

  // Roster agents created before role tracking have a null role. The owning
  // client knows the local assistant template, so it backfills the role once
  // and shares it with every other client through the team runtime.
  useEffect(() => {
    if (!rosterData || membershipMutationBusy) return;
    const pending: Array<{ agent: KaneoTeamAgent; assistant: TeamAssistantOption }> = [];
    for (const agent of rosterData) {
      if (!agent.isMine || agent.role || !agent.localAssistantId) continue;
      const assistant = localAssistantById.get(agent.localAssistantId);
      if (assistant) pending.push({ agent, assistant });
    }
    if (pending.length === 0) return;
    const signature = pending
      .map((entry) => `${entry.agent.id}:${entry.assistant.agent_role}`)
      .toSorted()
      .join(',');
    if (backfilledRef.current === signature) return;
    backfilledRef.current = signature;
    void (async () => {
      let changed = false;
      for (const entry of pending) {
        try {
          await kaneoProjectApi.addTeamAgent.invoke({
            teamId: team.id,
            assistantId: entry.assistant.id,
            assistantName: entry.assistant.name,
            role: entry.assistant.agent_role,
          });
          changed = true;
        } catch {
          // A failed backfill only leaves the roster role unknown; the board
          // still surfaces the missing role and offers a human handoff.
        }
      }
      if (changed) {
        await mutateRoster();
        onChanged?.();
      }
    })();
  }, [rosterData, membershipMutationBusy, localAssistantById, mutateRoster, onChanged, team.id]);

  if (roster.length === 0) return null;

  const join = async (agent: KaneoTeamAgent) => {
    const assistant = agent.localAssistantId ? localAssistantById.get(agent.localAssistantId) : undefined;
    if (!assistant) return;
    setJoining(agent.id);
    try {
      await addAssistant?.({
        role: 'teammate',
        assistant_name: assistant.name,
        assistant_id: assistant.id,
        kaneo_agent_id: agent.id,
        kaneo_role: agent.role ?? assistant.agent_role,
      });
      onChanged?.();
    } catch (error) {
      Message.error(error instanceof Error ? error.message : String(error));
    } finally {
      setJoining(undefined);
    }
  };

  return (
    <div
      className='flex flex-wrap items-center gap-6px border-b border-solid border-[var(--color-border-2)] px-16px py-6px'
      data-testid='team-roster-strip'
    >
      <span className='text-11px font-600 uppercase tracking-wide text-t-tertiary'>
        {t('team.roster.title', { defaultValue: 'Team roster' })}
      </span>
      {roster.map((agent) => {
        const hasSlot = slotByAgent.has(agent.id);
        if (hasSlot) {
          return (
            <span key={agent.id} className='inline-flex items-center gap-4px'>
              <Tag size='small' color='green' data-testid={`team-roster-member-${agent.id}`}>
                {agent.name}
              </Tag>
              {agent.role && <Tag size='small'>{t(`team.role.${agent.role}`, { defaultValue: agent.role })}</Tag>}
            </span>
          );
        }
        if (!agent.isMine) {
          return (
            <Tooltip
              key={agent.id}
              content={t('team.roster.remoteHint', {
                defaultValue: 'Remote assistant owned by {{owner}}. Read-only in this client.',
                owner: agent.ownerName,
              })}
            >
              <span className='inline-flex items-center gap-4px'>
                <Tag key={agent.id} size='small' data-testid={`team-roster-remote-${agent.id}`}>
                  {`${agent.name} · ${agent.ownerName}`}
                </Tag>
                {agent.role && <Tag size='small'>{t(`team.role.${agent.role}`, { defaultValue: agent.role })}</Tag>}
              </span>
            </Tooltip>
          );
        }
        if (!agent.localAssistantId || !localAssistantById.has(agent.localAssistantId)) {
          return (
            <Tooltip
              key={agent.id}
              content={t('team.roster.unavailableHint', {
                defaultValue: 'This roster agent is bound to a local assistant that is no longer installed.',
              })}
            >
              <Tag key={agent.id} size='small' color='orange' data-testid={`team-roster-unavailable-${agent.id}`}>
                {t('team.roster.unavailable', { defaultValue: '{{name}} · unavailable', name: agent.name })}
              </Tag>
            </Tooltip>
          );
        }
        return (
          <span key={agent.id} className='inline-flex items-center gap-4px'>
            <Tag size='small' color='arcoblue'>
              {agent.name}
            </Tag>
            <Button
              size='mini'
              type='text'
              loading={joining === agent.id}
              disabled={membershipMutationBusy}
              data-testid={`team-roster-join-${agent.id}`}
              onClick={() => void join(agent)}
            >
              {t('team.roster.join', { defaultValue: 'Join' })}
            </Button>
          </span>
        );
      })}
    </div>
  );
};

export default TeamRosterStrip;
