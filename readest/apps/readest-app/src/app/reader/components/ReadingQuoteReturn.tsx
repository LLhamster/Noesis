import { useEffect, useState } from 'react';
import { XIcon } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { useReaderStore } from '@/store/readerStore';
import { Insets } from '@/types/misc';
import { eventDispatcher } from '@/utils/event';
import { navigateReadingPosition } from '@/services/readingAssistant/quoteNavigation';

export default function ReadingQuoteReturn({
  bookKey,
  gridInsets,
}: {
  bookKey: string;
  gridInsets: Insets;
}) {
  const _ = useTranslation();
  const getView = useReaderStore((state) => state.getView);
  const [position, setPosition] = useState<{ cfi: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const event = `reading-quote-return:${bookKey}`;
    const show = ({ detail }: CustomEvent<string | null>) => {
      setPosition(detail ? { cfi: detail } : null);
      setFailed(false);
    };
    eventDispatcher.on(event, show);
    return () => {
      eventDispatcher.off(event, show);
    };
  }, [bookKey]);

  useEffect(() => {
    if (!position) return;
    const timer = setTimeout(() => setPosition(null), 20000);
    return () => clearTimeout(timer);
  }, [position]);

  const returnToReading = async () => {
    const view = getView(bookKey);
    if (!view || !position || busy) return;
    setBusy(true);
    try {
      await navigateReadingPosition(view, position.cfi);
      setPosition((current) => (current === position ? null : current));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (!position) return null;
  return (
    <div
      className='pointer-events-none absolute bottom-0 left-0 right-0 z-40 flex justify-center'
      style={{
        paddingBottom: gridInsets.bottom + 12,
        paddingLeft: gridInsets.left + 12,
        paddingRight: gridInsets.right + 12,
      }}
    >
      <div className='eink-bordered bg-base-100 border-base-300 pointer-events-auto flex max-w-full items-center gap-1 rounded-xl border p-1 shadow-lg'>
        <div className='min-w-0'>
          <button
            type='button'
            className='btn btn-sm btn-ghost h-auto min-h-9 whitespace-normal'
            disabled={busy}
            onClick={() => void returnToReading()}
          >
            {_('Return to reading position')}
          </button>
          {failed && (
            <p role='status' className='px-2 text-sm'>
              {_('Could not return to the previous reading position.')}
            </p>
          )}
        </div>
        <button
          type='button'
          className='btn btn-circle btn-sm btn-ghost shrink-0'
          aria-label={_('Dismiss return to reading position')}
          onClick={() => setPosition(null)}
        >
          <XIcon className='size-4' aria-hidden='true' />
        </button>
      </div>
    </div>
  );
}
