import type { CloudShelfBook } from './cloudBooks';

const SHELF_KEY_PREFIX = 'noesis-cloud-shelf:v1:';
const READING_SET_KEY = 'noesis-cloud-reading:v1';
const DB_NAME = 'noesis-cloud-cache';
const DB_VERSION = 1;
const COVER_STORE = 'covers';
const FILE_STORE = 'files';

export const MAX_CLOUD_COVER_BYTES = 50 * 1024 * 1024;
export const MAX_CLOUD_COVER_COUNT = 200;
export const MAX_CLOUD_BOOK_BYTES = 200 * 1024 * 1024;
export const MAX_CLOUD_BOOK_COUNT = 10;

interface CoverRecord {
  key: string;
  bytes: ArrayBuffer;
  mime: string;
  size: number;
  lastUsed: number;
}

interface FileRecord {
  key: string;
  bytes: ArrayBuffer;
  name: string;
  etag: string;
  size: number;
  lastUsed: number;
}

export const readPersistedCloudShelf = (account: string): CloudShelfBook[] | undefined => {
  if (!account || typeof localStorage === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(`${SHELF_KEY_PREFIX}${account}`);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray((parsed as { books?: unknown }).books)
    ) {
      return (parsed as { books: CloudShelfBook[] }).books;
    }
  } catch {
    return undefined;
  }
  return undefined;
};

export const clearPersistedCloudShelves = (): void => {
  if (typeof localStorage === 'undefined') return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(SHELF_KEY_PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors.
  }
};

export const writePersistedCloudShelf = (account: string, books: CloudShelfBook[]): void => {
  if (!account || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      `${SHELF_KEY_PREFIX}${account}`,
      JSON.stringify({ updatedAt: Date.now(), books }),
    );
  } catch {
    // Ignore storage quota errors for shelf metadata cache.
  }
};

export const getCloudReadingHashes = (): Set<string> => {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(READING_SET_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed)
      ? new Set(parsed.filter((item): item is string => typeof item === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
};

export const hasMeaningfulReadingProgress = (progress?: [number, number] | null): boolean =>
  Array.isArray(progress) && progress.length >= 2 && progress[1] > 1 && progress[0] > 1;

export const syncCloudBookReadingStatus = (hash: string, reading: boolean): void => {
  if (typeof localStorage === 'undefined' || !hash) return;
  const clean = hash.replace(/^gdrive_/, '');
  if (!clean) return;
  const current = getCloudReadingHashes();
  if (reading === current.has(clean)) return;
  if (reading) current.add(clean);
  else current.delete(clean);
  try {
    localStorage.setItem(READING_SET_KEY, JSON.stringify([...current]));
  } catch {
    // Ignore storage quota errors.
  }
};

export const markCloudBookReading = (hash: string): void => syncCloudBookReadingStatus(hash, true);

let dbPromise: Promise<IDBDatabase | null> | null = null;

const openCacheDb = (): Promise<IDBDatabase | null> => {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(COVER_STORE)) {
          db.createObjectStore(COVER_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(FILE_STORE)) {
          db.createObjectStore(FILE_STORE, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
};

const evictLru = <T extends { key: string; size: number; lastUsed: number }>(
  store: IDBObjectStore,
  records: T[],
  maxBytes: number,
  maxCount: number,
) => {
  let totalBytes = records.reduce((sum, item) => sum + item.size, 0);
  let count = records.length;
  if (totalBytes <= maxBytes && count <= maxCount) return;
  const sorted = [...records].sort((a, b) => a.lastUsed - b.lastUsed);
  for (const item of sorted) {
    if (totalBytes <= maxBytes && count <= maxCount) break;
    store.delete(item.key);
    totalBytes -= item.size;
    count -= 1;
  }
};

export const getCachedCloudCover = async (key: string): Promise<Blob | null> => {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(COVER_STORE, 'readwrite');
      const store = tx.objectStore(COVER_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const record = req.result as CoverRecord | undefined;
        if (!record) {
          resolve(null);
          return;
        }
        record.lastUsed = Date.now();
        store.put(record);
        resolve(new Blob([record.bytes], { type: record.mime || 'image/png' }));
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

export const putCachedCloudCover = async (key: string, blob: Blob): Promise<void> => {
  if (blob.size > MAX_CLOUD_COVER_BYTES) return;
  const db = await openCacheDb();
  if (!db) return;
  const bytes = await blob.arrayBuffer();
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(COVER_STORE, 'readwrite');
      const store = tx.objectStore(COVER_STORE);
      const record: CoverRecord = {
        key,
        bytes,
        mime: blob.type || 'image/png',
        size: bytes.byteLength,
        lastUsed: Date.now(),
      };
      store.put(record);
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const records = (allReq.result as CoverRecord[] | undefined) ?? [];
        evictLru(store, records, MAX_CLOUD_COVER_BYTES, MAX_CLOUD_COVER_COUNT);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
};

export const getCachedCloudBookFile = async (key: string, etag: string): Promise<File | null> => {
  if (!etag) return null;
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(FILE_STORE, 'readwrite');
      const store = tx.objectStore(FILE_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const record = req.result as FileRecord | undefined;
        if (!record || record.etag !== etag) {
          resolve(null);
          return;
        }
        record.lastUsed = Date.now();
        store.put(record);
        resolve(new File([record.bytes], record.name, { type: 'application/epub+zip' }));
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

export const putCachedCloudBookFile = async (
  key: string,
  file: File,
  etag: string,
): Promise<void> => {
  if (!etag || file.size > MAX_CLOUD_BOOK_BYTES) return;
  const db = await openCacheDb();
  if (!db) return;
  const bytes = await file.arrayBuffer();
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(FILE_STORE, 'readwrite');
      const store = tx.objectStore(FILE_STORE);
      const record: FileRecord = {
        key,
        bytes,
        name: file.name,
        etag,
        size: bytes.byteLength,
        lastUsed: Date.now(),
      };
      store.put(record);
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const records = (allReq.result as FileRecord[] | undefined) ?? [];
        evictLru(store, records, MAX_CLOUD_BOOK_BYTES, MAX_CLOUD_BOOK_COUNT);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
};
