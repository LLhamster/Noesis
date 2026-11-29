import type { Book } from '@/types/book';

export interface CloudReadingSession {
  book: Book;
  file: File;
  sourceHash: string;
  cloudPath: string;
  account: string;
}
const sessions = new Map<string, CloudReadingSession>();
const listeners = new Set<(ids: string[]) => void>();
export const isCloudReadingId = (id: string): boolean => id.startsWith('gdrive_');
export const getCloudReadingSession = (id: string): CloudReadingSession | undefined =>
  sessions.get(id);
export const getCloudReadingSessions = (): CloudReadingSession[] => [...sessions.values()];
export const createCloudReadingSession = (
  input: Omit<CloudReadingSession, 'book'> & { book: Book },
): Book => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new Error('Connect to Google Drive to read cloud books.');
  const book = { ...input.book, hash: `gdrive_${input.sourceHash}` };
  sessions.set(book.hash, { ...input, book });
  return book;
};
export const readCloudReadingFile = (id: string): File => {
  const session = sessions.get(id);
  if (!session || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    throw new Error('Connect to Google Drive to read cloud books.');
  }
  return session.file;
};
export const releaseCloudReadingSession = (id: string): void => {
  sessions.delete(id);
};
export const invalidateCloudReadingSessions = (ids = [...sessions.keys()]): void => {
  for (const id of ids) sessions.delete(id);
  if (ids.length) for (const listener of listeners) listener(ids);
};
export const onCloudReadingInvalidated = (listener: (ids: string[]) => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// A transient reader namespace must not change a book's backend or citation identity.
export const getReadingFileHash = (id: string): string =>
  sessions.get(id)?.sourceHash ?? id.replace(/^gdrive_([a-f0-9]{32})$/, '$1');
