/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { Avatar, Button, Dropdown, Empty, Menu, Spin, Tag, Tooltip } from '@arco-design/web-react';
import { More, Plus } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import type { KaneoBoard, KaneoTask } from '@/common/types/kaneoProjects';
import { formatShortDate, isDueSoon, isOverdue } from '../utils/dates';
import { isHumanHandoffStage, priorityColor, priorityTranslationKey, taskDisplayKey } from '../utils/tasks';
import { usePersistentScroll } from '../hooks/usePersistentScroll';

type BoardViewProps = {
  board: KaneoBoard;
  loading?: boolean;
  onOpenTask: (taskId: string) => void;
  onMoveTask: (taskId: string, status: string) => Promise<void>;
  onAddTask: (status: string) => void;
  /** Hand a task that no roster agent can advance to a person. */
  onHandToHuman?: (taskId: string) => void;
  /** Roster agents whose runtime is paused, mapped to the pause reason. */
  pausedAssignees?: Map<string, string>;
};

const COLUMN_PAGE_SIZE = 50;

const BoardView: React.FC<BoardViewProps> = ({
  board,
  loading,
  onOpenTask,
  onMoveTask,
  onAddTask,
  onHandToHuman,
  pausedAssignees,
}) => {
  const { t, i18n } = useTranslation();
  const [activeTask, setActiveTask] = useState<KaneoTask | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const projectSlug = board.project.slug;
  const scrollRef = usePersistentScroll(board.project.id, 'board');

  const tasksById = useMemo(() => {
    const map = new Map<string, KaneoTask>();
    for (const column of board.columns) {
      for (const task of column.tasks) map.set(task.id, task);
    }
    return map;
  }, [board.columns]);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveTask(tasksById.get(String(event.active.id)) ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveTask(null);
    const taskId = String(event.active.id);
    const status = event.over ? String(event.over.id) : '';
    const task = tasksById.get(taskId);
    if (!task || !status || task.status === status) return;
    void onMoveTask(taskId, status);
  };

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div
        ref={scrollRef}
        className='flex h-full min-h-0 gap-12px overflow-x-auto overflow-y-hidden px-20px py-16px md:px-32px'
      >
        {board.columns.map((column) => (
          <BoardColumn
            key={column.id}
            column={column}
            projectSlug={projectSlug}
            locale={i18n.language}
            columns={board.columns}
            onOpenTask={onOpenTask}
            onAddTask={() => onAddTask(column.slug)}
            onMoveTask={onMoveTask}
            onHandToHuman={onHandToHuman}
            pausedAssignees={pausedAssignees}
          />
        ))}
        {board.columns.length === 0 && (
          <div className='flex w-full items-center justify-center'>
            <Empty description={t('projects.board.empty')} />
          </div>
        )}
        {loading && (
          <div className='pointer-events-none absolute inset-0 flex items-center justify-center bg-[var(--color-bg-1)]/30'>
            <Spin />
          </div>
        )}
      </div>
      <DragOverlay dropAnimation={null}>
        {activeTask ? (
          <TaskCard
            task={activeTask}
            projectSlug={projectSlug}
            locale={i18n.language}
            columns={board.columns}
            onOpen={() => undefined}
            onMove={() => undefined}
            pausedReason={activeTask.assigneeId ? pausedAssignees?.get(activeTask.assigneeId) : undefined}
            overlay
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
};

type BoardColumnProps = {
  column: KaneoBoard['columns'][number];
  projectSlug: string;
  locale: string;
  columns: KaneoBoard['columns'];
  onOpenTask: (taskId: string) => void;
  onAddTask: () => void;
  onMoveTask: (taskId: string, status: string) => Promise<void>;
  onHandToHuman?: (taskId: string) => void;
  pausedAssignees?: Map<string, string>;
};

const BoardColumn: React.FC<BoardColumnProps> = ({
  column,
  projectSlug,
  locale,
  columns,
  onOpenTask,
  onAddTask,
  onMoveTask,
  onHandToHuman,
  pausedAssignees,
}) => {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({ id: column.slug });
  const [visibleCount, setVisibleCount] = useState(COLUMN_PAGE_SIZE);
  const visibleTasks = column.tasks.slice(0, visibleCount);
  const remaining = column.tasks.length - visibleTasks.length;

  return (
    <div className='flex h-full w-300px shrink-0 flex-col rounded-12px bg-[var(--color-fill-1)]'>
      <div className='flex items-center gap-8px px-12px py-10px'>
        <span className='text-13px font-medium text-t-primary'>{column.name}</span>
        <span className='rounded-10px bg-[var(--color-fill-3)] px-6px text-11px leading-18px text-t-secondary'>
          {column.tasks.length}
        </span>
        <div className='flex-1' />
        <Tooltip content={t('projects.board.addTask')}>
          <Button
            type='text'
            size='mini'
            icon={<Plus size={14} />}
            aria-label={t('projects.board.addTask')}
            onClick={onAddTask}
          />
        </Tooltip>
      </div>
      <div
        ref={setNodeRef}
        className={`min-h-0 flex-1 space-y-8px overflow-y-auto px-8px pb-12px transition-colors ${
          isOver ? 'bg-[var(--color-primary-light-1)]' : ''
        }`}
      >
        {visibleTasks.map((task) => (
          <DraggableTask
            key={task.id}
            task={task}
            projectSlug={projectSlug}
            locale={locale}
            columns={columns}
            onOpen={() => onOpenTask(task.id)}
            onMove={(status) => void onMoveTask(task.id, status)}
            onHandToHuman={onHandToHuman ? () => onHandToHuman(task.id) : undefined}
            pausedReason={task.assigneeId ? pausedAssignees?.get(task.assigneeId) : undefined}
          />
        ))}
        {remaining > 0 && (
          <Button size='mini' long type='text' onClick={() => setVisibleCount((count) => count + COLUMN_PAGE_SIZE)}>
            {t('projects.board.showMore', { count: Math.min(remaining, COLUMN_PAGE_SIZE) })}
          </Button>
        )}
        {isOver && <div className='h-40px rounded-8px border border-dashed border-[var(--color-primary-light-4)]' />}
        {column.tasks.length === 0 && !isOver && (
          <div className='flex h-80px items-center justify-center text-12px text-t-tertiary'>
            {t('projects.board.dropHere')}
          </div>
        )}
      </div>
    </div>
  );
};

const DraggableTask: React.FC<{
  task: KaneoTask;
  projectSlug: string;
  locale: string;
  columns: KaneoBoard['columns'];
  onOpen: () => void;
  onMove: (status: string) => void;
  onHandToHuman?: () => void;
  pausedReason?: string;
}> = ({ task, projectSlug, locale, columns, onOpen, onMove, onHandToHuman, pausedReason }) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  const style: React.CSSProperties = {
    ...(transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : {}),
    // Keep long columns cheap: the browser skips layout and paint for cards
    // outside the scrollport while preserving their estimated height.
    contentVisibility: 'auto',
    containIntrinsicSize: '120px',
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={isDragging ? 'opacity-40' : ''}
      {...attributes}
      {...listeners}
      onClick={(event) => {
        if (isDragging) return;
        event.stopPropagation();
        onOpen();
      }}
    >
      <TaskCard
        task={task}
        projectSlug={projectSlug}
        locale={locale}
        columns={columns}
        onOpen={onOpen}
        onMove={onMove}
        onHandToHuman={onHandToHuman}
        pausedReason={pausedReason}
      />
    </div>
  );
};

const TaskCard: React.FC<{
  task: KaneoTask;
  projectSlug: string;
  locale: string;
  columns: KaneoBoard['columns'];
  onOpen: () => void;
  onMove: (status: string) => void;
  onHandToHuman?: () => void;
  pausedReason?: string;
  overlay?: boolean;
}> = ({ task, projectSlug, locale, columns, onOpen, onMove, onHandToHuman, pausedReason, overlay }) => {
  const { t } = useTranslation();
  const overdue = isOverdue(task.dueDate);
  const dueSoon = !overdue && isDueSoon(task.dueDate);
  const otherColumns = columns.filter((column) => column.slug !== task.status);
  return (
    <div
      className={`cursor-grab rounded-10px border border-solid border-[var(--color-border-2)] bg-[var(--color-bg-2)] p-10px shadow-sm transition-shadow hover:shadow-md ${
        overlay ? 'rotate-1 shadow-lg' : ''
      }`}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      role='button'
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onOpen();
      }}
    >
      <div className='mb-6px flex items-center gap-6px'>
        <span className='h-6px w-6px shrink-0 rounded-full' style={{ backgroundColor: priorityColor(task.priority) }} />
        <span className='text-11px font-medium text-t-tertiary'>{taskDisplayKey(task, projectSlug)}</span>
        <div className='flex-1' />
        {task.labels?.slice(0, 2).map((label) => (
          <Tag key={label.id} size='small' style={{ backgroundColor: `${label.color}22`, color: label.color }}>
            {label.name}
          </Tag>
        ))}
      </div>
      <div className='line-clamp-3 text-13px leading-19px text-t-primary'>{task.title}</div>
      <div className='mt-8px flex items-center gap-6px'>
        <span
          className='rounded-4px px-5px py-1px text-10px leading-14px'
          style={{ backgroundColor: `${priorityColor(task.priority)}22`, color: priorityColor(task.priority) }}
        >
          {t(priorityTranslationKey(task.priority))}
        </span>
        {task.dueDate && (
          <span
            className={`text-11px ${
              overdue ? 'text-[rgb(var(--danger-6))]' : dueSoon ? 'text-[rgb(var(--orange-6))]' : 'text-t-tertiary'
            }`}
          >
            {formatShortDate(task.dueDate, locale)}
          </span>
        )}
        {task.handoffRequired && isHumanHandoffStage(task.status) && (
          <Tooltip content={t('team.board.handoffBadge', { defaultValue: 'No roster agent can finish this stage' })}>
            <Tag
              size='small'
              color='orange'
              data-testid={`task-handoff-${task.id}`}
              className='cursor-pointer'
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onHandToHuman?.();
              }}
            >
              {t('team.board.handoffAction', { defaultValue: 'Hand to a person' })}
            </Tag>
          </Tooltip>
        )}
        {pausedReason && (
          <Tooltip
            content={t('team.board.memberPaused', {
              defaultValue: 'The assigned agent is paused: {{reason}}',
              reason: pausedReason,
            })}
          >
            <Tag size='small' color='gray' data-testid={`task-paused-assignee-${task.id}`}>
              {t('team.board.memberPausedShort', { defaultValue: 'paused' })}
            </Tag>
          </Tooltip>
        )}
        <div className='flex-1' />
        {!overlay && otherColumns.length > 0 && (
          <div onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
            <Dropdown
              trigger='click'
              position='br'
              droplist={
                <Menu onClickMenuItem={(key) => onMove(key)}>
                  <Menu.Item key='__label__' disabled>
                    {t('projects.board.moveTo')}
                  </Menu.Item>
                  {otherColumns.map((column) => (
                    <Menu.Item key={column.slug}>{column.name}</Menu.Item>
                  ))}
                </Menu>
              }
            >
              <Button
                type='text'
                size='mini'
                icon={<More size={13} />}
                aria-label={t('projects.board.moveTask')}
                title={t('projects.board.moveTask')}
              />
            </Dropdown>
          </div>
        )}
        {task.assigneeName && (
          <Tooltip content={task.assigneeName}>
            <Avatar size={20} style={{ backgroundColor: 'rgb(var(--primary-6))' }}>
              {task.assigneeName.slice(0, 1).toUpperCase()}
            </Avatar>
          </Tooltip>
        )}
      </div>
    </div>
  );
};

export default BoardView;
