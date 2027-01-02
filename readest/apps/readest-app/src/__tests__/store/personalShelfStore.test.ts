import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: null as { serverUrl: string; userId: number; token: string } | null,
}));

vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () => mocks.session,
}));

vi.mock('@/services/readingAssistant/personalShelf', () => ({
  hasPersonalShelfSyncSession: () => mocks.session !== null,
  fetchPersonalShelf: vi.fn(),
  createPersonalShelfFolder: vi.fn(),
  renamePersonalShelfFolder: vi.fn(),
  deletePersonalShelfFolder: vi.fn(),
  addCloudBookToPersonalShelf: vi.fn(),
  movePersonalShelfItem: vi.fn(),
  removePersonalShelfItem: vi.fn(),
}));

import { usePersonalShelfStore } from '@/store/personalShelfStore';

describe('usePersonalShelfStore session isolation', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.session = null;
    usePersonalShelfStore.setState({
      scopeKey: null,
      folders: [],
      cloudItems: [],
      localBookFolders: {},
      activeFolderId: null,
      loaded: false,
      syncing: false,
      error: null,
    });
  });

  it('clears previous account folders and items immediately on logout', async () => {
    mocks.session = { serverUrl: 'http://localhost:8090', userId: 1, token: 'tok-1' };
    usePersonalShelfStore.setState({
      scopeKey: 'readest-personal-shelf-v1:http://localhost:8090:1',
      folders: [
        { id: 10, name: '科幻', sortOrder: 0, createdAt: '', updatedAt: '' },
      ],
      cloudItems: [
        {
          id: 20,
          itemKey: 'book:99',
          bookId: 99,
          title: '油炸绿番茄',
          author: 'Fannie Flagg',
          format: 'epub',
          sourceHash: null,
          cloudDrivePath: null,
          folderId: null,
          createdAt: '',
          updatedAt: '',
        },
      ],
      activeFolderId: 10,
      loaded: true,
    });

    // Simulate logout: session becomes null
    mocks.session = null;
    usePersonalShelfStore.getState().hydrateFromCache();

    const afterHydrate = usePersonalShelfStore.getState();
    expect(afterHydrate.folders).toEqual([]);
    expect(afterHydrate.cloudItems).toEqual([]);
    expect(afterHydrate.activeFolderId).toBeNull();

    // Even if syncFromServer is called when loaded=true after scope change, it still resets
    usePersonalShelfStore.setState({
      scopeKey: 'readest-personal-shelf-v1:http://localhost:8090:1',
      folders: [{ id: 10, name: '科幻', sortOrder: 0, createdAt: '', updatedAt: '' }],
      loaded: true,
    });
    await usePersonalShelfStore.getState().syncFromServer();
    expect(usePersonalShelfStore.getState().folders).toEqual([]);
  });
});
