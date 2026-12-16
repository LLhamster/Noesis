import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('@/utils/supabase', () => ({ supabase: {} }));
import LibraryBookSources from '@/app/library/components/LibraryBookSources';
import type { Book } from '@/types/book';
import { syncBooksToBackend } from '@/services/readingAssistant/bookSync';
import { openCloudBookOnline, downloadCloudBookToLocal } from '@/services/cloudBooks';
import { eventDispatcher } from '@/utils/event';

const state = vi.hoisted(() => ({
  account: 'reader@example.test',
  isAdmin: true,
  isAndroidApp: false,
  navigate: vi.fn(),
  load: vi.fn(),
  acquireBackKeyInterception: vi.fn(),
  releaseBackKeyInterception: vi.fn(),
}));
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({
    appService: { isAndroidApp: state.isAndroidApp },
    envConfig: {},
  }),
}));
vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: state.acquireBackKeyInterception,
    releaseBackKeyInterception: state.releaseBackKeyInterception,
  }),
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAdmin: state.isAdmin,
    role: state.isAdmin ? 'ADMIN' : 'USER',
    user: { id: '1' },
    token: 't',
    login: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn(),
  }),
}));
vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () =>
    state.isAdmin
      ? {
          serverUrl: 'http://localhost:8090',
          token: 't',
          userId: 1,
          username: 'admin',
          role: 'ADMIN',
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        }
      : null,
}));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/hooks/useAppRouter', () => ({ useAppRouter: () => ({}) }));
vi.mock('@/utils/nav', () => ({ navigateToReader: state.navigate }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (
    select: (s: { settings: { googleDrive: { accountLabel: string } } }) => unknown,
  ) => select({ settings: { googleDrive: { accountLabel: state.account } } }),
}));
vi.mock('@/services/cloudBooks', () => ({
  loadCloudBookshelf: state.load,
  getCachedCloudBookshelf: () => undefined,
  loadCloudBookCover: async () => null,
  openCloudBookOnline: vi.fn(),
  downloadCloudBookToLocal: vi.fn(),
  uploadLocalBookToCloud: vi.fn(),
}));
vi.mock('@/components/BookCover', () => ({ default: () => <div data-testid='cover' /> }));
vi.mock('@/services/readingAssistant/bookSync', () => ({ syncBooksToBackend: vi.fn() }));
const cloud = {
  sourceHash: 'a',
  path: '/Readest/books/a/Online.epub',
  name: 'Online.epub',
  title: 'Online title',
  author: 'Writer',
};
const local: Book = {
  hash: 'local',
  format: 'EPUB',
  title: 'Local title',
  author: '',
  createdAt: 0,
  updatedAt: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  state.account = 'reader@example.test';
  state.isAndroidApp = false;
  window.history.replaceState(null, '', '/library');
  sessionStorage.clear();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  state.load.mockResolvedValue([cloud]);
  vi.mocked(openCloudBookOnline).mockResolvedValue({ ...local, hash: 'gdrive_a' });
  vi.mocked(syncBooksToBackend).mockResolvedValue({
    imported: 1,
    skipped: 0,
    failures: [],
    cancelled: false,
  });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});
const props = () => ({ onSourceChange: vi.fn() });

