import type { AgentRole } from "@kaneo/permissions";

/** Mandatory delivery gates inserted after implementation and review. */
export const GATE_STATUSES = [
  "in-testing",
  "in-acceptance",
  "ready-for-release",
] as const;

export type GateStatus = (typeof GATE_STATUSES)[number];

/** Roles that own a document or design artifact rather than code. */
const ARTIFACT_ROLES = new Set<AgentRole>([
  "product-design",
  "architecture-design",
  "ui-design",
]);

export function isGateStatus(status: string): status is GateStatus {
  return (GATE_STATUSES as readonly string[]).includes(status);
}

export function isArtifactRole(role: string | null | undefined): role is AgentRole {
  return role !== null && role !== undefined && ARTIFACT_ROLES.has(role as AgentRole);
}

/**
 * The gate stage a role is allowed to claim. Implementation roles return null
 * because they work from `to-do` and `in-progress`.
 */
export function gateStatusForRole(role: AgentRole | undefined): GateStatus | null {
  if (role === "testing") return "in-testing";
  if (role === "devops") return "ready-for-release";
  if (isArtifactRole(role)) return "in-acceptance";
  return null;
}

/**
 * Route a passed review. Code work needs independent testing; document and
 * design work goes back to its owning role for acceptance.
 */
export function reviewPassTarget(submittedRole: string | null | undefined): {
  status: GateStatus;
  requiredRole: AgentRole;
} {
  if (isArtifactRole(submittedRole)) {
    return { status: "in-acceptance", requiredRole: submittedRole };
  }
  return { status: "in-testing", requiredRole: "testing" };
}

/** Required role advertised while a task waits in a gate stage. */
export function gateRequiredRole(
  status: GateStatus,
  submittedRole: string | null | undefined,
): AgentRole {
  if (status === "in-testing") return "testing";
  if (status === "ready-for-release") return "devops";
  return isArtifactRole(submittedRole) ? submittedRole : "product-design";
}

/** Rework target and role when a gate rejects the submitted work. */
export function gateReworkTarget(
  status: GateStatus,
  submittedRole: string | null | undefined,
): { status: "in-progress"; requiredRole: AgentRole | null } {
  if (status === "in-testing") return { status: "in-progress", requiredRole: "coding" };
  if (status === "in-acceptance" && isArtifactRole(submittedRole)) {
    return { status: "in-progress", requiredRole: submittedRole };
  }
  return { status: "in-progress", requiredRole: "devops" };
}
