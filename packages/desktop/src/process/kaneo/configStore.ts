/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { KaneoServiceConfig, KaneoServiceConfigUpdate } from '@/common/types/kaneoService';
import { getSystemDir } from '@process/utils/initStorage';

const CONFIG_FILE = 'kaneo-service-config.json';
const DEFAULT_API_URL = 'http://127.0.0.1:1337';
const DEFAULT_CHECKOUT = (() => {
  const vendored = join(process.cwd(), 'vendor', 'kaneo');
  return existsSync(join(vendored, 'package.json')) ? vendored : '/opt/workspace/kaneo';
})();
const DEFAULT_ADMIN_USERNAME = 'admin';
const SECRET_PREFIX = 'safe:';

type StoredConfig = {
  baseUrl?: string;
  checkout?: string;
  adminUsername?: string;
  devCommand?: string | null;
  databaseUrl?: string;
  adminPassword?: string;
  updatedAt?: string;
};

const configPath = (): string | null => {
  const dir = getSystemDir().workDir || getSystemDir().logDir;
  return dir ? join(dir, CONFIG_FILE) : null;
};

const readStored = (): StoredConfig => {
  const path = configPath();
  if (!path || !existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as StoredConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const writeStored = (config: StoredConfig): void => {
  const path = configPath();
  if (!path) throw new Error('config_dir_unavailable');
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  chmodSync(temp, 0o600);
  renameSync(temp, path);
  chmodSync(path, 0o600);
};

/**
 * safeStorage is only available inside Electron. Importing `electron` at module
 * scope breaks Node-based tests (the package resolves to an install shim), so
 * the codec is loaded lazily and only when a secret is read or written.
 */
const loadSafeStorage = async (): Promise<typeof import('electron').safeStorage | null> => {
  try {
    const electron = await import('electron');
    const storage = electron.safeStorage;
    return storage?.isEncryptionAvailable() ? storage : null;
  } catch {
    return null;
  }
};

const encryptSecret = async (value: string): Promise<string> => {
  const storage = await loadSafeStorage();
  if (!storage) throw new Error('secret_encryption_unavailable');
  const encrypted = storage.encryptString(value);
  return `${SECRET_PREFIX}${encrypted.toString('base64')}`;
};

const decryptSecret = async (value: string | undefined): Promise<string | undefined> => {
  if (!value?.startsWith(SECRET_PREFIX)) return undefined;
  const storage = await loadSafeStorage();
  if (!storage) return undefined;
  try {
    return storage.decryptString(Buffer.from(value.slice(SECRET_PREFIX.length), 'base64'));
  } catch {
    return undefined;
  }
};

const normalizeBaseUrl = (value: string): string => {
  const trimmed = value.trim().replace(/\/$/, '');
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('invalid_base_url');
  return trimmed;
};

/** Public configuration. Secrets are reported as presence flags only. */
export const getKaneoServiceConfig = (): KaneoServiceConfig => {
  const stored = readStored();
  return {
    baseUrl: stored.baseUrl || process.env.KANEO_API_URL || DEFAULT_API_URL,
    checkout: stored.checkout || process.env.KANEO_DEV_CHECKOUT || DEFAULT_CHECKOUT,
    adminUsername: stored.adminUsername || process.env.KANEO_ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME,
    devCommand: stored.devCommand ?? (process.env.KANEO_DEV_COMMAND?.trim() || null),
    hasDatabaseUrl: Boolean(stored.databaseUrl),
    hasAdminPassword: Boolean(stored.adminPassword),
    secretsEncrypted: Boolean(process.versions.electron),
    updatedAt: stored.updatedAt ?? null,
  };
};

/** Persist a write-only patch. Secret values are encrypted before they touch disk. */
export const saveKaneoServiceConfig = async (update: KaneoServiceConfigUpdate): Promise<KaneoServiceConfig> => {
  const current = readStored();
  const next: StoredConfig = { ...current };

  if (update.baseUrl !== undefined) next.baseUrl = normalizeBaseUrl(update.baseUrl);
  if (update.checkout !== undefined) {
    const checkout = update.checkout.trim();
    if (!checkout) throw new Error('invalid_checkout');
    next.checkout = checkout;
  }
  if (update.adminUsername !== undefined) {
    const username = update.adminUsername.trim();
    if (!username) throw new Error('invalid_admin_username');
    next.adminUsername = username;
  }
  if (update.devCommand !== undefined) next.devCommand = update.devCommand?.trim() || null;
  if (update.databaseUrl !== undefined) {
    next.databaseUrl = update.databaseUrl ? await encryptSecret(update.databaseUrl.trim()) : undefined;
  }
  if (update.adminPassword !== undefined) {
    next.adminPassword = update.adminPassword ? await encryptSecret(update.adminPassword) : undefined;
  }

  next.updatedAt = new Date().toISOString();
  writeStored(next);
  return getKaneoServiceConfig();
};

/** Decrypted secrets for the managed child process. Never exposed over IPC. */
export const getKaneoServiceSecrets = async (): Promise<{ databaseUrl?: string; adminPassword?: string }> => {
  const stored = readStored();
  return {
    databaseUrl: (await decryptSecret(stored.databaseUrl)) || process.env.DATABASE_URL,
    adminPassword: (await decryptSecret(stored.adminPassword)) || process.env.KANEO_ADMIN_PASSWORD,
  };
};
