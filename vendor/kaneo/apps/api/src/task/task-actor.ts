import type { Context } from "hono";
import type { ApiKeyContext } from "../utils/agent-role";
import { actorFrom, type TaskActor } from "./controllers/task-record";

/** Roster agent id carried in the minted token metadata, when present. */
export function readAgentId(c: Context): string | null {
  const apiKey = c.get("apiKey") as ApiKeyContext | undefined;
  const metadata = apiKey?.metadata;
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as Record<string, unknown>).agentId;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Build the audit actor for a request. Web sessions carry only a user id;
 * agent keys add their key, role, and roster identity.
 */
export function actorFromContext(c: Context): TaskActor {
  const apiKey = c.get("apiKey") as ApiKeyContext | undefined;
  const userId = (c.get("userId") as string | undefined) ?? null;
  return actorFrom({
    userId,
    agentKeyId: apiKey?.id ?? null,
    agentRole: apiKey?.agentRole ?? null,
    actorAgentId: readAgentId(c),
  });
}
