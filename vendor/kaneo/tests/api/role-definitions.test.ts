/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from "vitest";
import { listRoleDefinitions } from "../../apps/api/src/agent/agents/templates";

describe("Kaneo role template definitions", () => {
  it("returns every template directory with its AGENTS.md content", async () => {
    const roles = await listRoleDefinitions();
    expect(roles.map((role) => role.name)).toEqual([
      "coding",
      "product-design",
      "architecture-design",
      "devops",
      "ui-design",
      "testing",
      "code-review",
    ]);
    for (const role of roles) {
      expect(role.description.length).toBeGreaterThan(0);
      expect(role.content).toContain("## 角色职责");
    }
  });
});
