import { getReadingFileHash } from '@/services/cloudReadingSession';
import env from '@/services/environment';
import { buildGoogleDriveProvider } from '@/services/sync/providers/gdrive/buildGoogleDriveProvider';
import { ancestorsOf, buildBookFilePath } from '@/services/sync/file/layout';
import type { FileSyncProvider } from '@/services/sync/file/provider';
import { partialMD5 } from '@/utils/md5';
import { eventDispatcher } from '@/utils/event';
import { extractCloudBookCover, extractCloudBookSections, readCloudImportMetadata } from './bookMetadata';
import {
  fetchWithReadingAssistantAuth,
  getReadingAssistantSession,
  ReadingAssistantError,
} from './client';

export type BookStorageTarget = 'local' | 'gdrive';

export interface RemoteBook {
  id: number;
  title: string;
  author: string | null;
  format: 'epub' | 'pdf';
  cloudDrivePath?: string;
  indexReady?: boolean;
  hasProgress?: boolean;
  categoryId?: number | null;
}

export interface RemoteCategory {
  id: number;
  name: string;
  icon: string;
  sortOrder: number;
  systemDefault: boolean;
  bookCount: number;
}

export interface ClassifyOtherResult {
  totalCandidates: number;
  classifiedCount: number;
  movedCount: number;
  failedCount: number;
}

export interface ListReadingAssistantBooksOptions {
  page?: number;
  pageSize?: number;
  categoryId?: number;
  query?: string;
  sortBy?: 'updatedAt' | 'title';
  order?: 'asc' | 'desc';
}

export interface RemoteBookPage {
  books: RemoteBook[];
  hasNext: boolean;
}

const BOOK_MAP_KEY = 'readest-reading-assistant-books';
const STORAGE_TARGET_KEY = 'readest-reading-assistant-storage-target';

export const getReadingAssistantStorageTarget = (): BookStorageTarget => {
  try {
    const raw = localStorage.getItem(STORAGE_TARGET_KEY);
    return raw === 'gdrive' ? 'gdrive' : 'local';
  } catch {
    return 'local';
  }
};

export const setReadingAssistantStorageTarget = (target: BookStorageTarget): void => {
  try {
    localStorage.setItem(STORAGE_TARGET_KEY, target);
  } catch {
    // Ignore storage write errors in restricted web views.
  }
};

export const saveReadingAssistantBookId = (hash: string, bookId: number): void => {
  const session = getReadingAssistantSession();
  if (!session || !hash) return;
  hash = getReadingFileHash(hash);
  try {
    const raw = localStorage.getItem(BOOK_MAP_KEY);
    const current: unknown = raw ? JSON.parse(raw) : {};
    const map = isRecord(current) ? current : {};
    localStorage.setItem(
      BOOK_MAP_KEY,
      JSON.stringify({
        ...map,
        [hash]: { id: bookId, serverUrl: session.serverUrl, userId: session.userId },
      }),
    );
  } catch {
    // Ignore storage write errors in restricted web views.
  }
};

export const rememberReadingAssistantBook = async (book: RemoteBook, file: File): Promise<void> => {
  const hash = await partialMD5(file);
  saveReadingAssistantBookId(hash, book.id);
};

export const getReadingAssistantBookId = (hash: string): number | null => {
  const session = getReadingAssistantSession();
  if (!session) return null;
  hash = getReadingFileHash(hash);
  try {
    const raw = localStorage.getItem(BOOK_MAP_KEY);
    const map: unknown = raw ? JSON.parse(raw) : null;
    const mapped = isRecord(map) ? map[hash] : null;
    return isRecord(mapped) &&
      mapped['serverUrl'] === session.serverUrl &&
      mapped['userId'] === session.userId &&
      typeof mapped['id'] === 'number'
      ? mapped['id']
      : null;
  } catch {
    return null;
  }
};

