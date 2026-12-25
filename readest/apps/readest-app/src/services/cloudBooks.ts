import { DocumentLoader } from '@/libs/document';
import {
  getCloudBooksMemory,
  isCurrentCloudBooksMemory,
  cacheCloudFile,
  clearCloudBooksCache as clearMemoryCache,
  withCloudCoverSlot,
} from './cloudBooksMemory';
import {
  clearPersistedCloudShelves,
  getCachedCloudBookFile,
  getCachedCloudCover,
  putCachedCloudBookFile,
  putCachedCloudCover,
  readPersistedCloudShelf,
  writePersistedCloudShelf,
} from './cloudBooksCache';
import { getReadingAssistantSession } from '@/services/readingAssistant/client';
import {
  downloadBackendBookFile,
  fetchBackendBookCover,
  listReadingAssistantBooks,
  listRecentReadingAssistantBooks,
  saveReadingAssistantBookId,
  type ListReadingAssistantBooksOptions,
  type RemoteBook,
} from '@/services/readingAssistant/library';
import { getLocalBookFilename, isSameBookTitleAndAuthor } from '@/utils/book';
import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { FileSyncProvider } from '@/services/sync/file/provider';
import { buildGoogleDriveProvider } from '@/services/sync/providers/gdrive/buildGoogleDriveProvider';
import { useSettingsStore } from '@/store/settingsStore';
import { useLibraryStore } from '@/store/libraryStore';
import { buildBookFilePath, ancestorsOf } from '@/services/sync/file/layout';
import { parseRemoteLibraryIndex, stripDeviceLocalFields } from '@/services/sync/file/wire';
import { extractCloudBookCover, readCloudImportMetadata } from '@/services/readingAssistant/bookMetadata';
import { createAppLocalStore } from '@/services/sync/file/appLocalStore';
import { partialMD5 } from '@/utils/md5';
import env from '@/services/environment';
import { createCloudReadingSession } from './cloudReadingSession';

export const clearCloudBooksCache = (): void => {
  clearMemoryCache();
  clearPersistedCloudShelves();
};

export interface CloudShelfBook {
  sourceHash: string;
  path: string;
  name: string;
  title: string;
  author: string;
  coverPath?: string;
  indexReady?: boolean;
  hasProgress?: boolean;
  bookId?: number;
  categoryId?: number | null;
}

const assertOnline = () => {
  if (navigator.onLine === false) throw new Error('Connect to Google Drive to read cloud books.');
};
const connectedProvider = async () => {
  assertOnline();
  const raSession = getReadingAssistantSession();
  const adminMode = raSession?.role === 'ADMIN';
  const account = adminMode
    ? `admin:${raSession.username}`
    : useSettingsStore.getState().settings.googleDrive?.accountLabel;
  if (!account) throw new Error('Connect Google Drive to open the cloud bookshelf.');
  const cache = getCloudBooksMemory(account);
  let provider: FileSyncProvider | null = null;
  if (!adminMode) {
    cache.provider ??= buildGoogleDriveProvider().catch((error: unknown) => {
      cache.provider = null;
      throw error;
    });
    provider = await cache.provider;
    if (!provider) throw new Error('Connect Google Drive to open the cloud bookshelf.');
  }
  const check = () => {
    assertOnline();
    const currentAdmin = getReadingAssistantSession()?.role === 'ADMIN';
    const currentAccount = currentAdmin
      ? `admin:${getReadingAssistantSession()?.username ?? ''}`
      : useSettingsStore.getState().settings.googleDrive?.accountLabel;
    if (!isCurrentCloudBooksMemory(cache) || currentAccount !== account) {
      throw new Error('The account changed. Open the cloud bookshelf again.');
    }
  };
  check();
  return { provider, account, check, cache, adminMode };
};

