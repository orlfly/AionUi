import { HTTPException } from "hono/http-exception";
import { resolveTeamRole } from "./team-role";

// Back-compat shim for the old workspace access validator. Routes still
// calling `validateWorkspaceAccess(userId, teamId, apiKeyId?)` will be
// re-checked as a team membership check; apiKeyId is ignored.
export async function validateWorkspaceAccess(
  userId: string,
  teamId: string,
  _apiKeyId?: string,
) {
  const role = await resolveTeamRole(userId, teamId);

  if (!role) {
    // 403 rather than 401: the caller is authenticated but not a member, so
    // revealing the team's existence to a stranger leaks nothing.
    throw new HTTPException(403, { message: "Not a member of this team" });
  }
}
