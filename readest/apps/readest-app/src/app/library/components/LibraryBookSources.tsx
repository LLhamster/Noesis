import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MdArrowBack,
  MdOutlineCloud,
  MdOutlineForum,
  MdOutlineLibraryBooks,
  MdRefresh,
} from 'react-icons/md';
import { useAuth } from '@/context/AuthContext';
import { useEnv } from '@/context/EnvContext';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import { getReadingAssistantSession } from '@/services/readingAssistant/client';
import {
  classifyOtherReadingAssistantBooks,
  createReadingAssistantCategory,
  deleteReadingAssistantCategory,
  listReadingAssistantCategories,
  reclassifyAllReadingAssistantBooks,
  updateReadingAssistantBookCategory,
  updateReadingAssistantCategory,
  type BookStorageTarget,
  type RemoteCategory,
} from '@/services/readingAssistant/library';
import type { Book } from '@/types/book';
import { useSettingsStore } from '@/store/settingsStore';
import { useLibraryStore } from '@/store/libraryStore';
import { usePersonalShelfStore } from '@/store/personalShelfStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useAppRouter } from '@/hooks/useAppRouter';
import { navigateToReader } from '@/utils/nav';
import ReadingAssistantBookSync from '@/components/settings/integrations/ReadingAssistantBookSync';
import {
  getCachedCloudBookshelf,
  loadBackendCloudBooksPage,
  loadBackendRecentCloudBooks,
  loadCloudBookshelf,
  openCloudBookOnline,
  type CloudShelfBook,
} from '@/services/cloudBooks';
import {
  getCloudReadingHashes,
  hasMeaningfulReadingProgress,
} from '@/services/cloudBooksCache';
import CloudBookCard from './CloudBookCard';
import CloudCategoryView, { getCategoryIcon } from './CloudCategoryView';
import PersonalFolderPickerModal from './PersonalFolderPickerModal';
import ThoughtHarnessView from './ThoughtHarnessView';

export type LibrarySourceTab = BookStorageTarget | 'thought';
const SOURCE_TAB_ORDER: LibrarySourceTab[] = ['local', 'gdrive', 'thought'];

// Module-level stale-while-revalidate caches so returning from `/reader` back
// to `/library?source=gdrive` (or a specific `?category=X`) paints immediately
// on frame 1 instead of flashing empty while waiting for sequential API calls.
let cachedAdminCategories: RemoteCategory[] = [];
let cachedAdminRecentBooks: CloudShelfBook[] = [];
const cachedAdminCategoryPages = new Map<string, { books: CloudShelfBook[]; hasNext: boolean }>();

const getAdminPageCacheKey = (categoryId: number | undefined, sort: CloudSort) =>
  `${categoryId ?? 'all'}:${sort}`;

