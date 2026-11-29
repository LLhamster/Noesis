import { beforeEach, expect, it, vi } from 'vitest';
import type { Book, BookConfig } from '@/types/book';
import {
  pullReadingAssistantBookState,
  pushReadingAssistantBookState,
  resetReadingAssistantBookSyncCache,
} from '@/services/readingAssistant/userStateSync';

const state = vi.hoisted(() => ({
  session: {
    serverUrl: 'http://backend.test',
    userId: 4,
    token: 'jwt',
    username: 'reader',
    expiresAt: '2099-01-01',
  } as {
    serverUrl: string;
    userId: number;
    token: string;
    username: string;
    expiresAt: string;
  } | null,
  bookId: 12 as number | null,
  fetchProgress: vi.fn(),
  saveProgress: vi.fn(),
  listAnnotations: vi.fn(),
  createAnnotation: vi.fn(),
  updateAnnotation: vi.fn(),
  deleteAnnotation: vi.fn(),
}));

vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () => state.session,
}));

vi.mock('@/services/readingAssistant/library', () => ({
  getReadingAssistantBookId: () => state.bookId,
  resolveReadingAssistantBookId: vi.fn(async () => state.bookId),
}));

vi.mock('@/services/readingAssistant/userState', () => ({
  fetchReadingAssistantProgress: state.fetchProgress,
  saveReadingAssistantProgress: state.saveProgress,
  listReadingAssistantAnnotations: state.listAnnotations,
  createReadingAssistantAnnotation: state.createAnnotation,
  updateReadingAssistantAnnotation: state.updateAnnotation,
  deleteReadingAssistantAnnotation: state.deleteAnnotation,
}));

const cloudBook: Book = {
  hash: 'gdrive_0123456789abcdef0123456789abcdef',
  format: 'EPUB',
  title: 'Cloud Book',
  sourceTitle: 'Cloud Book',
  author: 'Author',
  createdAt: 1000,
  updatedAt: 1000,
};

const baseConfig = (overrides: Partial<BookConfig> = {}): BookConfig => ({
  schemaVersion: 1,
  updatedAt: 1000,
  booknotes: [],
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  resetReadingAssistantBookSyncCache();
  state.session = {
    serverUrl: 'http://backend.test',
    userId: 4,
    token: 'jwt',
    username: 'reader',
    expiresAt: '2099-01-01',
  };
  state.bookId = 12;
  state.fetchProgress.mockResolvedValue(null);
  state.saveProgress.mockResolvedValue({
    bookId: 12,
    chapterIndex: 2,
    offset: 0,
    cfi: 'epubcfi(/6/4!/4/2)',
    updatedAt: '2026-11-29T16:00:00',
  });
  state.listAnnotations.mockResolvedValue([]);
  state.createAnnotation.mockImplementation(async (input) => ({
    id: 99,
    bookId: input.bookId,
    chapterIndex: input.chapterIndex,
    chapterTitle: '',
    selectedText: input.selectedText,
    color: input.color ?? 'yellow',
    markStyle: input.markStyle ?? 'highlight',
    noteContent: input.noteContent ?? null,
    cfi: input.cfi ?? null,
    updatedAt: '2026-11-29T16:00:00',
  }));
  state.updateAnnotation.mockImplementation(async (id, update) => ({
    id,
    bookId: 12,
    chapterIndex: 2,
    chapterTitle: '',
    selectedText: 'highlight text',
    color: typeof update === 'string' ? 'yellow' : (update.color ?? 'yellow'),
    markStyle: typeof update === 'string' ? 'highlight' : (update.markStyle ?? 'highlight'),
    noteContent: typeof update === 'string' ? update : (update.noteContent ?? null),
    cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:4)',
    updatedAt: '2026-11-29T16:01:00',
  }));
  state.deleteAnnotation.mockResolvedValue(undefined);
});

