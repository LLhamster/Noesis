'use client';

import clsx from 'clsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MdArrowBack,
  MdCloudQueue,
  MdCreateNewFolder,
  MdDeleteOutline,
  MdDriveFileMoveOutline,
  MdEdit,
  MdFolder,
  MdOutlineCloud,
  MdSmartphone,
  MdUploadFile,
} from 'react-icons/md';

import BookCover from '@/components/BookCover';
import { useNoeStore } from '@/components/companion/noeStore';
import { useAuth } from '@/context/AuthContext';
import { useEnv } from '@/context/EnvContext';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import { loadCloudBookCover, openCloudBookOnline } from '@/services/cloudBooks';
import type { PersonalShelfFolder, PersonalShelfItem } from '@/services/readingAssistant/personalShelf';
import {
  personalShelfItemToCloudBook,
  usePersonalShelfStore,
} from '@/store/personalShelfStore';
import type { Book } from '@/types/book';
import { navigateToReader } from '@/utils/nav';
import PersonalFolderPickerModal from './PersonalFolderPickerModal';

interface PersonalShelfViewProps {
  localBooks: Book[];
  searchQuery?: string;
  onOpenLocalBook: (book: Book) => void;
  onDeleteLocalBook: (book: Book) => Promise<boolean>;
  onImportBooks: (anchor: HTMLElement) => void;
  onGoToCloudLibrary: () => void;
}

type MoveTarget =
  | { kind: 'local'; book: Book; currentFolderId: number | null }
  | { kind: 'cloud'; item: PersonalShelfItem; currentFolderId: number | null };

const readFolderIdFromUrl = (): number | null => {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('folder');
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed !== 0 ? parsed : null;
};

const writeFolderIdToUrl = (folderId: number | null): void => {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (folderId !== null) {
    params.set('folder', String(folderId));
  } else {
    params.delete('folder');
  }
  const value = params.toString();
  window.history.replaceState(null, '', value ? `?${value}` : window.location.pathname);
  sessionStorage.setItem('lastLibraryParams', value);
};

