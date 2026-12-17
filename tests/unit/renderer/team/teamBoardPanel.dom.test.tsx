/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';

const projectsInvoke = vi.fn();
const agentsInvoke = vi.fn();
const boardKickInvoke = vi.fn();
const setSelectionInvoke = vi.fn();
const selection = vi.hoisted(() => ({ current: undefined as string | undefined }));
const updateTaskInvoke = vi.fn();
const boardError = vi.hoisted(() => ({ current: undefined as unknown }));
const boardVisible = vi.hoisted(() => ({ current: true }));
const taskRequiredRole = vi.hoisted(() => ({ current: undefined as string | undefined }));
const taskStatus = vi.hoisted(() => ({ current: 'ready-for-release' as string }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; roles?: string; title?: string }) =>
      (options?.defaultValue || key)
        .replace('{{roles}}', options?.roles ?? '')
        .replace('{{title}}', options?.title ?? ''),
  }),
}));

vi.mock('@arco-design/web-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@arco-design/web-react')>();
  return {
    ...actual,
    Message: { ...actual.Message, success: vi.fn(), error: vi.fn() },
  };
});

vi.mock('@/common', () => ({
  ipcBridge: {
    team: {
      boardKick: { invoke: (...args: unknown[]) => boardKickInvoke(...args) },
    },
  },
}));

vi.mock('@renderer/services/kaneoProject', () => ({
  kaneoProjectApi: {
    projects: { invoke: (...args: unknown[]) => projectsInvoke(...args) },
    teamAgents: { invoke: (...args: unknown[]) => agentsInvoke(...args) },
    moveTask: { invoke: vi.fn() },
    createTask: { invoke: vi.fn() },
    updateTask: { invoke: (...args: unknown[]) => updateTaskInvoke(...args) },
  },
  kaneoErrorMessage: (error: unknown) => String(error),
}));

vi.mock('@renderer/services/kaneo/kaneoTeamProject', () => ({
  getTeamProjectSelection: () => selection.current,
  setTeamProjectSelection: (...args: unknown[]) => setSelectionInvoke(...args),
}));

vi.mock('@renderer/pages/projects/hooks/useProjectBoard', () => ({
  useProjectBoard: () => ({
    get board() {
      if (!boardVisible.current) return undefined;
      return {
        project: { id: 'p1', name: 'Board', slug: 'board', teamId: 't1' },
        columns: [
          {
            id: 'c1',
            slug: 'todo',
            name: 'Todo',
            tasks: [
              {
                id: 'task-1',
                title: 'Remote work',
                projectId: 'p1',
                number: 1,
                status: taskStatus.current,
                priority: 'medium',
                position: 0,
                userId: null,
                assigneeId: 'agent-remote',
                assigneeName: 'Remote',
                assigneeImage: null,
                startDate: null,
                dueDate: null,
                createdAt: null,
                description: null,
                requiredRole: taskRequiredRole.current,
              },
            ],
          },
        ],
        archivedTasks: [],
        plannedTasks: [],
        pagination: { total: 1, page: 1, pageSize: 50, totalPages: 1 },
      };
    },
    loading: false,
    get error() {
      return boardError.current;
    },
    refresh: vi.fn(),
  }),
}));

vi.mock('@renderer/pages/projects/hooks/useKaneoRealtime', () => ({
  useKaneoRealtime: () => ({ connected: true, degraded: false }),
}));

vi.mock('@renderer/pages/projects/hooks/useKaneoProjects', () => ({
  useKaneoTeamLabels: () => ({ labels: [] }),
}));

// The health strip has its own suite; here it stays absent so this test focuses
// on the board itself.
vi.mock('@renderer/pages/projects/hooks/useAssignmentHealth', () => ({
  DEFAULT_ASSIGNMENT_HEALTH_WINDOW: '24h',
  ASSIGNMENT_HEALTH_WINDOWS: ['1h', '6h', '24h', '7d', '30d'],
  useAssignmentHealth: () => ({ health: undefined, loading: false, error: undefined, refresh: vi.fn() }),
}));

vi.mock('@renderer/pages/projects/components/BoardView', () => ({
  default: ({ board }: { board: { columns: Array<{ tasks: Array<{ assigneeName?: string }> }> } }) => (
    <div>
      {board.columns
        .flatMap((column) => column.tasks)
        .map((task, index) => (
          <span key={index}>{task.assigneeName}</span>
        ))}
    </div>
  ),
}));

vi.mock('@renderer/pages/projects/components/FilterBar', () => ({ default: () => null }));
vi.mock('@renderer/pages/projects/components/TaskDetailPanel', () => ({ default: () => null }));
vi.mock('@renderer/pages/projects/components/NewTaskDialog', () => ({ default: () => null }));

import TeamBoardPanel from '@/renderer/pages/team/board/TeamBoardPanel';
import type { TTeam } from '@/common/types/team/teamTypes';

