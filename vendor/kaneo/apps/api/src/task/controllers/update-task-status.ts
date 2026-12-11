import type { AgentRole } from "@kaneo/permissions";
import { isHumanRequiredRole } from "@kaneo/permissions";
import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, projectTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { assertValidTaskStatus } from "../validate-task-fields";
import { nextClaimExpiry } from "../claim-lease";
import { handoffGap } from "../handoff";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";
import {
  gateRequiredRole,
  gateReworkTarget,
  isGateStatus,
  assertStatusTransition,
} from "../task-stage";

async function updateTaskStatus({
  id,
  status,
  pausedReason,
  currentUserId,
  agentRole,
  agentKeyId,
  actor,
}: {
  id: string;
  status: string;
  pausedReason?: string;
  currentUserId: string;
  agentRole?: AgentRole;
  agentKeyId?: string;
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

  await assertValidTaskStatus(status, existingTask.projectId);

  // A human handoff reserves the task even from an agent that already holds a
  // gate claim. Without this guard that stale claim could keep advancing a
  // task the board just handed to a person.
  if (
    agentRole !== undefined &&
    existingTask.status !== status &&
    isHumanRequiredRole(existingTask.requiredRole)
  ) {
    throw new HTTPException(403, {
      message: "Task is reserved for human team members",
    });
  }

  // A paused task without a reason is indistinguishable from an abandoned
  // task, so the generic status endpoint enforces the same rule as
  // `POST /task/pause/:id`. Agents that only know the status tool therefore
  // cannot strand work silently.
  const pauseReason = status === "paused" ? (pausedReason ?? "").trim() : "";
  if (status === "paused" && !pauseReason) {
    throw new HTTPException(400, {
      message: "A pause reason is required when pausing a task",
    });
  }

  const column = await db.query.columnTable.findFirst({
    where: and(
      eq(columnTable.projectId, existingTask.projectId),
      eq(columnTable.slug, status),
    ),
  });

  const isReviewer = agentRole === "code-review";
  const existingStatus = existingTask.status;
  const submittedRole = existingTask.submittedRole;
  const leavingInReview =
    existingStatus === "in-review" && status !== "in-review";
  const hasReviewLock =
    existingTask.reviewClaimedBy != null &&
    existingTask.reviewClaimedBy === agentKeyId;
  const lockHeldByOther =
    existingTask.reviewClaimedBy != null &&
    existingTask.reviewClaimedBy !== agentKeyId;

  // Review ownership guard when pulling a task out of in-review:
  // 1. A reviewer may only finish (or rework) a review it currently holds.
  // 2. No agent may disrupt an in-flight review claimed by another reviewer.
  //    This also stops an implementer and a different reviewer from hijacking
  //    an active review. An unclaimed in-review task (no reviewer engaged) is
  //    still withdrawable by the current agent (e.g. the submitter reverting).
  if (leavingInReview) {
    if (isReviewer && !hasReviewLock) {
      throw new HTTPException(403, {
        message: "Task review is not claimed by you",
      });
    }
    if (lockHeldByOther) {
      throw new HTTPException(403, {
        message: "Task review is not claimed by you",
      });
    }
  }

  // A reviewer may finish the review (done) or hand the task back for rework
  // (in-progress), but must never resubmit it to in-review (infinite loop).
  if (isReviewer && status === "in-review") {
    throw new HTTPException(409, {
      message: "A reviewer cannot resubmit a task to in-review",
    });
  }

  const existingGate = isGateStatus(existingStatus) ? existingStatus : null;

  // Agents cannot skip a gate. Humans may still override from the web UI. The
  // policy lives in `task-stage.ts` so pause, resume, and release apply it too.
  assertStatusTransition({
    currentStatus: existingStatus,
    nextStatus: status,
    agentRole,
    agentKeyId,
    requiredRole: existingTask.requiredRole,
    submittedRole,
    claimedBy: existingTask.claimedBy,
  });

  // A write that repeats the current status is a lease renewal, not a stage
  // transition. Agents re-affirm the stage they are working in, and every such
  // write used to append a `status_changed` record whose old and new status
  // were identical, which buried the real transitions in the activity feed.
  // The guards above still run, so an unsafe repeat (a human handoff, a
  // reviewer resubmit) is still rejected.
  if (existingStatus === status) {
    // The task router already renews the lease of a holding caller after every
    // successful agent write, so returning the unchanged row is the whole
    // mutation: no record, no `updated_at` bump, nothing for the board to
    // re-read.
    return existingTask;
  }

  // Keep requiredRole aligned with the stage the task is entering. Gate
  // stages are claimable only by their owning role; leaving a gate frees the
  // stage claim so the next role can pick it up.
  let nextRequiredRole = existingTask.requiredRole;
  let nextSubmittedRole = existingTask.submittedRole;
  let clearClaim = false;
  if (status === "done") {
    nextRequiredRole = null;
    clearClaim = true;
  } else if (status === "in-review") {
    nextSubmittedRole = agentRole ?? existingTask.submittedRole;
    nextRequiredRole = "code-review";
  } else if (status === "in-testing") {
    nextRequiredRole = "testing";
    clearClaim = true;
  } else if (status === "in-acceptance") {
    nextRequiredRole = gateRequiredRole("in-acceptance", submittedRole);
    clearClaim = true;
  } else if (status === "ready-for-release") {
    nextRequiredRole = "devops";
    clearClaim = true;
  } else if (status === "in-progress") {
    if (existingStatus === "in-review") {
      nextRequiredRole = submittedRole ?? null;
    } else if (existingGate) {
      nextRequiredRole = gateReworkTarget(existingGate, submittedRole).requiredRole;
    } else {
      nextRequiredRole = isReviewer ? null : (agentRole ?? nextRequiredRole);
    }
    clearClaim = true;
  }

  // Leaving in-review releases the review lock. The lock is only meaningful
  // while a task is under review, so clear it on any non-in-review status.
  const releaseReviewLock = status !== "in-review";

  // Entering a stage the roster cannot take is recorded, not rejected: the work
  // still moves, and the gap shows up on the board read for a person to pick up.
  const [projectRow] = await db
    .select({ teamId: projectTable.teamId })
    .from(projectTable)
    .where(eq(projectTable.id, existingTask.projectId))
    .limit(1);
  const gapRole = await handoffGap(
    {
      status,
      requiredRole: nextRequiredRole,
      submittedRole: nextSubmittedRole,
      userId: existingTask.userId,
    },
    projectRow?.teamId,
  );

  const [updatedTask] = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(taskTable)
      .set({
        status,
        columnId: column?.id ?? null,
        requiredRole: nextRequiredRole,
        submittedRole: nextSubmittedRole,
        // Leaving `paused` for any other status clears the stale reason, the
        // same way `resumeTask` does.
        pausedReason: status === "paused" ? pauseReason : null,
        reviewClaimedBy: releaseReviewLock ? null : existingTask.reviewClaimedBy,
        reviewClaimedAt: releaseReviewLock ? null : existingTask.reviewClaimedAt,
        claimedBy: clearClaim ? null : existingTask.claimedBy,
        claimedAt: clearClaim ? null : existingTask.claimedAt,
        // A successful write from the current claimant is also a lease
        // renewal, so a working agent does not have to call renew separately.
        claimExpiresAt: clearClaim
          ? null
          : agentKeyId && existingTask.claimedBy === agentKeyId
            ? nextClaimExpiry()
            : existingTask.claimExpiresAt,
      })
      .where(eq(taskTable.id, id))
      .returning();

    if (!row) {
      throw new HTTPException(500, {
        message: "Failed to update task status",
      });
    }

    await writeTaskRecord(tx, {
      taskId: row.id,
      projectId: row.projectId,
      type: "status_changed",
      actor:
        actor ??
        actorFrom({ userId: currentUserId, agentKeyId, agentRole }),
      eventData: {
        oldStatus: existingTask.status,
        newStatus: status,
        ...(pauseReason ? { reason: pauseReason } : {}),
      },
    });

    if (gapRole) {
      await writeTaskRecord(tx, {
        taskId: row.id,
        projectId: row.projectId,
        type: "handoff_required",
        actor:
          actor ?? actorFrom({ userId: currentUserId, agentKeyId, agentRole }),
        eventData: { status, role: gapRole },
      });
    }

    return [row] as const;
  });

  await publishEvent("task.status_changed", {
    taskId: updatedTask.id,
    projectId: updatedTask.projectId,
    userId: currentUserId,
    oldStatus: existingTask.status,
    newStatus: status,
    title: updatedTask.title,
    assigneeId: updatedTask.userId,
    type: "status_changed",
    ...(status === "paused" ? { reason: pauseReason } : {}),
    // Persona attribution for the activity feed: several agent keys may share
    // one human `userId` (the persona is `metadata.agentRole`).
    agentKeyId,
  });

  await publishEvent("task-relation.refresh", {
    projectId: updatedTask.projectId,
    userId: currentUserId,
  });

  return updatedTask;
}

export default updateTaskStatus;
