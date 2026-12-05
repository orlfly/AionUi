/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { KaneoNotification, KaneoTask } from '@/common/types/kaneoProjects';
import { addDays, startOfDay } from '@/renderer/pages/projects/utils/dates';
import {
  EMPTY_TASK_FILTERS,
  activeFilterCount,
  buildBoardQuery,
  filterTasks,
  groupTasksByDay,
  loadTaskFilters,
  saveTaskFilters,
} from '@/renderer/pages/projects/utils/filters';
import { csvFilename, tasksToCsv, type TaskCsvHeaders } from '@/renderer/pages/projects/utils/csv';
import {
  countUnread,
  normalizeNotification,
  type RawKaneoNotification,
} from '@/renderer/pages/projects/utils/notifications';
import { loadScrollPosition, saveScrollPosition } from '@/renderer/pages/projects/utils/scroll';
import { moveTaskInBoard } from '@/renderer/pages/projects/utils/tasks';
import { buildTimelineRows, computeTimelineRange, timelinePlacement } from '@/renderer/pages/projects/utils/timeline';

const task = (overrides: Partial<KaneoTask> = {}): KaneoTask => ({
  id: 't1',
  projectId: 'p1',
  number: 7,
  title: 'Ship board filtering',
  description: null,
  status: 'todo',
  priority: 'medium',
  position: 0,
  userId: null,
  assigneeId: null,
  assigneeName: 'Ada',
  assigneeImage: null,
  startDate: null,
  dueDate: null,
  createdAt: '2026-01-05T10:30:00.000Z',
  labels: [{ id: 'l1', name: 'frontend', color: '#ff0000', teamId: 'team-1' }],
  ...overrides,
});

const headers: TaskCsvHeaders = {
  key: 'Key',
  title: 'Title',
  status: 'Status',
  priority: 'Priority',
  assignee: 'Assignee',
  startDate: 'Start',
  dueDate: 'Due',
  labels: 'Labels',
  created: 'Created',
};

describe('project task filters', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('counts only filters that change the task set', () => {
    expect(activeFilterCount(EMPTY_TASK_FILTERS)).toBe(0);
    expect(
      activeFilterCount({
        ...EMPTY_TASK_FILTERS,
        search: 'board',
        status: 'todo',
        priority: 'high',
        assigneeId: 'u1',
        labelId: 'l1',
        due: 'week',
      })
    ).toBe(5);
  });

  it('builds server query params only when filters are set', () => {
    expect(buildBoardQuery(EMPTY_TASK_FILTERS)).toBe('');
    expect(buildBoardQuery({ ...EMPTY_TASK_FILTERS, status: 'in_progress', priority: 'high' })).toBe(
      'status=in_progress&priority=high'
    );
    expect(buildBoardQuery({ ...EMPTY_TASK_FILTERS, sortBy: 'dueDate', sortOrder: 'desc' })).toBe(
      'sortBy=dueDate&sortOrder=desc'
    );
    const searched = new URLSearchParams(
      buildBoardQuery({ ...EMPTY_TASK_FILTERS, search: '  login  ', labelId: 'l1' })
    );
    expect(searched.get('search')).toBe('login');
    expect(searched.get('labelId')).toBe('l1');
  });

  it('turns due filters into a bounded date range', () => {
    const now = new Date(2026, 4, 10, 15, 30);
    const params = new URLSearchParams(buildBoardQuery({ ...EMPTY_TASK_FILTERS, due: 'week' }, now));
    expect(params.get('dueAfter')).toBe(startOfDay(now).toISOString());
    expect(params.get('dueBefore')).toBe(addDays(startOfDay(now), 7).toISOString());

    const month = new URLSearchParams(buildBoardQuery({ ...EMPTY_TASK_FILTERS, due: 'month' }, now));
    expect(month.get('dueBefore')).toBe(addDays(startOfDay(now), 30).toISOString());
  });

  it('filters by search text, label, and overdue state', () => {
    const today = new Date();
    const tasks = [
      task(),
      task({ id: 't2', number: 8, title: 'Release notes', labels: [], assigneeName: 'Grace' }),
      task({ id: 't3', number: 9, title: 'Old task', dueDate: addDays(today, -3).toISOString() }),
    ];

    expect(filterTasks(tasks, EMPTY_TASK_FILTERS, 'proj')).toHaveLength(3);
    expect(filterTasks(tasks, { ...EMPTY_TASK_FILTERS, search: 'grace' }, 'proj').map((item) => item.id)).toEqual([
      't2',
    ]);
    expect(filterTasks(tasks, { ...EMPTY_TASK_FILTERS, search: 'PROJ-7' }, 'proj').map((item) => item.id)).toEqual([
      't1',
    ]);
    expect(filterTasks(tasks, { ...EMPTY_TASK_FILTERS, labelId: 'l1' }, 'proj').map((item) => item.id)).toEqual([
      't1',
      't3',
    ]);
    expect(filterTasks(tasks, { ...EMPTY_TASK_FILTERS, due: 'overdue' }, 'proj').map((item) => item.id)).toEqual([
      't3',
    ]);
  });

  it('persists and restores filters per project, ignoring invalid values', () => {
    const filters = { ...EMPTY_TASK_FILTERS, status: 'done', due: 'overdue' as const };
    saveTaskFilters('p1', filters);
    expect(loadTaskFilters('p1')).toEqual(filters);
    expect(loadTaskFilters('p2')).toEqual(EMPTY_TASK_FILTERS);
    expect(loadTaskFilters(null)).toEqual(EMPTY_TASK_FILTERS);

    localStorage.setItem('kaneo.projects.filters.p3', JSON.stringify({ status: 'todo', due: 'someday' }));
    expect(loadTaskFilters('p3')).toMatchObject({ status: 'todo', due: 'any' });
  });

  it('groups tasks by calendar day and skips tasks without a due date', () => {
    const tasks = [
      task({ id: 'a', dueDate: '2026-05-10' }),
      task({ id: 'b', dueDate: '2026-05-10T00:00:00.000Z' }),
      task({ id: 'c', dueDate: null }),
    ];
    const groups = groupTasksByDay(tasks);
    expect(groups.size).toBe(1);
    expect(Array.from(groups.values())[0].map((item) => item.id)).toEqual(['a', 'b']);
  });
});

