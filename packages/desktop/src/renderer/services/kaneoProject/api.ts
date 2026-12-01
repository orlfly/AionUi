/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import { isBackendHttpError } from '@/common/adapter/httpBridge';

export const kaneoProjectApi = ipcBridge.kaneoProjects;

export const isKaneoError = (error: unknown): error is { code: string; message: string } =>
  isBackendHttpError(error) || (error instanceof Error && error.message.length > 0);

/** Stable code for a backend error, or `''` for non-Kaneo failures. */
export const kaneoErrorCode = (error: unknown): string => {
  if (isBackendHttpError(error)) return error.code;
  return '';
};

export const isKaneoLinkRequired = (error: unknown): boolean =>
  kaneoErrorCode(error) === 'KANEO_LINK_REQUIRED' || kaneoErrorCode(error) === 'KANEO_NEEDS_REAUTH';

export const kaneoErrorMessage = (error: unknown): string => {
  if (isBackendHttpError(error)) return error.backendMessage || error.message;
  if (error instanceof Error) return error.message;
  return String(error);
};

export const isKaneoUnavailable = (error: unknown): boolean =>
  kaneoErrorCode(error) === 'KANEO_UNAVAILABLE' || kaneoErrorCode(error) === 'KANEO_INCOMPATIBLE';

/** True when Kaneo rejected the operation because the linked account lacks permission. */
export const isKaneoForbidden = (error: unknown): boolean =>
  kaneoErrorCode(error) === 'KANEO_FORBIDDEN' ||
  kaneoErrorCode(error) === 'FORBIDDEN' ||
  (isBackendHttpError(error) && error.status === 403);
