import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import { projectTable, teamAgentTable } from "../database/schema";

export async function assertProjectAssignee(
  projectId: string,
  agentId: string,
) {
  const [member] = await db
    .select({ id: teamAgentTable.id })
    .from(teamAgentTable)
    .innerJoin(projectTable, eq(projectTable.teamId, teamAgentTable.teamId))
    .where(
      and(
        eq(projectTable.id, projectId),
        eq(teamAgentTable.agentId, agentId),
      ),
    )
    .limit(1);
  if (!member) {
    throw new HTTPException(400, {
      message: "Assignee must be an agent on the project team",
    });
  }
}
