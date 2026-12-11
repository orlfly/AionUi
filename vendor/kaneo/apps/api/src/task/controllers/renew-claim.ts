import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { nextClaimExpiry } from "../claim-lease";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";

/**
 * Best-effort lease extension for the implicit renewal after a write. Unlike
 * {@link renewClaim} it never throws: the write already succeeded, so a task
 * the caller no longer holds must not turn a good response into an error.
 */
export async function renewHeldClaim(
  taskId: string,
  agentKeyId: string,
): Promise<boolean> {
  const result = await db
    .update(taskTable)
    .set({
      claimExpiresAt: nextClaimExpiry(),
      // A renewal is not an edit: keep `updated_at` so the incremental board
      // read does not re-send a task nobody changed.
      updatedAt: sql`${taskTable.updatedAt}`,
    })
    .where(and(eq(taskTable.id, taskId), eq(taskTable.claimedBy, agentKeyId)));
  return (result.rowCount ?? 0) > 0;
}

/**
 * Extend the implementation claim lease for the caller's key. Renewal is the
 * only way a long task keeps its claim: once the lease elapses another holder
 * of the owning role may reclaim the task, after which this key's writes fail
 * with `claim lost`.
 */
export async function renewClaim({
  taskId,
  userId,
  agentKeyId,
  agentRole,
  actor,
}: {
  taskId: string;
  userId: string;
  agentKeyId?: string;
  agentRole?: string;
  actor?: TaskActor;
}) {
  if (!agentKeyId) {
    throw new HTTPException(403, {
      message: "Only an agent key can renew a claim",
    });
  }

  const renewed = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(taskTable)
      .set({ claimExpiresAt: nextClaimExpiry() })
      .where(
        and(eq(taskTable.id, taskId), eq(taskTable.claimedBy, agentKeyId)),
      )
      .returning();

    if (!row) {
      throw new HTTPException(409, {
        message:
          "Task claim was lost: it was released or reclaimed by another agent. Re-read the task before writing.",
      });
    }

    await writeTaskRecord(tx, {
      taskId: row.id,
      projectId: row.projectId,
      type: "claim-renewed",
      actor: actor ?? actorFrom({ userId, agentKeyId, agentRole }),
      eventData: { claimExpiresAt: row.claimExpiresAt?.toISOString() ?? null },
    });

    return row;
  });

  return renewed;
}

export default renewClaim;
