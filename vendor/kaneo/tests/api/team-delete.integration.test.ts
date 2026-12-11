/**
 * Team deletion: a plain delete refuses while the team owns an active project,
 * and `cascade=true` deletes the team with its boards instead of dead-ending.
 */

import { describe, expect, it } from 'vitest';

const baseUrl = process.env.KANEO_BASE_URL?.replace(/\/$/, '');
const adminUsername = process.env.KANEO_ADMIN_USERNAME;
const adminPassword = process.env.KANEO_ADMIN_PASSWORD;
const enabled = Boolean(baseUrl && adminUsername && adminPassword);

async function signIn(): Promise<string> {
  const response = await fetch(`${baseUrl}/api/auth/sign-in/username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: adminUsername, password: adminPassword }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers.get('set-cookie');
  expect(cookie).toBeTruthy();
  return cookie!.split(';')[0];
}

async function request(
  cookie: string,
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

describe.skipIf(!enabled)('Kaneo team deletion', () => {
  async function setup() {
    const cookie = await signIn();
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const team = (
      await request(cookie, '/api/team', { method: 'POST', body: { name: `Delete ${suffix}` } })
    ).body as { id: string };
    const project = (
      await request(cookie, '/api/project', {
        method: 'POST',
        body: { name: `Delete ${suffix}`, teamId: team.id, icon: 'g', slug: `delete-${suffix}` },
      })
    ).body as { id: string };
    return { cookie, team, project };
  }

  it('refuses a plain delete while the team still owns an active project', async () => {
    const ctx = await setup();

    const refused = await request(ctx.cookie, `/api/team/${ctx.team.id}`, { method: 'DELETE' });
    expect(refused.status).toBe(409);
    // The refusal comes back as plain text, which is what the desktop shows.
    expect(String(refused.body)).toContain('active projects');

    const teams = (await request(ctx.cookie, '/api/team')).body as Array<{ id: string }>;
    expect(teams.some((team) => team.id === ctx.team.id)).toBe(true);

    // Leave the service clean for the next case.
    await request(ctx.cookie, `/api/team/${ctx.team.id}?cascade=true`, { method: 'DELETE' });
  });

  it('deletes the team and its projects when the caller asks for the cascade', async () => {
    const ctx = await setup();

    const deleted = await request(ctx.cookie, `/api/team/${ctx.team.id}?cascade=true`, { method: 'DELETE' });
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);

    const teams = (await request(ctx.cookie, '/api/team')).body as Array<{ id: string }>;
    expect(teams.some((team) => team.id === ctx.team.id)).toBe(false);

    const project = await request(ctx.cookie, `/api/project/${ctx.project.id}`);
    expect(project.status).toBeGreaterThanOrEqual(400);
  });
});
