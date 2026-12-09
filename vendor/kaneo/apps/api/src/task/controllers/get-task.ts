import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { agentTable, taskTable } from "../../database/schema";
import { isStalledClaim } from "../claim-lease";

async function getTask(taskId: string) {
  const task = await db
    .select({
      id: taskTable.id,
      title: taskTable.title,
      number: taskTable.number,
      description: taskTable.description,
      status: taskTable.status,
      pausedReason: taskTable.pausedReason,
      columnId: taskTable.columnId,
      priority: taskTable.priority,
      startDate: taskTable.startDate,
      dueDate: taskTable.dueDate,
      position: taskTable.position,
      createdAt: taskTable.createdAt,
      userId: taskTable.userId,
      claimedBy: taskTable.claimedBy,
      claimedAt: taskTable.claimedAt,
      reviewClaimedBy: taskTable.reviewClaimedBy,
      reviewClaimedAt: taskTable.reviewClaimedAt,
      assigneeName: agentTable.name,
      assigneeId: agentTable.id,
      projectId: taskTable.projectId,
      requiredRole: taskTable.requiredRole,
      submittedRole: taskTable.submittedRole,
      claimExpiresAt: taskTable.claimExpiresAt,
    })
    .from(taskTable)
    .leftJoin(agentTable, eq(taskTable.userId, agentTable.id))
    .where(eq(taskTable.id, taskId))
    .limit(1);

  if (!task.length || !task[0]) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  return { ...task[0], stalled: isStalledClaim(task[0]) };
}

export default getTask;
