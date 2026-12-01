/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import { kaneoServiceManager } from '@process/kaneo/serviceManager';

/** Register Electron-main control for the locally managed Kaneo dev service. */
export function initKaneoServiceBridge(): void {
  ipcBridge.kaneoService.status.provider(() => kaneoServiceManager.getStatus());
  ipcBridge.kaneoService.start.provider(() => kaneoServiceManager.start());
  ipcBridge.kaneoService.stop.provider(() => kaneoServiceManager.stop());
  ipcBridge.kaneoService.restart.provider(() => kaneoServiceManager.restart());
}
