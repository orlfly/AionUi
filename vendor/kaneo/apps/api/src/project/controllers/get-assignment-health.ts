import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import db from "../../database";
import {
  activityTable,
  agentTable,
  taskTable,
  teamAgentTable,
} from "../../database/schema";
import { getProjectTeamId } from "../../utils/assert-assignable-user";
import type { AssignmentHealth } from "../response";

/** Windows a client may ask for. Kept in sync with `assignmentHealthQuery`. */
export const ASSIGNMENT_HEALTH_WINDOWS = {
  "1h": 3600,
  "6h": 6 * 3600,
  "24h": 24 * 3600,
  "7d": 7 * 24 * 3600,
  "30d": 30 * 24 * 3600,
} as const;

export type AssignmentHealthWindow = keyof typeof ASSIGNMENT_HEALTH_WINDOWS;

/**
 * A woken member is expected to claim within a minute; a longer wait is a
 * stalled assignment rather than a slow one.
 */
export const CLAIM_DEADLINE_SECONDS = 60;

const ASSIGNMENT_TYPES = ["created", "assignee_changed"];
const CLAIM_TYPES = ["claimed", "reclaimed"];
const CLAIMABLE_STATUSES = ["to-do", "in-progress"];

const LATENCY_BUCKETS: Array<{ key: string; maxSeconds: number | null }> = [
  { key: "under-60s", maxSeconds: 60 },
  { key: "1-5m", maxSeconds: 300 },
  { key: "5-15m", maxSeconds: 900 },
  { key: "over-15m", maxSeconds: null },
];

/** The role that owns each gate stage when the task does not say otherwise. */
const GATE_STAGE_ROLE: Record<string, string> = {
  "in-review": "code-review",
  "in-testing": "testing",
  "in-acceptance": "product-design",
  "ready-for-release": "devops",
};

/** Map a record `source` onto the attribution split. */
const ATTRIBUTION_BUCKET: Record<string, "human" | "agent" | "system"> = {
  web: "human",
  ui: "human",
  agent: "agent",
  mcp: "agent",
  import: "system",
  system: "system",
};

function percentile(sortedSeconds: number[], p: number): number | null {
  if (sortedSeconds.length === 0) return null;
  const rank = Math.ceil((p / 100) * sortedSeconds.length);
  const index = Math.min(sortedSeconds.length - 1, Math.max(0, rank - 1));
  return sortedSeconds[index] ?? null;
}

function secondsBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000));
}

function releaseReason(eventData: unknown): string {
  if (!eventData || typeof eventData !== "object") return "manual";
  const reason = (eventData as Record<string, unknown>).reason;
  return typeof reason === "string" && reason.length > 0 ? reason : "manual";
}

/**
 * `activity.created_at` and `task.created_at` are `timestamp` without a time
 * zone, so a comparison only means something in the frame the rows were written
 * in. Reading the clock from the database keeps the window boundaries in that
 * frame instead of mixing them with the Node process clock.
 */
async function readDatabaseClock(): Promise<Date> {
  // Seconds since the epoch of the database wall clock. Returned as a number
  // and not as a timestamp because a driver-parsed timestamp would be read in a
  // different frame than the rows this projection compares against.
  const result = await db.execute<{ seconds: string }>(
    sql`select extract(epoch from (now()::timestamp - timestamp '1970-01-01')) as seconds`,
  );
  const seconds = Number(result.rows[0]?.seconds ?? 0);
  return new Date(Math.round(seconds * 1000));
}

/**
 * Assignment health for one project and one window, computed from the board
 * records only: claim latency, assignments that never turned into a claim,
 * claims past their lease, releases with their reason, gate-role coverage, and
 * the human/agent/system/unknown split of the records themselves.
 *
 * Any client computes the same answer because nothing here reads client state.
 */