export const listDriveBookFiles = async (
  provider: FileSyncProvider,
  check: () => void = () => {},
  onProgress?: (books: CloudShelfBook[]) => void,
): Promise<CloudShelfBook[]> => {
  check();
  const [raw, directories] = await Promise.all([
    provider.readText('/Readest/library.json'),
    provider.list('/Readest/books'),
  ]);
  check();
  const index = parseRemoteLibraryIndex(raw);
  const metadata = new Map(
    (Array.isArray(index?.books) ? index.books : [])
      .filter((b) => b && typeof b.hash === 'string')
      .map((b) => [b.hash, b]),
  );
  const folders = directories.filter(
    (entry) => entry.isDirectory && /^[a-f0-9]{32}$/.test(entry.name),
  );
  const discovered: CloudShelfBook[] = [];
  let cursor = 0;
  let stopped = false;
  await Promise.all(
    Array.from({ length: Math.min(4, folders.length) }, async () => {
      while (!stopped && cursor < folders.length) {
        const offset = cursor++;
        const directory = folders[offset]!;
        const path = `/Readest/books/${directory.name}`;
        check();
        const entries = await provider.list(path);
        if (stopped) return;
        check();
        const info = metadata.get(directory.name);
        const coverPath = entries.some((entry) => !entry.isDirectory && entry.name === 'cover.png')
          ? `${path}/cover.png`
          : undefined;
        const batch = entries
          .filter((entry) => !entry.isDirectory && /^[^/\\\x00-\x1f]+\.epub$/i.test(entry.name))
          .map((entry) => ({
            sourceHash: directory.name,
            path: `${path}/${entry.name}`,
            name: entry.name,
            title:
              typeof info?.title === 'string' ? info.title : entry.name.replace(/\.epub$/i, ''),
            author: typeof info?.author === 'string' ? info.author : '',
            ...(coverPath ? { coverPath } : {}),
          }));
        discovered.push(...batch);
        if (batch.length) onProgress?.([...discovered]);
      }
    }),
  ).catch((error: unknown) => {
    stopped = true;
    throw error;
  });
  return discovered;
};

export const getCachedCloudBookshelf = (): CloudShelfBook[] | undefined => {
  const raSession = getReadingAssistantSession();
  const adminMode = raSession?.role === 'ADMIN';
  const account = adminMode
    ? `admin:${raSession.username}`
    : useSettingsStore.getState().settings.googleDrive?.accountLabel;
  if (!account || (typeof navigator !== 'undefined' && navigator.onLine === false))
    return undefined;
  const cache = getCloudBooksMemory(account);
  if (cache.partialBooks?.length) return cache.partialBooks;
  if (cache.books) return cache.books;
  return readPersistedCloudShelf(account);
};
// Keep visible cards in place during a refresh; remove missing books only after completion.
const mergeShelfBatch = (
  previous: CloudShelfBook[],
  incoming: CloudShelfBook[],
  complete: boolean,
) => {
  const remaining = new Map(incoming.map((book) => [book.path, book]));
  const ordered: CloudShelfBook[] = [];
  for (const book of previous) {
    const update = remaining.get(book.path);
    if (update || !complete) ordered.push(update ?? book);
    remaining.delete(book.path);
  }
  return [...ordered, ...remaining.values()];
};
const CLOUD_BOOK_PATH_RE = /^\/Readest\/books\/([a-f0-9]{32})\/([^/\\\x00-\x1f]+\.(epub|pdf))$/i;

export const remoteBookToCloudShelfBook = (item: RemoteBook): CloudShelfBook => {
  const match = item.cloudDrivePath ? CLOUD_BOOK_PATH_RE.exec(item.cloudDrivePath) : null;
  const sourceHash = match ? match[1]! : String(item.id).padStart(32, '0');
  const safeTitle = (item.title || `book-${item.id}`).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
  const name = match ? match[2]! : `${safeTitle}.${item.format || 'epub'}`;
  const path = match ? item.cloudDrivePath! : `/Readest/books/${sourceHash}/${name}`;
  return {
    sourceHash,
    path,
    name,
    title: item.title || name.replace(/\.(epub|pdf)$/i, ''),
    author: item.author || '',
    coverPath: `/Readest/books/${sourceHash}/cover.png`,
    indexReady: item.indexReady,
    ...(item.hasProgress !== undefined ? { hasProgress: item.hasProgress } : {}),
    bookId: item.id,
    ...(item.categoryId !== undefined ? { categoryId: item.categoryId } : {}),
  };
};

export const loadBackendCloudBooksPage = async (
  options: ListReadingAssistantBooksOptions,
): Promise<{ books: CloudShelfBook[]; hasNext: boolean }> => {
  if (!getReadingAssistantSession()) return { books: [], hasNext: false };
  const result = await listReadingAssistantBooks(options);
  return {
    books: result.books.map(remoteBookToCloudShelfBook),
    hasNext: result.hasNext,
  };
};

export const loadBackendRecentCloudBooks = async (limit = 10): Promise<CloudShelfBook[]> => {
  if (!getReadingAssistantSession()) return [];
  const books = await listRecentReadingAssistantBooks(limit);
  return books.map(remoteBookToCloudShelfBook);
};

const listBackendCloudBooks = async (): Promise<CloudShelfBook[]> => {
  if (!getReadingAssistantSession()) return [];
  const books: CloudShelfBook[] = [];
  for (let page = 0; page < 20; page += 1) {
    const result = await listReadingAssistantBooks(page);
    books.push(...result.books.map(remoteBookToCloudShelfBook));
    if (!result.hasNext) break;
  }
  return books;
};

