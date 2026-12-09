import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { taskTable } from "../../database/schema";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";
import { publishTaskMutation } from "./task-mutation-effects";
import { withLockedTask } from "./with-locked-task";

async function updateTaskPriority({
  id,
  priority,
  currentUserId,
  actor,
}: {
  id: string;
  priority: string;
  currentUserId: string;
  actor?: TaskActor;
}) {
  const { before: existingTask, after: updatedTask } = await withLockedTask(
    id,
    async (tx, before) => {
      const [updatedTask] = await tx
        .update(taskTable)
        .set({ priority })
        .where(eq(taskTable.id, id))
        .returning();

      if (!updatedTask) {
        throw new HTTPException(500, {
          message: "Failed to update task priority",
        });
      }

      if (before.priority !== priority) {
        await writeTaskRecord(tx, {
          taskId: updatedTask.id,
          projectId: updatedTask.projectId,
          type: "priority_changed",
          actor: actor ?? actorFrom({ userId: currentUserId }),
          eventData: { oldPriority: before.priority, newPriority: priority },
        });
      }

      return updatedTask;
    },
  );

  await publishTaskMutation(existingTask, updatedTask, currentUserId, {
    fields: ["priority"],
  });

  return updatedTask;
}

export default updateTaskPriority;
