/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoRuntimeInfo, KaneoServiceDiagnostics, KaneoServiceStatus } from '@/common/types/kaneoService';

/**
 * Control surface for the Kaneo instance used by the Projects feature.
 *
 * Development builds use the managed provider, which can spawn a local
 * checkout. Packaged builds use the external provider, which only checks
 * whether a Kaneo instance is already reachable.
 */
export type KaneoServiceProvider = {
  getStatus(): KaneoServiceStatus;
  start(): Promise<KaneoServiceStatus>;
  stop(): Promise<KaneoServiceStatus>;
  restart(): Promise<KaneoServiceStatus>;
  /** Managed provider only: delete local data and start a fresh instance. */
  resetLocalData?(): Promise<KaneoServiceStatus>;
  diagnostics(): Promise<KaneoServiceDiagnostics>;
  dispose(): Promise<void>;
  /** Managed provider only: share one HS256 secret with AionCore. */
  ensureAgentTokenSecret?(): string;
  /** Managed provider only: paths to the bundled Node and Kaneo MCP entry. */
  runtimeInfo?(): KaneoRuntimeInfo;
};
