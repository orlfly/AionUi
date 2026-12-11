/**
 * Assignment records: persona attribution on comments, no phantom status
 * transitions, and the guards that must still run in front of a repeated write.
 *
 * Runs only when a Kaneo API with the shared agent-token secret is reachable,
 * mirroring the other integration suites.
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
    jti: `assignment-test-${input.role}-${now}-${Math.random().toString(36).slice(2)}`,
    projectId: input.projectId,
    agentRole: input.role,
    agentId: input.agentId,
    exp: now + 3600,
  });
  const data = `${header}.${payload}`;
  const signature = createHmac('sha256', tokenSecret!).update(data).digest('base64url');
  return `${data}.${signature}`;
}

type Record_ = {
  id: string;
  taskId: string | null;
  type: string;
  userId: string | null;
  agentKeyId: string | null;
  actorRole: string | null;
  actorAgentId: string | null;
  source: string | null;
  content: string | null;
  eventData: Record<string, unknown> | null;
};

type Task = {
  id: string;
  status: string;
  claimedBy: string | null;
  claimExpiresAt: string | null;
  requiredRole: string | null;
};

describe.skipIf(!enabled)('Kaneo assignment records', () => {
  async function setup() {
    const suffix = Date.now().toString(36);
    const admin = await signIn(adminUsername!, adminPassword!);

    const team = (
      await request('/api/team', {
        method: 'POST',
        body: { name: `Assignment ${suffix}` },
        cookie: admin,
      })
    ).body as { id: string };

    const project = (
      await request('/api/project', {
        method: 'POST',
        body: {
          name: `Assignment ${suffix}`,
          teamId: team.id,
          icon: 'g',
          slug: `assignment-${suffix}`,
        },
        cookie: admin,
      })
    ).body as { id: string };

    const addAgent = async (role: string) => {
      const unique = `${suffix}-${Math.random().toString(36).slice(2, 8)}`;
      const reply = await request(`/api/team/${team.id}/agents`, {
        method: 'POST',
        body: { assistantId: `assistant-${role}-${unique}`, assistantName: role, role },
        cookie: admin,
      });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      return reply.body as { id: string; ownerUserId: string };
    };

    const coder = await addAgent('coding');
    const otherCoder = await addAgent('coding');
    const reviewer = await addAgent('code-review');

    const token = (role: string, agentId: string) =>
      mintToken({ userId: coder.ownerUserId, projectId: project.id, role, agentId });

    const createTask = async (body: Record<string, unknown> = {}) => {
      const reply = await request(`/api/task/${project.id}`, {
        method: 'POST',
        body: {
          title: 'Assignment task',
          description: '## Acceptance Criteria\n\n- [ ] works',
          status: 'to-do',
          priority: 'medium',
          requiredRole: 'coding',
          userId: coder.id,
          ...body,
        },
        cookie: admin,
      });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      return reply.body as Task;
    };

    return {
      admin,
      team,
      project,
      coder,
      otherCoder,
      reviewer,
      token,
      createTask,
    };
  }

  async function history(
    taskId: string,
    credentials: { token?: string; cookie?: string } = {}
  ): Promise<Record_[]> {
    const reply = await request(`/api/activity/${taskId}`, credentials);
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    return reply.body as Record_[];
  }

  it('attributes an agent comment to its key, role, roster agent, and source', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const task = await ctx.createTask();

    expect((await request(`/api/task/claim/${task.id}`, { method: 'POST', token })).status).toBe(
      200
    );

    const comment = await request(`/api/comment/${task.id}`, {
      method: 'POST',
      body: { content: 'Implementation started.' },
      token,
    });
    expect(comment.status, JSON.stringify(comment.body)).toBe(200);

    const rows = await history(task.id, { token });
    const record = rows.find((row) => row.type === 'comment');
    expect(record).toBeTruthy();
    expect(record?.content).toBe('Implementation started.');
    expect(record?.agentKeyId).toBeTruthy();
    expect(record?.actorRole).toBe('coding');
    expect(record?.actorAgentId).toBe(ctx.coder.id);
    expect(record?.source).toBe('agent');
  });

  it('attributes a web comment to the user and the web source only', async () => {
    const ctx = await setup();
    const task = await ctx.createTask();

    const comment = await request(`/api/comment/${task.id}`, {
      method: 'POST',
      body: { content: 'Please also cover the empty case.' },
      cookie: ctx.admin,
    });
    expect(comment.status, JSON.stringify(comment.body)).toBe(200);

    const rows = await history(task.id, { cookie: ctx.admin });
    const record = rows.find((row) => row.type === 'comment');
    expect(record).toBeTruthy();
    expect(record?.userId).toBeTruthy();
    expect(record?.source).toBe('web');
    expect(record?.agentKeyId).toBeNull();
    expect(record?.actorRole).toBeNull();
    expect(record?.actorAgentId).toBeNull();
  });

  it('writes no record for a repeated status but renews the lease', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const task = await ctx.createTask();

    const claimed = await request(`/api/task/claim/${task.id}`, { method: 'POST', token });
    expect(claimed.status, JSON.stringify(claimed.body)).toBe(200);
    const before = (await request(`/api/task/${task.id}`, { token })).body as Task;
    expect(before.status).toBe('in-progress');
    expect(before.claimExpiresAt).toBeTruthy();

    // Take a real delta cursor that already covers the claim, so the repeated
    // write below must leave the incremental read silent.
    const since = new Date(Date.now() - 60_000).toISOString();
    const changes = await request(
      `/api/task/changes/${ctx.project.id}?since=${encodeURIComponent(`${since}|`)}`,
      { cookie: ctx.admin }
    );
    expect(changes.status, JSON.stringify(changes.body)).toBe(200);
    const cursor = (changes.body as { nextCursor: string | null }).nextCursor;
    expect(cursor).toBeTruthy();

    const rowsBefore = await history(task.id, { token });
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const repeat = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-progress' },
      token,
    });
    expect(repeat.status, JSON.stringify(repeat.body)).toBe(200);

    const rowsAfter = await history(task.id, { token });
    expect(rowsAfter.filter((row) => row.type === 'status_changed').length).toBe(
      rowsBefore.filter((row) => row.type === 'status_changed').length
    );

    const after = (await request(`/api/task/${task.id}`, { token })).body as Task;
    expect(new Date(after.claimExpiresAt!).getTime()).toBeGreaterThan(
      new Date(before.claimExpiresAt!).getTime()
    );

    // A renewal is not an edit: the delta read several clients poll stays
    // silent, so the board does not resend a task nobody changed.
    const deltas = await request(
      `/api/task/changes/${ctx.project.id}?since=${encodeURIComponent(cursor!)}`,
      { cookie: ctx.admin }
    );
    expect(deltas.status, JSON.stringify(deltas.body)).toBe(200);
    expect((deltas.body as { tasks: Task[] }).tasks).toEqual([]);
  });

  it('still refuses a reviewer that repeats in-review on the task it reviews', async () => {
    const ctx = await setup();
    const coderToken = ctx.token('coding', ctx.coder.id);
    const reviewerToken = ctx.token('code-review', ctx.reviewer.id);
    const task = await ctx.createTask();

    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: coderToken })).status
    ).toBe(200);
    expect(
      (
        await request(`/api/task/status/${task.id}`, {
          method: 'PUT',
          body: { status: 'in-review' },
          token: coderToken,
        })
      ).status
    ).toBe(200);

    // The reviewer takes the review, then tries to re-submit it: the resubmit
    // guard must reject the repeat instead of treating it as a lease renewal.
    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: reviewerToken }))
        .status
    ).toBe(200);
    const resubmit = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-review' },
      token: reviewerToken,
    });
    expect(resubmit.status).toBe(409);

    // A different key still cannot pull the task out of a review another
    // reviewer holds, repeated write or not.
    const hijack = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-progress' },
      token: coderToken,
    });
    expect(hijack.status).toBe(403);
  });

  it('still refuses an agent that advances a task reserved for a person', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const task = await ctx.createTask({ requiredRole: 'human', userId: undefined });

    const advance = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-review' },
      token,
    });
    expect(advance.status).toBe(403);

    const repeat = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'to-do' },
      token,
    });
    // A repeated write is a lease renewal, not a stage advance, so it is not
    // blocked; it also changes nothing.
    expect(repeat.status, JSON.stringify(repeat.body)).toBe(200);
    const after = (await request(`/api/task/${task.id}`, { cookie: ctx.admin })).body as Task;
    expect(after.status).toBe('to-do');
  });

  it('never records a status_changed row whose old and new status match', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const task = await ctx.createTask();

    expect((await request(`/api/task/claim/${task.id}`, { method: 'POST', token })).status).toBe(
      200
    );
    // The claim already recorded the to-do -> in-progress move; the agent then
    // re-affirms in-progress the way a teammate does after a long turn.
    await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-progress' },
      token,
    });
    await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-progress' },
      token,
    });
    await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-review' },
      token,
    });
    await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-review' },
      token,
    });

    const rows = await history(task.id, { token });
    const transitions = rows.filter((row) => row.type === 'status_changed');
    expect(transitions.length).toBe(1);
    for (const row of transitions) {
      const data = row.eventData as { oldStatus?: string; newStatus?: string };
      expect(data.newStatus).not.toBe(data.oldStatus);
    }
    // Exactly one claim record covers the stage move; a repeat adds nothing.
    expect(rows.filter((row) => row.type === 'claimed').length).toBe(1);
  });

  it('records why a claim came back and lets the role reclaim it', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const otherToken = ctx.token('coding', ctx.otherCoder.id);
    const task = await ctx.createTask();

    expect((await request(`/api/task/claim/${task.id}`, { method: 'POST', token })).status).toBe(
      200
    );

    // A key that does not hold the claim cannot release it.
    const foreign = await request(`/api/task/release/${task.id}`, {
      method: 'POST',
      body: { reason: 'delivery_abandoned' },
      token: otherToken,
    });
    expect(foreign.status).toBe(403);

    const released = await request(`/api/task/release/${task.id}`, {
      method: 'POST',
      body: { reason: 'delivery_abandoned', expectClaimedBy: ctx.coder.id },
      token,
    });
    expect(released.status, JSON.stringify(released.body)).toBe(200);
    expect((released.body as Task).status).toBe('to-do');
    expect((released.body as Task).claimedBy).toBeNull();

    const rows = await history(task.id, { token });
    const record = rows.find((row) => row.type === 'released');
    expect(record?.eventData).toMatchObject({ reason: 'delivery_abandoned' });
    expect(record?.actorRole).toBe('coding');
    expect(record?.actorAgentId).toBe(ctx.coder.id);

    // The work is claimable again by the same role, by another agent.
    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token: otherToken })).status
    ).toBe(200);
  });

  it('refuses a release whose expected claimant no longer holds the task', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const task = await ctx.createTask();

    expect((await request(`/api/task/claim/${task.id}`, { method: 'POST', token })).status).toBe(
      200
    );

    // A stale runtime releasing after someone else re-claimed must not win.
    const stale = await request(`/api/task/release/${task.id}`, {
      method: 'POST',
      body: { reason: 'delivery_abandoned', expectClaimedBy: ctx.otherCoder.id },
      token,
    });
    expect(stale.status).toBe(409);

    const after = (await request(`/api/task/${task.id}`, { token })).body as Task;
    expect(after.status).toBe('in-progress');
    expect(after.claimedBy).toBe(ctx.coder.id);
  });
});
