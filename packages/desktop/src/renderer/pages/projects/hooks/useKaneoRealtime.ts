/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { getBaseUrl } from '@/common/adapter/httpBridge';

export type KaneoRealtimeState = {
  connected: boolean;
  degraded: boolean;
};

/**
 * Subscribes to the AionCore Kaneo event relay.
 *
 * The relay is polling-backed today: it emits `degraded` when upstream realtime
 * is unavailable and periodic `snapshot` events afterwards. Callers keep their
 * SWR refresh intervals as the fallback, so a dropped stream only costs latency.
 */
export const useKaneoRealtime = (enabled: boolean, onEvent?: () => void): KaneoRealtimeState => {
  const [connected, setConnected] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    const source = new EventSource(`${getBaseUrl()}/api/kaneo/events`, { withCredentials: true });
    let lastHandled = 0;

    const notify = () => {
      const now = Date.now();
      if (now - lastHandled < 2_000) return;
      lastHandled = now;
      handlerRef.current?.();
    };

    const handleOpen = () => setConnected(true);
    const handleError = () => {
      setConnected(false);
      setDegraded(true);
    };
    const handleDegraded = () => {
      setDegraded(true);
      notify();
    };
    const handleSnapshot = () => {
      setDegraded(false);
      notify();
    };

    source.addEventListener('open', handleOpen);
    source.addEventListener('error', handleError);
    source.addEventListener('degraded', handleDegraded);
    source.addEventListener('snapshot', handleSnapshot);

    return () => {
      source.removeEventListener('open', handleOpen);
      source.removeEventListener('error', handleError);
      source.removeEventListener('degraded', handleDegraded);
      source.removeEventListener('snapshot', handleSnapshot);
      source.close();
    };
  }, [enabled]);

  return { connected, degraded };
};
