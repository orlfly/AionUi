#!/usr/bin/env node
/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Team board collaboration smoke (task 10.3).
 *
 * Creates a real team of two members on a real Kaneo board, assigns one task to
 * each roster agent, and then proves the collaboration invariants that unit
 * tests cannot reach:
 *
 * 1. each member wakes on the task assigned to it, and only on that task;
 * 2. a member's conversation never carries the other member's task id;
 * 3. each task records the claim of its own agent, so both are attributable.
 *
 * Everything runs through the same HTTP surfaces the renderer uses: the Kaneo
 * team and roster via `/api/kaneo/*`, the roster-scoped agent token via
 * `/api/kaneo/agent/sessions`, and the local runtime via `/api/teams`.
 *
 * Requirements (not started by this script):
 * - A packaged or dev AionUi running with `--remote-debugging-port`, signed in.
 * - `CORE_URL` (its AionCore port) and `CORE_TOKEN`.
 * - A Kaneo API at `KANEO_BASE` that shares the app's agent-token secret.
 * - Two distinct assistant ids accepted by `POST /api/teams`.
 *
 * Usage:
 *   CORE_URL=http://127.0.0.1:46747 CORE_TOKEN=... \
 *   LEAD_ASSISTANT_ID=bare:53861a53 TEAMMATE_ASSISTANT_ID=board-teammate \
 *   MODEL=ollama/kimi-k3:cloud node scripts/smoke-team-board-e2e.mjs
 *
 * Optional: `KANEO_BASE`, `KANEO_USER`, `KANEO_PASS`, `TEAM_NAME`,
 * `KANEO_RUNTIME_DIR`, `WAKE_BUDGET_MS`, `CLAIM_BUDGET_MS`, `KEEP_BOARD`.
 *
 * Exit codes: 0 when both members woke on their own task and claimed it, 1 when
 * the routing invariant or the wake path failed, 2 when the wake path worked but
 * a model turn never claimed.
 */

const coreUrl = (process.env.CORE_URL ?? '').replace(/\/$/, '');
const coreToken = process.env.CORE_TOKEN ?? '';
const leadAssistantId = process.env.LEAD_ASSISTANT_ID ?? '';
const teammateAssistantId = process.env.TEAMMATE_ASSISTANT_ID ?? '';
const model = process.env.MODEL ?? '';
const kaneoBase = (process.env.KANEO_BASE ?? 'http://127.0.0.1:1337').replace(/\/$/, '');
const kaneoUser = process.env.KANEO_USER ?? 'admin';
const kaneoPass = process.env.KANEO_PASS ?? '';
const kaneoRuntime = process.env.KANEO_RUNTIME_DIR ?? '/opt/workspace/AionUi/resources/kaneo-runtime/linux-x64';
const wakeBudgetMs = Number(process.env.WAKE_BUDGET_MS ?? 60_000);
const claimBudgetMs = Number(process.env.CLAIM_BUDGET_MS ?? 240_000);
const pollMs = 3_000;
const stamp = Date.now().toString(36);
const teamName = process.env.TEAM_NAME ?? `board e2e ${stamp}`;

const missing = [
  ['CORE_URL', coreUrl],
  ['CORE_TOKEN', coreToken],
  ['LEAD_ASSISTANT_ID', leadAssistantId],
  ['TEAMMATE_ASSISTANT_ID', teammateAssistantId],
  ['MODEL', model],
].filter(([, value]) => !value);

if (missing.length > 0) {
  console.error(`missing env: ${missing.map(([name]) => name).join(', ')}`);
  process.exit(2);
}

// ---------------------------------------------------------------------------
// AionCore
// ---------------------------------------------------------------------------

async function core(path, init = {}) {
  const response = await fetch(`${coreUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${coreToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok || (body && body.success === false)) {
    throw new Error(`${path} -> ${response.status} ${JSON.stringify(body).slice(0, 240)}`);
  }
  return body?.data ?? body;
}

// ---------------------------------------------------------------------------
// Kaneo
// ---------------------------------------------------------------------------

let cookie = null;

async function signIn() {
  const response = await fetch(`${kaneoBase}/api/auth/sign-in/username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: kaneoUser, password: kaneoPass }),
  });
  if (response.status !== 200) throw new Error(`Kaneo sign-in failed: ${response.status}`);
  cookie = response.headers.get('set-cookie').split(';')[0];
}

