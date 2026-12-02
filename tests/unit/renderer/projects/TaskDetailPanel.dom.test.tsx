/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KaneoBoard, KaneoComment, KaneoTaskDetail } from '@/common/types/kaneoProjects';
import type { BackendHttpError } from '@/common/adapter/httpBridge';

const updateTask = vi.fn();
const deleteTask = vi.fn();

vi.mock('@/common', () => ({
  ipcBridge: {
    kaneoProjects: {
      updateTask: { invoke: (input: unknown) => updateTask(input) },
      deleteTask: { invoke: (input: unknown) => deleteTask(input) },
      createComment: { invoke: vi.fn() },
      updateComment: { invoke: vi.fn() },
      deleteComment: { invoke: vi.fn() },
      attachLabel: { invoke: vi.fn() },
      detachLabel: { invoke: vi.fn() },
      createLabel: { invoke: vi.fn() },
      createTimeEntry: { invoke: vi.fn() },
      updateTimeEntry: { invoke: vi.fn() },
      deleteTimeEntry: { invoke: vi.fn() },
    },
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }),
}));

vi.mock('@renderer/components/Markdown', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

/** Captured `Modal.confirm` calls so the guard can be driven without a portal. */
const confirmCalls: Array<{ title?: unknown; content?: unknown; onOk?: () => unknown }> = [];

vi.mock('@arco-design/web-react', async () => {
  const actual = await vi.importActual<typeof import('@arco-design/web-react')>('@arco-design/web-react');
  return {
    ...actual,
    Modal: {
      ...actual.Modal,
      confirm: (config: { title?: unknown; content?: unknown; onOk?: () => unknown }) => {
        confirmCalls.push(config);
        return { close: () => {} };
      },
    },
    Message: {
      ...actual.Message,
      success: vi.fn(),
      error: vi.fn(),
    },
  };
});

const refresh = vi.fn();
const mutateComments = vi.fn();
const mutateLabels = vi.fn();
const mutateTimeEntries = vi.fn();
const comments: KaneoComment[] = [];

vi.mock('@renderer/pages/projects/hooks/useTaskDetail', () => ({
  useTaskDetail: () => ({
    task,
    comments,
    activity: [],
    labels: [],
    timeEntries: [],
    loading: false,
    refresh,
    mutateComments,
    mutateLabels,
    mutateTimeEntries,
  }),
}));

vi.mock('@renderer/pages/projects/hooks/useKaneoProjects', () => ({
  useKaneoTeamLabels: () => ({ labels: [], refresh: vi.fn() }),
}));

const task = {
  id: 'task-1',
  projectId: 'project-1',
  number: 1,
  title: 'Fix login',
  description: '',
  status: 'todo',
  priority: 'high',
  position: 0,
  userId: null,
  assigneeId: null,
  assigneeName: null,
  assigneeImage: null,
  startDate: null,
  dueDate: null,
  createdAt: null,
} as KaneoTaskDetail;

const board = {
  project: { id: 'project-1', name: 'Demo', slug: 'demo', teamId: 'team-1' },
  columns: [
    { id: 'col-1', slug: 'todo', name: 'To Do', icon: null, isFinal: false },
    { id: 'col-2', slug: 'done', name: 'Done', icon: null, isFinal: true },
  ],
} as unknown as KaneoBoard;

const { default: TaskDetailPanel } = await import('@renderer/pages/projects/components/TaskDetailPanel');

const renderPanel = (onClose = vi.fn()) => {
  render(<TaskDetailPanel taskId='task-1' board={board} members={[]} onClose={onClose} onChanged={vi.fn()} />);
  return onClose;
};

describe('TaskDetailPanel', () => {
  beforeEach(() => {
    confirmCalls.length = 0;
    comments.length = 0;
    updateTask.mockReset();
    deleteTask.mockReset();
    refresh.mockReset();
    mutateComments.mockReset();
    mutateLabels.mockReset();
    mutateTimeEntries.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('saves only changed fields', async () => {
    updateTask.mockResolvedValue(undefined);
    refresh.mockResolvedValue(undefined);
    renderPanel();

    fireEvent.change(screen.getByDisplayValue('Fix login'), { target: { value: 'Fix login now' } });
    fireEvent.click(screen.getByRole('button', { name: /projects.task.save/ }));

    await waitFor(() => expect(updateTask).toHaveBeenCalledWith({ taskId: 'task-1', title: 'Fix login now' }));
    expect(refresh).toHaveBeenCalled();
  });

  it('guards unsaved changes when closing', async () => {
    const onClose = renderPanel();

    fireEvent.change(screen.getByDisplayValue('Fix login'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'projects.task.cancel' }));

    await waitFor(() => expect(confirmCalls).toHaveLength(1));
    expect(confirmCalls[0].title).toBe('projects.task.discardTitle');
    await confirmCalls[0].onOk?.();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('disables writes when Kaneo forbids the update', async () => {
    const forbidden = {
      name: 'BackendHttpError',
      status: 403,
      code: 'KANEO_UPSTREAM',
      backendMessage: 'no permission',
      message: 'denied',
    } as unknown as BackendHttpError;
    updateTask.mockRejectedValue(forbidden);
    refresh.mockResolvedValue(undefined);
    renderPanel();

    fireEvent.change(screen.getByDisplayValue('Fix login'), { target: { value: 'Nope' } });
    fireEvent.click(screen.getByRole('button', { name: /projects.task.save/ }));

    await waitFor(() => expect(screen.getByText('projects.task.permissionDenied')).toBeTruthy());
    expect(screen.getByRole('button', { name: /projects.task.save/ })).toBeDisabled();
  });

  it('renders comment authors and markdown content', async () => {
    comments.push({
      id: 'comment-1',
      content: 'Hello **world**',
      createdAt: '2026-01-01T00:00:00.000Z',
      user: { name: 'Ada', image: null },
    });
    renderPanel();

    fireEvent.click(screen.getByText(/projects\.task\.comments/));
    expect(await screen.findByText('Hello **world**')).toBeTruthy();
    expect(screen.getByText('Ada')).toBeTruthy();
  });
});
