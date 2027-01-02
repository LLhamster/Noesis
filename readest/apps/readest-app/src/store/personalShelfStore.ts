import { create } from 'zustand';
import { getReadingAssistantSession } from '@/services/readingAssistant/client';
import {
  addCloudBookToPersonalShelf,
  createPersonalShelfFolder,
  deletePersonalShelfFolder,
  fetchPersonalShelf,
  hasPersonalShelfSyncSession,
  movePersonalShelfItem,
  removePersonalShelfItem,
  renamePersonalShelfFolder,
  type PersonalShelfFolder,
  type PersonalShelfItem,
} from '@/services/readingAssistant/personalShelf';
import { remoteBookToCloudShelfBook, type CloudShelfBook } from '@/services/cloudBooks';

const STORAGE_PREFIX = 'readest-personal-shelf-v1:';
const LOCAL_BOOK_FOLDERS_KEY = 'readest-personal-shelf-local-folders-v1';

interface PersistedShelfCache {
  folders: PersonalShelfFolder[];
  items: PersonalShelfItem[];
}

const getStorageScopeKey = (): string => {
  const session = getReadingAssistantSession();
  if (!session) return `${STORAGE_PREFIX}guest`;
  return `${STORAGE_PREFIX}${session.serverUrl}:${session.userId}`;
};

const readShelfCache = (): PersistedShelfCache => {
  if (typeof window === 'undefined') return { folders: [], items: [] };
  try {
    const raw = localStorage.getItem(getStorageScopeKey());
    if (!raw) return { folders: [], items: [] };
    const parsed = JSON.parse(raw) as Partial<PersistedShelfCache>;
    return {
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return { folders: [], items: [] };
  }
};

const writeShelfCache = (cache: PersistedShelfCache): void => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getStorageScopeKey(), JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors in restricted webviews.
  }
};

const readLocalBookFolders = (): Record<string, number> => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_BOOK_FOLDERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const result: Record<string, number> = {};
    for (const [hash, folderId] of Object.entries(parsed)) {
      if (typeof folderId === 'number' && Number.isFinite(folderId)) {
        result[hash] = folderId;
      }
    }
    return result;
  } catch {
    return {};
  }
};

const writeLocalBookFolders = (map: Record<string, number>): void => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_BOOK_FOLDERS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in restricted webviews.
  }
};

export const buildPersonalShelfItemKey = (book: {
  bookId?: number | null;
  sourceHash?: string | null;
  path?: string | null;
}): string => {
  if (typeof book.bookId === 'number' && book.bookId > 0) {
    return `book:${book.bookId}`;
  }
  if (book.sourceHash && book.sourceHash.trim()) {
    return `hash:${book.sourceHash.trim().toLowerCase()}`;
  }
  return `path:${(book.path ?? '').trim()}`;
};

export const personalShelfItemToCloudBook = (item: PersonalShelfItem): CloudShelfBook => {
  if (typeof item.bookId === 'number' && item.bookId > 0) {
    return remoteBookToCloudShelfBook({
      id: item.bookId,
      title: item.title,
      author: item.author ?? null,
      format: item.format === 'pdf' ? 'pdf' : 'epub',
      ...(item.cloudDrivePath ? { cloudDrivePath: item.cloudDrivePath } : {}),
    });
  }
  const sourceHash = item.sourceHash || item.itemKey.replace(/^hash:/, '');
  const ext = item.format === 'pdf' ? 'pdf' : 'epub';
  const path = item.cloudDrivePath || `/Readest/books/${sourceHash}/book.${ext}`;
  const name = path.split('/').pop() || `${item.title || 'book'}.${ext}`;
  return {
    sourceHash,
    path,
    name,
    title: item.title || '未命名书籍',
    author: item.author ?? '',
    coverPath: `/Readest/books/${sourceHash}/cover.png`,
  };
};

interface PersonalShelfState {
  scopeKey: string | null;
  folders: PersonalShelfFolder[];
  cloudItems: PersonalShelfItem[];
  localBookFolders: Record<string, number>;
  activeFolderId: number | null;
  loaded: boolean;
  syncing: boolean;
  error: string | null;
  hydrateFromCache: () => void;
  syncFromServer: () => Promise<void>;
  setActiveFolderId: (folderId: number | null) => void;
  createFolder: (name: string) => Promise<PersonalShelfFolder>;
  renameFolder: (folderId: number, name: string) => Promise<PersonalShelfFolder>;
  deleteFolder: (folderId: number) => Promise<void>;
  addCloudBook: (book: CloudShelfBook, folderId?: number | null) => Promise<PersonalShelfItem>;
  moveCloudItem: (itemId: number, folderId: number | null) => Promise<PersonalShelfItem>;
  removeCloudItem: (itemId: number) => Promise<void>;
  moveLocalBook: (bookHash: string, folderId: number | null) => void;
  removeLocalBookMapping: (bookHash: string) => void;
  findCloudItemForBook: (book: CloudShelfBook) => PersonalShelfItem | undefined;
}

