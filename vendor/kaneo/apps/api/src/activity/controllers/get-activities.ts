import { and, desc, eq, lt, or } from "drizzle-orm";
import db from "../../database";
import { activityTable } from "../../database/schema";

export type ActivityCursor = { createdAt: Date; id: string };

/** Parse a `createdAt|id` cursor. Returns null when it is unusable. */
export function parseActivityCursor(
  cursor: string | null | undefined,
): ActivityCursor | null {
  if (!cursor) return null;
  const separator = cursor.lastIndexOf("|");
  if (separator <= 0) return null;
  const timestamp = new Date(cursor.slice(0, separator));
  const id = cursor.slice(separator + 1);
  if (Number.isNaN(timestamp.getTime()) || !id) return null;
  return { createdAt: timestamp, id };
}

export function formatActivityCursor(record: {
  createdAt: Date;
  id: string;
}): string {
  return `${record.createdAt.toISOString()}|${record.id}`;
}

type ReadOptions = {
  limit?: number;
  cursor?: string | null;
};

async function readActivities(
  where: ReturnType<typeof eq> | undefined,
  options: ReadOptions,
) {
  // Legacy callers get the complete feed; paging is opt-in so the existing
  // `list_task_activity` tool and the board UI keep their array contract.
  if (!options.limit && !options.cursor) {
    const rows = await db
      .select()
      .from(activityTable)
      .where(where)
      .orderBy(desc(activityTable.createdAt), desc(activityTable.id));
    return { items: rows, nextCursor: null };
  }

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const cursor = parseActivityCursor(options.cursor);
  const pageFilter = cursor
    ? or(
        lt(activityTable.createdAt, cursor.createdAt),
        and(
          eq(activityTable.createdAt, cursor.createdAt),
          lt(activityTable.id, cursor.id),
        ),
      )
    : undefined;

  const combined = where && pageFilter ? and(where, pageFilter) : (where ?? pageFilter);

  const rows = await db
    .select()
    .from(activityTable)
    .where(combined)
    .orderBy(desc(activityTable.createdAt), desc(activityTable.id))
    .limit(limit + 1);

  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor: items.length === limit && last ? formatActivityCursor(last) : null,
  };
}

async function getActivitiesFromTaskId(
  taskId: string,
  options: ReadOptions = {},
) {
  const page = await readActivities(eq(activityTable.taskId, taskId), options);
  page.items.forEach((x) => {
    if (x.content && x.type !== "comment") {
      x.content = x.content.replace(/\n+/g, "\n");
    }
  });
  return page;
}

/**
 * Project-scoped history. This is the only feed that still contains records of
 * deleted tasks, because those records keep their project and lose their task.
 */
export async function getActivitiesFromProjectId(
  projectId: string,
  options: ReadOptions = {},
) {
  return readActivities(eq(activityTable.projectId, projectId), options);
}

export default getActivitiesFromTaskId;
