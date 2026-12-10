import type { AgentRole } from "@kaneo/permissions";
import { HUMAN_REQUIRED_ROLE, isHumanRequiredRole } from "@kaneo/permissions";
import { and, eq, isNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../../database";
import { agentTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { listOpenBlockers } from "../../task-relation/blockers";
import { gateStatusForRole } from "../task-stage";
import { nextClaimExpiry } from "../claim-lease";
import { actorFrom, writeTaskRecord } from "./task-record";

type ClaimResult = {
  taskId: string;
  title: string;
  status: string;
  claimed: true;
  // Always false here: `claimTask` performs a real claim. `claim-next` sets it
  // to true when it resumes work the caller's key already holds (Kaneo #57).
  resumed: boolean;
};

/**
 * Atomically claim a task for the current user. The UPDATE ... WHERE
 * guard ensures only one concurrent caller wins.
 *
 * Two distinct claim kinds:
 *
 * 1. Implementation claim (all roles except code-review): claims a `to-do`
 *    task, sets the assignee (userId/claimedBy/claimedAt) and moves it to
 *    `in-progress`.
 *
 * 2. Review claim (code-review): claims an `in-review` task by taking the
 *    review lock (reviewClaimedBy/reviewClaimedAt). It never touches the
 *    implementer's claim fields (userId/claimedBy/claimedAt) and leaves the
 *    status `in-review`, so concurrent reviewers are excluded via the lock
 *    while the original attribution is preserved.
 */
export async function claimTask({
  taskId,
  userId,
  agentKeyId,
  agentRole,
  agentId,
}: {
  taskId: string;
  userId: string;
  agentKeyId?: string;
  agentRole?: AgentRole;
  /** Roster agent id the caller acts as, recorded on the audit row. */
  agentId?: string;
}): Promise<ClaimResult> {
  const now = new Date();

  const isCodeReview = agentRole === "code-review";
  const gateStatus = gateStatusForRole(agentRole);

  // Verify the task is claimable by this agent before locking on it.
  const [candidate] = await db
    .select({
      id: schema.taskTable.id,
      status: schema.taskTable.status,
      userId: schema.taskTable.userId,
      assigneeOwnerId: agentTable.ownerUserId,
      claimedBy: schema.taskTable.claimedBy,
      requiredRole: schema.taskTable.requiredRole,
      reviewClaimedBy: schema.taskTable.reviewClaimedBy,
      claimExpiresAt: schema.taskTable.claimExpiresAt,
      title: schema.taskTable.title,
    })
    .from(schema.taskTable)
    .leftJoin(agentTable, eq(agentTable.id, schema.taskTable.userId))
    .where(eq(schema.taskTable.id, taskId))
    .limit(1);

  if (!candidate) {
    throw new HTTPException(404, { message: "Task not found" });
  }

  // Persona ownership. Several API keys may share one `userId` (the human team
  // member) while the persona lives in `metadata.agentRole`; authorization must
  // therefore key on the caller's *key* (`claimedBy`), exactly like
  // `claim-next` does (Kaneo #57). Matching on `userId` alone let any persona
  // resume another persona's in-progress work. Callers without a key (human
  // sessions) keep the original `userId` semantics.
  const hasAgentKey = agentKeyId !== undefined && agentKeyId !== "";
  // "Mine" mirrors claim-next rule 1: the task is held by this persona's key,
  // or it is assigned to my (possibly shared) user and no persona has claimed
  // it yet. A task held by another persona's key is never mine.
  const ownedByCaller = hasAgentKey
    ? candidate.claimedBy === agentKeyId ||
      (candidate.claimedBy === null && candidate.assigneeOwnerId === userId)
    : candidate.assigneeOwnerId === userId;
  const isMineInProgress =
    !isCodeReview && candidate.status === "in-progress" && ownedByCaller;
  // A claim whose lease elapsed is reclaimable by the role that owns the
  // stage. The compare-and-swap below keeps two reclaimers from both winning.
  const stalledClaim =
    !isCodeReview &&
    candidate.status === "in-progress" &&
    candidate.claimedBy !== null &&
    candidate.claimedBy !== agentKeyId &&
    candidate.claimExpiresAt !== null &&
    candidate.claimExpiresAt.getTime() <= now.getTime();
  const isGateCandidate =
    !isCodeReview && gateStatus !== null && candidate.status === gateStatus;
  const statusAllowed = isCodeReview
    ? candidate.status === "in-review"
    : candidate.status === "to-do" || isMineInProgress || isGateCandidate || stalledClaim;
  if (!statusAllowed) {
    throw new HTTPException(409, {
      message: isCodeReview
        ? "Task is not available for claiming (not in in-review status)"
        : "Task is not available for claiming (already assigned or not in an actionable stage)",
    });
  }

  // A task marked `requiredRole = "human"` is reserved for a human team member.
  // No agent (including code-review) may claim it. Humans without an API key
  // (agentRole === undefined) may claim it as long as they meet the other rules.
  const taskRequiresHuman = isHumanRequiredRole(candidate.requiredRole);
  if (taskRequiresHuman && agentRole !== undefined) {
    throw new HTTPException(403, {
      message: "Task is reserved for human team members",
    });
  }

  // Mutex: if another reviewer already holds the review lock, this task is
  // busy, not merely role-ineligible.
  const reviewTakenByOther =
    isCodeReview &&
    candidate.reviewClaimedBy != null &&
    candidate.reviewClaimedBy !== agentKeyId;
  if (reviewTakenByOther) {
    throw new HTTPException(409, {
      message: "Task review is already claimed by another reviewer",
    });
  }

  // Re-claiming a review this key already holds is a resume, not a new claim.
  // `claim-next` returns the caller's own in-review task first, so an agent
  // loop that keeps asking for work would otherwise write a `review-claimed`
  // activity row (and broadcast it to the project) on every iteration.
  if (isCodeReview && agentKeyId && candidate.reviewClaimedBy === agentKeyId) {
    return {
      taskId: candidate.id,
      title: candidate.title ?? "",
      status: "in-review",
      claimed: true,
      resumed: true,
    };
  }

  const assignedToMe = candidate.assigneeOwnerId === userId;
  const claimedByAnotherPersona =
    hasAgentKey &&
    candidate.claimedBy !== null &&
    candidate.claimedBy !== agentKeyId;
  // Whether the task's `requiredRole` admits this caller's persona (or a human
  // caller, who may take untyped or explicitly human-only tasks).
  const roleAllows =
    agentRole === undefined
      ? taskRequiresHuman || candidate.requiredRole === null
      : candidate.requiredRole === null || candidate.requiredRole === agentRole;
  // Implementation-claim authorization. A keyed caller may act on a task its
  // own key holds, on one that is still unclaimed, or on one its shared human
  // user is assigned but no persona has taken — always with a matching role.
  // A task held by another persona's key is never claimable, and human callers
  // keep the original assignee bypass. code-review claims are exempt from the
  // implementer rules: they match any unlocked in-review task (the review mutex
  // above already rejected another reviewer).
  const implementationAllowed = isGateCandidate
    ? !claimedByAnotherPersona &&
      roleAllows &&
      (candidate.claimedBy === null || candidate.claimedBy === agentKeyId)
    : stalledClaim
      ? roleAllows
      : hasAgentKey
        ? !claimedByAnotherPersona &&
          roleAllows &&
          (candidate.claimedBy === agentKeyId ||
            (candidate.claimedBy === null &&
              (candidate.userId === null || assignedToMe)))
        : assignedToMe || (candidate.userId === null && roleAllows);
  const claimAllowed = isCodeReview
    ? candidate.status === "in-review"
    : implementationAllowed;
  if (!claimAllowed) {
    const lostClaim =
      hasAgentKey &&
      candidate.claimedBy !== null &&
      candidate.claimedBy !== agentKeyId &&
      candidate.status === "in-progress";
    throw new HTTPException(403, {
      message: lostClaim
        ? "Task claim was lost: another agent key holds this task. Re-read the task before writing."
        : "Task is not claimable by this agent role (assignee mismatch or required role does not match)",
    });
  }

  // Resuming my own in-progress task (e.g. a task sent back for rework): it
  // is already assigned to me and already in-progress, so claiming is a no-op.
  if (isMineInProgress) {
    return {
      taskId: candidate.id,
      title: candidate.title ?? "",
      status: "in-progress",
      claimed: true,
      resumed: true,
    };
  }
  if (isGateCandidate && candidate.claimedBy === agentKeyId) {
    return {
      taskId: candidate.id,
      title: candidate.title ?? "",
      status: gateStatus,
      claimed: true,
      resumed: true,
    };
  }

  // An explicit claim must respect dependencies too: starting a task whose
  // `blocks` blocker is open would only produce work that has to be paused
  // again. The error names the blockers so the caller can wait or act on them.
  const openBlockers = await listOpenBlockers(candidate.id);
  if (!isCodeReview && openBlockers.length > 0) {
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

  // Re-check under the row lock
  const whereClauses = [
    eq(schema.taskTable.id, taskId),
    eq(schema.taskTable.status, isGateCandidate ? gateStatus : isCodeReview ? "in-review" : "to-do"),
  ];
  if (isGateCandidate) {
    whereClauses.push(
      sql<boolean>`(${schema.taskTable.claimedBy} IS NULL OR ${schema.taskTable.claimedBy} = ${agentKeyId ?? ""})`,
    );
    if (agentRole !== undefined) {
      whereClauses.push(
        sql<boolean>`(${schema.taskTable.requiredRole} IS NULL OR ${schema.taskTable.requiredRole} = ${agentRole})`,
      );
    }
  } else if (stalledClaim) {
    // Compare-and-swap on the exact claimant that went stale, so two clients
    // reclaiming at once cannot both win.
    whereClauses.push(
      sql`${schema.taskTable.claimedBy} = ${candidate.claimedBy}`,
    );
    if (agentRole !== undefined) {
      whereClauses.push(
        sql<boolean>`(${schema.taskTable.requiredRole} IS NULL OR ${schema.taskTable.requiredRole} = ${agentRole})`,
      );
    }
  } else if (assignedToMe) {
    whereClauses.push(
      sql`EXISTS (
        SELECT 1 FROM "agent" a
        WHERE a.id = ${schema.taskTable.userId}
          AND a.owner_user_id = ${userId}
      )`,
    );
  } else if (isCodeReview) {
    // Take the review lock only if it is free or already held by this key.
    whereClauses.push(
      sql<boolean>`(${schema.taskTable.reviewClaimedBy} IS NULL OR ${schema.taskTable.reviewClaimedBy} = ${agentKeyId ?? ""})`,
    );
  } else {
    whereClauses.push(isNull(schema.taskTable.userId));
    if (agentRole !== undefined) {
      // Re-agents must additionally be an agent role, and requiredRole is
      // either null or exactly their role. (`human` is already rejected above.)
      whereClauses.push(
        sql<boolean>`(${schema.taskTable.requiredRole} IS NULL OR ${schema.taskTable.requiredRole} = ${agentRole})`,
      );
    } else {
      // Human claimers may take null or human-required tasks.
      whereClauses.push(
        sql<boolean>`(${schema.taskTable.requiredRole} IS NULL OR ${schema.taskTable.requiredRole} = ${HUMAN_REQUIRED_ROLE})`,
      );
    }
  }

  const [claimed] = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.taskTable)
      .set(
        isCodeReview
          ? {
              // Review claim: lock the review, never touch implementer fields
              // or the task status.
              reviewClaimedBy: agentKeyId ?? null,
              reviewClaimedAt: now,
            }
          : isGateCandidate || stalledClaim
            ? {
                claimedBy: agentKeyId ?? null,
                claimedAt: now,
                claimExpiresAt: nextClaimExpiry(now),
              }
            : {
                claimedBy: agentKeyId ?? null,
                claimedAt: now,
                claimExpiresAt: nextClaimExpiry(now),
                status: "in-progress",
              },
      )
      .where(and(...whereClauses))
      .returning();

    if (!row) return [];

    await writeTaskRecord(tx, {
      taskId: row.id,
      projectId: row.projectId,
      type: stalledClaim
        ? "reclaimed"
        : isCodeReview
          ? "review-claimed"
          : "claimed",
      actor: actorFrom({
        userId,
        agentKeyId: agentKeyId ?? null,
        agentRole,
        actorAgentId: agentId ?? null,
      }),
      eventData: {
        kind: isCodeReview ? "review" : "implementation",
        // One record covers the whole claim, including the stage move, so the
        // history shows where the task was and where the claim put it.
        oldStatus: candidate.status,
        newStatus: row.status,
        ...(stalledClaim
          ? { previousClaimant: candidate.claimedBy, reason: "stalled" }
          : {}),
      },
    });

    return [row] as const;
  });

  if (!claimed) {
    throw new HTTPException(409, {
      message: isCodeReview
        ? "Task review is already claimed by another reviewer"
        : "Task is not available for claiming (already assigned or not in to-do status)",
    });
  }

  await publishEvent("task.claimed", {
    taskId: claimed.id,
    projectId: claimed.projectId,
    userId,
    title: claimed.title,
    type: isCodeReview ? "review-claimed" : "claimed",
  });

  // Implementation claims move the task to in-progress and therefore change
  // its status; review claims keep it in-review, so only emit status_changed
  // for the former.
  if (!isCodeReview && !isGateCandidate) {
    await publishEvent("task.status_changed", {
      taskId: claimed.id,
      projectId: claimed.projectId,
      userId,
      oldStatus: candidate.status,
      newStatus: claimed.status,
      title: claimed.title,
      assigneeId: claimed.userId,
      type: "status_changed",
    });
  }

  return {
    taskId: claimed.id,
    title: claimed.title,
    status: claimed.status,
    claimed: true,
    resumed: false,
  };
}
export default claimTask;
