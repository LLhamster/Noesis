import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LibraryBookSources from '@/app/library/components/LibraryBookSources';
import type { Book } from '@/types/book';
import { syncBooksToBackend } from '@/services/readingAssistant/bookSync';
import { openCloudBookOnline, downloadCloudBookToLocal } from '@/services/cloudBooks';

const state = vi.hoisted(() => ({
  account: 'reader@example.test',
  navigate: vi.fn(),
  load: vi.fn(),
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
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  state.load.mockResolvedValue([cloud]);
  vi.mocked(openCloudBookOnline).mockResolvedValue({ ...local, hash: 'gdrive_a' });
  vi.mocked(syncBooksToBackend).mockResolvedValue({
    imported: 1,
    indexed: 1,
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
