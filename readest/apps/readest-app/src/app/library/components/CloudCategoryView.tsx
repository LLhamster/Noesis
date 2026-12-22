import { useEffect, useRef, useState } from 'react';
import {
  MdAdd,
  MdAutoAwesome,
  MdBook,
  MdBrush,
  MdChevronRight,
  MdCode,
  MdDeleteOutline,
  MdEdit,
  MdFavoriteBorder,
  MdFolder,
  MdHistoryEdu,
  MdLanguage,
  MdMusicNote,
  MdPsychology,
  MdPublic,
  MdScience,
  MdSettings,
  MdShowChart,
  MdStarBorder,
  MdWorkOutline,
} from 'react-icons/md';
import type { IconType } from 'react-icons';
import BookCover from '@/components/BookCover';
import { loadCloudBookCover, type CloudShelfBook } from '@/services/cloudBooks';
import type { RemoteCategory } from '@/services/readingAssistant/library';
import type { Book } from '@/types/book';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';

export const CATEGORY_ICON_OPTIONS: { key: string; label: string; Icon: IconType }[] = [
  { key: 'code', label: '技术', Icon: MdCode },
  { key: 'book', label: '文学', Icon: MdBook },
  { key: 'history', label: '历史', Icon: MdHistoryEdu },
  { key: 'globe', label: '社会', Icon: MdPublic },
  { key: 'sparkles', label: '哲学', Icon: MdAutoAwesome },
  { key: 'brain', label: '心理', Icon: MdPsychology },
  { key: 'chart', label: '经济', Icon: MdShowChart },
  { key: 'briefcase', label: '职场', Icon: MdWorkOutline },
  { key: 'language', label: '语言', Icon: MdLanguage },
  { key: 'science', label: '科学', Icon: MdScience },
  { key: 'art', label: '艺术', Icon: MdBrush },
  { key: 'music', label: '音乐', Icon: MdMusicNote },
  { key: 'heart', label: '生活', Icon: MdFavoriteBorder },
  { key: 'star', label: '精选', Icon: MdStarBorder },
  { key: 'folder', label: '其他', Icon: MdFolder },
];

export const getCategoryIcon = (iconKey: string): IconType => {
  const found = CATEGORY_ICON_OPTIONS.find((item) => item.key === iconKey);
  return found ? found.Icon : MdFolder;
};

