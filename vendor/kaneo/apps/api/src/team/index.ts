import { and, eq } from "drizzle-orm";
import { isAgentRole } from "@kaneo/permissions";
import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db from "../database";
import { sessionTable } from "../database/schema";
import { publishEvent } from "../events";
import { requireTeamRole } from "../utils/require-team-role";
import { teamAccess } from "../utils/team-access-middleware";
import { resolveTeamRole } from "../utils/team-role";
import {
  acceptInvitation,
  addTeamAgent,
  archiveTeam,
  cancelInvitation,
  createInvitation,
  createTeam,
  deleteTeam,
  getTeam,
  leaveTeams,
  listTeamAgents,
  listTeamInvitations,
  listTeamsForUser,
  listUserInvitations,
  rejectInvitation,
  removeTeamAgent,
  renameAgent,
  updateTeam,
} from "./controllers/index";

const teamSchema = v.object({
  id: v.string(),
  name: v.string(),
  slug: v.string(),
  description: v.nullable(v.string()),
  role: v.picklist(["owner", "member"] as const),
  memberCount: v.number(),
  projectCount: v.number(),
  createdAt: v.date(),
  archivedAt: v.nullable(v.date()),
});

const teamAgentSchema = v.object({
  id: v.string(),
  name: v.string(),
  ownerUserId: v.string(),
  ownerName: v.string(),
  joinedAt: v.date(),
  isMine: v.boolean(),
  localAssistantId: v.nullable(v.string()),
  role: v.nullable(v.string()),
});

const teamInvitationSchema = v.object({
  id: v.string(),
  teamId: v.string(),
  teamName: v.string(),
  inviterUserId: v.string(),
  inviterName: v.string(),
  inviteeUserId: v.string(),
  inviteeEmail: v.string(),
  status: v.string(),
  createdAt: v.date(),
  expiresAt: v.date(),
  respondedAt: v.nullable(v.date()),
});

const httpError = v.object({ message: v.string() });

const assistantInput = v.object({
  assistantId: v.pipe(v.string(), v.minLength(1), v.maxLength(256)),
  assistantName: v.pipe(v.string(), v.minLength(1), v.maxLength(160)),
  role: v.optional(v.pipe(v.string(), v.maxLength(64))),
});

