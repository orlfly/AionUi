/**
 * Assignment health projection: latency buckets, unclaimed and stalled work,
 * releases, gate-role coverage, and the attribution split.
 *
 * Runs only when a Kaneo API and its database are reachable (the disposable
 * bundled Postgres the other integration suites use). Historical timestamps are
 * seeded with SQL because the endpoint's whole point is the time dimension.
 */

import { describe, expect, it } from 'vitest';
import { Client } from 'pg';

const baseUrl = process.env.KANEO_BASE_URL?.replace(/\/$/, '');
const adminUsername = process.env.KANEO_ADMIN_USERNAME;
const adminPassword = process.env.KANEO_ADMIN_PASSWORD;
const connectionString = process.env.KANEO_TEST_DATABASE_URL;
const enabled = Boolean(
  baseUrl && adminUsername && adminPassword && connectionString
);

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

type Health = {
  projectId: string;
  window: { key: string; seconds: number; from: string; to: string };
  claimLatency: {
    samples: number;
    p50Seconds: number | null;
    p90Seconds: number | null;
    buckets: Array<{ key: string; maxSeconds: number | null; count: number; taskIds: string[] }>;
    taskIds: string[];
  };
  unclaimed: {
    count: number;
    claimDeadlineSeconds: number;
    tasks: Array<{ taskId: string; waitingSeconds: number; stalled: boolean }>;
  };
  pastDeadline: { count: number; taskIds: string[] };
  releases: {
    count: number;
    abandonedCount: number;
    records: Array<{ taskId: string | null; reason: string }>;
  };
  gateCoverage: {
    covered: boolean;
    roles: Array<{
      role: string;
      stage: string;
      rosterAgents: number;
      covered: boolean;
      waitingTaskIds: string[];
    }>;
  };
  attribution: {
    human: number;
    agent: number;
    system: number;
    unknown: number;
    total: number;
    bySource: Record<string, number>;
  };
};

