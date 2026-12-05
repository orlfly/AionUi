/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Opt-in smoke test for the staged local runtime. Run with:
 *   RUN_KANEO_RUNTIME_SMOKE=1 bunx vitest run tests/integration/kaneoBundledRuntime.integration.test.ts
 */

import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

const dirs = vi.hoisted(() => {
  const root = `/tmp/kaneo-runtime-smoke-${process.pid}`;
  return { root, workDir: `${root}/work`, logDir: `${root}/logs` };
});

vi.mock('@process/utils/initStorage', () => ({
  getSystemDir: () => ({ workDir: dirs.workDir, logDir: dirs.logDir }),
}));

import { KaneoServiceManager } from '@process/kaneo/serviceManager';

const runSmoke = process.env.RUN_KANEO_RUNTIME_SMOKE === '1';

describe.skipIf(!runSmoke)('bundled Kaneo runtime', () => {
  afterAll(() => {
    rmSync(dirs.root, { recursive: true, force: true });
  });

  it('starts PostgreSQL and the API, then stops both', async () => {
    mkdirSync(dirs.workDir, { recursive: true });
    const runtimeDir = join(process.cwd(), 'resources', 'kaneo-runtime', `${process.platform}-${process.arch}`);
    vi.stubEnv('AIONUI_KANEO_RUNTIME_DIR', join(process.cwd(), 'resources', 'kaneo-runtime'));
    delete process.env.KANEO_AGENT_TOKEN_SECRET;

    const manager = new KaneoServiceManager();
    manager.ensureAgentTokenSecret();
    const started = await manager.start();
    try {
      expect(started.state, `${started.lastError ?? ''}\n${started.logTail.join('\n')}`).toBe('running');
      const health = await fetch('http://127.0.0.1:1337/api/health', { signal: AbortSignal.timeout(5_000) });
      expect(health.ok).toBe(true);
      expect(runtimeDir).toBeTruthy();

      const runtime = manager.runtimeInfo();
      expect(runtime.available).toBe(true);
      expect(existsSync(runtime.nodeBinary!)).toBe(true);
      expect(existsSync(runtime.mcpEntry!)).toBe(true);

      const signIn = await fetch("http://127.0.0.1:1337/api/auth/sign-in/username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "admin", password: "Kingsware@123" }),
        signal: AbortSignal.timeout(5_000),
      });
      expect(signIn.ok).toBe(true);
      const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
      expect(cookie).toContain("session_token");

      const skillsResponse = await fetch("http://127.0.0.1:1337/api/agent/agents-config/skills", {
        headers: { Cookie: cookie },
        signal: AbortSignal.timeout(5_000),
      });
      const skillsText = await skillsResponse.text();
      expect(skillsResponse.ok, skillsText).toBe(true);
      const payload = JSON.parse(skillsText) as { skills?: Record<string, string> };
      expect(payload.skills?.["claim-task"]).toContain("KANEO_AGENT_TOKEN");
      expect(payload.skills?.accessibility).toBeTruthy();

      const codingResponse = await fetch("http://127.0.0.1:1337/api/agent/agents-config/skills?role=coding", {
        headers: { Cookie: cookie },
        signal: AbortSignal.timeout(5_000),
      });
      const coding = (await codingResponse.json()) as { skills?: Record<string, string> };
      expect(coding.skills?.["claim-task"]).toBeTruthy();
      expect(coding.skills?.accessibility).toBeUndefined();
    } finally {
      const stopped = await manager.stop();
      expect(stopped.state).toBe('stopped');
    }
  }, 120_000);
});
