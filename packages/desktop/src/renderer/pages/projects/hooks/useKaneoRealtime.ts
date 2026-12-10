/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { kaneoRelayState, subscribeKaneoRelay } from '@renderer/services/kaneo/kaneoRelay';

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
 *
 * Every caller shares one relay connection (`subscribeKaneoRelay`), so mounting
 * a board and its roster does not double the polling behind the stream.
 */
export const useKaneoRealtime = (enabled: boolean, onEvent?: () => void): KaneoRealtimeState => {
  const [relay, setRelay] = useState<KaneoRealtimeState>(() => kaneoRelayState());
  const lastHandledRef = useRef(0);
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = subscribeKaneoRelay(() => {
      const now = Date.now();
      // Throttle per consumer: one surface refreshing must not swallow another
      // surface's refresh.
      if (now - lastHandledRef.current < 2_000) return;
      lastHandledRef.current = now;
      handlerRef.current?.();
    });
    return unsubscribe;
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setRelay({ connected: false, degraded: false });
      return;
    }
    // The shared relay keeps the latest state, so a component that mounts after
    // the stream opened still renders the real status.
    setRelay(kaneoRelayState());
    return subscribeKaneoRelay((_event, state) => setRelay(state));
  }, [enabled]);

  return relay;
};
