import type { TeamRole } from "@kaneo/permissions";
import { createId } from "@paralleldrive/cuid2";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  agentTable,
  projectTable,
  teamAgentTable,
  teamInvitationTable,
  teamTable,
  userTable,
} from "../../database/schema";
import { resolveTeamRole } from "../../utils/team-role";

export type { TeamRole };

export type TeamSummary = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  role: TeamRole;
  memberCount: number;
  projectCount: number;
  createdAt: Date;
  archivedAt: Date | null;
};

export type TeamAgentSummary = {
  id: string;
  name: string;
  ownerUserId: string;
  ownerName: string;
  joinedAt: Date;
  isMine: boolean;
  localAssistantId: string | null;
  role: string | null;
};

export type TeamInvitationSummary = {
  id: string;
  teamId: string;
  teamName: string;
  inviterUserId: string;
  inviterName: string;
  inviteeUserId: string;
  inviteeEmail: string;
  status: string;
  createdAt: Date;
  expiresAt: Date;
  respondedAt: Date | null;
};

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 64);
}

async function uniqueSlug(baseName: string): Promise<string> {
  const base = slugify(baseName) || "team";
  let candidate = base;
  let suffix = 1;
  while (suffix < 1_000) {
    const existing = await db
      .select({ id: teamTable.id })
      .from(teamTable)
      .where(eq(teamTable.slug, candidate))
      .limit(1);
    if (existing.length === 0) return candidate;
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  return `${base}-${createId().slice(0, 6)}`;
}

const memberCountSql = sql<number>`(
  SELECT count(*)::int FROM team_agent ta WHERE ta.team_id = "team"."id"
)`;
const projectCountSql = sql<number>`(
  SELECT count(*)::int FROM project p
  WHERE p.team_id = "team"."id" AND p.archived_at IS NULL
)`;

const teamSelection = {
  id: teamTable.id,
  name: teamTable.name,
  slug: teamTable.slug,
  description: teamTable.description,
  createdAt: teamTable.createdAt,
  archivedAt: teamTable.archivedAt,
  memberCount: memberCountSql,
  projectCount: projectCountSql,
};

function archivedFilter(includeArchived: boolean) {
  return includeArchived ? undefined : sql`${teamTable.archivedAt} IS NULL`;
}

export async function listTeamsForUser(
  userId: string,
  options: { includeArchived?: boolean } = {},
): Promise<TeamSummary[]> {
  const archived = archivedFilter(options.includeArchived === true);

  const owned = await db
    .select({ ...teamSelection, role: sql<"owner">`'owner'` })
    .from(teamTable)
    .where(and(eq(teamTable.ownerUserId, userId), archived));

  const member = await db
    .select({ ...teamSelection, role: sql<"member">`'member'` })
    .from(teamTable)
    .where(
      and(
        archived,
        sql`EXISTS (
          SELECT 1 FROM team_agent ta
          JOIN agent a ON a.id = ta.agent_id
          WHERE ta.team_id = "team"."id"
            AND a.owner_user_id = ${userId}
        )`,
      ),
    );

  const merged = new Map<string, TeamSummary>();
  for (const row of owned) merged.set(row.id, row);
  for (const row of member) {
    if (!merged.has(row.id)) merged.set(row.id, row);
  }

  return [...merged.values()].sort(
    (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
  );
}

export async function createTeam(
  ownerId: string,
  name: string,
): Promise<TeamSummary> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new HTTPException(400, { message: "Team name is required" });
  }

  const now = new Date();
  const slug = await uniqueSlug(trimmed);
  const [created] = await db
    .insert(teamTable)
    .values({
      name: trimmed,
      slug,
      ownerUserId: ownerId,
      createdAt: now,
    })
    .returning();

  if (!created) {
    throw new HTTPException(500, { message: "Failed to create team" });
  }

  return {
    id: created.id,
    name: created.name,
    slug: created.slug,
    description: created.description,
    role: "owner",
    memberCount: 0,
    projectCount: 0,
    createdAt: created.createdAt,
    archivedAt: created.archivedAt,
  };
}

export async function getTeam(
  teamId: string,
  role: TeamRole,
): Promise<TeamSummary> {
  const [team] = await db
    .select(teamSelection)
    .from(teamTable)
    .where(eq(teamTable.id, teamId))
    .limit(1);

  if (!team) {
    throw new HTTPException(404, { message: "Team not found" });
  }

  return { ...team, role };
}

