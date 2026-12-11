import { nullableResponseTimestamp, responseTimestamp, z } from "../openapi";
import { boardColumnSchema, boardTaskSchema } from "../task/response";

export const projectSchema = z
  .object({
    id: z.string(),
    teamId: z.string(),
    slug: z.string().openapi({
      description: "Short prefix used in task identifiers, e.g. KAN-12.",
    }),
    icon: z.string().nullable(),
    name: z.string(),
    description: z.string().nullable(),
    createdAt: responseTimestamp,
    isPublic: z.boolean().nullable().openapi({
      description:
        "When true the project's board is readable without signing in, via /api/public-project/{id}.",
    }),
    archivedAt: nullableResponseTimestamp.openapi({
      description:
        "Non-null once archived; archived projects are hidden by default.",
    }),
    position: z.number().openapi({ description: "Sidebar order, ascending." }),
    lastTaskNumber: z.number().openapi({
      description:
        "Highest task number issued in this project; the next task gets this plus one.",
    }),
  })
  .openapi("Project");

export const projectStatisticsSchema = z
  .object({
    completionPercentage: z.number(),
    totalTasks: z.number(),
    dueDate: nullableResponseTimestamp.openapi({
      description: "The soonest due date among the project's open tasks.",
    }),
  })
  .openapi("ProjectStatistics");

export const projectListItemSchema = projectSchema
  .extend({
    statistics: projectStatisticsSchema,
    // Legacy, always empty. Fetch the board via GET /task/tasks/{id}.
    archivedTasks: z
      .array(boardTaskSchema)
      .openapi({ description: "Always empty." }),
    plannedTasks: z
      .array(boardTaskSchema)
      .openapi({ description: "Always empty." }),
    columns: z
      .array(boardColumnSchema)
      .openapi({ description: "Always empty." }),
  })
  .openapi("ProjectListItem");

export const projectListSchema = z.array(projectListItemSchema);

/** One latency bucket; `taskIds` are the tasks behind the count. */
export const assignmentLatencyBucketSchema = z.object({
  key: z.string(),
  maxSeconds: z.number().nullable(),
  count: z.number(),
  taskIds: z.array(z.string()),
});

export const assignmentUnclaimedTaskSchema = z.object({
  taskId: z.string(),
  number: z.number().nullable(),
  title: z.string(),
  assigneeAgentId: z.string(),
  requiredRole: z.string().nullable(),
  waitingSeconds: z.number(),
  /** True once the claim deadline has passed without a claim. */
  stalled: z.boolean(),
});

export const assignmentGateRoleSchema = z.object({
  role: z.string(),
  stage: z.string(),
  rosterAgents: z.number(),
  /** False when the team has no agent for the role that owns the stage. */
  covered: z.boolean(),
  waitingTaskIds: z.array(z.string()),
});

/**
 * Everything a client needs to answer "did this assignment land, and if not
 * why", computed from the board records alone. Every actionable number carries
 * the task ids behind it, and the window plus the unknown-attribution count are
 * stated explicitly.
 */
export const assignmentHealthSchema = z
  .object({
    projectId: z.string(),
    window: z.object({
      key: z.string(),
      seconds: z.number(),
      from: responseTimestamp,
      to: responseTimestamp,
    }),
    claimLatency: z.object({
      samples: z.number().openapi({
        description:
          "Number of first claims in the window that had a known assignment moment.",
      }),
      p50Seconds: z.number().nullable(),
      p90Seconds: z.number().nullable(),
      buckets: z.array(assignmentLatencyBucketSchema),
      taskIds: z.array(z.string()),
    }),
    unclaimed: z.object({
      count: z.number(),
      claimDeadlineSeconds: z.number(),
      tasks: z.array(assignmentUnclaimedTaskSchema),
    }),
    pastDeadline: z.object({
      count: z.number(),
      taskIds: z.array(z.string()),
    }),
    releases: z.object({
      count: z.number(),
      abandonedCount: z.number().openapi({
        description:
          "Releases whose record states the delivery was abandoned, not a manual hand-back.",
      }),
      records: z.array(
        z.object({
          activityId: z.string(),
          taskId: z.string().nullable(),
          createdAt: responseTimestamp,
          reason: z.string(),
        }),
      ),
    }),
    gateCoverage: z.object({
      /** True when every gate role in use has at least one roster agent. */
      covered: z.boolean(),
      roles: z.array(assignmentGateRoleSchema),
    }),
    attribution: z.object({
      human: z.number(),
      agent: z.number(),
      system: z.number(),
      /** Records written before persona attribution existed. */
      unknown: z.number(),
      total: z.number(),
      bySource: z.record(z.string(), z.number()),
    }),
  })
  .openapi("AssignmentHealth");

export type AssignmentHealth = z.infer<typeof assignmentHealthSchema>;
