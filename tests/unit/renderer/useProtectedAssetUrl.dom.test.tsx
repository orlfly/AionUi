/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isProtectedAssetUrl, useProtectedAssetUrl } from '@/renderer/hooks/ui/useProtectedAssetUrl';

const AVATAR_URL = 'http://127.0.0.1:5555/api/assistants/aionui-assistant/avatar';

const okResponse = () =>
  ({
    ok: true,
    status: 200,
    blob: () => Promise.resolve(new Blob(['avatar'], { type: 'image/jpeg' })),
  }) as unknown as Response;

const failResponse = () => ({ ok: false, status: 401 }) as unknown as Response;

describe('isProtectedAssetUrl', () => {
  it('matches assistant avatar routes with or without a version query', () => {
    expect(isProtectedAssetUrl(AVATAR_URL)).toBe(true);
    expect(isProtectedAssetUrl('/api/assistants/custom-1/avatar?v=42')).toBe(true);
  });

  it('leaves public assets and unrelated routes alone', () => {
    expect(isProtectedAssetUrl('/api/assets/logos/brand/aion.svg')).toBe(false);
    expect(isProtectedAssetUrl('/api/assistants')).toBe(false);
    expect(isProtectedAssetUrl('')).toBe(false);
    expect(isProtectedAssetUrl(undefined)).toBe(false);
  });
});

describe('useProtectedAssetUrl', () => {
  const createObjectURL = vi.fn(() => 'blob:avatar');
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('aionui-kaneo-token', 'session-token');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  });

  it('returns unprotected urls unchanged without fetching', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useProtectedAssetUrl('/api/assets/logos/brand/aion.svg'));

    expect(result.current).toBe('/api/assets/logos/brand/aion.svg');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches protected urls with the session token and returns a blob url', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(okResponse()));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useProtectedAssetUrl(AVATAR_URL));

    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe('blob:avatar'));

    expect(fetchMock).toHaveBeenCalledWith(AVATAR_URL, {
      headers: { Authorization: 'Bearer session-token' },
      credentials: 'include',
    });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('returns null when the protected request is rejected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(failResponse()))
    );

    const { result } = renderHook(() => useProtectedAssetUrl(AVATAR_URL));

    await waitFor(() => expect(result.current).toBeNull());
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('revokes the blob url on unmount', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(okResponse()))
    );

    const { result, unmount } = renderHook(() => useProtectedAssetUrl(AVATAR_URL));
    await waitFor(() => expect(result.current).toBe('blob:avatar'));

    act(() => unmount());
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:avatar');
  });
});