const normalizeBookMeta = (value: string | null | undefined): string =>
  (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export const resolveReadingAssistantBookId = async (
  hash: string,
  title?: string | null,
  author?: string | null,
): Promise<number | null> => {
  const existing = getReadingAssistantBookId(hash);
  if (existing !== null) return existing;
  if (!getReadingAssistantSession()) return null;
  const targetTitle = normalizeBookMeta(title);
  if (!targetTitle) return null;
  const targetAuthor = normalizeBookMeta(author);

  const findMatch = (books: RemoteBook[]) =>
    books.find(
      (item) =>
        normalizeBookMeta(item.title) === targetTitle &&
        (!targetAuthor || !item.author || normalizeBookMeta(item.author) === targetAuthor),
    ) ?? books.find((item) => normalizeBookMeta(item.title) === targetTitle);

  const rawTitle = (title ?? '').trim();
  if (rawTitle) {
    try {
      const queried = await listReadingAssistantBooks({
        page: 0,
        pageSize: 50,
        query: rawTitle,
      });
      const match = findMatch(queried.books);
      if (match) {
        saveReadingAssistantBookId(hash, match.id);
        return match.id;
      }
    } catch {
      // Fall back to paginated listing if query search fails.
    }
  }

  for (let page = 0; page < 5; page += 1) {
    const result = await listReadingAssistantBooks(page);
    const match = findMatch(result.books);
    if (match) {
      saveReadingAssistantBookId(hash, match.id);
      return match.id;
    }
    if (!result.hasNext) break;
  }
  return null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const request = async (
  path: string,
  body?: object,
  signal?: AbortSignal,
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
): Promise<Response> => {
  const resolvedMethod = method ?? (body ? 'POST' : 'GET');
  const response = await fetchWithReadingAssistantAuth(path, {
    method: resolvedMethod,
    body: body ? JSON.stringify(body) : undefined,
    signal,
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!response.ok)
    throw new ReadingAssistantError('Could not load the remote book', response.status);
  return response;
};

const parseRemoteBook = (book: unknown): RemoteBook => {
  if (
    !isRecord(book) ||
    typeof book['id'] !== 'number' ||
    typeof book['title'] !== 'string' ||
    (book['author'] !== null && typeof book['author'] !== 'string') ||
    (book['format'] !== 'epub' && book['format'] !== 'pdf')
  ) {
    throw new ReadingAssistantError('The server returned an invalid book list');
  }
  return {
    id: book['id'],
    title: book['title'],
    author: book['author'],
    format: book['format'],
    indexReady: book['indexReady'] === true,
    ...(typeof book['hasProgress'] === 'boolean' ? { hasProgress: book['hasProgress'] } : {}),
    ...(typeof book['cloudDrivePath'] === 'string'
      ? { cloudDrivePath: book['cloudDrivePath'] }
      : {}),
    ...(typeof book['categoryId'] === 'number'
      ? { categoryId: book['categoryId'] }
      : book['categoryId'] === null
        ? { categoryId: null }
        : {}),
  };
};

const parseRemoteCategory = (item: unknown): RemoteCategory => {
  if (
    !isRecord(item) ||
    typeof item['id'] !== 'number' ||
    typeof item['name'] !== 'string' ||
    typeof item['icon'] !== 'string'
  ) {
    throw new ReadingAssistantError('The server returned an invalid category list');
  }
  return {
    id: item['id'],
    name: item['name'],
    icon: item['icon'],
    sortOrder: typeof item['sortOrder'] === 'number' ? item['sortOrder'] : 100,
    systemDefault: item['systemDefault'] === true,
    bookCount: typeof item['bookCount'] === 'number' ? item['bookCount'] : 0,
  };
};

export const listReadingAssistantBooks = async (
  pageOrOptions: number | ListReadingAssistantBooksOptions,
): Promise<RemoteBookPage> => {
  const options: ListReadingAssistantBooksOptions =
    typeof pageOrOptions === 'number' ? { page: pageOrOptions } : pageOrOptions;
  const params = new URLSearchParams();
  params.set('page', String(options.page ?? 0));
  if (options.pageSize !== undefined) params.set('pageSize', String(options.pageSize));
  if (options.categoryId !== undefined) params.set('categoryId', String(options.categoryId));
  if (options.query && options.query.trim()) params.set('query', options.query.trim());
  if (options.sortBy) params.set('sortBy', options.sortBy);
  if (options.order) params.set('order', options.order);

  const response = await request(`/api/client/books?${params.toString()}`);
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || envelope['code'] !== 0 || !isRecord(envelope['data'])) {
    throw new ReadingAssistantError('The server returned an invalid book list');
  }
  const data = envelope['data'];
  if (!Array.isArray(data['books']) || typeof data['hasNext'] !== 'boolean') {
    throw new ReadingAssistantError('The server returned an invalid book list');
  }
  return {
    books: data['books'].map(parseRemoteBook),
    hasNext: data['hasNext'],
  };
};

export const listRecentReadingAssistantBooks = async (limit = 10): Promise<RemoteBook[]> => {
  const response = await request(`/api/client/books/recent?limit=${limit}`);
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || envelope['code'] !== 0 || !isRecord(envelope['data'])) {
    throw new ReadingAssistantError('The server returned an invalid book list');
  }
  const books = envelope['data']['books'];
  if (!Array.isArray(books)) {
    throw new ReadingAssistantError('The server returned an invalid book list');
  }
  return books.map(parseRemoteBook);
};

export const listReadingAssistantCategories = async (): Promise<RemoteCategory[]> => {
  const response = await request('/api/client/categories');
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || envelope['code'] !== 0 || !isRecord(envelope['data'])) {
    throw new ReadingAssistantError('The server returned an invalid category list');
  }
  const categories = envelope['data']['categories'];
  if (!Array.isArray(categories)) {
    throw new ReadingAssistantError('The server returned an invalid category list');
  }
  return categories.map(parseRemoteCategory);
};

