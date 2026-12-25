import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('@/utils/supabase', () => ({ supabase: {} }));
import type { Book } from '@/types/book';
import {
  getCachedCloudBookshelf,
  loadCloudBookshelf,
  openCloudBookOnline,
  downloadCloudBookToLocal,
  uploadLocalBookToCloud,
  localShelfBooks,
  clearCloudBooksCache,
  loadCloudBookCover,
} from '@/services/cloudBooks';
import { getCloudBooksMemory, isCurrentCloudBooksMemory } from '@/services/cloudBooksMemory';
import {
  getCloudReadingSession,
  invalidateCloudReadingSessions,
  readCloudReadingFile,
} from '@/services/cloudReadingSession';

const state = vi.hoisted(() => ({
  account: 'reader@example.test',
  list: vi.fn(),
  readBinary: vi.fn(),
  readText: vi.fn(),
  head: vi.fn(),
  writeBinary: vi.fn(),
  writeText: vi.fn(),
  ensureDir: vi.fn(),
  importBook: vi.fn(),
  updateBooks: vi.fn(),
  loadFile: vi.fn(),
  extractCover: vi.fn(),
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ settings: { googleDrive: { accountLabel: state.account } } }),
  },
}));
vi.mock('@/store/libraryStore', () => ({
  useLibraryStore: {
    getState: () => ({ libraryLoaded: true, library: [], updateBooks: state.updateBooks }),
  },
}));
vi.mock('@/services/environment', () => ({
  default: { getAppService: async () => ({ importBook: state.importBook }) },
}));
vi.mock('@/services/sync/providers/gdrive/buildGoogleDriveProvider', () => ({
  buildGoogleDriveProvider: async () => state,
}));
vi.mock('@/services/sync/file/appLocalStore', () => ({
  createAppLocalStore: () => ({ loadBookFile: state.loadFile, loadBookCover: async () => null }),
}));
vi.mock('@/services/readingAssistant/bookMetadata', () => ({
  readCloudImportMetadata: async () => ({ title: 'Cloud title', author: 'Writer' }),
  extractCloudBookCover: state.extractCover,
}));
const hash = 'a'.repeat(32);
const source = {
  sourceHash: hash,
  path: `/Readest/books/${hash}/Cloud.epub`,
  name: 'Cloud.epub',
  title: 'Cloud',
  author: '',
};
const book: Book = {
  hash,
  format: 'EPUB',
  title: 'Local',
  author: 'Writer',
  createdAt: 1,
  updatedAt: 1,
  progress: [3, 10],
};