export async function getAssignmentHealth({
  projectId,
  window = "7d",
}: {
  projectId: string;
  window?: AssignmentHealthWindow;
}): Promise<AssignmentHealth> {
  const windowSeconds = ASSIGNMENT_HEALTH_WINDOWS[window];
  const to = await readDatabaseClock();
  const from = new Date(to.getTime() - windowSeconds * 1000);

  const teamId = await getProjectTeamId(projectId);

  const [tasks, assignmentAndClaimRows, releaseRows, attributionRows, rosterRows] =
    await Promise.all([
      db
        .select({
          id: taskTable.id,
          number: taskTable.number,
          title: taskTable.title,
          status: taskTable.status,
          assigneeId: taskTable.userId,
          requiredRole: taskTable.requiredRole,
          claimedBy: taskTable.claimedBy,
          claimExpiresAt: taskTable.claimExpiresAt,
          createdAt: taskTable.createdAt,
        })
        .from(taskTable)
        .where(eq(taskTable.projectId, projectId)),
      db
        .select({
          taskId: activityTable.taskId,
          type: activityTable.type,
          createdAt: activityTable.createdAt,
        })
        .from(activityTable)
        .where(
          and(
            eq(activityTable.projectId, projectId),
            gte(activityTable.createdAt, from),
            inArray(activityTable.type, [
              ...ASSIGNMENT_TYPES,
              ...CLAIM_TYPES,
            ]),
          ),
        )
        .orderBy(asc(activityTable.createdAt)),
      db
        .select({
          activityId: activityTable.id,
          taskId: activityTable.taskId,
          createdAt: activityTable.createdAt,
          eventData: activityTable.eventData,
        })
        .from(activityTable)
        .where(
          and(
            eq(activityTable.projectId, projectId),
            gte(activityTable.createdAt, from),
            eq(activityTable.type, "released"),
          ),
        )
        .orderBy(asc(activityTable.createdAt)),
      db
        .select({
          source: sql<string>`coalesce(${activityTable.source}, 'unknown')`,
          count: sql<number>`count(*)::int`,
        })
        .from(activityTable)
        .where(
          and(
            eq(activityTable.projectId, projectId),
            gte(activityTable.createdAt, from),
          ),
        )
        .groupBy(sql`coalesce(${activityTable.source}, 'unknown')`),
      db
        .select({ role: agentTable.role, agentId: agentTable.id })
        .from(teamAgentTable)
        .innerJoin(agentTable, eq(agentTable.id, teamAgentTable.agentId))
        .where(eq(teamAgentTable.teamId, teamId)),
    ]);

  const taskById = new Map(tasks.map((task) => [task.id, task]));

  // --- Claim latency ------------------------------------------------------
  const assignmentsByTask = new Map<string, Date[]>();
  const claimsByTask = new Map<string, Date[]>();
  for (const row of assignmentAndClaimRows) {
    if (!row.taskId) continue;
    const target = ASSIGNMENT_TYPES.includes(row.type)
      ? assignmentsByTask
      : claimsByTask;
    const list = target.get(row.taskId) ?? [];
    list.push(row.createdAt);
    target.set(row.taskId, list);
  }

  const latencies: Array<{ taskId: string; seconds: number }> = [];
  for (const [taskId, claims] of claimsByTask) {
    const firstClaim = claims[0];
    if (!firstClaim) continue;
    const task = taskById.get(taskId);
    // The assignment that produced this claim: the latest hand-off at or before
    // the claim, else the task's own creation time.
    const handoffs = (assignmentsByTask.get(taskId) ?? []).filter(
      (at) => at.getTime() <= firstClaim.getTime(),
    );
    const assignedAt =
      handoffs[handoffs.length - 1] ?? task?.createdAt ?? null;
    if (!assignedAt) continue;
    latencies.push({
      taskId,
      seconds: secondsBetween(assignedAt, firstClaim),
    });
  }
  latencies.sort((a, b) => a.seconds - b.seconds);

  const latencyBuckets = LATENCY_BUCKETS.map((bucket, index) => {
    const lower = index === 0 ? -1 : LATENCY_BUCKETS[index - 1]!.maxSeconds!;
    const members = latencies.filter(
      (sample) =>
        sample.seconds > lower &&
        (bucket.maxSeconds === null || sample.seconds <= bucket.maxSeconds),
    );
    return {
      key: bucket.key,
      maxSeconds: bucket.maxSeconds,
      count: members.length,
      taskIds: members.map((sample) => sample.taskId),
    };
  });

  const sortedSeconds = latencies.map((sample) => sample.seconds);

  // --- Unclaimed assignments ---------------------------------------------
  const latestAssignmentByTask = new Map<string, Date>();
  for (const [taskId, moments] of assignmentsByTask) {
    const latest = moments[moments.length - 1];
    if (latest) latestAssignmentByTask.set(taskId, latest);
  }

  const unclaimed = tasks
    .filter(
      (task) =>
        task.assigneeId !== null &&
        task.claimedBy === null &&
        CLAIMABLE_STATUSES.includes(task.status),
    )
    .map((task) => {
      const waitingSeconds = secondsBetween(
        latestAssignmentByTask.get(task.id) ?? task.createdAt,
        to,
      );
      return {
        taskId: task.id,
        number: task.number,
        title: task.title,
        assigneeAgentId: task.assigneeId!,
        requiredRole: task.requiredRole,
        waitingSeconds,
        stalled: waitingSeconds >= CLAIM_DEADLINE_SECONDS,
      };
    })
    .sort((a, b) => b.waitingSeconds - a.waitingSeconds);

  // --- Claims past their lease -------------------------------------------
  const pastDeadline = tasks.filter(
    (task) =>
      task.claimedBy !== null &&
      task.claimExpiresAt !== null &&
      task.claimExpiresAt.getTime() < to.getTime(),
  );

  // --- Releases -----------------------------------------------------------
  const releaseRecords = releaseRows.map((row) => ({
    activityId: row.activityId,
    taskId: row.taskId,
    createdAt: row.createdAt,
    reason: releaseReason(row.eventData),
  }));

  // --- Gate-role coverage -------------------------------------------------
  const rosterByRole = new Map<string, number>();
  for (const row of rosterRows) {
    if (!row.role) continue;
    rosterByRole.set(row.role, (rosterByRole.get(row.role) ?? 0) + 1);
  }

  const coverageByRole = new Map<
    string,
    { role: string; stage: string; waitingTaskIds: string[] }
  >();
  for (const [stage, role] of Object.entries(GATE_STAGE_ROLE)) {
    coverageByRole.set(role, { role, stage, waitingTaskIds: [] });
  }
  for (const task of tasks) {
    const defaultRole = GATE_STAGE_ROLE[task.status];
    if (!defaultRole) continue;
    // An acceptance gate is owned by the submitting artifact role when the task
    // records one, so the coverage row follows the task and not the default.
    const role =
      task.status === "in-acceptance" && task.requiredRole
        ? task.requiredRole
        : defaultRole;
    const entry = coverageByRole.get(role) ?? {
      role,
      stage: task.status,
      waitingTaskIds: [],
    };
    entry.waitingTaskIds.push(task.id);
    coverageByRole.set(role, entry);
  }

  const gateRoles = [...coverageByRole.values()].map((entry) => {
    const rosterAgents = rosterByRole.get(entry.role) ?? 0;
    return {
      role: entry.role,
      stage: entry.stage,
      rosterAgents,
      covered: rosterAgents > 0,
      waitingTaskIds: entry.waitingTaskIds,
    };
  });

  // --- Attribution split --------------------------------------------------
  const bySource: Record<string, number> = {};
  let human = 0;
  let agent = 0;
  let system = 0;
  let unknown = 0;
  for (const row of attributionRows) {
    const count = Number(row.count ?? 0);
    bySource[row.source] = count;
    const bucket = ATTRIBUTION_BUCKET[row.source];
    if (bucket === "human") human += count;
    else if (bucket === "agent") agent += count;
    else if (bucket === "system") system += count;
    else unknown += count;
  }

  return {
    projectId,
    window: { key: window, seconds: windowSeconds, from, to },
    claimLatency: {
      samples: sortedSeconds.length,
      p50Seconds: percentile(sortedSeconds, 50),
      p90Seconds: percentile(sortedSeconds, 90),
      buckets: latencyBuckets,
      taskIds: latencies.map((sample) => sample.taskId),
    },
    unclaimed: {
      count: unclaimed.length,
      claimDeadlineSeconds: CLAIM_DEADLINE_SECONDS,
      tasks: unclaimed,
    },
    pastDeadline: {
      count: pastDeadline.length,
      taskIds: pastDeadline.map((task) => task.id),
    },
    releases: {
      count: releaseRecords.length,
      abandonedCount: releaseRecords.filter(
        (record) => record.reason === "delivery_abandoned",
      ).length,
      records: releaseRecords,
    },
    gateCoverage: {
      // Only gate roles actually waiting on tasks gate the verdict: a team
      // without a reviewer is fine until work reaches review.
      covered: gateRoles
        .filter((entry) => entry.waitingTaskIds.length > 0)
        .every((entry) => entry.covered),
      roles: gateRoles,
    },
    attribution: {
      human,
      agent,
      system,
      unknown,
      total: human + agent + system + unknown,
      bySource,
    },
  };
}

export default getAssignmentHealth;
