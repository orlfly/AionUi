/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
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
  return {
    status: response.status,
    body,
    cookie: setCookie ? setCookie.split(';')[0] : null,
  };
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

describe.skipIf(!enabled)('Kaneo team lifecycle', () => {
  it('creates a team, adds an agent, invites a user, and gates projects to the owner', async () => {
    const suffix = Date.now().toString(36);
    const admin = await signIn(adminUsername!, adminPassword!);

    const createdTeam = await request('/api/team', {
      method: 'POST',
      body: { name: `Integration ${suffix}` },
      cookie: admin,
    });
    expect(createdTeam.status).toBe(200);
    const team = createdTeam.body as { id: string; role: string };
    expect(team.role).toBe('owner');

    const list = await request('/api/team', { cookie: admin });
    expect(list.status).toBe(200);
    const owned = (list.body as Array<{ id: string; role: string }>).find((item) => item.id === team.id);
    expect(owned?.role).toBe('owner');

    const detail = await request(`/api/team/${team.id}`, { cookie: admin });
    expect(detail.status).toBe(200);
    expect((detail.body as { role: string }).role).toBe('owner');

    const selfInvite = await request(`/api/team/${team.id}/invitations`, {
      method: 'POST',
      body: { email: `${adminUsername}@example.com` },
      cookie: admin,
    });
    expect([400, 404]).toContain(selfInvite.status);

    const unknownInvite = await request(`/api/team/${team.id}/invitations`, {
      method: 'POST',
      body: { email: `missing-${suffix}@example.com` },
      cookie: admin,
    });
    expect(unknownInvite.status).toBe(404);

    const addedAgent = await request(`/api/team/${team.id}/agents`, {
      method: 'POST',
      body: { assistantId: `assistant-${suffix}`, assistantName: `Owner Assistant ${suffix}` },
      cookie: admin,
    });
    expect(addedAgent.status).toBe(200);

    const duplicate = await request(`/api/team/${team.id}/agents`, {
      method: 'POST',
      body: { assistantId: `assistant-${suffix}`, assistantName: `Owner Assistant ${suffix}` },
      cookie: admin,
    });
    expect(duplicate.status).toBe(409);

    const username = `invitee_${suffix}`;
    const email = `${username}@example.com`;
    const password = 'IntegrationPass123!';
    const createdUser = await request('/api/admin/users', {
      method: 'POST',
      body: { username, name: `Invitee ${suffix}`, email, password },
      cookie: admin,
    });
    expect(createdUser.status, JSON.stringify(createdUser.body)).toBe(201);

    const invite = await request(`/api/team/${team.id}/invitations`, {
      method: 'POST',
      body: { email },
      cookie: admin,
    });
    expect(invite.status).toBe(200);
    const invitation = invite.body as { id: string };

    const duplicateInvite = await request(`/api/team/${team.id}/invitations`, {
      method: 'POST',
      body: { email },
      cookie: admin,
    });
    expect(duplicateInvite.status).toBe(409);

    const invitee = await signIn(username, password);

    const inbox = await request('/api/team/invitations', { cookie: invitee });
    expect(inbox.status).toBe(200);
    expect((inbox.body as Array<{ id: string }>).some((item) => item.id === invitation.id)).toBe(true);

    const accepted = await request(`/api/team/invitations/${invitation.id}/accept`, {
      method: 'POST',
      body: { assistantId: `assistant-${suffix}-invitee`, assistantName: `Invitee Assistant ${suffix}` },
      cookie: invitee,
    });
    expect(accepted.status).toBe(200);

    const reuse = await request(`/api/team/invitations/${invitation.id}/accept`, {
      method: 'POST',
      body: { assistantId: `assistant-${suffix}-invitee`, assistantName: `Invitee Assistant ${suffix}` },
      cookie: invitee,
    });
    expect(reuse.status).toBe(409);

    const roster = await request(`/api/team/${team.id}/agents`, { cookie: admin });
    expect(roster.status).toBe(200);
    const agents = roster.body as Array<{ name: string; isMine: boolean }>;
    expect(agents).toHaveLength(2);

    const memberTeams = await request('/api/team', { cookie: invitee });
    expect(memberTeams.status).toBe(200);
    const memberView = (memberTeams.body as Array<{ id: string; role: string }>).find((item) => item.id === team.id);
    expect(memberView?.role).toBe('member');

    const memberDetail = await request(`/api/team/${team.id}`, { cookie: invitee });
    expect(memberDetail.status).toBe(200);
    expect((memberDetail.body as { role: string }).role).toBe('member');

    const deniedRename = await request(`/api/team/${team.id}`, {
      method: 'PATCH',
      body: { name: `Denied ${suffix}` },
      cookie: invitee,
    });
    expect(deniedRename.status).toBe(403);

    const renamed = await request(`/api/team/${team.id}`, {
      method: 'PATCH',
      body: { name: `Integration renamed ${suffix}` },
      cookie: admin,
    });
    expect(renamed.status).toBe(200);
    expect((renamed.body as { name: string }).name).toBe(`Integration renamed ${suffix}`);

    const deniedProject = await request('/api/project', {
      method: 'POST',
      body: { name: 'Denied', icon: '📋', slug: `denied-${suffix}`, teamId: team.id },
      cookie: invitee,
    });
    expect(deniedProject.status).toBe(403);

    const deniedInvite = await request(`/api/team/${team.id}/invitations`, {
      method: 'POST',
      body: { email: adminUsername },
      cookie: invitee,
    });
    expect(deniedInvite.status).toBe(403);

    const project = await request('/api/project', {
      method: 'POST',
      body: { name: `Project ${suffix}`, icon: '📋', slug: `project-${suffix}`, teamId: team.id },
      cookie: admin,
    });
    expect(project.status, JSON.stringify(project.body)).toBe(200);
    const projectRow = project.body as { teamId: string };
    expect(projectRow.teamId).toBe(team.id);

    const projects = await request(`/api/project?teamId=${team.id}`, { cookie: admin });
    expect(projects.status).toBe(200);
    expect((projects.body as Array<{ id: string }>).length).toBe(1);

    const deniedProjectUpdate = await request(`/api/project/${(project.body as { id: string }).id}`, {
      method: 'PUT',
      body: {
        name: 'Denied update',
        icon: '📋',
        slug: `denied-${suffix}`,
        description: '',
        isPublic: false,
      },
      cookie: invitee,
    });
    expect(deniedProjectUpdate.status).toBe(403);

    const teamWithProject = await request(`/api/team/${team.id}`, { method: 'DELETE', cookie: admin });
    expect(teamWithProject.status).toBe(409);

    const leave = await request('/api/team/leave', {
      method: 'POST',
      body: { assistantId: `assistant-${suffix}-invitee` },
      cookie: invitee,
    });
    expect(leave.status).toBe(200);
    expect((leave.body as { leftTeams: string[] }).leftTeams).toContain(team.id);

    const afterLeave = await request(`/api/team/${team.id}/agents`, { cookie: admin });
    expect((afterLeave.body as Array<unknown>)).toHaveLength(1);

    const removed = await request(`/api/team/${team.id}/agents/${(addedAgent.body as { id: string }).id}`, {
      method: 'DELETE',
      cookie: admin,
    });
    expect(removed.status).toBe(200);

    const emptyRoster = await request(`/api/team/${team.id}/agents`, { cookie: admin });
    expect((emptyRoster.body as Array<unknown>)).toHaveLength(0);

    const deletedProject = await request(`/api/project/${(project.body as { id: string }).id}`, {
      method: 'DELETE',
      cookie: admin,
    });
    expect(deletedProject.status).toBe(200);

    const deletedTeam = await request(`/api/team/${team.id}`, { method: 'DELETE', cookie: admin });
    expect(deletedTeam.status).toBe(200);

    const missingTeam = await request(`/api/team/${team.id}`, { cookie: admin });
    expect([403, 404]).toContain(missingTeam.status);
  });
});
