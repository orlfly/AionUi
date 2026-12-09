import { eq, or } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskRelationTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { deleteS3Keys, getTaskAssetKeys } from "../../storage/cleanup-assets";
import getTask from "./get-task";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";

async function deleteTask(
  taskId: string,
  currentUserId: string,
  actor?: TaskActor,
) {
  const task = await getTask(taskId);

  const relations = await db
    .select()
    .from(taskRelationTable)
    .where(
      or(
        eq(taskRelationTable.sourceTaskId, taskId),
        eq(taskRelationTable.targetTaskId, taskId),
      ),
    )
    .execute();

  const assetKeys = await getTaskAssetKeys(taskId);

  const deletedTask = await db.transaction(async (tx) => {
    // Write the record before the delete. The task foreign key is `set null`,
    // so the record survives with its project scope once the task is gone.
    await writeTaskRecord(tx, {
      taskId,
      projectId: task.projectId,
      type: "deleted",
      actor: actor ?? actorFrom({ userId: currentUserId }),
      eventData: {
        deletedTaskId: taskId,
        title: task.title,
        status: task.status,
      },
    });

    const [row] = await tx
      .delete(taskTable)
      .where(eq(taskTable.id, taskId))
      .returning();

    return row;
  });

  if (!deletedTask) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  await publishEvent("task.deleted", {
    taskId: task.id,
    projectId: task.projectId,
    userId: currentUserId,
    title: task.title,
  });

  for (const relation of relations) {
    await publishEvent("task-relation.deleted", {
      projectId: task.projectId,
      userId: currentUserId,
      taskId: taskId,
      sourceTaskId: relation.sourceTaskId,
      targetTaskId: relation.targetTaskId,
    });
  }

  // Fire-and-forget S3 cleanup after successful DB delete
  if (assetKeys.length > 0) {
    deleteS3Keys(assetKeys).catch(() => {});
  }

  return task;
}

export default deleteTask;
