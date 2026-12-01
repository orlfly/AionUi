import { describe, expect, it } from 'vitest';
import type { KaneoBoard } from '@/common/types/kaneoProjects';
import { isOverdue, toDateInputValue, toKaneoDate } from '@/renderer/pages/projects/utils/dates';
import { moveTaskInBoard, taskDisplayKey } from '@/renderer/pages/projects/utils/tasks';

const board = {
  project: { id: 'p1', name: 'Project', slug: 'proj', icon: null, description: null, isPublic: false, teamId: 't1' },
  columns: [
    {
      id: 'todo',
      slug: 'todo',
      name: 'To do',
      icon: null,
      isFinal: false,
      tasks: [
        {
          id: 't1',
          projectId: 'p1',
          number: 7,
          title: 'A task title',
          description: null,
          status: 'todo',
          priority: 'medium',
          position: 0,
          userId: null,
          assigneeId: null,
          assigneeName: null,
          assigneeImage: null,
          startDate: null,
          dueDate: null,
          createdAt: null,
        },
      ],
    },
    { id: 'done', slug: 'done', name: 'Done', icon: null, isFinal: true, tasks: [] },
  ],
  archivedTasks: [],
  plannedTasks: [],
  pagination: { total: 1, page: 1, pageSize: 50, totalPages: 1 },
} satisfies KaneoBoard;

describe('Kaneo project utils', () => {
  it('moves a task between columns without mutating the input', () => {
    const next = moveTaskInBoard(board, 't1', 'done');
    expect(next).not.toBe(board);
    expect(next.columns[0].tasks).toHaveLength(0);
    expect(next.columns[1].tasks[0]).toMatchObject({ id: 't1', status: 'done' });
    expect(board.columns[0].tasks).toHaveLength(1);
  });

  it('renders a stable task display key', () => {
    expect(taskDisplayKey(board.columns[0].tasks[0], 'proj')).toBe('PROJ-7');
  });

  it('round-trips date-only values through the API format', () => {
    const iso = toKaneoDate('2026-03-14');
    expect(iso).toBe('2026-03-14T00:00:00.000Z');
    expect(toDateInputValue('2026-03-14')).toBe('2026-03-14');
    expect(toDateInputValue('2026-03-14T00:00:00.000Z')).toBe('2026-03-14');
  });

  it('detects overdue dates relative to today', () => {
    expect(isOverdue('2000-01-01')).toBe(true);
    expect(isOverdue('2999-01-01')).toBe(false);
    expect(isOverdue(null)).toBe(false);
  });
});
