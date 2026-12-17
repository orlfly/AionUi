import { eq } from "drizzle-orm";
import db from "../database";
import { agentTable, teamAgentTable } from "../database/schema";
import { gateRequiredRole } from "./task-stage";

/**
 * Who owns a stage, for the purpose of deciding whether a person has to take
 * the work. Only the final delivery gates can be handed to a person:
 * `ready-for-release` is owned by `devops` and `in-acceptance` by the artifact
 * role that submitted the work. `in-review` and `in-testing` are agent gates
 * and never flag a human handoff; implementation stages are owned by whoever
 * claims them.
 */
export function stageOwningRole(task: {
  status: string;
  requiredRole: string | null;
  submittedRole: string | null;
}): string | null {
  const status = task.status;
  if (status !== "ready-for-release" && status !== "in-acceptance") return null;
  return task.requiredRole ?? gateRequiredRole(status, task.submittedRole);
}

/** Roles present on a team's roster, and how many agents the roster holds. */
export type RosterRoles = {
  roles: Set<string>;
  size: number;
  roleByAgent: Map<string, string | null>;
};

export async function loadRosterRoles(teamId: string): Promise<RosterRoles> {
  const rows = await db
    .select({ agentId: agentTable.id, role: agentTable.role })
    .from(teamAgentTable)
    .innerJoin(agentTable, eq(agentTable.id, teamAgentTable.agentId))
    .where(eq(teamAgentTable.teamId, teamId));

  const roles = new Set<string>();
  const roleByAgent = new Map<string, string | null>();
  for (const row of rows) {
    roleByAgent.set(row.agentId, row.role);
    if (row.role) roles.add(row.role);
  }
  return { roles, size: rows.length, roleByAgent };
}

/**
 * True when this assignment cannot be finished by the agents on the roster, so a
 * person has to take it.
 *
 * The gap is roster coverage at a final delivery gate (`ready-for-release` or
 * `in-acceptance`) whose owning role has no agent on the team. Earlier gates
 * (`in-review`, `in-testing`) stay with agents. The former assignee-role rule
 * was wrong, not stricter: a task entering a gate still carries the *previous*
 * stage's assignee, so every submission flagged a handoff and the badges were
 * noise — `ready-for-release` tasks showed "needs a person" while a devops agent
 * on the roster claimed them minutes later.
 *
 * A single-agent roster never flags: there is no team to hand work around, and
 * the person working the project is already the fallback.
 */
export function needsHumanHandoff(
  task: {
    status: string;
    requiredRole: string | null;
    submittedRole: string | null;
  },
  roster: RosterRoles,
): boolean {
  // Already handed to a person: nothing left to escalate.
  if (task.requiredRole === "human") return false;
  const stageRole = stageOwningRole(task);
  if (!stageRole) return false;
  if (roster.size <= 1) return false;
  return !roster.roles.has(stageRole);
}

/**
 * The stage role a task entered with nobody on its team able to take it, or
 * null when the stage is covered. Transitions record this instead of rejecting
 * the move.
 */
export async function handoffGap(
  task: {
    status: string;
    requiredRole: string | null;
    submittedRole: string | null;
  },
  teamId: string | null | undefined,
): Promise<string | null> {
  if (!teamId) return null;
  const stageRole = stageOwningRole(task);
  if (!stageRole) return null;
  const roster = await loadRosterRoles(teamId);
  return needsHumanHandoff(task, roster) ? stageRole : null;
}
