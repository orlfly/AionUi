/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The workspace "open with" menu offers only the two launchers every desktop
 * supports: Terminal and File Explorer. VS Code was conditional on a per-machine
 * install probe, so the menu contents differed between users, and the in-app
 * browser is unrelated to opening the workspace folder (it has its own entry in
 * the preview panel).
 */

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const openFolderWith = vi.fn().mockResolvedValue(undefined);
const checkToolInstalled = vi.fn().mockResolvedValue(true);

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}));

vi.mock('@/common', () => ({
  ipcBridge: {
    shell: {
      openFolderWith: { invoke: (...args: unknown[]) => openFolderWith(...args) },
      checkToolInstalled: { invoke: (...args: unknown[]) => checkToolInstalled(...args) },
    },
  },
}));

vi.mock('@/renderer/utils/platform', () => ({ isElectronDesktop: () => true }));

import WorkspaceOpenButton from '@/renderer/pages/conversation/components/ChatLayout/WorkspaceOpenButton';

beforeEach(() => {
  openFolderWith.mockClear();
  checkToolInstalled.mockClear();
  localStorage.clear();
});

afterEach(() => cleanup());

const openMenu = (): void => {
  const buttons = screen.getAllByRole('button');
  fireEvent.click(buttons[buttons.length - 1]);
};

describe('WorkspaceOpenButton menu', () => {
  it('offers only Terminal and File Explorer', () => {
    render(<WorkspaceOpenButton workspacePath='/tmp/ws' isTemporary={false} />);
    openMenu();

    expect(screen.getByText('Terminal')).toBeInTheDocument();
    expect(screen.getByText('File Explorer')).toBeInTheDocument();
    expect(screen.queryByText('VS Code')).not.toBeInTheDocument();
    expect(screen.queryByText('Browser')).not.toBeInTheDocument();
  });

  it('does not probe for VS Code any more', () => {
    render(<WorkspaceOpenButton workspacePath='/tmp/ws' isTemporary={false} />);

    expect(checkToolInstalled).not.toHaveBeenCalled();
  });

  it('opens the folder with the chosen tool and remembers it', () => {
    render(<WorkspaceOpenButton workspacePath='/tmp/ws' isTemporary={false} />);
    openMenu();
    fireEvent.click(screen.getByText('File Explorer'));

    return waitFor(() => {
      expect(openFolderWith).toHaveBeenCalledWith({ folder_path: '/tmp/ws', tool: 'explorer' });
      expect(localStorage.getItem('workspace-open-preference')).toBe('explorer');
    });
  });

  it('ignores a stored preference for a tool the menu no longer offers', () => {
    localStorage.setItem('workspace-open-preference', 'browser');
    render(<WorkspaceOpenButton workspacePath='/tmp/ws' isTemporary={false} />);

    // Falls back to the first remaining tool instead of rendering a dead button.
    const buttons = screen.getAllByRole('button');
    fireEvent.click(buttons[0]);
    expect(openFolderWith).toHaveBeenCalledWith({ folder_path: '/tmp/ws', tool: 'terminal' });
  });

  it('renders nothing for a temporary workspace (no folder to open)', () => {
    const { container } = render(<WorkspaceOpenButton workspacePath='/tmp/temp' isTemporary />);

    expect(container.querySelector('.workspace-open-button')).toBeNull();
  });
});
