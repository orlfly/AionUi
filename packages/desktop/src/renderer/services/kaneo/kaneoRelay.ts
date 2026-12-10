/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { getBaseUrl } from '@/common/adapter/httpBridge';

export type KaneoRelayEvent = 'open' | 'error' | 'degraded' | 'snapshot';

export type KaneoRelayState = {
  connected: boolean;
  degraded: boolean;
};

export type KaneoRelayListener = (event: KaneoRelayEvent, state: KaneoRelayState) => void;

/**
 * One relay connection for the whole renderer.
 *
 * The board view, the roster strip, and the project page all need the same
 * `/api/kaneo/events` stream. Opening one `EventSource` per component multiplied
 * the polling behind the relay, so they subscribe here instead: the connection
 * is created for the first subscriber and closed when the last one leaves.
 */
const listeners = new Set<KaneoRelayListener>();
let source: EventSource | null = null;
let state: KaneoRelayState = { connected: false, degraded: false };

function publish(event: KaneoRelayEvent) {
  const next = applyState(event);
  for (const listener of listeners) {
    try {
      listener(event, next);
    } catch (error) {
      // A failing consumer must not stop the others.
      console.error('kaneo relay listener failed', error);
    }
  }
}

function applyState(event: KaneoRelayEvent): KaneoRelayState {
  switch (event) {
    case 'open':
      state = { connected: true, degraded: state.degraded };
      break;
    case 'error':
      state = { connected: false, degraded: true };
      break;
    case 'degraded':
      state = { connected: state.connected, degraded: true };
      break;
    case 'snapshot':
      state = { connected: state.connected, degraded: false };
      break;
  }
  return state;
}

/**
 * Relay URL. `EventSource` cannot set an `Authorization` header, so the session
 * token goes in the query string; AionCore accepts a query token on this route
 * only.
 */
function relayUrl(): string {
  const base = `${getBaseUrl()}/api/kaneo/events`;
  const token = typeof localStorage === 'undefined' ? null : localStorage.getItem('aionui-kaneo-token');
  return token ? `${base}?access_token=${encodeURIComponent(token)}` : base;
}

function openSource() {
  if (source || typeof EventSource === 'undefined') return;
  const next = new EventSource(relayUrl(), { withCredentials: true });
  const handle = (event: KaneoRelayEvent) => () => publish(event);
  const handlers: Array<[KaneoRelayEvent, () => void]> = [
    ['open', handle('open')],
    ['error', handle('error')],
    ['degraded', handle('degraded')],
    ['snapshot', handle('snapshot')],
  ];
  for (const [event, handler] of handlers) {
    next.addEventListener(event, handler);
  }
  source = next;
}

/**
 * Subscribe to the relay. Returns an unsubscribe function; the connection is
 * closed after the last subscriber leaves so an idle window holds no stream.
 */
export const subscribeKaneoRelay = (listener: KaneoRelayListener): (() => void) => {
  listeners.add(listener);
  openSource();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      source?.close();
      source = null;
      state = { connected: false, degraded: false };
    }
  };
};

/** Current relay state, for a subscriber that mounts mid-stream. */
export const kaneoRelayState = (): KaneoRelayState => state;

/** Number of open relay connections; only ever 0 or 1. Test/diagnostic helper. */
export const kaneoRelayConnectionCount = (): number => (source ? 1 : 0);

/** Relay URL, exported for tests. */
export const kaneoRelayUrl = relayUrl;
