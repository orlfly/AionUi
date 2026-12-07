/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Button,
  ColorPicker,
  Empty,
  Input,
  Message,
  Modal,
  Select,
  Spin,
  Tabs,
  Tag,
  Tooltip,
} from '@arco-design/web-react';
import { Close, Delete, Edit, History, MessageOne, Plus, Check } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import MarkdownView from '@renderer/components/Markdown';
import type {
  KaneoBoard,
  KaneoLabel,
  KaneoMember,
  KaneoTaskDetail,
  KaneoTimeEntry,
  KaneoUpdateTaskInput,
} from '@/common/types/kaneoProjects';
import { KANEO_AGENT_ROLES } from '@/common/types/kaneoProjects';
import { isKaneoForbidden, kaneoErrorMessage, kaneoProjectApi } from '@renderer/services/kaneoProject';
import { useTaskDetail } from '../hooks/useTaskDetail';
import { useKaneoTeamLabels } from '../hooks/useKaneoProjects';
import { formatDateTime, isOverdue, toDateInputValue, toDateTimeInputValue, toKaneoDate } from '../utils/dates';
import { PRIORITIES, priorityColor, priorityTranslationKey, taskDisplayKey } from '../utils/tasks';

type TaskDetailPanelProps = {
  taskId: string;
  board: KaneoBoard;
  members: KaneoMember[];
  onClose: () => void;
  onChanged: () => Promise<void> | void;
};

type Draft = {
  title: string;
  description: string;
  status: string;
  priority: string;
  startDate: string;
  dueDate: string;
  userId: string;
  requiredRole: string;
};

const toDraft = (task: KaneoTaskDetail): Draft => ({
  title: task.title,
  description: task.description ?? '',
  status: task.status,
  priority: task.priority || 'no-priority',
  startDate: toDateInputValue(task.startDate),
  dueDate: toDateInputValue(task.dueDate),
  userId: task.assigneeId || task.userId || '',
  requiredRole: task.requiredRole ?? '',
});