export const createReadingAssistantCategory = async (input: {
  name: string;
  icon?: string;
  sortOrder?: number;
}): Promise<RemoteCategory> => {
  const response = await request('/api/client/categories', input, undefined, 'POST');
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || envelope['code'] !== 0) {
    throw new ReadingAssistantError('Could not create category');
  }
  return parseRemoteCategory(envelope['data']);
};

export const updateReadingAssistantCategory = async (
  categoryId: number,
  input: { name?: string; icon?: string; sortOrder?: number },
): Promise<RemoteCategory> => {
  const response = await request(`/api/client/categories/${categoryId}`, input, undefined, 'PUT');
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || envelope['code'] !== 0) {
    throw new ReadingAssistantError('Could not update category');
  }
  return parseRemoteCategory(envelope['data']);
};

export const deleteReadingAssistantCategory = async (categoryId: number): Promise<void> => {
  await request(`/api/client/categories/${categoryId}`, undefined, undefined, 'DELETE');
};

export const classifyOtherReadingAssistantBooks = async (): Promise<ClassifyOtherResult> => {
  const response = await request('/api/client/categories/classify-other', {}, undefined, 'POST');
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || envelope['code'] !== 0 || !isRecord(envelope['data'])) {
    throw new ReadingAssistantError('Could not classify books');
  }
  const data = envelope['data'];
  return {
    totalCandidates: typeof data['totalCandidates'] === 'number' ? data['totalCandidates'] : 0,
    classifiedCount: typeof data['classifiedCount'] === 'number' ? data['classifiedCount'] : 0,
    movedCount: typeof data['movedCount'] === 'number' ? data['movedCount'] : 0,
    failedCount: typeof data['failedCount'] === 'number' ? data['failedCount'] : 0,
  };
};

export const reclassifyAllReadingAssistantBooks = async (): Promise<ClassifyOtherResult> => {
  const response = await request('/api/client/categories/reclassify-all', {}, undefined, 'POST');
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || envelope['code'] !== 0 || !isRecord(envelope['data'])) {
    throw new ReadingAssistantError('Could not reclassify all books');
  }
  const data = envelope['data'];
  return {
    totalCandidates: typeof data['totalCandidates'] === 'number' ? data['totalCandidates'] : 0,
    classifiedCount: typeof data['classifiedCount'] === 'number' ? data['classifiedCount'] : 0,
    movedCount: typeof data['movedCount'] === 'number' ? data['movedCount'] : 0,
    failedCount: typeof data['failedCount'] === 'number' ? data['failedCount'] : 0,
  };
};