export async function updateTeam(
  teamId: string,
  input: { name?: string; description?: string | null },
): Promise<TeamSummary> {
  const [updated] = await db
    .update(teamTable)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
    })
    .where(eq(teamTable.id, teamId))
    .returning(teamSelection);

  if (!updated) {
    throw new HTTPException(404, { message: "Team not found" });
  }

  return { ...updated, role: "owner" };
}

export async function archiveTeam(
  teamId: string,
  archived: boolean,
): Promise<void> {
  await db
    .update(teamTable)
    .set({ archivedAt: archived ? new Date() : null })
    .where(eq(teamTable.id, teamId));
}

/**
 * Delete a team.
 *
 * The default refuses while the team still has active projects, because those
 * projects carry the work history. A caller that treats the board as part of the
 * team (`cascade`) deletes both: `project.team_id` and `task.project_id` are
 * `onDelete: cascade`, so removing the team row removes its boards with it.
 */
export async function deleteTeam(
  teamId: string,
  options: { cascade?: boolean } = {},
): Promise<void> {
  if (!options.cascade) {
    const [activeProjects] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(projectTable)
      .where(
        and(
          eq(projectTable.teamId, teamId),
          sql`${projectTable.archivedAt} IS NULL`,
        ),
      );

    if (Number(activeProjects?.count ?? 0) > 0) {
      throw new HTTPException(409, {
        message:
          "Team has active projects. Archive, delete, or move them before deleting the team, or pass cascade=true to delete them with it.",
      });
    }
  }

  await db.delete(teamTable).where(eq(teamTable.id, teamId));
}

export async function listTeamAgents(
  teamId: string,
  callerId: string,
): Promise<TeamAgentSummary[]> {
  const rows = await db
    .select({
      id: agentTable.id,
      name: agentTable.name,
      ownerUserId: agentTable.ownerUserId,
      ownerName: userTable.name,
      localAssistantId: agentTable.localAssistantId,
      role: agentTable.role,
      joinedAt: teamAgentTable.joinedAt,
    })
    .from(teamAgentTable)
    .innerJoin(agentTable, eq(teamAgentTable.agentId, agentTable.id))
    .innerJoin(userTable, eq(agentTable.ownerUserId, userTable.id))
    .where(eq(teamAgentTable.teamId, teamId))
    .orderBy(asc(teamAgentTable.joinedAt), asc(agentTable.name));

  return rows.map((row) => {
    const isMine = row.ownerUserId === callerId;
    return {
      id: row.id,
      name: row.name,
      ownerUserId: row.ownerUserId,
      ownerName: row.ownerName,
      joinedAt: row.joinedAt,
      isMine,
      localAssistantId: isMine ? row.localAssistantId : null,
      role: row.role,
    };
  });
}

async function findOrCreateAgent(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ownerUserId: string,
  assistantId: string,
  assistantName: string,
  role?: string,
): Promise<string> {
  const [existing] = await tx
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(
      and(
        eq(agentTable.ownerUserId, ownerUserId),
        eq(agentTable.localAssistantId, assistantId),
      ),
    )
    .limit(1);

  if (existing) {
    await tx
      .update(agentTable)
      .set({ name: assistantName, ...(role ? { role } : {}) })
      .where(eq(agentTable.id, existing.id));
    return existing.id;
  }

  let created: { id: string } | undefined;
  try {
    [created] = await tx
      .insert(agentTable)
      .values({
        ownerUserId,
        localAssistantId: assistantId,
        name: assistantName,
        role: role ?? null,
      })
      .returning({ id: agentTable.id });
  } catch (error) {
    // Two clients adding the same assistant at once race between the select
    // above and this insert. The unique index on (owner, local assistant) makes
    // one of them fail; treat that as "already exists" and reuse the row.
    const code =
      error && typeof error === "object" && "code" in error
        ? (error as { code?: string }).code
        : undefined;
    if (code !== "23505") throw error;
    const [existingAfterRace] = await tx
      .select({ id: agentTable.id })
      .from(agentTable)
      .where(
        and(
          eq(agentTable.ownerUserId, ownerUserId),
          eq(agentTable.localAssistantId, assistantId),
        ),
      )
      .limit(1);
    created = existingAfterRace;
  }

  if (!created) {
    throw new HTTPException(500, { message: "Failed to create agent" });
  }
  return created.id;
}

