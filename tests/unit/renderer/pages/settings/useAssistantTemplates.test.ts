/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { uniqueAssistantName } from '@/renderer/pages/settings/AssistantSettings/useAssistantTemplates';

describe('uniqueAssistantName', () => {
  it('keeps the template name when unused', () => {
    expect(uniqueAssistantName('Coding Agent', [])).toBe('Coding Agent');
  });

  it('appends the first free ordinal for repeated instantiations', () => {
    expect(uniqueAssistantName('Coding Agent', [{ name: 'Coding Agent' }, { name: 'Coding Agent (2)' }])).toBe(
      'Coding Agent (3)'
    );
  });

  it('ignores case and surrounding whitespace when checking collisions', () => {
    expect(uniqueAssistantName('  Coding Agent  ', [{ name: 'coding agent' }])).toBe('Coding Agent (2)');
  });

  it('falls back to a usable name for blank input', () => {
    expect(uniqueAssistantName('   ', [])).toBe('Assistant');
  });
});
