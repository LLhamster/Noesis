import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('@/utils/supabase', () => ({ supabase: {} }));

import LibraryBookSources from '@/app/library/components/LibraryBookSources';
import { eventDispatcher } from '@/utils/event';

const state = vi.hoisted(() => ({
  acquireBackKeyInterception: vi.fn(),
  releaseBackKeyInterception: vi.fn(),
  listCategories: vi.fn(),
  loadRecent: vi.fn(),
  loadPage: vi.fn(),
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({
    appService: { isAndroidApp: true },
    envConfig: {},
  }),
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAdmin: true,
    role: 'ADMIN',
    user: { id: '1' },
    token: 't',
  }),
}));
vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: state.acquireBackKeyInterception,
    releaseBackKeyInterception: state.releaseBackKeyInterception,
  }),
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (select: (s: { settings: { googleDrive: { accountLabel: string } } }) => unknown) =>
    select({ settings: { googleDrive: { accountLabel: 'admin@example.test' } } }),
}));
vi.mock('@/store/libraryStore', () => ({
  useLibraryStore: (select: (s: { library: unknown[] }) => unknown) => select({ library: [] }),
}));
vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () => ({
    serverUrl: 'http://localhost:8090',
    token: 't',
    userId: 1,
    username: 'admin',
    role: 'ADMIN',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  }),
}));
vi.mock('@/services/readingAssistant/library', () => ({
  listReadingAssistantCategories: state.listCategories,
  classifyOtherReadingAssistantBooks: vi.fn(),
  createReadingAssistantCategory: vi.fn(),
  updateReadingAssistantCategory: vi.fn(),
  deleteReadingAssistantCategory: vi.fn(),
  updateReadingAssistantBookCategory: vi.fn(),
}));
vi.mock('@/services/cloudBooks', () => ({
  loadCloudBookshelf: vi.fn().mockResolvedValue([]),
  getCachedCloudBookshelf: () => undefined,
  loadCloudBookCover: async () => null,
  loadBackendRecentCloudBooks: state.loadRecent,
  loadBackendCloudBooksPage: state.loadPage,
  openCloudBookOnline: vi.fn(),
}));
vi.mock('@/components/BookCover', () => ({ default: () => <div data-testid='cover' /> }));
vi.mock('@/components/settings/integrations/ReadingAssistantBookSync', () => ({
  default: () => null,
}));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/hooks/useAppRouter', () => ({ useAppRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));

const categories = [
  { id: 10, name: '科幻小说', icon: 'sparkles', bookCount: 2, sortOrder: 1 },
  { id: 11, name: '历史', icon: 'history', bookCount: 1, sortOrder: 2 },
];

const sciFiBook = {
  sourceHash: 'a'.repeat(32),
  path: `/Readest/books/${'a'.repeat(32)}/Dune.epub`,
  name: 'Dune.epub',
  title: 'Dune',
  author: 'Frank Herbert',
  bookId: 101,
  categoryId: 10,
};

describe('Cloud category Android back navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/library?source=gdrive');
    sessionStorage.clear();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    state.listCategories.mockResolvedValue(categories);
    state.loadRecent.mockResolvedValue([]);
    state.loadPage.mockResolvedValue({ books: [sciFiBook], hasNext: false });
  });

  afterEach(() => {
    cleanup();
  });

  it('returns from a specific category to the category overview on Android Back key', async () => {
    render(<LibraryBookSources source='gdrive' onSourceChange={vi.fn()} />);

    fireEvent.click(await screen.findByText('科幻小说'));
    await screen.findByRole('button', { name: 'Dune' });
    expect(window.location.search).toContain('category=10');

    eventDispatcher.dispatchSync('native-key-down', { keyName: 'Back', keyCode: 4 });

    await waitFor(() => {
      expect(screen.getByText('历史')).toBeTruthy();
      expect(window.location.search).not.toContain('category=');
    });
  });

  it('restores the previously opened category from URL query params when returning from a book', async () => {
    window.history.replaceState(null, '', '/library?source=gdrive&category=10');

    render(<LibraryBookSources source='gdrive' onSourceChange={vi.fn()} />);

    await screen.findByRole('button', { name: 'Dune' });
    expect(screen.getByText('返回分类')).toBeTruthy();
  });
});