describe.skipIf(!enabled)('assignment health', () => {
  async function signIn(): Promise<string> {
    const reply = await request('/api/auth/sign-in/username', {
      method: 'POST',
      body: { username: adminUsername, password: adminPassword },
    });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    expect(reply.cookie).toBeTruthy();
    return reply.cookie!;
  }

  async function setup(client: Client) {
    const suffix = Date.now().toString(36);
    const admin = await signIn();

    const team = (
      await request('/api/team', {
        method: 'POST',
        body: { name: `Health ${suffix}` },
        cookie: admin,
      })
    ).body as { id: string };

    const project = (
      await request('/api/project', {
        method: 'POST',
        body: {
          name: `Health ${suffix}`,
          teamId: team.id,
          icon: 'g',
          slug: `health-${suffix}`,
        },
        cookie: admin,
      })
    ).body as { id: string };

    const coder = (
      await request(`/api/team/${team.id}/agents`, {
        method: 'POST',
        body: {
          assistantId: `assistant-health-${suffix}`,
          assistantName: 'health-coder',
          role: 'coding',
        },
        cookie: admin,
      })
    ).body as { id: string };

    // A covered gate role: the team has a tester, so the testing gate is fine
    // while the review gate is not.
    await request(`/api/team/${team.id}/agents`, {
      method: 'POST',
      body: {
        assistantId: `assistant-health-tester-${suffix}`,
        assistantName: 'health-tester',
        role: 'testing',
      },
      cookie: admin,
    });

    const createTask = async (body: Record<string, unknown> = {}) => {
      const reply = await request(`/api/task/${project.id}`, {
        method: 'POST',
        body: {
          title: 'Health task',
          description: '## Acceptance Criteria\n\n- [ ] works',
          status: 'to-do',
          priority: 'medium',
          requiredRole: 'coding',
          ...body,
        },
        cookie: admin,
      });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      return reply.body as { id: string };
    };

    /** Insert a record at an exact moment, the way history produced it. */
    const insertRecord = async (input: {
      taskId: string;
      type: string;
      secondsAgo: number;
      source?: string | null;
      eventData?: Record<string, unknown> | null;
    }) => {
      await client.query(
        `insert into activity (id, task_id, project_id, type, created_at, source, event_data)
         values ($1, $2, $3, $4, now() - ($5 || ' seconds')::interval, $6, $7)`,
        [
          `seed-${Math.random().toString(36).slice(2)}`,
          input.taskId,
          project.id,
          input.type,
          String(input.secondsAgo),
          input.source ?? null,
          input.eventData ? JSON.stringify(input.eventData) : null,
        ]
      );
    };

    return { admin, team, project, coder, createTask, insertRecord };
  }

  async function health(
    projectId: string,
    cookie: string,
    window?: string
  ): Promise<Health> {
    const query = window ? `?window=${encodeURIComponent(window)}` : '';
    const reply = await request(
      `/api/project/${projectId}/assignment-health${query}`,
      { cookie }
    );
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    return reply.body as Health;
  }

  const withClient = async <T>(run: (c: Client) => Promise<T>): Promise<T> => {
    const client = new Client({ connectionString });
    await client.connect();
    try {
      return await run(client);
    } finally {
      await client.end();
    }
  };

  it('reports latency buckets, unclaimed work, gate coverage, and unknown attribution', async () =>
    withClient(async (db) => {
      const ctx = await setup(db);

      // A fast assignment (30 s) and a slow one (600 s), both claimed.
      const fast = await ctx.createTask({ title: 'Fast assignment' });
      await ctx.insertRecord({ taskId: fast.id, type: 'created', secondsAgo: 4000 });
      await ctx.insertRecord({ taskId: fast.id, type: 'claimed', secondsAgo: 3970 });

      const slow = await ctx.createTask({ title: 'Slow assignment' });
      await ctx.insertRecord({ taskId: slow.id, type: 'created', secondsAgo: 3800 });
      await ctx.insertRecord({ taskId: slow.id, type: 'claimed', secondsAgo: 3200 });

      // Assigned two hours ago, never claimed: stalled, not merely waiting.
      const stalled = await ctx.createTask({
        title: 'Never claimed assignment',
        userId: ctx.coder.id,
      });
      await db.query(
        `update activity set created_at = now() - interval '2 hours'
          where task_id = $1 and type = 'created'`,
        [stalled.id]
      );

      // A submission waiting on a gate whose role no agent on the roster has.
      const waiting = await ctx.createTask({
        title: 'Waiting for a reviewer',
        status: 'in-review',
        requiredRole: 'code-review',
      });
      await ctx.insertRecord({ taskId: waiting.id, type: 'status_changed', secondsAgo: 600 });

      // One human record, one record with no persona at all.
      await ctx.insertRecord({ taskId: waiting.id, type: 'comment', secondsAgo: 500, source: 'web' });
      await ctx.insertRecord({ taskId: waiting.id, type: 'comment', secondsAgo: 400 });

      const body = await health(ctx.project.id, ctx.admin);

      expect(body.projectId).toBe(ctx.project.id);
      expect(body.window.key).toBe('7d');
      expect(body.window.seconds).toBe(7 * 24 * 3600);

      // Latency: 30 s and 600 s, so p50 is the fast one and p90 the slow one.
      expect(body.claimLatency.samples).toBe(2);
      expect(body.claimLatency.p50Seconds).toBe(30);
      expect(body.claimLatency.p90Seconds).toBe(600);
      expect(body.claimLatency.taskIds.sort()).toEqual([fast.id, slow.id].sort());
      const underMinute = body.claimLatency.buckets.find((b) => b.key === 'under-60s');
      expect(underMinute?.count).toBe(1);
      expect(underMinute?.taskIds).toEqual([fast.id]);
      const fiveToFifteen = body.claimLatency.buckets.find((b) => b.key === '5-15m');
      expect(fiveToFifteen?.count).toBe(1);
      expect(fiveToFifteen?.taskIds).toEqual([slow.id]);
      // Every bucket is present so a client can render the strip without
      // guessing which ranges exist.
      expect(body.claimLatency.buckets.map((b) => b.key)).toEqual([
        'under-60s',
        '1-5m',
        '5-15m',
        'over-15m',
      ]);

      // The never-claimed assignment is named, with its own age.
      expect(body.unclaimed.count).toBe(1);
      expect(body.unclaimed.claimDeadlineSeconds).toBe(60);
      expect(body.unclaimed.tasks[0]?.taskId).toBe(stalled.id);
      expect(body.unclaimed.tasks[0]?.stalled).toBe(true);
      expect(body.unclaimed.tasks[0]?.waitingSeconds ?? 0).toBeGreaterThan(3600);

      // The gate stage waiting on a missing reviewer is reported, with its task.
      const reviewCoverage = body.gateCoverage.roles.find(
        (role) => role.role === 'code-review'
      );
      expect(reviewCoverage?.rosterAgents).toBe(0);
      expect(reviewCoverage?.covered).toBe(false);
      expect(reviewCoverage?.waitingTaskIds).toEqual([waiting.id]);
      expect(body.gateCoverage.covered).toBe(false);
      // Coverage is reported for gate roles only: `coding` is not one, so the
      // strip does not pretend a roster of coders covers a review.
      expect(body.gateCoverage.roles.map((role) => role.role).sort()).toEqual(
        ['code-review', 'devops', 'product-design', 'testing']
      );
      const testingCoverage = body.gateCoverage.roles.find(
        (role) => role.role === 'testing'
      );
      expect(testingCoverage?.rosterAgents).toBe(1);
      expect(testingCoverage?.covered).toBe(true);

      // Attribution: the seeded human record, the persona-less record, and the
      // web records the API itself wrote for each task creation.
      expect(body.attribution.unknown).toBeGreaterThanOrEqual(1);
      expect(body.attribution.human).toBeGreaterThanOrEqual(1);
      expect(body.attribution.bySource.web).toBeGreaterThanOrEqual(1);
      expect(body.attribution.total).toBe(
        body.attribution.human +
          body.attribution.agent +
          body.attribution.system +
          body.attribution.unknown
      );

      // A release with a reason is counted as abandoned, a bare release is not.
      await ctx.insertRecord({
        taskId: slow.id,
        type: 'released',
        secondsAgo: 100,
        eventData: { reason: 'delivery_abandoned' },
      });
      await ctx.insertRecord({ taskId: fast.id, type: 'released', secondsAgo: 90 });
      const withRelease = await health(ctx.project.id, ctx.admin);
      expect(withRelease.releases.count).toBe(2);
      expect(withRelease.releases.abandonedCount).toBe(1);
      expect(
        withRelease.releases.records.some((row) => row.reason === 'manual')
      ).toBe(true);
    }));

  it('honours the window and states the one it used', async () =>
    withClient(async (db) => {
      const ctx = await setup(db);

      const task = await ctx.createTask({ title: 'Old claim' });
      // Eight days ago: outside a seven-day window, inside a thirty-day one.
      await ctx.insertRecord({ taskId: task.id, type: 'created', secondsAgo: 8 * 24 * 3600 });
      await ctx.insertRecord({
        taskId: task.id,
        type: 'claimed',
        secondsAgo: 8 * 24 * 3600 - 120,
      });

      const week = await health(ctx.project.id, ctx.admin, '7d');
      expect(week.claimLatency.samples).toBe(0);
      expect(week.claimLatency.p50Seconds).toBeNull();

      const month = await health(ctx.project.id, ctx.admin, '30d');
      expect(month.window.seconds).toBe(30 * 24 * 3600);
      expect(month.claimLatency.samples).toBe(1);
      expect(month.claimLatency.p50Seconds).toBe(120);
      expect(new Date(month.window.from).getTime()).toBeLessThan(
        new Date(month.window.to).getTime()
      );

      const bad = await request(
        `/api/project/${ctx.project.id}/assignment-health?window=2d`,
        { cookie: ctx.admin }
      );
      expect(bad.status).toBe(400);

      const missing = await request(
        '/api/project/does-not-exist/assignment-health',
        { cookie: ctx.admin }
      );
      // The workspace lookup runs before the controller, and an unknown project
      // has no workspace: that is the documented 400 for this route.
      expect(missing.status).toBe(400);
    }));

  it('answers an empty project with zeros and null percentiles', async () =>
    withClient(async (db) => {
      const ctx = await setup(db);
      const body = await health(ctx.project.id, ctx.admin);

      expect(body.claimLatency.samples).toBe(0);
      expect(body.claimLatency.p50Seconds).toBeNull();
      expect(body.claimLatency.p90Seconds).toBeNull();
      expect(
        body.claimLatency.buckets.every((bucket) => bucket.count === 0)
      ).toBe(true);
      expect(body.unclaimed.count).toBe(0);
      expect(body.pastDeadline.count).toBe(0);
      expect(body.releases.count).toBe(0);
      expect(body.attribution.total).toBe(0);
      expect(body.attribution.unknown).toBe(0);
      // Nothing is waiting on a gate, so nothing is uncovered.
      expect(body.gateCoverage.covered).toBe(true);
      expect(
        body.gateCoverage.roles.every((role) => role.waitingTaskIds.length === 0)
      ).toBe(true);
    }));
});
