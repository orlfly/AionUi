/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoDiagnosticCheck, KaneoServiceDiagnostics, KaneoServiceStatus } from '@/common/types/kaneoService';
import { getKaneoServiceConfig } from './configStore';
import type { KaneoServiceProvider } from './provider';

const HEALTH_TIMEOUT_MS = 1_500;

/**
 * Provider used by packaged builds. It never spawns a process: it only checks
 * whether the configured Kaneo API is reachable and reports that state.
 */
export class ExternalKaneoProvider implements KaneoServiceProvider {
  private state: KaneoServiceStatus['state'] = 'stopped';
  private lastError: string | null = null;

  getStatus(): KaneoServiceStatus {
    const checkout = getKaneoServiceConfig().checkout;
    return {
      packaged: true,
      state: this.state,
      baseUrl: this.baseUrl(),
      checkout,
      adopted: this.state === 'running',
      pid: null,
      lastError: this.lastError,
      logTail: [],
    };
  }

  async start(): Promise<KaneoServiceStatus> {
    this.state = 'starting';
    this.lastError = null;
    if (await this.isHealthy()) {
      this.state = 'running';
      return this.getStatus();
    }
    this.state = 'failed';
    this.lastError = 'unreachable: Kaneo is not running. Start it externally or update the base URL.';
    return this.getStatus();
  }

  async stop(): Promise<KaneoServiceStatus> {
    // The external provider does not own the process, so stopping only detaches.
    this.state = 'stopped';
    this.lastError = null;
    return this.getStatus();
  }

  async restart(): Promise<KaneoServiceStatus> {
    await this.stop();
    return this.start();
  }

  async resetLocalData(): Promise<KaneoServiceStatus> {
    this.state = 'failed';
    this.lastError = 'reset_unsupported: external Kaneo data cannot be reset from AionUi';
    return this.getStatus();
  }

  async diagnostics(): Promise<KaneoServiceDiagnostics> {
    const baseUrl = this.baseUrl();
    const checks: KaneoDiagnosticCheck[] = [];
    let target: URL | null = null;
    try {
      target = new URL(baseUrl);
    } catch {
      target = null;
    }
    checks.push({
      id: 'baseUrl',
      status: target ? 'ok' : 'fail',
      detail: baseUrl,
    });

    if (!target) return { checks };

    const healthy = await this.isHealthy();
    checks.push({
      id: 'port',
      status: healthy ? 'ok' : 'fail',
      detail: healthy ? `${target.host} responded as Kaneo` : `${target.host} did not respond like Kaneo`,
    });
    checks.push({
      id: 'checkout',
      status: 'warn',
      detail: 'Packaged builds connect to an external Kaneo instance and do not manage a local checkout.',
    });
    return { checks };
  }

  async dispose(): Promise<void> {
    this.state = 'stopped';
  }

  private baseUrl(): string {
    return getKaneoServiceConfig().baseUrl.replace(/\/$/, '');
  }

  private async isHealthy(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl()}/api/instance/status`, {
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