function normalizeAssistantInput(assistantId: string, assistantName: string) {
  const normalizedId = assistantId.trim();
  const normalizedName = assistantName.trim();
  if (!normalizedId) {
    throw new HTTPException(400, { message: "assistantId is required" });
  }
  if (!normalizedName) {
    throw new HTTPException(400, { message: "assistantName is required" });
  }
  if (normalizedName.length > 160) {
    throw new HTTPException(400, {
      message: "assistantName must be 160 characters or fewer",
    });
  }
  return { assistantId: normalizedId, assistantName: normalizedName };
}

export async function addTeamAgent(
  teamId: string,
  ownerUserId: string,
  assistantIdInput: string,
  assistantNameInput: string,
  assistantRole?: string,
): Promise<TeamAgentSummary> {
  const { assistantId, assistantName } = normalizeAssistantInput(
    assistantIdInput,
    assistantNameInput,
  );

  const agentId = await db.transaction(async (tx) => {
    const id = await findOrCreateAgent(
      tx,
      ownerUserId,
      assistantId,
      assistantName,
      assistantRole,
    );

    const [duplicate] = await tx
      .select({ id: teamAgentTable.id })
      .from(teamAgentTable)
      .where(
        and(eq(teamAgentTable.teamId, teamId), eq(teamAgentTable.agentId, id)),
      )
      .limit(1);

    if (duplicate) {
      // Adding is idempotent: a repeated add returns the existing roster agent
      // instead of creating a duplicate or failing. An explicit role still
      // backfills roles for roster agents created before role tracking existed.
      if (assistantRole) {
        await tx
          .update(agentTable)
          .set({ role: assistantRole })
          .where(eq(agentTable.id, id));
      }
      return id;
    }

    await tx.insert(teamAgentTable).values({
      teamId,
      agentId: id,
      addedByUserId: ownerUserId,
      joinedAt: new Date(),
    });

    return id;
  });

  const agents = await listTeamAgents(teamId, ownerUserId);
  const added = agents.find((agent) => agent.id === agentId);
  if (!added) {
    throw new HTTPException(500, { message: "Failed to add assistant" });
  }
  return added;
}

export async function removeTeamAgent(
  teamId: string,
  agentId: string,
): Promise<void> {
  const [removed] = await db
    .delete(teamAgentTable)
    .where(
      and(eq(teamAgentTable.teamId, teamId), eq(teamAgentTable.agentId, agentId)),
    )
    .returning({ agentId: teamAgentTable.agentId });

  if (!removed) {
    throw new HTTPException(404, {
      message: "Assistant is not a member of this team",
    });
  }

  const [remaining] = await db
    .select({ id: teamAgentTable.id })
    .from(teamAgentTable)
    .where(eq(teamAgentTable.agentId, agentId))
    .limit(1);

  if (!remaining) {
    await db.delete(agentTable).where(eq(agentTable.id, agentId));
  }
}

export async function leaveTeams(
  userId: string,
  assistantId: string,
): Promise<{ leftTeams: string[] }> {
  const [agent] = await db
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(
      and(
        eq(agentTable.ownerUserId, userId),
        eq(agentTable.localAssistantId, assistantId),
      ),
    )
    .limit(1);

  if (!agent) {
    return { leftTeams: [] };
  }

  const left = await db
    .delete(teamAgentTable)
    .where(eq(teamAgentTable.agentId, agent.id))
    .returning({ teamId: teamAgentTable.teamId });

  await db.delete(agentTable).where(eq(agentTable.id, agent.id));

  return { leftTeams: left.map((row) => row.teamId) };
}

export async function renameAgent(
  userId: string,
  agentId: string,
  name: string,
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new HTTPException(400, { message: "Agent name is required" });
  }
  if (trimmed.length > 160) {
    throw new HTTPException(400, {
      message: "Agent name must be 160 characters or fewer",
    });
  }

  const [updated] = await db
    .update(agentTable)
    .set({ name: trimmed })
    .where(
      and(eq(agentTable.id, agentId), eq(agentTable.ownerUserId, userId)),
    )
    .returning({ id: agentTable.id });

  if (!updated) {
    throw new HTTPException(404, { message: "Agent not found" });
  }
}

