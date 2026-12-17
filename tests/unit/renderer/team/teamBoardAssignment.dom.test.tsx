/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { KaneoAssignmentHealth } from '@/common/types/kaneoProjects';

const healthState = vi.hoisted(() => ({ current: undefined as KaneoAssignmentHealth | undefined }));
const onWindowChange = vi.fn();
const onHandToHuman = vi.fn();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue || key,
    i18n: { language: 'en-US' },
  }),
}));

vi.mock('@renderer/pages/projects/hooks/useAssignmentHealth', () => ({
  DEFAULT_ASSIGNMENT_HEALTH_WINDOW: '24h',
  ASSIGNMENT_HEALTH_WINDOWS: ['1h', '6h', '24h', '7d', '30d'],
  useAssignmentHealth: () => ({ health: healthState.current, loading: false, error: undefined, refresh: vi.fn() }),
}));

import AssignmentHealthStrip from '@/renderer/pages/team/board/AssignmentHealthStrip';
import BoardView from '@/renderer/pages/projects/components/BoardView';

const health = (overrides: Partial<KaneoAssignmentHealth> = {}): KaneoAssignmentHealth => ({
  projectId: 'p1',
  window: { key: '24h', seconds: 86400, from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z' },
  claimLatency: { samples: 4, p50Seconds: 30, p90Seconds: 600, buckets: [], taskIds: ['t1'] },
  unclaimed: {
    count: 3,
    claimDeadlineSeconds: 60,
    tasks: [
      {
        taskId: 't1',
        number: 1,
        title: 'One',
        assigneeAgentId: 'a1',
        requiredRole: 'coding',
        waitingSeconds: 120,
        stalled: false,
      },
    ],
  },
  pastDeadline: { count: 2, taskIds: ['t1', 't2'] },
  releases: { count: 1, abandonedCount: 1, records: [] },
  gateCoverage: {
    covered: false,
    roles: [
      { role: 'code-review', stage: 'in-review', rosterAgents: 0, covered: false, waitingTaskIds: ['t1'] },
      { role: 'testing', stage: 'in-testing', rosterAgents: 1, covered: true, waitingTaskIds: [] },
    ],
  },
  attribution: { human: 1, agent: 2, system: 0, unknown: 5, total: 8, bySource: { agent: 2 } },
  ...overrides,
});

const board = (task: Record<string, unknown>) => ({
  project: { id: 'p1', name: 'Board', slug: 'board', teamId: 't1' },
  columns: [
    {
      id: 'c1',
      slug: 'in-review',
      name: 'In review',
      position: 0,
      icon: null,
      isFinal: false,
      tasks: [
        {
          id: 'task-1',
          projectId: 'p1',
          number: 1,
          title: 'Needs a person',
          description: null,
          status: 'in-review',
          priority: 'medium',
          position: 0,
          userId: null,
          assigneeId: 'agent-1',
          assigneeName: 'Agent',
          assigneeImage: null,
          startDate: null,
          dueDate: null,
          createdAt: null,
          ...task,
        },
      ],
    },
  ],
  archivedTasks: [],
  plannedTasks: [],
  pagination: { total: 1, page: 1, pageSize: 50, totalPages: 1 },
});

beforeEach(() => {
  healthState.current = undefined;
  onWindowChange.mockReset();
  onHandToHuman.mockReset();
});

test('states the window and the unattributed count behind the numbers', () => {
  healthState.current = health();

  render(<AssignmentHealthStrip projectId='p1' window='24h' onWindowChange={onWindowChange} />);

  const strip = screen.getByTestId('team-board-health');
  expect(strip).toBeInTheDocument();
  expect(screen.getByTestId('team-board-health-unclaimed')).toHaveTextContent('2 / 3');
  expect(screen.getByTestId('team-board-health-releases')).toHaveTextContent('1 (1 abandoned)');
  expect(screen.getByTestId('team-board-health-gates')).toHaveTextContent('code-review');
  expect(screen.getByTestId('team-board-health-unknown')).toHaveTextContent('5');
});

test('hides itself when the service has no answer', () => {
  healthState.current = undefined;
  render(<AssignmentHealthStrip projectId='p1' window='24h' onWindowChange={onWindowChange} />);
  expect(screen.queryByTestId('team-board-health')).not.toBeInTheDocument();
});

test('offers a one-click handoff on a task no roster agent can advance', async () => {
  render(
    <BoardView
      board={board({ handoffRequired: true, status: 'ready-for-release' }) as never}
      onOpenTask={vi.fn()}
      onMoveTask={vi.fn()}
      onAddTask={vi.fn()}
      onHandToHuman={onHandToHuman}
    />
  );

  const badge = await waitFor(() => screen.getByTestId('task-handoff-task-1'));
  badge.click();
  expect(onHandToHuman).toHaveBeenCalledWith('task-1');
});

test('keeps the handoff badge off earlier agent gates even if the board flags them', async () => {
  render(
    <BoardView
      board={board({ handoffRequired: true, status: 'in-review' }) as never}
      onOpenTask={vi.fn()}
      onMoveTask={vi.fn()}
      onAddTask={vi.fn()}
      onHandToHuman={onHandToHuman}
    />
  );

  await waitFor(() => expect(screen.getByText('Needs a person')).toBeInTheDocument());
  expect(screen.queryByTestId('task-handoff-task-1')).not.toBeInTheDocument();
});

test('marks a task whose assignee is paused with the reason', async () => {
  render(
    <BoardView
      board={board({ handoffRequired: false }) as never}
      onOpenTask={vi.fn()}
      onMoveTask={vi.fn()}
      onAddTask={vi.fn()}
      pausedAssignees={new Map([['agent-1', 'delivery_retry_exhausted']])}
    />
  );

  expect(await waitFor(() => screen.getByTestId('task-paused-assignee-task-1'))).toHaveTextContent('paused');
  expect(screen.queryByTestId('task-handoff-task-1')).not.toBeInTheDocument();
});
