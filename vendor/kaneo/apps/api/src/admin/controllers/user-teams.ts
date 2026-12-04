import { HTTPException } from "hono/http-exception";
import { listTeamAgents, listTeamsForUser } from "../../team/controllers";

export async function listUserTeams(userId: string) {
  return listTeamsForUser(userId);
}

export async function listMembersForTeam(teamId: string) {
  // The roster is agent-based. The admin view has no caller identity, so no
  // entry is marked as "mine" and local assistant ids stay hidden.
  return listTeamAgents(teamId, "");
}

function membershipIsOwnerManaged(): never {
  throw new HTTPException(409, {
    message:
      "Team membership is assistant-based. The team owner adds or removes an assistant identity through the team roster.",
  });
}

export async function addUserToTeam(
  _userId: string,
  _teamId: string,
  _role: "owner" | "member" = "member",
) {
  return membershipIsOwnerManaged();
}

export async function removeUserFromTeam(_userId: string, _teamId: string) {
  return membershipIsOwnerManaged();
}

export async function changeTeamMemberRole(
  _teamId: string,
  _userId: string,
  _role: "owner" | "member",
): Promise<{ updated: boolean; reason?: string; role?: string }> {
  return membershipIsOwnerManaged();
}

export default {
  listUserTeams,
  listMembersForTeam,
  addUserToTeam,
  removeUserFromTeam,
  changeTeamMemberRole,
};
