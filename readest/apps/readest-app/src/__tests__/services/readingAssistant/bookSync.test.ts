import { beforeEach, expect, it, vi } from 'vitest';
import { syncBooksToBackend } from '@/services/readingAssistant/bookSync';

const state = vi.hoisted(() => ({
  session: {
    serverUrl: 'http://backend.test',
    userId: 1,
    token: 'token',
    username: 'reader',
    expiresAt: '2099-01-01',
  },
  googleAccount: 'reader@example.test',
  list: vi.fn(),
  saveId: vi.fn(),
  provider: vi.fn(),
  readDirectory: vi.fn(),
  library: vi.fn(),
  exists: vi.fn(),
  openFile: vi.fn(),
  metadata: vi.fn(),
  sections: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ settings: { googleDrive: { accountLabel: state.googleAccount } } }),
  },
}));
vi.mock('@/services/environment', () => ({
  isTauriAppPlatform: () => false,
  default: {
    getAppService: async () => ({
      readDirectory: state.readDirectory,
      openFile: state.openFile,
      loadLibraryBooks: state.library,
      exists: state.exists,
    }),
  },
}));
vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () => state.session,
  ReadingAssistantError: class extends Error {
    constructor(
      message: string,
      readonly status?: number,
    ) {
      super(message);
    }
  },
}));
vi.mock('@/services/readingAssistant/library', () => ({
  listReadingAssistantBooks: state.list,
  saveReadingAssistantBookId: state.saveId,
}));
vi.mock('@/services/readingAssistant/bookMetadata', () => ({
  readCloudImportMetadata: state.metadata,
  extractCloudBookSections: state.sections,
}));
vi.mock('@/services/sync/providers/gdrive/buildGoogleDriveProvider', () => ({
  buildGoogleDriveProvider: state.provider,
}));
const hash = 'a'.repeat(32);
const path = `/Readest/books/${hash}/Example.epub`;
const listDrive = vi.fn();
const readBinary = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  state.googleAccount = 'reader@example.test';
  state.library.mockResolvedValue([]);
  state.exists.mockResolvedValue(false);
  localStorage.clear();
  state.session = {
    serverUrl: 'http://backend.test',
    userId: 1,
    token: 'token',
    username: 'reader',
    expiresAt: '2099-01-01',
  };
  state.list.mockResolvedValue({ books: [], hasNext: false });
  state.metadata.mockResolvedValue({ title: 'Example', author: 'Writer' });
  state.sections.mockResolvedValue([{ index: 1, title: 'Chapter', text: 'Book content' }]);
  state.readDirectory.mockResolvedValue([
    { path: 'book.epub', size: 4 },
    { path: 'config.json', size: 40 },
  ]);
  state.openFile.mockImplementation(async () => new File(['epub'], 'book.epub'));
  listDrive.mockImplementation(async (dir: string) =>
    dir === '/Readest/books'
      ? [{ name: hash, isDirectory: true }]
      : [
          { name: 'Example.epub', isDirectory: false },
          { name: 'config.json', isDirectory: false },
        ],
  );
  readBinary.mockResolvedValue(new TextEncoder().encode('epub').buffer);
  state.provider.mockResolvedValue({ list: listDrive, readBinary, readText: async () => null });
  state.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    if (url.endsWith('/prepare')) {
      const { requestId } = JSON.parse(String(init.body)) as { requestId: string };
      return Response.json({ code: 0, data: { status: 'READY', importId: requestId } });
    }
    if (url.endsWith('/complete')) return Response.json({ code: 0, data: { bookId: 3 } });
    if (url.endsWith('/index')) return Response.json({ code: 0, data: { indexReady: true } });
    return Response.json({ id: 3, parseStatus: 'SUCCESS', importDisposition: 'IMPORTED' });
  });
  vi.stubGlobal('fetch', state.fetch);
});

it('registers a Drive EPUB and indexes it without reading configs or writing to Drive', async () => {
  const progress = vi.fn();
  const result = await syncBooksToBackend('gdrive', progress);
  expect(result).toMatchObject({ imported: 1, indexed: 1, skipped: 0, failures: [] });
  expect(readBinary.mock.calls).toEqual([[path]]);
  expect(state.openFile).not.toHaveBeenCalled();
  const completion = state.fetch.mock.calls.find(([url]) => String(url).endsWith('/complete'))!;
  expect(JSON.parse(String(completion[1].body))).toMatchObject({ cloudDrivePath: path });
  expect(progress).toHaveBeenCalledWith({ current: 1, total: 1, name: 'Example.epub' });
});

it('uploads local EPUBs from the selected directory without accessing Google Drive', async () => {
  const result = await syncBooksToBackend('local', vi.fn());
  expect(result).toMatchObject({ imported: 1, indexed: 1, failures: [] });
  expect(state.readDirectory).toHaveBeenCalledWith('', 'Books', ['epub']);
  expect(state.openFile).toHaveBeenCalledTimes(1);
  expect(state.openFile).toHaveBeenCalledWith('book.epub', 'Books');
  expect(state.provider).not.toHaveBeenCalled();
  const upload = state.fetch.mock.calls[0]!;
  expect(upload[0]).toBe('http://backend.test/api/admin/books/import');
  expect(upload[1].body).toBeInstanceOf(FormData);
});

