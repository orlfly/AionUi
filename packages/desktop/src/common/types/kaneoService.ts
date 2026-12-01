/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/** Lifecycle of the locally managed Kaneo dev service. */
export type KaneoServiceState = 'stopped' | 'starting' | 'running' | 'stopping' | 'failed';

export type KaneoServiceStatus = {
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