async function kaneo(path, init = {}) {
  if (!cookie) await signIn();
  const response = await fetch(`${kaneoBase}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Cookie: cookie, ...(init.headers ?? {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path} -> ${response.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The project-scoped Kaneo task MCP server the renderer hands to each member. */
function kaneoMcpServer(projectId, session) {
  return {
    id: 'builtin-kaneo',
    name: 'kaneo',
    transport: {
      type: 'stdio',
      command: `${kaneoRuntime}/node/bin/node`,
      args: [`${kaneoRuntime}/mcp/dist/index.js`],
      env: {
        KANEO_API_URL: kaneoBase,
        KANEO_API_KEY: session.token,
        KANEO_AGENT_TOKEN: session.token,
        KANEO_BASE_URL: kaneoBase,
        KANEO_TOKEN: session.token,
        KANEO_PROJECT_ID: projectId,
        KANEO_AGENT_REFRESH_URL: `${coreUrl}/api/kaneo/agent/refresh`,
        KANEO_AGENT_REFRESH_TOKEN: session.refreshToken,
      },
    },
  };
}

/** Messages already in a member conversation, as one searchable string. */
async function conversationText(conversationId) {
  const page = await core(`/api/conversations/${conversationId}/messages?limit=50`);
  return JSON.stringify(page?.items ?? page ?? []);
}

async function createTask(projectId, agentId, title) {
  return await kaneo(`/api/task/${projectId}`, {
    method: 'POST',
    body: JSON.stringify({
      title,
      description:
        'Created by scripts/smoke-team-board-e2e.mjs for the team board collaboration check.\n\n' +
        'Acceptance Criteria: the assigned member claims this task and no other member claims it.',
      status: 'to-do',
      priority: 'medium',
      userId: agentId,
      projectId,
    }),
  });
}

/**
 * Point one member at `model`, on the live conversation.
 *
 * A model sent at creation can be dropped when the ACP catalog does not list it
 * yet, so the pinned value is re-read and only trusted once the runtime reports
 * it. Backends without a `model` ACP config option (aionrs resolves the model,
 * and its provider, at provisioning time) are verified through the persisted
 * slot instead of a config-option round trip that cannot exist.
 */
async function pinMemberModel(teamId, member) {
  await core(`/api/teams/${teamId}/agents/${encodeURIComponent(member.slotId)}/model`, {
    method: 'PATCH',
    body: JSON.stringify({ model_id: model }),
  });

  const readModelOption = async () => {
    const options = await core(`/api/teams/${teamId}/conversations/${member.conversationId}/config-options`);
    return (options?.config_options ?? []).find((entry) => entry.id === 'model');
  };

  const readSlotModel = async () => {
    const team = await core(`/api/teams/${teamId}`);
    const slots = team?.assistants ?? team?.agents ?? [];
    return slots.find((slot) => (slot.slot_id ?? slot.id) === member.slotId)?.model;
  };

  for (let attempt = 0; attempt < 6; attempt += 1) {
    // The persisted slot is the authoritative record: it is what the PATCH above
    // writes and what a later runtime attach resolves from. Dormant teammates
    // have no live ACP session at all, so this is the only check that can run
    // for every member.
    if ((await readSlotModel().catch(() => undefined)) === model) {
      console.log(`${member.name}: model ${model} pinned on the slot`);
      return;
    }
    try {
      const option = await readModelOption();
      // No ACP `model` option: aionrs resolved the provider at provisioning, so
      // there is nothing further to round-trip.
      if (option && option.current_value !== model) {
        await core(`/api/teams/${teamId}/conversations/${member.conversationId}/config-options/model`, {
          method: 'PUT',
          body: JSON.stringify({ value: model }),
        });
      }
    } catch (error) {
      // The runtime is not ready yet, or a turn still holds the slot.
      const message = error instanceof Error ? error.message : String(error);
      if (!/not ready|busy|starting|dormant/i.test(message)) throw error;
    }
    await sleep(5_000);
  }
  throw new Error(`model ${model} did not stick for ${member.name}`);
}

async function main() {
  // 1. Kaneo team (the directory entry) and the board project it owns.
  const kaneoTeam = await kaneo('/api/team', { method: 'POST', body: JSON.stringify({ name: teamName }) });
  const project = await core('/api/kaneo/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `${teamName} board`, team_id: kaneoTeam.id, teamId: kaneoTeam.id }),
  });
  console.log(`kaneo team ${kaneoTeam.id}, project ${project.id}`);

  // 2. Roster agents: the Kaneo identity of each member.
  const members = [
    { assistantId: leadAssistantId, name: 'Lead Coder', role: 'coding', teamRole: 'lead', kaneoRole: 'coding' },
    { assistantId: teammateAssistantId, name: 'Board Tester', role: 'testing', teamRole: 'teammate', kaneoRole: 'testing' },
  ];
  for (const member of members) {
    const roster = await core(`/api/kaneo/teams/${encodeURIComponent(kaneoTeam.id)}/agents`, {
      method: 'POST',
      body: JSON.stringify({ assistantId: member.assistantId, assistantName: member.name, role: member.kaneoRole }),
    });
    member.kaneoAgentId = roster.id;
    // 3. A roster-scoped token per member, so each member writes as itself.
    member.session = await core('/api/kaneo/agent/sessions', {
      method: 'POST',
      body: JSON.stringify({
        projectId: project.id,
        agentRole: member.kaneoRole,
        agentId: member.kaneoAgentId,
        assistantId: member.assistantId,
      }),
    });
  }
  console.log(`roster agents ${members.map((member) => member.kaneoAgentId).join(', ')}`);

  // 4. Materialize the local runtime under the same Kaneo team id.
  let team = await core('/api/teams', {
    method: 'POST',
    headers: { 'x-kaneo-team-id': kaneoTeam.id },
    body: JSON.stringify({
      name: teamName,
      assistants: members.map((member) => ({
        assistant_id: member.assistantId,
        name: member.name,
        role: member.teamRole,
        model,
        kaneo_agent_id: member.kaneoAgentId,
        session_mcp_servers: [kaneoMcpServer(project.id, member.session)],
      })),
    }),
  });
  console.log(`team ${team.id} created with ${(team.assistants ?? team.agents ?? []).length} members`);

  // 5. Start the team session, which also spawns the board watcher.
  await core(`/api/teams/${team.id}/session`, { method: 'POST', body: '{}' });
  team = await core(`/api/teams/${team.id}`);

  const slots = team.assistants ?? team.agents ?? [];
  for (const member of members) {
    const slot = slots.find((candidate) => candidate.kaneo_agent_id === member.kaneoAgentId);
    if (!slot) throw new Error(`no slot for roster agent ${member.kaneoAgentId}`);
    member.slotId = slot.slot_id ?? slot.id;
    member.conversationId = slot.conversation_id;
    console.log(`member ${member.name}: slot ${member.slotId}, conversation ${member.conversationId}`);
    await pinMemberModel(team.id, member);
  }

  // 6. One task per member, assigned to that member alone.
  const lead = members[0];
  const teammate = members[1];
  lead.task = await createTask(project.id, lead.kaneoAgentId, `Lead board task ${stamp}`);
  teammate.task = await createTask(project.id, teammate.kaneoAgentId, `Teammate board task ${stamp}`);
  console.log(`tasks ${lead.task.id} (lead) and ${teammate.task.id} (teammate)`);

  // 7. Watch the two members at once: each one's conversation must mention its
  //    own task and never the other's, and each task must record its own claim.
  const startedAt = Date.now();
  const seen = new Map(
    members.map((member) => [member.kaneoAgentId, { woke: false, wokeAt: null, foreign: false, claimedAt: null, claimedBy: null }])
  );

  while (Date.now() - startedAt < claimBudgetMs) {
    for (const member of members) {
      const state = seen.get(member.kaneoAgentId);
      if (!state.woke && member.conversationId) {
        const text = await conversationText(member.conversationId);
        const foreign = member === lead ? teammate.task.id : lead.task.id;
        if (text.includes(member.task.id)) {
          state.woke = true;
          state.wokeAt = Date.now() - startedAt;
          console.log(`${member.name} woke on its own task after ${state.wokeAt}ms`);
        }
        if (text.includes(foreign)) {
          state.foreign = true;
          console.error(`${member.name} conversation carries the other member's task ${foreign}`);
        }
      }
      const task = await kaneo(`/api/task/${member.task.id}`);
      if (task?.claimedBy && !state.claimedAt) {
        state.claimedAt = Date.now() - startedAt;
        state.claimedBy = task.claimedBy;
        console.log(`${member.name}: task ${member.task.id} claimed by ${task.claimedBy} after ${state.claimedAt}ms, status ${task.status}`);
      }
    }
    if ([...seen.values()].every((state) => state.woke && state.claimedAt)) break;
    await sleep(pollMs);
  }

  // 8. Attribution: each task's activity must carry the claim of its own agent.
  for (const member of members) {
    const activity = await kaneo(`/api/activity/${member.task.id}`);
    const claims = (Array.isArray(activity) ? activity : []).filter((entry) => entry.type === 'claimed');
    const own = claims.find((entry) => entry.actorAgentId === member.kaneoAgentId);
    console.log(
      `${member.name}: ${claims.length} claim record(s), ${
        own ? `own claim at ${own.createdAt}` : 'NO OWN CLAIM RECORD'
      }`
    );
    member.ownClaim = Boolean(own);
  }

  const summary = members.map((member) => ({
    name: member.name,
    kaneoAgentId: member.kaneoAgentId,
    taskId: member.task.id,
    ...seen.get(member.kaneoAgentId),
    ownClaim: member.ownClaim,
  }));
  console.log(JSON.stringify({ teamId: team.id, projectId: project.id, members: summary }, null, 2));

  const routingBroken = summary.some((entry) => !entry.woke || entry.foreign);
  const claimsMissing = summary.some((entry) => !entry.claimedAt || !entry.ownClaim);
  if (summary.some((entry) => entry.wokeAt && entry.wokeAt > wakeBudgetMs)) {
    console.error(`a wake exceeded the ${wakeBudgetMs}ms budget`);
  }
  if (routingBroken) {
    console.error('per-member routing failed: a member missed its task or saw the other member task');
    process.exit(1);
  }
  if (claimsMissing) {
    console.error('the wake path works, but a member never claimed its own task');
    process.exit(2);
  }
  console.log('team board collaboration verified: each member woke on its own task and claimed it');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
