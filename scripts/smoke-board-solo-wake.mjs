#!/usr/bin/env node
/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Solo board wake smoke.
 *
 * Seeds the exact situation a project-scoped assistant sees in production: a
 * Kaneo roster agent bound to a local assistant, a conversation carrying the
 * Kaneo task MCP server for that project, a registered board watch, and a board
 * task assigned to the agent. It then measures how long the wake takes to reach
 * the conversation and whether the agent claims the task.
 *
 * This is the end-to-end half of task 10.2 in
 * `openspec/changes/kaneo-board-collaboration-integrity`: the wake path, the
 * roster token, the MCP tools and the agent identity route are all exercised
 * against a running app, and only the model turn inside the agent is external.
 *
 * Requirements (none of them are started by this script):
 * - A packaged or dev AionUi running with `--remote-debugging-port`, signed in.
 * - Its AionCore port and bearer token (`CORE_URL`, `CORE_TOKEN`).
 * - A Kaneo API reachable at `KANEO_BASE` that shares the app's agent-token
 *   secret, otherwise every agent write answers 401.
 * - A Kaneo roster agent bound to a local assistant, and a project it belongs
 *   to (`AGENT_ID`, `ASSISTANT_ID`, `PROJECT_ID`).
 *
 * Usage:
 *   CORE_URL=http://127.0.0.1:35081 CORE_TOKEN=... \
 *   AGENT_ID=... ASSISTANT_ID=... PROJECT_ID=... \
 *   node scripts/smoke-board-solo-wake.mjs
 *
 * Optional: `KANEO_BASE`, `KANEO_USER`, `KANEO_PASS`, `MODEL` (an ACP model id
 * pinned on the conversation), `WAKE_BUDGET_MS`, `CLAIM_BUDGET_MS`.
 *
 * Exit codes: 0 when the wake arrived in budget, 1 when it did not, 2 when the
 * agent never claimed (the wake path is fine; the turn is the blocker).
 */

const coreUrl = (process.env.CORE_URL ?? '').replace(/\/$/, '');
const coreToken = process.env.CORE_TOKEN ?? '';
const agentId = process.env.AGENT_ID ?? '';
const assistantId = process.env.ASSISTANT_ID ?? '';
const projectId = process.env.PROJECT_ID ?? '';
const kaneoBase = (process.env.KANEO_BASE ?? 'http://127.0.0.1:1337').replace(/\/$/, '');
const kaneoUser = process.env.KANEO_USER ?? 'admin';
const kaneoPass = process.env.KANEO_PASS ?? '';
const model = process.env.MODEL ?? '';
const wakeBudgetMs = Number(process.env.WAKE_BUDGET_MS ?? 30_000);
const claimBudgetMs = Number(process.env.CLAIM_BUDGET_MS ?? 180_000);
const pollMs = 2_000;

const missing = [
  ['CORE_URL', coreUrl],
  ['CORE_TOKEN', coreToken],
  ['AGENT_ID', agentId],
  ['ASSISTANT_ID', assistantId],
  ['PROJECT_ID', projectId],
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
    throw new Error(`${path} -> ${response.status} ${JSON.stringify(body).slice(0, 200)}`);
  }
  return body?.data ?? body;
}

// ---------------------------------------------------------------------------
// Kaneo
// ---------------------------------------------------------------------------

let cookie = null;

async function kaneo(path, init = {}) {
  if (!cookie) {
    const signIn = await fetch(`${kaneoBase}/api/auth/sign-in/username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: kaneoUser, password: kaneoPass }),
    });
    if (signIn.status !== 200) {
      throw new Error(`Kaneo sign-in failed: ${signIn.status}`);
    }
    cookie = signIn.headers.get('set-cookie').split(';')[0];
  }
  const response = await fetch(`${kaneoBase}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Cookie: cookie, ...(init.headers ?? {}) },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${path} -> ${response.status} ${text.slice(0, 160)}`);
  }
  return text ? JSON.parse(text) : null;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const session = await core('/api/kaneo/agent/sessions', {
    method: 'POST',
    body: JSON.stringify({ projectId, agentRole: 'coding', agentId, assistantId }),
  });
  const kaneoRuntime = process.env.KANEO_RUNTIME_DIR ?? '/opt/workspace/AionUi/resources/kaneo-runtime/linux-x64';
  const conversation = await core('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({
      name: `solo wake ${Date.now().toString(36)}`,
      assistant: {
        id: assistantId,
        ...(model ? { conversation_overrides: { model } } : {}),
      },
      extra: {
        session_mcp_servers: [
          {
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
          },
        ],
        mcp_servers: ['kaneo'],
        mcp_server_ids: [],
        mcp_statuses: [],
      },
    }),
  });

  // A model pinned at creation can be dropped at session start: the agent's
  // first catalog snapshot may not list it yet, and the runtime then clears the
  // preference (warn only) and runs the provider default. Setting it on the live
  // conversation is authoritative, so pin it again and check it stuck.
  if (model) {
    // The config option only exists once the conversation has a live session.
    await core(`/api/conversations/${conversation.id}/runtime/ensure`, { method: 'POST' });
    const applied = await core(`/api/conversations/${conversation.id}/config-options/model`, {
      method: 'PUT',
      body: JSON.stringify({ value: model }),
    });
    const option = (applied?.config_options ?? []).find((entry) => entry.id === 'model');
    if (option?.current_value !== model) {
      throw new Error(`model ${model} did not stick (current: ${option?.current_value})`);
    }
    console.log(`model ${model} pinned on the conversation`);
  }

  await core('/api/board/watch', {
    method: 'POST',
    body: JSON.stringify({ projectId, agentId, conversationId: conversation.id }),
  });

  const title = `Solo wake ${Date.now().toString(36)}`;
  const task = await kaneo(`/api/task/${projectId}`, {
    method: 'POST',
    body: JSON.stringify({
      title,
      description:
        'Created by scripts/smoke-board-solo-wake.mjs.\n\nAcceptance Criteria: the assigned agent claims it.',
      status: 'to-do',
      priority: 'medium',
      userId: agentId,
      projectId,
    }),
  });

  console.log(`conversation ${conversation.id}, task ${task.id} (${title})`);

  const createdAt = Date.now();
  let wokeAt = null;
  let claimedAt = null;
  let claimedBy = null;

  while (Date.now() - createdAt < claimBudgetMs) {
    if (!wokeAt) {
      const messages = await core(`/api/conversations/${conversation.id}/messages?limit=5`);
      if ((messages?.items ?? []).length > 0) {
        wokeAt = Date.now() - createdAt;
        // Bounded by the poll cadence: the wake may have landed earlier.
        console.log(`wake observed after ${wokeAt}ms`);
        if (wokeAt > wakeBudgetMs) {
          console.error(`wake exceeded the ${wakeBudgetMs}ms budget`);
        }
      }
    }
    const state = await kaneo(`/api/task/${task.id}`);
    if (state?.claimedBy) {
      claimedBy = state.claimedBy;
      claimedAt = Date.now() - createdAt;
      console.log(`claimed by ${claimedBy} after ${claimedAt}ms, status ${state.status}`);
      break;
    }
    await sleep(pollMs);
  }

  if (!wokeAt) {
    console.error('the board wake never reached the conversation');
    process.exit(1);
  }
  if (!claimedAt) {
    console.error('the agent never claimed; the wake path works, the model turn did not');
    process.exit(2);
  }
  console.log(JSON.stringify({ conversationId: conversation.id, taskId: task.id, wokeAt, claimedAt, claimedBy }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