it('shows one icon sync action that follows the active bookshelf', async () => {
  const view = render(<LibraryBookSources source='local' {...props()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sync local books to backend' }));
  await waitFor(() => expect(syncBooksToBackend).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('button', { name: 'Sync cloud books to backend' })).toBeNull();
  view.rerender(<LibraryBookSources source='gdrive' {...props()} />);
  const sync = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Sync cloud books to backend',
  });
  await waitFor(() => expect(sync.disabled).toBe(false));
  fireEvent.click(sync);
  await waitFor(() => expect(syncBooksToBackend).toHaveBeenCalledTimes(2));
  expect(vi.mocked(syncBooksToBackend).mock.calls.map(([source]) => source)).toEqual([
    'local',
    'gdrive',
  ]);
});
it('keeps icon-only source switching in a bottom navigation', () => {
  const callbacks = props();
  render(<LibraryBookSources source='local' {...callbacks} />);
  const nav = screen.getByRole('navigation', { name: 'Bookshelf source' });
  fireEvent.click(screen.getByRole('button', { name: 'Cloud bookshelf' }));
  expect(callbacks.onSourceChange).toHaveBeenCalledWith('gdrive');
  expect(nav.textContent).toBe('');
});
it('opens the cloud cover directly without homepage transfer or management controls', async () => {
  render(<LibraryBookSources source='gdrive' {...props()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Online title' }));
  await waitFor(() => expect(state.navigate).toHaveBeenCalledWith(expect.anything(), ['gdrive_a']));
  expect(downloadCloudBookToLocal).not.toHaveBeenCalled();
  for (const name of [
    'Read online',
    'Download to local bookshelf',
    'Upload to cloud bookshelf',
    'Manage Google Drive',
  ]) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});
it('removes cloud reading actions when offline', async () => {
  render(<LibraryBookSources source='gdrive' {...props()} />);
  await screen.findByRole('button', { name: 'Online title' });
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  fireEvent(window, new Event('offline'));
  expect(screen.queryByRole('button', { name: 'Online title' })).toBeNull();
  expect(screen.getByText('Connect to Google Drive to read cloud books.')).toBeTruthy();
});

it('renders an early batch while the rest of the cloud shelf is still loading', async () => {
  let finish: ((books: (typeof cloud)[]) => void) | undefined;
  state.load.mockImplementation(
    (_refresh: boolean, progress: (books: (typeof cloud)[]) => void) => {
      progress([cloud]);
      return new Promise<(typeof cloud)[]>((resolve) => {
        finish = resolve;
      });
    },
  );
  render(<LibraryBookSources source='gdrive' {...props()} />);
  fireEvent.click(await screen.findByRole('button', { name: cloud.title }));
  await waitFor(() => expect(state.navigate).toHaveBeenCalled());
  expect(screen.getByRole('status', { name: 'Loading more books...' })).toBeTruthy();
  finish?.([cloud]);
  await waitFor(() =>
    expect(screen.queryByRole('status', { name: 'Loading more books...' })).toBeNull(),
  );
});

it('filters cloud books by All / Reading / Unread and sorts by Title', async () => {
  const readingBook = {
    sourceHash: '1'.repeat(32),
    path: `/Readest/books/${'1'.repeat(32)}/Reading.epub`,
    name: 'Reading.epub',
    title: 'Zebra Book',
    author: 'Author A',
  };
  const unreadBook = {
    sourceHash: '2'.repeat(32),
    path: `/Readest/books/${'2'.repeat(32)}/Unread.epub`,
    name: 'Unread.epub',
    title: 'Alpha Book',
    author: 'Author B',
  };
  localStorage.setItem('noesis-cloud-reading:v1', JSON.stringify([readingBook.sourceHash]));
  state.load.mockResolvedValue([readingBook, unreadBook]);

  render(<LibraryBookSources source='gdrive' {...props()} />);
  await screen.findByRole('button', { name: 'Zebra Book' });
  expect(screen.getByRole('button', { name: 'Alpha Book' })).toBeTruthy();

  fireEvent.click(screen.getByRole('tab', { name: 'Reading' }));
  expect(screen.getByRole('button', { name: 'Zebra Book' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Alpha Book' })).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: 'Unread' }));
  expect(screen.getByRole('button', { name: 'Alpha Book' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Zebra Book' })).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: 'All' }));
  fireEvent.click(screen.getByRole('button', { name: 'Recent' }));
  expect(screen.getByRole('button', { name: 'Title' })).toBeTruthy();
  localStorage.removeItem('noesis-cloud-reading:v1');
});

it('includes cloud books with backend progress in Reading without prior clicks', async () => {
  localStorage.removeItem('noesis-cloud-reading:v1');
  const backendReading = {
    sourceHash: '3'.repeat(32),
    path: `/Readest/books/${'3'.repeat(32)}/BackendReading.epub`,
    name: 'BackendReading.epub',
    title: 'Backend Progress Book',
    author: 'Author C',
    hasProgress: true,
  };
  const unreadBook = {
    sourceHash: '4'.repeat(32),
    path: `/Readest/books/${'4'.repeat(32)}/Unread.epub`,
    name: 'Unread.epub',
    title: 'Fresh Book',
    author: 'Author D',
    hasProgress: false,
  };
  state.load.mockResolvedValue([backendReading, unreadBook]);

  render(<LibraryBookSources source='gdrive' {...props()} />);
  await screen.findByRole('button', { name: 'Backend Progress Book' });

  fireEvent.click(screen.getByRole('tab', { name: 'Reading' }));
  expect(screen.getByRole('button', { name: 'Backend Progress Book' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Fresh Book' })).toBeNull();
});

it('hides backend sync button for non-admin users', () => {
  state.isAdmin = false;
  render(<LibraryBookSources source='local' {...props()} />);
  expect(screen.queryByRole('button', { name: 'Sync local books to backend' })).toBeNull();
  state.isAdmin = true;
});

it('cancels in-flight book loading and skips navigation when user cancels or switches back', async () => {
  const cloudBook = {
    sourceHash: '5'.repeat(32),
    path: `/Readest/books/${'5'.repeat(32)}/SlowBook.epub`,
    name: 'SlowBook.epub',
    title: 'Slow Book',
    author: 'Author E',
    bookId: 99,
  };
  state.load.mockResolvedValue([cloudBook]);
  let capturedSignal: AbortSignal | undefined;
  let resolveOpen!: (value: Book) => void;
  vi.mocked(openCloudBookOnline).mockImplementation(
    (_book, signal) =>
      new Promise<Book>((resolve) => {
        capturedSignal = signal;
        resolveOpen = resolve;
      }),
  );

  render(<LibraryBookSources source='gdrive' {...props()} />);
  const cardBtn = await screen.findByRole('button', { name: 'Slow Book' });
  fireEvent.click(cardBtn);

  const cancelBtn = await screen.findByRole('button', { name: 'Cancel loading' });
  expect(capturedSignal?.aborted).toBe(false);
  fireEvent.click(cancelBtn);

  expect(capturedSignal?.aborted).toBe(true);
  resolveOpen({ hash: 'h99' } as Book);
  await Promise.resolve();
  expect(state.navigate).not.toHaveBeenCalled();
});

it('cancels in-flight book loading on Android Back key', async () => {
  state.isAdmin = false;
  state.isAndroidApp = true;
  const cloudBook = {
    sourceHash: '6'.repeat(32),
    path: `/Readest/books/${'6'.repeat(32)}/BackAbortBook.epub`,
    name: 'BackAbortBook.epub',
    title: 'Back Abort Book',
    author: 'Author F',
  };
  state.load.mockResolvedValue([cloudBook]);
  let capturedSignal: AbortSignal | undefined;
  vi.mocked(openCloudBookOnline).mockImplementation(
    (_book, signal) =>
      new Promise<Book>(() => {
        capturedSignal = signal;
      }),
  );

  render(<LibraryBookSources source='gdrive' {...props()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Back Abort Book' }));
  await screen.findByRole('button', { name: 'Cancel loading' });
  expect(state.acquireBackKeyInterception).toHaveBeenCalled();

  eventDispatcher.dispatchSync('native-key-down', { keyName: 'Back', keyCode: 4 });

  expect(capturedSignal?.aborted).toBe(true);
  state.isAdmin = true;
});
