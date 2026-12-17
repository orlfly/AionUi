/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Empty, Message, Select, Spin } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import type { TTeam } from '@/common/types/team/teamTypes';
import type { KaneoAssignmentHealthWindow } from '@/common/types/kaneoProjects';
import type { ITeamSlotWork } from '@/common/types/team/teamTypes';
import type {
  KaneoBoard,
  KaneoMember,
  KaneoProject,
  KaneoTask,
  KaneoTaskFilters,
  KaneoTeamAgent,
} from '@/common/types/kaneoProjects';
import { ipcBridge } from '@/common';
import { kaneoErrorMessage, kaneoProjectApi } from '@renderer/services/kaneoProject';
import { getTeamProjectSelection, setTeamProjectSelection } from '@renderer/services/kaneo/kaneoTeamProject';
import { useProjectBoard } from '@renderer/pages/projects/hooks/useProjectBoard';
import { useKaneoRealtime } from '@renderer/pages/projects/hooks/useKaneoRealtime';
import { useKaneoTeamLabels } from '@renderer/pages/projects/hooks/useKaneoProjects';
import BoardView from '@renderer/pages/projects/components/BoardView';
import FilterBar from '@renderer/pages/projects/components/FilterBar';
import TaskDetailPanel from '@renderer/pages/projects/components/TaskDetailPanel';
import NewTaskDialog, { type NewTaskValues } from '@renderer/pages/projects/components/NewTaskDialog';
import { DEFAULT_ASSIGNMENT_HEALTH_WINDOW } from '@renderer/pages/projects/hooks/useAssignmentHealth';
import AssignmentHealthStrip from './AssignmentHealthStrip';
import { isHumanHandoffStage, moveTaskInBoard } from '@renderer/pages/projects/utils/tasks';
import { toKaneoDate } from '@renderer/pages/projects/utils/dates';
import {
  EMPTY_TASK_FILTERS,
  buildBoardQuery,
  loadTaskFilters,
  saveTaskFilters,
} from '@renderer/pages/projects/utils/filters';

type Props = {
  team: TTeam;
  /** Slot work of this client, used to mark tasks whose assignee is paused. */
  slotWorkBySlot?: Record<string, ITeamSlotWork>;
};

function rosterToMember(agent: KaneoTeamAgent): KaneoMember {
  return {
    id: agent.id,
    name: agent.name,
    ownerName: agent.ownerName,
    isMine: agent.isMine,
    localAssistantId: agent.localAssistantId,
    role: agent.role ?? undefined,
    joinedAt: agent.joinedAt,
  };
}

function assigneeLabel(agent: KaneoTeamAgent | undefined): string | undefined {
  if (!agent) return undefined;
  return agent.isMine ? agent.name : `${agent.name} · ${agent.ownerName}`;
}

