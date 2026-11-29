import { useCallback, useEffect, useState } from 'react';
import { MdOutlineCloud, MdOutlineLibraryBooks } from 'react-icons/md';
import type { BookStorageTarget } from '@/services/readingAssistant/library';
import { useSettingsStore } from '@/store/settingsStore';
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
import CloudBookCard from './CloudBookCard';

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
  const account = useSettingsStore((state) => state.settings.googleDrive?.accountLabel);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [books, setBooks] = useState<CloudShelfBook[]>(() => getCachedCloudBookshelf() ?? []);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [opening, setOpening] = useState('');
  const [message, setMessage] = useState('');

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
    if (source !== 'gdrive' || !account || !online) {
      if (!account || !online) setBooks([]);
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
  }, [source, account, online]);
  const completed = useCallback(async () => {
    if (source === 'gdrive') setBooks(await loadCloudBookshelf(true, setBooks));
  }, [source]);
  const open = async (book: CloudShelfBook) => {
    if (opening) return;
    setOpening(book.path);
    setMessage('');
    try {
      const readingBook = await openCloudBookOnline(book);
      navigateToReader(router, [readingBook.hash]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load the cloud bookshelf.');
    } finally {
      setOpening('');
    }
  };
  return (
    <>
      <section className='flex shrink-0 items-center justify-between px-6 py-2 sm:px-8'>
        <h1 className='text-base font-semibold'>
          {_(source === 'local' ? 'Local bookshelf' : 'Cloud bookshelf')}
        </h1>
        <ReadingAssistantBookSync
          key={source}
          target={source}
          iconOnly
          label={source === 'local' ? 'Sync local books to backend' : 'Sync cloud books to backend'}
          busy={syncing || !!opening}
          onBusyChange={setSyncing}
          onComplete={completed}
        />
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
          {!account || !online ? (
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
              <div className='grid grid-cols-3 items-start gap-x-2 gap-y-4 sm:grid-cols-4 sm:gap-x-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7'>
                {books
                  .filter((book) =>
                    `${book.title} ${book.author}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((book) => (
                    <CloudBookCard
                      key={book.path}
                      source={book}
                      loading={opening === book.path}
                      disabled={!!opening || syncing}
                      onOpen={() => void open(book)}
                    />
                  ))}
              </div>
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
              disabled={syncing || !!opening}
              onClick={() => onSourceChange(value)}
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
