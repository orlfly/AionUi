/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Button, Empty, Input, Message, Modal, Select, Spin, Tag } from '@arco-design/web-react';
import { Delete, Peoples, Plus } from '@icon-park/react';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import type { KaneoTeamAgent } from '@/common/types/kaneoProjects';
import type { TTeam } from '@/common/types/team/teamTypes';
import { useTeamList } from '@renderer/pages/team/hooks/useTeamList';
import { useTeamAssistantOptions } from '@renderer/pages/team/hooks/useTeamAssistantOptions';
import { useTeamRosterSync } from '@renderer/pages/team/hooks/useTeamRosterSync';
import TeamCreateModal from '@renderer/pages/team/components/TeamCreateModal';
import { deleteTeamWithProjects } from '@renderer/pages/team/utils/deleteTeamWithProjects';
import { switchTeamLeader } from '@renderer/pages/team/utils/switchTeamLeader';
import { kaneoProjectApi, kaneoErrorMessage } from '@renderer/services/kaneoProject/api';
import { useKaneoTeamAgents, useKaneoTeamInvitations, useKaneoTeams } from './hooks/useKaneoTeams';

const inviteErrorKey = (error: unknown): string | null => {
  const message = kaneoErrorMessage(error).toLowerCase();
  if (message.includes('not found')) return 'team.directory.detail.inviteError.notFound';
  if (message.includes('yourself')) return 'team.directory.detail.inviteError.self';
  if (message.includes('already')) return 'team.directory.detail.inviteError.duplicate';
  return null;
};

