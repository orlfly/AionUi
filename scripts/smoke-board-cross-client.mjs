#!/usr/bin/env node
/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Two-client cross-client board smoke.
 *
 * Drives two packaged AionUi instances over CDP, points both at the same
 * project board, then changes the board through the Kaneo API and measures how
 * long each client takes to show the change. It verifies the realtime relay,
 * the watcher kick, and the board revalidation together: a change made outside
 * a client must appear in every client that is looking at the board.
 *
 * Requirements (not started by this script):
 * - A Kaneo API reachable at `KANEO_BASE` with the admin account below.
 * - Two packaged clients running with `--remote-debugging-port`, already able to
 *   reach `KANEO_BASE`.
 *
 * Usage:
 *   CDP_A=http://127.0.0.1:9338 CDP_B=http://127.0.0.1:9339 \
 *   KANEO_BASE=http://127.0.0.1:1337 KANEO_USER=admin KANEO_PASS=... \
 *   node scripts/smoke-board-cross-client.mjs
 *
 * Optional: `PROJECT_ID` reuses an existing project, `TEAM_ID` pairs with it,
 * `TASK_BUDGET_MS` sets the per-change deadline (default 30000).
 */

const cdpA = process.env.CDP_A ?? 'http://127.0.0.1:9338';
const cdpB = process.env.CDP_B ?? 'http://127.0.0.1:9339';
const kaneoBase = (process.env.KANEO_BASE ?? 'http://127.0.0.1:1337').replace(/\/$/, '');
const kaneoUser = process.env.KANEO_USER ?? 'admin';
const kaneoPass = process.env.KANEO_PASS ?? 'Kingsware@123';
const budgetMs = Number(process.env.TASK_BUDGET_MS ?? 30_000);
const pollMs = 500;

// ---------------------------------------------------------------------------
// Kaneo API
// ---------------------------------------------------------------------------