export const updateReadingAssistantBookCategory = async (
  bookId: number,
  categoryId: number,
): Promise<void> => {
  await request(`/api/client/books/${bookId}/category`, { categoryId }, undefined, 'PATCH');
};

export const syncBackendCloudCatalog = async (): Promise<void> => {
  if (getReadingAssistantSession()?.role !== 'ADMIN') return;
  await request('/api/client/books/cloud/sync', {});
};

export const fetchBackendBookCover = async (bookId: number): Promise<Blob | null> => {
  if (!getReadingAssistantSession()) return null;
  const response = await fetchWithReadingAssistantAuth(`/api/client/books/${bookId}/cover`, {
    method: 'GET',
    headers: {
      Accept: 'image/*',
    },
  });
  if (!response.ok) return null;
  const blob = await response.blob();
  return blob.size > 0 ? blob : null;
};

export const downloadBackendBookFile = async (
  bookId: number,
  filename: string,
  format: 'epub' | 'pdf' = 'epub',
  signal?: AbortSignal,
): Promise<File> => {
  const response = await request(`/api/client/books/${bookId}/file`, undefined, signal);
  const blob = await response.blob();
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  return new File([blob], filename, {
    type: format === 'epub' ? 'application/epub+zip' : 'application/pdf',
  });
};

export const downloadReadingAssistantBook = async (
  book: RemoteBook,
  signal?: AbortSignal,
): Promise<File> => {
  const name = `${book.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') || `book-${book.id}`}.${book.format}`;
  if (book.cloudDrivePath && getReadingAssistantSession()?.role !== 'ADMIN') {
    const provider = await buildGoogleDriveProvider();
    const bytes = await provider?.readBinary(book.cloudDrivePath);
    if (!bytes) throw new ReadingAssistantError('Could not find this book in Google Drive.');
    return new File([bytes], name, { type: 'application/epub+zip' });
  }
  return downloadBackendBookFile(book.id, name, book.format, signal);
};

export const uploadBookFileToGoogleDrive = async (file: File): Promise<string> => {
  const provider = await buildGoogleDriveProvider();
  if (!provider) {
    throw new ReadingAssistantError(
      'Connect Google Drive in Cloud Sync settings before uploading to cloud.',
    );
  }
  const hash = await partialMD5(file);
  const dirPath = `/Readest/books/${hash}`;
  await provider.ensureDir(['/Readest', '/Readest/books', dirPath]);
  const remotePath = `${dirPath}/${file.name}`;
  const bytes = await file.arrayBuffer();
  await provider.writeBinary(remotePath, bytes);
  return remotePath;
};

const publishToReadestLibrary = async (file: File): Promise<void> => {
  if (!eventDispatcher.hasListeners('import-book-files')) {
    const { useLibraryStore } = await import('@/store/libraryStore');
    const service = await env.getAppService();
    const state = useLibraryStore.getState();
    const books = state.libraryLoaded ? state.library : await service.loadLibraryBooks();
    const book = await service.importBook(file, [...books]);
    if (!book) throw new ReadingAssistantError('Could not import this book.');
    await useLibraryStore.getState().updateBooks(env, [book]);
    return;
  }
  const request: { files: { file: File }[]; importedCount?: number } = { files: [{ file }] };
  await eventDispatcher.dispatch('import-book-files', request);
  if (!request.importedCount) throw new ReadingAssistantError('Could not import this book.');
};

const ensureSyncedEpub = async (
  provider: FileSyncProvider,
  file: File,
  title: string,
  bytes: ArrayBuffer,
) => {
  const hash = await partialMD5(file);
  const book = { hash, format: 'EPUB' as const, title, author: '', createdAt: 0, updatedAt: 0 };
  const path = buildBookFilePath(provider.rootPath, book);
  if (!(await provider.head(path))) {
    await provider.ensureDir(ancestorsOf(path));
    await provider.writeBinary(path, bytes, 'application/epub+zip');
  }
  const coverBytes = await extractCloudBookCover(file);
  if (coverBytes) {
    const coverPath = `${path.slice(0, path.lastIndexOf('/'))}/cover.png`;
    if (!(await provider.head(coverPath))) {
      await provider.writeBinary(coverPath, coverBytes, 'image/png');
    }
  }
  return { path, hash };
};

