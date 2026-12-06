import { afterEach, describe, expect, it, vi } from "vitest";
import { createGitLabClient } from "../../apps/api/src/plugins/gitlab/utils/gitlab-api";

const originalFetch = globalThis.fetch;
const originalAllowPrivate = process.env.KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalAllowPrivate === undefined) {
    delete process.env.KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS;
  } else {
    process.env.KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS = originalAllowPrivate;
  }
});

describe("GitLab API client", () => {
  it("maps the open issue state to GitLab's opened value", async () => {
    process.env.KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS = "true";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("[]", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const client = createGitLabClient({
      baseUrl: "http://127.0.0.1:9999",
      accessToken: "token",
    });

    await expect(
      client.listIssues("AI/project", "onto-harness", 1, "open"),
    ).resolves.toEqual([]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "http://127.0.0.1:9999/api/v4/projects/AI%2Fproject%2Fonto-harness/issues?state=opened&page=1&per_page=100",
    );
    expect((init.headers as Record<string, string>)["PRIVATE-TOKEN"]).toBe(
      "token",
    );
  });
});
