import type { AgentRole } from "@kaneo/permissions";
import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { assertTaskOwnership } from "./assert-task-ownership";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";
import { assertStatusTransition } from "../task-stage";

export async function releaseTask({
  taskId,
  currentUserId,
  agentRole,
  agentKeyId,
  actor,
}: {
  taskId: string;
  currentUserId: string;
  agentRole?: AgentRole;
  agentKeyId?: string;
  actor?: TaskActor;
}) {
  const isReviewer = agentRole === "code-review";

  const target = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });

  if (!target) {
    throw new HTTPException(404, { message: "Task not found" });
  }

  const auditActor =
    actor ??
    actorFrom({ userId: currentUserId, agentKeyId, agentRole });

  // Release returns the task to the pool, which never advances a stage. It
  // still runs through the agent status policy so a gate another agent holds
  // cannot be dropped by a different agent.
  assertStatusTransition({
    currentStatus: target.status,
    nextStatus: "to-do",
    agentRole,
    agentKeyId,
    requiredRole: target.requiredRole,
    submittedRole: target.submittedRole,
    claimedBy: target.claimedBy,
  });

  // Reviewer release: only clear the review lock so the task stays in-review
  // and becomes claimable by another reviewer. Never touch the implementer's
  // claim fields or the status.
  if (
    isReviewer &&
    target.reviewClaimedBy === agentKeyId &&
    target.status === "in-review"
  ) {
    const released = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(taskTable)
        .set({
          reviewClaimedBy: null,
          reviewClaimedAt: null,
        })
        .where(eq(taskTable.id, taskId))
        .returning();

      if (!row) {
        throw new HTTPException(500, {
          message: "Failed to release task",
        });
      }

      await writeTaskRecord(tx, {
        taskId: row.id,
        projectId: row.projectId,
        type: "review-released",
        actor: auditActor,
        eventData: { previousReviewer: agentKeyId ?? null },
      });

      return row;
    });

    await publishEvent("task.released", {
      taskId: released.id,
      projectId: released.projectId,
      userId: currentUserId,
      title: released.title,
      type: "review-released",
      agentKeyId: agentKeyId ?? null,
    });

    return released;
  }

  // If a reviewer tries to release a review they do not hold, do not fall
  // through to the implementer release path.
  if (isReviewer && target.status === "in-review") {
    throw new HTTPException(403, {
      message: "Task review is not claimed by you",
    });
  }

  // Implementation release: the assignee returns the task to the to-do pool.
  await assertTaskOwnership(taskId, currentUserId);

  const releasedTask = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(taskTable)
      .set({
        status: "to-do",
        userId: null,
        claimedBy: null,
        claimedAt: null,
        claimExpiresAt: null,
        reviewClaimedBy: null,
        reviewClaimedAt: null,
        pausedReason: null,
      })
      .where(eq(taskTable.id, taskId))
      .returning();

    if (!row) {
      throw new HTTPException(500, {
        message: "Failed to release task",
      });
    }

    await writeTaskRecord(tx, {
      taskId: row.id,
      projectId: row.projectId,
      type: "released",
      actor: auditActor,
      eventData: {
        oldStatus: target.status,
        newStatus: "to-do",
        previousClaimant: target.claimedBy ?? null,
      },
    });

    return row;
  });

  await publishEvent("task.released", {
    taskId: releasedTask.id,
    projectId: releasedTask.projectId,
    userId: currentUserId,
    title: releasedTask.title,
    type: "released",
    agentKeyId: agentKeyId ?? null,
  });

  // Also emit status_changed so integrations/realtime update. Use the status
  // the task actually had: release is also used for in-progress work, and the
  // old hardcoded "paused" made the activity feed lie.
  const oldStatus = target.status;
  await publishEvent("task.status_changed", {
    taskId: releasedTask.id,
    projectId: releasedTask.projectId,
    userId: currentUserId,
    oldStatus,
    newStatus: "to-do",
    title: releasedTask.title,
    assigneeId: null,
    type: "status_changed",
    agentKeyId: agentKeyId ?? null,
  });

  return releasedTask;
}
export default releaseTask;
