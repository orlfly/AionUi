/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KaneoBoard, KaneoTask } from '@/common/types/kaneoProjects';

const invoke = vi.fn();

vi.mock('@/renderer/services/kaneoProject/api', () => ({
  kaneoProjectApi: { board: { invoke: (...args: unknown[]) => invoke(...args) } },
}));

const { BOARD_PAGE_SIZE, boardTaskCount, loadProjectBoard, mergeBoardPages, withBoardPage } =
  await import('@/renderer/services/kaneoProject/board');

const task = (id: string, status = 'done'): KaneoTask => ({
  id,
  projectId: 'p1',
  number: Number(id.replace(/\D/g, '')) || 1,
  title: `Task ${id}`,
  description: null,
  status,
  priority: 'medium',
  position: 1,
  userId: null,
  assigneeId: null,
  assigneeName: null,
  assigneeImage: null,
  startDate: null,
  dueDate: null,
  createdAt: null,
});

const board = (tasks: KaneoTask[], totalPages: number, page = 1): KaneoBoard => ({
  project: { id: 'p1', name: 'P', slug: 'p', icon: null, description: null, isPublic: null, teamId: 't1' },
  columns: [
    { id: 'c1', slug: 'to-do', name: 'To do', icon: null, isFinal: false, position: 0, tasks: [] },
    { id: 'c2', slug: 'done', name: 'Done', icon: null, isFinal: true, position: 1, tasks },
  ],
  archivedTasks: [],
  plannedTasks: [],
  pagination: { total: tasks.length, page, pageSize: BOARD_PAGE_SIZE, totalPages },
});

describe('project board pagination', () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it('asks for the largest page and keeps the active filters', () => {
    const query = withBoardPage('search=plugin&sortBy=createdAt', 2);
    const params = new URLSearchParams(query);

    expect(params.get('search')).toBe('plugin');
    expect(params.get('sortBy')).toBe('createdAt');
    expect(params.get('limit')).toBe(String(BOARD_PAGE_SIZE));
    expect(params.get('page')).toBe('2');
  });

  it('reads every page so tasks past the first hundred still reach the board', async () => {
    invoke.mockImplementation(async ({ query }: { query: string }) => {
      const page = Number(new URLSearchParams(query).get('page'));
      if (page === 1) return board([task('1'), task('2')], 2, 1);
      return board([task('3')], 2, 2);
    });

    const result = await loadProjectBoard('p1', 'search=plugin');

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(result.columns.find((column) => column.slug === 'done')?.tasks.map((item) => item.id)).toEqual([
      '1',
      '2',
      '3',
    ]);
  });

  it('stops after one page when the server reports a single page', async () => {
    invoke.mockImplementation(async () => board([task('1')], 1));

    const result = await loadProjectBoard('p1');

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(boardTaskCount(result)).toBe(1);
  });

  it('falls back to page size when an older core omits pagination', async () => {
    const full = Array.from({ length: BOARD_PAGE_SIZE }, (_, index) => task(String(index + 1)));
    invoke.mockImplementation(async ({ query }: { query: string }) => {
      const page = Number(new URLSearchParams(query).get('page'));
      const pageBoard = { ...board(page === 1 ? full : [task('full-page-2')], 0, page) };
      return { ...pageBoard, pagination: undefined } as unknown as KaneoBoard;
    });

    const result = await loadProjectBoard('p1');

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(boardTaskCount(result)).toBe(BOARD_PAGE_SIZE + 1);
  });

  it('keeps the first copy when a task arrives on two pages', () => {
    const merged = mergeBoardPages([board([task('1'), task('2')], 2, 1), board([task('2'), task('3')], 2, 2)]);

    expect(merged?.columns.find((column) => column.slug === 'done')?.tasks.map((item) => item.id)).toEqual([
      '1',
      '2',
      '3',
    ]);
  });
});
