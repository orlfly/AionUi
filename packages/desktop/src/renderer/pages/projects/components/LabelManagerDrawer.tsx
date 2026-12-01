/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Button, ColorPicker, Drawer, Empty, Input, Message, Spin, Tag } from '@arco-design/web-react';
import { Plus } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import type { KaneoBoard } from '@/common/types/kaneoProjects';
import { kaneoErrorMessage, kaneoProjectApi } from '@renderer/services/kaneoProject';
import { useKaneoTeamLabels } from '../hooks/useKaneoProjects';

type LabelManagerDrawerProps = {
  teamId: string;
  board: KaneoBoard;
  visible: boolean;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
};

const LabelManagerDrawer: React.FC<LabelManagerDrawerProps> = ({ teamId, board, visible, onClose, onChanged }) => {
  const { t } = useTranslation();
  const { labels, loading, refresh } = useKaneoTeamLabels(teamId, visible);
  const [draft, setDraft] = useState({ name: '', color: '#165DFF' });
  const [saving, setSaving] = useState(false);

  const counts = new Map<string, number>();
  for (const column of board.columns) {
    for (const task of column.tasks) {
      for (const label of task.labels ?? []) {
        counts.set(label.id, (counts.get(label.id) ?? 0) + 1);
      }
    }
  }

  const create = async () => {
    const name = draft.name.trim();
    if (!name) return;
    setSaving(true);
    try {
      await kaneoProjectApi.createLabel.invoke({ name, color: draft.color, teamId });
      setDraft({ name: '', color: draft.color });
      await refresh();
      await onChanged();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer width={360} visible={visible} title={t('projects.task.labels')} onCancel={onClose} footer={null}>
      <div className='mb-12px flex items-end gap-8px'>
        <Input
          value={draft.name}
          placeholder={t('projects.task.labelName')}
          onChange={(value) => setDraft({ ...draft, name: value })}
          onPressEnter={() => void create()}
          className='flex-1'
        />
        <ColorPicker
          value={draft.color}
          onChange={(value) =>
            setDraft({
              ...draft,
              color: typeof value === 'string' ? value : draft.color,
            })
          }
        />
        <Button
          type='primary'
          shape='circle'
          size='small'
          icon={<Plus size={14} />}
          loading={saving}
          disabled={!draft.name.trim()}
          onClick={() => void create()}
          aria-label={t('projects.task.addLabel')}
        />
      </div>
      {loading && labels.length === 0 ? (
        <div className='flex justify-center py-30px'>
          <Spin />
        </div>
      ) : labels.length === 0 ? (
        <Empty description={t('projects.task.noLabels')} />
      ) : (
        <div className='space-y-6px'>
          {labels.map((label) => (
            <div
              key={label.id}
              className='flex items-center gap-8px rounded-8px border border-solid border-[var(--color-border-2)] px-10px py-8px'
            >
              <span
                className='h-10px w-10px shrink-0 rounded-full'
                style={{ backgroundColor: label.color }}
                aria-hidden
              />
              <Tag size='small' style={{ backgroundColor: `${label.color}22`, color: label.color }}>
                {label.name}
              </Tag>
              <div className='flex-1' />
              <span className='text-11px text-t-tertiary'>{counts.get(label.id) ?? 0}</span>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
};

export default LabelManagerDrawer;
