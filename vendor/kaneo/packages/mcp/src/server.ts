import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AuthService } from "./auth/auth-service.js";
import { KaneoClient } from "./kaneo/client.js";
import { registerTools } from "./tools/register.js";
import { normalizeBaseUrl } from "./utils/normalize-base-url.js";

const require = createRequire(import.meta.url);
const { version: packageVersion } = require("../package.json") as {
  version: string;
};

export function createMcpServer(): McpServer {
  const baseUrl = normalizeBaseUrl(
    process.env.KANEO_API_URL || "http://localhost:1337",
  );
  const clientId = process.env.KANEO_MCP_CLIENT_ID || "kaneo-mcp";
  const apiKey = process.env.KANEO_API_KEY || undefined;
  const agentToken = process.env.KANEO_AGENT_TOKEN || undefined;
  const refreshUrl = process.env.KANEO_AGENT_REFRESH_URL || undefined;
  const refreshToken = process.env.KANEO_AGENT_REFRESH_TOKEN || undefined;
  const auth = new AuthService({
    baseUrl,
    clientId,
    apiKey,
    agentToken,
    refreshUrl,
    refreshToken,
  });
  const client = new KaneoClient({ baseUrl, auth });
  const server = new McpServer({
    name: "kaneo-mcp",
    version: packageVersion,
  });
  registerTools(server, { client });
  return server;
}
