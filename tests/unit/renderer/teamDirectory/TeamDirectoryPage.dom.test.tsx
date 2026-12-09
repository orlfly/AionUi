import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const navigateMock = vi.fn();
const mutateTeamsMock = vi.fn();
const mutateInvitationsMock = vi.fn();
const mutateLocalTeamsMock = vi.fn();

const teams = [
  {
    id: 'team-owner',
    name: 'Alpha',
    slug: 'alpha',
    role: 'owner' as const,
    memberCount: 2,
    projectCount: 1,
    createdAt: '2026-01-01T00:00:00Z',
    archivedAt: null,
  },
  {
    id: 'team-member',
    name: 'Beta',
    slug: 'beta',
    role: 'member' as const,
    memberCount: 1,
    projectCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
    archivedAt: null,
  },
];

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => navigateMock,
}));

vi.mock('@/renderer/pages/teamDirectory/hooks/useKaneoTeams', () => ({
  useKaneoTeams: () => ({
    teams,
    isLoading: false,
    error: null,
    mutate: mutateTeamsMock,
  }),
  useKaneoInvitations: () => ({
    invitations: [],
    mutate: mutateInvitationsMock,
  }),
}));

vi.mock('@renderer/pages/team/hooks/useTeamList', () => ({
  useTeamList: () => ({ mutate: mutateLocalTeamsMock }),
}));

vi.mock('@/renderer/pages/teamDirectory/InvitationInbox', () => ({
  default: () => null,
}));

// The create dialog is the shared team dialog; this suite only asserts that the
// directory entry point opens it (the dialog has its own suites).
const createModalProps = vi.hoisted(() => ({ current: undefined as unknown as { visible: boolean } }));
vi.mock('@renderer/pages/team/components/TeamCreateModal', () => ({
  default: (props: { visible: boolean }) => {
    createModalProps.current = props;
    return props.visible ? <div data-testid='team-create-modal' /> : null;
  },
}));

vi.mock('@arco-design/web-react', async () => {
  const actual = await vi.importActual<typeof import('@arco-design/web-react')>('@arco-design/web-react');
  const Tabs = Object.assign(({ children }: { children?: React.ReactNode }) => <div>{children}</div>, {
    TabPane: ({ children }: { children?: React.ReactNode }) => <section>{children}</section>,
  });
  return { ...actual, Tabs };
});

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

import TeamDirectoryPage from '@/renderer/pages/teamDirectory/TeamDirectoryPage';

describe('TeamDirectoryPage', () => {
  beforeEach(() => {
    navigateMock.mockReset();
  });

  it('opens the team detail page for owner and member team cards', () => {
    render(<TeamDirectoryPage />);

    fireEvent.click(screen.getByText('Alpha'));
    expect(navigateMock).toHaveBeenCalledWith('/team-directory/team-owner');

    fireEvent.click(screen.getByText('Beta'));
    expect(navigateMock).toHaveBeenCalledWith('/team-directory/team-member');
  });

  it('opens the shared team create dialog from the header button', () => {
    render(<TeamDirectoryPage />);

    expect(screen.queryByTestId('team-create-modal')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('team-directory-create-btn'));
    expect(screen.getByTestId('team-create-modal')).toBeInTheDocument();
    expect(createModalProps.current?.visible).toBe(true);
  });

  it('does not offer a second runtime-start dialog from the team cards', () => {
    render(<TeamDirectoryPage />);

    expect(screen.queryByRole('button', { name: 'Start team runtime' })).not.toBeInTheDocument();
  });
});