export async function createInvitation(
  teamId: string,
  inviterUserId: string,
  email: string,
): Promise<TeamInvitationSummary> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new HTTPException(400, { message: "Invitee email is required" });
  }

  const [invitee] = await db
    .select({ id: userTable.id, name: userTable.name, email: userTable.email })
    .from(userTable)
    .where(sql`lower(${userTable.email}) = ${normalizedEmail}`)
    .limit(1);

  if (!invitee) {
    throw new HTTPException(404, { message: "Invitee not found" });
  }
  if (invitee.id === inviterUserId) {
    throw new HTTPException(400, {
      message: "You cannot invite yourself",
    });
  }

  const [existingMember] = await db
    .select({ id: teamAgentTable.id })
    .from(teamAgentTable)
    .innerJoin(agentTable, eq(teamAgentTable.agentId, agentTable.id))
    .where(
      and(
        eq(teamAgentTable.teamId, teamId),
        eq(agentTable.ownerUserId, invitee.id),
      ),
    )
    .limit(1);

  if (existingMember) {
    throw new HTTPException(409, {
      message: "Invitee already has an assistant in this team",
    });
  }

  const [pending] = await db
    .select({ id: teamInvitationTable.id })
    .from(teamInvitationTable)
    .where(
      and(
        eq(teamInvitationTable.teamId, teamId),
        eq(teamInvitationTable.inviteeUserId, invitee.id),
        eq(teamInvitationTable.status, "pending"),
      ),
    )
    .limit(1);

  if (pending) {
    throw new HTTPException(409, {
      message: "An invitation is already pending for this user",
    });
  }

  const [created] = await db
    .insert(teamInvitationTable)
    .values({
      teamId,
      inviterUserId,
      inviteeUserId: invitee.id,
      inviteeEmail: invitee.email,
      status: "pending",
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
    })
    .returning();

  if (!created) {
    throw new HTTPException(500, { message: "Failed to create invitation" });
  }

  const [team] = await db
    .select({ name: teamTable.name })
    .from(teamTable)
    .where(eq(teamTable.id, teamId))
    .limit(1);
  const [inviter] = await db
    .select({ name: userTable.name })
    .from(userTable)
    .where(eq(userTable.id, inviterUserId))
    .limit(1);

  return {
    id: created.id,
    teamId,
    teamName: team?.name ?? "",
    inviterUserId,
    inviterName: inviter?.name ?? "",
    inviteeUserId: invitee.id,
    inviteeEmail: created.inviteeEmail,
    status: created.status,
    createdAt: created.createdAt,
    expiresAt: created.expiresAt,
    respondedAt: created.respondedAt,
  };
}

export async function listTeamInvitations(
  teamId: string,
): Promise<TeamInvitationSummary[]> {
  const rows = await db
    .select({
      id: teamInvitationTable.id,
      teamId: teamInvitationTable.teamId,
      teamName: teamTable.name,
      inviterUserId: teamInvitationTable.inviterUserId,
      inviterName: userTable.name,
      inviteeUserId: teamInvitationTable.inviteeUserId,
      inviteeEmail: teamInvitationTable.inviteeEmail,
      status: teamInvitationTable.status,
      createdAt: teamInvitationTable.createdAt,
      expiresAt: teamInvitationTable.expiresAt,
      respondedAt: teamInvitationTable.respondedAt,
    })
    .from(teamInvitationTable)
    .innerJoin(teamTable, eq(teamInvitationTable.teamId, teamTable.id))
    .innerJoin(
      userTable,
      eq(teamInvitationTable.inviterUserId, userTable.id),
    )
    .where(eq(teamInvitationTable.teamId, teamId))
    .orderBy(desc(teamInvitationTable.createdAt));

  return rows;
}