const listLibraryIndexBooks = async (provider: FileSyncProvider): Promise<CloudShelfBook[]> => {
  const raw = await provider.readText('/Readest/library.json');
  const index = parseRemoteLibraryIndex(raw);
  if (!Array.isArray(index?.books) || index.books.length === 0) return [];
  const books: CloudShelfBook[] = [];
  for (const item of index.books) {
    if (!item || typeof item.hash !== 'string' || !/^[a-f0-9]{32}$/.test(item.hash)) continue;
    if (item.deletedAt || item.format !== 'EPUB') continue;
    const filename =
      getLocalBookFilename(item as Book)
        .split('/')
        .pop() || `${item.title || 'book'}.epub`;
    books.push({
      sourceHash: item.hash,
      path: `/Readest/books/${item.hash}/${filename}`,
      name: filename,
      title:
        typeof item.title === 'string' && item.title
          ? item.title
          : filename.replace(/\.epub$/i, ''),
      author: typeof item.author === 'string' ? item.author : '',
      coverPath: `/Readest/books/${item.hash}/cover.png`,
    });
  }
  return books;
};

export const loadCloudBookshelf = async (
  refresh = false,
  onProgress?: (books: CloudShelfBook[]) => void,
): Promise<CloudShelfBook[]> => {
  const { provider, account, check, cache, adminMode } = await connectedProvider();
  if (!cache.listing && !refresh && cache.books && Date.now() < cache.expires) {
    onProgress?.(cache.books);
    return cache.books;
  }
  if (onProgress) cache.listingListeners.add(onProgress);
  try {
    if (cache.listing) {
      if (cache.partialBooks?.length) onProgress?.(cache.partialBooks);
      return await cache.listing;
    }
    cache.partialBooks = undefined;
    cache.covers.clear();
    const previous = cache.books ?? readPersistedCloudShelf(account) ?? [];
    const task = (async () => {
      if (adminMode) {
        const backendBooks = await listBackendCloudBooks();
        check();
        return backendBooks;
      }
      if (!provider) return [];
      if (!refresh) {
        try {
          const indexBooks = await listLibraryIndexBooks(provider);
          check();
          if (indexBooks.length > 0) return indexBooks;
        } catch {
          // Fall back to directory scan when library.json is unavailable.
        }
      }
      const scanned = await listDriveBookFiles(provider, check, (books) => {
        check();
        cache.partialBooks = mergeShelfBatch(previous, books, false);
        for (const listener of cache.listingListeners) listener(cache.partialBooks);
      });
      return scanned;
    })().then((books) => {
      check();
      cache.books = mergeShelfBatch(previous, books, true);
      cache.expires = Date.now() + 120_000;
      writePersistedCloudShelf(account, cache.books);
      return cache.books;
    });
    cache.listing = task;
    try {
      return await task;
    } finally {
      if (cache.listing === task) {
        cache.listing = null;
        cache.partialBooks = undefined;
      }
    }
  } finally {
    if (onProgress) cache.listingListeners.delete(onProgress);
  }
};

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
};

