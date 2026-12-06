/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Badge, Button, Empty, Input, Message, Modal, Spin, Tabs, Tag } from '@arco-design/web-react';
import { Peoples, Plus } from '@icon-park/react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useTeamList } from '@renderer/pages/team/hooks/useTeamList';
import { kaneoErrorMessage, kaneoProjectApi } from '@renderer/services/kaneoProject/api';
import { useKaneoInvitations, useKaneoTeams } from './hooks/useKaneoTeams';
import InvitationInbox from './InvitationInbox';

const TeamDirectoryPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { teams, isLoading, error, mutate } = useKaneoTeams();
  const { invitations, mutate: mutateInvitations } = useKaneoInvitations();
  const { mutate: mutateLocalTeams } = useTeamList();
  const [createVisible, setCreateVisible] = useState(false);
  const [createName, setCreateName] = useState('');
  const [creating, setCreating] = useState(false);

  const pendingInvitations = invitations.filter((invitation) => invitation.status === 'pending');

  const handleOpen = (teamId: string) => navigate(`/team-directory/${teamId}`);

  const handleCreate = async () => {
    if (!createName.trim()) {
      Message.warning(t('team.create.nameRequired'));
      return;
    }
    setCreating(true);
    try {
      const created = await kaneoProjectApi.createTeam.invoke({ name: createName.trim() });
      setCreateVisible(false);
      setCreateName('');
      await mutate();
      navigate(`/team-directory/${created.id}`);
    } catch (createError) {
      Message.error(kaneoErrorMessage(createError) || t('team.create.error'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className='flex h-full min-h-0 flex-col overflow-auto bg-1 px-24px py-20px'>
      <div className='mb-16px flex items-center justify-between gap-10px'>
        <div className='flex items-center gap-10px'>
          <Peoples theme='outline' size='22' fill='currentColor' />
          <div className='text-20px font-600 text-t-primary'>
            {t('team.directory.title', { defaultValue: 'Teams' })}
          </div>
        </div>
        <Button
          type='primary'
          icon={<Plus theme='outline' size='12' />}
          disabled={Boolean(error)}
          onClick={() => setCreateVisible(true)}
        >
          {t('team.create.title')}
        </Button>
      </div>
      <Tabs defaultActiveTab='teams'>
        <Tabs.TabPane key='teams' title={t('team.directory.tab.teams', { defaultValue: 'All teams' })}>
          {isLoading ? (
            <Spin loading />
          ) : error ? (
            <div className='flex flex-col items-center gap-12px'>
              <Empty description={kaneoErrorMessage(error)} />
              <Button loading={isLoading} onClick={() => void mutate()}>
                {t('projects.list.retry')}
              </Button>
            </div>
          ) : teams.length === 0 ? (
            <div className='flex flex-col items-center gap-12px'>
              <Empty description={t('team.directory.empty', { defaultValue: 'No team yet.' })} />
              <Button type='primary' icon={<Plus theme='outline' size='12' />} onClick={() => setCreateVisible(true)}>
                {t('team.create.title')}
              </Button>
            </div>
          ) : (
            <div className='grid grid-cols-1 gap-12px md:grid-cols-2 xl:grid-cols-3'>
              {teams.map((team) => (
                <div
                  key={team.id}
                  className='flex cursor-pointer flex-col gap-10px rounded-12px border border-solid border-3 bg-dialog-fill-0 p-16px transition-colors hover:bg-fill-2'
                  onClick={() => handleOpen(team.id)}
                >
                  <div className='flex items-start justify-between gap-8px'>
                    <div className='min-w-0'>
                      <div className='truncate text-15px font-600 text-t-primary'>{team.name}</div>
                      <div className='mt-2px truncate text-12px text-t-tertiary'>{team.slug}</div>
                    </div>
                    <Tag color={team.role === 'owner' ? 'arcoblue' : 'gray'}>
                      {team.role === 'owner'
                        ? t('team.directory.role.owner', { defaultValue: 'Owner' })
                        : t('team.directory.role.member', { defaultValue: 'Member' })}
                    </Tag>
                  </div>
                  <div className='flex items-center gap-14px text-12px text-t-tertiary'>
                    <span>
                      {t('team.directory.memberCount', {
                        count: team.memberCount ?? 0,
                        defaultValue: `${team.memberCount ?? 0} assistants`,
                      })}
                    </span>
                    <span>
                      {t('team.directory.projectCount', {
                        count: team.projectCount ?? 0,
                        defaultValue: `${team.projectCount ?? 0} projects`,
                      })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Tabs.TabPane>
        <Tabs.TabPane
          key='invitations'
          title={
            <span className='inline-flex items-center gap-6px'>
              {t('team.directory.tab.invitations', { defaultValue: 'Invitations' })}
              {pendingInvitations.length > 0 ? <Badge count={pendingInvitations.length} /> : null}
            </span>
          }
        >
          <InvitationInbox
            invitations={invitations}
            onChange={async () => {
              await Promise.all([mutateInvitations(), mutate(), mutateLocalTeams()]);
            }}
          />
        </Tabs.TabPane>
      </Tabs>

      <Modal
        visible={createVisible}
        title={t('team.create.title')}
        confirmLoading={creating}
        onOk={() => void handleCreate()}
        onCancel={() => {
          setCreateVisible(false);
          setCreateName('');
        }}
        okText={t('team.create.confirm')}
      >
        <Input
          autoFocus
          value={createName}
          onChange={setCreateName}
          placeholder={t('team.create.namePlaceholder')}
          onPressEnter={() => void handleCreate()}
        />
      </Modal>
    </div>
  );
};

export default TeamDirectoryPage;
