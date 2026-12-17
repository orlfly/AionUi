/**
 * Handoff readiness: only the final delivery gates (`ready-for-release` and
 * `in-acceptance`) are handed to a person when no roster agent owns their role.
 * `in-review` and `in-testing` stay with agents, and a transition into an
 * uncovered final gate records the gap without rejecting the move.
 */

import { describe, expect, it } from 'vitest';

const baseUrl = process.env.KANEO_BASE_URL?.replace(/\/$/, '');
const adminUsername = process.env.KANEO_ADMIN_USERNAME;
const adminPassword = process.env.KANEO_ADMIN_PASSWORD;
const enabled = Boolean(baseUrl && adminUsername && adminPassword);

type Json = Record<string, unknown> | unknown[] | null;

type Reply = {
  status: number;
  body: Json;
  cookie: string | null;
};

async function request(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string | null } = {}
): Promise<Reply> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.cookie ? { Cookie: options.cookie } : {}),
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

type BoardTask = {
  id: string;
  status: string;
  handoffRequired?: boolean;
};

type BoardColumn = { slug: string; tasks: BoardTask[] };

type Record_ = {
  type: string;
  eventData: Record<string, unknown> | null;
};

describe.skipIf(!enabled)('Kaneo handoff readiness', () => {
  async function setup(roles: string[]) {
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const signIn = await request('/api/auth/sign-in/username', {
      method: 'POST',
      body: { username: adminUsername, password: adminPassword },
    });
    expect(signIn.status, JSON.stringify(signIn.body)).toBe(200);
    const cookie = signIn.cookie!;

    const team = (
      await request('/api/team', { method: 'POST', body: { name: `Handoff ${suffix}` }, cookie })
    ).body as { id: string };

    const project = (
      await request('/api/project', {
        method: 'POST',
        body: { name: `Handoff ${suffix}`, teamId: team.id, icon: 'g', slug: `handoff-${suffix}` },
        cookie,
      })
    ).body as { id: string };

    const agentIds = new Map<string, string>();
    for (const role of roles) {
      const reply = await request(`/api/team/${team.id}/agents`, {
        method: 'POST',
        body: {
          assistantId: `assistant-${role}-${suffix}`,
          assistantName: role,
          role,
        },
        cookie,
      });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      agentIds.set(role, (reply.body as { id: string }).id);
    }

    const createTask = async (body: Record<string, unknown> = {}) => {
      const reply = await request(`/api/task/${project.id}`, {
        method: 'POST',
        body: {
          title: `Handoff task ${suffix}`,
          description: '## Acceptance Criteria\n\n- [ ] ready',
          status: 'to-do',
          priority: 'medium',
          ...body,
        },
        cookie,
      });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      return reply.body as BoardTask;
    };

    const boardTask = async (taskId: string): Promise<BoardTask> => {
      const reply = await request(`/api/task/tasks/${project.id}`, { cookie });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      const data = (reply.body as { data: { columns: BoardColumn[] } }).data;
      const found = data.columns
        .flatMap((column) => column.tasks)
        .find((task) => task.id === taskId);
      expect(found, 'task missing from the board read').toBeTruthy();
      return found!;
    };

    const records = async (taskId: string): Promise<Record_[]> => {
      const reply = await request(`/api/activity/${taskId}`, { cookie });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      return reply.body as Record_[];
    };

    return { cookie, team, project, agentIds, createTask, boardTask, records };
  }

  it('flags only final gates no roster agent owns', async () => {
    const ctx = await setup(['coding', 'testing']);
    const review = await ctx.createTask({ status: 'in-review' });
    const testing = await ctx.createTask({ status: 'in-testing' });
    const release = await ctx.createTask({ status: 'ready-for-release' });
    const acceptance = await ctx.createTask({ status: 'in-acceptance' });

    expect((await ctx.boardTask(review.id)).handoffRequired).toBe(false);
    expect((await ctx.boardTask(testing.id)).handoffRequired).toBe(false);
    expect((await ctx.boardTask(release.id)).handoffRequired).toBe(true);
    expect((await ctx.boardTask(acceptance.id)).handoffRequired).toBe(true);
  });

  it('never flags a single-agent project', async () => {
    const ctx = await setup(['coding']);
    const release = await ctx.createTask({ status: 'ready-for-release' });
    expect((await ctx.boardTask(release.id)).handoffRequired).toBe(false);
  });

  it('does not flag a covered stage that is still held by the previous role', async () => {
    const ctx = await setup(['coding', 'devops']);
    // The task enters ready-for-release while the coding agent is still its
    // assignee: the devops agent on the roster is about to claim it, so nobody
    // needs a person here.
    const task = await ctx.createTask({
      status: 'ready-for-release',
      requiredRole: 'devops',
      userId: ctx.agentIds.get('coding'),
    });

    expect((await ctx.boardTask(task.id)).handoffRequired).toBe(false);
  });

  it('records the gap when a transition enters an uncovered final gate', async () => {
    const ctx = await setup(['coding', 'testing']);
    const task = await ctx.createTask();

    const moved = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'ready-for-release' },
      cookie: ctx.cookie,
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);

    const rows = await ctx.records(task.id);
    const gap = rows.find((row) => row.type === 'handoff_required');
    expect(gap, 'no handoff_required record').toBeTruthy();
    expect(gap?.eventData).toMatchObject({ status: 'ready-for-release', role: 'devops' });
  });

  it('does not record a gap when an earlier gate has no roster owner', async () => {
    const ctx = await setup(['coding', 'testing']);
    const task = await ctx.createTask();

    const moved = await request(`/api/task/status/${task.id}`, {
      method: 'PUT',
      body: { status: 'in-review' },
      cookie: ctx.cookie,
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);

    const rows = await ctx.records(task.id);
    expect(rows.find((row) => row.type === 'handoff_required')).toBeUndefined();
  });
});