/** Shared Kaneo project board for a team runtime. */
const TeamBoardPanel: React.FC<Props> = ({ team, slotWorkBySlot }) => {
  const { t } = useTranslation();
  // The team's projects are resolved from Kaneo by reverse lookup; the chosen
  // board is a local view preference, not a team field.
  const [projectId, setProjectId] = useState<string | undefined>(() => getTeamProjectSelection(team.id));
  const [filters, setFilters] = useState<KaneoTaskFilters>(() => loadTaskFilters(getTeamProjectSelection(team.id)));
  const [selectedTaskId, setSelectedTaskId] = useState<string>();
  const [newTaskVisible, setNewTaskVisible] = useState(false);
  const [newTaskStatus, setNewTaskStatus] = useState<string>();
  const [newTaskDueDate, setNewTaskDueDate] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [optimisticBoard, setOptimisticBoard] = useState<KaneoBoard | null>(null);
  const [boardNotice, setBoardNotice] = useState(false);
  const [healthWindow, setHealthWindow] = useState<KaneoAssignmentHealthWindow>(DEFAULT_ASSIGNMENT_HEALTH_WINDOW);
  const [healthToken, setHealthToken] = useState(0);
  const previousBoardRef = useRef<KaneoBoard | undefined>(undefined);

  const projects = useSWR(team.id ? `kaneo/team-projects/${team.id}` : null, () =>
    kaneoProjectApi.projects.invoke({ teamId: team.id })
  );
  const roster = useSWR(team.id ? `kaneo/team-agents/${team.id}` : null, () =>
    kaneoProjectApi.teamAgents.invoke({ teamId: team.id }).catch((): KaneoTeamAgent[] => [])
  );

  useEffect(() => {
    setFilters(loadTaskFilters(projectId));
  }, [projectId]);

  const projectList = projects.data?.projects ?? [];
  const rosterAgents = roster.data ?? [];
  const members = useMemo(() => rosterAgents.map(rosterToMember), [rosterAgents]);
  const memberByAgent = useMemo(() => new Map(rosterAgents.map((agent) => [agent.id, agent])), [rosterAgents]);
  const rosterRoles = useMemo(
    () => new Set(rosterAgents.map((agent) => agent.role).filter((role): role is string => Boolean(role))),
    [rosterAgents]
  );

  // A paused member's claim is parked, so its assigned tasks are labelled with
  // the reason instead of looking like ordinary queue delay.
  const pausedAssignees = useMemo(() => {
    const paused = new Map<string, string>();
    if (!slotWorkBySlot) return paused;
    const pausedByAssistantId = new Map<string, string>();
    for (const work of Object.values(slotWorkBySlot)) {
      if (work.state !== 'paused') continue;
      const reason = work.paused_reason ?? 'paused';
      const assistant = team.assistants?.find((candidate) => candidate.slot_id === work.slot_id);
      if (assistant?.assistant_id) pausedByAssistantId.set(assistant.assistant_id, reason);
    }
    for (const agent of rosterAgents) {
      const assistantId = agent.localAssistantId;
      if (!assistantId) continue;
      const reason = pausedByAssistantId.get(assistantId);
      if (reason) paused.set(agent.id, reason);
    }
    return paused;
  }, [rosterAgents, slotWorkBySlot, team.assistants]);

  const selectProject = (nextProjectId: string) => {
    if (!nextProjectId || nextProjectId === projectId) return;
    setProjectId(nextProjectId);
    void setTeamProjectSelection(team.id, nextProjectId);
  };

  // One project selects itself; several projects require an explicit choice; no
  // project keeps local chat available and the board disabled. A remembered
  // project that the team no longer owns is dropped instead of erroring.
  useEffect(() => {
    if (!projects.data) return;
    if (projectId && projectList.some((project) => project.id === projectId)) return;
    const candidate =
      projectList.find((project) => project.id === getTeamProjectSelection(team.id))?.id ??
      (projectList.length === 1 ? projectList[0]?.id : undefined);
    if (candidate === projectId) return;
    setProjectId(candidate);
    if (candidate) void setTeamProjectSelection(team.id, candidate);
  }, [projectId, projects.data, projectList, team.id]);

  const boardQuery = useMemo(() => buildBoardQuery(filters), [filters]);
  const { board, loading, error, refresh } = useProjectBoard(projectId, boardQuery);
  const labels = useKaneoTeamLabels(projectId ? team.id : undefined);
  const realtime = useKaneoRealtime(Boolean(projectId), () => {
    void refresh();
    void ipcBridge.team.boardKick.invoke({ teamId: team.id, projectId: projectId ?? undefined }).catch(() => {});
  });

  const displayBoard = useMemo(() => {
    const source = optimisticBoard ?? board;
    if (!source) return undefined;
    return {
      ...source,
      columns: source.columns.map((column) => ({
        ...column,
        tasks: column.tasks.map((task: KaneoTask) => {
          const label = assigneeLabel(task.assigneeId ? memberByAgent.get(task.assigneeId) : undefined);
          return label ? { ...task, assigneeName: label } : task;
        }),
      })),
    };
  }, [board, memberByAgent, optimisticBoard]);

  const missingRoleTasks = useMemo(() => {
    if (!displayBoard) return [];
    return displayBoard.columns
      .flatMap((column) => column.tasks)
      .filter(
        (task) =>
          isHumanHandoffStage(task.status) &&
          Boolean(task.requiredRole) &&
          task.requiredRole !== 'human' &&
          !rosterRoles.has(task.requiredRole!)
      );
  }, [displayBoard, rosterRoles]);
  const missingRoles = useMemo(
    () => [...new Set(missingRoleTasks.map((task) => task.requiredRole!))],
    [missingRoleTasks]
  );

  const handToHuman = async (taskId: string) => {
    try {
      await kaneoProjectApi.updateTask.invoke({ taskId, requiredRole: 'human' });
      await refresh();
      refreshAfterChange();
      Message.success(t('team.board.handToHumanDone', { defaultValue: 'Task handed to a human' }));
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    }
  };

  useEffect(() => {
    if (selectedTaskId && previousBoardRef.current && previousBoardRef.current !== board) {
      // Refreshes never remount the detail panel, so the user's draft is kept.
      setBoardNotice(true);
    }
    previousBoardRef.current = board;
  }, [board, selectedTaskId]);

  const updateFilters = (next: KaneoTaskFilters) => {
    setFilters(next);
    if (projectId) saveTaskFilters(projectId, next);
  };

  const refreshAfterChange = () => {
    void refresh();
    setHealthToken((token) => token + 1);
    void ipcBridge.team.boardKick.invoke({ teamId: team.id, projectId: projectId ?? undefined }).catch(() => {});
  };

  const moveTask = async (id: string, status: string) => {
    if (!displayBoard) return;
    setOptimisticBoard(moveTaskInBoard(displayBoard, id, status));
    try {
      await kaneoProjectApi.moveTask.invoke({ taskId: id, status });
      await refresh();
      setOptimisticBoard(null);
      refreshAfterChange();
    } catch (err) {
      setOptimisticBoard(null);
      Message.error(kaneoErrorMessage(err));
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
      refreshAfterChange();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (projects.isLoading && !projects.data) {
    return (
      <div className='flex h-full items-center justify-center'>
        <Spin />
      </div>
    );
  }

  if (projects.error) {
    return (
      <div className='flex h-full items-center justify-center p-24px'>
        <Alert
          type='error'
          content={kaneoErrorMessage(projects.error)}
          action={
            <Button size='small' onClick={() => void projects.mutate()}>
              {t('team.board.retry', { defaultValue: 'Retry' })}
            </Button>
          }
        />
      </div>
    );
  }

  if (!projectId) {
    return (
      <div className='flex h-full flex-col items-center justify-center gap-12px p-24px'>
        <Empty
          description={
            projectList.length > 1
              ? t('team.board.selectProjectHint', {
                  defaultValue:
                    'This team has several Kaneo projects. Choose the board this runtime should collaborate on.',
                })
              : t('team.board.noProject', {
                  defaultValue:
                    'This team has no Kaneo project yet. Local chat stays available; the board starts after a project is created.',
                })
          }
        />
        {projectList.length > 1 && (
          <Select
            data-testid='team-board-project-select'
            placeholder={t('team.board.selectProject', { defaultValue: 'Select a project' })}
            style={{ width: 320 }}
            onChange={(value) => selectProject(String(value))}
            options={projectList.map((project: KaneoProject) => ({ label: project.name, value: project.id }))}
          />
        )}
      </div>
    );
  }

  if (error && !displayBoard) {
    return (
      <div className='flex h-full items-center justify-center p-24px'>
        <Alert
          type='error'
          content={kaneoErrorMessage(error)}
          action={
            <Button size='small' onClick={() => void refresh()}>
              {t('team.board.retry', { defaultValue: 'Retry' })}
            </Button>
          }
        />
      </div>
    );
  }

  if (!displayBoard) {
    return (
      <div className='flex h-full items-center justify-center'>
        <Spin />
      </div>
    );
  }

  return (
    <div className='flex h-full min-h-0 flex-col' data-testid='team-board-panel'>
      <AssignmentHealthStrip
        projectId={projectId}
        window={healthWindow}
        onWindowChange={setHealthWindow}
        refreshToken={healthToken}
      />
      {missingRoleTasks.length > 0 && (
        <Alert
          type='warning'
          data-testid='team-board-missing-roles'
          content={
            <div className='flex flex-wrap items-center gap-6px'>
              <span>
                {t('team.board.missingRoles', {
                  defaultValue: 'No online assistant covers these required roles: {{roles}}',
                  roles: missingRoles.map((role) => t(`team.role.${role}`, { defaultValue: role })).join(', '),
                })}
              </span>
              {missingRoleTasks.map((task) => (
                <Button key={task.id} size='mini' onClick={() => void handToHuman(task.id)}>
                  {t('team.board.handToHuman', {
                    defaultValue: 'Hand “{{title}}” to a human',
                    title: task.title,
                  })}
                </Button>
              ))}
            </div>
          }
        />
      )}
      {realtime.degraded && (
        <Alert
          type='warning'
          content={t('team.board.degraded', {
            defaultValue: 'Realtime updates are degraded. The board refreshes on its normal interval.',
          })}
        />
      )}
      {boardNotice && selectedTaskId && (
        <Alert
          type='info'
          closable
          onClose={() => setBoardNotice(false)}
          content={t('team.board.conflict', {
            defaultValue: 'The board changed while you were editing. Your unsaved task text is kept.',
          })}
        />
      )}
      {projectList.length > 1 && (
        <div className='flex items-center gap-8px px-12px py-8px'>
          <span className='text-12px text-t-tertiary'>
            {t('team.board.projectLabel', { defaultValue: 'Project board' })}
          </span>
          <Select
            data-testid='team-board-project-select'
            value={projectId}
            style={{ width: 260 }}
            onChange={(value) => selectProject(String(value))}
            options={projectList.map((project: KaneoProject) => ({ label: project.name, value: project.id }))}
          />
        </div>
      )}
      <FilterBar
        filters={filters}
        columns={displayBoard.columns}
        members={members}
        labels={labels.labels}
        onChange={updateFilters}
        onClear={() => updateFilters({ ...EMPTY_TASK_FILTERS })}
      />
      <div className='flex min-h-0 flex-1'>
        <div className='min-w-0 flex-1'>
          <BoardView
            board={displayBoard}
            loading={loading}
            onOpenTask={setSelectedTaskId}
            onMoveTask={moveTask}
            onHandToHuman={(taskId) => void handToHuman(taskId)}
            pausedAssignees={pausedAssignees}
            onAddTask={(status) => {
              setNewTaskStatus(status);
              setNewTaskDueDate(undefined);
              setNewTaskVisible(true);
            }}
          />
        </div>
        {selectedTaskId && (
          <TaskDetailPanel
            taskId={selectedTaskId}
            board={displayBoard}
            members={members}
            onClose={() => setSelectedTaskId(undefined)}
            onChanged={refreshAfterChange}
          />
        )}
      </div>
      <NewTaskDialog
        visible={newTaskVisible}
        board={displayBoard}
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

export default TeamBoardPanel;
