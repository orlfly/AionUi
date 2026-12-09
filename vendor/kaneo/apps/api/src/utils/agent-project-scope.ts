import { eq } from "drizzle-orm";
import type { Context } from "hono";
import db from "../database";
import { activityTable, taskTable } from "../database/schema";
import { assertProjectScope, type ApiKeyContext } from "./agent-role";

/**
 * Resolve the project a request targets from the route itself. `/task/{projectId}`
 * carries it directly; task-, activity-, and comment-scoped routes carry an id
 * that has to be resolved to its project.
 */
async function resolveRequestProjectId(c: Context): Promise<string | null> {
  const direct = c.req.param("projectId");
  if (direct) return direct;

  const id = c.req.param("id") ?? c.req.param("taskId");
  if (!id) return null;

  const [task] = await db
    .select({ projectId: taskTable.projectId })
    .from(taskTable)
    .where(eq(taskTable.id, id))
    .limit(1);
  if (task) return task.projectId;

  // Activity and comment ids are not task ids; resolve their project scope.
  const [record] = await db
    .select({ projectId: activityTable.projectId })
    .from(activityTable)
    .where(eq(activityTable.id, id))
    .limit(1);
  return record?.projectId ?? null;
}

/**
 * Reject a project-bound agent key on any route that targets a different
 * project. Session (human) callers have no apiKey and pass through untouched.
 *
 * This is the single place the binding is enforced for board reads and writes;
 * routes must not re-implement it, which is how the cross-project move path
 * once escaped the check.
 */
export function agentProjectScope() {
  return async (c: Context, next: () => Promise<void>) => {
    const apiKey = c.get("apiKey") as ApiKeyContext | undefined;
    if (!apiKey?.projectId) {
      await next();
      return;
    }
    const projectId = await resolveRequestProjectId(c);
    if (projectId) {
      assertProjectScope(apiKey, projectId);
    }
    await next();
  };
}
