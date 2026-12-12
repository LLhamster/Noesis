import { StrictMode, createElement } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('@/utils/supabase', () => ({ supabase: {} }));
import type { Book } from '@/types/book';
import {
  createCloudReadingSession,
  getCloudReadingSession,
  invalidateCloudReadingSessions,
} from '@/services/cloudReadingSession';
import { useCloudReadingGuard } from '@/app/reader/hooks/useCloudReadingGuard';

const state = vi.hoisted(() => ({
  keys: [] as string[],
  account: 'reader@example.test',
  head: vi.fn(),
  close: vi.fn(),
  remove: vi.fn(),
  clear: vi.fn(),
  settingsListener: undefined as
    | undefined
    | ((
        next: { settings: { googleDrive: { accountLabel: string } } },
        previous: { settings: { googleDrive: { accountLabel: string } } },
      ) => void),
}));
vi.mock('@/store/readerStore', () => ({
  useReaderStore: {
    getState: () => ({
      bookKeys: state.keys,
      getView: () => ({ close: state.close, remove: state.remove }),
      clearViewState: state.clear,
      setBookKeys: (keys: string[]) => {
        state.keys = keys;
      },
    }),
  },
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ settings: { googleDrive: { accountLabel: state.account } } }),
    subscribe: (listener: typeof state.settingsListener) => {
      state.settingsListener = listener;
      return () => {
        state.settingsListener = undefined;
      };
    },
  },
}));
vi.mock('@/services/sync/providers/gdrive/buildGoogleDriveProvider', () => ({
  buildGoogleDriveProvider: async () => ({ head: state.head }),
}));
vi.mock('@/utils/event', () => ({ eventDispatcher: { dispatch: vi.fn() } }));
let id: string;
beforeEach(() => {
  vi.clearAllMocks();
  invalidateCloudReadingSessions();
  state.account = 'reader@example.test';
  state.head.mockResolvedValue({ size: 4 });
  const book = createCloudReadingSession({
    file: new File(['epub'], 'Online.epub'),
    sourceHash: 'a',
    account: state.account,
    cloudPath: '/Readest/books/a/Online.epub',
    book: {
      hash: 'a',
      format: 'EPUB',
      title: 'Cloud',
      author: '',
      createdAt: 0,
      updatedAt: 0,
    } as Book,
  });
  id = book.hash;
  state.keys = [`${id}-view`];
});
afterEach(() => {
  cleanup();
  invalidateCloudReadingSessions();
});

it('closes cloud views immediately on offline while preserving local views', async () => {
  state.keys.push('local-view');
  const unavailable = vi.fn();
  renderHook(() => useCloudReadingGuard(unavailable));
  await waitFor(() => expect(state.head).toHaveBeenCalled());
  act(() => window.dispatchEvent(new Event('offline')));
  expect(getCloudReadingSession(id)).toBeUndefined();
  expect(state.keys).toEqual(['local-view']);
  expect(state.close).toHaveBeenCalledTimes(1);
  expect(state.clear).toHaveBeenCalledWith(`${id}-view`);
  expect(unavailable).not.toHaveBeenCalled();
});
it('leaves the cloud reader when its Google account disconnects', async () => {
  const unavailable = vi.fn();
  renderHook(() => useCloudReadingGuard(unavailable));
  await waitFor(() => expect(state.head).toHaveBeenCalled());
  act(() =>
    state.settingsListener?.(
      { settings: { googleDrive: { accountLabel: '' } } },
      { settings: { googleDrive: { accountLabel: state.account } } },
    ),
  );
  expect(getCloudReadingSession(id)).toBeUndefined();
  expect(unavailable).toHaveBeenCalledTimes(1);
});
it('blocks reading when Google no longer supplies the file', async () => {
  state.head.mockResolvedValue(null);
  const unavailable = vi.fn();
  renderHook(() => useCloudReadingGuard(unavailable));
  await waitFor(() => expect(unavailable).toHaveBeenCalledTimes(1));
  expect(getCloudReadingSession(id)).toBeUndefined();
});
it('drops temporary sessions when leaving the reader without redirecting again', async () => {
  const unavailable = vi.fn();
  const view = renderHook(() => useCloudReadingGuard(unavailable));
  await waitFor(() => expect(state.head).toHaveBeenCalled());
  view.unmount();
  await waitFor(() => expect(getCloudReadingSession(id)).toBeUndefined());
  expect(unavailable).not.toHaveBeenCalled();
});

it('keeps online content across React StrictMode effect replay', async () => {
  renderHook(() => useCloudReadingGuard(vi.fn()), {
    wrapper: ({ children }) => createElement(StrictMode, null, children),
  });
  await waitFor(() => expect(state.head).toHaveBeenCalled());
  expect(getCloudReadingSession(id)).toBeDefined();
  expect(state.close).not.toHaveBeenCalled();
});