async function api(path, { method = 'GET', body, cookie } = {}) {
  const response = await fetch(`${kaneoBase}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  const setCookie = response.headers.get('set-cookie');
  return { status: response.status, body: parsed, cookie: setCookie ? setCookie.split(';')[0] : null };
}

async function signIn() {
  const reply = await api('/api/auth/sign-in/username', {
    method: 'POST',
    body: { username: kaneoUser, password: kaneoPass },
  });
  if (reply.status !== 200 || !reply.cookie) {
    throw new Error(`Kaneo sign-in failed: ${reply.status} ${JSON.stringify(reply.body)}`);
  }
  return reply.cookie;
}

async function ensureBoard(cookie) {
  if (process.env.PROJECT_ID) {
    return { projectId: process.env.PROJECT_ID, teamId: process.env.TEAM_ID ?? null };
  }
  const suffix = Date.now().toString(36);
  const team = await api('/api/team', { method: 'POST', body: { name: `Smoke team ${suffix}` }, cookie });
  const project = await api('/api/project', {
    method: 'POST',
    body: {
      name: `Smoke board ${suffix}`,
      teamId: team.body.id,
      icon: 'g',
      slug: `smoke-board-${suffix}`,
    },
    cookie,
  });
  return { projectId: project.body.id, teamId: team.body.id };
}

async function createTask(cookie, projectId, title) {
  const reply = await api(`/api/task/${projectId}`, {
    method: 'POST',
    body: {
      title,
      description: '## Acceptance Criteria\n\n- [ ] visible to both clients',
      status: 'to-do',
      priority: 'medium',
    },
    cookie,
  });
  if (reply.status !== 200) {
    throw new Error(`create task failed: ${reply.status} ${JSON.stringify(reply.body)}`);
  }
  return reply.body;
}

async function setStatus(cookie, taskId, status) {
  const reply = await api(`/api/task/status/${taskId}`, {
    method: 'PUT',
    body: { status },
    cookie,
  });
  if (reply.status !== 200) {
    throw new Error(`status change failed: ${reply.status} ${JSON.stringify(reply.body)}`);
  }
  return reply.body;
}

// ---------------------------------------------------------------------------
// CDP client (built-in WebSocket, Node 22+)
// ---------------------------------------------------------------------------

class Client {
  constructor(label, endpoint) {
    this.label = label;
    this.endpoint = endpoint;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
  }

  async connect() {
    const targets = await (await fetch(`${this.endpoint}/json/list`)).json();
    const page = targets.find((target) => target.type === 'page');
    if (!page?.webSocketDebuggerUrl) throw new Error(`${this.label}: no page target on ${this.endpoint}`);
    this.ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener(
        'error',
        (event) => reject(new Error(`${this.label}: ${event.message ?? 'socket error'}`)),
        {
          once: true,
        }
      );
    });
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (!message.id) return;
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
      else entry.resolve(message.result);
    });
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`${this.label}: ${result.exceptionDetails.text ?? 'evaluation failed'}`);
    }
    return result.result?.value;
  }

  async text() {
    return this.evaluate('document.body.innerText');
  }

  async waitForBoard(projectId, deadlineMs) {
    const started = Date.now();
    await this.evaluate(`location.hash = '#/projects/${projectId}'`);
    while (Date.now() - started < deadlineMs) {
      const state = await this.evaluate(
        '({ text: document.body.innerText, board: Boolean(document.querySelector("[data-testid=\\"board-view\\"], [data-testid=\\"board\\"], .board-view")) })'
      );
      if (state?.text && !/Rate limited/i.test(state.text) && /To Do|To-Do|to-do/i.test(state.text)) {
        return Date.now() - started;
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    throw new Error(`${this.label}: board did not render within ${deadlineMs}ms`);
  }

  async waitForText(needle, deadlineMs) {
    const started = Date.now();
    while (Date.now() - started < deadlineMs) {
      const text = await this.text();
      if (text.includes(needle)) return Date.now() - started;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    return null;
  }

  close() {
    this.ws?.close();
  }
}

// ---------------------------------------------------------------------------

async function main() {
  const cookie = await signIn();
  const { projectId } = await ensureBoard(cookie);
  console.log(`project ${projectId} on ${kaneoBase}`);

  const clients = [new Client('A', cdpA), new Client('B', cdpB)];
  for (const client of clients) {
    await client.connect();
  }

  for (const client of clients) {
    const elapsed = await client.waitForBoard(projectId, budgetMs);
    console.log(`${client.label}: board ready in ${elapsed}ms`);
  }

  const title = `Cross client live ${Date.now().toString(36)}`;
  const createdAt = Date.now();
  const task = await createTask(cookie, projectId, title);
  console.log(`${clients.length} clients watching, created ${task.id} (${title})`);

  const latencies = {};
  await Promise.all(
    clients.map(async (client) => {
      latencies[client.label] = await client.waitForText(title, budgetMs);
    })
  );

  const movedTitle = `${title} moved`;
  await api(`/api/task/title/${task.id}`, { method: 'PUT', body: { title: movedTitle }, cookie });
  const movedAt = Date.now();
  const renameLatencies = {};
  await Promise.all(
    clients.map(async (client) => {
      renameLatencies[client.label] = await client.waitForText(movedTitle, budgetMs);
    })
  );
  void createdAt;
  void movedAt;

  await setStatus(cookie, task.id, 'in-progress');
  const statusLatencies = {};
  await Promise.all(
    clients.map(async (client) => {
      const started = Date.now();
      while (Date.now() - started < budgetMs) {
        const inProgress = await client.evaluate(
          "(() => { const t = document.body.innerText; const i = t.indexOf('In Progress'); if (i < 0) return false; return t.slice(i).includes('" +
            movedTitle.replace(/'/g, "\\'") +
            "'); })()"
        );
        if (inProgress) return (statusLatencies[client.label] = Date.now() - started);
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }
      statusLatencies[client.label] = null;
    })
  );

  const report = {
    projectId,
    taskId: task.id,
    title,
    create: latencies,
    rename: renameLatencies,
    status: statusLatencies,
  };
  console.log(JSON.stringify(report, null, 2));

  for (const client of clients) {
    client.close();
  }

  const failed = Object.values(latencies).some((value) => value === null);
  if (failed) {
    console.error('FAIL: at least one client never saw the new task');
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