/** Kaneo-authoritative team page. Remote (member) teams are read-only. */
const KaneoTeamDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { teams, isLoading: teamsLoading, error: teamsError, mutate: mutateTeams } = useKaneoTeams();
  const { agents, data: rosterData, isLoading, mutate: mutateAgents } = useKaneoTeamAgents(id);
  const { teams: localTeams, mutate: mutateLocalTeams } = useTeamList();
  const { assistants } = useTeamAssistantOptions(i18n.language);
  const [assistantId, setAssistantId] = useState<string | undefined>();
  const [inviteEmail, setInviteEmail] = useState('');
  const [renameValue, setRenameValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [materializeVisible, setMaterializeVisible] = useState(false);

  const team = useMemo(() => teams.find((item) => item.id === id), [teams, id]);
  const localTeam = useMemo(() => localTeams.find((item) => item.id === id), [localTeams, id]);
  const isOwner = team?.role === 'owner';
  const hasOwnedAgent = agents.some((agent) => agent.isMine);
  // The Kaneo roster is authoritative for membership. Reconcile the local
  // runtime here as well so adding or removing a member on this page has the
  // same effect as doing it from the team runtime tabs.
  useTeamRosterSync({ team: localTeam, roster: rosterData });
  const { invitations, mutate: mutateInvitations } = useKaneoTeamInvitations(isOwner ? id : undefined);
  const availableAssistants = useMemo(
    () =>
      assistants.filter(
        (assistant) => !agents.some((agent) => agent.isMine && agent.localAssistantId === assistant.id)
      ),
    [assistants, agents]
  );
  const localNameFor = (agent: KaneoTeamAgent): string => {
    if (!agent.isMine || !agent.localAssistantId) return agent.name;
    return assistants.find((assistant) => assistant.id === agent.localAssistantId)?.name ?? agent.name;
  };

  // The leader is a slot of this client's runtime, so only an owned member that
  // the runtime materialized can take the role. Remote members run on their
  // owner's machine and have no slot here.
  const slotForAgent = (agent: KaneoTeamAgent): TTeam['assistants'][number] | undefined =>
    localTeam?.assistants.find(
      (slot) =>
        slot.kaneo_agent_id === agent.id ||
        Boolean(agent.localAssistantId && slot.assistant_id === agent.localAssistantId)
    );
  const leaderSlotId = localTeam?.assistants.find((slot) => slot.role === 'leader')?.slot_id;

  const handleSetLeader = (agent: KaneoTeamAgent) => {
    const slot = slotForAgent(agent);
    if (!team || !slot) return;
    Modal.confirm({
      title: t('team.directory.detail.setLeader', { defaultValue: 'Set as team leader' }),
      content: t('team.leaderless.restartHint', {
        defaultValue:
          'Switching the leader stops the team session; it restarts with the new leader on the next message.',
      }),
      onOk: async () => {
        setBusy(true);
        try {
          await switchTeamLeader(team.id, slot.slot_id);
          await refresh();
          Message.success(t('team.leaderless.selected'));
        } catch (error) {
          Message.error(kaneoErrorMessage(error));
        } finally {
          setBusy(false);
        }
      },
    });
  };

  useEffect(() => {
    if (team?.name) setRenameValue(team.name);
  }, [team?.name]);

  const refresh = async () => {
    await Promise.all([mutateAgents(), mutateInvitations(), mutateTeams(), mutateLocalTeams()]);
  };

  const handleAdd = async () => {
    const assistant = assistants.find((item) => item.id === assistantId);
    if (!team || !assistant) return;
    setBusy(true);
    try {
      await kaneoProjectApi.addTeamAgent.invoke({
        teamId: team.id,
        assistantId: assistant.id,
        assistantName: assistant.name,
        role: assistant.agent_role,
      });
      setAssistantId(undefined);
      await refresh();
      Message.success(t('team.directory.detail.agentAdded', { defaultValue: 'Assistant added to the team' }));
    } catch (error) {
      Message.error(kaneoErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (agent: KaneoTeamAgent) => {
    if (!team) return;
    const localLeader = localTeam?.assistants.find((slot) => slot.role === 'leader');
    const removesLeader =
      Boolean(localLeader) &&
      (localLeader?.kaneo_agent_id === agent.id ||
        Boolean(localLeader?.assistant_id && localLeader.assistant_id === agent.localAssistantId));
    if (removesLeader) {
      Message.warning(t('team.removeAgent.leader'));
      return;
    }
    setBusy(true);
    try {
      await kaneoProjectApi.removeTeamAgent.invoke({ teamId: team.id, agentId: agent.id });
      await refresh();
      Message.success(t('team.directory.detail.agentRemoved', { defaultValue: 'Assistant removed from the team' }));
    } catch (error) {
      Message.error(kaneoErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async () => {
    if (!team || !inviteEmail.trim()) return;
    setBusy(true);
    try {
      await kaneoProjectApi.inviteToTeam.invoke({ teamId: team.id, email: inviteEmail.trim() });
      setInviteEmail('');
      await refresh();
      Message.success(t('team.directory.detail.invited', { defaultValue: 'Invitation sent' }));
    } catch (error) {
      const key = inviteErrorKey(error);
      Message.error(key ? t(key) : kaneoErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelInvitation = async (invitationId: string) => {
    if (!team) return;
    setBusy(true);
    try {
      await kaneoProjectApi.cancelTeamInvitation.invoke({ teamId: team.id, invitationId });
      await refresh();
    } catch (error) {
      Message.error(kaneoErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async () => {
    if (!team || !renameValue.trim() || renameValue.trim() === team.name) return;
    setBusy(true);
    try {
      await kaneoProjectApi.updateTeam.invoke({ teamId: team.id, name: renameValue.trim() });
      await refresh();
      Message.success(t('team.directory.detail.renamed', { defaultValue: 'Team renamed' }));
    } catch (error) {
      Message.error(kaneoErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = () => {
    if (!team) return;
    Modal.confirm({
      title: t('team.directory.detail.deleteTitle', { defaultValue: 'Delete this team?' }),
      content: t('team.directory.detail.deleteHint', {
        defaultValue:
          'The team, its board projects and their tasks are deleted. Team membership is removed from Kaneo.',
      }),
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        setBusy(true);
        try {
          // The board belongs to the team, so its projects go with it.
          await deleteTeamWithProjects(team.id, localTeam);
          await refresh();
          navigate('/team-directory');
        } catch (error) {
          Message.error(kaneoErrorMessage(error));
        } finally {
          setBusy(false);
        }
      },
    });
  };

  if ((isLoading || teamsLoading) && !team) return <Spin loading />;
  if (teamsError && !team) {
    return (
      <div className='flex h-full flex-col items-center justify-center gap-12px px-24px'>
        <Empty description={kaneoErrorMessage(teamsError)} />
        <Button loading={teamsLoading} onClick={() => void mutateTeams()}>
          {t('projects.list.retry')}
        </Button>
      </div>
    );
  }
  if (!team) return <Empty description={t('team.directory.detail.notFound', { defaultValue: 'Team not found' })} />;

  return (
    <div className='flex h-full min-h-0 flex-col overflow-auto bg-1 px-24px py-20px'>
      <div className='flex items-start justify-between gap-16px'>
        <div className='flex items-center gap-10px'>
          <Peoples theme='outline' size='22' fill='currentColor' />
          <div>
            <div className='text-20px font-600 text-t-primary'>{team.name}</div>
            <div className='mt-2px flex items-center gap-8px text-12px text-t-tertiary'>
              <span>{team.slug}</span>
              <Tag color={isOwner ? 'arcoblue' : 'gray'}>
                {isOwner
                  ? t('team.directory.role.owner', { defaultValue: 'Owner' })
                  : t('team.directory.role.member', { defaultValue: 'Member' })}
              </Tag>
              {localTeam ? (
                <Button size='mini' onClick={() => navigate(`/team/${localTeam.id}`)}>
                  {t('team.directory.detail.openRuntime', { defaultValue: 'Open team runtime' })}
                </Button>
              ) : hasOwnedAgent ? (
                <Button size='mini' type='primary' onClick={() => setMaterializeVisible(true)}>
                  {t('team.directory.materialize', { defaultValue: 'Start team runtime' })}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
        {isOwner ? (
          <Button status='danger' size='small' icon={<Delete theme='outline' size='12' />} onClick={handleDelete}>
            {t('team.directory.detail.delete', { defaultValue: 'Delete team' })}
          </Button>
        ) : null}
      </div>

      <div className='mt-20px grid grid-cols-1 gap-16px xl:grid-cols-[minmax(0,1fr)_360px]'>
        <section className='rounded-12px border border-solid border-3 bg-dialog-fill-0 p-16px'>
          <div className='mb-12px flex items-center justify-between'>
            <div className='text-15px font-600 text-t-primary'>
              {t('team.directory.detail.members', { defaultValue: 'Assistant members' })}
            </div>
            <span className='text-12px text-t-tertiary'>{agents.length}</span>
          </div>
          <div className='flex flex-col gap-8px'>
            {agents.map((agent) => (
              <div
                key={agent.id}
                className='flex items-center justify-between gap-12px rounded-8px border border-solid border-3 bg-fill-1 px-12px py-10px'
              >
                <div className='min-w-0'>
                  <div className='truncate text-13px font-500 text-t-primary'>{localNameFor(agent)}</div>
                  <div className='mt-2px text-12px text-t-tertiary'>{agent.ownerName}</div>
                </div>
                <div className='flex shrink-0 items-center gap-8px'>
                  {slotForAgent(agent)?.slot_id === leaderSlotId ? (
                    <Tag color='gold'>{t('team.create.teamLeader', { defaultValue: 'Team Leader' })}</Tag>
                  ) : null}
                  {agent.isMine ? (
                    <Tag color='green'>{t('team.directory.detail.mine', { defaultValue: 'Mine' })}</Tag>
                  ) : null}
                  {slotForAgent(agent) && slotForAgent(agent)?.slot_id !== leaderSlotId ? (
                    <Button size='mini' loading={busy} onClick={() => handleSetLeader(agent)}>
                      {t('team.directory.detail.setLeader', { defaultValue: 'Set as team leader' })}
                    </Button>
                  ) : null}
                  {isOwner ? (
                    <Button size='mini' status='danger' loading={busy} onClick={() => void handleRemove(agent)}>
                      {t('team.directory.detail.remove', { defaultValue: 'Remove' })}
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
            {agents.length === 0 ? (
              <Empty description={t('team.directory.detail.noMembers', { defaultValue: 'No assistant member yet' })} />
            ) : null}
          </div>
          {agents.some((agent) => agent.isMine) && !localTeam ? (
            <div className='mt-10px text-12px text-t-tertiary'>
              {t('team.directory.detail.leaderNeedsRuntime', {
                defaultValue: 'Start the team runtime to choose which of your assistants leads it.',
              })}
            </div>
          ) : null}

          {isOwner ? (
            <div className='mt-14px flex items-center gap-8px'>
              <Select
                className='min-w-0 flex-1'
                placeholder={t('team.directory.detail.addAssistant', { defaultValue: 'Add one of my assistants' })}
                value={assistantId}
                onChange={setAssistantId}
                options={availableAssistants.map((assistant) => ({ label: assistant.name, value: assistant.id }))}
              />
              <Button
                type='primary'
                icon={<Plus theme='outline' size='12' />}
                loading={busy}
                disabled={!assistantId}
                onClick={() => void handleAdd()}
              >
                {t('team.directory.detail.add', { defaultValue: 'Add' })}
              </Button>
            </div>
          ) : null}
        </section>

        <section className='flex flex-col gap-16px'>
          {isOwner ? (
            <div className='rounded-12px border border-solid border-3 bg-dialog-fill-0 p-16px'>
              <div className='mb-10px text-15px font-600 text-t-primary'>
                {t('team.directory.detail.settings', { defaultValue: 'Team settings' })}
              </div>
              <div className='flex items-center gap-8px'>
                <Input value={renameValue} onChange={setRenameValue} />
                <Button loading={busy} onClick={() => void handleRename()}>
                  {t('team.directory.detail.rename', { defaultValue: 'Rename' })}
                </Button>
              </div>
            </div>
          ) : null}

          {isOwner ? (
            <div className='rounded-12px border border-solid border-3 bg-dialog-fill-0 p-16px'>
              <div className='mb-10px text-15px font-600 text-t-primary'>
                {t('team.directory.detail.inviteTitle', { defaultValue: 'Invite a user' })}
              </div>
              <div className='text-12px text-t-tertiary'>
                {t('team.directory.detail.inviteHint', {
                  defaultValue: 'The invitee joins by choosing exactly one of their assistants.',
                })}
              </div>
              <div className='mt-10px flex items-center gap-8px'>
                <Input
                  value={inviteEmail}
                  onChange={setInviteEmail}
                  placeholder={t('team.directory.detail.invitePlaceholder', { defaultValue: 'user@example.com' })}
                />
                <Button
                  type='primary'
                  loading={busy}
                  disabled={!inviteEmail.trim()}
                  onClick={() => void handleInvite()}
                >
                  {t('team.directory.detail.invite', { defaultValue: 'Invite' })}
                </Button>
              </div>
              <div className='mt-14px flex flex-col gap-8px'>
                {invitations.map((invitation) => (
                  <div key={invitation.id} className='flex items-center justify-between gap-8px text-12px'>
                    <div className='min-w-0'>
                      <div className='truncate text-t-secondary'>{invitation.inviteeEmail}</div>
                      <div className='mt-2px text-11px text-t-tertiary'>
                        {new Date(invitation.createdAt).toLocaleDateString(i18n.language)} ·{' '}
                        {t('team.directory.invitations.expires', {
                          date: new Date(invitation.expiresAt).toLocaleDateString(i18n.language),
                          defaultValue: 'Expires {{date}}',
                        })}
                      </div>
                    </div>
                    <div className='flex shrink-0 items-center gap-6px'>
                      <Tag color='arcoblue'>{invitation.status}</Tag>
                      {invitation.status === 'pending' ? (
                        <Button
                          size='mini'
                          status='danger'
                          loading={busy}
                          onClick={() => void handleCancelInvitation(invitation.id)}
                        >
                          {t('team.directory.detail.cancel', { defaultValue: 'Cancel' })}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <TeamCreateModal
        visible={materializeVisible}
        kaneoTeam={{ id: team.id, name: team.name }}
        onClose={() => setMaterializeVisible(false)}
        onCreated={async (created) => {
          setMaterializeVisible(false);
          await refresh();
          navigate(`/team/${created.id}`);
        }}
      />
    </div>
  );
};

export default KaneoTeamDetailPage;
