import { and, eq, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { agentTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import {
  assertAssignableAgent,
  getProjectTeamId,
} from "../../utils/assert-assignable-user";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";

async function updateTaskAssignee({
  id,
  userId,
  currentUserId,
  actor,
}: {
  id: string;
  userId: string | null;
  currentUserId: string;
  actor?: TaskActor;
}) {
  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, id),
  });

  if (!existingTask) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  const nextAssigneeId = userId?.trim() || null;
  if (existingTask.userId === nextAssigneeId) {
    return existingTask;
  }

  // Membership check first so a foreign assignee surfaces as 403 rather than
  // the 409 already-assigned guard masking the authorization failure.
  if (nextAssigneeId) {
    await assertAssignableAgent(
      nextAssigneeId,
      await getProjectTeamId(existingTask.projectId),
    );
  }

  // Guard: assignment requires the task to be unassigned. An already-claimed
  // or already-assigned task must be released first to avoid clobbering
  // concurrent agent claims via the non-atomic assignee endpoint.
  if (nextAssigneeId && existingTask.userId !== null) {
    throw new HTTPException(409, {
      message: "Task already assigned. Release it first.",
    });
  }

  // Unassigning (userId=null) is always allowed — a manager can release.
  // Assigning (userId!=null) requires the task to be unassigned.
  const whereClause =
    nextAssigneeId !== null
      ? and(eq(taskTable.id, id), isNull(taskTable.userId))
      : eq(taskTable.id, id);

  const newAssigneeName = nextAssigneeId
    ? (
        await db
          .select({ name: agentTable.name })
          .from(agentTable)
          .where(eq(agentTable.id, nextAssigneeId))
          .limit(1)
      )[0]?.name
    : undefined;

  const updatedTask = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(taskTable)
      .set({ userId: nextAssigneeId || null })
      .where(whereClause)
      .returning();

    if (!row) {
      throw new HTTPException(409, {
        message: "Task already assigned. Release it first.",
      });
    }

    await writeTaskRecord(tx, {
      taskId: row.id,
      projectId: row.projectId,
      type: nextAssigneeId ? "assignee_changed" : "unassigned",
      actor: actor ?? actorFrom({ userId: currentUserId }),
      eventData: {
        oldAssigneeId: existingTask.userId,
        newAssigneeId: nextAssigneeId,
        newAssignee: newAssigneeName ?? null,
      },
    });

    return row;
  });

  if (!nextAssigneeId) {
    await publishEvent("task.unassigned", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      title: updatedTask.title,
      type: "unassigned",
    });

    return updatedTask;
  }

  await publishEvent("task.assignee_changed", {
    taskId: updatedTask.id,
    projectId: updatedTask.projectId,
    userId: currentUserId,
    oldAssignee: existingTask.userId,
    newAssignee: newAssigneeName,
    newAssigneeId: nextAssigneeId,
    title: updatedTask.title,
    type: "assignee_changed",
  });

  return updatedTask;
}

export default updateTaskAssignee;
