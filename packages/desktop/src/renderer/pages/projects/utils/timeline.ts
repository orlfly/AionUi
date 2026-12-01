/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoTask } from '@/common/types/kaneoProjects';
import { addDays, parseKaneoDate, startOfDay } from './dates';

export type TimelineRow = {
  task: KaneoTask;
  start: Date;
  end: Date;
};

export type TimelineRange = {
  rangeStart: Date;
  rangeEnd: Date;
  days: number;
};

/** Tasks placed on the timeline. Tasks without any date are skipped. */
export const buildTimelineRows = (tasks: KaneoTask[]): TimelineRow[] =>
  tasks
    .map((task) => ({
      task,
      start: parseKaneoDate(task.startDate) ?? parseKaneoDate(task.dueDate),
      end: parseKaneoDate(task.dueDate) ?? parseKaneoDate(task.startDate),
    }))
    .filter((row): row is TimelineRow => Boolean(row.start && row.end));

/** Visible range padded by two days and never shorter than 14 days. */
export const computeTimelineRange = (rows: TimelineRow[], now = new Date()): TimelineRange => {
  const start = rows.length ? new Date(Math.min(...rows.map((row) => row.start.getTime()))) : addDays(now, -7);
  const end = rows.length ? new Date(Math.max(...rows.map((row) => row.end.getTime()))) : addDays(now, 21);
  const rangeStart = addDays(startOfDay(start), -2);
  const rangeEnd = addDays(startOfDay(end), 2);
  const days = Math.max(14, Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 86_400_000) + 1);
  return { rangeStart, rangeEnd, days };
};

/** Day offset and span for a row inside the visible range. */
export const timelinePlacement = (
  row: TimelineRow,
  rangeStart: Date,
  days: number
): { offset: number; span: number } => {
  const offset = Math.max(0, Math.round((startOfDay(row.start).getTime() - rangeStart.getTime()) / 86_400_000));
  const span = Math.max(
    1,
    Math.round((startOfDay(row.end).getTime() - startOfDay(row.start).getTime()) / 86_400_000) + 1
  );
  return { offset: Math.min(offset, days - 1), span: Math.min(span, days) };
};
