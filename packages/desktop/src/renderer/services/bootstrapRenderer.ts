/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { configService } from '@/common/config/configService';

type BootstrapLogger = (message?: unknown, ...optionalParams: unknown[]) => void;

/**
 * Wait for renderer config initialization without coupling app bootstrap to
 * business data prefetches such as `/api/agents`.
 */
export async function bootstrapRendererConfig(logError: BootstrapLogger = console.error): Promise<void> {
  await configService.initialize().catch((err) => {
    logError('Failed to initialize config:', err);
  });
  // Drop the deprecated assistantId -> projectId binding from persisted Kaneo
  // contexts. Dynamic import keeps this off the critical-path bundle.
  await import('./kaneo/kaneoContexts')
    .then(({ migrateKaneoContexts }) => migrateKaneoContexts())
    .catch((err) => {
      logError('Failed to migrate Kaneo contexts:', err);
    });
}
