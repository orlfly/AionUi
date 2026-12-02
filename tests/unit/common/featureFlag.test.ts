/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { parseEnabledFlag } from '@/common/config/constants';

describe('parseEnabledFlag', () => {
  it('defaults to enabled', () => {
    expect(parseEnabledFlag(undefined)).toBe(true);
    expect(parseEnabledFlag('')).toBe(true);
    expect(parseEnabledFlag('true')).toBe(true);
    expect(parseEnabledFlag('1')).toBe(true);
  });

  it('disables only for an explicit false value', () => {
    expect(parseEnabledFlag('false')).toBe(false);
    expect(parseEnabledFlag(' FALSE ')).toBe(false);
  });
});
