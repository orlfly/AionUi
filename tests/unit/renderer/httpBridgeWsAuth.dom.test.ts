/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The realtime socket must authenticate as the SAME user as HTTP requests.
 *
 * A browser `WebSocket` cannot set an `Authorization` header, so the desktop
 * renderer used to open `ws://…/ws` bare and the backend authenticated it with the
 * local default session cookie. After a Kaneo sign-in every HTTP call carried the
 * signed-in user's bearer token while the socket stayed `system_default_user`, and
 * the backend rejected every user-scoped frame (`fs subscribe rejected … out_of_scope`)
 * — the project explorer then showed directory roots but never a single listing.
 *
 * The session token now rides the handshake as `Sec-WebSocket-Protocol`, and a token
 * change re-opens the socket so the identity cannot go stale.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type SocketInit = { url: string; protocols: string[] | string | undefined };

const sockets: SocketInit[] = [];

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState = FakeWebSocket.CONNECTING;
  listeners = new Map<string, Array<(event: unknown) => void>>();

  constructor(url: string, protocols?: string[] | string) {
    sockets.push({ url, protocols });
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  close(): void {
    this.readyState = FakeWebSocket.CLOSED;
  }

  send(): void {
    // No-op: the test only inspects how the socket is opened.
  }
}

const loadBridge = async () => {
  vi.resetModules();
  return await import('@/common/adapter/httpBridge');
};

beforeEach(() => {
  sockets.length = 0;
  localStorage.clear();
  vi.stubGlobal('WebSocket', FakeWebSocket);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('realtime socket authentication', () => {
  it('opens the socket with the session token as the handshake subprotocol', async () => {
    localStorage.setItem('aionui-kaneo-token', 'token-one');
    const bridge = await loadBridge();

    bridge.wsSend('fs', { method: 'initialize' });

    expect(sockets).toHaveLength(1);
    expect(sockets[0].protocols).toEqual(['token-one']);
    expect(sockets[0].url).not.toContain('token-one');
  });

  it('re-opens the socket when the session token changes', async () => {
    localStorage.setItem('aionui-kaneo-token', 'token-one');
    const bridge = await loadBridge();
    bridge.wsSend('fs', { method: 'initialize' });
    expect(sockets).toHaveLength(1);

    // A Kaneo sign-in replaces the token; the socket must follow it, otherwise the
    // previous identity keeps rejecting every user-scoped frame.
    bridge.setAuthToken('token-two');

    expect(sockets).toHaveLength(2);
    expect(sockets[1].protocols).toEqual(['token-two']);
  });

  it('keeps the socket when the same token is stored again', async () => {
    localStorage.setItem('aionui-kaneo-token', 'token-one');
    const bridge = await loadBridge();
    bridge.wsSend('fs', { method: 'initialize' });
    expect(sockets).toHaveLength(1);

    bridge.setAuthToken('token-one');

    expect(sockets).toHaveLength(1);
  });

  it('falls back to a bare socket when no session token exists yet', async () => {
    const bridge = await loadBridge();

    bridge.wsSend('fs', { method: 'initialize' });

    expect(sockets).toHaveLength(1);
    expect(sockets[0].protocols).toBeUndefined();
  });
});
