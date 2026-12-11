import { eq } from "drizzle-orm";
import db from "../../database";
import { activityTable, taskTable } from "../../database/schema";
import type { TaskActor } from "../../task/controllers/task-record";

async function createActivity(
  taskId: string,
  type: string,
  userId: string | null,
  content: string | null,
  eventData?: Record<string, unknown> | null,
  actor?: TaskActor | null,
) {
  // The record carries the project so the project feed and the per-project
  // history stay complete for records that do not go through `writeTaskRecord`.
  const [task] = await db
    .select({ projectId: taskTable.projectId })
    .from(taskTable)
    .where(eq(taskTable.id, taskId));

  const [activity] = await db
    .insert(activityTable)
    .values({
      taskId,
      type,
      projectId: task?.projectId ?? null,
      userId,
      content,
      eventData: eventData ?? null,
      // Persona attribution: on a deployment where several agent keys share one
      // human `userId`, `userId` alone cannot tell which role acted.
      agentKeyId: actor?.agentKeyId ?? null,
      actorRole: actor?.agentRole ?? null,
      actorAgentId: actor?.actorAgentId ?? null,
      source: actor?.source ?? null,
    })
    .returning();
  return activity;
}

export default createActivity;