const CloudShelfItemCard: React.FC<{
  item: PersonalShelfItem;
  loading: boolean;
  disabled: boolean;
  onOpen: () => void;
  onMove: () => void;
  onRemove: () => void;
}> = ({ item, loading, disabled, onOpen, onMove, onRemove }) => {
  const cloudBook = useMemo(() => personalShelfItemToCloudBook(item), [item]);
  const [cover, setCover] = useState<string>();

  useEffect(() => {
    let active = true;
    let url: string | undefined;
    void loadCloudBookCover(cloudBook)
      .then((blob) => {
        if (!active || !blob) return;
        url = URL.createObjectURL(blob);
        setCover(url);
      })
      .catch(() => {
        // Fallback title cover remains usable.
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [cloudBook]);

  const coverBook: Book = useMemo(
    () => ({
      hash: `cloud_ref_${item.itemKey}`,
      format: item.format === 'pdf' ? 'PDF' : 'EPUB',
      title: item.title,
      author: item.author ?? '',
      createdAt: 0,
      updatedAt: 0,
      coverImageUrl: cover,
    }),
    [item.itemKey, item.format, item.title, item.author, cover],
  );

  return (
    <div className='group relative flex min-w-0 flex-col rounded-lg p-1.5 text-start'>
      <button
        type='button'
        aria-label={item.title}
        aria-busy={loading}
        disabled={disabled}
        onClick={onOpen}
        className='min-w-0 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-content/20 disabled:cursor-wait'
      >
        <div className='eink-bordered border-base-300 group-hover:border-base-content/45 relative aspect-[2/3] overflow-hidden rounded-md border transition-colors duration-150'>
          <BookCover book={coverBook} showSpine imageClassName='bg-neutral!' />
          <span
            title='云端书库引用（点击按需加载）'
            className='eink-bordered bg-base-100/90 text-base-content border-base-content/15 absolute end-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-medium'
          >
            <MdCloudQueue size={11} aria-hidden='true' />
            云端
          </span>
          {loading && (
            <div className='bg-base-100/75 absolute inset-0 flex items-center justify-center'>
              <span className='loading loading-spinner loading-sm' />
            </div>
          )}
        </div>
        <p className='mt-1.5 line-clamp-2 text-xs font-medium leading-snug'>{item.title}</p>
        <p className='text-base-content/60 mt-0.5 truncate text-xs'>{item.author || '未知作者'}</p>
      </button>
      <div className='mt-1 flex items-center justify-between gap-1'>
        <button
          type='button'
          disabled={disabled}
          onClick={onMove}
          aria-label={`移动 ${item.title} 到文件夹`}
          className='text-base-content/60 hover:text-base-content inline-flex items-center gap-0.5 rounded py-0.5 text-[11px]'
        >
          <MdDriveFileMoveOutline size={13} aria-hidden='true' />
          <span>移入</span>
        </button>
        <button
          type='button'
          disabled={disabled}
          onClick={onRemove}
          aria-label={`将 ${item.title} 移出个人书架`}
          className='text-base-content/45 hover:text-error inline-flex items-center gap-0.5 rounded py-0.5 text-[11px]'
        >
          <MdDeleteOutline size={13} aria-hidden='true' />
          <span>移出</span>
        </button>
      </div>
    </div>
  );
};

const LocalShelfBookCard: React.FC<{
  book: Book;
  disabled: boolean;
  onOpen: () => void;
  onMove: () => void;
  onDelete: () => void;
}> = ({ book, disabled, onOpen, onMove, onDelete }) => {
  return (
    <div className='group relative flex min-w-0 flex-col rounded-lg p-1.5 text-start'>
      <button
        type='button'
        aria-label={book.title}
        disabled={disabled}
        onClick={onOpen}
        className='min-w-0 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-content/20'
      >
        <div className='eink-bordered border-base-300 group-hover:border-base-content/45 relative aspect-[2/3] overflow-hidden rounded-md border transition-colors duration-150'>
          <BookCover book={book} showSpine imageClassName='bg-neutral!' />
          <span
            title='仅保存在本机'
            className='eink-bordered bg-base-100/90 text-base-content border-base-content/15 absolute end-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-medium'
          >
            <MdSmartphone size={11} aria-hidden='true' />
            本机
          </span>
        </div>
        <p className='mt-1.5 line-clamp-2 text-xs font-medium leading-snug'>{book.title}</p>
        <p className='text-base-content/60 mt-0.5 truncate text-xs'>{book.author || '未知作者'}</p>
      </button>
      <div className='mt-1 flex items-center justify-between gap-1'>
        <button
          type='button'
          disabled={disabled}
          onClick={onMove}
          aria-label={`移动 ${book.title} 到文件夹`}
          className='text-base-content/60 hover:text-base-content inline-flex items-center gap-0.5 rounded py-0.5 text-[11px]'
        >
          <MdDriveFileMoveOutline size={13} aria-hidden='true' />
          <span>移入</span>
        </button>
        <button
          type='button'
          disabled={disabled}
          onClick={onDelete}
          aria-label={`删除本机书籍 ${book.title}`}
          className='text-base-content/45 hover:text-error inline-flex items-center gap-0.5 rounded py-0.5 text-[11px]'
        >
          <MdDeleteOutline size={13} aria-hidden='true' />
          <span>删除</span>
        </button>
      </div>
    </div>
  );
};

export const PersonalShelfView: React.FC<PersonalShelfViewProps> = ({
  localBooks,
  searchQuery = '',
  onOpenLocalBook,
  onDeleteLocalBook,
  onImportBooks,
  onGoToCloudLibrary,
}) => {
  const router = useAppRouter();
  const { user } = useAuth();
  const { appService } = useEnv();

  const folders = usePersonalShelfStore((s) => s.folders);
  const cloudItems = usePersonalShelfStore((s) => s.cloudItems);
  const localBookFolders = usePersonalShelfStore((s) => s.localBookFolders);
  const activeFolderId = usePersonalShelfStore((s) => s.activeFolderId);
  const syncing = usePersonalShelfStore((s) => s.syncing);
  const syncFromServer = usePersonalShelfStore((s) => s.syncFromServer);
  const setActiveFolderId = usePersonalShelfStore((s) => s.setActiveFolderId);
  const createFolder = usePersonalShelfStore((s) => s.createFolder);
  const renameFolder = usePersonalShelfStore((s) => s.renameFolder);
  const deleteFolder = usePersonalShelfStore((s) => s.deleteFolder);
  const moveCloudItem = usePersonalShelfStore((s) => s.moveCloudItem);
  const removeCloudItem = usePersonalShelfStore((s) => s.removeCloudItem);
  const moveLocalBook = usePersonalShelfStore((s) => s.moveLocalBook);
  const removeLocalBookMapping = usePersonalShelfStore((s) => s.removeLocalBookMapping);

  const [openingItemId, setOpeningItemId] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null);
  const [folderDialog, setFolderDialog] = useState<
    | { mode: 'create' }
    | { mode: 'rename'; folder: PersonalShelfFolder }
    | null
  >(null);
  const [folderNameInput, setFolderNameInput] = useState('');
  const [folderSubmitting, setFolderSubmitting] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  const prevLocalHashesRef = useRef<Set<string>>(new Set(localBooks.map((b) => b.hash)));
  const uploadAnchorRef = useRef<HTMLButtonElement | null>(null);
  const restoredFromUrlRef = useRef(false);

  const selectFolder = useCallback(
    (folderId: number | null) => {
      setActiveFolderId(folderId);
      writeFolderIdToUrl(folderId);
    },
    [setActiveFolderId],
  );

  // Restore the active folder from URL on mount (e.g. mobile swipe-back or
  // reader close returning to /library?folder=<id>), and sync on server load.
  useEffect(() => {
    const urlFolderId = readFolderIdFromUrl();
    setActiveFolderId(urlFolderId);
    restoredFromUrlRef.current = true;
    void syncFromServer();
  }, [setActiveFolderId, syncFromServer, user?.id]);

  // If the active folder was cleared (e.g. deleted remotely during sync), keep
  // URL and lastLibraryParams aligned so a later back navigation stays at root.
  useEffect(() => {
    if (!restoredFromUrlRef.current) return;
    if (activeFolderId === null && readFolderIdFromUrl() !== null) {
      writeFolderIdToUrl(null);
    }
  }, [activeFolderId]);

  // If user imports new local book(s) while inside a folder, place them into that folder automatically.
  useEffect(() => {
    const prevHashes = prevLocalHashesRef.current;
    const nextHashes = new Set(localBooks.map((b) => b.hash));
    if (activeFolderId !== null) {
      for (const book of localBooks) {
        if (!prevHashes.has(book.hash) && !(book.hash in localBookFolders)) {
          moveLocalBook(book.hash, activeFolderId);
        }
      }
    }
    prevLocalHashesRef.current = nextHashes;
  }, [localBooks, activeFolderId, localBookFolders, moveLocalBook]);

  // Android Back inside a personal shelf folder returns to shelf root (yielding to Noe if open).
  useKeyDownActions({
    onCancel: () => {
      if (useNoeStore.getState().isPopoverOpen) return;
      if (folderDialog) {
        setFolderDialog(null);
      } else if (activeFolderId !== null) {
        selectFolder(null);
      }
    },
    enabled:
      !!appService?.isAndroidApp &&
      (activeFolderId !== null || folderDialog !== null) &&
      !moveTarget,
  });

  const activeFolder = useMemo(
    () => (activeFolderId !== null ? folders.find((f) => f.id === activeFolderId) ?? null : null),
    [folders, activeFolderId],
  );

  const validFolderIds = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);

  const folderCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const f of folders) counts.set(f.id, 0);
    for (const item of cloudItems) {
      if (item.folderId !== null && counts.has(item.folderId)) {
        counts.set(item.folderId, (counts.get(item.folderId) ?? 0) + 1);
      }
    }
    for (const book of localBooks) {
      const fid = localBookFolders[book.hash];
      if (fid !== undefined && counts.has(fid)) {
        counts.set(fid, (counts.get(fid) ?? 0) + 1);
      }
    }
    return counts;
  }, [folders, cloudItems, localBooks, localBookFolders]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesQuery = useCallback(
    (title: string, author?: string | null) => {
      if (!normalizedQuery) return true;
      return `${title} ${author ?? ''}`.toLowerCase().includes(normalizedQuery);
    },
    [normalizedQuery],
  );

  const visibleCloudItems = useMemo(() => {
    return cloudItems.filter((item) => {
      if (!matchesQuery(item.title, item.author)) return false;
      if (normalizedQuery) return true;
      const effectiveFolder =
        item.folderId !== null && validFolderIds.has(item.folderId) ? item.folderId : null;
      return effectiveFolder === activeFolderId;
    });
  }, [cloudItems, activeFolderId, validFolderIds, normalizedQuery, matchesQuery]);

  const visibleLocalBooks = useMemo(() => {
    return localBooks.filter((book) => {
      if (!matchesQuery(book.title, book.author)) return false;
      if (normalizedQuery) return true;
      const rawFolder = localBookFolders[book.hash] ?? null;
      const effectiveFolder =
        rawFolder !== null && validFolderIds.has(rawFolder) ? rawFolder : null;
      return effectiveFolder === activeFolderId;
    });
  }, [localBooks, localBookFolders, activeFolderId, validFolderIds, normalizedQuery, matchesQuery]);

  const openCreateFolder = () => {
    setFolderNameInput('');
    setFolderError(null);
    setFolderDialog({ mode: 'create' });
  };

  const openRenameFolder = (folder: PersonalShelfFolder) => {
    setFolderNameInput(folder.name);
    setFolderError(null);
    setFolderDialog({ mode: 'rename', folder });
  };

  const handleSubmitFolderDialog = async () => {
    if (!folderDialog || folderSubmitting) return;
    setFolderSubmitting(true);
    setFolderError(null);
    try {
      if (folderDialog.mode === 'create') {
        await createFolder(folderNameInput);
      } else {
        await renameFolder(folderDialog.folder.id, folderNameInput);
      }
      setFolderDialog(null);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : '保存文件夹失败');
    } finally {
      setFolderSubmitting(false);
    }
  };

  const handleDeleteFolder = async (folder: PersonalShelfFolder) => {
    const count = folderCounts.get(folder.id) ?? 0;
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(
        count > 0
          ? `确定删除文件夹「${folder.name}」吗？里面的 ${count} 本书会退回个人书架根目录，不会被删除。`
          : `确定删除空文件夹「${folder.name}」吗？`,
      );
    if (!confirmed) return;
    try {
      await deleteFolder(folder.id);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : '删除文件夹失败');
    }
  };

  const handleOpenCloudItem = async (item: PersonalShelfItem) => {
    if (openingItemId !== null) return;
    setOpeningItemId(item.id);
    setStatusMessage(null);
    try {
      const cloudBook = personalShelfItemToCloudBook(item);
      const opened = await openCloudBookOnline(cloudBook);
      navigateToReader(router, [opened.hash]);
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? `打开云端书籍失败：${err.message}` : '打开云端书籍失败，请稍后重试',
      );
    } finally {
      setOpeningItemId(null);
    }
  };

  const handleRemoveCloudItem = async (item: PersonalShelfItem) => {
    try {
      await removeCloudItem(item.id);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : '移出书架失败');
    }
  };

  const handleDeleteLocal = async (book: Book) => {
    const ok = await onDeleteLocalBook(book);
    if (ok) {
      removeLocalBookMapping(book.hash);
    }
  };

  const isShelfCompletelyEmpty =
    !normalizedQuery &&
    activeFolderId === null &&
    folders.length === 0 &&
    localBooks.length === 0 &&
    cloudItems.length === 0;

  return (
    <section
      aria-label='个人书架'
      className='thought-push-back min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6'
    >
      <div className='mx-auto max-w-6xl space-y-4'>
        {/* Top toolbar: Root actions OR Folder breadcrumb */}
        {activeFolder ? (
          <div className='border-base-content/10 flex flex-wrap items-center justify-between gap-2 border-b pb-3'>
            <div className='flex min-w-0 items-center gap-2'>
              <button
                type='button'
                onClick={() => selectFolder(null)}
                aria-label='返回个人书架'
                className='eink-bordered btn btn-ghost btn-sm h-9 min-h-9 gap-1 px-2.5'
              >
                <MdArrowBack size={18} />
                <span>返回</span>
              </button>
              <div className='flex min-w-0 items-center gap-1.5'>
                <MdFolder size={18} className='text-base-content/75 shrink-0' />
                <h2 className='truncate text-base font-semibold'>{activeFolder.name}</h2>
                <span className='text-base-content/55 shrink-0 text-xs'>
                  ({visibleLocalBooks.length + visibleCloudItems.length})
                </span>
              </div>
            </div>
            <div className='flex items-center gap-2'>
              <button
                type='button'
                onClick={() => openRenameFolder(activeFolder)}
                className='eink-bordered btn btn-ghost btn-sm h-8 min-h-8 gap-1 text-xs'
              >
                <MdEdit size={15} />
                <span>重命名</span>
              </button>
              <button
                ref={uploadAnchorRef}
                type='button'
                onClick={(e) => onImportBooks(e.currentTarget)}
                className='btn btn-contrast btn-sm h-8 min-h-8 gap-1 text-xs'
              >
                <MdUploadFile size={15} />
                <span>上传到此夹</span>
              </button>
            </div>
          </div>
        ) : (
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='flex flex-wrap items-center gap-2'>
              <button
                type='button'
                onClick={openCreateFolder}
                className='eink-bordered border-base-content/15 hover:bg-base-200 btn btn-sm h-9 min-h-9 gap-1.5 bg-base-100 text-xs font-medium'
              >
                <MdCreateNewFolder size={16} />
                <span>新建文件夹</span>
              </button>
              <button
                ref={uploadAnchorRef}
                type='button'
                onClick={(e) => onImportBooks(e.currentTarget)}
                className='btn btn-contrast btn-sm h-9 min-h-9 gap-1.5 text-xs font-medium'
              >
                <MdUploadFile size={16} />
                <span>上传书籍</span>
              </button>
              <button
                type='button'
                onClick={onGoToCloudLibrary}
                className='eink-bordered border-base-content/15 hover:bg-base-200 btn btn-sm h-9 min-h-9 gap-1.5 bg-base-100 text-xs font-medium'
              >
                <MdOutlineCloud size={16} />
                <span>从云端添加</span>
              </button>
            </div>
            {syncing && <span className='text-base-content/55 text-xs'>同步个人书架中…</span>}
          </div>
        )}

        {statusMessage && (
          <div
            role='status'
            className='eink-bordered border-warning/40 bg-warning/10 text-base-content rounded-xl border px-3 py-2 text-xs'
          >
            {statusMessage}
          </div>
        )}

        {/* Empty state */}
        {isShelfCompletelyEmpty ? (
          <div className='eink-bordered border-base-content/15 bg-base-100 flex flex-col items-center justify-center rounded-2xl border px-6 py-12 text-center'>
            <MdFolder size={36} className='text-base-content/35 mb-3' />
            <p className='text-sm font-medium'>个人书架还是空的</p>
            <p className='text-base-content/60 mt-1 max-w-xs text-xs leading-relaxed'>
              可以上传本机书籍、从云端书库挑书加入，或者新建自定义文件夹来整理你的书单。
            </p>
            <div className='mt-4 flex flex-wrap justify-center gap-2'>
              <button
                type='button'
                onClick={(e) => onImportBooks(e.currentTarget)}
                className='btn btn-contrast btn-sm gap-1.5 text-xs'
              >
                <MdUploadFile size={15} />
                上传本机书籍
              </button>
              <button
                type='button'
                onClick={onGoToCloudLibrary}
                className='eink-bordered border-base-content/15 btn btn-ghost btn-sm gap-1.5 border text-xs'
              >
                <MdOutlineCloud size={15} />
                逛逛云端书库
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Custom folders grid (visible on root when not searching) */}
            {!activeFolder && !normalizedQuery && folders.length > 0 && (
              <div className='space-y-2'>
                <div className='text-base-content/60 text-xs font-medium'>我的文件夹</div>
                <div className='grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'>
                  {folders.map((folder) => {
                    const count = folderCounts.get(folder.id) ?? 0;
                    return (
                      <div
                        key={folder.id}
                        className='eink-bordered border-base-content/15 bg-base-100 hover:border-base-content/40 flex flex-col justify-between rounded-xl border p-3 transition-colors'
                      >
                        <button
                          type='button'
                          onClick={() => selectFolder(folder.id)}
                          className='flex min-w-0 items-start gap-2.5 text-left'
                        >
                          <MdFolder size={22} className='text-base-content/75 mt-0.5 shrink-0' />
                          <div className='min-w-0 flex-1'>
                            <div className='truncate text-sm font-medium'>{folder.name}</div>
                            <div className='text-base-content/55 mt-0.5 text-[11px]'>
                              {count} 本书
                            </div>
                          </div>
                        </button>
                        <div className='border-base-content/10 mt-2.5 flex items-center justify-end gap-2 border-t pt-1.5'>
                          <button
                            type='button'
                            onClick={() => openRenameFolder(folder)}
                            aria-label={`重命名文件夹 ${folder.name}`}
                            className='text-base-content/60 hover:text-base-content inline-flex items-center gap-0.5 text-[11px]'
                          >
                            <MdEdit size={13} />
                            重命名
                          </button>
                          <button
                            type='button'
                            onClick={() => void handleDeleteFolder(folder)}
                            aria-label={`删除文件夹 ${folder.name}`}
                            className='text-base-content/45 hover:text-error inline-flex items-center gap-0.5 text-[11px]'
                          >
                            <MdDeleteOutline size={13} />
                            删除
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Books grid (both cloud references and local uploads) */}
            <div className='space-y-2'>
              {!activeFolder && !normalizedQuery && folders.length > 0 && (
                <div className='text-base-content/60 text-xs font-medium'>未归类书籍</div>
              )}

              {visibleCloudItems.length === 0 && visibleLocalBooks.length === 0 ? (
                <p className='text-base-content/55 py-8 text-center text-xs'>
                  {normalizedQuery
                    ? '没有找到匹配的书籍'
                    : activeFolder
                      ? '这个文件夹还没有书，可以在根目录移入或直接上传书籍到此夹'
                      : '所有书籍都已归类到文件夹中'}
                </p>
              ) : (
                <div className='grid grid-cols-3 items-start gap-x-2 gap-y-4 sm:grid-cols-4 sm:gap-x-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7'>
                  {visibleCloudItems.map((item) => (
                    <CloudShelfItemCard
                      key={`cloud-${item.id}`}
                      item={item}
                      loading={openingItemId === item.id}
                      disabled={openingItemId !== null}
                      onOpen={() => void handleOpenCloudItem(item)}
                      onMove={() =>
                        setMoveTarget({
                          kind: 'cloud',
                          item,
                          currentFolderId: item.folderId,
                        })
                      }
                      onRemove={() => void handleRemoveCloudItem(item)}
                    />
                  ))}
                  {visibleLocalBooks.map((book) => (
                    <LocalShelfBookCard
                      key={`local-${book.hash}`}
                      book={book}
                      disabled={openingItemId !== null}
                      onOpen={() => onOpenLocalBook(book)}
                      onMove={() =>
                        setMoveTarget({
                          kind: 'local',
                          book,
                          currentFolderId: localBookFolders[book.hash] ?? null,
                        })
                      }
                      onDelete={() => void handleDeleteLocal(book)}
                    />
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Create / Rename folder modal */}
      {folderDialog && (
        <div
          className='fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center [html[data-eink=true]_&]:bg-black/20'
          onClick={(e) => {
            if (e.target === e.currentTarget && !folderSubmitting) setFolderDialog(null);
          }}
          role='dialog'
          aria-modal='true'
          aria-label={folderDialog.mode === 'create' ? '新建文件夹' : '重命名文件夹'}
        >
          <div className='modal-box eink-bordered bg-base-100 text-base-content border-base-content/15 w-full max-w-sm rounded-2xl border p-4 shadow-xl'>
            <h3 className='text-sm font-semibold'>
              {folderDialog.mode === 'create' ? '新建文件夹' : '重命名文件夹'}
            </h3>
            <p className='text-base-content/60 mt-1 text-xs'>
              文件夹结构会自动同步到你的所有设备。
            </p>
            {folderError && (
              <div className='bg-error/10 text-error mt-2.5 rounded-lg px-3 py-1.5 text-xs'>
                {folderError}
              </div>
            )}
            <input
              type='text'
              value={folderNameInput}
              onChange={(e) => setFolderNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmitFolderDialog();
                }
              }}
              placeholder='例如：在读、技术、科幻小说…'
              maxLength={64}
              autoFocus
              disabled={folderSubmitting}
              className={clsx(
                'eink-bordered input input-sm bg-base-200/50 mt-3 w-full rounded-xl px-3 text-sm focus:outline-none',
              )}
            />
            <div className='mt-4 flex justify-end gap-2'>
              <button
                type='button'
                disabled={folderSubmitting}
                onClick={() => setFolderDialog(null)}
                className='btn btn-ghost btn-sm'
              >
                取消
              </button>
              <button
                type='button'
                disabled={folderSubmitting || !folderNameInput.trim()}
                onClick={() => void handleSubmitFolderDialog()}
                className='btn btn-contrast btn-sm'
              >
                {folderSubmitting ? '保存中…' : '确定'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move book to folder modal */}
      <PersonalFolderPickerModal
        isOpen={moveTarget !== null}
        title='移动到文件夹'
        subtitle={
          moveTarget?.kind === 'local'
            ? moveTarget.book.title
            : moveTarget?.kind === 'cloud'
              ? moveTarget.item.title
              : undefined
        }
        currentFolderId={moveTarget?.currentFolderId ?? null}
        confirmLabel='移动'
        onClose={() => setMoveTarget(null)}
        onSelect={async (folderId) => {
          if (!moveTarget) return;
          if (moveTarget.kind === 'local') {
            moveLocalBook(moveTarget.book.hash, folderId);
          } else {
            await moveCloudItem(moveTarget.item.id, folderId);
          }
        }}
      />
    </section>
  );
};

export default PersonalShelfView;
