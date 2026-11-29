import type { FileSyncProvider } from './sync/file/provider';
import type { CloudShelfBook } from './cloudBooks';

interface CachedFile {
  file: File;
  etag: string;
}
const createMemory = (account: string) => ({
  account,
  provider: null as Promise<FileSyncProvider | null> | null,
  books: undefined as CloudShelfBook[] | undefined,
  expires: 0,
  listing: null as Promise<CloudShelfBook[]> | null,
  partialBooks: undefined as CloudShelfBook[] | undefined,
  listingListeners: new Set<(books: CloudShelfBook[]) => void>(),
  files: new Map<string, CachedFile>(),
  pendingFiles: new Map<string, Promise<File>>(),
  covers: new Map<string, Blob | null>(),
  pendingCovers: new Map<string, Promise<Blob | null>>(),
});
export type CloudBooksMemory = ReturnType<typeof createMemory>;
let memory = createMemory('');

export const clearCloudBooksCache = () => {
  memory = createMemory('');
};
export const getCloudBooksMemory = (account: string): CloudBooksMemory => {
  if (memory.account !== account) memory = createMemory(account);
  return memory;
};
export const isCurrentCloudBooksMemory = (value: CloudBooksMemory) => memory === value;

export const cacheCloudFile = (cache: CloudBooksMemory, path: string, value: CachedFile) => {
  const limit = 64 * 1024 * 1024;
  cache.files.delete(path);
  if (value.file.size > limit) return;
  cache.files.set(path, value);
  let bytes = [...cache.files.values()].reduce((sum, entry) => sum + entry.file.size, 0);
  for (const [key, entry] of cache.files) {
    if (bytes <= limit) break;
    cache.files.delete(key);
    bytes -= entry.file.size;
  }
};
if (typeof window !== 'undefined') window.addEventListener('offline', clearCloudBooksCache);

let coverWorkers = 0;
const coverWaiters: (() => void)[] = [];
export const withCloudCoverSlot = async <T>(work: () => Promise<T>): Promise<T> => {
  if (coverWorkers >= 2) await new Promise<void>((resolve) => coverWaiters.push(resolve));
  else coverWorkers++;
  try {
    return await work();
  } finally {
    const next = coverWaiters.shift();
    if (next) next();
    else coverWorkers--;
  }
};
