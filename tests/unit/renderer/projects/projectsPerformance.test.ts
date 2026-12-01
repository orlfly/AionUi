/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import type { KaneoLabel, KaneoTask } from '@/common/types/kaneoProjects';
import { EMPTY_TASK_FILTERS, filterTasks } from '@/renderer/pages/projects/utils/filters';
import { buildTimelineRows, computeTimelineRange, timelinePlacement } from '@/renderer/pages/projects/utils/timeline';

const label: KaneoLabel = { id: 'label-1', name: 'Backend', color: '#165DFF' };

const tasks: KaneoTask[] = Array.from({ length: 1_000 }, (_, index) => {
  const day = String((index % 28) + 1).padStart(2, '0');
  return {
    id: `task-${index}`,
    projectId: 'project-1',
    number: index + 1,
    title: `Task ${index} ${index % 7 === 0 ? 'urgent' : 'routine'}`,
    description: null,
    status: index % 3 === 0 ? 'in-progress' : 'todo',
    priority: index % 4 === 0 ? 'high' : 'no-priority',
    position: index,
    userId: `user-${index % 5}`,
    assigneeId: `user-${index % 5}`,
    assigneeName: `User ${index % 5}`,
    assigneeImage: null,
    startDate: `2026-01-${day}T00:00:00.000Z`,
    dueDate: `2026-01-${day}T00:00:00.000Z`,
    createdAt: '2026-01-01T00:00:00.000Z',
    labels: index % 2 === 0 ? [label] : [],
  };
});

describe('large project views', () => {
  it('filters and lays out one thousand tasks within the interaction budget', () => {
    const started = performance.now();
    const filtered = filterTasks(tasks, { ...EMPTY_TASK_FILTERS, search: 'urgent', labelId: 'label-1' }, 'demo');
    const rows = buildTimelineRows(tasks);
    const range = computeTimelineRange(rows, new Date('2026-01-15T00:00:00Z'));
    const placements = rows.map((row) => timelinePlacement(row, range.rangeStart, range.days));
    const elapsed = performance.now() - started;

    expect(filtered.length).toBeGreaterThan(0);
    expect(rows).toHaveLength(1_000);
    expect(placements.every((item) => item.offset >= 0 && item.span >= 1)).toBe(true);
    expect(elapsed).toBeLessThan(1_000);
  });
});