export const importReadingAssistantBook = async (
  book: RemoteBook,
  _target: BookStorageTarget = getReadingAssistantStorageTarget(),
): Promise<void> => {
  const file = await downloadReadingAssistantBook(book);
  const legacyImportId = book.cloudDrivePath?.match(
    /^\/Readest\/noesis\/([\da-f-]{36})\.epub$/i,
  )?.[1];
  if (legacyImportId && book.author) {
    const provider = await buildGoogleDriveProvider();
    if (!provider) throw new ReadingAssistantError('Connect Google Drive before importing.');
    const metadata = await readCloudImportMetadata(file);
    const { path } = await ensureSyncedEpub(
      provider,
      file,
      metadata.title,
      await file.arrayBuffer(),
    );
    await importResponse(`/api/client/books/imports/${legacyImportId}/complete`, {
      title: book.title,
      author: book.author,
      cloudDrivePath: path,
    });
  }
  await publishToReadestLibrary(file);
  await rememberReadingAssistantBook(book, file);
};

const importResponse = async (path: string, body: object) => {
  const response = await request(path, body);
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || envelope['code'] !== 0 || !isRecord(envelope['data'])) {
    throw new ReadingAssistantError('Could not complete the cloud import.');
  }
  return envelope['data'];
};

export const importBookToCloud = async (file: File) => {
  const session = getReadingAssistantSession();
  if (!session) throw new ReadingAssistantError('Please sign in again', 401);
  if (!file.name.toLowerCase().endsWith('.epub')) {
    throw new ReadingAssistantError('Cloud import currently supports EPUB files only.');
  }
  const provider = await buildGoogleDriveProvider();
  if (!provider) throw new ReadingAssistantError('Connect Google Drive before importing.');
  const metadata = await readCloudImportMetadata(file);
  const bytes = await file.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const retryKey = `noesis-cloud-import:${session.serverUrl}:${session.userId}:${sha256}`;
  const requestId = localStorage.getItem(retryKey) ?? crypto.randomUUID();
  localStorage.setItem(retryKey, requestId);

  const result = await importResponse('/api/client/books/imports/prepare', {
    ...metadata,
    sha256,
    requestId,
  });
  if (result['status'] === 'EXISTS') {
    localStorage.removeItem(retryKey);
    return 'exists';
  }
  if (result['status'] === 'NEEDS_CONFIRMATION') {
    throw new ReadingAssistantError('Check the EPUB title and author before importing.');
  }
  if (result['status'] !== 'READY' || result['importId'] !== requestId) {
    throw new ReadingAssistantError('A cloud import for this book is already in progress.');
  }

  const { path, hash } = await ensureSyncedEpub(provider, file, metadata.title, bytes);
  const completed = await importResponse(`/api/client/books/imports/${requestId}/complete`, {
    ...metadata,
    cloudDrivePath: path,
  });
  if (typeof completed['bookId'] !== 'number') {
    throw new ReadingAssistantError('Could not complete the cloud import.');
  }
  saveReadingAssistantBookId(hash, completed['bookId']);
  localStorage.removeItem(retryKey);
  return 'imported';
};

export const prepareCloudBookIndex = async (book: RemoteBook): Promise<void> => {
  if (!book.cloudDrivePath || book.indexReady) return;
  const file = await downloadReadingAssistantBook(book);
  const sections = await extractCloudBookSections(file);
  if (sections.length === 0)
    throw new ReadingAssistantError('This EPUB contains no searchable text.');
  const result = await importResponse(`/api/client/books/${book.id}/index`, { sections });
  if (result['indexReady'] !== true) {
    throw new ReadingAssistantError('Could not prepare the AI reading index.');
  }
};
