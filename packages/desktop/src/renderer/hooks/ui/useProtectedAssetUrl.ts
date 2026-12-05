/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { getAuthToken } from '@/common/adapter/httpBridge';
import { useEffect, useState } from 'react';

/**
 * Backend avatar routes sit behind the session middleware, so a plain
 * `<img src="/api/assistants/.../avatar">` request arrives without the bearer
 * token and gets a 401. These URLs have to be fetched with the session header
 * and rendered from a blob URL instead.
 */
const PROTECTED_AVATAR_PATH = /^\/api\/assistants\/[^/]+\/avatar$/;

/** Whether an asset URL is served by an authenticated AionCore route. */
export function isProtectedAssetUrl(src: string | null | undefined): src is string {
  if (!src) return false;
  const path = src.replace(/[?#].*$/, '');
  if (PROTECTED_AVATAR_PATH.test(path)) return true;
  try {
    const origin = typeof window === 'undefined' ? undefined : window.location.href;
    return PROTECTED_AVATAR_PATH.test(new URL(src, origin).pathname);
  } catch {
    return false;
  }
}

type ResolvedAsset = {
  source: string;
  /** `undefined` while loading, `null` when the request failed. */
  url: string | null | undefined;
};

/**
 * Resolve an authenticated backend asset URL to a renderable blob URL.
 *
 * - Unprotected URLs are returned unchanged.
 * - Protected URLs return `undefined` while loading and `null` on failure so
 *   callers can avoid rendering a broken image icon.
 */
export function useProtectedAssetUrl(src: string | null | undefined): string | null | undefined {
  const protectedSrc = isProtectedAssetUrl(src);
  const [resolved, setResolved] = useState<ResolvedAsset | null>(null);

  useEffect(() => {
    if (!isProtectedAssetUrl(src)) return;

    let cancelled = false;
    let objectUrl: string | null = null;
    const token = getAuthToken();

    void fetch(src, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      credentials: 'include',
    })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolved({ source: src, url: objectUrl });
      })
      .catch(() => {
        if (!cancelled) setResolved({ source: src, url: null });
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };
  }, [src]);

  if (!src) return undefined;
  if (!protectedSrc) return src;
  if (resolved?.source !== src) return undefined;
  return resolved.url;
}
