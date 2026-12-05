/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoAdminUser } from '@/common/types/kaneoProjects';
import CreateUserModal from '@/renderer/pages/settings/UserManagement/CreateUserModal';
import EditUserModal from '@/renderer/pages/settings/UserManagement/EditUserModal';
import ResetPasswordModal from '@/renderer/pages/settings/UserManagement/ResetPasswordModal';
import { Message } from '@arco-design/web-react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  create: vi.fn(async () => ({ id: 'new-user', username: 'alice' })),
  update: vi.fn(async () => ({ id: 'u2', username: 'alice' })),
  reset: vi.fn(async () => true),
}));

vi.mock('@/renderer/services/kaneoProject', () => ({
  kaneoErrorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  kaneoProjectApi: {
    createAdminUser: { invoke: api.create },
    updateAdminUser: { invoke: api.update },
    resetAdminUserPassword: { invoke: api.reset },
  },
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

const user: KaneoAdminUser = {
  id: 'u2',
  username: 'alice',
  displayUsername: 'alice',
  name: 'Alice',
  email: 'alice@example.com',
  role: 'user',
  banned: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const currentModal = () => {
  const modals = document.querySelectorAll<HTMLElement>('.arco-modal');
  return modals[modals.length - 1];
};
const modalInputs = () => Array.from(currentModal()?.querySelectorAll<HTMLInputElement>('input') ?? []);
const clickModalPrimary = () => {
  const buttons = currentModal()?.querySelectorAll<HTMLElement>('.arco-btn-primary') ?? [];
  fireEvent.click(buttons[buttons.length - 1]!);
};
const clickModalButton = (label: string) => {
  const button = Array.from(currentModal()?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
    (item) => item.textContent?.trim() === label
  );
  fireEvent.click(button!);
};

describe('user management dialogs', () => {
  beforeEach(() => {
    api.create.mockClear();
    api.update.mockClear();
    api.reset.mockClear();
    vi.spyOn(Message, 'success').mockImplementation(() => undefined as never);
    vi.spyOn(Message, 'error').mockImplementation(() => undefined as never);
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    document.querySelectorAll('.arco-modal').forEach((element) => element.remove());
    vi.restoreAllMocks();
  });

  it('creates a user with the entered values and clears the password fields', async () => {
    const onCreated = vi.fn();
    render(<CreateUserModal visible onCancel={() => undefined} onCreated={onCreated} />);

    // Five fields plus the role Select's internal input.
    await waitFor(() => expect(modalInputs()).toHaveLength(6));
    const [username, name, email, password, confirm] = modalInputs();
    fireEvent.change(username!, { target: { value: 'alice' } });
    fireEvent.change(name!, { target: { value: 'Alice' } });
    fireEvent.change(email!, { target: { value: 'alice@example.com' } });
    fireEvent.change(password!, { target: { value: 'AlicePass123' } });
    fireEvent.change(confirm!, { target: { value: 'AlicePass123' } });
    clickModalPrimary();

    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith({
        username: 'alice',
        name: 'Alice',
        email: 'alice@example.com',
        password: 'AlicePass123',
        role: 'user',
      })
    );
    expect(onCreated).toHaveBeenCalled();
    await waitFor(() => expect(modalInputs().every((input) => input.value === '')).toBe(true));
  });

  it('edits name, role, and disabled state', async () => {
    const onSaved = vi.fn();
    render(
      <EditUserModal visible user={user} isBuiltInAdmin={false} onCancel={() => undefined} onSaved={onSaved} />
    );

    // One text input plus the Select's internal input.
    await waitFor(() => expect(modalInputs()).toHaveLength(2));
    expect(modalInputs()[0]!.value).toBe('Alice');
    fireEvent.change(modalInputs()[0]!, { target: { value: 'Alice Updated' } });
    clickModalPrimary();

    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith({
        userId: 'u2',
        name: 'Alice Updated',
        role: 'user',
        banned: false,
      })
    );
    expect(onSaved).toHaveBeenCalled();
  });

  it('resets a password and clears both fields', async () => {
    const onReset = vi.fn();
    render(
      <ResetPasswordModal visible user={user} onCancel={() => undefined} onReset={onReset} />
    );

    await waitFor(() => expect(modalInputs()).toHaveLength(2));
    const [password, confirm] = modalInputs();
    fireEvent.change(password!, { target: { value: 'NewPass123' } });
    fireEvent.change(confirm!, { target: { value: 'NewPass123' } });
    clickModalPrimary();

    await waitFor(() =>
      expect(api.reset).toHaveBeenCalledWith({ userId: 'u2', password: 'NewPass123' })
    );
    expect(onReset).toHaveBeenCalled();
    await waitFor(() => expect(modalInputs().every((input) => input.value === '')).toBe(true));
  });

  it('clears reset fields on cancel', async () => {
    const onCancel = vi.fn();
    render(
      <ResetPasswordModal visible user={user} onCancel={onCancel} onReset={() => undefined} />
    );

    await waitFor(() => expect(modalInputs()).toHaveLength(2));
    fireEvent.change(modalInputs()[0]!, { target: { value: 'NewPass123' } });
    fireEvent.change(modalInputs()[1]!, { target: { value: 'NewPass123' } });
    clickModalButton('Cancel');

    await waitFor(() => expect(modalInputs().every((input) => input.value === '')).toBe(true));
    expect(onCancel).toHaveBeenCalled();
  });
});
