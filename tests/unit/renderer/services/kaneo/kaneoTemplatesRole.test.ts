/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchKaneoTemplates } from '@renderer/services/kaneo/kaneoClient';

// --- fetchKaneoTemplates: optional agentRole parsing -----------------------

describe('fetchKaneoTemplates agentRole parsing', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function mockTemplatesResponse(body: unknown): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
      ) as never
    );
  }

  it('parses a role-scoped agentRole when present', async () => {
    mockTemplatesResponse({
      roles: [{ name: 'coding', description: 'Coding' }],
      skills: [],
      agentRole: 'coding',
    });
    const result = await fetchKaneoTemplates('http://localhost:1337', 'some-key');
    expect(result.agentRole).toBe('coding');
  });

  it('leaves agentRole undefined when the instance does not report a role', async () => {
    mockTemplatesResponse({
      roles: [{ name: 'coding', description: 'Coding' }],
      skills: [],
    });
    const result = await fetchKaneoTemplates('http://localhost:1337', 'some-key');
    expect(result.agentRole).toBeUndefined();
  });

  it('treats a non-string agentRole as absent', async () => {
    mockTemplatesResponse({
      roles: [{ name: 'coding', description: 'Coding' }],
      skills: [],
      agentRole: 123,
    });
    const result = await fetchKaneoTemplates('http://localhost:1337', 'some-key');
    expect(result.agentRole).toBeUndefined();
  });
});
