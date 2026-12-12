import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const loginMock = vi.fn();
const loginReadingAssistantMock = vi.fn();
const registerReadingAssistantMock = vi.fn();

vi.mock('@/utils/supabase', () => ({ supabase: {} }));
vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string) => key,
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ login: loginMock }),
  sessionToAuthUser: (s: { userId: number; username: string; role?: string }) => ({
    id: String(s.userId),
    username: s.username,
    raRole: s.role ?? 'USER',
  }),
}));
vi.mock('@/services/readingAssistant/client', () => ({
  getDefaultReadingAssistantServerUrl: () => 'http://localhost:8080',
  loginReadingAssistant: (...args: unknown[]) => loginReadingAssistantMock(...args),
  registerReadingAssistant: (...args: unknown[]) => registerReadingAssistantMock(...args),
  ReadingAssistantError: class extends Error {},
}));

import AuthPanel from '@/app/auth/components/AuthPanel';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('AuthPanel Reading Assistant login', () => {
  test('submits Reading Assistant credentials and invokes onSuccess', async () => {
    loginReadingAssistantMock.mockResolvedValueOnce({
      serverUrl: 'http://localhost:8080',
      token: 'jwt-1',
      userId: 1,
      username: 'admin',
      role: 'ADMIN',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    const onSuccess = vi.fn();

    render(<AuthPanel onSuccess={onSuccess} />);

    fireEvent.change(screen.getByPlaceholderText('Username'), { target: { value: 'admin' } });
    fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'admin123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(loginReadingAssistantMock).toHaveBeenCalledWith('http://localhost:8080', 'admin', 'admin123'));
    expect(loginMock).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test('toggles to registration mode and calls registerReadingAssistant', async () => {
    registerReadingAssistantMock.mockResolvedValueOnce({
      serverUrl: 'http://localhost:8080',
      token: 'jwt-2',
      userId: 5,
      username: 'reader1',
      role: 'USER',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    const onSuccess = vi.fn();

    render(<AuthPanel onSuccess={onSuccess} />);

    fireEvent.click(screen.getByRole('button', { name: 'No account? Register one' }));
    fireEvent.change(screen.getByPlaceholderText('Username'), { target: { value: 'reader1' } });
    fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Register & Sign in' }));

    await waitFor(() =>
      expect(registerReadingAssistantMock).toHaveBeenCalledWith('http://localhost:8080', 'reader1', 'secret123'),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});