const team = new Hono<{
  Variables: {
    userId: string;
    teamId: string;
    teamRole: "owner" | "member";
  };
}>()
  .get(
    "/",
    describeRoute({
      operationId: "listTeams",
      tags: ["Teams"],
      description:
        "List teams the caller owns or where the caller has an assistant on the roster",
      responses: {
        200: {
          description: "Accessible teams",
          content: {
            "application/json": { schema: resolver(v.array(teamSchema)) },
          },
        },
      },
    }),
    validator("query", v.object({ includeArchived: v.optional(v.string()) })),
    async (c) => {
      const userId = c.get("userId");
      const { includeArchived } = c.req.valid("query");
      const teams = await listTeamsForUser(userId, {
        includeArchived: includeArchived === "true",
      });
      return c.json(teams);
    },
  )

  .post(
    "/",
    describeRoute({
      operationId: "createTeam",
      tags: ["Teams"],
      description: "Create a team; the caller becomes its owner",
      responses: {
        200: {
          description: "Team created",
          content: { "application/json": { schema: resolver(teamSchema) } },
        },
        400: {
          description: "Validation error",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator(
      "json",
      v.object({
        name: v.pipe(v.string(), v.minLength(1), v.maxLength(120)),
      }),
    ),
    async (c) => {
      const userId = c.get("userId");
      const { name } = c.req.valid("json");
      const created = await createTeam(userId, name);
      publishEvent("team.created", {
        teamId: created.id,
        teamName: created.name,
        ownerId: userId,
      });
      return c.json(created, 200);
    },
  )

  .get(
    "/active",
    describeRoute({
      operationId: "getActiveTeam",
      tags: ["Teams"],
      description: "Read the caller's persisted active team id",
      responses: {
        200: {
          description: "Active team id (null when none)",
          content: {
            "application/json": {
              schema: resolver(v.object({ teamId: v.nullable(v.string()) })),
            },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      const [row] = await db
        .select({ activeTeamId: sessionTable.activeTeamId })
        .from(sessionTable)
        .where(eq(sessionTable.userId, userId))
        .orderBy(sessionTable.createdAt)
        .limit(1);
      return c.json({ teamId: row?.activeTeamId ?? null });
    },
  )

  .put(
    "/active",
    describeRoute({
      operationId: "setActiveTeam",
      tags: ["Teams"],
      description: "Mark an accessible team as the caller's active team",
      responses: {
        200: {
          description: "Active team updated",
          content: {
            "application/json": {
              schema: resolver(v.object({ teamId: v.nullable(v.string()) })),
            },
          },
        },
        403: {
          description: "No access to the team",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("json", v.object({ teamId: v.nullable(v.string()) })),
    async (c) => {
      const userId = c.get("userId");
      const { teamId } = c.req.valid("json");
      if (teamId && !(await resolveTeamRole(userId, teamId))) {
        return c.json({ message: "No access to this team" }, 403);
      }
      await db
        .update(sessionTable)
        .set({ activeTeamId: teamId })
        .where(eq(sessionTable.userId, userId));
      return c.json({ teamId }, 200);
    },
  )

  .get(
    "/invitations",
    describeRoute({
      operationId: "listUserTeamInvitations",
      tags: ["Team Invitations"],
      description: "List the caller's pending team invitations",
      responses: {
        200: {
          description: "Pending invitations",
          content: {
            "application/json": {
              schema: resolver(v.array(teamInvitationSchema)),
            },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      return c.json(await listUserInvitations(userId));
    },
  )

  .post(
    "/invitations/:invitationId/accept",
    describeRoute({
      operationId: "acceptTeamInvitation",
      tags: ["Team Invitations"],
      description:
        "Accept an invitation by designating one local assistant to join the team",
      responses: {
        200: {
          description: "Invitation accepted",
          content: {
            "application/json": {
              schema: resolver(
                v.object({ teamId: v.string(), agentId: v.string() }),
              ),
            },
          },
        },
        403: {
          description: "Invitation belongs to another user",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        404: {
          description: "Invitation not found",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        409: {
          description: "Invitation is no longer pending",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        410: {
          description: "Invitation expired",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ invitationId: v.string() })),
    validator("json", assistantInput),
    async (c) => {
      const userId = c.get("userId");
      const { invitationId } = c.req.valid("param");
      const { assistantId, assistantName } = c.req.valid("json");
      const result = await acceptInvitation(
        invitationId,
        userId,
        assistantId,
        assistantName,
      );
      return c.json(result, 200);
    },
  )

  .post(
    "/invitations/:invitationId/reject",
    describeRoute({
      operationId: "rejectTeamInvitation",
      tags: ["Team Invitations"],
      description: "Reject a pending team invitation",
      responses: {
        200: {
          description: "Invitation rejected",
          content: {
            "application/json": { schema: resolver(v.object({ ok: v.boolean() })) },
          },
        },
        404: {
          description: "Invitation not found",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ invitationId: v.string() })),
    async (c) => {
      const userId = c.get("userId");
      const { invitationId } = c.req.valid("param");
      await rejectInvitation(invitationId, userId);
      return c.json({ ok: true }, 200);
    },
  )

  .post(
    "/leave",
    describeRoute({
      operationId: "leaveTeams",
      tags: ["Teams"],
      description:
        "Remove the caller's assistant identity from every team roster",
      responses: {
        200: {
          description: "Teams the assistant left",
          content: {
            "application/json": {
              schema: resolver(v.object({ leftTeams: v.array(v.string()) })),
            },
          },
        },
      },
    }),
    validator(
      "json",
      v.object({ assistantId: v.pipe(v.string(), v.minLength(1)) }),
    ),
    async (c) => {
      const userId = c.get("userId");
      const { assistantId } = c.req.valid("json");
      return c.json(await leaveTeams(userId, assistantId), 200);
    },
  )

  .patch(
    "/agents/:agentId/name",
    describeRoute({
      operationId: "renameAgentIdentity",
      tags: ["Teams"],
      description: "Update the display name of the caller's agent identity",
      responses: {
        200: {
          description: "Renamed",
          content: {
            "application/json": { schema: resolver(v.object({ ok: v.boolean() })) },
          },
        },
        404: {
          description: "Agent not found",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ agentId: v.string() })),
    validator(
      "json",
      v.object({ name: v.pipe(v.string(), v.minLength(1), v.maxLength(160)) }),
    ),
    async (c) => {
      const userId = c.get("userId");
      const { agentId } = c.req.valid("param");
      const { name } = c.req.valid("json");
      await renameAgent(userId, agentId, name);
      return c.json({ ok: true }, 200);
    },
  )

  .get(
    "/:teamId",
    describeRoute({
      operationId: "getTeam",
      tags: ["Teams"],
      description: "Get a team the caller can access",
      responses: {
        200: {
          description: "Team details",
          content: { "application/json": { schema: resolver(teamSchema) } },
        },
        403: {
          description: "No access to the team",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        404: {
          description: "Team not found",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    teamAccess.fromTeam(),
    async (c) => {
      const { teamId } = c.req.valid("param");
      const role = c.get("teamRole");
      return c.json(await getTeam(teamId, role), 200);
    },
  )

  .patch(
    "/:teamId",
    describeRoute({
      operationId: "updateTeam",
      tags: ["Teams"],
      description: "Rename or describe a team; owner only",
      responses: {
        200: {
          description: "Updated team",
          content: { "application/json": { schema: resolver(teamSchema) } },
        },
        403: {
          description: "Owner role required",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    validator(
      "json",
      v.object({
        name: v.optional(
          v.pipe(v.string(), v.minLength(1), v.maxLength(120)),
        ),
        description: v.optional(v.nullable(v.string())),
      }),
    ),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const { teamId } = c.req.valid("param");
      const input = c.req.valid("json");
      const updated = await updateTeam(teamId, input);
      publishEvent("team.updated", { teamId, name: updated.name });
      return c.json(updated, 200);
    },
  )

  .delete(
    "/:teamId",
    describeRoute({
      operationId: "deleteTeam",
      tags: ["Teams"],
      description:
        "Delete a team; owner only. Refuses while the team still has active projects unless `cascade=true`, which deletes those projects with the team.",
      responses: {
        200: {
          description: "Deleted",
          content: {
            "application/json": { schema: resolver(v.object({ ok: v.boolean() })) },
          },
        },
        403: {
          description: "Owner role required",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        409: {
          description: "Team still has active projects",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    validator("query", v.object({ cascade: v.optional(v.string()) })),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const { teamId } = c.req.valid("param");
      const { cascade } = c.req.valid("query");
      await deleteTeam(teamId, { cascade: cascade === "true" });
      publishEvent("team.deleted", { teamId });
      return c.json({ ok: true }, 200);
    },
  )

  .put(
    "/:teamId/archive",
    describeRoute({
      operationId: "archiveTeam",
      tags: ["Teams"],
      description: "Archive a team; owner only",
      responses: {
        200: {
          description: "Archived",
          content: {
            "application/json": { schema: resolver(v.object({ ok: v.boolean() })) },
          },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const { teamId } = c.req.valid("param");
      await archiveTeam(teamId, true);
      return c.json({ ok: true }, 200);
    },
  )

  .put(
    "/:teamId/unarchive",
    describeRoute({
      operationId: "unarchiveTeam",
      tags: ["Teams"],
      description: "Restore an archived team; owner only",
      responses: {
        200: {
          description: "Restored",
          content: {
            "application/json": { schema: resolver(v.object({ ok: v.boolean() })) },
          },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const { teamId } = c.req.valid("param");
      await archiveTeam(teamId, false);
      return c.json({ ok: true }, 200);
    },
  )

  .get(
    "/:teamId/agents",
    describeRoute({
      operationId: "listTeamAgents",
      tags: ["Teams"],
      description: "List the assistant roster of a team",
      responses: {
        200: {
          description: "Roster",
          content: {
            "application/json": {
              schema: resolver(v.array(teamAgentSchema)),
            },
          },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    teamAccess.fromTeam(),
    async (c) => {
      const userId = c.get("userId");
      const { teamId } = c.req.valid("param");
      return c.json(await listTeamAgents(teamId, userId));
    },
  )

  .post(
    "/:teamId/agents",
    describeRoute({
      operationId: "addTeamAgent",
      tags: ["Teams"],
      description:
        "Add one of the caller's assistants to the roster, or update its role when it is already present; owner only",
      responses: {
        200: {
          description: "Roster entry",
          content: {
            "application/json": { schema: resolver(teamAgentSchema) },
          },
        },
        403: {
          description: "Owner role required",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        409: {
          description: "Assistant already on the roster and no role was supplied",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    validator("json", assistantInput),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const userId = c.get("userId");
      const { teamId } = c.req.valid("param");
      const { assistantId, assistantName, role } = c.req.valid("json");
      if (role !== undefined && !isAgentRole(role)) {
        return c.json({ message: "Unknown agent role" }, 400);
      }
      const added = await addTeamAgent(
        teamId,
        userId,
        assistantId,
        assistantName,
        role,
      );
      publishEvent("team.agent_added", {
        teamId,
        agentId: added.id,
        ownerUserId: userId,
      });
      return c.json(added, 200);
    },
  )

  .delete(
    "/:teamId/agents/:agentId",
    describeRoute({
      operationId: "removeTeamAgent",
      tags: ["Teams"],
      description: "Remove any assistant from the roster; owner only",
      responses: {
        200: {
          description: "Removed",
          content: {
            "application/json": { schema: resolver(v.object({ ok: v.boolean() })) },
          },
        },
        403: {
          description: "Owner role required",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        404: {
          description: "Assistant not on the roster",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string(), agentId: v.string() })),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const { teamId, agentId } = c.req.valid("param");
      await removeTeamAgent(teamId, agentId);
      publishEvent("team.agent_removed", { teamId, agentId });
      return c.json({ ok: true }, 200);
    },
  )

  .get(
    "/:teamId/invitations",
    describeRoute({
      operationId: "listTeamInvitations",
      tags: ["Team Invitations"],
      description: "List invitations for a team; owner only",
      responses: {
        200: {
          description: "Invitations",
          content: {
            "application/json": {
              schema: resolver(v.array(teamInvitationSchema)),
            },
          },
        },
        403: {
          description: "Owner role required",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const { teamId } = c.req.valid("param");
      return c.json(await listTeamInvitations(teamId));
    },
  )

  .post(
    "/:teamId/invitations",
    describeRoute({
      operationId: "createTeamInvitation",
      tags: ["Team Invitations"],
      description: "Invite an existing user by email; owner only",
      responses: {
        200: {
          description: "Created invitation",
          content: {
            "application/json": { schema: resolver(teamInvitationSchema) },
          },
        },
        403: {
          description: "Owner role required",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        404: {
          description: "Invitee not found",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        409: {
          description: "Invitee already has an assistant or a pending invitation",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    validator("json", v.object({ email: v.pipe(v.string(), v.minLength(3)) })),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const userId = c.get("userId");
      const { teamId } = c.req.valid("param");
      const { email } = c.req.valid("json");
      const created = await createInvitation(teamId, userId, email);
      publishEvent("team.invitation_created", {
        teamId,
        invitationId: created.id,
        inviteeUserId: created.inviteeUserId,
      });
      return c.json(created, 200);
    },
  )

  .delete(
    "/:teamId/invitations/:invitationId",
    describeRoute({
      operationId: "cancelTeamInvitation",
      tags: ["Team Invitations"],
      description: "Cancel a pending invitation; owner only",
      responses: {
        200: {
          description: "Cancelled",
          content: {
            "application/json": { schema: resolver(v.object({ ok: v.boolean() })) },
          },
        },
        403: {
          description: "Owner role required",
          content: { "application/json": { schema: resolver(httpError) } },
        },
        404: {
          description: "Pending invitation not found",
          content: { "application/json": { schema: resolver(httpError) } },
        },
      },
    }),
    validator(
      "param",
      v.object({ teamId: v.string(), invitationId: v.string() }),
    ),
    teamAccess.fromTeam(),
    requireTeamRole("owner"),
    async (c) => {
      const { teamId, invitationId } = c.req.valid("param");
      await cancelInvitation(teamId, invitationId);
      return c.json({ ok: true }, 200);
    },
  );

export default team;