it('reuses another account’s ready shared book without another registration or index', async () => {
  state.list.mockResolvedValue({ books: [{ id: 3, indexReady: true }], hasNext: false });
  state.fetch.mockResolvedValue(Response.json({ code: 0, data: { status: 'EXISTS', bookId: 3 } }));
  expect(await syncBooksToBackend('gdrive', vi.fn())).toMatchObject({
    imported: 0,
    indexed: 0,
    skipped: 1,
  });
  expect(state.fetch).toHaveBeenCalledTimes(1);
  expect(state.sections).not.toHaveBeenCalled();
  expect(state.saveId).toHaveBeenCalledWith(expect.any(String), 3);
});

it('retries a missing index for an existing book after an indexing failure', async () => {
  let failed = false;
  state.fetch.mockImplementation(async (url: string) => {
    if (url.endsWith('/prepare'))
      return Response.json({ code: 0, data: { status: 'EXISTS', bookId: 3 } });
    if (!failed) {
      failed = true;
      return Response.json({ message: 'Index unavailable' }, { status: 503 });
    }
    return Response.json({ code: 0, data: { indexReady: true } });
  });
  expect((await syncBooksToBackend('gdrive', vi.fn())).failures).toHaveLength(1);
  expect(await syncBooksToBackend('gdrive', vi.fn())).toMatchObject({
    imported: 0,
    indexed: 1,
    failures: [],
  });
});

it('reports an unreadable book and continues with the next EPUB', async () => {
  state.readDirectory.mockResolvedValue([{ path: 'bad.epub' }, { path: 'good.epub' }]);
  state.openFile
    .mockRejectedValueOnce(new Error('Unreadable'))
    .mockResolvedValueOnce(new File(['epub'], 'good.epub'));
  expect(await syncBooksToBackend('local', vi.fn())).toMatchObject({
    imported: 1,
    indexed: 1,
    failures: [{ name: 'bad.epub', message: 'Unreadable' }],
  });
});

it('stops before sending requests when cancelled', async () => {
  const controller = new AbortController();
  controller.abort();
  expect(await syncBooksToBackend('gdrive', vi.fn(), controller.signal)).toMatchObject({
    cancelled: true,
  });
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.provider).not.toHaveBeenCalled();
});

it('stops after an account switch instead of completing against a different account', async () => {
  state.fetch.mockImplementation(async () => {
    state.session = { ...state.session, userId: 2 };
    return Response.json({ code: 0, data: { status: 'EXISTS', bookId: 3 } });
  });
  await expect(syncBooksToBackend('gdrive', vi.fn())).rejects.toThrow('The connection changed');
  expect(state.fetch).toHaveBeenCalledTimes(1);
  expect(state.saveId).not.toHaveBeenCalled();
});

it('stops before registering a file if the connected Google account changed', async () => {
  readBinary.mockImplementationOnce(async () => {
    state.googleAccount = 'other@example.test';
    return new TextEncoder().encode('epub').buffer;
  });
  await expect(syncBooksToBackend('gdrive', vi.fn())).rejects.toThrow('The Google account changed');
  expect(state.fetch).not.toHaveBeenCalled();
});

it('stops scanning Drive directories after cancellation', async () => {
  const controller = new AbortController();
  listDrive.mockImplementationOnce(async () => {
    controller.abort();
    return [{ name: hash, isDirectory: true }];
  });
  expect(await syncBooksToBackend('gdrive', vi.fn(), controller.signal)).toMatchObject({
    cancelled: true,
  });
  expect(listDrive).toHaveBeenCalledTimes(1);
  expect(readBinary).not.toHaveBeenCalled();
});

it('resumes the same cloud registration request after completion fails', async () => {
  const ids: string[] = [];
  let completions = 0;
  state.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    if (url.endsWith('/prepare')) {
      const { requestId } = JSON.parse(String(init.body)) as { requestId: string };
      ids.push(requestId);
      return Response.json({ code: 0, data: { status: 'READY', importId: requestId } });
    }
    if (url.endsWith('/complete')) {
      completions += 1;
      return completions === 1
        ? Response.json({ message: 'Retry' }, { status: 503 })
        : Response.json({ code: 0, data: { bookId: 3 } });
    }
    return Response.json({ code: 0, data: { indexReady: true } });
  });
  expect((await syncBooksToBackend('gdrive', vi.fn())).failures).toHaveLength(1);
  expect(await syncBooksToBackend('gdrive', vi.fn())).toMatchObject({
    imported: 1,
    indexed: 1,
    failures: [],
  });
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
});

it('includes explicitly imported local EPUBs kept outside the managed book folder', async () => {
  state.readDirectory.mockResolvedValue([]);
  state.library.mockResolvedValue([
    { hash: 'local', title: 'External', format: 'EPUB', filePath: '/external/External.epub' },
  ]);
  expect(await syncBooksToBackend('local', vi.fn())).toMatchObject({
    imported: 1,
    indexed: 1,
    failures: [],
  });
  expect(state.openFile).toHaveBeenCalledWith('/external/External.epub', 'None');
  expect(state.provider).not.toHaveBeenCalled();
});
