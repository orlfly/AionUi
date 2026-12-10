/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/common/adapter/httpBridge', () => ({
  getBaseUrl: () => 'http://127.0.0.1:13400',
}));

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  private listeners = new Map<string, Set<() => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, handler: () => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(handler);
    this.listeners.set(type, set);
  }

  close() {
    this.closed = true;
  }

  emit(type: string) {
    for (const handler of this.listeners.get(type) ?? []) handler();
  }
}

type RelayModule = typeof import('@renderer/services/kaneo/kaneoRelay');

async function loadRelay(): Promise<RelayModule> {
  vi.resetModules();
  return import('@renderer/services/kaneo/kaneoRelay');
}

const originalEventSource = (globalThis as { EventSource?: unknown }).EventSource;

describe('kaneo relay', () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    (globalThis as { EventSource?: unknown }).EventSource = FakeEventSource;
  });

  afterEach(() => {
    (globalThis as { EventSource?: unknown }).EventSource = originalEventSource;
    localStorage.clear();
  });

  it('carries the session token on the relay URL', async () => {
    const relay = await loadRelay();
    expect(relay.kaneoRelayUrl()).toBe('http://127.0.0.1:13400/api/kaneo/events');

    localStorage.setItem('aionui-kaneo-token', 'token with/slash');
    expect(relay.kaneoRelayUrl()).toBe(
      'http://127.0.0.1:13400/api/kaneo/events?access_token=token%20with%2Fslash'
    );

    relay.subscribeKaneoRelay(vi.fn());
    expect(FakeEventSource.instances[0]?.url).toBe(
      'http://127.0.0.1:13400/api/kaneo/events?access_token=token%20with%2Fslash'
    );
    localStorage.removeItem('aionui-kaneo-token');
  });

  it('shares one connection between every subscriber', async () => {
    const relay = await loadRelay();
    const first = vi.fn();
    const second = vi.fn();

    relay.subscribeKaneoRelay(first);
    relay.subscribeKaneoRelay(second);

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0]?.url).toBe('http://127.0.0.1:13400/api/kaneo/events');
    expect(relay.kaneoRelayConnectionCount()).toBe(1);
  });

  it('broadcasts state to every subscriber and keeps it for late joiners', async () => {
    const relay = await loadRelay();
    const first = vi.fn();
    relay.subscribeKaneoRelay(first);

    FakeEventSource.instances[0]?.emit('open');
    expect(first).toHaveBeenCalledWith('open', { connected: true, degraded: false });

    FakeEventSource.instances[0]?.emit('snapshot');
    expect(relay.kaneoRelayState()).toEqual({ connected: true, degraded: false });

    const late = vi.fn();
    relay.subscribeKaneoRelay(late);
    expect(relay.kaneoRelayState()).toEqual({ connected: true, degraded: false });
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(late).not.toHaveBeenCalled();
  });

  it('marks the stream degraded on error and recovers on the next snapshot', async () => {
    const relay = await loadRelay();
    const listener = vi.fn();
    relay.subscribeKaneoRelay(listener);

    FakeEventSource.instances[0]?.emit('error');
    expect(relay.kaneoRelayState()).toEqual({ connected: false, degraded: true });

    FakeEventSource.instances[0]?.emit('snapshot');
    expect(relay.kaneoRelayState()).toEqual({ connected: false, degraded: false });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('closes the connection after the last subscriber leaves', async () => {
    const relay = await loadRelay();
    const leaveFirst = relay.subscribeKaneoRelay(vi.fn());
    const leaveSecond = relay.subscribeKaneoRelay(vi.fn());

    leaveFirst();
    expect(FakeEventSource.instances[0]?.closed).toBe(false);
    expect(relay.kaneoRelayConnectionCount()).toBe(1);

    leaveSecond();
    expect(FakeEventSource.instances[0]?.closed).toBe(true);
    expect(relay.kaneoRelayConnectionCount()).toBe(0);
    expect(relay.kaneoRelayState()).toEqual({ connected: false, degraded: false });

    // A new consumer opens a fresh stream rather than reusing the closed one.
    relay.subscribeKaneoRelay(vi.fn());
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('keeps delivering when one subscriber throws', async () => {
    const relay = await loadRelay();
    relay.subscribeKaneoRelay(() => {
      throw new Error('boom');
    });
    const healthy = vi.fn();
    relay.subscribeKaneoRelay(healthy);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => FakeEventSource.instances[0]?.emit('snapshot')).not.toThrow();
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('does nothing when EventSource is unavailable', async () => {
    (globalThis as { EventSource?: unknown }).EventSource = undefined;
    const relay = await loadRelay();
    const listener = vi.fn();
    const leave = relay.subscribeKaneoRelay(listener);
    expect(relay.kaneoRelayConnectionCount()).toBe(0);
    expect(() => leave()).not.toThrow();
  });
});