describe('optimistic board moves', () => {
  it('moves a task without mutating the previous board', () => {
    const board = {
      columns: [
        { slug: 'todo', tasks: [task()] },
        { slug: 'done', tasks: [] },
      ],
    };

    const moved = moveTaskInBoard(board, 't1', 'done');

    expect(moved.columns[1].tasks).toHaveLength(1);
    expect(moved.columns[1].tasks[0]).toMatchObject({ id: 't1', status: 'done' });
    expect(moved.columns[0].tasks).toHaveLength(0);
    // The caller keeps the previous board so a failed request can restore it.
    expect(board.columns[0].tasks).toHaveLength(1);
    expect(board.columns[1].tasks).toHaveLength(0);
  });

  it('returns the same board when the task is unknown', () => {
    const board = { columns: [{ slug: 'todo', tasks: [task()] }] };
    expect(moveTaskInBoard(board, 'missing', 'done')).toBe(board);
  });
});

describe('CSV export', () => {
  it('escapes commas, quotes, and newlines', () => {
    const csv = tasksToCsv([task({ title: 'Fix "login", now\nplease' })], {
      projectSlug: 'proj',
      locale: 'en-US',
      headers,
      statusName: (slug) => `status:${slug}`,
      priorityName: (priority) => `priority:${priority}`,
    });
    const [, row] = csv.split('\r\n');
    expect(row).toContain('"Fix ""login"", now\nplease"');
    expect(row).toContain('"PROJ-7"');
    expect(row).toContain('"status:todo"');
    expect(row).toContain('"frontend"');
    expect(csv.split('\r\n')[0]).toBe('"Key","Title","Status","Priority","Assignee","Start","Due","Labels","Created"');
  });

  it('omits empty date cells', () => {
    const csv = tasksToCsv([task({ startDate: null, dueDate: null })], {
      projectSlug: 'proj',
      locale: 'en-US',
      headers,
      statusName: (slug) => slug,
      priorityName: (priority) => priority,
    });
    const row = csv.split('\r\n')[1].split('","');
    expect(row[5]).toBe('');
    expect(row[6]).toBe('');
  });

  it('builds a dated filename from the project slug', () => {
    expect(csvFilename('my-proj', new Date(2026, 0, 9))).toBe('my-proj-tasks-2026-01-09.csv');
    expect(csvFilename('', new Date(2026, 10, 20))).toBe('project-tasks-2026-11-20.csv');
  });
});

