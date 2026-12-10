import type { AgentRole } from "@kaneo/permissions";
import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { listOpenBlockers } from "../../task-relation/blockers";
import { assertTaskOwnership } from "./assert-task-ownership";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";
import { nextClaimExpiry } from "../claim-lease";
import { assertStatusTransition, resumeTargetStatus } from "../task-stage";

export async function resumeTask({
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
  await assertTaskOwnership(taskId, currentUserId);

  // An agent resume must respect the same dependency gate as claim: handing a
  // blocked task back to an agent only produces another pause. Humans may
  // override the gate explicitly, for example when a blocker is obsolete.
  if (agentRole !== undefined) {
    const openBlockers = await listOpenBlockers(taskId);
    if (openBlockers.length > 0) {
      throw new HTTPException(409, {
        message: `Task is blocked by ${openBlockers
          .map((blocker) =>
            blocker.number === null
              ? blocker.title
              : `#${blocker.number} ${blocker.title}`,
          )
          .join(", ")}`,
      });
    }
  }

  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });
  if (!existingTask) {
    throw new HTTPException(404, { message: "Task not found" });
  }

  // Resuming restores the stage the task was paused from. Dropping every pause
  // into `in-progress` would let an agent park a gate task, resume it, and skip
  // the gate it was in.
  const target = resumeTargetStatus(
    existingTask.requiredRole,
    existingTask.submittedRole,
  );
  assertStatusTransition({
    currentStatus: existingTask.status,
    nextStatus: target.status,
    agentRole,
    agentKeyId,
    requiredRole: existingTask.requiredRole,
    submittedRole: existingTask.submittedRole,
    claimedBy: existingTask.claimedBy,
  });

  const column = await db.query.columnTable.findFirst({
    where: and(
      eq(columnTable.projectId, existingTask.projectId),
      eq(columnTable.slug, target.status),
    ),
  });

  const resumedTask = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(taskTable)
      .set({
        status: target.status,
        columnId: column?.id ?? null,
        requiredRole: target.requiredRole,
        pausedReason: null,
        reviewClaimedBy: null,
        reviewClaimedAt: null,
        // The claimant is working again, so the lease restarts with the stage.
        claimExpiresAt:
          existingTask.claimedBy !== null && existingTask.claimedBy === agentKeyId
            ? nextClaimExpiry()
            : existingTask.claimExpiresAt,
      })
      .where(eq(taskTable.id, taskId))
      .returning();

    if (!row) {
      throw new HTTPException(500, {
        message: "Failed to resume task",
      });
    }

    await writeTaskRecord(tx, {
      taskId: row.id,
      projectId: row.projectId,
      type: "resumed",
      actor: actor ?? actorFrom({ userId: currentUserId, agentRole }),
      eventData: { oldStatus: "paused", newStatus: target.status },
    });

    return row;
  });

  await publishEvent("task.status_changed", {
    taskId: resumedTask.id,
    projectId: resumedTask.projectId,
    userId: currentUserId,
    oldStatus: "paused",
    newStatus: target.status,
    title: resumedTask.title,
    assigneeId: resumedTask.userId,
    type: "status_changed",
  });

  return resumedTask;
}
export default resumeTask;
