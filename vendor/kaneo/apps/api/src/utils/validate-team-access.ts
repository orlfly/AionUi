import { HTTPException } from "hono/http-exception";
import { resolveTeamRole } from "./team-role";

export async function validateTeamAccess(userId: string, teamId: string) {
  const role = await resolveTeamRole(userId, teamId);

  if (!role) {
    // 403 rather than 401: the caller is authenticated but not a member, so
    // revealing the team's existence to a stranger leaks nothing.
    throw new HTTPException(403, { message: "Not a member of this team" });
  }
}
