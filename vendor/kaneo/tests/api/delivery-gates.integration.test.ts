/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const baseUrl = process.env.KANEO_BASE_URL?.replace(/\/$/, '');
const adminUsername = process.env.KANEO_ADMIN_USERNAME;
const adminPassword = process.env.KANEO_ADMIN_PASSWORD;
const tokenSecret = process.env.KANEO_AGENT_TOKEN_SECRET;
const enabled = Boolean(baseUrl && adminUsername && adminPassword && tokenSecret);

type Json = Record<string, unknown> | unknown[] | null;

type Reply = {
  status: number;
  body: Json;
  cookie: string | null;
};

async function request(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string | null; token?: string } = {}
): Promise<Reply> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let body: Json = null;
  try {
    body = text ? (JSON.parse(text) as Json) : null;
  } catch {
    body = null;
  }
  const setCookie = response.headers.get('set-cookie');
  return { status: response.status, body, cookie: setCookie ? setCookie.split(';')[0] : null };
}

async function signIn(username: string, password: string): Promise<string> {
  const reply = await request('/api/auth/sign-in/username', {
    method: 'POST',
    body: { username, password },
  });
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  expect(reply.cookie).toBeTruthy();
  return reply.cookie!;
}

function mintToken(input: {
  userId: string;
  projectId: string;
  role: string;
  agentId: string;
}): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    iss: 'aioncore',
    aud: 'kaneo',
    sub: input.userId,
    jti: `gate-test-${input.role}-${now}-${Math.random().toString(36).slice(2)}`,
    projectId: input.projectId,
    agentRole: input.role,
    agentId: input.agentId,
    exp: now + 3600,
  });
  const data = `${header}.${payload}`;
  const signature = createHmac('sha256', tokenSecret!).update(data).digest('base64url');
  return `${data}.${signature}`;
}

type Task = {
  id: string;
  status: string;
  requiredRole: string | null;
  submittedRole: string | null;
  claimedBy: string | null;
};

