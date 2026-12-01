/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import { kaneoKeys, kaneoProjectApi } from '@renderer/services/kaneoProject';
import type {
  KaneoActivity,
  KaneoComment,
  KaneoLabel,
  KaneoTaskDetail,
  KaneoTimeEntry,
} from '@/common/types/kaneoProjects';

export const useTaskDetail = (taskId?: string | null) => {
  const task = useSWR(taskId ? kaneoKeys.task(taskId) : null, () => kaneoProjectApi.task.invoke({ taskId: taskId! }));
  const comments = useSWR(taskId ? kaneoKeys.comments(taskId) : null, () =>
    kaneoProjectApi.comments.invoke({ taskId: taskId! })
  );
  const activity = useSWR(taskId ? kaneoKeys.activity(taskId) : null, () =>
    kaneoProjectApi.activity.invoke({ taskId: taskId! })
  );
  const labels = useSWR(taskId ? kaneoKeys.taskLabels(taskId) : null, () =>
    kaneoProjectApi.taskLabels.invoke({ taskId: taskId! })
  );
  const timeEntries = useSWR(taskId ? kaneoKeys.timeEntries(taskId) : null, () =>
    kaneoProjectApi.timeEntries.invoke({ taskId: taskId! })
  );

  return {
    task: task.data as KaneoTaskDetail | undefined,
    comments: (comments.data ?? []) as KaneoComment[],
    activity: (activity.data ?? []) as KaneoActivity[],
    labels: (labels.data ?? []) as KaneoLabel[],
    timeEntries: (timeEntries.data ?? []) as KaneoTimeEntry[],
    loading: task.isLoading,
    error: task.error,
    refresh: async () => {
      await Promise.all([task.mutate(), comments.mutate(), activity.mutate(), labels.mutate(), timeEntries.mutate()]);
    },
    mutateTask: task.mutate,
    mutateComments: comments.mutate,
    mutateLabels: labels.mutate,
    mutateTimeEntries: timeEntries.mutate,
  };
};
