/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import { app } from 'electron';
import { kaneoServiceManager } from '@process/kaneo/serviceManager';
import { getKaneoServiceConfig, saveKaneoServiceConfig } from '@process/kaneo/configStore';

const withPackaged = () => ({ ...kaneoServiceManager.getStatus(), packaged: app.isPackaged });

/** Register Electron-main control for the locally managed Kaneo dev service. */
export function initKaneoServiceBridge(): void {
  ipcBridge.kaneoService.status.provider(() => withPackaged());
  ipcBridge.kaneoService.start.provider(async () => ({
    ...(await kaneoServiceManager.start()),
    packaged: app.isPackaged,
  }));
  ipcBridge.kaneoService.stop.provider(async () => ({
    ...(await kaneoServiceManager.stop()),
    packaged: app.isPackaged,
  }));
  ipcBridge.kaneoService.restart.provider(async () => ({
    ...(await kaneoServiceManager.restart()),
    packaged: app.isPackaged,
  }));
  ipcBridge.kaneoService.reset.provider(async () => ({
    ...(await kaneoServiceManager.resetLocalData?.()),
    packaged: app.isPackaged,
  }));
  ipcBridge.kaneoService.diagnostics.provider(() => kaneoServiceManager.diagnostics());
  ipcBridge.kaneoService.runtime.provider(
    () => kaneoServiceManager.runtimeInfo?.() ?? { available: false, nodeBinary: null, mcpEntry: null }
  );
  ipcBridge.kaneoService.config.provider(() => getKaneoServiceConfig());
  ipcBridge.kaneoService.updateConfig.provider(async (update) => saveKaneoServiceConfig(update ?? {}));
}
