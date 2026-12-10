/**
 * Agent identity: `GET /api/user/me`.
 *
 * The Kanban MCP `whoami` tool calls this route with the agent token, and the
 * `kaneo-*` skills use it to decide what the agent may report. Without the route
 * every agent spends its turn guessing who it is, so this pins both credential
 * kinds and the rejection path.
 *
 * Runs only when a Kaneo API with the shared agent-token secret is reachable.
 */

import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const baseUrl = process.env.KANEO_BASE_URL?.replace(/\/$/, '');
const adminUsername = process.env.KANEO_ADMIN_USERNAME;
const adminPassword = process.env.KANEO_ADMIN_PASSWORD;
const tokenSecret = process.env.KANEO_AGENT_TOKEN_SECRET;
const enabled = Boolean(baseUrl && adminUsername && adminPassword && tokenSecret);

type Json = Record<string, unknown> | unknown[] | null;

async function request(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string | null; token?: string } = {}
): Promise<{ status: number; body: Json; cookie: string | null }> {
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

function mintToken(input: { userId: string; projectId: string; role: string; agentId: string }): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    iss: 'aioncore',
    aud: 'kaneo',
    sub: input.userId,
    jti: `identity-test-${now}-${Math.random().toString(36).slice(2)}`,
    projectId: input.projectId,
    agentRole: input.role,
    agentId: input.agentId,
    exp: now + 3600,
  });
  const data = `${header}.${payload}`;
  const signature = createHmac('sha256', tokenSecret!).update(data).digest('base64url');
  return `${data}.${signature}`;
}

describe.skipIf(!enabled)('agent identity', () => {
  async function setup() {
    const suffix = Date.now().toString(36);
    const signIn = await request('/api/auth/sign-in/username', {
      method: 'POST',
      body: { username: adminUsername, password: adminPassword },
    });
    expect(signIn.status).toBe(200);
    const admin = signIn.cookie!;

    const team = (
      await request('/api/team', { method: 'POST', body: { name: `Identity ${suffix}` }, cookie: admin })
    ).body as { id: string };

    const project = (
      await request('/api/project', {
        method: 'POST',
        body: { name: `Identity ${suffix}`, teamId: team.id, icon: 'g', slug: `identity-${suffix}` },
        cookie: admin,
      })
    ).body as { id: string };

    const agent = (
      await request(`/api/team/${team.id}/agents`, {
        method: 'POST',
        body: { assistantId: `identity-${suffix}`, assistantName: 'Identity Agent', role: 'coding' },
        cookie: admin,
      })
    ).body as { id: string; localAssistantId: string; role: string };

    const session = (await request('/api/auth/get-session', { cookie: admin })).body as {
      user: { id: string; email: string };
    };

    return { admin, agent, project, user: session.user };
  }

  it('resolves an agent token to the roster agent it acts as', async () => {
    const { admin, agent, project, user } = await setup();
    const token = mintToken({
      userId: user.id,
      projectId: project.id,
      role: agent.role,
      agentId: agent.id,
    });

    const reply = await request('/api/user/me', { token });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const body = reply.body as { id: string; name: string; email: string; role: string | null };
    expect(body.id).toBe(agent.id);
    expect(body.name).toBe('Identity Agent');
    expect(body.role).toBe('coding');
    expect(body.email).toBe(user.email);

    // The same token still reads the board it is bound to, so identity never
    // becomes a credential widening: the token's own scope still applies.
    const board = await request(`/api/task/tasks/${project.id}`, { token });
    expect(board.status).toBe(200);
    void admin;
  });

  it('resolves a session to the signed-in user', async () => {
    const { admin, user } = await setup();
    const reply = await request('/api/user/me', { cookie: admin });
    expect(reply.status).toBe(200);
    const body = reply.body as { id: string; email: string; role: string | null };
    expect(body.id).toBe(user.id);
    expect(body.email).toBe(user.email);
    expect(body.role).toBeNull();
  });

  it('rejects a caller without credentials', async () => {
    await setup();
    const reply = await request('/api/user/me');
    expect(reply.status).toBe(401);
  });
});