const readCloudBook = async (source: CloudShelfBook, signal?: AbortSignal) => {
  throwIfAborted(signal);
  const { provider, account, check, cache, adminMode } = await connectedProvider();
  if (!CLOUD_BOOK_PATH_RE.test(source.path))
    throw new Error('Invalid cloud book path.');
  if (adminMode && source.bookId) {
    const etag = `backend-${source.bookId}-${source.sourceHash}`;
    const existing = cache.files.get(source.path);
    if (existing && existing.etag === etag) {
      cacheCloudFile(cache, source.path, existing);
      return { file: existing.file, account, check };
    }
    const diskCached = await getCachedCloudBookFile(source.path, etag);
    throwIfAborted(signal);
    check();
    if (diskCached) {
      cacheCloudFile(cache, source.path, { file: diskCached, etag });
      return { file: diskCached, account, check };
    }
    const format = source.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'epub';
    const file = await downloadBackendBookFile(source.bookId, source.name, format, signal);
    throwIfAborted(signal);
    check();
    cacheCloudFile(cache, source.path, { file, etag });
    void putCachedCloudBookFile(source.path, file, etag);
    return { file, account, check };
  }
  if (!provider) throw new Error('Connect Google Drive to open the cloud bookshelf.');
  let task = cache.pendingFiles.get(source.path);
  if (!task) {
    task = (async () => {
      let targetPath = source.path;
      let targetName = source.name;
      let head = await provider.head(targetPath);
      check();
      if (!head && /^[a-f0-9]{32}$/.test(source.sourceHash)) {
        const dir = `/Readest/books/${source.sourceHash}`;
        const entries = await provider.list(dir);
        check();
        const epub = entries.find(
          (entry) => !entry.isDirectory && /^[^/\\\x00-\x1f]+\.epub$/i.test(entry.name),
        );
        if (epub) {
          targetPath = `${dir}/${epub.name}`;
          targetName = epub.name;
          head = await provider.head(targetPath);
          check();
        }
      }
      const existing = cache.files.get(targetPath);
      if (existing && !head) {
        cache.files.delete(targetPath);
        throw new Error('Could not find this book in Google Drive.');
      }
      if (existing && head?.etag && existing.etag === head.etag) {
        cacheCloudFile(cache, targetPath, existing);
        return existing.file;
      }
      if (head?.etag) {
        const diskCached = await getCachedCloudBookFile(targetPath, head.etag);
        check();
        if (diskCached) {
          cacheCloudFile(cache, targetPath, { file: diskCached, etag: head.etag });
          return diskCached;
        }
      }
      const bytes = await provider.readBinary(targetPath);
      check();
      if (!bytes) throw new Error('Could not find this book in Google Drive.');
      const file = new File([bytes], targetName, { type: 'application/epub+zip' });
      if (head?.etag) {
        cacheCloudFile(cache, targetPath, { file, etag: head.etag });
        void putCachedCloudBookFile(targetPath, file, head.etag);
      }
      return file;
    })();
    cache.pendingFiles.set(source.path, task);
  }
  try {
    const file = await task;
    check();
    return { file, account, check };
  } finally {
    if (cache.pendingFiles.get(source.path) === task) cache.pendingFiles.delete(source.path);
  }
};

export const loadCloudBookCover = async (source: CloudShelfBook): Promise<Blob | null> => {
  const { provider, cache, check, adminMode } = await connectedProvider();
  if (cache.covers.has(source.path)) return cache.covers.get(source.path)!;
  let task = cache.pendingCovers.get(source.path);
  if (!task) {
    task = withCloudCoverSlot(async () => {
      check();
      let cover = await getCachedCloudCover(source.sourceHash);
      check();
      if (!cover && adminMode && source.bookId) {
        cover = await fetchBackendBookCover(source.bookId).catch(() => null);
        check();
        if (cover) {
          void putCachedCloudCover(source.sourceHash, cover);
        }
      } else if (!cover && provider) {
        const coverPath = source.path.slice(0, source.path.lastIndexOf('/')) + '/cover.png';
        if (source.coverPath === coverPath) {
          const bytes = await provider.readBinary(coverPath).catch(() => null);
          check();
          if (bytes) {
            cover = new Blob([bytes], { type: 'image/png' });
            void putCachedCloudCover(source.sourceHash, cover);
          }
        }
      }
      check();
      cache.covers.set(source.path, cover);
      // Covers are small, but the cache must remain bounded for large libraries.
      let size = [...cache.covers.values()].reduce((sum, blob) => sum + (blob?.size ?? 0), 0);
      for (const [key, blob] of cache.covers) {
        if (size <= 16 * 1024 * 1024 && cache.covers.size <= 200) break;
        cache.covers.delete(key);
        size -= blob?.size ?? 0;
      }
      return cover;
    });
    cache.pendingCovers.set(source.path, task);
  }
  try {
    return await task;
  } finally {
    if (cache.pendingCovers.get(source.path) === task) cache.pendingCovers.delete(source.path);
  }
};

const hasPdfMagicHeader = async (file: File): Promise<boolean> => {
  if (file.size < 5) return false;
  const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  return (
    header[0] === 0x25 &&
    header[1] === 0x50 &&
    header[2] === 0x44 &&
    header[3] === 0x46 &&
    header[4] === 0x2d
  );
};

