import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { taskTable } from "../../database/schema";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";
import { publishTaskMutation } from "./task-mutation-effects";
import { withLockedTask } from "./with-locked-task";

async function updateTaskDescription({
  id,
  description,
  currentUserId,
  actor,
}: {
  id: string;
  description: string;
  currentUserId: string;
  actor?: TaskActor;
}) {
  const { before: existingTask, after: updatedTask } = await withLockedTask(
    id,
    async (tx, before) => {
      const [updatedTask] = await tx
        .update(taskTable)
        .set({ description })
        .where(eq(taskTable.id, id))
        .returning();

      if (!updatedTask) {
        throw new HTTPException(500, {
          message: "Failed to update task description",
        });
      }

      if ((before.description ?? "") !== description) {
        await writeTaskRecord(tx, {
          taskId: updatedTask.id,
          projectId: updatedTask.projectId,
          type: "description_changed",
          actor: actor ?? actorFrom({ userId: currentUserId }),
          eventData: {
            oldDescription: before.description ?? "",
            newDescription: description,
          },
        });
      }

      return updatedTask;
    },
  );

  await publishTaskMutation(existingTask, updatedTask, currentUserId, {
    fields: ["description"],
  });

  return updatedTask;
}

export default updateTaskDescription;
