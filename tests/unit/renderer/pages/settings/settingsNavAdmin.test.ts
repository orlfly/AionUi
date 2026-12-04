/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { getBuiltinSettingsNavItems } from '@/renderer/pages/settings/components/SettingsPageWrapper';
import { describe, expect, it } from 'vitest';

describe('settings navigation admin gating', () => {
  it('exposes the user management tab only to administrators', () => {
    const translate = (key: string) => key;
    expect(getBuiltinSettingsNavItems(true, translate, true).some((item) => item.id === 'users')).toBe(true);
    expect(getBuiltinSettingsNavItems(true, translate, false).some((item) => item.id === 'users')).toBe(false);
  });
});
