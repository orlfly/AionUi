import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../database";
import { resolveProjectId } from "./agent-role";

/**
 * Verify a short-lived agent JWT minted by AionCore.
 *
 * Kaneo is not an identity provider for assistants any more: it only accepts
 * tokens signed with the shared `KANEO_AGENT_TOKEN_SECRET`. The token is bound
 * to one AionCore user (`sub`), one project (`projectId`) and one role
 * (`agentRole`), so a leaked token cannot reach another project or user.
 *
 * The return shape intentionally mirrors the retired API-key verifier so every
 * route keeps reading `c.get("apiKey")` without changing its scoping logic.
 */
export async function verifyAgentToken(token: string) {
  const secret = process.env.KANEO_AGENT_TOKEN_SECRET?.trim();
  if (!secret) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) {
    return null;
  }
  const expected = createHmac("sha256", secret)
    .update(`${headerPart}.${payloadPart}`)
    .digest();
  let actual: Buffer;
  try {
    actual = base64UrlDecode(signaturePart);
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }

  let header: unknown;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlDecode(headerPart).toString("utf8"));
    payload = JSON.parse(base64UrlDecode(payloadPart).toString("utf8")) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
  if (
    !header ||
    typeof header !== "object" ||
    (header as { alg?: unknown }).alg !== "HS256"
  ) {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  if (exp <= now) {
    return null;
  }
  if (payload.iss !== "aioncore" || payload.aud !== "kaneo") {
    return null;
  }

  const userId = typeof payload.sub === "string" ? payload.sub : "";
  const jti = typeof payload.jti === "string" ? payload.jti : "";
  const projectId =
    typeof payload.projectId === "string" ? payload.projectId : "";
  const agentRole =
    typeof payload.agentRole === "string" ? payload.agentRole : "";
  const agentId = typeof payload.agentId === "string" ? payload.agentId : "";
  if (!userId || !jti) {
    return null;
  }

  const [user] = await db
    .select({ id: schema.userTable.id })
    .from(schema.userTable)
    .where(eq(schema.userTable.id, userId))
    .limit(1);
  if (!user) {
    return null;
  }

  let projectTeamId: string | null = null;
  if (projectId) {
    const [project] = await db
      .select({ id: schema.projectTable.id, teamId: schema.projectTable.teamId })
      .from(schema.projectTable)
      .where(
        and(
          eq(schema.projectTable.id, projectId),
          isNull(schema.projectTable.archivedAt),
        ),
      )
      .limit(1);
    if (!project) {
      throw new HTTPException(403, {
        message: `Agent token is bound to project ${projectId}, which no longer exists or is archived.`,
      });
    }
    projectTeamId = project.teamId;
  }

  if (agentId) {
    const [agent] = await db
      .select({ id: schema.agentTable.id, ownerUserId: schema.agentTable.ownerUserId })
      .from(schema.agentTable)
      .where(
        and(
          eq(schema.agentTable.id, agentId),
          eq(schema.agentTable.ownerUserId, userId),
        ),
      )
      .limit(1);
    if (!agent) {
      throw new HTTPException(403, {
        message: `Agent token identity ${agentId} is no longer owned by this account.`,
      });
    }
    if (projectTeamId) {
      const [membership] = await db
        .select({ id: schema.teamAgentTable.id })
        .from(schema.teamAgentTable)
        .where(
          and(
            eq(schema.teamAgentTable.agentId, agentId),
            eq(schema.teamAgentTable.teamId, projectTeamId),
          ),
        )
        .limit(1);
      if (!membership) {
        throw new HTTPException(403, {
          message: `Agent token identity ${agentId} is not on the project team roster.`,
        });
      }
    }
  }

  const metadata = {
    source: "aioncore",
    projectId: projectId || null,
    agentRole: agentRole || null,
    agentId: agentId || null,
    jwtId: jti,
  };

  return {
    valid: true,
    key: {
      // Legacy tokens without `agentId` keep the old JWT-id identity until
      // they expire. New tokens act as the exact roster agent.
      id: agentId || jti,
      userId,
      name: "AionCore agent",
      prefix: "aioncore",
      start: "",
      enabled: true,
      expiresAt: new Date(exp * 1000),
      permissions: null,
      refillInterval: null,
      refillAmount: null,
      lastRefillAt: null,
      rateLimitEnabled: false,
      rateLimitTimeWindow: null,
      rateLimitMax: null,
      requestCount: 0,
      remaining: null,
      lastRequest: null,
      metadata,
      projectId: resolveProjectId(metadata),
    },
  };
}

function base64UrlDecode(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}
