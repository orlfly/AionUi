export type TeamRole = "owner" | "member";

/**
 * Pure role derivation shared by the database resolver and unit tests.
 *
 * Ownership comes from the team row. Membership is only possible when the
 * caller owns at least one agent on the roster. A caller can never be both.
 */
export function deriveTeamRole(
  ownerUserId: string | null | undefined,
  callerId: string,
  hasRosterAgent: boolean,
): TeamRole | null {
  if (ownerUserId && ownerUserId === callerId) {
    return "owner";
  }
  return hasRosterAgent ? "member" : null;
}
