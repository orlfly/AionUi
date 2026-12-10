import { eq } from "drizzle-orm";
import db from "../../database";
import { agentTable, userTable } from "../../database/schema";

/**
 * Resolve the caller identity for `GET /api/user/me`.
 *
 * Two credential kinds reach this route:
 *
 * - An agent token (`Authorization: Bearer <agent token>`): the caller is a
 *   roster agent acting under its owner's data, so the identity is the agent
 *   itself. The Kanban MCP `whoami` tool and the `kaneo-*` skills both read this
 *   shape to decide what they may report, so `id` is the agent id and `role` is
 *   the agent role.
 * - A session cookie or user bearer token: the caller is the signed-in user.
 *
 * Returns `null` when the row behind the credential no longer exists, which the
 * route surfaces as a 401 rather than an empty identity.
 */
export async function getCurrentUser({
  userId,
  agentId,
  agentRole,
}: {
  userId: string;
  agentId?: string | null;
  agentRole?: string | null;
}): Promise<{
  id: string;
  name: string;
  email: string;
  role: string | null;
} | null> {
  if (agentId) {
    const rows = await db
      .select({
        id: agentTable.id,
        name: agentTable.name,
        role: agentTable.role,
        email: userTable.email,
      })
      .from(agentTable)
      .leftJoin(userTable, eq(userTable.id, agentTable.ownerUserId))
      .where(eq(agentTable.id, agentId))
      .limit(1);
    const agent = rows[0];
    if (!agent) {
      return null;
    }
    return {
      id: agent.id,
      name: agent.name,
      email: agent.email ?? "",
      role: agent.role ?? agentRole ?? null,
    };
  }

  const rows = await db
    .select({ id: userTable.id, name: userTable.name, email: userTable.email })
    .from(userTable)
    .where(eq(userTable.id, userId))
    .limit(1);
  const user = rows[0];
  if (!user) {
    return null;
  }
  return { id: user.id, name: user.name, email: user.email, role: null };
}
