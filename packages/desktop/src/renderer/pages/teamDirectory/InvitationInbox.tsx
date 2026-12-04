/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Button, Empty, Message, Select, Tag } from '@arco-design/web-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { KaneoTeamInvitation } from '@/common/types/kaneoProjects';
import { kaneoProjectApi, kaneoErrorMessage } from '@renderer/services/kaneoProject/api';
import { useTeamAssistantOptions } from '@renderer/pages/team/hooks/useTeamAssistantOptions';

type Props = {
  invitations: KaneoTeamInvitation[];
  onChange: () => Promise<void>;
};

const statusColor = (status: KaneoTeamInvitation['status']): string => {
  switch (status) {
    case 'accepted':
      return 'green';
    case 'rejected':
    case 'cancelled':
      return 'gray';
    case 'expired':
      return 'orange';
    default:
      return 'arcoblue';
  }
};

/**
 * Invitation inbox. Accepting requires choosing exactly one local assistant:
 * team membership is assistant-based, so a user joins as one of their agents.
 */
const InvitationInbox: React.FC<Props> = ({ invitations, onChange }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { assistants } = useTeamAssistantOptions(i18n.language);
  const [accepting, setAccepting] = useState<KaneoTeamInvitation | null>(null);
  const [assistantId, setAssistantId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const pending = invitations.filter((invitation) => invitation.status === 'pending');
  const history = invitations.filter((invitation) => invitation.status !== 'pending');

  const closeAccept = () => {
    setAccepting(null);
    setAssistantId(undefined);
  };

  const handleAccept = async () => {
    if (!accepting) return;
    const assistant = assistants.find((item) => item.id === assistantId);
    if (!assistant) {
      Message.warning(t('team.directory.invitations.selectAssistant', { defaultValue: 'Choose one assistant' }));
      return;
    }
    setBusy(true);
    try {
      await kaneoProjectApi.acceptTeamInvitation.invoke({
        invitationId: accepting.id,
        assistantId: assistant.id,
        assistantName: assistant.name,
      });
      Message.success(t('team.directory.invitations.accepted', { defaultValue: 'Invitation accepted' }));
      closeAccept();
      await onChange();
    } catch (error) {
      Message.error(kaneoErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (invitation: KaneoTeamInvitation) => {
    setBusy(true);
    try {
      await kaneoProjectApi.rejectTeamInvitation.invoke({ invitationId: invitation.id });
      Message.success(t('team.directory.invitations.rejected', { defaultValue: 'Invitation rejected' }));
      await onChange();
    } catch (error) {
      Message.error(kaneoErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (invitations.length === 0) {
    return <Empty description={t('team.directory.invitations.empty', { defaultValue: 'No invitations' })} />;
  }

  return (
    <div className='flex flex-col gap-10px'>
      {pending.map((invitation) => (
        <div
          key={invitation.id}
          className='flex items-center justify-between gap-12px rounded-12px border border-solid border-3 bg-dialog-fill-0 p-14px'
        >
          <div className='min-w-0'>
            <div className='truncate text-14px font-600 text-t-primary'>{invitation.teamName}</div>
            <div className='mt-2px text-12px text-t-tertiary'>
              {t('team.directory.invitations.from', {
                name: invitation.inviterName,
                defaultValue: `Invited by ${invitation.inviterName}`,
              })}
              {' · '}
              {t('team.directory.invitations.expires', {
                date: new Date(invitation.expiresAt).toLocaleDateString(i18n.language),
                defaultValue: `Expires ${new Date(invitation.expiresAt).toLocaleDateString(i18n.language)}`,
              })}
            </div>
          </div>
          <div className='flex shrink-0 items-center gap-8px'>
            <Button size='small' onClick={() => void handleReject(invitation)} loading={busy}>
              {t('team.directory.invitations.reject', { defaultValue: 'Reject' })}
            </Button>
            <Button
              size='small'
              type='primary'
              onClick={() => {
                setAccepting(invitation);
                setAssistantId(undefined);
              }}
            >
              {t('team.directory.invitations.accept', { defaultValue: 'Accept' })}
            </Button>
          </div>
        </div>
      ))}

      {history.map((invitation) => (
        <div
          key={invitation.id}
          className='flex items-center justify-between gap-12px rounded-12px border border-solid border-3 bg-fill-1 p-14px opacity-80'
        >
          <div className='truncate text-13px text-t-secondary'>{invitation.teamName}</div>
          <Tag color={statusColor(invitation.status)}>{invitation.status}</Tag>
        </div>
      ))}

      {accepting ? (
        <div className='fixed inset-0 z-1000 flex items-center justify-center bg-black/40' onClick={closeAccept}>
          <div
            className='w-360px rounded-14px bg-dialog-fill-0 p-20px shadow-lg'
            onClick={(event) => event.stopPropagation()}
          >
            <div className='text-16px font-600 text-t-primary'>
              {t('team.directory.invitations.pickAssistantTitle', { defaultValue: 'Join with one assistant' })}
            </div>
            <div className='mt-6px text-12px text-t-tertiary'>
              {t('team.directory.invitations.pickAssistantHint', {
                defaultValue: 'Team members are assistants. Choose which local assistant joins this team.',
              })}
            </div>
            {assistants.length === 0 ? (
              <div className='mt-14px flex flex-col gap-8px rounded-8px border border-solid border-3 bg-fill-1 p-12px'>
                <div className='text-12px text-t-secondary'>
                  {t('team.directory.invitations.noAssistants', {
                    defaultValue: 'Create an assistant before joining a team.',
                  })}
                </div>
                <Button onClick={() => navigate('/assistants')}>
                  {t('team.directory.invitations.createAssistant', { defaultValue: 'Create assistant' })}
                </Button>
              </div>
            ) : (
              <Select
                className='mt-14px w-full'
                placeholder={t('team.directory.invitations.selectAssistant', {
                  defaultValue: 'Choose one assistant',
                })}
                value={assistantId}
                onChange={setAssistantId}
                options={assistants.map((assistant) => ({ label: assistant.name, value: assistant.id }))}
              />
            )}
            <div className='mt-18px flex justify-end gap-8px'>
              <Button onClick={closeAccept}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button>
              <Button type='primary' loading={busy} onClick={() => void handleAccept()}>
                {t('team.directory.invitations.accept', { defaultValue: 'Accept' })}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default InvitationInbox;
