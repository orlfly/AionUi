import open from "open";
import { pollDeviceAccessToken, requestDeviceCode } from "./device-flow.js";
import {
  clearCredentials,
  loadCredentials,
  type StoredCredentials,
  saveCredentials,
} from "./token-store.js";

export type AuthServiceOptions = {
  baseUrl: string;
  clientId: string;
  /** Legacy static API key; pre-shared and never refreshed. */
  apiKey?: string;
  /** Short-lived AionCore agent token. */
  agentToken?: string;
  /** AionCore token-broker refresh endpoint. */
  refreshUrl?: string;
  /** Opaque rotating refresh credential paired with `agentToken`. */
  refreshToken?: string;
};

type TokenValidationResult = "valid" | "invalid" | "unknown";

export class AuthService {
  readonly baseUrl: string;
  readonly clientId: string;
  private readonly apiKey?: string;
  private agentToken?: string;
  private readonly refreshUrl?: string;
  private refreshToken?: string;
  private activeGetAccessTokenPromise?: Promise<string>;

  constructor(options: AuthServiceOptions) {
    this.baseUrl = options.baseUrl;
    this.clientId = options.clientId;
    this.apiKey = options.apiKey;
    this.agentToken = options.agentToken;
    this.refreshUrl = options.refreshUrl;
    this.refreshToken = options.refreshToken;
  }

  /**
   * True when a pre-created Kaneo API key is used instead of the interactive
   * device flow. Callers use this to avoid clearing/retrying auth on a 401.
   */
  get usingApiKey(): boolean {
    return Boolean(this.apiKey || this.agentToken);
  }

  /** True when a 401 can be recovered by rotating the agent token. */
  get canRefresh(): boolean {
    return Boolean(this.refreshUrl && this.refreshToken);
  }

  /**
   * Rotate the agent token through the AionCore token broker. The broker
   * returns a fresh access token and a new single-use refresh credential.
   */
  async refreshAccessToken(): Promise<string> {
    if (!this.refreshUrl || !this.refreshToken) {
      throw new Error("Kaneo agent token cannot be refreshed");
    }
    const res = await fetch(this.refreshUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: this.refreshToken }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as
      | {
          data?: {
            token?: string;
            refreshToken?: string;
            refresh_token?: string;
          };
          token?: string;
          refreshToken?: string;
          refresh_token?: string;
        }
      | null;
    if (!res.ok) {
      throw new Error(`Kaneo agent token refresh failed: HTTP ${res.status}`);
    }
    const data = body?.data ?? body;
    const token = data?.token;
    const refreshToken = data?.refreshToken ?? data?.refresh_token;
    if (!token || !refreshToken) {
      throw new Error("Kaneo agent token refresh returned no credentials");
    }
    this.agentToken = token;
    this.refreshToken = refreshToken;
    return token;
  }

  async clearToken(): Promise<void> {
    // Nothing to clear for API-key auth; the key is static config.
    if (this.apiKey) return;
    await clearCredentials();
  }

  private async validateAccessToken(
    token: string,
  ): Promise<TokenValidationResult> {
    try {
      const signal = AbortSignal.timeout(10_000);
      const res = await fetch(`${this.baseUrl}/api/auth/get-session`, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      if (res.status === 401) {
        return "invalid";
      }
      if (!res.ok) {
        return "unknown";
      }
      const data = (await res.json().catch(() => null)) as {
        user?: { id?: string };
      } | null;
      return data?.user?.id ? "valid" : "unknown";
    } catch {
      return "unknown";
    }
  }

  private log(msg: string): void {
    console.error(`[kaneo-mcp] ${msg}`);
  }

  /**
   * Returns a valid access token, running the device authorization flow if needed.
   */
  async getAccessToken(): Promise<string> {
    if (this.agentToken) {
      return this.agentToken;
    }
    // Non-interactive auth: a pre-created Kaneo API key (KANEO_API_KEY) is sent
    // as a Bearer token, which the REST API already accepts. This skips the
    // device flow so the MCP server works in headless/Docker environments.
    if (this.apiKey) {
      return this.apiKey;
    }

    if (this.activeGetAccessTokenPromise) {
      return await this.activeGetAccessTokenPromise;
    }

    this.activeGetAccessTokenPromise = (async () => {
      const cached = await loadCredentials();
      if (
        cached &&
        cached.baseUrl === this.baseUrl &&
        cached.clientId === this.clientId &&
        cached.accessToken
      ) {
        const validation = await this.validateAccessToken(cached.accessToken);
        // Fail-open for "unknown": validateAccessToken returns "unknown" on transient HTTP/network
        // errors or ambiguous responses. Treating "unknown" like "valid" avoids clearToken() and a full
        // device re-auth so flaky connectivity does not wipe cached.accessToken; only "invalid" forces
        // a fresh login. Tests should cover both unknown and invalid paths.
        if (validation === "valid" || validation === "unknown") {
          return cached.accessToken;
        }
        await this.clearToken();
      }

      const code = await requestDeviceCode(this.baseUrl, this.clientId);
      const verifyUrl = code.verification_uri_complete || code.verification_uri;
      this.log(
        `Open ${verifyUrl} and approve this device. User code: ${code.user_code}`,
      );

      try {
        await open(verifyUrl);
      } catch {
        this.log("Could not open a browser automatically; use the URL above.");
      }

      const accessToken = await pollDeviceAccessToken(
        this.baseUrl,
        this.clientId,
        code.device_code,
        code.interval,
        { log: (m) => this.log(m) },
      );

      const toStore: StoredCredentials = {
        version: 1,
        baseUrl: this.baseUrl,
        clientId: this.clientId,
        accessToken,
      };
      await saveCredentials(toStore);
      return accessToken;
    })();

    try {
      return await this.activeGetAccessTokenPromise;
    } finally {
      this.activeGetAccessTokenPromise = undefined;
    }
  }
}
