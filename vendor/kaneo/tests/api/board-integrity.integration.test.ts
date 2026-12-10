/**
 * Board collaboration integrity: durable records, gate guards, project scope,
 * claim leases, idempotent roster adds, and incremental reads.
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
    jti: `board-test-${input.role}-${now}-${Math.random().toString(36).slice(2)}`,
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
  projectId: string | null;
  type: string;
  userId: string | null;
  agentKeyId: string | null;
  actorRole: string | null;
  actorAgentId: string | null;
  source: string | null;
  eventData: Record<string, unknown> | null;
};

type Task = {
  id: string;
  status: string;
  claimedBy: string | null;
  claimExpiresAt: string | null;
  stalled: boolean;
};

describe.skipIf(!enabled)('Kaneo board collaboration integrity', () => {
  async function setup() {
    const suffix = Date.now().toString(36);
    const admin = await signIn(adminUsername!, adminPassword!);

    const team = (
      await request('/api/team', {
        method: 'POST',
        body: { name: `Integrity ${suffix}` },
        cookie: admin,
      })
    ).body as { id: string };

    const project = (
      await request('/api/project', {
        method: 'POST',
        body: { name: `Integrity ${suffix}`, teamId: team.id, icon: 'g', slug: `integrity-${suffix}` },
        cookie: admin,
      })
    ).body as { id: string };

    const otherProject = (
      await request('/api/project', {
        method: 'POST',
        body: {
          name: `Integrity other ${suffix}`,
          teamId: team.id,
          icon: 'g',
          slug: `integrity-other-${suffix}`,
        },
        cookie: admin,
      })
    ).body as { id: string };

    const addAgent = async (role: string) => {
      // Each call needs its own assistant id: the roster add is idempotent, so
      // reusing one would return the same agent key for both callers.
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
    const token = (role: string, agentId: string) =>
      mintToken({ userId: coder.ownerUserId, projectId: project.id, role, agentId });

    const createTask = async (body: Record<string, unknown>) => {
      const reply = await request(`/api/task/${project.id}`, {
        method: 'POST',
        body: {
          title: 'Integrity task',
          description: '## Acceptance Criteria\n\n- [ ] works',
          status: 'to-do',
          priority: 'medium',
          ...body,
        },
        cookie: admin,
      });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      return reply.body as Task;
    };

    return { admin, team, project, otherProject, coder, otherCoder, token, createTask, suffix };
  }

  async function history(
    taskId: string,
    credentials: { token?: string; cookie?: string } = {}
  ): Promise<Record_[]> {
    const reply = await request(`/api/activity/${taskId}`, credentials);
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    return reply.body as Record_[];
  }

  it('records every mutation with its actor and survives deletion', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const task = await ctx.createTask({ requiredRole: 'coding', userId: ctx.coder.id });

    const created = await history(task.id, { cookie: ctx.admin });
    expect(created.some((row) => row.type === 'created')).toBe(true);

    expect(
      (await request(`/api/task/claim/${task.id}`, { method: 'POST', token })).status
    ).toBe(200);

    expect(
      (
        await request(`/api/task/status/${task.id}`, {
          method: 'PUT',
          body: { status: 'in-review' },
          token,
        })
      ).status
    ).toBe(200);

    expect(
      (
        await request(`/api/task/priority/${task.id}`, {
          method: 'PUT',
          body: { priority: 'high' },
          token,
        })
      ).status
    ).toBe(200);

    const rows = await history(task.id, { token });
    const claimed = rows.find((row) => row.type === 'claimed');
    expect(claimed?.agentKeyId).toBeTruthy();
    expect(claimed?.actorRole).toBe('coding');
    expect(claimed?.actorAgentId).toBe(ctx.coder.id);
    // Claim is one record for the whole mutation, including the stage move.
    expect(claimed?.eventData).toMatchObject({ oldStatus: 'to-do', newStatus: 'in-progress' });

    const transition = rows.find((row) => row.type === 'status_changed');
    expect(transition?.eventData).toMatchObject({
      oldStatus: 'in-progress',
      newStatus: 'in-review',
    });
    expect(transition?.actorRole).toBe('coding');

    const priority = rows.find((row) => row.type === 'priority_changed');
    expect(priority?.eventData).toMatchObject({ oldPriority: 'medium', newPriority: 'high' });

    expect((await request(`/api/task/${task.id}`, { method: 'DELETE', cookie: ctx.admin })).status).toBe(
      200
    );

    const projectFeed = await request(`/api/activity/project/${ctx.project.id}?limit=200`, {
      cookie: ctx.admin,
    });
    expect(projectFeed.status).toBe(200);
    const deleted = (projectFeed.body as { items: Record_[] }).items.find(
      (row) => row.type === 'deleted'
    );
    expect(deleted).toBeTruthy();
    expect(deleted?.taskId).toBeNull();
    expect(deleted?.projectId).toBe(ctx.project.id);
    expect(deleted?.eventData).toMatchObject({ deletedTaskId: task.id });
  });

  it('refuses an agent move that would change the stage', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const task = await ctx.createTask({ requiredRole: 'coding', userId: ctx.coder.id });

    const moved = await request(`/api/task/move/${task.id}`, {
      method: 'PUT',
      body: { destinationProjectId: ctx.otherProject.id, destinationStatus: 'done' },
      token,
    });
    expect(moved.status).toBe(403);

    const stillThere = await request(`/api/task/${task.id}`, { token });
    expect((stillThere.body as Task).status).toBe('to-do');
  });

  it('refuses a bulk stage change from an agent', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const task = await ctx.createTask({ requiredRole: 'coding', userId: ctx.coder.id });

    const reply = await request('/api/task/bulk', {
      method: 'PATCH',
      body: { taskIds: [task.id], operation: 'updateStatus', value: 'done' },
      token,
    });
    expect(reply.status).toBe(403);
  });

  it('rejects a project-bound key on another project', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const foreign = (
      await request(`/api/task/${ctx.otherProject.id}`, {
        method: 'POST',
        body: {
          title: 'Foreign project task',
          description: '## Acceptance Criteria\n\n- [ ] works',
          status: 'to-do',
          priority: 'medium',
        },
        cookie: ctx.admin,
      })
    ).body as Task;

    const read = await request(`/api/task/${foreign.id}`, { token });
    expect(read.status).toBe(403);

    const write = await request(`/api/task/claim/${foreign.id}`, { method: 'POST', token });
    expect(write.status).toBe(403);
  });

  it('sets a lease on claim and renews it for the holder only', async () => {
    const ctx = await setup();
    const token = ctx.token('coding', ctx.coder.id);
    const otherToken = ctx.token('coding', ctx.otherCoder.id);
    const task = await ctx.createTask({ requiredRole: 'coding', userId: ctx.coder.id });

    expect((await request(`/api/task/claim/${task.id}`, { method: 'POST', token })).status).toBe(
      200
    );
    const claimed = (await request(`/api/task/${task.id}`, { token })).body as Task;
    expect(claimed.claimExpiresAt).toBeTruthy();
    expect(claimed.stalled).toBe(false);

    expect(
      (await request(`/api/task/claim/${task.id}/renew`, { method: 'POST', token })).status
    ).toBe(200);
    expect(
      (await request(`/api/task/claim/${task.id}/renew`, { method: 'POST', token: otherToken }))
        .status
    ).toBe(409);
  });

  it('lets exactly one of two agent keys claim the same task', async () => {
    const ctx = await setup();
    const first = ctx.token('coding', ctx.coder.id);
    const second = ctx.token('coding', ctx.otherCoder.id);
    const task = await ctx.createTask({ requiredRole: 'coding', userId: ctx.coder.id });

    // Two clients see the same board at the same time and both try to take it.
    const [left, right] = await Promise.all([
      request(`/api/task/claim/${task.id}`, { method: 'POST', token: first }),
      request(`/api/task/claim/${task.id}`, { method: 'POST', token: second }),
    ]);

    expect([left.status, right.status].sort()).toEqual([200, 409]);

    // The loser wrote nothing: one claim record, one holder.
    const rows = await history(task.id, { cookie: ctx.admin });
    const claims = rows.filter((row) => row.type === 'claimed');
    expect(claims).toHaveLength(1);

    const winner = left.status === 200 ? first : second;
    const claimed = (await request(`/api/task/${task.id}`, { token: winner })).body as Task;
    expect(claimed.status).toBe('in-progress');

    // The transition record shows the task was taken once, by the winner.
    expect(claims[0]?.eventData).toMatchObject({
      oldStatus: 'to-do',
      newStatus: 'in-progress',
    });
  });

  it('treats a repeated roster add as idempotent', async () => {
    const ctx = await setup();
    const body = {
      assistantId: `assistant-repeat-${ctx.suffix}`,
      assistantName: 'repeat',
      role: 'coding',
    };
    const first = await request(`/api/team/${ctx.team.id}/agents`, {
      method: 'POST',
      body,
      cookie: ctx.admin,
    });
    const second = await request(`/api/team/${ctx.team.id}/agents`, {
      method: 'POST',
      body,
      cookie: ctx.admin,
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect((first.body as { id: string }).id).toBe((second.body as { id: string }).id);

    const roster = await request(`/api/team/${ctx.team.id}/agents`, { cookie: ctx.admin });
    const matching = (roster.body as Array<{ id: string }>).filter(
      (agent) => agent.id === (first.body as { id: string }).id
    );
    expect(matching).toHaveLength(1);
  });

  it('returns only changed tasks and reports removals', async () => {
    const ctx = await setup();
    const first = await ctx.createTask({ title: 'Changes one' });
    const second = await ctx.createTask({ title: 'Changes two' });

    const initial = await request(`/api/task/changes/${ctx.project.id}`, { cookie: ctx.admin });
    expect((initial.body as { resync: boolean }).resync).toBe(true);

    const warm = await request(
      `/api/task/changes/${ctx.project.id}?since=${encodeURIComponent(`${new Date().toISOString()}|0`)}`,
      { cookie: ctx.admin }
    );
    expect(warm.status).toBe(200);

    expect(
      (
        await request(`/api/task/priority/${second.id}`, {
          method: 'PUT',
          body: { priority: 'urgent' },
          cookie: ctx.admin,
        })
      ).status
    ).toBe(200);

    const changed = await request(
      `/api/task/changes/${ctx.project.id}?since=${encodeURIComponent(`${new Date(Date.now() - 60000).toISOString()}|`)}`,
      { cookie: ctx.admin }
    );
    expect(changed.status).toBe(200);
    const payload = changed.body as { tasks: Array<{ id: string }> };
    expect(payload.tasks.some((task_) => task_.id === second.id)).toBe(true);

    expect(
      (await request(`/api/task/${first.id}`, { method: 'DELETE', cookie: ctx.admin })).status
    ).toBe(200);

    const afterDelete = await request(
      `/api/task/changes/${ctx.project.id}?since=${encodeURIComponent(`${new Date(Date.now() - 60000).toISOString()}|`)}`,
      { cookie: ctx.admin }
    );
    const deletionPayload = afterDelete.body as { removed: string[] };
    expect(deletionPayload.removed).toContain(first.id);
  });
});
