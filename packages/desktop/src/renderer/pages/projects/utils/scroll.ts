/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

export type ScrollPosition = {
  top: number;
  left: number;
};

const PREFIX = 'kaneo.projects.scroll.';

const storageKey = (projectId: string, view: string): string => `${PREFIX}${projectId}.${view}`;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Restore a saved scroll offset for a project view, if one exists. */
export const loadScrollPosition = (projectId: string | null | undefined, view: string): ScrollPosition | null => {
  if (!projectId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKey(projectId, view));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ScrollPosition>;
    if (!isNumber(parsed.top) || !isNumber(parsed.left)) return null;
    return { top: Math.max(0, parsed.top), left: Math.max(0, parsed.left) };
  } catch {
    return null;
  }
};

/** Persist a scroll offset so returning to a project restores the view. */
export const saveScrollPosition = (
  projectId: string | null | undefined,
  view: string,
  position: ScrollPosition
): void => {
  if (!projectId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      storageKey(projectId, view),
      JSON.stringify({ top: Math.max(0, position.top), left: Math.max(0, position.left) })
    );
  } catch {
    // Storage can be full or disabled; scroll persistence is best effort.
  }
};
