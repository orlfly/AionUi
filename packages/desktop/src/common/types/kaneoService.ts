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

export type KaneoDiagnosticStatus = 'ok' | 'warn' | 'fail';

export type KaneoDiagnosticCheck = {
  id: string;
  status: KaneoDiagnosticStatus;
  detail: string;
};

export type KaneoServiceDiagnostics = {
  checks: KaneoDiagnosticCheck[];
};
