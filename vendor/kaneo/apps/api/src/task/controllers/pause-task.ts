import type { AgentRole } from "@kaneo/permissions";
import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { assertTaskOwnership } from "./assert-task-ownership";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";
import { assertStatusTransition } from "../task-stage";

export async function pauseTask({
  taskId,
  reason,
  currentUserId,
  agentRole,
  agentKeyId,
  actor,
}: {
  taskId: string;
  reason: string;
  currentUserId: string;
  agentRole?: AgentRole;
  agentKeyId?: string;
  actor?: TaskActor;
}) {
  await assertTaskOwnership(taskId, currentUserId);

  const reasonTrimmed = reason.trim();
  if (!reasonTrimmed) {
    throw new HTTPException(400, {
      message: "A pause reason is required",
    });
  }

  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });

  if (existingTask) {
    // Pausing never advances a stage, but an agent must not park a gate stage
    // another agent is holding.
    assertStatusTransition({
      currentStatus: existingTask.status,
      nextStatus: "paused",
      agentRole,
      agentKeyId,
      requiredRole: existingTask.requiredRole,
      submittedRole: existingTask.submittedRole,
      claimedBy: existingTask.claimedBy,
    });
  }

  const { pausedTask, beforeStatus } = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(taskTable)
      .set({
        status: "paused",
        pausedReason: reasonTrimmed,
        // The review lock only means something while the task is in review.
        // Pausing without clearing it left the task unclaimable by the next
        // reviewer after it resumed.
        reviewClaimedBy: null,
        reviewClaimedAt: null,
      })
      .where(eq(taskTable.id, taskId))
      .returning();

    if (!row) {
      throw new HTTPException(500, {
        message: "Failed to pause task",
      });
    }

    const previousStatus = existingTask?.status ?? "in-progress";
    await writeTaskRecord(tx, {
      taskId: row.id,
      projectId: row.projectId,
      type: "paused",
      actor: actor ?? actorFrom({ userId: currentUserId }),
      eventData: { oldStatus: previousStatus, newStatus: "paused", reason: reasonTrimmed },
    });

    return { pausedTask: row, beforeStatus: previousStatus };
  });

  await publishEvent("task.paused", {
    taskId: pausedTask.id,
    projectId: pausedTask.projectId,
    userId: currentUserId,
    title: pausedTask.title,
    reason: reasonTrimmed,
    oldStatus: beforeStatus,
    type: "paused",
  });

  // `task.paused` drives integrations; the audit row above is the durable
  // record. Keep the status event so realtime clients refresh the column.
  await publishEvent("task.status_changed", {
    taskId: pausedTask.id,
    projectId: pausedTask.projectId,
    userId: currentUserId,
    oldStatus: beforeStatus,
    newStatus: "paused",
    title: pausedTask.title,
    assigneeId: pausedTask.userId,
    reason: reasonTrimmed,
    type: "status_changed",
  });

  return pausedTask;
}
export default pauseTask;
