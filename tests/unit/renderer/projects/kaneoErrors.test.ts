/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { BackendHttpError } from '@/common/adapter/httpBridge';
import { isKaneoForbidden } from '@/renderer/services/kaneoProject/api';

const backendError = (status: number, code: string) =>
  new BackendHttpError({ method: 'PATCH', path: '/api/kaneo/tasks', status, body: { code, error: 'denied' } });

describe('isKaneoForbidden', () => {
  it('detects a 403 response', () => {
    expect(isKaneoForbidden(backendError(403, 'KANEO_UPSTREAM'))).toBe(true);
  });

  it('detects a forbidden error code', () => {
    expect(isKaneoForbidden(backendError(400, 'KANEO_FORBIDDEN'))).toBe(true);
    expect(isKaneoForbidden(backendError(400, 'FORBIDDEN'))).toBe(true);
  });

  it('ignores unrelated failures', () => {
    expect(isKaneoForbidden(backendError(500, 'KANEO_UNAVAILABLE'))).toBe(false);
    expect(isKaneoForbidden(new Error('offline'))).toBe(false);
    expect(isKaneoForbidden(null)).toBe(false);
  });
});
