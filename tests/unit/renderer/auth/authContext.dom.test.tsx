import { act, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_NEEDS_LOGIN_EVENT, getAuthToken, setAuthToken } from '@/common/adapter/httpBridge';
import { AuthProvider, useAuth } from '@/renderer/hooks/context/AuthContext';
import { fetchKaneoSession } from '@/renderer/services/kaneo/kaneoAuth';

vi.mock('@/renderer/services/kaneo/kaneoAuth', () => ({
  fetchKaneoSession: vi.fn(),
}));

const mockedSession = vi.mocked(fetchKaneoSession);

const Consumer: React.FC = () => {
  const { status, user } = useAuth();
  return <div>{`${status}:${user?.username ?? ''}`}</div>;
};

describe('AuthProvider', () => {
  beforeEach(() => {
    localStorage.clear();
    mockedSession.mockReset();
  });

  it('turns an expired backend session into the login route', async () => {
    mockedSession.mockResolvedValue({
      authenticated: true,
      identity: {
        userId: 'u1',
        username: 'alice',
        email: 'alice@example.com',
        baseUrl: 'http://127.0.0.1:1337',
        kaneoUserId: 'k1',
      },
    });
    setAuthToken('session-token');

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText('authenticated:alice')).toBeTruthy());
    expect(getAuthToken()).toBe('session-token');

    act(() => {
      window.dispatchEvent(new CustomEvent(AUTH_NEEDS_LOGIN_EVENT));
    });

    await waitFor(() => expect(screen.getByText('unauthenticated:')).toBeTruthy());
    expect(getAuthToken()).toBeNull();
  });
});
