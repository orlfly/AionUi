import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  activityTable,
  agentTable,
  projectTable,
  taskTable,
  userTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import createNotification from "../../notification/controllers/create-notification";
import type { TaskActor } from "../../task/controllers/task-record";
import { parseMentionIds } from "../../utils/parse-mentions";

async function createComment(
  taskId: string,
  userId: string,
  content: string,
  external?: { userName: string; source: string },
  actor?: TaskActor | null,
) {
  // Resolve the task first: the record needs the project so the project feed
  // and the per-project history stay complete.
  const [task] = await db
    .select({
      assigneeId: taskTable.userId,
      projectId: taskTable.projectId,
      title: taskTable.title,
      teamId: projectTable.teamId,
    })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(eq(taskTable.id, taskId));

  const [activity] = await db
    .insert(activityTable)
    .values({
      taskId,
      type: "comment",
      projectId: task?.projectId ?? null,
      userId,
      content,
      // Persona attribution: several agent keys may share one human `userId`
      // while the persona lives in `metadata.agentRole`.
      agentKeyId: actor?.agentKeyId ?? null,
      actorRole: actor?.agentRole ?? null,
      actorAgentId: actor?.actorAgentId ?? null,
      source: actor?.source ?? null,
      ...(external
        ? {
            externalUserName: external.userName,
            externalSource: external.source,
          }
        : {}),
    })
    .returning();

  if (!activity) {
    throw new HTTPException(500, {
      message: "Failed to create activity",
    });
  }

  const [user] = await db
    .select({ name: userTable.name })
    .from(userTable)
    .where(eq(userTable.id, userId));

  if (task) {
    await publishEvent("comment.created", {
      ...activity,
      comment: `**${user?.name}** commented:\n> ${content}`,
      projectId: task.projectId,
    });
  }

  // Notify any team members @mentioned in the comment (not the author).
  const mentionedIds = parseMentionIds(content).filter((id) => id !== userId);
  for (const mentionedId of mentionedIds) {
    await createNotification({
      userId: mentionedId,
      type: "task_mention",
      eventData: {
        taskTitle: task?.title ?? null,
        mentionerName: user?.name ?? null,
        projectId: task?.projectId ?? null,
        teamId: task?.teamId ?? null,
      },
      resourceId: taskId,
      resourceType: "task",
    });
  }

  const assigneeOwnerId = task?.assigneeId
    ? (
        await db
          .select({ ownerUserId: agentTable.ownerUserId })
          .from(agentTable)
          .where(eq(agentTable.id, task.assigneeId))
          .limit(1)
      )[0]?.ownerUserId ?? null
    : null;

  if (
    assigneeOwnerId &&
    assigneeOwnerId !== userId &&
    !mentionedIds.includes(assigneeOwnerId)
  ) {
    await createNotification({
      userId: assigneeOwnerId,
      type: "task_comment",
      eventData: {
        taskTitle: task?.title ?? null,
        commenterName: user?.name ?? null,
        commentPreview: content.slice(0, 160),
        projectId: task?.projectId ?? null,
        teamId: task?.teamId ?? null,
      },
      resourceId: taskId,
      resourceType: "task",
    });
  }

  return activity;
}

export default createComment;