describe('notification normalization', () => {
  const raw = (overrides: Partial<RawKaneoNotification> = {}): RawKaneoNotification =>
    ({
      id: 'n1',
      type: 'task_assigned',
      title: 'Assigned to you',
      read: false,
      createdAt: '2026-01-05T10:30:00.000Z',
      ...overrides,
    }) as RawKaneoNotification;

  it('maps isRead to read and keeps explicit values', () => {
    expect(normalizeNotification(raw({ isRead: true })).read).toBe(true);
    expect(normalizeNotification(raw({ isRead: false, read: true })).read).toBe(false);
    expect(normalizeNotification(raw()).read).toBe(false);
  });

  it('resolves task and project ids from event data or resource type', () => {
    expect(normalizeNotification(raw({ eventData: { taskId: 't1', projectId: 'p1' } }))).toMatchObject({
      taskId: 't1',
      projectId: 'p1',
    });
    expect(normalizeNotification(raw({ resourceType: 'task', resourceId: 't2' })).taskId).toBe('t2');
    expect(normalizeNotification(raw({ resourceType: 'project', resourceId: 'p2' })).taskId).toBeNull();
    expect(normalizeNotification(raw({ taskId: 'explicit' })).taskId).toBe('explicit');
  });

  it('counts unread notifications', () => {
    const items = [
      normalizeNotification(raw({ id: 'a', isRead: false })),
      normalizeNotification(raw({ id: 'b', isRead: true })),
    ] satisfies KaneoNotification[];
    expect(countUnread(items)).toBe(1);
    expect(countUnread([])).toBe(0);
  });
});

describe('scroll persistence', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('stores scroll offsets per project and view', () => {
    expect(loadScrollPosition('p1', 'board')).toBeNull();
    saveScrollPosition('p1', 'board', { top: 120, left: 240 });
    saveScrollPosition('p1', 'list', { top: 8, left: 0 });
    expect(loadScrollPosition('p1', 'board')).toEqual({ top: 120, left: 240 });
    expect(loadScrollPosition('p1', 'list')).toEqual({ top: 8, left: 0 });
    expect(loadScrollPosition('p2', 'board')).toBeNull();
  });

  it('ignores malformed or negative offsets', () => {
    localStorage.setItem('kaneo.projects.scroll.p1.board', '{bad json');
    expect(loadScrollPosition('p1', 'board')).toBeNull();

    localStorage.setItem('kaneo.projects.scroll.p1.board', JSON.stringify({ top: -10, left: 12 }));
    expect(loadScrollPosition('p1', 'board')).toEqual({ top: 0, left: 12 });

    localStorage.setItem('kaneo.projects.scroll.p1.board', JSON.stringify({ top: '10', left: 12 }));
    expect(loadScrollPosition('p1', 'board')).toBeNull();

    saveScrollPosition('p1', 'board', { top: -5, left: -6 });
    expect(loadScrollPosition('p1', 'board')).toEqual({ top: 0, left: 0 });
  });
});

describe('timeline layout', () => {
  it('uses whichever date is available and skips undated tasks', () => {
    const rows = buildTimelineRows([
      task({ id: 'both', startDate: '2026-05-10', dueDate: '2026-05-12' }),
      task({ id: 'due-only', startDate: null, dueDate: '2026-05-20' }),
      task({ id: 'start-only', startDate: '2026-05-15', dueDate: null }),
      task({ id: 'undated', startDate: null, dueDate: null }),
    ]);
    expect(rows.map((row) => row.task.id)).toEqual(['both', 'due-only', 'start-only']);
    expect(rows[1].start.toDateString()).toBe(rows[1].end.toDateString());
    expect(rows[2].start.toDateString()).toBe(rows[2].end.toDateString());
  });

  it('pads the range by two days on both sides', () => {
    const rows = buildTimelineRows([
      task({ startDate: '2026-05-10', dueDate: '2026-05-12' }),
      task({ startDate: '2026-05-18', dueDate: '2026-05-20' }),
    ]);
    const range = computeTimelineRange(rows);
    expect(range.rangeStart.getDate()).toBe(8);
    expect(range.rangeEnd.getDate()).toBe(22);
    expect(range.days).toBe(15);
  });

  it('keeps at least fourteen days when the range is empty or tiny', () => {
    const now = new Date(2026, 4, 10);
    const empty = computeTimelineRange([], now);
    expect(empty.days).toBeGreaterThanOrEqual(14);

    const tiny = computeTimelineRange(buildTimelineRows([task({ startDate: '2026-05-10', dueDate: '2026-05-10' })]));
    expect(tiny.days).toBe(14);
  });

  it('places a row by day offset and clamps it to the visible range', () => {
    const rows = buildTimelineRows([task({ startDate: '2026-05-10', dueDate: '2026-05-12' })]);
    const range = computeTimelineRange(rows);
    expect(timelinePlacement(rows[0], range.rangeStart, range.days)).toEqual({ offset: 2, span: 3 });

    const late = buildTimelineRows([task({ startDate: '2026-12-01', dueDate: '2027-01-30' })]);
    const placement = timelinePlacement(late[0], range.rangeStart, range.days);
    expect(placement.offset).toBeLessThan(range.days);
    expect(placement.span).toBeLessThanOrEqual(range.days);
  });
});
