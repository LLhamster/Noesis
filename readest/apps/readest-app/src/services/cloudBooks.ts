import { DocumentLoader } from '@/libs/document';
import {
  getCloudBooksMemory,
  isCurrentCloudBooksMemory,
  cacheCloudFile,
  withCloudCoverSlot,
} from './cloudBooksMemory';
import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { FileSyncProvider } from '@/services/sync/file/provider';
import { buildGoogleDriveProvider } from '@/services/sync/providers/gdrive/buildGoogleDriveProvider';
import { useSettingsStore } from '@/store/settingsStore';
import { useLibraryStore } from '@/store/libraryStore';
import { buildBookFilePath, ancestorsOf } from '@/services/sync/file/layout';
import { parseRemoteLibraryIndex, stripDeviceLocalFields } from '@/services/sync/file/wire';
import { readCloudImportMetadata } from '@/services/readingAssistant/bookMetadata';
import { createAppLocalStore } from '@/services/sync/file/appLocalStore';
import { partialMD5 } from '@/utils/md5';
import env from '@/services/environment';
import { createCloudReadingSession } from './cloudReadingSession';

export { clearCloudBooksCache } from './cloudBooksMemory';

export interface CloudShelfBook {
  sourceHash: string;
  path: string;
  name: string;
  title: string;
  author: string;
  coverPath?: string;
}

const assertOnline = () => {
  if (navigator.onLine === false) throw new Error('Connect to Google Drive to read cloud books.');
};
const connectedProvider = async () => {
  assertOnline();
  const account = useSettingsStore.getState().settings.googleDrive?.accountLabel;
  if (!account) throw new Error('Connect Google Drive to open the cloud bookshelf.');
  const cache = getCloudBooksMemory(account);
  cache.provider ??= buildGoogleDriveProvider().catch((error: unknown) => {
    cache.provider = null;
    throw error;
  });
  const provider = await cache.provider;
  if (!provider) throw new Error('Connect Google Drive to open the cloud bookshelf.');
  const check = () => {
    assertOnline();
    if (
      !isCurrentCloudBooksMemory(cache) ||
      useSettingsStore.getState().settings.googleDrive?.accountLabel !== account
    ) {
      throw new Error('The Google account changed. Open the cloud bookshelf again.');
    }
  };
  check();
  return { provider, account, check, cache };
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
  const account = useSettingsStore.getState().settings.googleDrive?.accountLabel;
  if (!account || (typeof navigator !== 'undefined' && navigator.onLine === false))
    return undefined;
  const cache = getCloudBooksMemory(account);
  return cache.partialBooks?.length ? cache.partialBooks : cache.books;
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
export const loadCloudBookshelf = async (
  refresh = false,
  onProgress?: (books: CloudShelfBook[]) => void,
): Promise<CloudShelfBook[]> => {
  const { provider, check, cache } = await connectedProvider();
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
    const previous = cache.books ?? [];
    const task = listDriveBookFiles(provider, check, (books) => {
      check();
      cache.partialBooks = mergeShelfBatch(previous, books, false);
      for (const listener of cache.listingListeners) listener(cache.partialBooks);
    }).then((books) => {
      check();
      cache.books = mergeShelfBatch(previous, books, true);
      cache.expires = Date.now() + 120_000;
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

const readCloudBook = async (source: CloudShelfBook) => {
  const { provider, account, check, cache } = await connectedProvider();
  if (!/^\/Readest\/books\/[a-f0-9]{32}\/[^/\\\x00-\x1f]+\.epub$/i.test(source.path))
    throw new Error('Invalid cloud book path.');
  let task = cache.pendingFiles.get(source.path);
  if (!task) {
    task = (async () => {
      const existing = cache.files.get(source.path);
      const head = await provider.head(source.path);
      check();
      if (existing && !head) {
        cache.files.delete(source.path);
        throw new Error('Could not find this book in Google Drive.');
      }
      if (existing && head?.etag && existing.etag === head.etag) {
        cacheCloudFile(cache, source.path, existing);
        return existing.file;
      }
      const bytes = await provider.readBinary(source.path);
      check();
      if (!bytes) throw new Error('Could not find this book in Google Drive.');
      const file = new File([bytes], source.name, { type: 'application/epub+zip' });
      if (head?.etag) cacheCloudFile(cache, source.path, { file, etag: head.etag });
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
  const { provider, cache, check } = await connectedProvider();
  if (cache.covers.has(source.path)) return cache.covers.get(source.path)!;
  let task = cache.pendingCovers.get(source.path);
  if (!task) {
    task = withCloudCoverSlot(async () => {
      check();
      let cover: Blob | null = null;
      const coverPath = source.path.slice(0, source.path.lastIndexOf('/')) + '/cover.png';
      if (source.coverPath === coverPath) {
        const bytes = await provider.readBinary(coverPath);
        check();
        if (bytes) cover = new Blob([bytes], { type: 'image/png' });
      }
      if (!cover) {
        const { file } = await readCloudBook(source);
        const { book } = await new DocumentLoader(file).open();
        try {
          cover = await book.getCover();
        } finally {
          await book.destroy?.();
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

export const openCloudBookOnline = async (source: CloudShelfBook): Promise<Book> => {
  const { file, account, check } = await readCloudBook(source);
  const metadata = await readCloudImportMetadata(file);
  const hash = await partialMD5(file);
  check();
  return createCloudReadingSession({
    file,
    sourceHash: hash,
    cloudPath: source.path,
    account,
    book: {
      hash,
      format: 'EPUB',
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
  await useLibraryStore.getState().updateBooks(env, [book]);
};

export const uploadLocalBookToCloud = async (book: Book): Promise<void> => {
  if (book.format !== 'EPUB') throw new Error('Cloud import currently supports EPUB files only.');
  const { provider, check, cache } = await connectedProvider();
  const appService = await env.getAppService();
  const store = createAppLocalStore({
    appService,
    envConfig: env,
    settings: useSettingsStore.getState().settings,
  });
  const content = await store.loadBookFile(book);
  check();
  if (!content) throw new Error('Local book file not found.');
  const file = new File([content.bytes], 'book.epub');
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
  const path = buildBookFilePath('/', cloudBook);
  if (!(await provider.head(path))) {
    check();
    await provider.ensureDir(ancestorsOf(path));
    check();
    await provider.writeBinary(path, content.bytes, 'application/epub+zip');
  }
  check();
  const cover = await store.loadBookCover(book);
  if (cover) {
    check();
    await provider.writeBinary(
      path.slice(0, path.lastIndexOf('/')) + '/cover.png',
      cover.bytes,
      'image/png',
    );
  }
  check();
  const previous = parseRemoteLibraryIndex(await provider.readText('/Readest/library.json'));
  const books = new Map(
    (Array.isArray(previous?.books) ? previous.books : [])
      .filter((b) => b && typeof b.hash === 'string')
      .map((b) => [b.hash, b]),
  );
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
