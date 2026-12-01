/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { Avatar, Empty, Select, Table, Tag } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type { KaneoBoard, KaneoTask } from '@/common/types/kaneoProjects';
import { formatShortDate, isOverdue } from '../utils/dates';
import { PRIORITIES, priorityColor, priorityTranslationKey, taskDisplayKey } from '../utils/tasks';

type ListViewProps = {
  board: KaneoBoard;
  onOpenTask: (taskId: string) => void;
  onUpdateTask: (taskId: string, patch: { status?: string; priority?: string }) => Promise<void>;
};

const ListView: React.FC<ListViewProps> = ({ board, onOpenTask, onUpdateTask }) => {
  const { t, i18n } = useTranslation();
  const rows = useMemo(() => board.columns.flatMap((column) => column.tasks), [board.columns]);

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
      render: (_: unknown, task: KaneoTask) =>
        task.assigneeName ? (
          <span className='inline-flex items-center gap-6px'>
            <Avatar size={20} style={{ backgroundColor: 'rgb(var(--primary-6))' }}>
              {task.assigneeName.slice(0, 1).toUpperCase()}
            </Avatar>
            <span className='truncate text-12px'>{task.assigneeName}</span>
          </span>
        ) : (
          <span className='text-12px text-t-tertiary'>{t('projects.task.unassigned')}</span>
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
    <div className='h-full min-h-0 overflow-auto px-20px py-16px md:px-32px'>
      <Table
        rowKey='id'
        columns={columns}
        data={rows}
        pagination={false}
        stripe
        border={false}
        scroll={{ x: 900 }}
        onRow={(record) => ({
          onClick: () => onOpenTask(record.id),
          style: { cursor: 'pointer' },
        })}
      />
    </div>
  );
};

export default ListView;
