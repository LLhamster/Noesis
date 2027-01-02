import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/utils/supabase', () => ({ supabase: {} }));

const mocks = vi.hoisted(() => ({
  acquireBackKeyInterception: vi.fn(),
  releaseBackKeyInterception: vi.fn(),
  openCloudBookOnline: vi.fn(),
  navigateToReader: vi.fn(),
  fetchPersonalShelf: vi.fn(),
  createPersonalShelfFolder: vi.fn(),
  renamePersonalShelfFolder: vi.fn(),
  deletePersonalShelfFolder: vi.fn(),
  addCloudBookToPersonalShelf: vi.fn(),
  movePersonalShelfItem: vi.fn(),
  removePersonalShelfItem: vi.fn(),
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({
    appService: { isAndroidApp: true, isMobile: true },
    envConfig: {},
  }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: '1' },
    token: 'tok',
    role: 'USER',
    isAdmin: false,
    login: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: mocks.acquireBackKeyInterception,
    releaseBackKeyInterception: mocks.releaseBackKeyInterception,
  }),
}));

vi.mock('@/hooks/useAppRouter', () => ({
  useAppRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));

vi.mock('@/utils/nav', () => ({
  navigateToReader: mocks.navigateToReader,
}));

vi.mock('@/components/BookCover', () => ({
  default: ({ book }: { book: { title: string } }) => <div data-testid={`cover-${book.title}`} />,
}));

vi.mock('@/services/cloudBooks', () => ({
  loadCloudBookCover: async () => null,
  openCloudBookOnline: mocks.openCloudBookOnline,
  remoteBookToCloudShelfBook: (b: { id: number; title: string; author: string | null; format: string }) => ({
    sourceHash: `hash_${b.id}`,
    path: `/Readest/books/hash_${b.id}/book.${b.format}`,
    name: `book.${b.format}`,
    title: b.title,
    author: b.author ?? '',
    bookId: b.id,
  }),
}));

vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () => ({
    serverUrl: 'http://localhost:8090',
    token: 'tok',
    userId: 1,
    username: 'tester',
    role: 'USER',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  }),
}));

vi.mock('@/services/readingAssistant/personalShelf', () => ({
  hasPersonalShelfSyncSession: () => true,
  fetchPersonalShelf: mocks.fetchPersonalShelf,
  createPersonalShelfFolder: mocks.createPersonalShelfFolder,
  renamePersonalShelfFolder: mocks.renamePersonalShelfFolder,
  deletePersonalShelfFolder: mocks.deletePersonalShelfFolder,
  addCloudBookToPersonalShelf: mocks.addCloudBookToPersonalShelf,
  movePersonalShelfItem: mocks.movePersonalShelfItem,
  removePersonalShelfItem: mocks.removePersonalShelfItem,
}));

import PersonalShelfView from '@/app/library/components/PersonalShelfView';
import { useNoeStore } from '@/components/companion/noeStore';
import { usePersonalShelfStore } from '@/store/personalShelfStore';
import type { Book } from '@/types/book';
import { eventDispatcher } from '@/utils/event';

const localBook: Book = {
  hash: 'local_hash_1',
  format: 'EPUB',
  title: '本地上传书',
  author: '本地作者',
  createdAt: 1000,
  updatedAt: 1000,
};

