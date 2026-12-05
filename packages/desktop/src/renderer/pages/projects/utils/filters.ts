/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoTask, KaneoTaskFilters } from '@/common/types/kaneoProjects';
import { addDays, isOverdue, parseKaneoDate, startOfDay } from './dates';
import { taskDisplayKey } from './tasks';

export const EMPTY_TASK_FILTERS: KaneoTaskFilters = {
  search: '',
  status: '',
  priority: '',
  assigneeId: '',
  labelId: '',
  due: 'any',
  sortBy: 'position',
  sortOrder: 'asc',
};

const STORAGE_PREFIX = 'kaneo.projects.filters.';

const isDueFilter = (value: unknown): value is KaneoTaskFilters['due'] =>
  value === 'any' || value === 'overdue' || value === 'week' || value === 'month';

/** Read persisted filters for a project, falling back to empty filters. */
export const loadTaskFilters = (projectId?: string | null): KaneoTaskFilters => {
  if (!projectId || typeof localStorage === 'undefined') return EMPTY_TASK_FILTERS;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
    if (!raw) return EMPTY_TASK_FILTERS;
    const parsed = JSON.parse(raw) as Partial<KaneoTaskFilters>;
    return {
      ...EMPTY_TASK_FILTERS,
      ...parsed,
      due: isDueFilter(parsed.due) ? parsed.due : 'any',
    };
  } catch {
    return EMPTY_TASK_FILTERS;
  }
};

export const saveTaskFilters = (projectId: string | null | undefined, filters: KaneoTaskFilters): void => {
  if (!projectId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${projectId}`, JSON.stringify(filters));
  } catch {
    // Storage may be unavailable or full; filters still work for this session.
  }
};

/** Filters that hide or reorder tasks, excluding the text search. */
export const activeFilterCount = (filters: KaneoTaskFilters): number => {
  let count = 0;
  if (filters.status) count += 1;
  if (filters.priority) count += 1;
  if (filters.assigneeId) count += 1;
  if (filters.labelId) count += 1;
  if (filters.due !== 'any') count += 1;
  return count;
};

/** Translate filters into Kaneo board query parameters. */
export const buildBoardQuery = (filters: KaneoTaskFilters, now = new Date()): string => {
  const params = new URLSearchParams();
  if (filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.status) params.set('status', filters.status);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.assigneeId) params.set('assigneeId', filters.assigneeId);
  if (filters.labelId) params.set('labelId', filters.labelId);
  if (filters.due !== 'any') {
    params.set('dueAfter', startOfDay(now).toISOString());
    const end = filters.due === 'week' ? addDays(startOfDay(now), 7) : addDays(startOfDay(now), 30);
    params.set('dueBefore', end.toISOString());
  }
  if (filters.sortBy !== 'position' || filters.sortOrder !== 'asc') {
    params.set('sortBy', filters.sortBy);
    params.set('sortOrder', filters.sortOrder);
  }
  return params.toString();
};

/** Apply search, label, and overdue filters to the tasks returned by the board. */
export const filterTasks = (
  tasks: KaneoTask[],
  filters: KaneoTaskFilters,
  projectSlug?: string | null
): KaneoTask[] => {
  const search = filters.search.trim().toLowerCase();
  return tasks.filter((task) => {
    if (filters.labelId && !task.labels?.some((label) => label.id === filters.labelId)) return false;
    if (filters.due === 'overdue' && !isOverdue(task.dueDate)) return false;
    if (!search) return true;
    const haystack = [
      task.title,
      taskDisplayKey(task, projectSlug),
      task.assigneeName ?? '',
      ...(task.labels ?? []).map((label) => label.name),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(search);
  });
};

/** Stable bucket key for a calendar day. */
export const dayKey = (date: Date): string => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** Group tasks by their due date for calendar rendering. */
export const groupTasksByDay = (tasks: KaneoTask[]): Map<string, KaneoTask[]> => {
  const map = new Map<string, KaneoTask[]>();
  for (const task of tasks) {
    const date = parseKaneoDate(task.dueDate);
    if (!date) continue;
    const key = dayKey(date);
    const list = map.get(key) ?? [];
    list.push(task);
    map.set(key, list);
  }
  return map;
};