export const openCloudBookOnline = async (
  source: CloudShelfBook,
  signal?: AbortSignal,
): Promise<Book> => {
  throwIfAborted(signal);
  const { file, account, check } = await readCloudBook(source, signal);
  throwIfAborted(signal);
  let isPdf =
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf') ||
    (await hasPdfMagicHeader(file));
  let metadata: { title?: string; author?: string } = {};
  if (!isPdf) {
    try {
      metadata = await readCloudImportMetadata(file);
    } catch {
      isPdf = await hasPdfMagicHeader(file);
      metadata = {};
    }
  }
  throwIfAborted(signal);
  const hash = await partialMD5(file);
  throwIfAborted(signal);
  check();
  if (typeof source.bookId === 'number') {
    saveReadingAssistantBookId(hash, source.bookId);
  }
  void getCachedCloudCover(source.sourceHash).then(async (existing) => {
    if (existing) return;
    try {
      const { book } = await new DocumentLoader(file).open();
      try {
        const cover = await book.getCover();
        if (cover) await putCachedCloudCover(source.sourceHash, cover);
      } finally {
        await book.destroy?.();
      }
    } catch {
      // Cover extraction is best-effort and must not affect reading.
    }
  });
  return createCloudReadingSession({
    file,
    sourceHash: hash,
    cloudPath: source.path,
    account,
    book: {
      hash,
      format: isPdf ? 'PDF' : 'EPUB',
      title: metadata.title || source.title,
      sourceTitle: metadata.title || source.title,
      author: metadata.author || source.author,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  });
};

export const downloadCloudBookToLocal = async (source: CloudShelfBook): Promise<void> => {
  const { file, check } = await readCloudBook(source);
  const service = await env.getAppService();
  const state = useLibraryStore.getState();
  const library = state.libraryLoaded ? state.library : await service.loadLibraryBooks();
  check();
  const book = await service.importBook(file, [...library]);
  if (!book) throw new Error('Could not import this book.');
  if (typeof source.bookId === 'number') {
    saveReadingAssistantBookId(book.hash, source.bookId);
  }
  await useLibraryStore.getState().updateBooks(env, [book]);
};

export const uploadLocalBookToCloud = async (book: Book): Promise<void> => {
  if (book.format !== 'EPUB') throw new Error('Cloud import currently supports EPUB files only.');
  const { provider, check, cache } = await connectedProvider();
  if (!provider) throw new Error('Connect Google Drive to upload to cloud.');
  const appService = await env.getAppService();
  const store = createAppLocalStore({
    appService,
    envConfig: env,
    settings: useSettingsStore.getState().settings,
  });
  const content = await store.loadBookFile(book);
  check();
  if (!content) throw new Error('Local book file not found.');
  const file = new File([content.bytes], 'book.epub', { type: 'application/epub+zip' });
  const hash = await partialMD5(file);
  const cloudBook: Book = {
    hash,
    format: book.format,
    title: book.title,
    sourceTitle: book.sourceTitle,
    author: book.author,
    createdAt: book.createdAt,
    updatedAt: Date.now(),
  };
  const previous = parseRemoteLibraryIndex(await provider.readText('/Readest/library.json'));
  check();
  const books = new Map(
    (Array.isArray(previous?.books) ? previous.books : [])
      .filter((b) => b && typeof b.hash === 'string')
      .map((b) => [b.hash, b]),
  );
  const duplicate = [...books.values()].find(
    (item) => !item.deletedAt && item.hash !== hash && isSameBookTitleAndAuthor(item, cloudBook),
  );
  if (duplicate) {
    cache.expires = 0;
    return;
  }
  const path = buildBookFilePath('/', cloudBook);
  if (!(await provider.head(path))) {
    check();
    await provider.ensureDir(ancestorsOf(path));
    check();
    await provider.writeBinary(path, content.bytes, 'application/epub+zip');
  }
  check();
  const cover = await store.loadBookCover(book);
  const coverBytes = cover?.bytes ?? (await extractCloudBookCover(file));
  if (coverBytes) {
    check();
    await provider.writeBinary(
      path.slice(0, path.lastIndexOf('/')) + '/cover.png',
      coverBytes,
      'image/png',
    );
    void putCachedCloudCover(hash, new Blob([coverBytes], { type: 'image/png' }));
  }
  check();
  books.set(hash, cloudBook);
  const metadata = [...books.values()].map((item) => {
    const copy = stripDeviceLocalFields(item);
    delete copy.progress;
    delete copy.readingStatus;
    delete copy.readingStatusUpdatedAt;
    return copy;
  });
  check();
  await provider.writeText(
    '/Readest/library.json',
    JSON.stringify({
      schemaVersion: 1,
      books: metadata,
      updatedAt: Date.now(),
      uploadedHashes: [...new Set([...(previous?.uploadedHashes ?? []), hash])],
    }),
  );
  check();
  cache.expires = 0;
};

export const localShelfBooks = async (service: AppService, library: Book[]): Promise<Book[]> => {
  const result: Book[] = [];
  for (let start = 0; start < library.length; start += 16) {
    const chunk = library.slice(start, start + 16).filter((book) => !book.deletedAt);
    const available = await Promise.all(
      chunk.map(async (book) => {
        try {
          return (await service.getBookFileSize(book)) !== null;
        } catch {
          return false;
        }
      }),
    );
    result.push(...chunk.filter((_, index) => available[index]));
  }
  return result;
};
