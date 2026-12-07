import { describe, expect, it } from "vitest";
import {
  gateRequiredRole,
  gateReworkTarget,
  gateStatusForRole,
  isArtifactRole,
  reviewPassTarget,
} from "../../apps/api/src/task/task-stage";

describe("delivery gate routing", () => {
  it("routes every implementation role to its gate stage", () => {
    expect(gateStatusForRole("testing")).toBe("in-testing");
    expect(gateStatusForRole("devops")).toBe("ready-for-release");
    expect(gateStatusForRole("product-design")).toBe("in-acceptance");
    expect(gateStatusForRole("architecture-design")).toBe("in-acceptance");
    expect(gateStatusForRole("ui-design")).toBe("in-acceptance");
    expect(gateStatusForRole("coding")).toBeNull();
    expect(gateStatusForRole("code-review")).toBeNull();
  });

  it("sends code review passes to testing", () => {
    expect(reviewPassTarget("coding")).toEqual({
      status: "in-testing",
      requiredRole: "testing",
    });
    expect(reviewPassTarget("testing")).toEqual({
      status: "in-testing",
      requiredRole: "testing",
    });
    expect(reviewPassTarget(undefined)).toEqual({
      status: "in-testing",
      requiredRole: "testing",
    });
  });

  it("sends document and design review passes back to their owner", () => {
    for (const role of [
      "product-design",
      "architecture-design",
      "ui-design",
    ] as const) {
      expect(isArtifactRole(role)).toBe(true);
      expect(reviewPassTarget(role)).toEqual({
        status: "in-acceptance",
        requiredRole: role,
      });
    }
  });

  it("advertises the owning role while waiting in a gate", () => {
    expect(gateRequiredRole("in-testing", "coding")).toBe("testing");
    expect(gateRequiredRole("ready-for-release", "coding")).toBe("devops");
    expect(gateRequiredRole("in-acceptance", "ui-design")).toBe("ui-design");
  });

  it("routes gate failures back to the role that can fix them", () => {
    expect(gateReworkTarget("in-testing", "coding")).toEqual({
      status: "in-progress",
      requiredRole: "coding",
    });
    expect(gateReworkTarget("in-acceptance", "architecture-design")).toEqual({
      status: "in-progress",
      requiredRole: "architecture-design",
    });
    expect(gateReworkTarget("ready-for-release", "coding")).toEqual({
      status: "in-progress",
      requiredRole: "devops",
    });
  });
});
