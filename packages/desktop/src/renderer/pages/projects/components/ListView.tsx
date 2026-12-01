/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { Avatar, Button, Empty, Message, Modal, Select, Table, Tag } from '@arco-design/web-react';
import { Delete, Export } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import type { KaneoBoard, KaneoBulkTaskInput, KaneoMember, KaneoTask } from '@/common/types/kaneoProjects';
import { formatShortDate, isOverdue } from '../utils/dates';
import { PRIORITIES, priorityColor, priorityTranslationKey, taskDisplayKey } from '../utils/tasks';
import { csvFilename, downloadCsv, tasksToCsv } from '../utils/csv';
import { usePersistentScroll } from '../hooks/usePersistentScroll';

type ListViewProps = {
  board: KaneoBoard;
  members: KaneoMember[];
  onOpenTask: (taskId: string) => void;
  onUpdateTask: (
    taskId: string,
    patch: { status?: string; priority?: string; userId?: string | null }
  ) => Promise<void>;
  onBulkTasks: (input: KaneoBulkTaskInput) => Promise<void>;
};

const ListView: React.FC<ListViewProps> = ({ board, members, onOpenTask, onUpdateTask, onBulkTasks }) => {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<string[]>([]);
  const scrollRef = usePersistentScroll(board.project.id, 'list');
  const rows = useMemo(() => board.columns.flatMap((column) => column.tasks), [board.columns]);
  const selectedRows = useMemo(() => rows.filter((task) => selected.includes(task.id)), [rows, selected]);
  const columnNames = useMemo(
    () => new Map(board.columns.map((column) => [column.slug, column.name])),
    [board.columns]
  );

  const runBulk = async (input: Omit<KaneoBulkTaskInput, 'taskIds'>) => {
    if (!selected.length) return;
    await onBulkTasks({ taskIds: selected, ...input });
    setSelected([]);
  };

  const exportTasks = () => {
    const list = selectedRows.length ? selectedRows : rows;
    const csv = tasksToCsv(list, {
      projectSlug: board.project.slug,
      locale: i18n.language,
      statusName: (slug) => columnNames.get(slug) ?? slug,
      priorityName: (priority) => t(priorityTranslationKey(priority)),
      headers: {
        key: t('projects.task.key'),
        title: t('projects.task.title'),
        status: t('projects.task.status'),
        priority: t('projects.task.priority'),
        assignee: t('projects.task.assignee'),
        startDate: t('projects.task.startDate'),
        dueDate: t('projects.task.dueDate'),
        labels: t('projects.task.labels'),
        created: t('projects.list.sortCreated'),
      },
    });
    downloadCsv(csvFilename(board.project.slug), csv);
    Message.success(t('projects.list.exported', { count: list.length }));
  };

  const confirmDelete = () => {
    Modal.confirm({
      title: t('projects.list.bulkDelete'),
      content: t('projects.list.bulkDeleteConfirm', { count: selected.length }),
      okButtonProps: { status: 'danger' },
      onOk: () => runBulk({ operation: 'delete' }),
    });
  };

  const columns = [
    {
      title: t('projects.task.title'),
      dataIndex: 'title',
      render: (_: unknown, task: KaneoTask) => (
        <button
          type='button'
          className='max-w-full truncate border-0 bg-transparent p-0 text-left text-13px text-[rgb(var(--primary-6))] hover:underline'
          onClick={() => onOpenTask(task.id)}
        >
          {task.title}
        </button>
      ),
    },
    {
      title: t('projects.task.key'),
      dataIndex: 'number',
      width: 90,
      render: (_: unknown, task: KaneoTask) => (
        <span className='text-11px text-t-tertiary'>{taskDisplayKey(task, board.project.slug)}</span>
      ),
    },
    {
      title: t('projects.task.status'),
      dataIndex: 'status',
      width: 150,
      render: (_: unknown, task: KaneoTask) => (
        <Select
          size='mini'
          value={task.status}
          onChange={(value) => void onUpdateTask(task.id, { status: value })}
          onClick={(event) => event.stopPropagation()}
        >
          {board.columns.map((column) => (
            <Select.Option key={column.slug} value={column.slug}>
              {column.name}
            </Select.Option>
          ))}
        </Select>
      ),
    },
    {
      title: t('projects.task.priority'),
      dataIndex: 'priority',
      width: 130,
      render: (_: unknown, task: KaneoTask) => (
        <Select
          size='mini'
          value={task.priority}
          onChange={(value) => void onUpdateTask(task.id, { priority: value })}
          onClick={(event) => event.stopPropagation()}
        >
          {PRIORITIES.map((priority) => (
            <Select.Option key={priority} value={priority}>
              <span className='inline-flex items-center gap-5px'>
                <span className='h-6px w-6px rounded-full' style={{ backgroundColor: priorityColor(priority) }} />
                {t(priorityTranslationKey(priority))}
              </span>
            </Select.Option>
          ))}
        </Select>
      ),
    },
    {
      title: t('projects.task.assignee'),
      dataIndex: 'assigneeName',
      width: 150,
      render: (_: unknown, task: KaneoTask) => (
        <Select
          size='mini'
          value={task.assigneeId ?? '__none__'}
          onChange={(value) => void onUpdateTask(task.id, { userId: value === '__none__' ? null : value })}
          onClick={(event) => event.stopPropagation()}
        >
          <Select.Option value='__none__'>{t('projects.task.unassigned')}</Select.Option>
          {members.map((member) => (
            <Select.Option key={member.id} value={member.id}>
              <span className='inline-flex items-center gap-6px'>
                <Avatar size={18} style={{ backgroundColor: 'rgb(var(--primary-6))' }}>
                  {member.name.slice(0, 1).toUpperCase()}
                </Avatar>
                <span className='truncate'>{member.name}</span>
              </span>
            </Select.Option>
          ))}
        </Select>
      ),
    },
    {
      title: t('projects.task.dueDate'),
      dataIndex: 'dueDate',
      width: 120,
      render: (_: unknown, task: KaneoTask) =>
        task.dueDate ? (
          <span className={isOverdue(task.dueDate) ? 'text-12px text-[rgb(var(--danger-6))]' : 'text-12px'}>
            {formatShortDate(task.dueDate, i18n.language)}
          </span>
        ) : (
          <span className='text-12px text-t-tertiary'>—</span>
        ),
    },
    {
      title: t('projects.task.labels'),
      dataIndex: 'labels',
      render: (_: unknown, task: KaneoTask) => (
        <span className='flex flex-wrap gap-4px'>
          {task.labels?.map((label) => (
            <Tag key={label.id} size='small' style={{ backgroundColor: `${label.color}22`, color: label.color }}>
              {label.name}
            </Tag>
          ))}
        </span>
      ),
    },
  ];

  if (!rows.length) {
    return (
      <div className='flex h-full items-center justify-center'>
        <Empty description={t('projects.list.empty')} />
      </div>
    );
  }

  return (
    <div className='flex h-full min-h-0 flex-col'>
      <div className='flex flex-wrap items-center gap-8px px-20px py-8px md:px-32px'>
        {selected.length > 0 ? (
          <>
            <span className='text-12px text-t-secondary'>
              {t('projects.list.selected', { count: selected.length })}
            </span>
            <Select
              size='small'
              placeholder={t('projects.list.bulkStatus')}
              value={undefined}
              onChange={(value) => void runBulk({ operation: 'updateStatus', value })}
              className='w-130px'
            >
              {board.columns.map((column) => (
                <Select.Option key={column.slug} value={column.slug}>
                  {column.name}
                </Select.Option>
              ))}
            </Select>
            <Select
              size='small'
              placeholder={t('projects.list.bulkPriority')}
              value={undefined}
              onChange={(value) => void runBulk({ operation: 'updatePriority', value })}
              className='w-130px'
            >
              {PRIORITIES.map((priority) => (
                <Select.Option key={priority} value={priority}>
                  {t(priorityTranslationKey(priority))}
                </Select.Option>
              ))}
            </Select>
            <Select
              size='small'
              placeholder={t('projects.list.bulkAssignee')}
              value={undefined}
              onChange={(value) =>
                void runBulk({ operation: 'updateAssignee', value: value === '__none__' ? null : value })
              }
              className='w-150px'
            >
              <Select.Option value='__none__'>{t('projects.task.unassigned')}</Select.Option>
              {members.map((member) => (
                <Select.Option key={member.id} value={member.id}>
                  {member.name}
                </Select.Option>
              ))}
            </Select>
            <Button size='small' status='danger' icon={<Delete size={13} />} onClick={confirmDelete}>
              {t('projects.list.bulkDelete')}
            </Button>
            <Button size='small' type='text' onClick={() => setSelected([])}>
              {t('projects.filters.clear')}
            </Button>
          </>
        ) : (
          <span className='text-12px text-t-tertiary'>{t('projects.list.selectHint')}</span>
        )}
        <div className='flex-1' />
        <Button size='small' icon={<Export size={13} />} onClick={exportTasks}>
          {t('projects.list.export')}
        </Button>
      </div>
      <div ref={scrollRef} className='min-h-0 flex-1 overflow-auto px-20px pb-16px md:px-32px'>
        <Table
          rowKey='id'
          columns={columns}
          data={rows}
          pagination={false}
          stripe
          border={false}
          scroll={{ x: 900 }}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: (keys) => setSelected(keys as string[]),
          }}
          onRow={(record) => ({
            onClick: () => onOpenTask(record.id),
            style: { cursor: 'pointer' },
          })}
        />
      </div>
    </div>
  );
};

export default ListView;