function IconPickerGrid({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (key: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className='grid grid-cols-5 gap-1.5 sm:grid-cols-8' role='radiogroup' aria-label='选择分类图标'>
      {CATEGORY_ICON_OPTIONS.map(({ key, label, Icon }) => {
        const selected = value === key;
        return (
          <button
            key={key}
            type='button'
            role='radio'
            aria-checked={selected}
            aria-label={label}
            title={label}
            disabled={disabled}
            onClick={() => onChange(key)}
            className={`eink-bordered flex h-8 w-full items-center justify-center rounded-lg border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-content/20 ${
              selected
                ? 'border-base-content bg-base-content text-base-100'
                : 'border-base-300 bg-base-100 text-base-content/75 hover:bg-base-200 hover:text-base-content'
            }`}
          >
            <Icon className='h-4 w-4' aria-hidden='true' />
          </button>
        );
      })}
    </div>
  );
}

function RecentCloudBookChip({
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
        .catch(() => {});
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
      title={source.title}
      aria-label={source.title}
      aria-busy={loading}
      disabled={disabled}
      onClick={onOpen}
      className='group flex min-w-0 justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-content/20 disabled:cursor-wait'
    >
      <div className='eink-bordered border-base-300/90 group-hover:border-base-content/50 relative aspect-[2/3] w-full overflow-hidden rounded-md border transition-colors duration-150'>
        <BookCover book={book} showSpine imageClassName='bg-neutral!' />
        {loading && (
          <div className='bg-base-100/75 absolute inset-0 flex items-center justify-center'>
            <span className='loading loading-spinner loading-xs' />
          </div>
        )}
      </div>
    </button>
  );
}

export default function CloudCategoryView({
  categories,
  recentBooks,
  loading,
  classifying,
  opening,
  disabled,
  onSelectCategory,
  onOpenRecentBook,
  onClassifyOther,
  onReclassifyAll,
  onCreateCategory,
  onUpdateCategory,
  onDeleteCategory,
}: {
  categories: RemoteCategory[];
  recentBooks: CloudShelfBook[];
  loading: boolean;
  classifying: boolean;
  opening: string;
  disabled: boolean;
  onSelectCategory: (category: RemoteCategory) => void;
  onOpenRecentBook: (book: CloudShelfBook) => void;
  onClassifyOther: () => Promise<void>;
  onReclassifyAll?: () => Promise<void>;
  onCreateCategory: (input: { name: string; icon: string }) => Promise<void>;
  onUpdateCategory: (categoryId: number, input: { name: string; icon: string }) => Promise<void>;
  onDeleteCategory: (categoryId: number) => Promise<void>;
}) {
  const [manageOpen, setManageOpen] = useState(false);
  useKeyDownActions({
    enabled: manageOpen,
    onCancel: () => setManageOpen(false),
  });
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState('folder');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editIcon, setEditIcon] = useState('folder');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const recentRowRef = useRef<HTMLDivElement>(null);
  const [recentSlots, setRecentSlots] = useState(6);

  useEffect(() => {
    const node = recentRowRef.current;
    if (!node) return;
    const computeSlots = (width: number) => {
      if (width <= 0) return;
      const targetItemWidth = width < 640 ? 74 : 84;
      const gap = width < 640 ? 8 : 12;
      const count = Math.max(4, Math.min(12, Math.floor((width + gap) / (targetItemWidth + gap))));
      setRecentSlots(count);
    };
    computeSlots(node.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) computeSlots(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [recentBooks.length]);

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setModalError('');
    try {
      await onCreateCategory({ name: trimmed, icon: newIcon });
      setNewName('');
      setNewIcon('folder');
    } catch (error) {
      setModalError(error instanceof Error ? error.message : '新建分类失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (categoryId: number) => {
    const trimmed = editName.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setModalError('');
    try {
      await onUpdateCategory(categoryId, { name: trimmed, icon: editIcon });
      setEditingId(null);
    } catch (error) {
      setModalError(error instanceof Error ? error.message : '更新分类失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (categoryId: number) => {
    if (submitting) return;
    setSubmitting(true);
    setModalError('');
    try {
      await onDeleteCategory(categoryId);
    } catch (error) {
      setModalError(error instanceof Error ? error.message : '删除分类失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className='mx-auto max-w-6xl space-y-6 pt-2'>
      {recentBooks.length > 0 && (
        <section
          aria-label='最近在读'
          className='eink-bordered border-base-300/80 bg-base-200/45 rounded-2xl border p-3.5 sm:p-4'
        >
          <div className='mb-3 flex items-center justify-between px-0.5'>
            <h2 className='text-base-content/80 text-sm font-semibold'>最近在读</h2>
          </div>
          <div
            ref={recentRowRef}
            className='grid gap-2 sm:gap-3'
            style={{ gridTemplateColumns: `repeat(${recentSlots}, minmax(0, 1fr))` }}
          >
            {recentBooks.slice(0, recentSlots).map((book) => (
              <RecentCloudBookChip
                key={book.path}
                source={book}
                loading={opening === book.path}
                disabled={disabled}
                onOpen={() => onOpenRecentBook(book)}
              />
            ))}
          </div>
        </section>
      )}

      <section aria-label='全部分类'>
        <div className='mb-3 flex flex-wrap items-center justify-between gap-2 px-0.5'>
          <h2 className='text-base-content/80 text-sm font-semibold'>全部分类</h2>
          <div className='flex items-center gap-2'>
            <button
              type='button'
              disabled={disabled || classifying}
              onClick={() => void onClassifyOther()}
              className='btn btn-ghost btn-xs eink-bordered border-base-300/80 hover:bg-base-200 gap-1.5 rounded-full border px-3 text-xs font-medium'
            >
              <MdAutoAwesome className='h-3.5 w-3.5' aria-hidden='true' />
              {classifying ? 'AI 归类中...' : 'AI 归类其他'}
            </button>
            {onReclassifyAll && (
              <button
                type='button'
                disabled={disabled || classifying}
                onClick={() => void onReclassifyAll()}
                className='btn btn-ghost btn-xs eink-bordered border-base-300/80 hover:bg-base-200 gap-1.5 rounded-full border px-3 text-xs font-medium'
              >
                <MdAutoAwesome className='h-3.5 w-3.5' aria-hidden='true' />
                {classifying ? '重分类中...' : 'AI 全量重分类'}
              </button>
            )}
            <button
              type='button'
              disabled={disabled}
              onClick={() => {
                setModalError('');
                setManageOpen(true);
              }}
              className='btn btn-ghost btn-xs eink-bordered border-base-300/80 hover:bg-base-200 gap-1.5 rounded-full border px-3 text-xs font-medium'
            >
              <MdSettings className='h-3.5 w-3.5' aria-hidden='true' />
              管理分类
            </button>
          </div>
        </div>

        {loading && categories.length === 0 ? (
          <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'>
            {Array.from({ length: 10 }, (_, idx) => (
              <div key={idx} className='eink-bordered bg-base-200/60 h-[72px] rounded-xl' />
            ))}
          </div>
        ) : categories.length === 0 ? (
          <p className='text-base-content/60 px-1 py-4 text-sm'>暂无分类</p>
        ) : (
          <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'>
            {categories.map((category) => {
              const Icon = getCategoryIcon(category.icon);
              const isEmpty = category.bookCount === 0;
              return (
                <button
                  key={category.id}
                  type='button'
                  disabled={disabled}
                  onClick={() => onSelectCategory(category)}
                  className={`group eink-bordered border-base-300/85 bg-base-100 hover:bg-base-200/70 flex items-center gap-3 rounded-xl border p-3.5 text-start transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-content/20 ${
                    isEmpty ? 'opacity-65 hover:opacity-100' : ''
                  }`}
                >
                  <span className='eink-bordered bg-base-200/80 text-base-content/85 group-hover:bg-base-content group-hover:text-base-100 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors duration-150'>
                    <Icon className='h-5 w-5' aria-hidden='true' />
                  </span>
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate text-sm font-semibold leading-snug'>
                      {category.name}
                    </span>
                    <span className='text-base-content/55 mt-0.5 block text-xs tabular-nums'>
                      {category.bookCount} 本
                    </span>
                  </span>
                  <MdChevronRight
                    aria-hidden='true'
                    className='text-base-content/50 h-4 w-4 shrink-0 opacity-0 transition-opacity duration-150 group-hover:opacity-100'
                  />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {manageOpen && (
        <div
          role='dialog'
          aria-modal='true'
          aria-label='管理分类'
          className='bg-base-content/40 fixed inset-0 z-50 flex items-center justify-center p-4'
        >
          <div className='modal-box max-h-[82vh] w-full max-w-md space-y-4 overflow-y-auto'>
            <div className='flex items-center justify-between'>
              <h3 className='text-base font-semibold'>管理分类</h3>
              <button
                type='button'
                onClick={() => setManageOpen(false)}
                className='btn btn-ghost btn-sm'
              >
                关闭
              </button>
            </div>

            {modalError && (
              <p role='alert' className='text-error text-xs'>
                {modalError}
              </p>
            )}

            <div className='eink-bordered border-base-300 bg-base-200/40 space-y-2.5 rounded-xl border p-3'>
              <div className='flex gap-2'>
                <input
                  type='text'
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder='输入新分类名称'
                  className='input input-bordered input-sm eink-bordered min-w-0 flex-1'
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCreate();
                  }}
                />
                <button
                  type='button'
                  disabled={!newName.trim() || submitting}
                  onClick={() => void handleCreate()}
                  className='btn btn-contrast btn-sm gap-1'
                >
                  <MdAdd className='h-4 w-4' aria-hidden='true' />
                  添加
                </button>
              </div>
              <IconPickerGrid value={newIcon} onChange={setNewIcon} disabled={submitting} />
            </div>

            <ul className='eink-bordered border-base-300 bg-base-200/35 divide-base-300 divide-y overflow-hidden rounded-xl border'>
              {categories.map((cat) => {
                const Icon = getCategoryIcon(cat.icon);
                const isEditing = editingId === cat.id;
                return (
                  <li key={cat.id} className='px-3 py-2.5'>
                    {isEditing ? (
                      <div className='space-y-2'>
                        <div className='flex items-center gap-2'>
                          <input
                            type='text'
                            value={editName}
                            disabled={cat.systemDefault}
                            onChange={(e) => setEditName(e.target.value)}
                            className='input input-bordered input-xs eink-bordered min-w-0 flex-1'
                          />
                          <button
                            type='button'
                            disabled={submitting}
                            onClick={() => void handleSaveEdit(cat.id)}
                            className='btn btn-contrast btn-xs'
                          >
                            保存
                          </button>
                          <button
                            type='button'
                            onClick={() => setEditingId(null)}
                            className='btn btn-ghost btn-xs'
                          >
                            取消
                          </button>
                        </div>
                        <IconPickerGrid value={editIcon} onChange={setEditIcon} disabled={submitting} />
                      </div>
                    ) : (
                      <div className='flex items-center gap-2.5'>
                        <span className='bg-base-100 eink-bordered flex h-7 w-7 shrink-0 items-center justify-center rounded-md'>
                          <Icon className='h-4 w-4' aria-hidden='true' />
                        </span>
                        <span className='min-w-0 flex-1 truncate text-sm font-medium'>
                          {cat.name}
                          <span className='text-base-content/50 ms-1.5 text-xs font-normal tabular-nums'>
                            {cat.bookCount} 本
                          </span>
                        </span>
                        <button
                          type='button'
                          aria-label='编辑'
                          disabled={submitting}
                          onClick={() => {
                            setEditingId(cat.id);
                            setEditName(cat.name);
                            setEditIcon(cat.icon);
                          }}
                          className='btn btn-ghost btn-xs'
                        >
                          <MdEdit className='h-4 w-4' aria-hidden='true' />
                        </button>
                        {!cat.systemDefault && (
                          <button
                            type='button'
                            aria-label='删除'
                            disabled={submitting}
                            onClick={() => void handleDelete(cat.id)}
                            className='btn btn-ghost btn-xs text-error'
                          >
                            <MdDeleteOutline className='h-4 w-4' aria-hidden='true' />
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