describe('PersonalShelfView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/library');
    useNoeStore.setState({ isPopoverOpen: false });
    usePersonalShelfStore.setState({
      folders: [],
      cloudItems: [],
      localBookFolders: {},
      activeFolderId: null,
      loaded: false,
      syncing: false,
      error: null,
    });
    mocks.fetchPersonalShelf.mockResolvedValue({
      folders: [{ id: 1, name: '科幻精选', sortOrder: 0 }],
      items: [
        {
          id: 10,
          itemKey: 'book:42',
          bookId: 42,
          sourceHash: 'a'.repeat(32),
          cloudDrivePath: null,
          title: '三体',
          author: '刘慈欣',
          format: 'epub',
          folderId: 1,
        },
      ],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('syncs folders & cloud references, opens folder, opens cloud book on demand, and returns to root on Android Back', async () => {
    mocks.openCloudBookOnline.mockResolvedValue({ hash: 'cloud_session_42' });

    render(
      <PersonalShelfView
        localBooks={[localBook]}
        onOpenLocalBook={vi.fn()}
        onDeleteLocalBook={vi.fn().mockResolvedValue(true)}
        onImportBooks={vi.fn()}
        onGoToCloudLibrary={vi.fn()}
      />,
    );

    // Synced folder & unfiled local book are rendered on root
    expect(await screen.findByText('科幻精选')).toBeTruthy();
    expect(screen.getByText('本地上传书')).toBeTruthy();
    expect(screen.queryByText('三体')).toBeNull();

    // Open folder -> shows cloud book inside folder
    fireEvent.click(screen.getByText('科幻精选'));
    expect(await screen.findByText('三体')).toBeTruthy();

    // Click cloud book -> opens on demand & navigates to reader
    fireEvent.click(screen.getByRole('button', { name: '三体' }));
    await waitFor(() => {
      expect(mocks.openCloudBookOnline).toHaveBeenCalledTimes(1);
      expect(mocks.navigateToReader).toHaveBeenCalledWith(expect.anything(), ['cloud_session_42']);
    });

    // Android Back returns from folder to shelf root
    act(() => {
      eventDispatcher.dispatchSync('native-key-down', { keyName: 'Back', keyCode: 4 });
    });
    await waitFor(() => {
      expect(usePersonalShelfStore.getState().activeFolderId).toBeNull();
      expect(window.location.search).toBe('');
      expect(sessionStorage.getItem('lastLibraryParams')).toBe('');
      expect(screen.getByText('本地上传书')).toBeTruthy();
    });
  });

  it('persists folder in URL and restores it when returning from reader', async () => {
    const first = render(
      <PersonalShelfView
        localBooks={[localBook]}
        onOpenLocalBook={vi.fn()}
        onDeleteLocalBook={vi.fn().mockResolvedValue(true)}
        onImportBooks={vi.fn()}
        onGoToCloudLibrary={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByText('科幻精选'));
    expect(await screen.findByText('三体')).toBeTruthy();
    expect(window.location.search).toBe('?folder=1');
    expect(sessionStorage.getItem('lastLibraryParams')).toBe('folder=1');

    // Simulate leaving to /reader and returning with an empty in-memory store
    first.unmount();
    usePersonalShelfStore.setState({
      folders: [],
      cloudItems: [],
      localBookFolders: {},
      activeFolderId: null,
      loaded: false,
      syncing: false,
      error: null,
    });

    render(
      <PersonalShelfView
        localBooks={[localBook]}
        onOpenLocalBook={vi.fn()}
        onDeleteLocalBook={vi.fn().mockResolvedValue(true)}
        onImportBooks={vi.fn()}
        onGoToCloudLibrary={vi.fn()}
      />,
    );

    expect(await screen.findByText('三体')).toBeTruthy();
    expect(usePersonalShelfStore.getState().activeFolderId).toBe(1);
  });

  it('creates a folder and moves a local book into it', async () => {
    mocks.createPersonalShelfFolder.mockResolvedValue({ id: 2, name: '技术书单', sortOrder: 1 });

    render(
      <PersonalShelfView
        localBooks={[localBook]}
        onOpenLocalBook={vi.fn()}
        onDeleteLocalBook={vi.fn().mockResolvedValue(true)}
        onImportBooks={vi.fn()}
        onGoToCloudLibrary={vi.fn()}
      />,
    );

    await screen.findByText('本地上传书');

    // Create new folder from toolbar
    fireEvent.click(screen.getByRole('button', { name: '新建文件夹' }));
    fireEvent.change(screen.getByPlaceholderText('例如：在读、技术、科幻小说…'), {
      target: { value: '技术书单' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    expect(await screen.findByText('技术书单')).toBeTruthy();

    // Move local book into the newly created folder
    fireEvent.click(screen.getByRole('button', { name: '移动 本地上传书 到文件夹' }));
    const dialog = screen.getByRole('dialog', { name: '移动到文件夹' });
    fireEvent.click(dialog.querySelector('button:has(span)') ? screen.getAllByText('技术书单')[1]! : screen.getByText('技术书单'));
    fireEvent.click(screen.getByRole('button', { name: '移动' }));

    await waitFor(() => {
      expect(usePersonalShelfStore.getState().localBookFolders[localBook.hash]).toBe(2);
    });
  });
});
