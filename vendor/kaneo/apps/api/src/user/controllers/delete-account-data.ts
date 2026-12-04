import { APIError } from "better-auth/api";
import { and, eq, inArray, ne } from "drizzle-orm";
import db from "../../database";
import {
  agentTable,
  teamAgentTable,
  teamTable,
} from "../../database/schema";
import {
  formatBlockedTeamsMessage,
  planAccountDeletion,
  type TeamMembershipSummary,
} from "../account-deletion";

async function collectMemberships(
  userId: string,
): Promise<TeamMembershipSummary[]> {
  const ownedTeams = await db
    .select({ teamId: teamTable.id, teamName: teamTable.name })
    .from(teamTable)
    .where(eq(teamTable.ownerUserId, userId));

  if (ownedTeams.length === 0) {
    return [];
  }

  const teamIds = ownedTeams.map((team) => team.teamId);
  const otherOwnersRoster = await db
    .select({ teamId: teamAgentTable.teamId })
    .from(teamAgentTable)
    .innerJoin(agentTable, eq(teamAgentTable.agentId, agentTable.id))
    .where(
      and(
        inArray(teamAgentTable.teamId, teamIds),
        ne(agentTable.ownerUserId, userId),
      ),
    );

  return ownedTeams.map((team) => {
    const memberCount =
      otherOwnersRoster.filter((row) => row.teamId === team.teamId).length + 1;
    return {
      teamId: team.teamId,
      teamName: team.teamName,
      isOwner: true,
      memberCount,
      ownerCount: 1,
    };
  });
}

export async function deleteAccountData(userId: string) {
  const plan = planAccountDeletion(await collectMemberships(userId));

  if (plan.blockedTeamNames.length > 0) {
    throw new APIError("CONFLICT", {
      message: formatBlockedTeamsMessage(plan.blockedTeamNames),
    });
  }

  if (plan.teamIdsToDelete.length > 0) {
    await db
      .delete(teamTable)
      .where(inArray(teamTable.id, plan.teamIdsToDelete));
  }

  return plan;
}

export default deleteAccountData;
