/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoPriority, KaneoTask } from '@/common/types/kaneoProjects';

export const PRIORITIES: KaneoPriority[] = ['no-priority', 'low', 'medium', 'high', 'urgent'];

export const priorityColor = (priority?: string | null): string => {
  switch (priority) {
    case 'urgent':
      return 'rgb(var(--danger-6))';
    case 'high':
      return 'rgb(var(--orange-6))';
    case 'medium':
      return 'rgb(var(--gold-6))';
    case 'low':
      return 'rgb(var(--green-6))';
    default:
      return 'rgb(var(--gray-5))';
  }
};

export const priorityTranslationKey = (priority?: string | null): string =>
  `projects.priority.${(priority || 'no-priority').replace(/-/g, '_')}`;

/**
 * Final delivery gates where a task can be handed to a person when no roster
 * agent owns its role: `ready-for-release` (devops) and `in-acceptance`
 * (artifact owner). Earlier gates (`in-review`, `in-testing`) stay with agents.
 */
export const isHumanHandoffStage = (status?: string | null): boolean =>
  status === 'ready-for-release' || status === 'in-acceptance';

export const taskDisplayKey = (task: KaneoTask | undefined, projectSlug?: string | null): string => {
  if (!task) return '';
  if (task.number == null) return '';
  return `${(projectSlug || task.projectId || '').toUpperCase()}-${task.number}`;
};

export const findTaskInBoard = (
  board: { columns: { tasks: KaneoTask[] }[] } | undefined,
  taskId?: string | null
): KaneoTask | undefined => {
  if (!board || !taskId) return undefined;
  for (const column of board.columns) {
    const found = column.tasks.find((task) => task.id === taskId);
    if (found) return found;
  }
  return undefined;
};

export const moveTaskInBoard = <T extends { columns: { slug: string; tasks: KaneoTask[] }[] }>(
  board: T,
  taskId: string,
  status: string
): T => {
  let moved: KaneoTask | undefined;
  const columns = board.columns.map((column) => ({
    ...column,
    tasks: column.tasks.filter((task) => {
      if (task.id === taskId) {
        moved = { ...task, status };
        return false;
      }
      return true;
    }),
  }));
  if (!moved) return board;
  return {
    ...board,
    columns: columns.map((column) =>
      column.slug === status ? { ...column, tasks: [moved!, ...column.tasks] } : column
    ),
  };
};
