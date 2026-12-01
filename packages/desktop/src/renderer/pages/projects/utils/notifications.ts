/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoNotification } from '@/common/types/kaneoProjects';

/** Notification payload as returned by Kaneo, before normalization. */
export type RawKaneoNotification = KaneoNotification & {
  isRead?: boolean;
  resourceId?: string | null;
  resourceType?: string | null;
  eventData?: { projectId?: string | null; taskId?: string | null } | null;
};

/**
 * Normalize Kaneo's `isRead` / `eventData` shape into the flat notification
 * model used by the UI. Task and project ids are resolved from the most
 * specific source available.
 */
export const normalizeNotification = (raw: RawKaneoNotification): KaneoNotification => {
  const event = raw.eventData ?? undefined;
  return {
    ...raw,
    title: raw.title ?? '',
    read: raw.isRead ?? raw.read ?? false,
    taskId: raw.taskId ?? event?.taskId ?? (raw.resourceType === 'task' ? raw.resourceId : null) ?? null,
    projectId: raw.projectId ?? event?.projectId ?? null,
  };
};

/** Count notifications that still need attention. */
export const countUnread = (notifications: KaneoNotification[]): number =>
  notifications.reduce((total, item) => (item.read ? total : total + 1), 0);
