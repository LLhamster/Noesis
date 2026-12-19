import type { Book, BookConfig, BookNote, HighlightColor, HighlightStyle } from '@/types/book';
import { getReadingFileHash, isCloudReadingId } from '@/services/cloudReadingSession';
import { hasMeaningfulReadingProgress, markCloudBookReading } from '@/services/cloudBooksCache';
import { getReadingAssistantSession } from './client';
import { getReadingAssistantBookId, resolveReadingAssistantBookId } from './library';
import {
  createReadingAssistantAnnotation,
  deleteReadingAssistantAnnotation,
  fetchReadingAssistantProgress,
  listReadingAssistantAnnotations,
  saveReadingAssistantProgress,
  updateReadingAssistantAnnotation,
  type AccountReadingAnnotation,
} from './userState';

type BackendColor = 'yellow' | 'green' | 'blue' | 'red' | 'violet';
type BackendStyle = 'highlight' | 'underline' | 'wavy' | 'squiggly';

interface SyncCacheEntry {
  lastLocation: string | null;
  pulled: boolean;
  remoteById: Map<number, AccountReadingAnnotation>;
  localToRemoteId: Map<string, number>;
}

const syncCache = new Map<string, SyncCacheEntry>();
const pendingPushes = new Map<string, Promise<void>>();
const queuedConfigs = new Map<string, { book: Book; config: BookConfig }>();

const REMOTE_ID_PREFIX = 'ra-';
const ALLOWED_COLORS = new Set<BackendColor>(['yellow', 'green', 'blue', 'red', 'violet']);
const ALLOWED_STYLES = new Set<BackendStyle>(['highlight', 'underline', 'wavy', 'squiggly']);

const cacheKey = (bookId: number): string | null => {
  const session = getReadingAssistantSession();
  return session ? `${session.serverUrl}:${session.userId}:${bookId}` : null;
};

const getCache = (key: string): SyncCacheEntry => {
  let entry = syncCache.get(key);
  if (!entry) {
    entry = {
      lastLocation: null,
      pulled: false,
      remoteById: new Map(),
      localToRemoteId: new Map(),
    };
    syncCache.set(key, entry);
  }
  return entry;
};

const toBackendColor = (color?: string): BackendColor =>
  ALLOWED_COLORS.has(color as BackendColor) ? (color as BackendColor) : 'yellow';

const toBackendStyle = (style?: string): BackendStyle =>
  ALLOWED_STYLES.has(style as BackendStyle) ? (style as BackendStyle) : 'highlight';

const toUiColor = (color: string): HighlightColor =>
  ALLOWED_COLORS.has(color as BackendColor) ? (color as HighlightColor) : 'yellow';

const toUiStyle = (style: string): HighlightStyle => {
  if (style === 'wavy' || style === 'squiggly') return 'squiggly';
  if (style === 'underline') return 'underline';
  return 'highlight';
};

