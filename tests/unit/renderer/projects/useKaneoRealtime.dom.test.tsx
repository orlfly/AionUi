/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useKaneoRealtime } from '@/renderer/pages/projects/hooks/useKaneoRealtime';
import { kaneoRelayConnectionCount } from '@/renderer/services/kaneo/kaneoRelay';

vi.mock('@/common/adapter/httpBridge', () => ({
  getBaseUrl: () => 'http://core.test',
}));

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly listeners = new Map<string, Set<() => void>>();
  closed = false;

  constructor(
    readonly url: string,
    readonly options?: unknown
  ) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: () => void): void {
    const bucket = this.listeners.get(type) ?? new Set();
    bucket.add(listener);
    this.listeners.set(type, bucket);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string): void {
    this.listeners.get(type)?.forEach((listener) => listener());
  }
}

describe('useKaneoRealtime', () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('connects to the relay with credentials', () => {
    renderHook(() => useKaneoRealtime(true));
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0].url).toBe('http://core.test/api/kaneo/events');
    expect(FakeEventSource.instances[0].options).toEqual({ withCredentials: true });
  });

  it('tracks connection state and throttles refreshes', () => {
    const onEvent = vi.fn();
    const { result } = renderHook(() => useKaneoRealtime(true, onEvent));
    const source = FakeEventSource.instances[0];

    act(() => source.emit('open'));
    expect(result.current.connected).toBe(true);

    act(() => source.emit('degraded'));
    expect(result.current.degraded).toBe(true);
    expect(onEvent).toHaveBeenCalledTimes(1);

    act(() => source.emit('snapshot'));
    expect(result.current.degraded).toBe(false);
    expect(onEvent).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(2_500));
    act(() => source.emit('snapshot'));
    expect(onEvent).toHaveBeenCalledTimes(2);
  });

  it('marks the stream degraded when the connection errors', () => {
    const { result } = renderHook(() => useKaneoRealtime(true));
    act(() => FakeEventSource.instances[0].emit('open'));
    act(() => FakeEventSource.instances[0].emit('error'));
    expect(result.current.connected).toBe(false);
    expect(result.current.degraded).toBe(true);
  });

  it('recovers after the relay reconnects', () => {
    const onEvent = vi.fn();
    const { result } = renderHook(() => useKaneoRealtime(true, onEvent));
    const source = FakeEventSource.instances[0];

    act(() => source.emit('open'));
    act(() => source.emit('error'));
    expect(result.current.connected).toBe(false);

    act(() => vi.advanceTimersByTime(2_500));
    act(() => source.emit('open'));
    expect(result.current.connected).toBe(true);
    // The server re-announces its realtime state after reconnect.
    expect(result.current.degraded).toBe(true);

    act(() => source.emit('snapshot'));
    expect(result.current.degraded).toBe(false);
    expect(onEvent).toHaveBeenCalled();
  });

  it('does not connect while disabled and closes on unmount', () => {
    const disabled = renderHook(() => useKaneoRealtime(false));
    expect(FakeEventSource.instances).toHaveLength(0);
    disabled.unmount();

    const { unmount } = renderHook(() => useKaneoRealtime(true));
    const source = FakeEventSource.instances[0];
    unmount();
    // The relay belongs to the module, not the component: the last subscriber
    // leaving is what closes the shared stream.
    expect(source.closed).toBe(true);
    expect(kaneoRelayConnectionCount()).toBe(0);
  });

  it('serves every client from one shared connection', () => {
    const first = vi.fn();
    const second = vi.fn();
    renderHook(() => useKaneoRealtime(true, first));
    renderHook(() => useKaneoRealtime(true, second));

    // One stream for the whole renderer: a second surface must not double the
    // polling behind the relay.
    expect(FakeEventSource.instances).toHaveLength(1);
    act(() => FakeEventSource.instances[0].emit('snapshot'));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
