/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Empty, Message, Radio, Spin, Tag as ArcoTag, Tooltip } from '@arco-design/web-react';
import { ArrowLeft, Plus, Refresh, SettingTwo, Tag } from '@icon-park/react';
import type { KaneoBoard, KaneoBulkTaskInput, KaneoTaskFilters } from '@/common/types/kaneoProjects';
import { kaneoErrorMessage, kaneoProjectApi } from '@renderer/services/kaneoProject';
import { ipcBridge } from '@/common';
import { useLayoutContext } from '@renderer/hooks/context/LayoutContext';
import { useProjectBoard } from './hooks/useProjectBoard';
import { useKaneoMembers, useKaneoTeamLabels } from './hooks/useKaneoProjects';
import { useKaneoRealtime } from './hooks/useKaneoRealtime';
import BoardView from './components/BoardView';
import ListView from './components/ListView';
import CalendarView from './components/CalendarView';
import TimelineView from './components/TimelineView';
import FilterBar from './components/FilterBar';
import NotificationBell from './components/NotificationBell';
import LabelManagerDrawer from './components/LabelManagerDrawer';
import TaskDetailPanel from './components/TaskDetailPanel';
import NewTaskDialog, { type NewTaskValues } from './components/NewTaskDialog';
import { moveTaskInBoard } from './utils/tasks';
import { toDateInputValue, toKaneoDate } from './utils/dates';
import { EMPTY_TASK_FILTERS, buildBoardQuery, filterTasks, loadTaskFilters, saveTaskFilters } from './utils/filters';

type ViewMode = 'board' | 'list' | 'calendar' | 'timeline';

const VIEWS = new Set<ViewMode>(['board', 'list', 'calendar', 'timeline']);

