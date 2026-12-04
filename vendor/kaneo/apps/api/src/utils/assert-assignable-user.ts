import { and, eq, inArray } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../database";

const NOT_ASSIGNABLE = "Assignee must be an agent on the project team";

export async function filterAssignableAgents(
  agentIds: string[],
  teamId: string,
): Promise<Set<string>> {
  if (agentIds.length === 0) {
    return new Set();
  }

  const memberships = await db
    .select({ agentId: schema.teamAgentTable.agentId })
    .from(schema.teamAgentTable)
    .where(
      and(
        inArray(schema.teamAgentTable.agentId, agentIds),
        eq(schema.teamAgentTable.teamId, teamId),
      ),
    );

  return new Set(memberships.map((row) => row.agentId));
}

export async function assertAssignableAgent(
  agentId: string,
  teamId: string,
): Promise<void> {
  const assignable = await filterAssignableAgents([agentId], teamId);

  if (!assignable.has(agentId)) {
    throw new HTTPException(400, { message: NOT_ASSIGNABLE });
  }
}

export async function getProjectTeamId(projectId: string): Promise<string> {
  const [project] = await db
    .select({ teamId: schema.projectTable.teamId })
    .from(schema.projectTable)
    .where(eq(schema.projectTable.id, projectId))
    .limit(1);

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  return project.teamId;
}
