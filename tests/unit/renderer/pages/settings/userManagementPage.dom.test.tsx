/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoAdminUser } from '@/common/types/kaneoProjects';
import UserManagementPage from '@/renderer/pages/settings/UserManagement';
import { Message, Modal } from '@arco-design/web-react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  user: { id: 'u1', username: 'admin', systemRole: 'admin' as const, isAdmin: true },
}));
const adminUsers = vi.hoisted(() => ({
  users: [] as KaneoAdminUser[],
  error: null as unknown,
  isLoading: false,
  refresh: async () => undefined,
}));
const deleteInvoke = vi.hoisted(() => vi.fn(async () => true));

vi.mock('@/renderer/hooks/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/renderer/pages/settings/UserManagement/useKaneoAdminUsers', () => ({
  useKaneoAdminUsers: () => adminUsers,
}));
vi.mock('@/renderer/pages/settings/components/SettingsPageWrapper', () => ({
  default: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('@/renderer/pages/settings/components/SettingsPageHeader', () => ({
  default: ({ title, description }: { title: string; description: string }) => (
    <header>
      <h1>{title}</h1>
      <p>{description}</p>
    </header>
  ),
}));
vi.mock('@/renderer/pages/settings/UserManagement/CreateUserModal', () => ({ default: () => null }));
vi.mock('@/renderer/pages/settings/UserManagement/EditUserModal', () => ({ default: () => null }));
vi.mock('@/renderer/pages/settings/UserManagement/ResetPasswordModal', () => ({ default: () => null }));
vi.mock('@/renderer/services/kaneoProject', () => ({
  kaneoErrorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  kaneoProjectApi: { deleteAdminUser: { invoke: deleteInvoke } },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, options?: { defaultValue?: string } & Record<string, unknown>) => {
      let text = options?.defaultValue ?? _key;
      for (const [name, value] of Object.entries(options ?? {})) {
        if (name === 'defaultValue') continue;
        text = text.replaceAll(`{{${name}}}`, String(value));
      }
      return text;
    },
    i18n: { language: 'en-US' },
  }),
}));

const user = (id: string, username: string, role: 'admin' | 'user'): KaneoAdminUser => ({
  id,
  username,
  displayUsername: username,
  name: username === 'admin' ? 'Administrator' : 'Alice',
  email: `${username}@example.com`,
  role,
  banned: false,
  createdAt: '2026-01-01T00:00:00.000Z',
});

describe('UserManagementPage', () => {
  beforeEach(() => {
    adminUsers.users = [user('u1', 'admin', 'admin'), user('u2', 'alice', 'user')];
    adminUsers.error = null;
    adminUsers.isLoading = false;
    adminUsers.refresh = vi.fn(async () => undefined);
    deleteInvoke.mockClear();
    vi.spyOn(Message, 'success').mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists accounts with role and status', () => {
    render(<UserManagementPage />);

    expect(screen.getByText('admin')).toBeDefined();
    expect(screen.getByText('alice')).toBeDefined();
    expect(screen.getByText('alice@example.com')).toBeDefined();
    expect(screen.getAllByText('Administrator').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
  });

  it('filters the list by search text', () => {
    render(<UserManagementPage />);

    fireEvent.change(screen.getByPlaceholderText('Search users by name, username, or email'), {
      target: { value: 'alice' },
    });

    expect(screen.getByText('alice')).toBeDefined();
    expect(screen.queryByText('admin')).toBeNull();
  });

  it('renders a retry action when loading fails', () => {
    adminUsers.error = new Error('backend down');
    render(<UserManagementPage />);

    expect(screen.getByText('backend down')).toBeDefined();
    const refreshButtons = screen.getAllByRole('button', { name: /Refresh/ });
    fireEvent.click(refreshButtons[refreshButtons.length - 1]!);
    expect(adminUsers.refresh).toHaveBeenCalled();
  });

  it('deletes a user after confirmation and refreshes the list', async () => {
    const confirmSpy = vi.spyOn(Modal, 'confirm').mockImplementation((options) => {
      void Promise.resolve((options as { onOk?: () => Promise<void> }).onOk?.()).catch(() => undefined);
      return {} as never;
    });
    render(<UserManagementPage />);

    const row = screen.getByText('alice').closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(deleteInvoke).toHaveBeenCalledWith({ userId: 'u2' }));
    expect(adminUsers.refresh).toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('keeps the row and shows the backend conflict when deletion is rejected', async () => {
    const message = 'This user owns a team. Transfer team ownership before deleting the user.';
    deleteInvoke.mockRejectedValueOnce(new Error(message));
    vi.spyOn(Message, 'error').mockImplementation(() => undefined as never);
    vi.spyOn(Modal, 'confirm').mockImplementation((options) => {
      void Promise.resolve((options as { onOk?: () => Promise<void> }).onOk?.()).catch(() => undefined);
      return {} as never;
    });
    render(<UserManagementPage />);

    const row = screen.getByText('alice').closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(Message.error).toHaveBeenCalledWith(message));
    expect(screen.getByText('alice')).toBeDefined();
  });
});
