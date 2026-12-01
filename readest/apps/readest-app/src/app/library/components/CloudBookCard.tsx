import { useEffect, useRef, useState } from 'react';
import BookCover from '@/components/BookCover';
import { loadCloudBookCover, type CloudShelfBook } from '@/services/cloudBooks';
import type { Book } from '@/types/book';

export default function CloudBookCard({
  source,
  disabled,
  loading,
  onOpen,
}: {
  source: CloudShelfBook;
  disabled: boolean;
  loading: boolean;
  onOpen: () => void;
}) {
  const element = useRef<HTMLButtonElement>(null);
  const [cover, setCover] = useState<string>();
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    const load = () => {
      void loadCloudBookCover(source)
        .then((blob) => {
          if (!active || !blob) return;
          url = URL.createObjectURL(blob);
          setCover(url);
        })
        .catch(() => {
          /* The title cover remains usable when artwork is unavailable. */
        });
    };
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              observer?.disconnect();
              load();
            }
          });
    if (observer && element.current) observer.observe(element.current);
    else load();
    return () => {
      active = false;
      observer?.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [source]);
  const book: Book = {
    hash: `gdrive_${source.sourceHash}`,
    format: 'EPUB',
    title: source.title,
    author: source.author,
    createdAt: 0,
    updatedAt: 0,
    coverImageUrl: cover,
  };
  return (
    <button
      ref={element}
      type='button'
      aria-label={source.title}
      aria-busy={loading}
      disabled={disabled}
      onClick={onOpen}
      className='group min-w-0 rounded-lg p-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait'
    >
      <div className='eink-bordered border-base-300 relative aspect-[2/3] overflow-hidden rounded-md border shadow-sm transition-transform duration-150 group-hover:-translate-y-0.5'>
        <BookCover book={book} showSpine imageClassName='bg-neutral!' />
        {loading && (
          <div className='bg-base-100/75 absolute inset-0 flex items-center justify-center'>
            <span className='loading loading-spinner loading-sm' />
          </div>
        )}
      </div>
      <p className='mt-2 line-clamp-2 text-sm font-medium leading-snug'>
        {source.title}
        {source.indexReady && (
          <span
            aria-hidden='true'
            className='bg-primary ms-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle'
          />
        )}
      </p>
      <p className='text-base-content/60 mt-1 truncate text-xs'>{source.author}</p>
    </button>
  );
}