const getInitialPendingCategoryId = (): number | null => {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('category');
  const parsed = raw ? Number(raw) : Number.NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

type CloudFilter = 'all' | 'reading' | 'unread';
type CloudSort = 'recent' | 'title';
const VISIBLE_BATCH = 24;
const BACKEND_PAGE_SIZE = 24;

const collectReadingHashes = (books: CloudShelfBook[], library: Book[]): Set<string> => {
  const hashes = getCloudReadingHashes();
  for (const book of books) {
    if (book.hasProgress) hashes.add(book.sourceHash);
  }
  for (const localBook of library) {
    if (!localBook.deletedAt && hasMeaningfulReadingProgress(localBook.progress)) {
      hashes.add(localBook.hash);
    }
  }
  return hashes;
};

export default function LibraryBookSources({
  source,
  onSourceChange,
  query = '',
  onClearSearch,
  bottomInset = 0,
}: {
  source: LibrarySourceTab;
  query?: string;
  onClearSearch?: () => void;
  bottomInset?: number;
  onSourceChange: (source: LibrarySourceTab) => void;
}) {
  const _ = useTranslation();
  const router = useAppRouter();
  const { appService } = useEnv();
  const { isAdmin } = useAuth();
  const account = useSettingsStore((state) => state.settings.googleDrive?.accountLabel);
  const hasCloudAccess = isAdmin ? !!getReadingAssistantSession() : !!account;
  const library = useLibraryStore((state) => state.library);
  const personalCloudItems = usePersonalShelfStore((state) => state.cloudItems);
  const syncPersonalShelf = usePersonalShelfStore((state) => state.syncFromServer);
  const addCloudBookToPersonalShelf = usePersonalShelfStore((state) => state.addCloudBook);
  const findCloudItemForBook = usePersonalShelfStore((state) => state.findCloudItemForBook);
  const [shelfPickerBook, setShelfPickerBook] = useState<CloudShelfBook | null>(null);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [books, setBooks] = useState<CloudShelfBook[]>(() =>
    isAdmin ? [] : (getCachedCloudBookshelf() ?? []),
  );
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [opening, setOpening] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState<CloudFilter>('all');
  const [sort, setSort] = useState<CloudSort>('recent');
  const [visibleCount, setVisibleCount] = useState(VISIBLE_BATCH);

  // Admin categorized cloud bookshelf state (hydrated from memory cache on return from /reader)
  const initialPendingCategoryId = useMemo(() => getInitialPendingCategoryId(), []);
  const initialSelectedCategory = useMemo(
    () =>
      initialPendingCategoryId !== null
        ? (cachedAdminCategories.find((cat) => cat.id === initialPendingCategoryId) ?? null)
        : null,
    [initialPendingCategoryId],
  );
  const initialCachedPage = useMemo(() => {
    if (!initialSelectedCategory) return null;
    return (
      cachedAdminCategoryPages.get(getAdminPageCacheKey(initialSelectedCategory.id, 'recent')) ??
      null
    );
  }, [initialSelectedCategory]);
  const [categories, setCategories] = useState<RemoteCategory[]>(() => cachedAdminCategories);
  const [recentBooks, setRecentBooks] = useState<CloudShelfBook[]>(() => cachedAdminRecentBooks);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [classifying, setClassifying] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<RemoteCategory | null>(
    () => initialSelectedCategory,
  );
  const [pagedBooks, setPagedBooks] = useState<CloudShelfBook[]>(
    () => initialCachedPage?.books ?? [],
  );
  const [pagedLoading, setPagedLoading] = useState(false);
  const [pagedHasNext, setPagedHasNext] = useState(() => initialCachedPage?.hasNext ?? false);
  const [pagedPage, setPagedPage] = useState(0);
  const [debouncedQuery, setDebouncedQuery] = useState(query.trim());

  const openAbortRef = useRef<AbortController | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const pagedRequestIdRef = useRef(0);
  const prevSourceRef = useRef<LibrarySourceTab>(source);
  const sourceNavDirection = useMemo(() => {
    const prevIdx = SOURCE_TAB_ORDER.indexOf(prevSourceRef.current);
    const nextIdx = SOURCE_TAB_ORDER.indexOf(source);
    if (prevIdx === nextIdx) return 'none' as const;
    return nextIdx > prevIdx ? ('forward' as const) : ('back' as const);
  }, [source]);
  useEffect(() => {
    prevSourceRef.current = source;
  }, [source]);
  const sourceAnimClass =
    sourceNavDirection === 'forward'
      ? 'thought-push-forward'
      : sourceNavDirection === 'back'
        ? 'thought-push-back'
        : 'thought-view-enter';
  const pendingCategoryIdRef = useRef<number | null>(
    initialSelectedCategory ? null : initialPendingCategoryId,
  );
  const readingHashes = useMemo(() => collectReadingHashes(books, library), [books, library]);

  const selectCategory = useCallback((category: RemoteCategory | null) => {
    pendingCategoryIdRef.current = null;
    setSelectedCategory(category);
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (category) {
      params.set('category', String(category.id));
    } else {
      params.delete('category');
    }
    const value = params.toString();
    window.history.replaceState(null, '', value ? `?${value}` : window.location.pathname);
    sessionStorage.setItem('lastLibraryParams', value);
  }, []);

  const cancelOpening = useCallback(() => {
    if (openAbortRef.current) {
      openAbortRef.current.abort();
      openAbortRef.current = null;
    }
    setOpening('');
  }, []);

  const handleBackKey = useCallback(() => {
    if (opening) {
      cancelOpening();
    } else if (query.trim() || debouncedQuery) {
      onClearSearch?.();
    } else if (selectedCategory) {
      selectCategory(null);
    }
  }, [
    opening,
    cancelOpening,
    query,
    debouncedQuery,
    onClearSearch,
    selectedCategory,
    selectCategory,
  ]);

  useKeyDownActions({
    onCancel: handleBackKey,
    enabled:
      !!appService?.isAndroidApp &&
      source === 'gdrive' &&
      (!!opening || !!query.trim() || !!debouncedQuery || selectedCategory !== null),
  });

  useEffect(() => () => openAbortRef.current?.abort(), []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (source === 'gdrive') {
      void syncPersonalShelf();
    }
  }, [source, syncPersonalShelf]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const loadAdminOverview = useCallback(async () => {
    if (!isAdmin || source !== 'gdrive' || !hasCloudAccess || !online) return;
    if (cachedAdminCategories.length === 0) {
      setCategoriesLoading(true);
    }
    setMessage('');
    try {
      const [cats, recent] = await Promise.all([
        listReadingAssistantCategories(),
        loadBackendRecentCloudBooks(12),
      ]);
      cachedAdminCategories = cats;
      cachedAdminRecentBooks = recent;
      setCategories(cats);
      setRecentBooks(recent);
      setSelectedCategory((prev) => {
        if (prev) return cats.find((cat) => cat.id === prev.id) ?? null;
        const pendingId = pendingCategoryIdRef.current;
        if (pendingId !== null) {
          pendingCategoryIdRef.current = null;
          return cats.find((cat) => cat.id === pendingId) ?? null;
        }
        return null;
      });
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : 'Could not load cloud categories.');
    } finally {
      setCategoriesLoading(false);
    }
  }, [isAdmin, source, hasCloudAccess, online]);

  // Initial load for admin (categories + recent only) vs non-admin (personal Google Drive)
  useEffect(() => {
    let active = true;
    setMessage('');
    if (source !== 'gdrive' || !hasCloudAccess || !online) {
      if (!hasCloudAccess || !online) {
        if (!hasCloudAccess) {
          cachedAdminCategories = [];
          cachedAdminRecentBooks = [];
          cachedAdminCategoryPages.clear();
        }
        setBooks([]);
        setCategories([]);
        setRecentBooks([]);
        setSelectedCategory(null);
        setPagedBooks([]);
      }
      setLoading(false);
      setCategoriesLoading(false);
      return;
    }
    if (isAdmin) {
      void loadAdminOverview();
      return () => {
        active = false;
      };
    }
    const cached = getCachedCloudBookshelf();
    setBooks(cached ?? []);
    setLoading(true);
    void loadCloudBookshelf(false, (batch) => {
      if (active) setBooks(batch);
    })
      .then(
        (result) => {
          if (active) setBooks(result);
        },
        (error: unknown) => {
          if (active)
            setMessage(
              error instanceof Error ? error.message : 'Could not load the cloud bookshelf.',
            );
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [source, hasCloudAccess, online, isAdmin, loadAdminOverview]);

  const isAdminBookListView =
    isAdmin && source === 'gdrive' && (selectedCategory !== null || debouncedQuery.length > 0);

  const fetchAdminBooksPage = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!isAdmin || source !== 'gdrive' || !hasCloudAccess || !online) return;
      const requestId = ++pagedRequestIdRef.current;
      const cacheKey = !debouncedQuery
        ? getAdminPageCacheKey(selectedCategory?.id, sort)
        : null;
      const cached = !append && targetPage === 0 && cacheKey
        ? cachedAdminCategoryPages.get(cacheKey)
        : undefined;
      if (cached) {
        setPagedBooks(cached.books);
        setPagedHasNext(cached.hasNext);
      } else {
        setPagedLoading(true);
      }
      setMessage('');
      try {
        const result = await loadBackendCloudBooksPage({
          page: targetPage,
          pageSize: BACKEND_PAGE_SIZE,
          categoryId: debouncedQuery ? undefined : selectedCategory?.id,
          query: debouncedQuery || undefined,
          sortBy: sort === 'title' ? 'title' : 'updatedAt',
          order: sort === 'title' ? 'asc' : 'desc',
        });
        if (requestId !== pagedRequestIdRef.current) return;
        if (cacheKey && targetPage === 0 && !append) {
          cachedAdminCategoryPages.set(cacheKey, {
            books: result.books,
            hasNext: result.hasNext,
          });
        }
        setPagedBooks((prev) => {
          if (!append) return result.books;
          const seen = new Set(prev.map((item) => item.path));
          const merged = [...prev];
          for (const item of result.books) {
            if (!seen.has(item.path)) {
              seen.add(item.path);
              merged.push(item);
            }
          }
          return merged;
        });
        setPagedHasNext(result.hasNext);
        setPagedPage(targetPage);
      } catch (error: unknown) {
        if (requestId !== pagedRequestIdRef.current) return;
        setMessage(error instanceof Error ? error.message : 'Could not load the cloud bookshelf.');
      } finally {
        if (requestId === pagedRequestIdRef.current) {
          setPagedLoading(false);
        }
      }
    },
    [isAdmin, source, hasCloudAccess, online, debouncedQuery, selectedCategory?.id, sort],
  );

  // Fetch page 0 when entering a category, changing sort, or searching
  useEffect(() => {
    if (!isAdminBookListView) {
      setPagedBooks([]);
      setPagedHasNext(false);
      setPagedPage(0);
      return;
    }
    void fetchAdminBooksPage(0, false);
  }, [isAdminBookListView, fetchAdminBooksPage]);

  // Infinite scroll sentinel for admin category/search view
  useEffect(() => {
    if (!isAdminBookListView || !pagedHasNext || pagedLoading) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void fetchAdminBooksPage(pagedPage + 1, true);
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isAdminBookListView, pagedHasNext, pagedLoading, pagedPage, fetchAdminBooksPage]);

  const refresh = useCallback(async () => {
    if (source !== 'gdrive' || !hasCloudAccess || !online || loading || categoriesLoading) return;
    if (isAdmin) {
      await loadAdminOverview();
      if (isAdminBookListView) {
        await fetchAdminBooksPage(0, false);
      }
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      setBooks(await loadCloudBookshelf(true, setBooks));
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : 'Could not load the cloud bookshelf.');
    } finally {
      setLoading(false);
    }
  }, [
    source,
    hasCloudAccess,
    online,
    loading,
    categoriesLoading,
    isAdmin,
    loadAdminOverview,
    isAdminBookListView,
    fetchAdminBooksPage,
  ]);

  const completed = useCallback(async () => {
    if (source !== 'gdrive') return;
    if (isAdmin) {
      await loadAdminOverview();
      if (isAdminBookListView) {
        await fetchAdminBooksPage(0, false);
      }
      return;
    }
    setBooks(await loadCloudBookshelf(true, setBooks));
  }, [source, isAdmin, loadAdminOverview, isAdminBookListView, fetchAdminBooksPage]);

  const open = async (book: CloudShelfBook) => {
    if (opening) return;
    const controller = new AbortController();
    openAbortRef.current = controller;
    setOpening(book.path);
    setMessage('');
    try {
      const readingBook = await openCloudBookOnline(book, controller.signal);
      if (controller.signal.aborted) return;
      navigateToReader(router, [readingBook.hash]);
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        return;
      }
      setMessage(error instanceof Error ? error.message : 'Could not load the cloud bookshelf.');
    } finally {
      if (openAbortRef.current === controller) {
        openAbortRef.current = null;
        setOpening('');
      }
    }
  };

  const handleClassifyOther = useCallback(async () => {
    if (classifying) return;
    setClassifying(true);
    setMessage('');
    try {
      const result = await classifyOtherReadingAssistantBooks();
      if (result.totalCandidates === 0) {
        setMessage('「其他」分类下暂无待归类的书籍。');
      } else {
        setMessage(
          `AI 分类完成：处理 ${result.classifiedCount} 本，移出「其他」${result.movedCount} 本${result.failedCount > 0 ? `，失败 ${result.failedCount} 本` : ''}。`,
        );
      }
      await loadAdminOverview();
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : 'AI classification failed.');
    } finally {
      setClassifying(false);
    }
  }, [classifying, loadAdminOverview]);

  const handleReclassifyAll = useCallback(async () => {
    if (classifying) return;
    setClassifying(true);
    setMessage('正在对全库书籍执行 AI 重新分类，请稍候...');
    try {
      const result = await reclassifyAllReadingAssistantBooks();
      setMessage(
        `AI 全量重分类完成：处理 ${result.classifiedCount} 本${result.failedCount > 0 ? `，失败 ${result.failedCount} 本` : ''}。`,
      );
      await loadAdminOverview();
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : 'AI 全量重分类失败。');
    } finally {
      setClassifying(false);
    }
  }, [classifying, loadAdminOverview]);

  const handleCreateCategory = useCallback(
    async (input: { name: string; icon: string }) => {
      await createReadingAssistantCategory(input);
      await loadAdminOverview();
    },
    [loadAdminOverview],
  );

  const handleUpdateCategory = useCallback(
    async (categoryId: number, input: { name: string; icon: string }) => {
      await updateReadingAssistantCategory(categoryId, input);
      await loadAdminOverview();
    },
    [loadAdminOverview],
  );

  const handleDeleteCategory = useCallback(
    async (categoryId: number) => {
      await deleteReadingAssistantCategory(categoryId);
      await loadAdminOverview();
    },
    [loadAdminOverview],
  );

  const handleMoveBookCategory = useCallback(
    async (book: CloudShelfBook, nextCategoryId: number) => {
      if (!book.bookId) return;
      try {
        await updateReadingAssistantBookCategory(book.bookId, nextCategoryId);
        if (selectedCategory && !debouncedQuery && nextCategoryId !== selectedCategory.id) {
          setPagedBooks((prev) => prev.filter((item) => item.bookId !== book.bookId));
        } else {
          setPagedBooks((prev) =>
            prev.map((item) =>
              item.bookId === book.bookId ? { ...item, categoryId: nextCategoryId } : item,
            ),
          );
        }
        void loadAdminOverview();
      } catch (error: unknown) {
        setMessage(error instanceof Error ? error.message : 'Could not update book category.');
      }
    },
    [selectedCategory, debouncedQuery, loadAdminOverview],
  );

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = books.filter((book) => {
      if (q && !`${book.title} ${book.author}`.toLowerCase().includes(q)) return false;
      if (filter === 'reading') return readingHashes.has(book.sourceHash);
      if (filter === 'unread') return !readingHashes.has(book.sourceHash);
      return true;
    });
    if (sort === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [books, query, filter, sort, readingHashes]);
  const visibleBooks = filteredBooks.slice(0, visibleCount);
  const hasMore = filteredBooks.length > visibleBooks.length;
  const isBusyLoading = loading || categoriesLoading || pagedLoading;

  return (
    <>
      {source !== 'thought' && (
        <section className='flex shrink-0 items-center justify-between px-6 py-2 sm:px-8'>
          <h1 className='text-base font-semibold'>
            {_(source === 'local' ? 'Personal bookshelf' : 'Cloud bookshelf')}
          </h1>
          <div className='flex items-center gap-1'>
            {opening && (
              <button
                type='button'
                onClick={cancelOpening}
                className='btn btn-ghost btn-sm eink-bordered text-xs'
              >
                {_('Cancel loading')}
              </button>
            )}
            {source === 'gdrive' && hasCloudAccess && online && (
              <button
                type='button'
                aria-label={_('Refresh cloud bookshelf')}
                title={_('Refresh cloud bookshelf')}
                disabled={isBusyLoading || syncing || !!opening}
                onClick={() => void refresh()}
                className='eink-bordered hover:bg-base-300 flex h-10 w-10 items-center justify-center rounded-full disabled:opacity-40'
              >
                <MdRefresh
                  aria-hidden='true'
                  className={`h-5 w-5 ${isBusyLoading ? 'animate-spin eink:animate-none' : ''}`}
                />
              </button>
            )}
            {isAdmin && (
              <ReadingAssistantBookSync
                key={source}
                target={source}
                iconOnly
                label={
                  source === 'local' ? 'Sync local books to backend' : 'Sync cloud books to backend'
                }
                busy={syncing || !!opening}
                onBusyChange={setSyncing}
                onComplete={completed}
              />
            )}
          </div>
        </section>
      )}
      {message && (
        <p role='status' className='text-warning px-6 py-2 text-sm break-words'>
          {_(message)}
        </p>
      )}
      {source === 'thought' && isAdmin && (
        <div key='source-thought' className={`${sourceAnimClass} flex min-h-0 flex-1 flex-col`}>
          <ThoughtHarnessView />
        </div>
      )}
      {source === 'gdrive' && (
        <section
          key='source-gdrive'
          aria-label={_('Cloud bookshelf')}
          className={`${sourceAnimClass} min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-6`}
        >
          {!hasCloudAccess || !online ? (
            <p className='text-base-content/60 p-2 text-sm'>
              {_('Connect to Google Drive to read cloud books.')}
            </p>
          ) : isAdmin ? (
            isAdminBookListView ? (
              <div
                key={`cat-list-${selectedCategory?.id ?? 'search'}`}
                className='thought-push-forward mx-auto max-w-6xl'
              >
                <div className='border-base-300 mb-3 flex items-center justify-between border-b px-1 py-2'>
                  <div className='flex items-center gap-2'>
                    {!debouncedQuery && selectedCategory && (
                      <button
                        type='button'
                        onClick={() => selectCategory(null)}
                        className='btn btn-ghost btn-xs eink-bordered border-base-300/80 gap-1 rounded-full border px-2.5'
                      >
                        <MdArrowBack className='h-3.5 w-3.5' aria-hidden='true' />
                        返回分类
                      </button>
                    )}
                    {debouncedQuery ? (
                      <span className='text-sm font-semibold'>
                        搜索结果：{debouncedQuery}
                      </span>
                    ) : (
                      selectedCategory && (
                        <span className='flex items-center gap-1.5 text-sm font-semibold'>
                          {(() => {
                            const Icon = getCategoryIcon(selectedCategory.icon);
                            return <Icon className='h-4 w-4' aria-hidden='true' />;
                          })()}
                          {selectedCategory.name}
                          <span className='text-base-content/50 text-xs font-normal tabular-nums'>
                            ({selectedCategory.bookCount} 本)
                          </span>
                        </span>
                      )
                    )}
                  </div>
                  <button
                    type='button'
                    onClick={() => setSort((current) => (current === 'recent' ? 'title' : 'recent'))}
                    className='text-base-content/60 hover:text-base-content rounded-md px-2 py-1 text-xs transition-colors duration-150'
                  >
                    {sort === 'recent' ? '按最近' : '按书名'}
                  </button>
                </div>

                {pagedLoading && pagedBooks.length === 0 ? (
                  <div
                    role='status'
                    aria-label={_('Loading cloud books...')}
                    className='grid grid-cols-3 gap-x-2 gap-y-4 pt-2 sm:grid-cols-4 sm:gap-x-3 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8'
                  >
                    {Array.from({ length: 8 }, (_, i) => (
                      <div key={i} className='eink-bordered bg-base-300/50 aspect-[2/3] rounded-md' />
                    ))}
                  </div>
                ) : pagedBooks.length === 0 ? (
                  <p className='text-base-content/60 px-2 py-6 text-sm'>
                    {_('No matching books in this view.')}
                  </p>
                ) : (
                  <div className='grid grid-cols-3 items-start gap-x-2 gap-y-4 sm:grid-cols-4 sm:gap-x-3 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8'>
                    {pagedBooks.map((book) => {
                      const inShelf = Boolean(
                        personalCloudItems.length >= 0 && findCloudItemForBook(book),
                      );
                      return (
                        <CloudBookCard
                          key={book.path}
                          source={book}
                          loading={opening === book.path}
                          disabled={!!opening || syncing}
                          onOpen={() => void open(book)}
                          categories={categories}
                          onMoveCategory={(nextCatId) => void handleMoveBookCategory(book, nextCatId)}
                          inPersonalShelf={inShelf}
                          onAddToPersonalShelf={() => setShelfPickerBook(book)}
                        />
                      );
                    })}
                  </div>
                )}

                {pagedHasNext && <div ref={sentinelRef} className='h-8 w-full' aria-hidden='true' />}
                {pagedLoading && pagedBooks.length > 0 && (
                  <p
                    role='status'
                    aria-label={_('Loading more books...')}
                    className='text-base-content/60 px-2 py-4 text-center text-xs'
                  >
                    {_('Loading more books...')}
                  </p>
                )}
              </div>
            ) : (
              <div key='cat-overview' className='thought-push-back'>
                <CloudCategoryView
                  categories={categories}
                  recentBooks={recentBooks}
                  loading={categoriesLoading}
                  classifying={classifying}
                  opening={opening}
                  disabled={!!opening || syncing}
                  onSelectCategory={(cat) => selectCategory(cat)}
                  onOpenRecentBook={(book) => void open(book)}
                  onClassifyOther={handleClassifyOther}
                  onReclassifyAll={handleReclassifyAll}
                  onCreateCategory={handleCreateCategory}
                  onUpdateCategory={handleUpdateCategory}
                  onDeleteCategory={handleDeleteCategory}
                />
              </div>
            )
          ) : loading && books.length === 0 ? (
            <div
              role='status'
              aria-label={_('Loading cloud books...')}
              className='grid grid-cols-3 gap-4 pt-2 sm:grid-cols-4 lg:grid-cols-6'
            >
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className='eink-bordered bg-base-300/50 aspect-[2/3] rounded-md' />
              ))}
            </div>
          ) : books.length === 0 ? (
            <p className='text-base-content/60 p-2 text-sm'>
              {_('No EPUB books found in the cloud bookshelf.')}
            </p>
          ) : (
            <>
              <div className='border-base-300 mb-3 flex items-center justify-between border-b px-2'>
                <div className='flex items-center gap-5' role='tablist' aria-label={_('Filter')}>
                  {(
                    [
                      ['all', 'All'],
                      ['reading', 'Reading'],
                      ['unread', 'Unread'],
                    ] as const
                  ).map(([value, label]) => {
                    const active = filter === value;
                    return (
                      <button
                        key={value}
                        type='button'
                        role='tab'
                        aria-selected={active}
                        onClick={() => {
                          setFilter(value);
                          setVisibleCount(VISIBLE_BATCH);
                        }}
                        className={`relative py-2 text-sm transition-colors ${active ? 'text-base-content font-semibold' : 'text-base-content/60 hover:text-base-content'}`}
                      >
                        {_(label)}
                        {active && (
                          <span className='bg-base-content absolute inset-x-0 bottom-0 h-0.5 rounded-full' />
                        )}
                      </button>
                    );
                  })}
                </div>
                <button
                  type='button'
                  onClick={() => setSort((current) => (current === 'recent' ? 'title' : 'recent'))}
                  className='text-base-content/60 hover:text-base-content py-2 text-xs'
                >
                  {_(sort === 'recent' ? 'Recent' : 'Title')}
                </button>
              </div>
              {filteredBooks.length === 0 ? (
                <p className='text-base-content/60 px-2 py-6 text-sm'>
                  {_('No matching books in this view.')}
                </p>
              ) : (
                <div className='grid grid-cols-3 items-start gap-x-2 gap-y-4 sm:grid-cols-4 sm:gap-x-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7'>
                  {visibleBooks.map((book) => {
                    const inShelf = Boolean(
                      personalCloudItems.length >= 0 && findCloudItemForBook(book),
                    );
                    return (
                      <CloudBookCard
                        key={book.path}
                        source={book}
                        loading={opening === book.path}
                        disabled={!!opening || syncing}
                        onOpen={() => void open(book)}
                        inPersonalShelf={inShelf}
                        onAddToPersonalShelf={() => setShelfPickerBook(book)}
                      />
                    );
                  })}
                </div>
              )}
              {hasMore && (
                <div className='flex justify-center pt-4'>
                  <button
                    type='button'
                    onClick={() => setVisibleCount((count) => count + VISIBLE_BATCH)}
                    className='btn btn-outline btn-sm'
                  >
                    {_('Load more')}
                  </button>
                </div>
              )}
              {loading && (
                <p
                  role='status'
                  aria-label={_('Loading more books...')}
                  className='text-base-content/60 px-2 py-4 text-center text-xs'
                >
                  {_('Loading more books...')}
                </p>
              )}
            </>
          )}
        </section>
      )}
      <nav
        aria-label={_('Bookshelf source')}
        className='border-base-300 bg-base-200 order-last flex shrink-0 justify-center border-t px-4 pt-2'
        style={{ paddingBottom: Math.max(8, bottomInset) }}
      >
        {(() => {
          const tabs = [
            ['local', MdOutlineLibraryBooks, 'Personal bookshelf'],
            ['gdrive', MdOutlineCloud, 'Cloud bookshelf'],
            ...(isAdmin ? ([['thought', MdOutlineForum, '思辨']] as const) : []),
          ] as const;
          const activeIndex = Math.max(
            0,
            tabs.findIndex(([value]) => value === source),
          );
          return (
            <div className='eink-bordered bg-base-300/45 relative inline-grid auto-cols-fr grid-flow-col items-center rounded-full p-1'>
              <span
                aria-hidden='true'
                className='apple-ease bg-base-content pointer-events-none absolute inset-y-1 start-1 rounded-full transition-transform duration-300 eink:transition-none'
                style={{
                  width: `calc((100% - 0.5rem) / ${tabs.length})`,
                  transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
                }}
              />
              {tabs.map(([value, Icon, label]) => {
                const active = source === value;
                return (
                  <button
                    key={value}
                    type='button'
                    title={value === 'thought' ? label : _(label)}
                    aria-label={value === 'thought' ? label : _(label)}
                    aria-pressed={active}
                    disabled={syncing}
                    onClick={() => {
                      cancelOpening();
                      onSourceChange(value);
                    }}
                    className={`relative z-10 flex h-11 w-16 items-center justify-center rounded-full transition-colors duration-200 active:scale-[0.95] eink:transition-none eink:active:scale-100 ${
                      active ? 'text-base-100' : 'text-base-content/80 hover:text-base-content'
                    }`}
                  >
                    <Icon className='h-6 w-6' aria-hidden='true' />
                  </button>
                );
              })}
            </div>
          );
        })()}
      </nav>
      <PersonalFolderPickerModal
        isOpen={shelfPickerBook !== null}
        title={
          shelfPickerBook && findCloudItemForBook(shelfPickerBook)
            ? '调整个人书架文件夹'
            : '加入个人书架'
        }
        subtitle={shelfPickerBook?.title}
        currentFolderId={
          shelfPickerBook ? (findCloudItemForBook(shelfPickerBook)?.folderId ?? null) : null
        }
        confirmLabel={
          shelfPickerBook && findCloudItemForBook(shelfPickerBook) ? '保存位置' : '加入书架'
        }
        onClose={() => setShelfPickerBook(null)}
        onSelect={async (folderId) => {
          if (!shelfPickerBook) return;
          await addCloudBookToPersonalShelf(shelfPickerBook, folderId);
        }}
      />
    </>
  );
}
