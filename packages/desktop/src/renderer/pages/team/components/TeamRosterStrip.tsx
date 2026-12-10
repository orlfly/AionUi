/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { Button, Message, Tag, Tooltip } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import type { TTeam } from '@/common/types/team/teamTypes';
import type { KaneoTeamAgent } from '@/common/types/kaneoProjects';
import { kaneoProjectApi } from '@renderer/services/kaneoProject';
import { useTeamAssistantOptions } from '../hooks/useTeamAssistantOptions';
import { useTeamRosterSync } from '../hooks/useTeamRosterSync';
import { useKaneoRealtime } from '@renderer/pages/projects/hooks/useKaneoRealtime';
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
 * rename, or delete controls. Membership itself is reconciled by
 * `useTeamRosterSync`, which binds roster agents to existing unbound slots,
 * joins missing ones, and drops duplicate or stale slots.
 */
const TeamRosterStrip: React.FC<Props> = ({ team, onChanged }) => {
  const { t, i18n } = useTranslation();
  const { addAssistant, membershipMutationBusy } = useTeamTabs();
  // Project membership from the raw slot list: the tab list is deduplicated for
  // display, which would hide a duplicate slot's roster binding and make this
  // strip offer a "Join" for a member that is in fact already joined.
  const localSlots = team.assistants ?? [];
  const { assistants: localAssistants } = useTeamAssistantOptions(i18n?.language ?? 'en-US');
  const [joining, setJoining] = useState<string>();
  const { data: rosterData, mutate: mutateRoster } = useSWR(team.id ? `kaneo/team-agents/${team.id}` : null, () =>
    kaneoProjectApi.teamAgents.invoke({ teamId: team.id }).catch((): KaneoTeamAgent[] => [])
  );
  const roster = rosterData ?? [];

  useTeamRosterSync({ team, roster: rosterData, enabled: !membershipMutationBusy });

  // A roster change made in another client is visible sooner than the SWR
  // revalidation window: the relay event revalidates the roster query and the
  // sync hook then binds or joins the member.
  useKaneoRealtime(Boolean(team.id), () => {
    void mutateRoster();
  });

  const slotByAgent = useMemo(() => {
    const map = new Map<string, string>();
    for (const slot of localSlots) {
      if (slot.kaneo_agent_id) map.set(slot.kaneo_agent_id, slot.slot_id);
    }
    return map;
  }, [localSlots]);

  const slotByAssistant = useMemo(() => {
    const map = new Map<string, string>();
    for (const slot of localSlots) {
      if (slot.assistant_id) map.set(slot.assistant_id, slot.slot_id);
    }
    return map;
  }, [localSlots]);

  const localAssistantById = useMemo(
    () => new Map(localAssistants.map((assistant) => [assistant.id, assistant])),
    [localAssistants]
  );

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
      await mutateRoster();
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
        // A slot can match either by roster id (normal join) or by local
        // assistant (legacy unbound slot being bound); both mean "already a
        // member here", so never show a second control for the same assistant.
        const hasSlot =
          slotByAgent.has(agent.id) || Boolean(agent.localAssistantId && slotByAssistant.has(agent.localAssistantId));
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
