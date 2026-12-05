/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { isBackendHttpError } from '@/common/adapter/httpBridge';
import { isKaneoLinkRequired, kaneoErrorCode, kaneoErrorMessage } from '@renderer/services/kaneoProject';

export type IntegrationErrorKind =
  | 'forbidden'
  | 'conflict'
  | 'rate_limited'
  | 'unavailable'
  | 'link_required'
  | 'not_found'
  | 'invalid'
  | 'unknown';

export type IntegrationErrorInfo = {
  kind: IntegrationErrorKind;
  code: string;
  status: number | null;
  message: string;
};

const SESSION_CODES = new Set(['KANEO_SESSION_REQUIRED', 'KANEO_NEEDS_LOGIN', 'KANEO_NEEDS_REAUTH']);

export const integrationErrorInfo = (error: unknown): IntegrationErrorInfo => {
  const status = isBackendHttpError(error) ? error.status : null;
  const code = kaneoErrorCode(error);
  const message = kaneoErrorMessage(error);
  if (isKaneoLinkRequired(error) || SESSION_CODES.has(code)) {
    return { kind: 'link_required', code, status, message };
  }
  if (status === 403 || code === 'KANEO_FORBIDDEN' || code === 'FORBIDDEN') {
    return { kind: 'forbidden', code, status, message };
  }
  if (status === 409 || code === 'KANEO_CONFLICT') {
    return { kind: 'conflict', code, status, message };
  }
  if (status === 429 || code === 'KANEO_RATE_LIMITED') {
    return { kind: 'rate_limited', code, status, message };
  }
  if (status === 502 || code === 'KANEO_UNAVAILABLE' || code === 'KANEO_INCOMPATIBLE') {
    return { kind: 'unavailable', code, status, message };
  }
  if (status === 404 || code === 'KANEO_NOT_FOUND') {
    return { kind: 'not_found', code, status, message };
  }
  if (status === 400 || code === 'KANEO_INVALID') {
    return { kind: 'invalid', code, status, message };
  }
  return { kind: 'unknown', code, status, message };
};

export const isIntegrationConflict = (error: unknown): boolean => integrationErrorInfo(error).kind === 'conflict';

export const isIntegrationForbidden = (error: unknown): boolean => integrationErrorInfo(error).kind === 'forbidden';

export const isIntegrationSessionError = (error: unknown): boolean =>
  integrationErrorInfo(error).kind === 'link_required';

export const integrationErrorTranslationKey = (kind: IntegrationErrorKind): string =>
  `projects.integrations.errors.${kind}`;
