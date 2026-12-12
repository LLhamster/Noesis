import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/supabase', () => ({ supabase: {} }));
vi.mock('posthog-js', () => ({ default: { identify: vi.fn() } }));

import { AuthProvider, useAuth } from '@/context/AuthContext';
import { getReadingAssistantSession } from '@/services/readingAssistant/client';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(
    'readest-reading-assistant-session',
    JSON.stringify({
      serverUrl: 'http://localhost:8090',
      token: 'ra-jwt-token',
      userId: 1,
      username: 'admin',
      role: 'ADMIN',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    }),
  );
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      code: 0,
      message: 'ok',
      data: { id: 1, username: 'admin', role: 'ADMIN' },
    }),
  );
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('AuthContext Reading Assistant session & logout', () => {
  it('hydrates admin role from Reading Assistant session and clears all session keys on logout', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.user?.id).toBe('1'));
    expect(result.current.role).toBe('ADMIN');
    expect(result.current.isAdmin).toBe(true);

    act(() => {
      result.current.logout();
    });

    expect(getReadingAssistantSession()).toBeNull();
    expect(result.current.token).toBeNull();
    expect(result.current.user).toBeNull();
    expect(result.current.isAdmin).toBe(false);
    for (const key of ['token', 'refresh_token', 'user', 'readest-reading-assistant-session']) {
      expect(localStorage.getItem(key), key).toBeNull();
    }
  });
});
