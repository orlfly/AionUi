/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

export const kaneoKeys = {
  status: () => ['kaneo', 'status'] as const,
  teams: () => ['kaneo', 'teams'] as const,
  members: (teamId: string) => ['kaneo', 'members', teamId] as const,
  teamLabels: (teamId: string) => ['kaneo', 'labels', teamId] as const,
  projects: (teamId?: string | null, includeArchived?: boolean) =>
    ['kaneo', 'projects', teamId ?? 'default', includeArchived ? 'archived' : 'active'] as const,
  projectDetail: (projectId: string) => ['kaneo', 'project', projectId] as const,
  integration: (projectId: string, provider: string) => ['kaneo', 'integration', projectId, provider] as const,
  githubAppInfo: (projectId: string) => ['kaneo', 'github-app-info', projectId] as const,
  board: (projectId: string, query?: string) => ['kaneo', 'board', projectId, query ?? ''] as const,
  assignmentHealth: (projectId: string, window: string) =>
    ['kaneo', 'assignment-health', projectId, window] as const,
  task: (taskId: string) => ['kaneo', 'task', taskId] as const,
  comments: (taskId: string) => ['kaneo', 'comments', taskId] as const,
  activity: (taskId: string) => ['kaneo', 'activity', taskId] as const,
  taskLabels: (taskId: string) => ['kaneo', 'task-labels', taskId] as const,
  timeEntries: (taskId: string) => ['kaneo', 'time-entries', taskId] as const,
  notifications: () => ['kaneo', 'notifications'] as const,
  unreadNotifications: () => ['kaneo', 'notifications', 'unread'] as const,
  search: (query: string) => ['kaneo', 'search', query] as const,
};
