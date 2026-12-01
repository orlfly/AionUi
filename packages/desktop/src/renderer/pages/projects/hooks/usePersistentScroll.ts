/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';
import { loadScrollPosition, saveScrollPosition } from '../utils/scroll';

/**
 * Restore and persist the scroll offset of a scrollable project view.
 * The returned ref must be attached to the scrolling element.
 */
export const usePersistentScroll = (projectId: string | null | undefined, view: string) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const saved = loadScrollPosition(projectId, view);
    const restore = () => {
      if (!saved) return;
      element.scrollTop = saved.top;
      element.scrollLeft = saved.left;
    };
    restore();
    // Content often renders after mount, which clamps the first attempt to 0.
    const retry = window.setTimeout(() => {
      if (saved && element.scrollTop === 0 && element.scrollLeft === 0) restore();
    }, 400);

    let latest = { top: element.scrollTop, left: element.scrollLeft };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      latest = { top: element.scrollTop, left: element.scrollLeft };
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => saveScrollPosition(projectId, view, latest), 120);
    };

    element.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.clearTimeout(retry);
      if (timer) clearTimeout(timer);
      element.removeEventListener('scroll', onScroll);
      saveScrollPosition(projectId, view, latest);
    };
  }, [projectId, view]);

  return ref;
};
