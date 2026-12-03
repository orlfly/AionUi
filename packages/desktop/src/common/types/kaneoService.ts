/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/** Lifecycle of the locally managed Kaneo dev service. */
export type KaneoServiceState = 'stopped' | 'starting' | 'running' | 'stopping' | 'failed';

export type KaneoServiceStatus = {
  /** True when running inside a packaged build; dev service control is disabled then. */
  packaged: boolean;
  state: KaneoServiceState;
  baseUrl: string;
  checkout: string;
  /** True when a healthy Kaneo was already running and was adopted. */
  adopted: boolean;
  pid: number | null;
  lastError: string | null;
  /** Last captured log lines, already redacted. */
  logTail: string[];
};

export type KaneoServiceAction = 'start' | 'stop' | 'restart';

/** Local paths needed to spawn the bundled Kaneo MCP server. */
export type KaneoRuntimeInfo = {
  /** True when a staged runtime (Node + MCP) is present in this build. */
  available: boolean;
  nodeBinary: string | null;
  mcpEntry: string | null;
};

export type KaneoDiagnosticStatus = 'ok' | 'warn' | 'fail';

export type KaneoDiagnosticCheck = {
  id: string;
  status: KaneoDiagnosticStatus;
  detail: string;
};

export type KaneoServiceDiagnostics = {
  checks: KaneoDiagnosticCheck[];
};

/** Public, non-secret configuration for the locally managed Kaneo service. */
export type KaneoServiceConfig = {
  baseUrl: string;
  checkout: string;
  adminUsername: string;
  devCommand: string | null;
  /** True when a database URL is stored; the value itself is never returned. */
  hasDatabaseUrl: boolean;
  /** True when an administrator password is stored; the value itself is never returned. */
  hasAdminPassword: boolean;
  /** True when secrets are protected by the OS keychain. False means secrets cannot be stored. */
  secretsEncrypted: boolean;
  updatedAt: string | null;
};

/** Write-only patch for the service configuration. `null` clears a stored secret. */
export type KaneoServiceConfigUpdate = {
  baseUrl?: string;
  checkout?: string;
  adminUsername?: string;
  devCommand?: string | null;
  databaseUrl?: string | null;
  adminPassword?: string | null;
};
