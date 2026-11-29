import { MdSync, MdClose } from 'react-icons/md';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import type { BookStorageTarget } from '@/services/readingAssistant/library';
import { syncBooksToBackend } from '@/services/readingAssistant/bookSync';
import { SettingsRow } from '../primitives';

export default function ReadingAssistantBookSync({
  target,
  busy,
  onBusyChange,
  onComplete,
  compact = false,
  iconOnly = false,
  label = 'Sync books to backend',
}: {
  target: BookStorageTarget;
  compact?: boolean;
  iconOnly?: boolean;
  label?: string;
  busy: boolean;
  onBusyChange: (value: boolean) => void;
  onComplete: () => Promise<void>;
}) {
  const _ = useTranslation();
  const controller = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const [failures, setFailures] = useState<string[]>([]);
  useEffect(() => () => controller.current?.abort(), [target]);

  const sync = async () => {
    if (controller.current) return;
    const active = new AbortController();
    controller.current = active;
    setRunning(true);
    onBusyChange(true);
    setStatus(_('Scanning book files...'));
    setFailures([]);
    try {
      const result = await syncBooksToBackend(
        target,
        ({ current, total, name }) => {
          setStatus(_('Syncing book {{current}} of {{total}}: {{name}}', { current, total, name }));
        },
        active.signal,
      );
      setStatus(
        result.cancelled
          ? _('Book sync cancelled. You can retry to continue.')
          : _(
              'Book sync complete: {{imported}} registered, {{indexed}} indexed, {{skipped}} already ready, {{failed}} failed.',
              {
                imported: result.imported,
                indexed: result.indexed,
                skipped: result.skipped,
                failed: result.failures.length,
              },
            ),
      );
      setFailures(result.failures.map(({ name, message }) => `${name}: ${_(message)}`));
      await onComplete();
    } catch (error) {
      setStatus(error instanceof Error ? _(error.message) : _('Could not sync books.'));
    } finally {
      controller.current = null;
      setRunning(false);
      onBusyChange(false);
    }
  };
  if (iconOnly)
    return (
      <div className='relative'>
        <button
          type='button'
          aria-label={_(label)}
          title={_(label)}
          disabled={busy || running}
          className='eink-bordered hover:bg-base-300 flex h-10 w-10 items-center justify-center rounded-full disabled:opacity-40'
          onClick={() => void sync()}
        >
          <MdSync
            aria-hidden='true'
            className={`h-5 w-5 ${running ? 'animate-spin eink:animate-none' : ''}`}
          />
        </button>
        {status && (
          <div className='eink-bordered bg-base-100 border-base-300 absolute end-0 top-12 z-50 w-72 max-w-[calc(100vw-3rem)] rounded-xl border p-4 text-sm'>
            <div className='flex items-start gap-2'>
              <p role='status' className='min-w-0 flex-1 break-words'>
                {status}
              </p>
              {!running && (
                <button
                  type='button'
                  aria-label={_('Close')}
                  className='hover:bg-base-300 rounded-full p-1'
                  onClick={() => {
                    setStatus('');
                    setFailures([]);
                  }}
                >
                  <MdClose />
                </button>
              )}
            </div>
            {running && (
              <button
                type='button'
                className='btn btn-outline btn-sm mt-3'
                onClick={() => controller.current?.abort()}
              >
                {_('Cancel sync')}
              </button>
            )}
            {failures.length > 0 && (
              <ul className='text-warning mt-2 max-h-32 overflow-y-auto break-words'>
                {failures.map((failure, i) => (
                  <li key={`${i}-${failure}`}>{failure}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  const content = (
    <>
      <SettingsRow
        label={compact ? '' : _(label)}
        description={
          compact
            ? undefined
            : _(
                'Register EPUB books and prepare missing AI indexes. Reading progress and annotations are not included.',
              )
        }
      >
        <button
          type='button'
          className='btn btn-contrast btn-sm shrink-0'
          disabled={busy || running}
          onClick={() => void sync()}
        >
          {running ? _('Syncing...') : _(label)}
        </button>
      </SettingsRow>
      {!compact && (
        <p className='text-base-content/65 px-4 pb-3 text-sm'>
          {_(
            'Only book files are synced here. Reading progress and annotations use your backend account.',
          )}
        </p>
      )}
      {running && (
        <div className='px-4 py-2'>
          <button
            type='button'
            className='btn btn-outline btn-sm'
            onClick={() => controller.current?.abort()}
          >
            {_('Cancel sync')}
          </button>
        </div>
      )}
      {status && (
        <p role='status' className='max-h-24 overflow-y-auto px-4 py-2 text-sm break-words'>
          {status}
        </p>
      )}
      {failures.length > 0 && (
        <ul className='text-warning max-h-32 overflow-y-auto px-4 py-2 text-sm break-words'>
          {failures.map((failure, index) => (
            <li key={`${index}-${failure}`}>{failure}</li>
          ))}
        </ul>
      )}
    </>
  );
  return compact ? <div className='min-w-0 space-y-1'>{content}</div> : content;
}