export async function listUserInvitations(
  userId: string,
): Promise<TeamInvitationSummary[]> {
  await db
    .update(teamInvitationTable)
    .set({ status: "expired", respondedAt: new Date() })
    .where(
      and(
        eq(teamInvitationTable.inviteeUserId, userId),
        eq(teamInvitationTable.status, "pending"),
        sql`${teamInvitationTable.expiresAt} <= now()`,
      ),
    );

  const rows = await db
    .select({
      id: teamInvitationTable.id,
      teamId: teamInvitationTable.teamId,
      teamName: teamTable.name,
      inviterUserId: teamInvitationTable.inviterUserId,
      inviterName: userTable.name,
      inviteeUserId: teamInvitationTable.inviteeUserId,
      inviteeEmail: teamInvitationTable.inviteeEmail,
      status: teamInvitationTable.status,
      createdAt: teamInvitationTable.createdAt,
      expiresAt: teamInvitationTable.expiresAt,
      respondedAt: teamInvitationTable.respondedAt,
    })
    .from(teamInvitationTable)
    .innerJoin(teamTable, eq(teamInvitationTable.teamId, teamTable.id))
    .innerJoin(
      userTable,
      eq(teamInvitationTable.inviterUserId, userTable.id),
    )
    .where(
      and(
        eq(teamInvitationTable.inviteeUserId, userId),
        eq(teamInvitationTable.status, "pending"),
      ),
    )
    .orderBy(desc(teamInvitationTable.createdAt));

  return rows;
}

export async function cancelInvitation(
  teamId: string,
  invitationId: string,
): Promise<void> {
  const [cancelled] = await db
    .update(teamInvitationTable)
    .set({ status: "cancelled", respondedAt: new Date() })
    .where(
      and(
        eq(teamInvitationTable.id, invitationId),
        eq(teamInvitationTable.teamId, teamId),
        eq(teamInvitationTable.status, "pending"),
      ),
    )
    .returning({ id: teamInvitationTable.id });

  if (!cancelled) {
    throw new HTTPException(404, {
      message: "Pending invitation not found",
    });
  }
}

export async function acceptInvitation(
  invitationId: string,
  userId: string,
  assistantIdInput: string,
  assistantNameInput: string,
  ): Promise<{ teamId: string; agentId: string }> {
  const { assistantId, assistantName } = normalizeAssistantInput(
    assistantIdInput,
    assistantNameInput,
  );

  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .select()
      .from(teamInvitationTable)
      .where(
        and(
          eq(teamInvitationTable.id, invitationId),
          eq(teamInvitationTable.inviteeUserId, userId),
        ),
      )
      .for("update")
      .limit(1);

    if (!invitation) {
      throw new HTTPException(404, { message: "Invitation not found" });
    }
    if (invitation.status !== "pending") {
      throw new HTTPException(409, {
        message: `Invitation is ${invitation.status}`,
      });
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
      await tx
        .update(teamInvitationTable)
        .set({ status: "expired", respondedAt: new Date() })
        .where(eq(teamInvitationTable.id, invitation.id));
      throw new HTTPException(410, { message: "Invitation has expired" });
    }

    const [existingMember] = await tx
      .select({ id: teamAgentTable.id })
      .from(teamAgentTable)
      .innerJoin(agentTable, eq(teamAgentTable.agentId, agentTable.id))
      .where(
        and(
          eq(teamAgentTable.teamId, invitation.teamId),
          eq(agentTable.ownerUserId, userId),
        ),
      )
      .limit(1);

    if (existingMember) {
      throw new HTTPException(409, {
        message: "You already have an assistant in this team",
      });
    }

    const agentId = await findOrCreateAgent(
      tx,
      userId,
      assistantId,
      assistantName,
    );

    await tx.insert(teamAgentTable).values({
      teamId: invitation.teamId,
      agentId,
      addedByUserId: userId,
      joinedAt: new Date(),
    });

    await tx
      .update(teamInvitationTable)
      .set({
        status: "accepted",
        acceptedAgentId: agentId,
        respondedAt: new Date(),
      })
      .where(eq(teamInvitationTable.id, invitation.id));

    return { teamId: invitation.teamId, agentId };
  });
}

export async function rejectInvitation(
  invitationId: string,
  userId: string,
): Promise<void> {
  const [rejected] = await db
    .update(teamInvitationTable)
    .set({ status: "rejected", respondedAt: new Date() })
    .where(
      and(
        eq(teamInvitationTable.id, invitationId),
        eq(teamInvitationTable.inviteeUserId, userId),
        eq(teamInvitationTable.status, "pending"),
      ),
    )
    .returning({ id: teamInvitationTable.id });

  if (!rejected) {
    throw new HTTPException(404, {
      message: "Pending invitation not found",
    });
  }
}

export async function getTeamRoleForCaller(
  teamId: string,
  userId: string,
): Promise<TeamRole | null> {
  return resolveTeamRole(userId, teamId);
}