beforeEach(() => {
  vi.clearAllMocks();
  invalidateCloudReadingSessions();
  clearCloudBooksCache();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  state.account = 'reader@example.test';
  state.list.mockImplementation(async (path: string) =>
    path === '/Readest/books'
      ? [{ name: hash, isDirectory: true }]
      : [
          { name: 'Cloud.epub', isDirectory: false },
          { name: 'config.json', isDirectory: false },
        ],
  );
  state.readText.mockResolvedValue(null);
  state.readBinary.mockResolvedValue(new TextEncoder().encode('epub').buffer);
  state.head.mockResolvedValue(null);
  state.importBook.mockResolvedValue(book);
  state.loadFile.mockResolvedValue({ bytes: new TextEncoder().encode('epub').buffer, size: 4 });
  state.extractCover.mockResolvedValue(null);
});
afterEach(() => {
  invalidateCloudReadingSessions();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

it('lists cloud files without copying files or registering local books', async () => {
  expect(await loadCloudBookshelf()).toEqual([source]);
  expect(state.readBinary).not.toHaveBeenCalled();
  expect(state.importBook).not.toHaveBeenCalled();
  expect(state.updateBooks).not.toHaveBeenCalled();
});
it('reads online into a separate memory session without local persistence', async () => {
  const cloud = await openCloudBookOnline(source);
  expect(cloud.hash).toMatch(/^gdrive_/);
  expect(getCloudReadingSession(cloud.hash)?.book.title).toBe('Cloud title');
  expect(readCloudReadingFile(cloud.hash).name).toBe('Cloud.epub');
  expect(state.importBook).not.toHaveBeenCalled();
  expect(state.updateBooks).not.toHaveBeenCalled();
  expect(state.writeBinary).not.toHaveBeenCalled();
  invalidateCloudReadingSessions();
  expect(() => readCloudReadingFile(cloud.hash)).toThrow('Connect to Google Drive');
});
it('denies cloud content offline or without an authorized Google account', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  await expect(openCloudBookOnline(source)).rejects.toThrow('Connect to Google Drive');
  expect(state.readBinary).not.toHaveBeenCalled();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  state.account = '';
  await expect(loadCloudBookshelf()).rejects.toThrow('Connect Google Drive');
});
it('persists a local copy only for an explicit download', async () => {
  await downloadCloudBookToLocal(source);
  expect(state.importBook).toHaveBeenCalledWith(expect.any(File), []);
  expect(state.updateBooks).toHaveBeenCalledWith(expect.anything(), [book]);
  expect(state.writeBinary).not.toHaveBeenCalled();
  expect(state.writeText).not.toHaveBeenCalled();
});
it('uploads only on request and leaves the local shelf unchanged', async () => {
  await uploadLocalBookToCloud(book);
  expect(state.writeBinary).toHaveBeenCalledTimes(1);
  const payload = JSON.parse(state.writeText.mock.calls[0]![1]) as { books: Book[] };
  expect(payload.books[0]?.title).toBe('Local');
  expect(payload.books[0]?.progress).toBeUndefined();
  expect(state.importBook).not.toHaveBeenCalled();
  expect(state.updateBooks).not.toHaveBeenCalled();
});
it('extracts and uploads cover.png from EPUB when local cover file is missing', async () => {
  const coverBytes = new TextEncoder().encode('png').buffer;
  state.extractCover.mockResolvedValueOnce(coverBytes);
  await uploadLocalBookToCloud(book);
  expect(state.writeBinary).toHaveBeenCalledTimes(2);
  expect(state.writeBinary).toHaveBeenLastCalledWith(
    expect.stringMatching(/\/cover\.png$/),
    coverBytes,
    'image/png',
  );
});
it('filters metadata-only and deleted records out of the local shelf', async () => {
  const offline = { ...book, hash: 'missing' };
  const deleted = { ...book, hash: 'deleted', deletedAt: 1 };
  const service = { getBookFileSize: vi.fn(async (item: Book) => (item.hash === hash ? 4 : null)) };
  expect(await localShelfBooks(service as never, [book, offline, deleted])).toEqual([book]);
  expect(service.getBookFileSize).toHaveBeenCalledTimes(2);
});

it('does not classify a readable remote URL as a local file', async () => {
  const service = { isBookAvailable: async () => true, getBookFileSize: async () => null };
  expect(
    await localShelfBooks(service as never, [{ ...book, url: 'https://remote.test/book.epub' }]),
  ).toEqual([]);
});

it('reuses a shelf listing and coalesces concurrent loads until explicitly refreshed', async () => {
  await Promise.all([loadCloudBookshelf(), loadCloudBookshelf()]);
  await loadCloudBookshelf();
  expect(state.list).toHaveBeenCalledTimes(2);
  await loadCloudBookshelf(true);
  expect(state.list).toHaveBeenCalledTimes(4);
});
it('reuses an in-memory EPUB only after checking the current remote version', async () => {
  state.head.mockResolvedValue({ etag: 'version-one' });
  await openCloudBookOnline(source);
  await openCloudBookOnline(source);
  expect(state.readBinary).toHaveBeenCalledTimes(1);
  state.head.mockResolvedValue({ etag: 'version-two' });
  await openCloudBookOnline(source);
  expect(state.readBinary).toHaveBeenCalledTimes(2);
});
it('does not return cached files after disconnect or deletion', async () => {
  state.head.mockResolvedValue({ etag: 'one' });
  await openCloudBookOnline(source);
  state.head.mockResolvedValue(null);
  await expect(openCloudBookOnline(source)).rejects.toThrow('Could not find');
  state.account = '';
  await expect(loadCloudBookshelf()).rejects.toThrow('Connect Google Drive');
});
it('loads a separate cloud cover without fetching the entire EPUB', async () => {
  const cover = await loadCloudBookCover({
    ...source,
    coverPath: `/Readest/books/${hash}/cover.png`,
  });
  expect(cover).toBeInstanceOf(Blob);
  expect(state.readBinary).toHaveBeenCalledWith(`/Readest/books/${hash}/cover.png`);
  expect(state.readBinary).not.toHaveBeenCalledWith(source.path);
});

it('separates cached listings across Google accounts and clears them offline', async () => {
  await loadCloudBookshelf();
  state.account = 'other@example.test';
  await loadCloudBookshelf();
  expect(state.list).toHaveBeenCalledTimes(4);
  window.dispatchEvent(new Event('offline'));
  await loadCloudBookshelf();
  expect(state.list).toHaveBeenCalledTimes(6);
});
it('coalesces concurrent requests for the same EPUB', async () => {
  state.head.mockResolvedValue({ etag: 'one' });
  await Promise.all([openCloudBookOnline(source), openCloudBookOnline(source)]);
  expect(state.readBinary).toHaveBeenCalledTimes(1);
});
it('scans up to four cloud directories concurrently instead of serially', async () => {
  const pending: (() => void)[] = [];
  let active = 0;
  let maximum = 0;
  state.list.mockImplementation(async (path: string) => {
    if (path === '/Readest/books')
      return Array.from({ length: 5 }, (_, i) => ({
        name: String(i).repeat(32),
        isDirectory: true,
      }));
    active++;
    maximum = Math.max(maximum, active);
    await new Promise<void>((resolve) => pending.push(resolve));
    active--;
    return [{ name: 'Cloud.epub', isDirectory: false }];
  });
  const loading = loadCloudBookshelf();
  await vi.waitFor(() => expect(pending.length).toBe(4));
  pending.splice(0).forEach((resolve) => resolve());
  await vi.waitFor(() => expect(pending.length).toBe(1));
  pending.splice(0).forEach((resolve) => resolve());
  expect(await loading).toHaveLength(5);
  expect(maximum).toBe(4);
});

it('publishes discovered books before a slow directory finishes and keeps their order', async () => {
  let finishSlow: (() => void) | undefined;
  const slow = new Promise<void>((resolve) => {
    finishSlow = resolve;
  });
  const slowHash = 'b'.repeat(32);
  state.list.mockImplementation(async (path: string) => {
    if (path === '/Readest/books')
      return [
        { name: slowHash, isDirectory: true },
        { name: hash, isDirectory: true },
      ];
    if (path.includes(slowHash)) await slow;
    return [{ name: path.includes(slowHash) ? 'Slow.epub' : 'Cloud.epub', isDirectory: false }];
  });
  const progress = vi.fn();
  let complete = false;
  const loading = loadCloudBookshelf(false, progress).then((books) => {
    complete = true;
    return books;
  });
  await vi.waitFor(() => expect(progress).toHaveBeenCalledWith([source]));
  expect(complete).toBe(false);
  const second = vi.fn();
  const joined = loadCloudBookshelf(false, second);
  await vi.waitFor(() => expect(second).toHaveBeenCalledWith([source]));
  finishSlow?.();
  const books = await loading;
  expect(books.map((book) => book.name)).toEqual(['Cloud.epub', 'Slow.epub']);
  expect(await joined).toEqual(books);
  expect(state.list).toHaveBeenCalledTimes(3);
});

it('does not cache an incomplete failed scan as a finished bookshelf', async () => {
  const pending: (() => void)[] = [];
  const other = 'b'.repeat(32);
  state.list.mockImplementation(async (path: string) => {
    if (path === '/Readest/books')
      return [
        { name: hash, isDirectory: true },
        { name: other, isDirectory: true },
      ];
    if (path.includes(other)) {
      await new Promise<void>((resolve) => pending.push(resolve));
      throw new Error('Network interrupted');
    }
    return [{ name: 'Cloud.epub', isDirectory: false }];
  });
  const progress = vi.fn();
  const loading = loadCloudBookshelf(false, progress);
  const failed = expect(loading).rejects.toThrow('Network interrupted');
  await vi.waitFor(() => expect(progress).toHaveBeenCalledWith([source]));
  pending[0]?.();
  await failed;
  state.list.mockImplementation(async (path: string) =>
    path === '/Readest/books'
      ? [{ name: hash, isDirectory: true }]
      : [{ name: 'Cloud.epub', isDirectory: false }],
  );
  expect(await loadCloudBookshelf()).toEqual([source]);
  expect(state.list).toHaveBeenCalledTimes(5);
});

it('keeps cached cards during refresh and removes missing books only after completion', async () => {
  const otherHash = 'b'.repeat(32);
  state.list.mockImplementation(async (path: string) =>
    path === '/Readest/books'
      ? [
          { name: hash, isDirectory: true },
          { name: otherHash, isDirectory: true },
        ]
      : [{ name: 'Cloud.epub', isDirectory: false }],
  );
  const initial = await loadCloudBookshelf();
  expect(initial).toHaveLength(2);
  let finish: (() => void) | undefined;
  state.list.mockImplementation(async (path: string) => {
    if (path === '/Readest/books')
      return [
        { name: otherHash, isDirectory: true },
        { name: hash, isDirectory: true },
      ];
    if (path.includes(hash)) {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return [];
    }
    return [{ name: 'Cloud.epub', isDirectory: false }];
  });
  const progress = vi.fn();
  const refreshing = loadCloudBookshelf(true, progress);
  await vi.waitFor(() => expect(progress).toHaveBeenCalledWith(initial));
  finish?.();
  const complete = await refreshing;
  expect(complete).toHaveLength(1);
  expect(complete[0]?.sourceHash).toBe(otherHash);
});

it('loads cloud shelf from a single library.json request without scanning subdirectories', async () => {
  state.readText.mockResolvedValue(
    JSON.stringify({
      schemaVersion: 1,
      books: [{ hash, format: 'EPUB', title: 'Fast Title', author: 'Fast Author' }],
    }),
  );
  const result = await loadCloudBookshelf();
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({
    sourceHash: hash,
    title: 'Fast Title',
    author: 'Fast Author',
    coverPath: `/Readest/books/${hash}/cover.png`,
  });
  expect(state.list).not.toHaveBeenCalled();
});

it('does not download the full EPUB when cover.png is missing', async () => {
  state.readBinary.mockResolvedValueOnce(null);
  expect(await loadCloudBookCover({ ...source, coverPath: undefined })).toBeNull();
  expect(state.readBinary).not.toHaveBeenCalled();
});

it('skips uploading to Google Drive when a book with the same title and author already exists', async () => {
  const existingHash = 'c'.repeat(32);
  state.readText.mockResolvedValueOnce(
    JSON.stringify({
      schemaVersion: 1,
      books: [{ hash: existingHash, format: 'PDF', title: 'Local', author: 'Writer' }],
    }),
  );
  await uploadLocalBookToCloud(book);
  expect(state.writeBinary).not.toHaveBeenCalled();
  expect(state.writeText).not.toHaveBeenCalled();
});

it('does not clobber admin cloudBooksMemory when getCachedCloudBookshelf runs while googleDrive accountLabel is set', () => {
  localStorage.setItem(
    'readest-reading-assistant-session',
    JSON.stringify({
      serverUrl: 'http://localhost:8090',
      token: 'tok',
      userId: 4,
      username: 'admin',
      role: 'ADMIN',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    }),
  );
  try {
    const adminCache = getCloudBooksMemory('admin:admin');
    getCachedCloudBookshelf();
    expect(isCurrentCloudBooksMemory(adminCache)).toBe(true);
  } finally {
    localStorage.removeItem('readest-reading-assistant-session');
  }
});