export const usePersonalShelfStore = create<PersonalShelfState>((set, get) => ({
  scopeKey: null,
  folders: [],
  cloudItems: [],
  localBookFolders: {},
  activeFolderId: null,
  loaded: false,
  syncing: false,
  error: null,

  hydrateFromCache: () => {
    const nextScopeKey = getStorageScopeKey();
    const cached = readShelfCache();
    const localBookFolders = readLocalBookFolders();
    const validFolderIds = new Set(cached.folders.map((f) => f.id));
    const currentActive = get().activeFolderId;
    set({
      scopeKey: nextScopeKey,
      folders: cached.folders,
      cloudItems: cached.items,
      localBookFolders,
      activeFolderId:
        currentActive !== null && validFolderIds.has(currentActive) ? currentActive : null,
      loaded: true,
      syncing: false,
      error: null,
    });
  },

  syncFromServer: async () => {
    const nextScopeKey = getStorageScopeKey();
    const cached = readShelfCache();
    const localBookFolders = readLocalBookFolders();
    if (!get().loaded || get().scopeKey !== nextScopeKey) {
      const validFolderIds = new Set(cached.folders.map((f) => f.id));
      const currentActive = get().activeFolderId;
      set({
        scopeKey: nextScopeKey,
        folders: cached.folders,
        cloudItems: cached.items,
        localBookFolders,
        activeFolderId:
          currentActive !== null && validFolderIds.has(currentActive) ? currentActive : null,
        loaded: true,
        syncing: false,
        error: null,
      });
    }
    if (!hasPersonalShelfSyncSession()) {
      return;
    }
    set({ syncing: true, error: null });
    try {
      const snapshot = await fetchPersonalShelf();
      const validFolderIds = new Set(snapshot.folders.map((f) => f.id));
      const cleanedLocalMap: Record<string, number> = {};
      for (const [hash, folderId] of Object.entries(get().localBookFolders)) {
        if (validFolderIds.has(folderId)) {
          cleanedLocalMap[hash] = folderId;
        }
      }
      writeShelfCache({ folders: snapshot.folders, items: snapshot.items });
      writeLocalBookFolders(cleanedLocalMap);
      const currentActive = get().activeFolderId;
      set({
        folders: snapshot.folders,
        cloudItems: snapshot.items,
        localBookFolders: cleanedLocalMap,
        activeFolderId:
          currentActive !== null && validFolderIds.has(currentActive) ? currentActive : null,
        loaded: true,
        syncing: false,
        error: null,
      });
    } catch (err) {
      set({
        syncing: false,
        error: err instanceof Error ? err.message : '同步个人书架失败',
      });
    }
  },

  setActiveFolderId: (folderId) => set({ activeFolderId: folderId }),

  createFolder: async (rawName) => {
    const name = rawName.trim();
    if (!name) throw new Error('文件夹名称不能为空');
    if (name.includes('/')) throw new Error('文件夹名称不能包含斜杠');

    if (hasPersonalShelfSyncSession()) {
      const created = await createPersonalShelfFolder(name);
      const folders = [...get().folders.filter((f) => f.id !== created.id), created];
      writeShelfCache({ folders, items: get().cloudItems });
      set({ folders, error: null });
      return created;
    }

    const existing = get().folders;
    if (existing.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('已存在同名文件夹');
    }
    const minId = existing.reduce((min, f) => Math.min(min, f.id), 0);
    const localFolder: PersonalShelfFolder = {
      id: minId - 1,
      name,
      sortOrder: existing.length,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const folders = [...existing, localFolder];
    writeShelfCache({ folders, items: get().cloudItems });
    set({ folders, error: null });
    return localFolder;
  },

  renameFolder: async (folderId, rawName) => {
    const name = rawName.trim();
    if (!name) throw new Error('文件夹名称不能为空');
    if (name.includes('/')) throw new Error('文件夹名称不能包含斜杠');

    if (hasPersonalShelfSyncSession() && folderId > 0) {
      const updated = await renamePersonalShelfFolder(folderId, name);
      const folders = get().folders.map((f) => (f.id === folderId ? updated : f));
      writeShelfCache({ folders, items: get().cloudItems });
      set({ folders, error: null });
      return updated;
    }

    const existing = get().folders;
    if (existing.some((f) => f.id !== folderId && f.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('已存在同名文件夹');
    }
    let updatedFolder: PersonalShelfFolder | undefined;
    const folders = existing.map((f) => {
      if (f.id === folderId) {
        updatedFolder = { ...f, name, updatedAt: new Date().toISOString() };
        return updatedFolder;
      }
      return f;
    });
    if (!updatedFolder) throw new Error('文件夹不存在');
    writeShelfCache({ folders, items: get().cloudItems });
    set({ folders, error: null });
    return updatedFolder;
  },

  deleteFolder: async (folderId) => {
    if (hasPersonalShelfSyncSession() && folderId > 0) {
      await deletePersonalShelfFolder(folderId);
    }
    const folders = get().folders.filter((f) => f.id !== folderId);
    const cloudItems = get().cloudItems.map((item) =>
      item.folderId === folderId ? { ...item, folderId: null } : item,
    );
    const localBookFolders: Record<string, number> = {};
    for (const [hash, fid] of Object.entries(get().localBookFolders)) {
      if (fid !== folderId) localBookFolders[hash] = fid;
    }
    writeShelfCache({ folders, items: cloudItems });
    writeLocalBookFolders(localBookFolders);
    set({
      folders,
      cloudItems,
      localBookFolders,
      activeFolderId: get().activeFolderId === folderId ? null : get().activeFolderId,
      error: null,
    });
  },

  addCloudBook: async (book, folderId = null) => {
    const format = book.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'epub';
    if (hasPersonalShelfSyncSession()) {
      const saved = await addCloudBookToPersonalShelf({
        bookId: book.bookId ?? null,
        sourceHash: book.sourceHash,
        cloudDrivePath: book.path,
        title: book.title,
        author: book.author,
        format,
        folderId,
      });
      const cloudItems = [saved, ...get().cloudItems.filter((item) => item.id !== saved.id)];
      writeShelfCache({ folders: get().folders, items: cloudItems });
      set({ cloudItems, error: null });
      return saved;
    }

    const itemKey = buildPersonalShelfItemKey(book);
    const existing = get().cloudItems.find((item) => item.itemKey === itemKey);
    const minId = get().cloudItems.reduce((min, item) => Math.min(min, item.id), 0);
    const saved: PersonalShelfItem = {
      id: existing ? existing.id : minId - 1,
      itemKey,
      bookId: book.bookId ?? null,
      sourceHash: book.sourceHash,
      cloudDrivePath: book.path,
      title: book.title,
      author: book.author,
      format,
      folderId,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const cloudItems = [saved, ...get().cloudItems.filter((item) => item.itemKey !== itemKey)];
    writeShelfCache({ folders: get().folders, items: cloudItems });
    set({ cloudItems, error: null });
    return saved;
  },

  moveCloudItem: async (itemId, folderId) => {
    if (hasPersonalShelfSyncSession() && itemId > 0) {
      const updated = await movePersonalShelfItem(itemId, folderId);
      const cloudItems = get().cloudItems.map((item) => (item.id === itemId ? updated : item));
      writeShelfCache({ folders: get().folders, items: cloudItems });
      set({ cloudItems, error: null });
      return updated;
    }

    let updatedItem: PersonalShelfItem | undefined;
    const cloudItems = get().cloudItems.map((item) => {
      if (item.id === itemId) {
        updatedItem = { ...item, folderId, updatedAt: new Date().toISOString() };
        return updatedItem;
      }
      return item;
    });
    if (!updatedItem) throw new Error('书架条目不存在');
    writeShelfCache({ folders: get().folders, items: cloudItems });
    set({ cloudItems, error: null });
    return updatedItem;
  },

  removeCloudItem: async (itemId) => {
    if (hasPersonalShelfSyncSession() && itemId > 0) {
      await removePersonalShelfItem(itemId);
    }
    const cloudItems = get().cloudItems.filter((item) => item.id !== itemId);
    writeShelfCache({ folders: get().folders, items: cloudItems });
    set({ cloudItems, error: null });
  },

  moveLocalBook: (bookHash, folderId) => {
    const next = { ...get().localBookFolders };
    if (folderId === null) {
      delete next[bookHash];
    } else {
      next[bookHash] = folderId;
    }
    writeLocalBookFolders(next);
    set({ localBookFolders: next });
  },

  removeLocalBookMapping: (bookHash) => {
    if (!(bookHash in get().localBookFolders)) return;
    const next = { ...get().localBookFolders };
    delete next[bookHash];
    writeLocalBookFolders(next);
    set({ localBookFolders: next });
  },

  findCloudItemForBook: (book) => {
    const key = buildPersonalShelfItemKey(book);
    return get().cloudItems.find(
      (item) =>
        item.itemKey === key ||
        (typeof book.bookId === 'number' && item.bookId === book.bookId) ||
        (book.sourceHash && item.sourceHash === book.sourceHash),
    );
  },
}));
