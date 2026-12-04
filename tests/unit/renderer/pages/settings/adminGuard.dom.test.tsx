/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminGuard from '@/renderer/pages/settings/UserManagement/AdminGuard';

const auth = vi.hoisted(() => ({
  status: 'authenticated' as 'checking' | 'authenticated' | 'unauthenticated',
  user: null as null | { id: string; username: string; systemRole: 'admin' | 'user'; isAdmin: boolean },
}));

vi.mock('@/renderer/hooks/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/renderer/components/layout/AppLoader', () => ({ default: () => <div data-testid='app-loader' /> }));
vi.mock('@/renderer/pages/settings/components/SettingsPageWrapper', () => ({
  default: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? _key,
  }),
}));

describe('AdminGuard', () => {
  beforeEach(() => {
    auth.status = 'authenticated';
    auth.user = null;
  });

  it('renders the page for an administrator', () => {
    auth.user = { id: 'u1', username: 'admin', systemRole: 'admin', isAdmin: true };
    render(
      <AdminGuard>
        <div data-testid='admin-page' />
      </AdminGuard>
    );

    expect(screen.getByTestId('admin-page')).toBeDefined();
  });

  it('renders a 403 state for an ordinary user', () => {
    auth.user = { id: 'u2', username: 'alice', systemRole: 'user', isAdmin: false };
    render(
      <AdminGuard>
        <div data-testid='admin-page' />
      </AdminGuard>
    );

    expect(screen.queryByTestId('admin-page')).toBeNull();
    expect(screen.getByText('Administrator access required')).toBeDefined();
  });

  it('waits while the session is being checked', () => {
    auth.status = 'checking';
    render(
      <AdminGuard>
        <div data-testid='admin-page' />
      </AdminGuard>
    );

    expect(screen.getByTestId('app-loader')).toBeDefined();
  });
});