const ProjectWorkspacePage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const layout = useLayoutContext();
  const isMobile = layout?.isMobile ?? false;
  const { projectId, taskId } = useParams<{ projectId: string; taskId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawView = searchParams.get('view') as ViewMode | null;
  const storedView =
    typeof localStorage === 'undefined'
      ? null
      : (localStorage.getItem(`kaneo.projects.view.${projectId}`) as ViewMode | null);
  const view: ViewMode =
    rawView && VIEWS.has(rawView) ? rawView : storedView && VIEWS.has(storedView) ? storedView : 'board';
  const [filters, setFilters] = useState<KaneoTaskFilters>(() => loadTaskFilters(projectId));
  const [newTaskDueDate, setNewTaskDueDate] = useState<string | undefined>(undefined);
  const boardQuery = useMemo(() => buildBoardQuery(filters), [filters]);
  const { board, loading, error, refresh } = useProjectBoard(projectId, boardQuery);
  const { members } = useKaneoMembers(board?.project.teamId);
  const teamLabels = useKaneoTeamLabels(board?.project.teamId);
  const realtime = useKaneoRealtime(Boolean(projectId), () => {
    void refresh();
    // The project watch must poll now: another client may have assigned work to
    // this project's assistant.
    void ipcBridge.team.boardKick.invoke({ projectId: projectId ?? undefined }).catch(() => {});
  });
  const [newTaskVisible, setNewTaskVisible] = useState(false);
  const [newTaskStatus, setNewTaskStatus] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [labelsVisible, setLabelsVisible] = useState(false);

  useEffect(() => {
    setFilters(loadTaskFilters(projectId));
  }, [projectId]);

  const updateFilters = (next: KaneoTaskFilters) => {
    setFilters(next);
    saveTaskFilters(projectId, next);
  };

  const clearFilters = () => updateFilters({ ...EMPTY_TASK_FILTERS });

  const setView = (next: ViewMode) => {
    const params = new URLSearchParams(searchParams);
    params.set('view', next);
    setSearchParams(params, { replace: true });
    localStorage.setItem(`kaneo.projects.view.${projectId}`, next);
  };

  const openTask = (id: string) => {
    navigate(`/projects/${projectId}/tasks/${id}?view=${view}`);
  };

  const closeTask = () => {
    navigate(`/projects/${projectId}?view=${view}`);
  };

  const moveTask = async (id: string, status: string) => {
    if (!board) return;
    const previous = board;
    const optimistic = moveTaskInBoard(board, id, status);
    // SWR cache is updated through the hook's mutate function indirectly by
    // revalidating after the request. The optimistic paint is applied by the
    // local component state below.
    setOptimisticBoard(optimistic);
    try {
      await kaneoProjectApi.moveTask.invoke({ taskId: id, status });
      await refresh();
      setOptimisticBoard(null);
    } catch (err) {
      setOptimisticBoard(null);
      Message.error(kaneoErrorMessage(err));
      await refresh();
      void previous;
    }
  };

  const updateTaskInline = async (
    id: string,
    patch: { status?: string; priority?: string; userId?: string | null }
  ) => {
    try {
      await kaneoProjectApi.updateTask.invoke({ taskId: id, ...patch });
      await refresh();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
      await refresh();
    }
  };

  const bulkTasks = async (input: KaneoBulkTaskInput) => {
    try {
      await kaneoProjectApi.bulkTasks.invoke(input);
      Message.success(t('projects.list.bulkDone', { count: input.taskIds.length }));
      await refresh();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
      await refresh();
    }
  };

  const createTask = async (values: NewTaskValues) => {
    if (!projectId) return;
    setSubmitting(true);
    try {
      const description = values.description?.trim();
      await kaneoProjectApi.createTask.invoke({
        projectId,
        title: values.title,
        description: description
          ? `${description}\n\n## Acceptance Criteria\n\n- [ ] Work completed as described.`
          : undefined,
        status: values.status,
        priority: values.priority,
        dueDate: toKaneoDate(values.dueDate),
        userId: values.userId,
      });
      await refresh();
      setNewTaskVisible(false);
      Message.success(t('projects.task.created'));
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const [optimisticBoard, setOptimisticBoard] = useState<KaneoBoard | null>(null);
  const filteredBoard = useMemo(() => {
    if (!board) return undefined;
    return {
      ...board,
      columns: board.columns.map((column) => ({
        ...column,
        tasks: filterTasks(column.tasks, filters, board.project.slug),
      })),
    };
  }, [board, filters]);
  const displayedBoard = optimisticBoard ?? filteredBoard;

  const refreshAfterChange = () => {
    void refresh();
  };

  if (error && !board) {
    return (
      <div className='flex size-full flex-col items-center justify-center gap-12px p-24px'>
        <Alert type='error' content={kaneoErrorMessage(error)} />
        <div className='flex gap-8px'>
          <Button onClick={() => navigate('/projects')}>{t('projects.workspace.back')}</Button>
          <Button type='primary' icon={<Refresh size={14} />} onClick={() => void refresh()}>
            {t('projects.list.retry')}
          </Button>
        </div>
      </div>
    );
  }

  if (loading && !displayedBoard) {
    return (
      <div className='flex size-full items-center justify-center'>
        <Spin size={32} />
      </div>
    );
  }

  if (!displayedBoard) {
    return (
      <div className='flex size-full items-center justify-center'>
        <Empty description={t('projects.workspace.notFound')} />
      </div>
    );
  }

  if (isMobile && taskId) {
    return (
      <TaskDetailPanel
        taskId={taskId}
        board={displayedBoard}
        members={members}
        onClose={closeTask}
        onChanged={refreshAfterChange}
      />
    );
  }

  return (
    <div className='flex size-full min-h-0 flex-col'>
      <div className='flex flex-wrap items-center gap-10px border-b border-solid border-[var(--color-border-2)] px-20px py-12px md:px-32px'>
        <Button
          type='text'
          icon={<ArrowLeft size={16} />}
          onClick={() => navigate('/projects')}
          aria-label={t('projects.workspace.back')}
        />
        <span className='flex h-30px w-30px items-center justify-center rounded-8px bg-[var(--color-fill-2)] text-16px'>
          {displayedBoard.project.icon || '📋'}
        </span>
        <div className='min-w-0'>
          <div className='truncate text-16px font-medium text-t-primary'>{displayedBoard.project.name}</div>
          <div className='text-11px text-t-secondary'>{displayedBoard.project.slug}</div>
        </div>
        <div className='flex-1' />
        <Button
          type='text'
          icon={<Tag size={15} />}
          aria-label={t('projects.task.labels')}
          onClick={() => setLabelsVisible(true)}
        />
        <NotificationBell />
        {realtime.degraded ? (
          <Tooltip content={t('projects.realtime.degradedHint')}>
            <ArcoTag size='small' color='orange'>
              {t('projects.realtime.degraded')}
            </ArcoTag>
          </Tooltip>
        ) : null}
        <Radio.Group type='button' size='small' value={view} onChange={(value) => setView(value as ViewMode)}>
          <Radio value='board'>{t('projects.view.board')}</Radio>
          <Radio value='list'>{t('projects.view.list')}</Radio>
          <Radio value='calendar'>{t('projects.view.calendar')}</Radio>
          <Radio value='timeline'>{t('projects.view.timeline')}</Radio>
        </Radio.Group>
        <Button icon={<Refresh size={14} />} onClick={() => void refresh()} loading={loading}>
          {t('projects.list.refresh')}
        </Button>
        <Button
          type='primary'
          icon={<Plus size={14} />}
          onClick={() => {
            setNewTaskStatus(displayedBoard.columns[0]?.slug);
            setNewTaskDueDate(undefined);
            setNewTaskVisible(true);
          }}
        >
          {t('projects.task.new')}
        </Button>
        <Button
          type='text'
          icon={<SettingTwo size={15} />}
          onClick={() => navigate(`/projects/${projectId}/settings`)}
          aria-label={t('projects.settings.open')}
        />
      </div>

      {displayedBoard.project.teamId && (
        <LabelManagerDrawer
          teamId={displayedBoard.project.teamId}
          board={displayedBoard}
          visible={labelsVisible}
          onClose={() => setLabelsVisible(false)}
          onChanged={refreshAfterChange}
        />
      )}

      <FilterBar
        filters={filters}
        columns={displayedBoard.columns}
        members={members}
        labels={teamLabels.labels}
        onChange={updateFilters}
        onClear={clearFilters}
      />

      <div className='flex min-h-0 flex-1'>
        <div className='min-w-0 flex-1'>
          {view === 'board' && (
            <BoardView
              board={displayedBoard}
              loading={loading}
              onOpenTask={openTask}
              onMoveTask={moveTask}
              onAddTask={(status) => {
                setNewTaskStatus(status);
                setNewTaskDueDate(undefined);
                setNewTaskVisible(true);
              }}
            />
          )}
          {view === 'list' && (
            <ListView
              board={displayedBoard}
              members={members}
              onOpenTask={openTask}
              onUpdateTask={updateTaskInline}
              onBulkTasks={bulkTasks}
            />
          )}
          {view === 'calendar' && (
            <CalendarView
              board={displayedBoard}
              onOpenTask={openTask}
              onCreateTask={(date) => {
                setNewTaskStatus(displayedBoard.columns[0]?.slug);
                setNewTaskDueDate(toDateInputValue(date.toISOString()));
                setNewTaskVisible(true);
              }}
            />
          )}
          {view === 'timeline' && <TimelineView board={displayedBoard} onOpenTask={openTask} />}
        </div>
        {taskId && !isMobile && (
          <TaskDetailPanel
            taskId={taskId}
            board={displayedBoard}
            members={members}
            onClose={closeTask}
            onChanged={refreshAfterChange}
          />
        )}
      </div>

      <NewTaskDialog
        visible={newTaskVisible}
        board={displayedBoard}
        members={members}
        initialStatus={newTaskStatus}
        initialDueDate={newTaskDueDate}
        submitting={submitting}
        onCancel={() => setNewTaskVisible(false)}
        onSubmit={createTask}
      />
    </div>
  );
};

export default ProjectWorkspacePage;
