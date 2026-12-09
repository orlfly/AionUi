import { responseTimestamp, z } from "../openapi";

const activityTypeDescription =
  "One of: comment, task, create, status_changed, priority_changed, assignee_changed, unassigned, due_date_changed, title_changed, description_changed.";

export const activitySchema = z
  .object({
    id: z.string(),
    // Null only for a deletion record, which outlives its task.
    taskId: z.string().nullable(),
    projectId: z.string().nullable(),
    type: z.string().openapi({ description: activityTypeDescription }),
    createdAt: responseTimestamp,
    updatedAt: responseTimestamp,
    userId: z.string().nullable(),
    content: z.string().nullable(),
    eventData: z.unknown().openapi({
      description:
        "Type-specific payload, e.g. { oldStatus, newStatus } for status_changed. Null for plain comments.",
    }),
    externalUserName: z.string().nullable().openapi({
      description: "Set when the activity was imported from another tool.",
    }),
    externalUserAvatar: z.string().nullable(),
    externalSource: z.string().nullable().openapi({
      description: "The tool it was imported from, e.g. planka, trello, jira.",
    }),
    externalUrl: z.string().nullable(),
    agentKeyId: z.string().nullable().openapi({
      description: "The agent key that performed the mutation, when any.",
    }),
    actorRole: z.string().nullable().openapi({
      description: "Role the acting agent key held when the record was written.",
    }),
    actorAgentId: z.string().nullable().openapi({
      description: "Roster agent id of the actor, when the caller is bound to one.",
    }),
    source: z.string().nullable().openapi({
      description: "web, agent, import, or system.",
    }),
  })
  .openapi("Activity");

export const activityListSchema = z.array(activitySchema);

export const activityPageSchema = z
  .object({
    items: activityListSchema,
    nextCursor: z.string().nullable().openapi({
      description:
        "Pass as `cursor` to read the next older page. Null when the feed is exhausted.",
    }),
  })
  .openapi("ActivityPage");
