import { describe, expect, it } from "vitest";
import { deriveTeamRole } from "../../apps/api/src/utils/team-role-pure";

describe("deriveTeamRole", () => {
  it("returns owner for the team creator", () => {
    expect(deriveTeamRole("user-1", "user-1", false)).toBe("owner");
  });

  it("returns member when the caller owns a roster agent", () => {
    expect(deriveTeamRole("owner-1", "user-1", true)).toBe("member");
  });

  it("returns null for a non-member", () => {
    expect(deriveTeamRole("owner-1", "user-1", false)).toBeNull();
  });

  it("returns null when the team has no owner and the caller has no agent", () => {
    expect(deriveTeamRole(null, "user-1", false)).toBeNull();
  });

  it("never derives owner from roster membership", () => {
    expect(deriveTeamRole("owner-1", "user-1", true)).not.toBe("owner");
  });
});
