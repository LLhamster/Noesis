import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MdOutlineCloud, MdOutlineLibraryBooks, MdRefresh } from 'react-icons/md';
import { useAuth } from '@/context/AuthContext';
import { getReadingAssistantSession } from '@/services/readingAssistant/client';
import type { BookStorageTarget } from '@/services/readingAssistant/library';
import type { Book } from '@/types/book';
import { useSettingsStore } from '@/store/settingsStore';
import { useLibraryStore } from '@/store/libraryStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useAppRouter } from '@/hooks/useAppRouter';
import { navigateToReader } from '@/utils/nav';
import ReadingAssistantBookSync from '@/components/settings/integrations/ReadingAssistantBookSync';
import {
  getCachedCloudBookshelf,
  loadCloudBookshelf,
  openCloudBookOnline,
  type CloudShelfBook,
} from '@/services/cloudBooks';
import {
  getCloudReadingHashes,
  hasMeaningfulReadingProgress,
} from '@/services/cloudBooksCache';
import CloudBookCard from './CloudBookCard';

type CloudFilter = 'all' | 'reading' | 'unread';
type CloudSort = 'recent' | 'title';
const VISIBLE_BATCH = 24;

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
  bottomInset = 0,
}: {
  source: BookStorageTarget;
  query?: string;
  bottomInset?: number;
  onSourceChange: (source: BookStorageTarget) => void;
}) {
  const _ = useTranslation();
  const router = useAppRouter();
  const { isAdmin } = useAuth();
  const account = useSettingsStore((state) => state.settings.googleDrive?.accountLabel);
  const hasCloudAccess = isAdmin ? !!getReadingAssistantSession() : !!account;
  const library = useLibraryStore((state) => state.library);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [books, setBooks] = useState<CloudShelfBook[]>(() => getCachedCloudBookshelf() ?? []);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [opening, setOpening] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState<CloudFilter>('all');
  const [sort, setSort] = useState<CloudSort>('recent');
  const [visibleCount, setVisibleCount] = useState(VISIBLE_BATCH);
  const openAbortRef = useRef<AbortController | null>(null);
  const readingHashes = useMemo(() => collectReadingHashes(books, library), [books, library]);

  const cancelOpening = useCallback(() => {
    if (openAbortRef.current) {
      openAbortRef.current.abort();
      openAbortRef.current = null;
    }
    setOpening('');
  }, []);

  useEffect(() => () => openAbortRef.current?.abort(), []);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  useEffect(() => {
    let active = true;
    setMessage('');
    if (source !== 'gdrive' || !hasCloudAccess || !online) {
      if (!hasCloudAccess || !online) setBooks([]);
      setLoading(false);
      return;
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
  }, [source, hasCloudAccess, online]);
  const refresh = useCallback(async () => {
    if (source !== 'gdrive' || !hasCloudAccess || !online || loading) return;
    setLoading(true);
    setMessage('');
    try {
      setBooks(await loadCloudBookshelf(true, setBooks));
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : 'Could not load the cloud bookshelf.');
    } finally {
      setLoading(false);
    }
  }, [source, hasCloudAccess, online, loading]);
  const completed = useCallback(async () => {
    if (source === 'gdrive') {
      setBooks(await loadCloudBookshelf(true, setBooks));
    }
  }, [source]);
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
  return (
    <>
      <section className='flex shrink-0 items-center justify-between px-6 py-2 sm:px-8'>
        <h1 className='text-base font-semibold'>
          {_(source === 'local' ? 'Local bookshelf' : 'Cloud bookshelf')}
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
              disabled={loading || syncing || !!opening}
              onClick={() => void refresh()}
              className='eink-bordered hover:bg-base-300 flex h-10 w-10 items-center justify-center rounded-full disabled:opacity-40'
            >
              <MdRefresh
                aria-hidden='true'
                className={`h-5 w-5 ${loading ? 'animate-spin eink:animate-none' : ''}`}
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
      {message && (
        <p role='status' className='text-warning px-6 py-2 text-sm break-words'>
          {_(message)}
        </p>
      )}
      {source === 'gdrive' && (
        <section
          aria-label={_('Cloud bookshelf')}
          className='min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-6'
        >
          {!hasCloudAccess || !online ? (
            <p className='text-base-content/60 p-2 text-sm'>
              {_('Connect to Google Drive to read cloud books.')}
            </p>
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
                  {visibleBooks.map((book) => (
                    <CloudBookCard
                      key={book.path}
                      source={book}
                      loading={opening === book.path}
                      disabled={!!opening || syncing}
                      onOpen={() => void open(book)}
                    />
                  ))}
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
        <div className='eink-bordered bg-base-300/45 flex items-center gap-2 rounded-full p-1'>
          {(
            [
              ['local', MdOutlineLibraryBooks, 'Local bookshelf'],
              ['gdrive', MdOutlineCloud, 'Cloud bookshelf'],
            ] as const
          ).map(([value, Icon, label]) => (
            <button
              key={value}
              type='button'
              title={_(label)}
              aria-label={_(label)}
              aria-pressed={source === value}
              disabled={syncing}
              onClick={() => {
                cancelOpening();
                onSourceChange(value);
              }}
              className={`flex h-11 w-16 items-center justify-center rounded-full transition-colors ${source === value ? 'bg-base-content text-base-100' : 'hover:bg-base-300'}`}
            >
              <Icon className='h-6 w-6' aria-hidden='true' />
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}
