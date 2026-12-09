import type { AgentRole } from "@kaneo/permissions";
import db from "../../database";
import { activityTable } from "../../database/schema";

type TaskTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Anything that can insert: the root client or a transaction handle. */
type RecordWriter = typeof db | TaskTransaction;

/**
 * Who performed a task mutation. Several agent keys may share one human user
 * (the persona lives in the key's role), so the key and role are part of the
 * record and not derivable from `userId`.
 */
export type TaskActor = {
  userId?: string | null;
  agentKeyId?: string | null;
  agentRole?: AgentRole | string | null;
  /** Roster agent id the caller acts as, when the token is roster-bound. */
  actorAgentId?: string | null;
  /** web, agent, mcp, import, system. */
  source?: string | null;
};

export type TaskMutationRecord = {
  /** Null only for a deletion record, which must outlive the task row. */
  taskId: string | null;
  projectId: string;
  type: string;
  actor: TaskActor;
  content?: string | null;
  eventData?: Record<string, unknown> | null;
};

/**
 * Insert one audit record. Callers must pass the transaction that performs the
 * mutation so a committed mutation always has a record and a rolled back
 * mutation never does.
 */
export async function writeTaskRecord(
  tx: RecordWriter,
  record: TaskMutationRecord,
) {
  await tx.insert(activityTable).values({
    taskId: record.taskId,
    projectId: record.projectId,
    type: record.type,
    userId: record.actor.userId ?? null,
    agentKeyId: record.actor.agentKeyId ?? null,
    actorRole: record.actor.agentRole ?? null,
    actorAgentId: record.actor.actorAgentId ?? null,
    source: record.actor.source ?? null,
    content: record.content ?? null,
    eventData: record.eventData ?? null,
  });
}

/** Derive the audit actor from the per-request identity the controllers hold. */
export function actorFrom(
  params: {
    userId?: string | null;
    agentKeyId?: string | null;
    agentRole?: AgentRole | string | null;
    actorAgentId?: string | null;
  },
  source?: string | null,
): TaskActor {
  return {
    userId: params.userId ?? null,
    agentKeyId: params.agentKeyId ?? null,
    agentRole: params.agentRole ?? null,
    actorAgentId: params.actorAgentId ?? null,
    source: source ?? (params.agentKeyId ? "agent" : "web"),
  };
}
