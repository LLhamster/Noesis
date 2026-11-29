import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import env, { isTauriAppPlatform } from '@/services/environment';
import { buildGoogleDriveProvider } from '@/services/sync/providers/gdrive/buildGoogleDriveProvider';
import { getReadingAssistantSession, ReadingAssistantError } from './client';
import {
  listReadingAssistantBooks,
  saveReadingAssistantBookId,
  type BookStorageTarget,
} from './library';
import { extractCloudBookSections, readCloudImportMetadata } from './bookMetadata';
import { listDriveBookFiles } from '@/services/cloudBooks';
import { useSettingsStore } from '@/store/settingsStore';
import { partialMD5 } from '@/utils/md5';
import { getLocalBookFilename } from '@/utils/book';

export interface BookSyncProgress {
  current: number;
  total: number;
  name: string;
}
export interface BookSyncResult {
  imported: number;
  indexed: number;
  skipped: number;
  failures: { name: string; message: string }[];
  cancelled: boolean;
}
interface SourceBook {
  name: string;
  cloudPath?: string;
  read: () => Promise<File>;
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const discoverBooks = async (
  target: BookStorageTarget,
  check: () => void,
): Promise<SourceBook[]> => {
  check();
  if (target === 'local') {
    const service = await env.getAppService();
    check();
    const entries = await service.readDirectory('', 'Books', ['epub']);
    check();
    const sources: SourceBook[] = entries
      .filter((entry) => /\.epub$/i.test(entry.path))
      .map((entry) => ({
        name: entry.path.split(/[\\/]/).pop()!,
        read: async () => {
          const source = await service.openFile(entry.path, 'Books');
          try {
            return new File([await source.arrayBuffer()], entry.path.split(/[\\/]/).pop()!, {
              type: 'application/epub+zip',
            });
          } finally {
            await (source as File & { close?: () => Promise<void> }).close?.();
          }
        },
      }));
    for (const book of await service.loadLibraryBooks()) {
      check();
      if (book.deletedAt || book.format !== 'EPUB' || !book.filePath) continue;
      if (await service.exists(getLocalBookFilename(book), 'Books')) continue;
      const path = book.filePath;
      const name = getLocalBookFilename(book).split('/').pop()!;
      sources.push({
        name,
        read: async () => {
          const file = await service.openFile(path, 'None');
          try {
            return new File([await file.arrayBuffer()], name, { type: 'application/epub+zip' });
          } finally {
            await (file as File & { close?: () => Promise<void> }).close?.();
          }
        },
      });
    }
    return sources;
  }
  const provider = await buildGoogleDriveProvider();
  if (!provider) throw new ReadingAssistantError('Connect Google Drive before importing.');
  const books = await listDriveBookFiles(provider, check);
  return books.map((book) => ({
    name: book.name,
    cloudPath: book.path,
    read: async () => {
      const bytes = await provider.readBinary(book.path);
      if (!bytes) throw new ReadingAssistantError('Could not find this book in Google Drive.');
      return new File([bytes], book.name, { type: 'application/epub+zip' });
    },
  }));
};

let syncing = false;
export const syncBooksToBackend = async (
  target: BookStorageTarget,
  onProgress: (progress: BookSyncProgress) => void,
  signal?: AbortSignal,
): Promise<BookSyncResult> => {
  if (syncing) throw new ReadingAssistantError('Book sync is already running.');
  const session = getReadingAssistantSession();
  if (!session) throw new ReadingAssistantError('Please sign in again', 401);
  const googleAccount = useSettingsStore.getState().settings.googleDrive?.accountLabel;
  const checkSession = () => {
    signal?.throwIfAborted();
    if (
      target === 'gdrive' &&
      useSettingsStore.getState().settings.googleDrive?.accountLabel !== googleAccount
    ) {
      throw new ReadingAssistantError('The Google account changed. Start book sync again.');
    }
    const current = getReadingAssistantSession();
    if (
      current?.serverUrl !== session.serverUrl ||
      current?.userId !== session.userId ||
      current?.token !== session.token
    ) {
      throw new ReadingAssistantError('The connection changed. Start book sync again.');
    }
  };
  const request = async (
    path: string,
    body: object | FormData,
  ): Promise<Record<string, unknown>> => {
    checkSession();
    const multipart = body instanceof FormData;
    const fetcher = isTauriAppPlatform() ? tauriFetch : globalThis.fetch.bind(globalThis);
    const response = await fetcher(`${session.serverUrl}${path}`, {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${session.token}`,
        ...(multipart ? {} : { 'Content-Type': 'application/json' }),
      },
      body: multipart ? body : JSON.stringify(body),
    });
    checkSession();
    const payload: unknown = await response.json();
    if (!response.ok || !isRecord(payload) || ('code' in payload && payload['code'] !== 0)) {
      throw new ReadingAssistantError(
        isRecord(payload) && typeof payload['message'] === 'string'
          ? payload['message']
          : 'Could not sync this book.',
        response.status,
      );
    }
    const data = 'code' in payload ? payload['data'] : payload;
    if (!isRecord(data)) throw new ReadingAssistantError('The server returned an invalid response');
    return data;
  };
  const result: BookSyncResult = {
    imported: 0,
    indexed: 0,
    skipped: 0,
    failures: [],
    cancelled: false,
  };
  syncing = true;
  try {
    const ready = new Set<number>();
    for (let page = 0; ; page += 1) {
      checkSession();
      const catalog = await listReadingAssistantBooks(page);
      checkSession();
      for (const book of catalog.books) if (book.indexReady) ready.add(book.id);
      if (!catalog.hasNext) break;
    }
    const sources = await discoverBooks(target, checkSession);
    for (const [index, source] of sources.entries()) {
      checkSession();
      onProgress({ current: index + 1, total: sources.length, name: source.name });
      try {
        const file = await source.read();
        checkSession();
        const metadata = await readCloudImportMetadata(file);
        checkSession();
        let id: number;
        if (source.cloudPath) {
          const bytes = await file.arrayBuffer();
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
          const retryKey = `noesis-cloud-import:${session.serverUrl}:${session.userId}:${sha256}`;
          const requestId = localStorage.getItem(retryKey) ?? crypto.randomUUID();
          localStorage.setItem(retryKey, requestId);
          const reservation = await request('/api/client/books/imports/prepare', {
            ...metadata,
            sha256,
            requestId,
          });
          if (reservation['status'] === 'EXISTS' && typeof reservation['bookId'] === 'number') {
            id = reservation['bookId'];
          } else {
            if (reservation['status'] !== 'READY' || reservation['importId'] !== requestId) {
              throw new ReadingAssistantError(
                'Could not register this book. Check its title and author, then retry.',
              );
            }
            const completed = await request(`/api/client/books/imports/${requestId}/complete`, {
              ...metadata,
              cloudDrivePath: source.cloudPath,
            });
            if (typeof completed['bookId'] !== 'number')
              throw new ReadingAssistantError('The server returned an invalid response');
            id = completed['bookId'];
            result.imported += 1;
          }
          localStorage.removeItem(retryKey);
        } else {
          const body = new FormData();
          body.append('file', file);
          body.append('title', metadata.title);
          body.append('author', metadata.author);
          const imported = await request('/api/admin/books/import', body);
          if (typeof imported['id'] !== 'number')
            throw new ReadingAssistantError('The server returned an invalid response');
          id = imported['id'];
          if (imported['importDisposition'] === 'IMPORTED') result.imported += 1;
          if (imported['parseStatus'] === 'READY') ready.add(id);
        }
        checkSession();
        const localHash = await partialMD5(file);
        checkSession();
        saveReadingAssistantBookId(localHash, id);
        if (ready.has(id)) {
          result.skipped += 1;
          continue;
        }
        const sections = await extractCloudBookSections(file);
        if (!sections.length)
          throw new ReadingAssistantError('This EPUB contains no searchable text.');
        const indexed = await request(`/api/client/books/${id}/index`, { sections });
        if (indexed['indexReady'] !== true)
          throw new ReadingAssistantError('Could not prepare the AI reading index.');
        ready.add(id);
        result.indexed += 1;
      } catch (error) {
        checkSession();
        if (error instanceof ReadingAssistantError && error.status === 401) throw error;
        result.failures.push({
          name: source.name,
          message: error instanceof Error ? error.message : 'Could not sync this book.',
        });
      }
    }
  } catch (error) {
    if (!signal?.aborted) throw error;
    result.cancelled = true;
  } finally {
    syncing = false;
  }
  return result;
};
