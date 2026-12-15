/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoBoard, KaneoTask } from '@/common/types/kaneoProjects';
import { kaneoProjectApi } from './api';

/**
 * Board reads are paginated server-side: one response carries at most `limit`
 * tasks (50 by default, 100 max) across every column and bucket, and the rest
 * sit on later pages. Reading only the first page silently hides work as soon as
 * a project passes the page size, so the loader walks pages until the server
 * says the board is complete.
 */
export const BOARD_PAGE_SIZE = 100;

/** Stop before an endless walk if the server keeps claiming further pages. */
const MAX_BOARD_PAGES = 20;

/** Apply the page window to a board query without dropping its filters. */
export const withBoardPage = (query: string, page: number): string => {
  const params = new URLSearchParams(query);
  params.set('limit', String(BOARD_PAGE_SIZE));
  params.set('page', String(page));
  return params.toString();
};

/** Tasks a board response carries, across columns and the ungrouped buckets. */
export const boardTaskCount = (board: KaneoBoard | undefined): number => {
  if (!board) return 0;
  const inColumns = (board.columns ?? []).reduce((total, column) => total + (column.tasks?.length ?? 0), 0);
  return inColumns + (board.archivedTasks?.length ?? 0) + (board.plannedTasks?.length ?? 0);
};

/** Concatenate board pages, keeping column order and appending unseen columns. */
export const mergeBoardPages = (pages: KaneoBoard[]): KaneoBoard | undefined => {
  const [base, ...rest] = pages;
  if (!base) return undefined;
  if (rest.length === 0) return base;

  // A task created while the pages are being read shifts the offsets, so the same
  // task can arrive twice. Keep the first occurrence.
  const seen = new Set<string>();
  const keep = (tasks: KaneoTask[] | undefined): KaneoTask[] => {
    const kept: KaneoTask[] = [];
    for (const task of tasks ?? []) {
      if (seen.has(task.id)) continue;
      seen.add(task.id);
      kept.push(task);
    }
    return kept;
  };

  const columns = (base.columns ?? []).map((column) => ({ ...column, tasks: [...(column.tasks ?? [])] }));
  const bySlug = new Map(columns.map((column) => [column.slug, column]));
  for (const column of columns) column.tasks = keep(column.tasks);
  const archivedTasks: KaneoTask[] = keep(base.archivedTasks);
  const plannedTasks: KaneoTask[] = keep(base.plannedTasks);

  for (const page of rest) {
    for (const column of page.columns ?? []) {
      const known = bySlug.get(column.slug);
      if (known) {
        known.tasks.push(...keep(column.tasks));
        continue;
      }
      const appended = { ...column, tasks: keep(column.tasks) };
      columns.push(appended);
      bySlug.set(column.slug, appended);
    }
    archivedTasks.push(...keep(page.archivedTasks));
    plannedTasks.push(...keep(page.plannedTasks));
  }

  return { ...base, columns, archivedTasks, plannedTasks };
};

/**
 * Read a whole project board. The first page decides how many more are needed:
 * either the server's `totalPages`, or, when an older core omits pagination, a
 * short page.
 */
export const loadProjectBoard = async (projectId: string, query?: string): Promise<KaneoBoard> => {
  const fetchPage = (page: number) =>
    kaneoProjectApi.board.invoke({ projectId, query: withBoardPage(query ?? '', page) });

  const pages: KaneoBoard[] = [await fetchPage(1)];
  const totalPages = pages[0]?.pagination?.totalPages ?? 0;

  for (let page = 2; page <= MAX_BOARD_PAGES; page += 1) {
    const complete = totalPages ? page > totalPages : boardTaskCount(pages[pages.length - 1]) < BOARD_PAGE_SIZE;
    if (complete) break;
    const next = await fetchPage(page);
    pages.push(next);
    // An empty page ends the walk even if the server kept reporting more.
    if (boardTaskCount(next) === 0) break;
  }

  return mergeBoardPages(pages) as KaneoBoard;
};
