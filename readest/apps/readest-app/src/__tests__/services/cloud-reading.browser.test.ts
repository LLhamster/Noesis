import { afterEach, expect, it, vi } from 'vitest';
import { DocumentLoader } from '@/libs/document';
import {
  openCloudBookOnline,
  loadCloudBookCover,
  clearCloudBooksCache,
} from '@/services/cloudBooks';
import {
  invalidateCloudReadingSessions,
  readCloudReadingFile,
} from '@/services/cloudReadingSession';
import { useSettingsStore } from '@/store/settingsStore';
import { useLibraryStore } from '@/store/libraryStore';

const provider = vi.hoisted(() => ({
  readBinary: vi.fn(),
  head: vi.fn(async () => ({ etag: 'fixture' })),
  writeBinary: vi.fn(),
  writeText: vi.fn(),
}));
vi.mock('@/services/sync/providers/gdrive/buildGoogleDriveProvider', () => ({
  buildGoogleDriveProvider: async () => provider,
}));
const fixture = new URL('../fixtures/data/sample-alice.epub', import.meta.url).href;
afterEach(() => {
  invalidateCloudReadingSessions();
  clearCloudBooksCache();
});

it('parses a real EPUB from an online memory session without adding a local shelf entry', async () => {
  const bytes = await (await fetch(fixture)).arrayBuffer();
  provider.readBinary.mockResolvedValue(bytes);
  useSettingsStore.setState({
    settings: {
      ...useSettingsStore.getState().settings,
      googleDrive: { enabled: false, accountLabel: 'reader@example.test' },
    },
  });
  const library = [...useLibraryStore.getState().library];
  const hash = 'a'.repeat(32);
  const cloud = await openCloudBookOnline({
    sourceHash: hash,
    path: `/Readest/books/${hash}/Alice.epub`,
    name: 'Alice.epub',
    title: 'Alice',
    author: '',
  });
  const { book } = await new DocumentLoader(readCloudReadingFile(cloud.hash)).open();
  try {
    expect(String(book.metadata.title)).toMatch(/Alice/i);
    let text = '';
    for (const section of book.sections.slice(0, 4)) {
      const document = await section.createDocument();
      text += document.body?.textContent ?? '';
    }
    expect(text).toMatch(/Alice/i);
    expect(useLibraryStore.getState().library).toEqual(library);
    expect(provider.writeBinary).not.toHaveBeenCalled();
    expect(provider.writeText).not.toHaveBeenCalled();
    const cover = await loadCloudBookCover({
      sourceHash: hash,
      path: `/Readest/books/${hash}/Alice.epub`,
      name: 'Alice.epub',
      title: 'Alice',
      author: '',
    });
    expect(cover).toBeInstanceOf(Blob);
    expect(provider.readBinary).toHaveBeenCalledTimes(1);
    invalidateCloudReadingSessions();
    expect(() => readCloudReadingFile(cloud.hash)).toThrow('Connect to Google Drive');
  } finally {
    await book.destroy?.();
  }
});
