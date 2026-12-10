import { HTTPException } from "hono/http-exception";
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

/**
 * The stage a paused task returns to. A paused task keeps the role and stage it
 * was working in, so resuming must restore that stage instead of dropping the
 * task into `in-progress` and silently skipping a gate.
 */
export function resumeTargetStatus(
  requiredRole: string | null | undefined,
  submittedRole: string | null | undefined,
): { status: GateStatus | "in-progress" | "in-review"; requiredRole: string | null } {
  if (requiredRole === "testing") return { status: "in-testing", requiredRole: "testing" };
  if (requiredRole === "devops") return { status: "ready-for-release", requiredRole: "devops" };
  if (isArtifactRole(requiredRole)) return { status: "in-acceptance", requiredRole };
  if (requiredRole === "code-review") return { status: "in-review", requiredRole: "code-review" };
  return { status: "in-progress", requiredRole: requiredRole ?? submittedRole ?? null };
}

export type StatusTransitionInput = {
  currentStatus: string;
  nextStatus: string;
  requiredRole: string | null;
  submittedRole: string | null;
  /** Roster agent holding the task, or null when nobody holds it. */
  claimedBy: string | null;
  /** Present only for agent-keyed callers; humans are unrestricted. */
  agentRole?: AgentRole;
  agentKeyId?: string;
};

export type StatusTransitionVerdict =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * The single agent status policy. `updateTaskStatus`, `pauseTask`,
 * `resumeTask`, and `releaseTask` all route through this so no agent path can
 * advance a stage that the delivery gates do not allow.
 */
export function checkStatusTransition(
  input: StatusTransitionInput,
): StatusTransitionVerdict {
  const {
    currentStatus,
    nextStatus,
    agentRole,
    agentKeyId,
    requiredRole,
    submittedRole,
    claimedBy,
  } = input;

  // Humans may override; an unchanged status is never a transition.
  if (agentRole === undefined || currentStatus === nextStatus) {
    return { allowed: true };
  }

  const gate = isGateStatus(currentStatus) ? currentStatus : null;
  const holdsStageClaim = claimedBy !== null && claimedBy === agentKeyId;
  const stageClaimedByOther =
    gate !== null && claimedBy !== null && claimedBy !== agentKeyId;

  // Handing work back never advances a stage, so an agent may always pause or
  // return a task to the pool. It may not, however, take a gate away from the
  // agent that currently holds it.
  if (nextStatus === "paused" || nextStatus === "to-do") {
    return stageClaimedByOther
      ? { allowed: false, reason: `${gate} gate is claimed by another agent` }
      : { allowed: true };
  }

  if (currentStatus === "paused") {
    const target = resumeTargetStatus(requiredRole, submittedRole);
    return nextStatus === target.status
      ? { allowed: true }
      : {
          allowed: false,
          reason: `A paused task resumes into ${target.status}, not ${nextStatus}`,
        };
  }

  if (gate === "in-testing") {
    return agentRole === "testing" &&
      holdsStageClaim &&
      (nextStatus === "ready-for-release" || nextStatus === "in-progress")
      ? { allowed: true }
      : {
          allowed: false,
          reason: stageClaimedByOther
            ? "Testing gate is claimed by another agent"
            : "Only the claimed testing agent can finish the testing gate",
        };
  }

  if (gate === "in-acceptance") {
    const ownsAcceptance =
      agentRole === gateRequiredRole("in-acceptance", submittedRole);
    return ownsAcceptance &&
      holdsStageClaim &&
      (nextStatus === "done" || nextStatus === "in-progress")
      ? { allowed: true }
      : {
          allowed: false,
          reason: stageClaimedByOther
            ? "Acceptance gate is claimed by another agent"
            : "Only the owning artifact role can accept this task",
        };
  }

  if (gate === "ready-for-release") {
    return agentRole === "devops" &&
      holdsStageClaim &&
      (nextStatus === "done" || nextStatus === "in-progress")
      ? { allowed: true }
      : {
          allowed: false,
          reason: stageClaimedByOther
            ? "Release gate is claimed by another agent"
            : "Only the claimed DevOps agent can release this task",
        };
  }

  if (currentStatus === "in-review") {
    const pass = reviewPassTarget(submittedRole);
    const allowed =
      nextStatus === "in-progress" ||
      (agentRole === "code-review" &&
        ((nextStatus === "in-testing" && pass.status === "in-testing") ||
          (nextStatus === "in-acceptance" && pass.status === "in-acceptance")));
    return allowed
      ? { allowed: true }
      : {
          allowed: false,
          reason:
            "A reviewer must send code work to testing, artifact work to acceptance, or back for rework",
        };
  }

  if (currentStatus === "in-progress" || currentStatus === "to-do") {
    return nextStatus === "in-progress" || nextStatus === "in-review"
      ? { allowed: true }
      : {
          allowed: false,
          reason: "Work must be submitted to review before it can pass a gate",
        };
  }

  return {
    allowed: false,
    reason: "Task cannot move to this stage from its current stage",
  };
}

/** Throwing form of {@link checkStatusTransition} for controller use. */
export function assertStatusTransition(input: StatusTransitionInput): void {
  const verdict = checkStatusTransition(input);
  if (!verdict.allowed) {
    throw new HTTPException(403, { message: verdict.reason });
  }
}
