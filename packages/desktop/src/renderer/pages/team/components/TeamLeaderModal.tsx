/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Button, Message, Modal, Select } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type { TTeam } from '@/common/types/team/teamTypes';
import { switchTeamLeader } from '@renderer/pages/team/utils/switchTeamLeader';

type Props = {
  team: TTeam | null;
  visible: boolean;
  onCancel: () => void;
  onChanged?: () => Promise<void> | void;
};

/**
 * Change the leader of an existing team.
 *
 * The leaderless screen covers a team that never had one; this covers the team
 * that already has one and needs a different one, which used to have no entry at
 * all once the team was created.
 */
const TeamLeaderModal: React.FC<Props> = ({ team, visible, onCancel, onChanged }) => {
  const { t } = useTranslation();
  const [slotId, setSlotId] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  const currentLeader = team?.assistants.find((slot) => slot.role === 'leader');

  useEffect(() => {
    if (!visible) return;
    setSlotId(undefined);
  }, [visible]);

  const confirm = async () => {
    if (!team || !slotId) return;
    setSaving(true);
    try {
      await switchTeamLeader(team.id, slotId);
      Message.success(t('team.leaderless.selected'));
      await onChanged?.();
      onCancel();
    } catch (error) {
      Message.error(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={t('team.leaderless.change', { defaultValue: 'Change team leader' })}
      visible={visible}
      onCancel={onCancel}
      footer={
        <div className='flex items-center justify-end gap-8px'>
          <Button onClick={onCancel}>{t('team.directory.detail.cancel', { defaultValue: 'Cancel' })}</Button>
          <Button type='primary' loading={saving} disabled={!slotId || slotId === currentLeader?.slot_id} onClick={() => void confirm()}>
            {t('team.leaderless.confirm', { defaultValue: 'Set leader' })}
          </Button>
        </div>
      }
    >
      <div className='flex flex-col gap-10px'>
        <div className='text-12px text-t-tertiary'>
          {t('team.leaderless.restartHint', {
            defaultValue:
              'Switching the leader stops the team session; it restarts with the new leader on the next message.',
          })}
        </div>
        <Select
          data-testid='team-leader-select'
          value={slotId}
          onChange={(value) => setSlotId(String(value))}
          placeholder={t('team.leaderless.placeholder', { defaultValue: 'Choose a leader' })}
          options={(team?.assistants ?? []).map((assistant) => ({
            label: assistant.assistant_name,
            value: assistant.slot_id,
          }))}
        />
      </div>
    </Modal>
  );
};

export default TeamLeaderModal;
