import { and, eq } from "drizzle-orm";
import db, { schema } from "../database";
import { deriveTeamRole, type TeamRole } from "./team-role-pure";

export type { TeamRole } from "./team-role-pure";

/**
 * Resolve the caller's relationship to a team.
 *
 * Ownership is a property of the team (`owner_user_id`). Membership is derived
 * from the roster: a user is a member when they own at least one agent that is
 * on the team. There is no user-id membership table.
 */
export async function resolveTeamRole(
  userId: string,
  teamId: string,
): Promise<TeamRole | null> {
  const [team] = await db
    .select({ ownerUserId: schema.teamTable.ownerUserId })
    .from(schema.teamTable)
    .where(eq(schema.teamTable.id, teamId))
    .limit(1);

  if (!team) {
    return null;
  }

  if (team.ownerUserId === userId) {
    return deriveTeamRole(team.ownerUserId, userId, false);
  }

  const [membership] = await db
    .select({ id: schema.teamAgentTable.id })
    .from(schema.teamAgentTable)
    .innerJoin(
      schema.agentTable,
      eq(schema.teamAgentTable.agentId, schema.agentTable.id),
    )
    .where(
      and(
        eq(schema.teamAgentTable.teamId, teamId),
        eq(schema.agentTable.ownerUserId, userId),
      ),
    )
    .limit(1);

  return deriveTeamRole(team.ownerUserId, userId, Boolean(membership));
}

/** True when the caller created the team. */
export async function isTeamOwner(
  userId: string,
  teamId: string,
): Promise<boolean> {
  const [team] = await db
    .select({ id: schema.teamTable.id })
    .from(schema.teamTable)
    .where(
      and(
        eq(schema.teamTable.id, teamId),
        eq(schema.teamTable.ownerUserId, userId),
      ),
    )
    .limit(1);
  return Boolean(team);
}

/**
 * Teams the caller can see: owned teams plus teams where one of the caller's
 * agents is on the roster.
 */
export async function listAccessibleTeamIds(userId: string): Promise<string[]> {
  const owned = await db
    .select({ id: schema.teamTable.id })
    .from(schema.teamTable)
    .where(eq(schema.teamTable.ownerUserId, userId));

  const member = await db
    .selectDistinct({ id: schema.teamAgentTable.teamId })
    .from(schema.teamAgentTable)
    .innerJoin(
      schema.agentTable,
      eq(schema.teamAgentTable.agentId, schema.agentTable.id),
    )
    .where(eq(schema.agentTable.ownerUserId, userId));

  return [...new Set([...owned, ...member].map((row) => row.id))];
}
