import { and, asc, eq, gt, or } from "drizzle-orm";
import db from "../../database";
import { activityTable, taskTable } from "../../database/schema";

/** A cursor older than this cannot be trusted; the client must resync. */
export const TASK_CHANGE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

type ChangeCursor = { updatedAt: Date; id: string };

function parseCursor(cursor: string | null | undefined): ChangeCursor | null {
  if (!cursor) return null;
  const separator = cursor.lastIndexOf("|");
  if (separator <= 0) return null;
  const updatedAt = new Date(cursor.slice(0, separator));
  // A timestamp-only cursor (`<iso>|`) is valid: it means "everything after
  // this instant", which an empty id expresses because every id sorts after it.
  const id = cursor.slice(separator + 1);
  if (Number.isNaN(updatedAt.getTime())) return null;
  return { updatedAt, id };
}

/**
 * Incremental board read. Returns only tasks changed after the cursor plus the
 * ids of tasks deleted in the same window, so a client can converge without
 * fetching the whole project on every pass.
 *
 * A cursor older than the retention window, or one that cannot be parsed,
 * returns `resync: true` and no tasks: the caller performs a full read.
 */
export async function getTaskChanges({
  projectId,
  since,
  limit,
}: {
  projectId: string;
  since?: string | null;
  limit?: number;
}) {
  const cursor = parseCursor(since);
  const stale =
    !cursor || Date.now() - cursor.updatedAt.getTime() > TASK_CHANGE_RETENTION_MS;
  if (stale) {
    return { tasks: [], removed: [], nextCursor: null, resync: true as const };
  }

  const pageSize = Math.min(Math.max(limit ?? 100, 1), 500);
  const afterCursor = or(
    gt(taskTable.updatedAt, cursor.updatedAt),
    and(
      eq(taskTable.updatedAt, cursor.updatedAt),
      gt(taskTable.id, cursor.id),
    ),
  );

  const rows = await db
    .select()
    .from(taskTable)
    .where(and(eq(taskTable.projectId, projectId), afterCursor))
    .orderBy(asc(taskTable.updatedAt), asc(taskTable.id))
    .limit(pageSize);

  const deletions = await db
    .select({ eventData: activityTable.eventData })
    .from(activityTable)
    .where(
      and(
        eq(activityTable.projectId, projectId),
        eq(activityTable.type, "deleted"),
        gt(activityTable.createdAt, cursor.updatedAt),
      ),
    );

  const removed = deletions
    .map((row) => {
      const data = row.eventData;
      if (!data || typeof data !== "object") return null;
      const id = (data as Record<string, unknown>).deletedTaskId;
      return typeof id === "string" ? id : null;
    })
    .filter((id): id is string => Boolean(id));

  const last = rows[rows.length - 1];
  return {
    tasks: rows,
    removed,
    // With no rows the position does not advance, so echo the caller's cursor.
    // Returning null would force a full resync on every idle poll.
    nextCursor: last ? `${last.updatedAt.toISOString()}|${last.id}` : (since ?? null),
    resync: false as const,
  };
}

export default getTaskChanges;
