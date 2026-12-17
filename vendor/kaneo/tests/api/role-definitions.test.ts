/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from "vitest";
import { listRoleDefinitions, readSkillContents } from "../../apps/api/src/agent/agents/templates";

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
      expect(role.avatar.length).toBeGreaterThan(0);
      expect(role.prompts.length).toBeGreaterThan(0);
      expect(role.skills.length).toBeGreaterThan(0);
      expect(role.skills).toContain("claim-task");
    }
  });

  it("keeps template order stable across calls", async () => {
    const roles = await listRoleDefinitions();
    expect(roles.map((role) => role.sortOrder)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("returns skill sources scoped to a role", async () => {
    const all = await readSkillContents();
    expect(Object.keys(all)).toContain("claim-task");
    expect(all["claim-task"]).toContain("KANEO_AGENT_TOKEN");
    expect(Object.keys(all)).toContain("accessibility");

    const coding = await readSkillContents("coding");
    expect(Object.keys(coding)).toContain("claim-task");
    expect(Object.keys(coding)).toContain("run-tests");
    expect(Object.keys(coding)).not.toContain("accessibility");

    const ui = await readSkillContents("ui-design");
    expect(Object.keys(ui)).toContain("accessibility");
    expect(Object.keys(ui)).toContain("frontend-design");
    expect(Object.keys(ui)).not.toContain("run-tests");
  });

  it("defers MR creation to the final delivery gate in every role", async () => {
    const roles = await listRoleDefinitions();
    const byName = new Map(roles.map((role) => [role.name, role.content]));
    for (const role of roles) {
      expect(role.content, role.name).not.toContain(
        "创建 MR/PR 并将任务状态更新为 `in-review`",
      );
      expect(role.content, role.name).toContain("MR/PR 只在最终门禁创建");
    }
    expect(byName.get("devops")).toContain(
      "通过前用 `submit-pr` skill 从实现分支创建 MR/PR",
    );
    for (const role of ["product-design", "architecture-design", "ui-design"]) {
      expect(byName.get(role), role).toContain(
        "通过后用 `submit-pr` skill 从该分支创建 MR/PR",
      );
    }
    expect(byName.get("code-review")).toContain("此时还没有 MR/PR");
  });

  it("ships submit-pr for artifact roles and reviews the branch diff", async () => {
    const coding = await readSkillContents("coding");
    expect(coding["submit-pr"]).toContain(
      "`in-review` / `in-testing` 阶段不创建 MR/PR",
    );
    expect(coding["submit-pr"]).toContain("`ready-for-release` 门禁创建");

    const ui = await readSkillContents("ui-design");
    expect(Object.keys(ui)).toContain("submit-pr");

    const review = await readSkillContents("code-review");
    expect(review["review-pr"]).toContain("查看分支 diff");
    expect(review["review-pr"]).toContain("git fetch origin");
  });
});
