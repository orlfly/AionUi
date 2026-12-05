import { AGENT_ROLES, isAgentRole } from "@kaneo/permissions";
import { type Context, Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import * as v from "valibot";
import { verifyAgentToken } from "../../utils/verify-agent-token";
import { buildAgentConfigZip } from "./package";
import {
  readSkillContents,
  listRoleDefinitions,
  listRoleTemplates,
  listSkillTemplates,
} from "./templates";

const app = new Hono();

const RoleQuery = v.object({
  role: v.optional(v.string()),
});

function isValidRole(value: string): boolean {
  return (AGENT_ROLES as readonly string[]).includes(value);
}

/**
 * Resolve the caller's bound agent role, if any.
 *
 * The agents-config endpoints stay public so AionUi can list templates without
 * a key, but when a request carries a valid API key we resolve its
 * `metadata.agentRole` so clients can scope their sync to exactly the one role
 * the key is authorized for. Only an explicitly declared role is echoed — a
 * valid key without role metadata yields undefined (clients treat it as
 * unscoped), rather than falling back to the default role.
 */
export async function resolveCallerRole(
  c: Context,
): Promise<string | undefined> {
  const bearer = c.req.header("Authorization")?.replace(/^Bearer\s+/i, "");
  const raw = (bearer || "").trim();
  if (!raw) return undefined;
  const result = await verifyAgentToken(raw);
  if (!result?.valid || !result.key) return undefined;
  const metadata = result.key.metadata ?? null;
  const role =
    metadata && isAgentRole(metadata.agentRole)
      ? metadata.agentRole
      : undefined;
  return role;
}

/**
 * GET /api/agent/agents-config/templates
 * Returns bundled role and skill template metadata. Each skill entry
 * includes a `forRoles` field listing every Kaneo role the skill applies
 * to (or `null` when no `for_roles` frontmatter is declared).
 */
app.get(
  "/templates",
  describeRoute({
    operationId: "getAgentConfigTemplates",
    tags: ["Agent Config"],
    description: "List bundled agent role definitions and skill templates",
    responses: {
      200: {
        description: "Template list",
        content: {
          "application/json": {
            schema: resolver(
              v.object({
                roles: v.array(
                  v.object({
                    name: v.string(),
                    description: v.string(),
                  }),
                ),
                skills: v.array(
                  v.object({
                    name: v.string(),
                    description: v.string(),
                    forRoles: v.union([v.array(v.string()), v.null()]),
                  }),
                ),
                agentRole: v.optional(v.string()),
              }),
            ),
          },
        },
      },
    },
  }),
  async (c) => {
    const roles = await listRoleTemplates();
    const skills = await listSkillTemplates();
    const agentRole = await resolveCallerRole(c);
    return c.json({ roles, skills, ...(agentRole ? { agentRole } : {}) });
  },
);

/**
 * GET /api/agent/agents-config/roles
 * Returns each bundled role with its full AGENTS.md content. AionUi proxies
 * this to create assistants whose rules match the shipped persona exactly.
 */
app.get(
  "/roles",
  describeRoute({
    operationId: "getAgentConfigRoles",
    tags: ["Agent Config"],
    description:
      "List bundled agent roles with their full AGENTS.md content and template metadata",
    responses: {
      200: {
        description: "Role definitions",
        content: {
          "application/json": {
            schema: resolver(
              v.object({
                roles: v.array(
                  v.object({
                    name: v.string(),
                    description: v.string(),
                    content: v.string(),
                    avatar: v.string(),
                    prompts: v.array(v.string()),
                    skills: v.array(v.string()),
                    sortOrder: v.number(),
                  }),
                ),
              }),
            ),
          },
        },
      },
    },
  }),
  async (c) => {
    const roles = await listRoleDefinitions();
    return c.json({ roles });
  },
);

/**
 * GET /api/agent/agents-config/skills
 * Returns each bundled skill's full SKILL.md source, keyed by skill name.
 * An optional `?role=` filters to skills whose `for_roles` includes the role,
 * so AionUi can import exactly the skills a role template declares.
 */
app.get(
  "/skills",
  describeRoute({
    operationId: "getAgentConfigSkillContents",
    tags: ["Agent Config"],
    description: "List bundled skill sources, optionally scoped to one role",
    responses: {
      200: {
        description: "Skill source map",
        content: {
          "application/json": {
            schema: resolver(
              v.object({
                skills: v.record(v.string(), v.string()),
              }),
            ),
          },
        },
      },
      400: {
        description: "Invalid role value",
        content: {
          "application/json": {
            schema: resolver(
              v.object({
                message: v.string(),
                validRoles: v.array(v.string()),
              }),
            ),
          },
        },
      },
    },
  }),
  async (c) => {
    const parsed = v.safeParse(RoleQuery, c.req.query());
    if (!parsed.success) {
      return c.json(
        {
          message: "Invalid query parameters",
          validRoles: [...AGENT_ROLES],
        },
        400,
      );
    }
    const role = parsed.output.role;
    if (role !== undefined && !isValidRole(role)) {
      return c.json(
        {
          message: `Invalid role: ${role}`,
          validRoles: [...AGENT_ROLES],
        },
        400,
      );
    }
    return c.json({ skills: await readSkillContents(role) });
  },
);

/**
 * GET /api/agent/agents-config/assistant-templates
 * Assistant-oriented view of the bundled roles. This is the endpoint AionUi
 * uses to render its template gallery: each entry carries everything needed to
 * create any number of local assistant instances without another round trip.
 */
app.get(
  "/assistant-templates",
  describeRoute({
    operationId: "getAssistantTemplates",
    tags: ["Agent Config"],
    description:
      "List bundled assistant templates (role metadata, skills, prompts, and rules)",
    responses: {
      200: {
        description: "Assistant templates",
        content: {
          "application/json": {
            schema: resolver(
              v.object({
                templates: v.array(
                  v.object({
                    id: v.string(),
                    source: v.literal("kaneo"),
                    role: v.string(),
                    name: v.string(),
                    description: v.string(),
                    avatar: v.string(),
                    prompts: v.array(v.string()),
                    skills: v.array(v.string()),
                    content: v.string(),
                    sortOrder: v.number(),
                  }),
                ),
              }),
            ),
          },
        },
      },
    },
  }),
  async (c) => {
    const roles = await listRoleDefinitions();
    return c.json({
      templates: roles.map((role) => ({
        id: `kaneo:${role.name}`,
        source: "kaneo" as const,
        role: role.name,
        name: role.description,
        description: role.description,
        avatar: role.avatar,
        prompts: role.prompts,
        skills: role.skills,
        content: role.content,
        sortOrder: role.sortOrder,
      })),
    });
  },
);

/**
 * GET /api/agent/agents-config/download
 * Returns a zip package containing role definitions, role-scoped skills,
 * and install.sh for manual installation. When `?role=<name>` is provided,
 * the zip only includes skills whose `for_roles` frontmatter includes
 * that role; otherwise every skill is included.
 */
app.get(
  "/download",
  describeRoute({
    operationId: "downloadAgentConfig",
    tags: ["Agent Config"],
    description:
      "Download a zip package of agent role definitions, role-scoped skills, and install script. Use ?role=<name> to filter skills to a single persona.",
    responses: {
      200: {
        description: "Zip package",
        content: {
          "application/zip": {
            schema: resolver(v.any()),
          },
        },
      },
      400: {
        description: "Invalid role value",
        content: {
          "application/json": {
            schema: resolver(
              v.object({
                message: v.string(),
                validRoles: v.array(v.string()),
              }),
            ),
          },
        },
      },
    },
  }),
  async (c) => {
    const query = c.req.query();
    const parsed = v.safeParse(RoleQuery, query);
    if (!parsed.success) {
      return c.json(
        {
          message: "Invalid query parameters",
          validRoles: [...AGENT_ROLES],
        },
        400,
      );
    }
    const role = parsed.output.role;
    if (role !== undefined && !isValidRole(role)) {
      return c.json(
        {
          message: `Invalid role: ${role}`,
          validRoles: [...AGENT_ROLES],
        },
        400,
      );
    }
    const zipBuffer = await buildAgentConfigZip(role);
    const body = new Uint8Array(zipBuffer);
    const filename = role
      ? `kaneo-agent-config-${role}.zip`
      : "kaneo-agent-config.zip";
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(body.length),
      },
    });
  },
);

export default app;
