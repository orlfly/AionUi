/**
 * Agent template skills: the openspec team skills ship as role-scoped templates,
 * and every shipped description stays inside the injected index budget.
 *
 * AionUi imports each template skill a role's `for_roles` includes, then injects
 * its description as one line of the `## Available Skills` block that goes into
 * the agent's first message (truncated at 200 chars by the core). A description
 * that silently overflows is an agent that cannot tell when to load the skill,
 * so this pins both the scoping and the budget at the HTTP boundary AionUi reads.
 *
 * The templates endpoint requires an authenticated admin session, so this runs
 * against a reachable API when the gate harness provides admin credentials.
 */

import { beforeAll, describe, expect, it } from 'vitest';

const baseUrl = process.env.KANEO_BASE_URL?.replace(/\/$/, '');
const adminUsername = process.env.KANEO_ADMIN_USERNAME;
const adminPassword = process.env.KANEO_ADMIN_PASSWORD;
const enabled = Boolean(baseUrl && adminUsername && adminPassword);

/** Descriptions longer than this are cut by AionUi's skill index. */
const INDEX_DESCRIPTION_BUDGET = 200;

const ROLES = [
  'architecture-design',
  'code-review',
  'coding',
  'devops',
  'product-design',
  'testing',
  'ui-design',
] as const;

/** Each openspec skill must reach exactly the roles that own its stage. */
const SPEC_SKILL_ROLES: Record<string, string[]> = {
  'openspec-propose': ['architecture-design', 'product-design', 'ui-design'],
  'openspec-update-change': ['architecture-design', 'product-design', 'ui-design'],
  'openspec-apply-change': ['coding'],
  'openspec-spec-check': ['code-review', 'testing'],
  'openspec-archive-change': ['devops'],
};

type SkillTemplate = { name: string; description: string; forRoles: string[] | null };
type Templates = { roles: { name: string; description: string }[]; skills: SkillTemplate[] };

let templates: Templates;

beforeAll(async () => {
  if (!enabled) return;
  const signIn = await fetch(`${baseUrl}/api/auth/sign-in/username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: adminUsername, password: adminPassword }),
  });
  expect(signIn.status, 'admin sign-in for the template listing').toBe(200);
  const cookie = (signIn.headers.get('set-cookie') ?? '').split(';')[0];
  const response = await fetch(`${baseUrl}/api/agent/agents-config/templates`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  expect(response.status).toBe(200);
  templates = (await response.json()) as Templates;
});

describe.skipIf(!enabled)('agent template skills', () => {
  it('lists the seven role templates', () => {
    expect(templates.roles.map((role) => role.name).toSorted()).toEqual([...ROLES].toSorted());
  });

  it('ships each openspec skill scoped to the roles that own its stage', () => {
    for (const [name, roles] of Object.entries(SPEC_SKILL_ROLES)) {
      const skill = templates.skills.find((entry) => entry.name === name);
      expect(skill, `missing template skill: ${name}`).toBeDefined();
      expect(skill?.forRoles?.toSorted(), `for_roles of ${name}`).toEqual([...roles].toSorted());
    }
  });

  it('gives every role at least one spec skill and keeps coding off archive', () => {
    const reachable = new Set(Object.values(SPEC_SKILL_ROLES).flat());
    expect([...reachable].toSorted()).toEqual([...ROLES].toSorted());
    expect(SPEC_SKILL_ROLES['openspec-archive-change']).toEqual(['devops']);
  });

  it('keeps every skill description inside the injected index budget', () => {
    for (const skill of templates.skills) {
      expect(skill.description.trim().length, `empty description: ${skill.name}`).toBeGreaterThan(0);
      expect(
        [...skill.description].length,
        `description of ${skill.name} exceeds ${INDEX_DESCRIPTION_BUDGET} chars`
      ).toBeLessThanOrEqual(INDEX_DESCRIPTION_BUDGET);
    }
  });

  it('only scopes skills to known roles', () => {
    for (const skill of templates.skills) {
      for (const role of skill.forRoles ?? []) {
        expect(ROLES, `${skill.name} names unknown role ${role}`).toContain(role);
      }
    }
  });
});