const team = (id = 't1'): TTeam => ({
  id,
  user_id: 'u1',
  name: 'Team',
  workspace: '/tmp/team',
  workspace_mode: 'shared',
  leader_assistant_id: 's1',
  assistants: [],
  created_at: 1,
  updated_at: 1,
});

beforeEach(() => {
  projectsInvoke.mockReset();
  agentsInvoke.mockReset();
  boardKickInvoke.mockReset();
  boardKickInvoke.mockResolvedValue(undefined);
  setSelectionInvoke.mockReset();
  setSelectionInvoke.mockResolvedValue(undefined);
  updateTaskInvoke.mockReset();
  updateTaskInvoke.mockResolvedValue(undefined);
  selection.current = undefined;
  boardError.current = undefined;
  boardVisible.current = true;
  taskRequiredRole.current = undefined;
  taskStatus.current = 'ready-for-release';
  agentsInvoke.mockResolvedValue([
    {
      id: 'agent-remote',
      name: 'Remote',
      ownerUserId: 'u2',
      ownerName: 'Owner',
      joinedAt: '2026-01-01T00:00:00Z',
      isMine: false,
      localAssistantId: null,
      role: 'coding',
    },
  ]);
});

test('shows a project selector when the team has several projects and no selection', async () => {
  projectsInvoke.mockResolvedValue({
    projects: [
      { id: 'p1', name: 'One', slug: 'one', teamId: 't1' },
      { id: 'p2', name: 'Two', slug: 'two', teamId: 't1' },
    ],
  });

  render(<TeamBoardPanel team={team()} />);

  await waitFor(() => expect(screen.getByTestId('team-board-project-select')).toBeInTheDocument());
});

test('renders a remote assignee with its owner label', async () => {
  projectsInvoke.mockResolvedValue({ projects: [{ id: 'p1', name: 'One', slug: 'one', teamId: 't1' }] });
  selection.current = 'p1';

  render(<TeamBoardPanel team={team()} />);

  await waitFor(() => expect(screen.getByText('Remote · Owner')).toBeInTheDocument());
});

test('selects the only project of a team and remembers it locally', async () => {
  projectsInvoke.mockResolvedValue({ projects: [{ id: 'p1', name: 'One', slug: 'one', teamId: 't1' }] });

  render(<TeamBoardPanel team={team('t2')} />);

  // The board is a local view preference: the team row stores no project.
  await waitFor(() => expect(setSelectionInvoke).toHaveBeenCalledWith('t2', 'p1'));
  await waitFor(() => expect(screen.getByTestId('team-board-panel')).toBeInTheDocument());
});

test('keeps the board disabled when the team has no project', async () => {
  projectsInvoke.mockResolvedValue({ projects: [] });

  render(<TeamBoardPanel team={team('t3')} />);

  await waitFor(() =>
    expect(
      screen.getByText(
        'This team has no Kaneo project yet. Local chat stays available; the board starts after a project is created.'
      )
    ).toBeInTheDocument()
  );
});

test('surfaces a retry when the selected project can no longer be loaded', async () => {
  projectsInvoke.mockResolvedValue({ projects: [{ id: 'p1', name: 'One', slug: 'one', teamId: 't1' }] });
  selection.current = 'p1';
  boardError.current = new Error('Project not found');
  boardVisible.current = false;

  render(<TeamBoardPanel team={team('t4')} />);

  await waitFor(() => expect(screen.getByText(/Project not found/)).toBeInTheDocument());
  expect(screen.getByText('Retry')).toBeInTheDocument();
});

test('warns when no roster agent covers a required role and can hand it to a human', async () => {
  projectsInvoke.mockResolvedValue({ projects: [{ id: 'p1', name: 'One', slug: 'one', teamId: 't1' }] });
  taskRequiredRole.current = 'devops';
  taskStatus.current = 'ready-for-release';
  selection.current = 'p1';

  render(<TeamBoardPanel team={team('t5')} />);

  await waitFor(() => expect(screen.getByTestId('team-board-missing-roles')).toBeInTheDocument());
  expect(screen.getByTestId('team-board-missing-roles')).toHaveTextContent('devops');
  screen.getByText('Hand “Remote work” to a human').click();
  await waitFor(() => expect(updateTaskInvoke).toHaveBeenCalledWith({ taskId: 'task-1', requiredRole: 'human' }));
});

test('does not hand work to a person from an earlier agent gate', async () => {
  projectsInvoke.mockResolvedValue({ projects: [{ id: 'p1', name: 'One', slug: 'one', teamId: 't1' }] });
  taskRequiredRole.current = 'code-review';
  taskStatus.current = 'in-review';
  selection.current = 'p1';

  render(<TeamBoardPanel team={team('t6')} />);

  await waitFor(() => expect(screen.getByTestId('team-board-panel')).toBeInTheDocument());
  expect(screen.queryByTestId('team-board-missing-roles')).not.toBeInTheDocument();
});
