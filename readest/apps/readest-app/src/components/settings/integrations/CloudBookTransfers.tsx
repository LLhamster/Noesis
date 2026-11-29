import { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { Book } from '@/types/book';
import type { BookStorageTarget } from '@/services/readingAssistant/library';
import {
  localShelfBooks,
  loadCloudBookshelf,
  uploadLocalBookToCloud,
  downloadCloudBookToLocal,
  type CloudShelfBook,
} from '@/services/cloudBooks';
import { SettingsRow } from '../primitives';

export default function CloudBookTransfers({ target }: { target: BookStorageTarget }) {
  const _ = useTranslation();
  const { appService } = useEnv();
  const account = useSettingsStore((state) => state.settings.googleDrive?.accountLabel);
  const [local, setLocal] = useState<Book[]>([]);
  const [cloud, setCloud] = useState<CloudShelfBook[]>([]);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setSelected('');
    setMessage('');
    setLocal([]);
    setCloud([]);
    if (!appService || !account) return;
    setBusy(true);
    const load = async () => {
      if (target === 'local') {
        const state = useLibraryStore.getState();
        const books = state.libraryLoaded ? state.library : await appService.loadLibraryBooks();
        const available = await localShelfBooks(appService, books);
        if (active) setLocal(available.filter((book) => book.format === 'EPUB'));
      } else {
        const books = await loadCloudBookshelf(refresh > 0);
        if (active) setCloud(books);
      }
    };
    void load()
      .catch((error: unknown) => {
        if (active)
          setMessage(error instanceof Error ? error.message : 'Could not transfer this book.');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [appService, target, account, refresh]);
  const transfer = async () => {
    if (busy || !selected) return;
    setBusy(true);
    setMessage('');
    try {
      if (target === 'local') {
        const book = local.find((book) => book.hash === selected);
        if (!book) return;
        await uploadLocalBookToCloud(book);
        setMessage('Book uploaded to the cloud bookshelf.');
      } else {
        const book = cloud.find((book) => book.path === selected);
        if (!book) return;
        await downloadCloudBookToLocal(book);
        setMessage('Book downloaded to the local bookshelf.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not transfer this book.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <fieldset disabled={busy || !account} className='min-w-0'>
      {!account && (
        <p className='px-4 py-3 text-sm'>{_('Connect Google Drive to transfer books.')}</p>
      )}
      <SettingsRow
        label={_(target === 'local' ? 'Upload to cloud bookshelf' : 'Download to local bookshelf')}
        align='start'
      >
        <div className='flex min-w-0 max-w-[65%] flex-col items-end gap-2 py-2'>
          <select
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            aria-label={_('Book to transfer')}
            className='select select-bordered eink-bordered w-full min-w-0 text-sm'
          >
            <option value=''>{_('Select a book')}</option>
            {target === 'local'
              ? local.map((book) => (
                  <option key={book.hash} value={book.hash}>
                    {book.title}
                  </option>
                ))
              : cloud.map((book) => (
                  <option key={book.path} value={book.path}>
                    {book.title}
                  </option>
                ))}
          </select>
          <div className='flex flex-wrap justify-end gap-2'>
            <button
              type='button'
              className='btn btn-outline btn-sm'
              onClick={() => setRefresh((value) => value + 1)}
            >
              {_('Refresh')}
            </button>
            <button
              type='button'
              disabled={!selected || busy || !account}
              className='btn btn-contrast btn-sm'
              onClick={() => void transfer()}
            >
              {_(target === 'local' ? 'Upload' : 'Download')}
            </button>
          </div>
        </div>
      </SettingsRow>
      {busy && (
        <p role='status' className='px-4 py-2 text-sm'>
          {_('Loading...')}
        </p>
      )}
      {message && (
        <p role='status' className='px-4 py-2 text-sm break-words'>
          {_(message)}
        </p>
      )}
    </fieldset>
  );
}