const TaskDetailPanel: React.FC<TaskDetailPanelProps> = ({ taskId, board, members, onClose, onChanged }) => {
  const { t, i18n } = useTranslation();
  const {
    task,
    comments,
    activity,
    labels,
    timeEntries,
    loading,
    refresh,
    mutateComments,
    mutateLabels,
    mutateTimeEntries,
  } = useTaskDetail(taskId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [comment, setComment] = useState('');
  const [editingComment, setEditingComment] = useState<{ id: string; content: string } | null>(null);
  const [timeDraft, setTimeDraft] = useState({ start: '', end: '', description: '' });
  const [editingTime, setEditingTime] = useState<{
    id: string;
    start: string;
    end: string;
    description: string;
  } | null>(null);
  const [labelDraft, setLabelDraft] = useState({ name: '', color: '#165DFF' });
  const teamLabels = useKaneoTeamLabels(board.project.teamId);

  const reportError = (err: unknown) => {
    if (isKaneoForbidden(err)) setForbidden(true);
    Message.error(kaneoErrorMessage(err));
  };

  useEffect(() => {
    if (task) setDraft(toDraft(task));
  }, [task]);

  const dirty = useMemo(() => {
    if (!task || !draft) return false;
    const original = toDraft(task);
    return (Object.keys(original) as (keyof Draft)[]).some((key) => original[key] !== draft[key]);
  }, [task, draft]);

  const close = () => {
    if (!dirty) {
      onClose();
      return;
    }
    Modal.confirm({
      title: t('projects.task.discardTitle'),
      content: t('projects.task.discardConfirm'),
      okText: t('projects.task.discard'),
      cancelText: t('projects.task.cancel'),
      onOk: onClose,
    });
  };

  const save = async () => {
    if (!draft || !task) return;
    const original = toDraft(task);
    const patch: KaneoUpdateTaskInput & { taskId: string } = { taskId };
    if (draft.title !== original.title) patch.title = draft.title;
    if (draft.description !== original.description) patch.description = draft.description;
    if (draft.status !== original.status) patch.status = draft.status;
    if (draft.priority !== original.priority) patch.priority = draft.priority;
    if (draft.startDate !== original.startDate) patch.startDate = toKaneoDate(draft.startDate) ?? null;
    if (draft.dueDate !== original.dueDate) patch.dueDate = toKaneoDate(draft.dueDate) ?? null;
    if (draft.userId !== original.userId) patch.userId = draft.userId || null;
    if (draft.requiredRole !== original.requiredRole) patch.requiredRole = draft.requiredRole || null;
    if (Object.keys(patch).length === 1) return;
    setSaving(true);
    try {
      await kaneoProjectApi.updateTask.invoke(patch);
      await refresh();
      await onChanged();
      Message.success(t('projects.task.saved'));
    } catch (err) {
      reportError(err);
    } finally {
      setSaving(false);
    }
  };

  const addComment = async () => {
    const content = comment.trim();
    if (!content) return;
    try {
      await kaneoProjectApi.createComment.invoke({ taskId, content });
      setComment('');
      await mutateComments();
    } catch (err) {
      reportError(err);
    }
  };

  const deleteComment = async (commentId: string) => {
    Modal.confirm({
      title: t('projects.task.deleteComment'),
      content: t('projects.task.deleteCommentConfirm'),
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        try {
          await kaneoProjectApi.deleteComment.invoke({ commentId });
          await mutateComments();
        } catch (err) {
          reportError(err);
          throw err;
        }
      },
    });
  };

  const saveComment = async () => {
    if (!editingComment) return;
    const content = editingComment.content.trim();
    if (!content) return;
    try {
      await kaneoProjectApi.updateComment.invoke({ commentId: editingComment.id, content });
      setEditingComment(null);
      await mutateComments();
    } catch (err) {
      reportError(err);
    }
  };

  const refreshLabels = async () => {
    await Promise.all([mutateLabels(), teamLabels.refresh()]);
    await onChanged();
  };

  const attachLabel = async (label: KaneoLabel) => {
    try {
      await kaneoProjectApi.attachLabel.invoke({ labelId: label.id, taskId });
      await refreshLabels();
    } catch (err) {
      reportError(err);
    }
  };

  const detachLabel = async (label: KaneoLabel) => {
    try {
      await kaneoProjectApi.detachLabel.invoke({ labelId: label.id });
      await refreshLabels();
    } catch (err) {
      reportError(err);
    }
  };

  const createLabel = async () => {
    const name = labelDraft.name.trim();
    if (!name) return;
    try {
      await kaneoProjectApi.createLabel.invoke({
        name,
        color: labelDraft.color,
        teamId: board.project.teamId,
        taskId,
      });
      setLabelDraft({ name: '', color: labelDraft.color });
      await refreshLabels();
    } catch (err) {
      reportError(err);
    }
  };

  const addTimeEntry = async () => {
    if (!timeDraft.start) return;
    try {
      await kaneoProjectApi.createTimeEntry.invoke({
        taskId,
        startTime: new Date(timeDraft.start).toISOString(),
        endTime: timeDraft.end ? new Date(timeDraft.end).toISOString() : undefined,
        description: timeDraft.description || undefined,
      });
      setTimeDraft({ start: '', end: '', description: '' });
      await mutateTimeEntries();
    } catch (err) {
      reportError(err);
    }
  };

  const startEditingTime = (entry: KaneoTimeEntry) => {
    setEditingTime({
      id: entry.id,
      start: toDateTimeInputValue(entry.startTime),
      end: toDateTimeInputValue(entry.endTime),
      description: entry.description ?? '',
    });
  };

  const saveTimeEntry = async () => {
    if (!editingTime) return;
    try {
      await kaneoProjectApi.updateTimeEntry.invoke({
        entryId: editingTime.id,
        startTime: new Date(editingTime.start).toISOString(),
        ...(editingTime.end ? { endTime: new Date(editingTime.end).toISOString() } : {}),
        description: editingTime.description || undefined,
      });
      setEditingTime(null);
      await mutateTimeEntries();
    } catch (err) {
      reportError(err);
    }
  };

  const stopTimeEntry = async (entry: KaneoTimeEntry) => {
    try {
      await kaneoProjectApi.updateTimeEntry.invoke({
        entryId: entry.id,
        startTime: entry.startTime,
        endTime: new Date().toISOString(),
      });
      await mutateTimeEntries();
    } catch (err) {
      reportError(err);
    }
  };

  const deleteTimeEntry = async (entryId: string) => {
    Modal.confirm({
      title: t('projects.time.delete'),
      content: t('projects.time.deleteConfirm'),
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        try {
          await kaneoProjectApi.deleteTimeEntry.invoke({ entryId });
          await mutateTimeEntries();
        } catch (err) {
          reportError(err);
          throw err;
        }
      },
    });
  };

  const deleteTask = () => {
    Modal.confirm({
      title: t('projects.task.deleteTitle'),
      content: t('projects.task.deleteConfirm'),
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        try {
          await kaneoProjectApi.deleteTask.invoke({ taskId });
          await onChanged();
          onClose();
        } catch (err) {
          reportError(err);
          throw err;
        }
      },
    });
  };

  return (
    <div className='flex h-full w-440px max-w-full shrink-0 flex-col border-l border-solid border-[var(--color-border-2)] bg-[var(--color-bg-2)]'>
      <div className='flex items-center gap-8px border-b border-solid border-[var(--color-border-2)] px-16px py-10px'>
        <span className='text-11px text-t-tertiary'>{task ? taskDisplayKey(task, board.project.slug) : ''}</span>
        <div className='flex-1' />
        <Tooltip content={t('projects.task.delete')}>
          <Button
            type='text'
            size='mini'
            status='danger'
            icon={<Delete size={15} />}
            disabled={forbidden}
            onClick={deleteTask}
          />
        </Tooltip>
        <Button
          type='text'
          size='mini'
          icon={<Close size={16} />}
          onClick={close}
          aria-label={t('projects.task.close')}
        />
      </div>

      {loading && !task ? (
        <div className='flex flex-1 items-center justify-center'>
          <Spin />
        </div>
      ) : !task || !draft ? (
        <div className='flex flex-1 items-center justify-center p-20px'>
          <Empty description={t('projects.task.notFound')} />
        </div>
      ) : (
        <div className='min-h-0 flex-1 overflow-y-auto px-16px py-14px'>
          {forbidden && <Alert className='mb-10px' type='warning' content={t('projects.task.permissionDenied')} />}
          <Input
            className='mb-10px'
            value={draft.title}
            onChange={(value) => setDraft({ ...draft, title: value })}
            size='large'
            maxLength={200}
          />

          <div className='mb-10px grid grid-cols-2 gap-8px'>
            <label className='flex flex-col gap-4px text-11px text-t-secondary'>
              {t('projects.task.status')}
              <Select size='small' value={draft.status} onChange={(value) => setDraft({ ...draft, status: value })}>
                {board.columns.map((column) => (
                  <Select.Option key={column.slug} value={column.slug}>
                    {column.name}
                  </Select.Option>
                ))}
              </Select>
            </label>
            <label className='flex flex-col gap-4px text-11px text-t-secondary'>
              {t('projects.task.priority')}
              <Select size='small' value={draft.priority} onChange={(value) => setDraft({ ...draft, priority: value })}>
                {PRIORITIES.map((priority) => (
                  <Select.Option key={priority} value={priority}>
                    <span className='inline-flex items-center gap-5px'>
                      <span className='h-6px w-6px rounded-full' style={{ backgroundColor: priorityColor(priority) }} />
                      {t(priorityTranslationKey(priority))}
                    </span>
                  </Select.Option>
                ))}
              </Select>
            </label>
            <label className='flex flex-col gap-4px text-11px text-t-secondary'>
              {t('projects.task.assignee')}
              <Select
                size='small'
                value={draft.userId}
                onChange={(value) => setDraft({ ...draft, userId: value })}
                allowClear
              >
                {members.map((member) => (
                  <Select.Option key={member.id} value={member.id}>
                    {member.name}
                  </Select.Option>
                ))}
              </Select>
            </label>
            <label className='flex flex-col gap-4px text-11px text-t-secondary'>
              {t('projects.task.requiredRole', { defaultValue: 'Required role' })}
              <Select
                size='small'
                value={draft.requiredRole}
                onChange={(value) => setDraft({ ...draft, requiredRole: value })}
                allowClear
              >
                {KANEO_AGENT_ROLES.map((role) => (
                  <Select.Option key={role} value={role}>
                    {t(`team.role.${role}`, { defaultValue: role })}
                  </Select.Option>
                ))}
                <Select.Option value='human'>{t('team.role.human', { defaultValue: 'Human' })}</Select.Option>
              </Select>
            </label>
            <div className='flex flex-col gap-4px text-11px text-t-secondary'>
              {t('projects.task.dates')}
              <div className='flex items-center gap-4px'>
                <Input
                  size='small'
                  type='date'
                  value={draft.startDate}
                  onChange={(value) => setDraft({ ...draft, startDate: value })}
                />
                <span className='text-t-tertiary'>→</span>
                <Input
                  size='small'
                  type='date'
                  value={draft.dueDate}
                  onChange={(value) => setDraft({ ...draft, dueDate: value })}
                />
              </div>
            </div>
          </div>

          {task.dueDate && isOverdue(task.dueDate) && (
            <div className='mb-8px text-11px text-[rgb(var(--danger-6))]'>{t('projects.task.overdue')}</div>
          )}

          <Tabs size='small' defaultActiveTab='description'>
            <Tabs.TabPane key='description' title={t('projects.task.description')}>
              <Input.TextArea
                value={draft.description}
                onChange={(value) => setDraft({ ...draft, description: value })}
                autoSize={{ minRows: 5, maxRows: 14 }}
                placeholder={t('projects.task.descriptionPlaceholder')}
              />
            </Tabs.TabPane>
            <Tabs.TabPane
              key='comments'
              title={
                <span className='inline-flex items-center gap-4px'>
                  <MessageOne size={14} /> {t('projects.task.comments')} ({comments.length})
                </span>
              }
            >
              <div className='space-y-10px'>
                {comments.length === 0 && <Empty description={t('projects.task.noComments')} />}
                {comments.map((item) => (
                  <div key={item.id} className='rounded-8px bg-[var(--color-fill-1)] p-10px'>
                    <div className='mb-4px flex items-center gap-6px'>
                      <Avatar size={20} style={{ backgroundColor: 'rgb(var(--primary-6))' }}>
                        {(item.user?.name || item.authorName || '?').slice(0, 1).toUpperCase()}
                      </Avatar>
                      <span className='text-12px font-medium text-t-primary'>
                        {item.user?.name || item.authorName || t('projects.task.unknownUser')}
                      </span>
                      <span className='text-10px text-t-tertiary'>{formatDateTime(item.createdAt, i18n.language)}</span>
                      <div className='flex-1' />
                      <Button
                        type='text'
                        size='mini'
                        icon={<Edit size={13} />}
                        onClick={() => setEditingComment({ id: item.id, content: item.content })}
                        aria-label={t('projects.task.editComment')}
                      />
                      <Button
                        type='text'
                        size='mini'
                        icon={<Delete size={13} />}
                        onClick={() => void deleteComment(item.id)}
                        aria-label={t('projects.task.deleteComment')}
                      />
                    </div>
                    {editingComment?.id === item.id ? (
                      <div className='flex flex-col gap-6px'>
                        <Input.TextArea
                          value={editingComment.content}
                          onChange={(value) => setEditingComment({ ...editingComment, content: value })}
                          autoSize={{ minRows: 2, maxRows: 8 }}
                        />
                        <div className='flex gap-6px'>
                          <Button
                            type='primary'
                            size='mini'
                            icon={<Check size={13} />}
                            onClick={() => void saveComment()}
                          >
                            {t('projects.task.saveComment')}
                          </Button>
                          <Button size='mini' onClick={() => setEditingComment(null)}>
                            {t('projects.task.cancel')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className='prose prose-sm max-w-none text-12px text-t-primary'>
                        <MarkdownView>{item.content}</MarkdownView>
                      </div>
                    )}
                  </div>
                ))}
                <div className='flex flex-col gap-6px'>
                  <Input.TextArea
                    value={comment}
                    onChange={setComment}
                    autoSize={{ minRows: 2, maxRows: 6 }}
                    placeholder={t('projects.task.commentPlaceholder')}
                  />
                  <Button
                    type='primary'
                    size='small'
                    icon={<MessageOne size={14} />}
                    disabled={forbidden}
                    onClick={() => void addComment()}
                  >
                    {t('projects.task.addComment')}
                  </Button>
                </div>
              </div>
            </Tabs.TabPane>
            <Tabs.TabPane
              key='activity'
              title={
                <span className='inline-flex items-center gap-4px'>
                  <History size={14} /> {t('projects.task.activity')}
                </span>
              }
            >
              <div className='space-y-8px'>
                {activity.length === 0 && <Empty description={t('projects.task.noActivity')} />}
                {activity.map((item) => (
                  <div key={item.id} className='flex gap-8px text-12px'>
                    <span className='mt-5px h-4px w-4px shrink-0 rounded-full bg-[var(--color-primary-6)]' />
                    <div className='min-w-0 flex-1'>
                      <div className='text-t-primary'>{item.content || item.type}</div>
                      <div className='text-10px text-t-tertiary'>
                        {(item.externalUserName || item.userName || item.userId || '') +
                          ' · ' +
                          formatDateTime(item.createdAt, i18n.language)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Tabs.TabPane>
            <Tabs.TabPane
              key='labels'
              title={
                <span className='inline-flex items-center gap-4px'>
                  <Tag size='small'>{labels.length}</Tag> {t('projects.task.labels')}
                </span>
              }
            >
              <div className='space-y-10px'>
                <div className='flex flex-wrap gap-6px'>
                  {labels.length === 0 && <Empty description={t('projects.task.noLabels')} />}
                  {labels.map((label) => (
                    <Tag
                      key={label.id}
                      closable
                      onClose={() => void detachLabel(label)}
                      style={{ backgroundColor: `${label.color}22`, color: label.color }}
                    >
                      {label.name}
                    </Tag>
                  ))}
                </div>
                {teamLabels.labels.some((label) => !labels.some((attached) => attached.id === label.id)) && (
                  <div>
                    <div className='mb-4px text-11px text-t-secondary'>{t('projects.task.addLabel')}</div>
                    <div className='flex flex-wrap gap-6px'>
                      {teamLabels.labels
                        .filter((label) => !labels.some((attached) => attached.id === label.id))
                        .map((label) => (
                          <Tag
                            key={label.id}
                            className='cursor-pointer'
                            onClick={() => void attachLabel(label)}
                            style={{
                              border: `1px dashed ${label.color}`,
                              color: label.color,
                              backgroundColor: 'transparent',
                            }}
                          >
                            + {label.name}
                          </Tag>
                        ))}
                    </div>
                  </div>
                )}
                <div className='flex flex-wrap items-center gap-6px'>
                  <Input
                    size='small'
                    value={labelDraft.name}
                    onChange={(value) => setLabelDraft({ ...labelDraft, name: value })}
                    placeholder={t('projects.task.labelName')}
                    className='w-160px'
                  />
                  <ColorPicker
                    size='small'
                    mode='single'
                    value={labelDraft.color}
                    onChange={(value) =>
                      setLabelDraft({
                        ...labelDraft,
                        color: typeof value === 'string' ? value : labelDraft.color,
                      })
                    }
                  />
                  <Button
                    size='small'
                    icon={<Plus size={13} />}
                    disabled={forbidden}
                    onClick={() => void createLabel()}
                  >
                    {t('projects.task.addLabel')}
                  </Button>
                </div>
              </div>
            </Tabs.TabPane>
            <Tabs.TabPane
              key='time'
              title={
                <span className='inline-flex items-center gap-4px'>
                  <History size={14} /> {t('projects.task.timeEntries')}
                </span>
              }
            >
              <div className='space-y-8px'>
                {timeEntries.length === 0 && <Empty description={t('projects.task.noTimeEntries')} />}
                {timeEntries.map((entry) => (
                  <div key={entry.id} className='rounded-6px bg-[var(--color-fill-1)] px-8px py-5px text-11px'>
                    {editingTime?.id === entry.id ? (
                      <div className='flex flex-col gap-6px'>
                        <div className='grid grid-cols-2 gap-6px'>
                          <Input
                            size='small'
                            type='datetime-local'
                            value={editingTime.start}
                            onChange={(value) => setEditingTime({ ...editingTime, start: value })}
                          />
                          <Input
                            size='small'
                            type='datetime-local'
                            value={editingTime.end}
                            onChange={(value) => setEditingTime({ ...editingTime, end: value })}
                          />
                        </div>
                        <Input
                          size='small'
                          value={editingTime.description}
                          onChange={(value) => setEditingTime({ ...editingTime, description: value })}
                          placeholder={t('projects.time.description')}
                        />
                        <div className='flex gap-6px'>
                          <Button
                            type='primary'
                            size='mini'
                            icon={<Check size={13} />}
                            onClick={() => void saveTimeEntry()}
                          >
                            {t('projects.time.save')}
                          </Button>
                          <Button size='mini' onClick={() => setEditingTime(null)}>
                            {t('projects.task.cancel')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className='flex items-center gap-8px'>
                        <span className='text-t-primary'>
                          {formatDateTime(entry.startTime, i18n.language)} →{' '}
                          {entry.endTime ? formatDateTime(entry.endTime, i18n.language) : t('projects.time.running')}
                        </span>
                        <div className='flex-1' />
                        {entry.description && (
                          <span className='max-w-140px truncate text-t-secondary'>{entry.description}</span>
                        )}
                        {!entry.endTime && (
                          <Button
                            type='text'
                            size='mini'
                            icon={<Check size={13} />}
                            aria-label={t('projects.time.stop')}
                            onClick={() => void stopTimeEntry(entry)}
                          />
                        )}
                        <Button
                          type='text'
                          size='mini'
                          icon={<Edit size={13} />}
                          aria-label={t('projects.time.edit')}
                          onClick={() => startEditingTime(entry)}
                        />
                        <Button
                          type='text'
                          size='mini'
                          icon={<Delete size={13} />}
                          aria-label={t('projects.time.delete')}
                          onClick={() => void deleteTimeEntry(entry.id)}
                        />
                      </div>
                    )}
                  </div>
                ))}
                <div className='mt-8px grid grid-cols-2 gap-6px'>
                  <Input
                    size='small'
                    type='datetime-local'
                    value={timeDraft.start}
                    onChange={(value) => setTimeDraft({ ...timeDraft, start: value })}
                  />
                  <Input
                    size='small'
                    type='datetime-local'
                    value={timeDraft.end}
                    onChange={(value) => setTimeDraft({ ...timeDraft, end: value })}
                  />
                  <Input
                    size='small'
                    className='col-span-2'
                    value={timeDraft.description}
                    onChange={(value) => setTimeDraft({ ...timeDraft, description: value })}
                    placeholder={t('projects.time.description')}
                  />
                  <Button
                    size='small'
                    icon={<Plus size={13} />}
                    disabled={forbidden}
                    onClick={() => void addTimeEntry()}
                  >
                    {t('projects.time.add')}
                  </Button>
                </div>
              </div>
            </Tabs.TabPane>
          </Tabs>
        </div>
      )}

      <div className='flex items-center justify-end gap-8px border-t border-solid border-[var(--color-border-2)] px-16px py-10px'>
        <Button onClick={close}>{t('projects.task.cancel')}</Button>
        <Button
          type='primary'
          icon={<Check size={14} />}
          loading={saving}
          disabled={!dirty || forbidden}
          onClick={() => void save()}
        >
          {t('projects.task.save')}
        </Button>
      </div>
    </div>
  );
};

export default TaskDetailPanel;
