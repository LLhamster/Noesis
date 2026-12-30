import { useEffect, useRef, useState } from 'react';
import { MdBookmarkAdd, MdBookmarkAdded, MdDriveFileMoveOutline } from 'react-icons/md';
import BookCover from '@/components/BookCover';
import { loadCloudBookCover, type CloudShelfBook } from '@/services/cloudBooks';
import type { RemoteCategory } from '@/services/readingAssistant/library';
import type { Book } from '@/types/book';

export default function CloudBookCard({
  source,
  disabled,
  loading,
  onOpen,
  categories,
  onMoveCategory,
  inPersonalShelf = false,
  onAddToPersonalShelf,
}: {
  source: CloudShelfBook;
  disabled: boolean;
  loading: boolean;
  onOpen: () => void;
  categories?: RemoteCategory[];
  onMoveCategory?: (categoryId: number) => void;
  inPersonalShelf?: boolean;
  onAddToPersonalShelf?: () => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState<string>();
  const [pickerOpen, setPickerOpen] = useState(false);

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

  useEffect(() => {
    if (!pickerOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (element.current && !element.current.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [pickerOpen]);

  const currentCategoryName =
    categories?.find((cat) => cat.id === source.categoryId)?.name ?? '未分类';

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
    <div ref={element} className='group relative flex min-w-0 flex-col rounded-lg p-1.5 text-start'>
      <button
        type='button'
        aria-label={source.title}
        aria-busy={loading}
        disabled={disabled}
        onClick={onOpen}
        className='min-w-0 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-content/20 disabled:cursor-wait'
      >
        <div className='eink-bordered border-base-300 group-hover:border-base-content/45 relative aspect-[2/3] overflow-hidden rounded-md border transition-colors duration-150'>
          <BookCover book={book} showSpine imageClassName='bg-neutral!' />
          {loading && (
            <div className='bg-base-100/75 absolute inset-0 flex items-center justify-center'>
              <span className='loading loading-spinner loading-sm' />
            </div>
          )}
        </div>
        <p className='mt-1.5 line-clamp-2 text-xs font-medium leading-snug'>
          {source.title}
          {source.indexReady && (
            <span
              aria-hidden='true'
              className='bg-primary ms-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle'
            />
          )}
        </p>
        <p className='text-base-content/60 mt-0.5 truncate text-xs'>{source.author}</p>
      </button>

      <div className='mt-1 flex items-center justify-between gap-1'>
        {categories && categories.length > 0 && onMoveCategory ? (
          <div className='relative min-w-0 flex-1'>
            <button
              type='button'
              disabled={disabled}
              aria-expanded={pickerOpen}
              aria-label={`切换 ${source.title} 分类`}
              onClick={() => setPickerOpen((prev) => !prev)}
              className='text-base-content/50 hover:text-base-content inline-flex max-w-full items-center gap-1 rounded py-0.5 text-[11px] transition-colors duration-150'
            >
              <MdDriveFileMoveOutline className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
              <span className='truncate'>{currentCategoryName}</span>
            </button>

            {pickerOpen && (
              <div
                role='menu'
                className='eink-bordered border-base-300 bg-base-100 absolute start-0 top-full z-30 mt-1 max-h-48 w-36 overflow-y-auto rounded-lg border p-1 shadow-md'
              >
                {categories.map((cat) => {
                  const active = cat.id === source.categoryId;
                  return (
                    <button
                      key={cat.id}
                      type='button'
                      role='menuitemradio'
                      aria-checked={active}
                      onClick={() => {
                        setPickerOpen(false);
                        if (!active) onMoveCategory(cat.id);
                      }}
                      className={`block w-full truncate rounded-md px-2 py-1 text-start text-xs transition-colors duration-150 ${
                        active
                          ? 'bg-base-content text-base-100 font-medium'
                          : 'text-base-content/80 hover:bg-base-200'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <span />
        )}

        {onAddToPersonalShelf && (
          <button
            type='button'
            disabled={disabled}
            onClick={onAddToPersonalShelf}
            aria-label={inPersonalShelf ? `${source.title} 已在个人书架` : `将 ${source.title} 加入个人书架`}
            title={inPersonalShelf ? '已在个人书架（点击调整文件夹）' : '加入个人书架'}
            className={`inline-flex shrink-0 items-center gap-0.5 rounded py-0.5 text-[11px] transition-colors duration-150 ${
              inPersonalShelf
                ? 'text-primary font-medium'
                : 'text-base-content/55 hover:text-base-content'
            }`}
          >
            {inPersonalShelf ? (
              <MdBookmarkAdded className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
            ) : (
              <MdBookmarkAdd className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
            )}
            <span>{inPersonalShelf ? '在书架' : '加书架'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
