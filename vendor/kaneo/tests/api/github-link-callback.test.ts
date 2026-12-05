/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { githubLinkCallback } from "../../apps/api/src/github-integration/link-callback";

describe("GitHub link callback", () => {
  it("serves a public HTML completion page", async () => {
    const app = new Hono().get(
      "/api/github-integration/link-callback",
      githubLinkCallback,
    );
    const response = await app.request(
      "http://localhost/api/github-integration/link-callback",
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("GitHub account linked");
    expect(html).toContain("return to AionUi");
  });
});