describe.skipIf(!enabled)('Kaneo delivery gates', () => {
  it('routes code work through review, testing, and release', async () => {
    const suffix = Date.now().toString(36);
    const admin = await signIn(adminUsername!, adminPassword!);

    const createdTeam = await request('/api/team', {
      method: 'POST',
      body: { name: `Gate ${suffix}` },
      cookie: admin,
    });
    expect(createdTeam.status).toBe(200);
    const team = createdTeam.body as { id: string };

    const createdProject = await request('/api/project', {
      method: 'POST',
      body: { name: `Gate ${suffix}`, teamId: team.id, icon: 'g', slug: `gate-${suffix}` },
      cookie: admin,
    });
    expect(createdProject.status).toBe(200);
    const project = createdProject.body as { id: string };

    const addAgent = async (role: string) => {
      const reply = await request(`/api/team/${team.id}/agents`, {
        method: 'POST',
        body: { assistantId: `assistant-${role}-${suffix}`, assistantName: role, role },
        cookie: admin,
      });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      return reply.body as { id: string; ownerUserId: string };
    };

    const coder = await addAgent('coding');
    const reviewer = await addAgent('code-review');
    const tester = await addAgent('testing');
    const ops = await addAgent('devops');

    const createdTask = await request(`/api/task/${project.id}`, {
      method: 'POST',
      body: {
        title: 'Gate flow',
        description: '## Acceptance Criteria\n\n- [ ] works',
        status: 'to-do',
        priority: 'medium',
        userId: coder.id,
        requiredRole: 'coding',
      },
      cookie: admin,
    });
    expect(createdTask.status, JSON.stringify(createdTask.body)).toBe(200);
    const task = createdTask.body as Task;

    const token = (role: string, agentId: string) =>
      mintToken({ userId: coder.ownerUserId, projectId: project.id, role, agentId });

    const coding = token('coding', coder.id);
    const review = token('code-review', reviewer.id);
    const testing = token('testing', tester.id);
    const devops = token('devops', ops.id);

    const skip = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-testing' },
      token: coding,
    });
    expect(skip.status).toBe(403);

    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: coding })).status
    ).toBe(200);
    expect(
      (await request(`/api/task/status/${task.id}`, {
        method: 'PUT',
        body: { status: 'in-review' },
        token: coding,
      })).status
    ).toBe(200);

    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: review })).status
    ).toBe(200);
    const tested = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-testing' },
      token: review,
    });
    expect(tested.status, JSON.stringify(tested.body)).toBe(200);
    expect((tested.body as Task).requiredRole).toBe('testing');

    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: testing })).status
    ).toBe(200);
    const release = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'ready-for-release' },
      token: testing,
    });
    expect(release.status, JSON.stringify(release.body)).toBe(200);
    expect((release.body as Task).requiredRole).toBe('devops');

    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: devops })).status
    ).toBe(200);
    const done = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'done' },
      token: devops,
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((done.body as Task).status).toBe('done');
    expect((done.body as Task).requiredRole).toBeNull();
  });

  it('routes artifact work to acceptance and lets a human take over a missing role', async () => {
    const suffix = Date.now().toString(36);
    const admin = await signIn(adminUsername!, adminPassword!);

    const createdTeam = await request('/api/team', {
      method: 'POST',
      body: { name: `Acceptance ${suffix}` },
      cookie: admin,
    });
    expect(createdTeam.status, JSON.stringify(createdTeam.body)).toBe(200);
    const team = createdTeam.body as { id: string };
    const createdProject = await request('/api/project', {
      method: 'POST',
      body: { name: `Acceptance ${suffix}`, teamId: team.id, icon: 'a', slug: `accept-${suffix}` },
      cookie: admin,
    });
    expect(createdProject.status, JSON.stringify(createdProject.body)).toBe(200);
    const project = createdProject.body as { id: string };

    const addAgent = async (role: string) => {
      const reply = await request(`/api/team/${team.id}/agents`, {
        method: 'POST',
        body: { assistantId: `assistant-${role}-${suffix}`, assistantName: role, role },
        cookie: admin,
      });
      return reply.body as { id: string; ownerUserId: string };
    };
    const product = await addAgent('product-design');
    const reviewer = await addAgent('code-review');

    const createdTask = await request(`/api/task/${project.id}`, {
      method: 'POST',
      body: {
        title: 'Product requirements',
        description: '## Acceptance Criteria\n\n- [ ] complete',
        status: 'to-do',
        priority: 'medium',
        userId: product.id,
        requiredRole: 'product-design',
      },
      cookie: admin,
    });
    expect(createdTask.status, JSON.stringify(createdTask.body)).toBe(200);
    const task = createdTask.body as Task;

    const productToken = mintToken({
      userId: product.ownerUserId,
      projectId: project.id,
      role: 'product-design',
      agentId: product.id,
    });
    const reviewToken = mintToken({
      userId: product.ownerUserId,
      projectId: project.id,
      role: 'code-review',
      agentId: reviewer.id,
    });

    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: productToken })).status
    ).toBe(200);
    expect(
      (await request(`/api/task/status/${task.id}`, {
        method: 'PUT',
        body: { status: 'in-review' },
        token: productToken,
      })).status
    ).toBe(200);
    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: reviewToken })).status
    ).toBe(200);

    const acceptance = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-acceptance' },
      token: reviewToken,
    });
    expect(acceptance.status, JSON.stringify(acceptance.body)).toBe(200);
    expect((acceptance.body as Task).requiredRole).toBe('product-design');
    expect((acceptance.body as Task).submittedRole).toBe('product-design');

    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: productToken })).status
    ).toBe(200);

    const current = await request(`/api/task/${task.id}`, { cookie: admin });
    const currentTask = current.body as Record<string, unknown>;
    const takenOver = await request(`/api/task/${task.id}`, {
      method: 'PUT',
      body: {
        title: currentTask.title,
        description: currentTask.description,
        status: currentTask.status,
        priority: currentTask.priority,
        projectId: project.id,
        position: currentTask.position,
        userId: currentTask.userId,
        requiredRole: 'human',
      },
      cookie: admin,
    });
    expect(takenOver.status).toBe(200);

    // The product agent already held the acceptance claim; the handoff must
    // still stop it from advancing the task, and it must not reclaim it.
    expect(
      (await request(`/api/task/status/${task.id}`, {
        method: 'PUT',
        body: { status: 'done' },
        token: productToken,
      })).status
    ).toBe(403);
    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: productToken })).status
    ).toBe(403);

    const humanDone = await request(`/api/task/${task.id}`, {
      method: 'PUT',
      body: {
        title: currentTask.title,
        description: currentTask.description,
        status: 'done',
        priority: currentTask.priority,
        projectId: project.id,
        position: currentTask.position,
        userId: currentTask.userId,
        requiredRole: null,
      },
      cookie: admin,
    });
    expect(humanDone.status, JSON.stringify(humanDone.body)).toBe(200);
    expect((humanDone.body as Task).status).toBe('done');
  });
});