const parseRemoteId = (id: string): number | null => {
  if (!id.startsWith(REMOTE_ID_PREFIX)) return null;
  const parsed = Number(id.slice(REMOTE_ID_PREFIX.length));
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const toBookNote = (annotation: AccountReadingAnnotation): BookNote => {
  const updated = annotation.updatedAt
    ? Date.parse(annotation.updatedAt) || Date.now()
    : Date.now();
  return {
    id: `${REMOTE_ID_PREFIX}${annotation.id}`,
    type: 'annotation',
    cfi: annotation.cfi ?? '',
    text: annotation.selectedText,
    note: annotation.noteContent ?? '',
    color: toUiColor(annotation.color),
    style: toUiStyle(annotation.markStyle),
    createdAt: updated,
    updatedAt: updated,
  };
};

export const pullReadingAssistantBookState = async (
  book: Book,
  config: BookConfig,
): Promise<BookConfig> => {
  if (!getReadingAssistantSession()) return config;
  const hash = getReadingFileHash(book.hash);
  let bookId: number | null;
  try {
    bookId = await resolveReadingAssistantBookId(hash, book.title, book.author);
  } catch {
    return config;
  }
  if (bookId === null) return config;
  const key = cacheKey(bookId);
  if (!key) return config;

  const [remoteProgress, remoteAnnotations] = await Promise.all([
    fetchReadingAssistantProgress(bookId).catch(() => null),
    listReadingAssistantAnnotations(bookId).catch(() => null),
  ]);

  const entry = getCache(key);
  let nextLocation = config.location;
  if (remoteProgress?.cfi) {
    const remoteUpdated = remoteProgress.updatedAt ? Date.parse(remoteProgress.updatedAt) || 0 : 0;
    const localUpdated = config.updatedAt || 0;
    if (!config.location || remoteUpdated >= localUpdated) {
      nextLocation = remoteProgress.cfi;
    }
    if (
      isCloudReadingId(book.hash) &&
      (remoteProgress.chapterIndex > 1 ||
        remoteProgress.offset > 0 ||
        hasMeaningfulReadingProgress(config.progress))
    ) {
      markCloudBookReading(book.hash);
    }
    entry.lastLocation = nextLocation ?? remoteProgress.cfi;
  }

  let nextBooknotes = config.booknotes ?? [];
  if (remoteAnnotations) {
    entry.pulled = true;
    entry.remoteById.clear();
    const remoteNotes: BookNote[] = [];
    const seenKeys = new Set<string>();
    for (const ann of remoteAnnotations) {
      if (!ann.cfi) continue;
      entry.remoteById.set(ann.id, ann);
      const mapped = toBookNote(ann);
      entry.localToRemoteId.set(mapped.id, ann.id);
      remoteNotes.push(mapped);
      seenKeys.add(`${mapped.cfi}::${mapped.text ?? ''}`);
    }
    const localNonRemote = nextBooknotes.filter((note) => {
      if (note.type !== 'annotation' || note.deletedAt) return true;
      if (parseRemoteId(note.id) !== null) return false;
      if (entry.localToRemoteId.has(note.id)) return false;
      return !seenKeys.has(`${note.cfi}::${note.text ?? ''}`);
    });
    nextBooknotes = [...remoteNotes, ...localNonRemote];
  }

  return {
    ...config,
    ...(nextLocation !== undefined ? { location: nextLocation } : {}),
    booknotes: nextBooknotes,
  };
};

const flushBookPush = async (book: Book, config: BookConfig): Promise<void> => {
  if (!getReadingAssistantSession()) return;
  const hash = getReadingFileHash(book.hash);
  let bookId = getReadingAssistantBookId(hash);
  if (bookId === null) {
    try {
      bookId = await resolveReadingAssistantBookId(hash, book.title, book.author);
    } catch {
      return;
    }
  }
  if (bookId === null) return;
  const key = cacheKey(bookId);
  if (!key) return;
  const entry = getCache(key);
  const chapterIndex = Math.max(1, (config.progress?.[0] ?? 0) + 1);

  if (config.location && config.location !== entry.lastLocation) {
    try {
      await saveReadingAssistantProgress({
        bookId,
        chapterIndex,
        offset: 0,
        cfi: config.location,
      });
      entry.lastLocation = config.location;
    } catch {
      // Best-effort progress sync; local config.json still preserves progress.
    }
  }

  const activeAnnotations = (config.booknotes ?? []).filter(
    (note) =>
      !note.deletedAt &&
      note.type === 'annotation' &&
      Boolean(note.cfi) &&
      Boolean(note.text?.trim()),
  );
  const seenRemoteIds = new Set<number>();

  for (const note of activeAnnotations) {
    const remoteId = parseRemoteId(note.id) ?? entry.localToRemoteId.get(note.id) ?? null;
    const color = toBackendColor(note.color);
    const markStyle = toBackendStyle(note.style);
    const noteContent = (note.note ?? '').trim();

    if (remoteId !== null) {
      seenRemoteIds.add(remoteId);
      const prev = entry.remoteById.get(remoteId);
      if (
        prev &&
        (prev.color !== color ||
          prev.markStyle !== markStyle ||
          (prev.noteContent ?? '').trim() !== noteContent)
      ) {
        try {
          const updated = await updateReadingAssistantAnnotation(remoteId, {
            color,
            markStyle,
            noteContent,
          });
          entry.remoteById.set(remoteId, updated);
        } catch {
          // Keep going on individual annotation update failures.
        }
      }
      continue;
    }

    try {
      const created = await createReadingAssistantAnnotation({
        bookId,
        chapterIndex,
        selectedText: note.text!.trim(),
        cfi: note.cfi,
        color,
        markStyle,
        noteContent: noteContent || undefined,
      });
      entry.localToRemoteId.set(note.id, created.id);
      entry.remoteById.set(created.id, created);
      seenRemoteIds.add(created.id);
    } catch {
      // Best-effort creation; retry on next save.
    }
  }

  if (entry.pulled) {
    for (const remoteId of [...entry.remoteById.keys()]) {
      if (seenRemoteIds.has(remoteId)) continue;
      try {
        await deleteReadingAssistantAnnotation(remoteId);
        entry.remoteById.delete(remoteId);
      } catch {
        // Keep in cache to retry deletion on next save.
      }
    }
  }
};

export const pushReadingAssistantBookState = (book: Book, config: BookConfig): Promise<void> => {
  if (!getReadingAssistantSession()) return Promise.resolve();
  const key = getReadingFileHash(book.hash);
  queuedConfigs.set(key, { book, config });
  const existing = pendingPushes.get(key);
  if (existing) return existing;

  const run = (async () => {
    try {
      while (queuedConfigs.has(key)) {
        const next = queuedConfigs.get(key)!;
        queuedConfigs.delete(key);
        await flushBookPush(next.book, next.config);
      }
    } finally {
      pendingPushes.delete(key);
    }
  })();
  pendingPushes.set(key, run);
  return run;
};

export const registerReadingAssistantAnnotation = (
  bookId: number,
  annotation: AccountReadingAnnotation,
): void => {
  const key = cacheKey(bookId);
  if (!key) return;
  const entry = getCache(key);
  entry.remoteById.set(annotation.id, annotation);
  entry.localToRemoteId.set(`${REMOTE_ID_PREFIX}${annotation.id}`, annotation.id);
};

export const resetReadingAssistantBookSyncCache = (): void => {
  syncCache.clear();
  pendingPushes.clear();
  queuedConfigs.clear();
};
