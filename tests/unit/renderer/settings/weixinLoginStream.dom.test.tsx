/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';

const openedUrls: string[] = [];
const qrListeners = new Map<string, (event: { data?: string }) => void>();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
    i18n: { language: 'en-US' },
  }),
}));

vi.mock('@/common/adapter/httpBridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/common/adapter/httpBridge')>();
  return {
    ...actual,
    getBaseUrl: () => 'http://127.0.0.1:41234',
    getAuthToken: () => 'session-token',
  };
});

vi.mock('@/common/adapter/ipcBridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/common/adapter/ipcBridge')>();
  return {
    ...actual,
    assistants: { ...actual.assistants, list: { invoke: vi.fn(async () => []) } },
    channel: {
      ...actual.channel,
      getPluginStatus: { invoke: vi.fn(async () => []) },
      getPendingPairings: { invoke: vi.fn(async () => []) },
      getAuthorizedUsers: { invoke: vi.fn(async () => []) },
      getPlatformSettings: { invoke: vi.fn(async () => ({})) },
      setAssistantSetting: { invoke: vi.fn(async () => ({})) },
      approvePairing: { invoke: vi.fn(async () => ({})) },
      rejectPairing: { invoke: vi.fn(async () => ({})) },
      revokeUser: { invoke: vi.fn(async () => ({})) },
      enablePlugin: { invoke: vi.fn(async () => ({})) },
      disablePlugin: { invoke: vi.fn(async () => ({})) },
    },
  };
});

vi.mock('@arco-design/web-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@arco-design/web-react')>();
  return {
    ...actual,
    Message: {
      ...actual.Message,
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
    },
  };
});

vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => <div data-testid='weixin-qr'>{value}</div>,
}));

// The model selector pulls in the conversation preview provider, which this suite
// does not render and does not exercise.
vi.mock('@renderer/pages/conversation/platforms/gemini/GoogleModelSelector', () => ({
  default: () => null,
}));

class FakeEventSource {
  url: string;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    openedUrls.push(url);
  }

  addEventListener(name: string, handler: (event: { data?: string }) => void) {
    qrListeners.set(name, handler);
  }

  close() {
    /* no-op */
  }

  emit(name: string, data?: string) {
    const handler = qrListeners.get(name);
    handler?.({ data });
  }
}

beforeEach(() => {
  openedUrls.length = 0;
  qrListeners.clear();
  vi.stubGlobal('EventSource', FakeEventSource as unknown as typeof EventSource);
});

import WeixinConfigForm from '@/renderer/components/settings/SettingsModal/contents/channels/WeixinConfigForm';

const modelSelection = { provider: undefined, model: undefined } as never;

test('carries the session token on the login stream and shows the QR it returns', async () => {
  render(<WeixinConfigForm pluginStatus={null} modelSelection={modelSelection} onStatusChange={vi.fn()} />);

  fireEvent.click(screen.getByRole('button', { name: 'Scan to Login' }));

  // EventSource cannot send an Authorization header; without the query token
  // the core answers 401 and no QR ever arrives.
  await waitFor(() => expect(openedUrls).toHaveLength(1));
  expect(openedUrls[0]).toBe('http://127.0.0.1:41234/api/channel/weixin/login?access_token=session-token');

  const source = qrListeners.get('qr');
  expect(source).toBeTruthy();
  source?.({ data: JSON.stringify({ qrcodeData: 'https://weixin.example/ticket' }) });

  expect(await screen.findByTestId('weixin-qr')).toHaveTextContent('https://weixin.example/ticket');
});
