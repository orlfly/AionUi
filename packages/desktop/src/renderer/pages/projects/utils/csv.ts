/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoTask } from '@/common/types/kaneoProjects';
import { formatDateTime, parseKaneoDate } from './dates';
import { taskDisplayKey } from './tasks';

export type TaskCsvHeaders = {
  key: string;
  title: string;
  status: string;
  priority: string;
  assignee: string;
  startDate: string;
  dueDate: string;
  labels: string;
  created: string;
};

type TaskCsvOptions = {
  projectSlug: string;
  locale: string;
  headers: TaskCsvHeaders;
  statusName: (slug: string) => string;
  priorityName: (priority: string) => string;
};

const escapeCell = (value: string): string => `"${value.replace(/"/g, '""')}"`;

const formatDate = (value: string | null | undefined, locale: string): string => {
  if (!value) return '';
  const date = parseKaneoDate(value);
  return date ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date) : '';
};

/** Build a UTF-8 CSV document for the visible task set. */
export const tasksToCsv = (tasks: KaneoTask[], options: TaskCsvOptions): string => {
  const rows = [
    [
      options.headers.key,
      options.headers.title,
      options.headers.status,
      options.headers.priority,
      options.headers.assignee,
      options.headers.startDate,
      options.headers.dueDate,
      options.headers.labels,
      options.headers.created,
    ],
    ...tasks.map((task) => [
      taskDisplayKey(task, options.projectSlug),
      task.title,
      options.statusName(task.status),
      options.priorityName(task.priority),
      task.assigneeName ?? '',
      formatDate(task.startDate, options.locale),
      formatDate(task.dueDate, options.locale),
      (task.labels ?? []).map((label) => label.name).join(', '),
      task.createdAt ? formatDateTime(task.createdAt, options.locale) : '',
    ]),
  ];
  return rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
};

export const csvFilename = (projectSlug: string, now = new Date()): string => {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${projectSlug || 'project'}-tasks-${date}.csv`;
};

/** Trigger a browser download for generated CSV content. */
export const downloadCsv = (filename: string, content: string): void => {
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};