it('pulls remote reading progress and highlights/notes on book open', async () => {
  state.fetchProgress.mockResolvedValue({
    bookId: 12,
    chapterIndex: 3,
    offset: 0,
    cfi: 'epubcfi(/6/6!/4/2)',
    updatedAt: '2026-11-29T16:05:00Z',
  });
  state.listAnnotations.mockResolvedValue([
    {
      id: 7,
      bookId: 12,
      chapterIndex: 3,
      chapterTitle: 'Ch 3',
      selectedText: 'remote quote',
      color: 'violet',
      markStyle: 'squiggly',
      noteContent: 'remote note',
      cfi: 'epubcfi(/6/6!/4/2,/1:0,/1:6)',
      updatedAt: '2026-11-29T16:05:00Z',
    },
  ]);

  const merged = await pullReadingAssistantBookState(
    cloudBook,
    baseConfig({ location: 'epubcfi(/6/2!/4/2)', updatedAt: 1000 }),
  );

  expect(merged.location).toBe('epubcfi(/6/6!/4/2)');
  expect(merged.booknotes).toEqual([
    expect.objectContaining({
      id: 'ra-7',
      type: 'annotation',
      cfi: 'epubcfi(/6/6!/4/2,/1:0,/1:6)',
      text: 'remote quote',
      note: 'remote note',
      color: 'violet',
      style: 'squiggly',
    }),
  ]);
});

it('pushes page-turn progress, creates highlights with notes, updates them, and deletes removed ones', async () => {
  await pullReadingAssistantBookState(cloudBook, baseConfig());

  const initialNote = {
    id: 'local-1',
    type: 'annotation' as const,
    cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:4)',
    text: 'highlight text',
    note: 'first note',
    color: 'blue' as const,
    style: 'underline' as const,
    createdAt: 1000,
    updatedAt: 1000,
  };

  await pushReadingAssistantBookState(
    cloudBook,
    baseConfig({
      location: 'epubcfi(/6/4!/4/2)',
      progress: [1, 10],
      booknotes: [initialNote],
    }),
  );

  expect(state.saveProgress).toHaveBeenCalledWith({
    bookId: 12,
    chapterIndex: 2,
    offset: 0,
    cfi: 'epubcfi(/6/4!/4/2)',
  });
  expect(state.createAnnotation).toHaveBeenCalledWith({
    bookId: 12,
    chapterIndex: 2,
    selectedText: 'highlight text',
    cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:4)',
    color: 'blue',
    markStyle: 'underline',
    noteContent: 'first note',
  });

  // Saving again with the same location should not re-post progress, and editing the note calls PUT.
  await pushReadingAssistantBookState(
    cloudBook,
    baseConfig({
      location: 'epubcfi(/6/4!/4/2)',
      progress: [1, 10],
      booknotes: [{ ...initialNote, note: 'edited note', color: 'violet', style: 'squiggly' }],
    }),
  );

  expect(state.saveProgress).toHaveBeenCalledTimes(1);
  expect(state.createAnnotation).toHaveBeenCalledTimes(1);
  expect(state.updateAnnotation).toHaveBeenCalledWith(99, {
    color: 'violet',
    markStyle: 'squiggly',
    noteContent: 'edited note',
  });

  // Removing the highlight deletes it on the backend.
  await pushReadingAssistantBookState(
    cloudBook,
    baseConfig({
      location: 'epubcfi(/6/4!/4/2)',
      progress: [1, 10],
      booknotes: [],
    }),
  );
  expect(state.deleteAnnotation).toHaveBeenCalledWith(99);
});

it('is a no-op when not signed in to Reading Assistant', async () => {
  state.session = null;
  const config = baseConfig({ location: 'epubcfi(/6/2!/4/2)' });
  expect(await pullReadingAssistantBookState(cloudBook, config)).toBe(config);
  await pushReadingAssistantBookState(cloudBook, config);
  expect(state.fetchProgress).not.toHaveBeenCalled();
  expect(state.saveProgress).not.toHaveBeenCalled();
});
