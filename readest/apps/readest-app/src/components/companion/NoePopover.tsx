'use client';

import clsx from 'clsx';
import React, { useState } from 'react';
import {
  MdCheck,
  MdClose,
  MdContentCopy,
  MdMenuBook,
  MdSend,
  MdVisibilityOff,
} from 'react-icons/md';

import { useAppRouter } from '@/hooks/useAppRouter';
import { useLibraryStore } from '@/store/libraryStore';
import {
  getCachedCloudBookshelf,
  openCloudBookOnline,
  type CloudShelfBook,
} from '@/services/cloudBooks';
import { requestNoeRecommendation } from '@/services/readingAssistant/companion';
import { navigateToReader } from '@/utils/nav';
import { NoeAvatar } from './NoeAvatar';
import { useNoeStore } from './noeStore';
import type { LibraryBookSnapshot, NoeRecommendMode, NoeRecommendationItem } from './types';

interface NoePopoverProps {
  librarySnapshots: LibraryBookSnapshot[];
  onClose: () => void;
  onHideNoe: () => void;
}

const MODE_OPTIONS: Array<{ value: NoeRecommendMode; label: string }> = [
  { value: 'SMART', label: '智能推荐' },
  { value: 'BOOKSHELF_ONLY', label: '翻我书架' },
  { value: 'DISCOVER_EXTERNAL', label: '发现新书' },
];

const QUICK_MOOD_TAGS = ['只有 15 分钟', '想看点轻松的', '翻翻搁置的书', '换换口味'];

const normalizeTitle = (value: string | null | undefined): string =>
  (value ?? '').trim().toLowerCase();

export const NoePopover: React.FC<NoePopoverProps> = ({ librarySnapshots, onClose, onHideNoe }) => {
  const router = useAppRouter();
  const library = useLibraryStore((s) => s.library);
  const mood = useNoeStore((s) => s.mood);
  const recommendMode = useNoeStore((s) => s.recommendMode);
  const turns = useNoeStore((s) => s.turns);
  const setRecommendMode = useNoeStore((s) => s.setRecommendMode);
  const appendTurn = useNoeStore((s) => s.appendTurn);

  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [actionHint, setActionHint] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const flashHint = (text: string) => {
    setActionHint(text);
    setTimeout(() => {
      setActionHint((curr) => (curr === text ? null : curr));
    }, 3000);
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1600);
    } catch {
      flashHint('复制失败，请直接划选文字复制');
    }
  };

  const findLocalBook = (title: string, bookHash?: string | null) =>
    library.find(
      (b) =>
        !b.deletedAt &&
        ((bookHash && b.hash === bookHash) || normalizeTitle(b.title) === normalizeTitle(title)),
    );

  const findCloudBook = (
    title: string,
    bookId?: string | number | null,
    bookHash?: string | null,
    author?: string | null,
  ): CloudShelfBook | null => {
    const cached = getCachedCloudBookshelf() ?? [];
    const byId =
      typeof bookId === 'number' || (typeof bookId === 'string' && /^\d+$/.test(bookId))
        ? cached.find((c) => c.bookId === Number(bookId))
        : undefined;
    if (byId) return byId;

    const byHashOrTitle = cached.find(
      (c) =>
        (bookHash && c.sourceHash === bookHash) ||
        normalizeTitle(c.title) === normalizeTitle(title),
    );
    if (byHashOrTitle) return byHashOrTitle;

    const numericId =
      typeof bookId === 'number'
        ? bookId
        : typeof bookId === 'string' && /^\d+$/.test(bookId)
          ? Number(bookId)
          : null;
    if (numericId && numericId > 0) {
      // `readCloudBook` validates `/Readest/books/[a-f0-9]{32}/...epub` strictly;
      // backend `sourceHash` may be 64-char SHA-256, so only reuse it if it is 32-char hex.
      const sourceHash =
        bookHash && /^[a-f0-9]{32}$/i.test(bookHash)
          ? bookHash.toLowerCase()
          : String(numericId).padStart(32, '0');
      const safeTitle = (title || `book-${numericId}`).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
      const name = `${safeTitle}.epub`;
      return {
        sourceHash,
        path: `/Readest/books/${sourceHash}/${name}`,
        name,
        title,
        author: author ?? '',
        coverPath: `/Readest/books/${sourceHash}/cover.png`,
        bookId: numericId,
      };
    }
    return null;
  };

  const canOpenBook = (item: NoeRecommendationItem): boolean => {
    if (findLocalBook(item.title, item.bookHash)) return true;
    if (findCloudBook(item.title, item.bookId, item.bookHash, item.author)) return true;
    return false;
  };

  const handleOpenBook = async (key: string, item: NoeRecommendationItem) => {
    if (openingKey) return;
    const localTarget = findLocalBook(item.title, item.bookHash);
    if (localTarget) {
      onClose();
      navigateToReader(router, [localTarget.hash]);
      return;
    }
    const cloudTarget = findCloudBook(item.title, item.bookId, item.bookHash, item.author);
    if (!cloudTarget) {
      flashHint('当前书架未找到该书文件');
      return;
    }
    setOpeningKey(key);
    try {
      const opened = await openCloudBookOnline(cloudTarget);
      onClose();
      navigateToReader(router, [opened.hash]);
    } catch (err) {
      console.warn('[Noe] failed to open cloud book:', err);
      flashHint('云端书籍加载失败，请稍后再试');
    } finally {
      setOpeningKey(null);
    }
  };

  const handleAsk = async (opts?: { moodTag?: string; customQuery?: string }) => {
    if (loading) return;
    const moodTag = opts?.moodTag ?? '';
    const text = (opts?.customQuery ?? query).trim();
    const userDisplay = [moodTag, text].filter(Boolean).join(' · ') || '帮我挑一本现在适合读的书';

    setQuery('');
    appendTurn({ role: 'user', content: userDisplay });
    setLoading(true);
    try {
      const recentTurns = turns.slice(-4).map((t) => ({ role: t.role, content: t.content }));
      const result = await requestNoeRecommendation(
        {
          mode: recommendMode,
          moodTag: moodTag || undefined,
          query: text || undefined,
          recentTurns,
        },
        librarySnapshots,
      );
      appendTurn({
        role: 'assistant',
        content: result.reply,
        mood: result.moodState,
        recommendations: result.recommendations,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='select-text flex min-h-0 flex-1 flex-col'>
      {/* Header */}
      <div className='border-base-content/10 flex items-center justify-between gap-2 border-b px-3.5 py-2.5'>
        <div className='flex items-center gap-2'>
          <NoeAvatar mood={loading ? 'witty' : mood} size={32} />
          <div>
            <div className='text-sm font-semibold leading-tight'>Noe</div>
            <div className='text-base-content/60 text-[11px]'>选书参谋 · 阅读老朋友</div>
          </div>
        </div>
        <div className='flex items-center gap-1'>
          <button
            type='button'
            onClick={onHideNoe}
            title='关闭 Noe（可在设置中重新开启）'
            className='btn btn-ghost btn-xs text-base-content/60 hover:text-base-content'
          >
            <MdVisibilityOff size={14} />
          </button>
          <button
            type='button'
            onClick={onClose}
            aria-label='关闭面板'
            className='btn btn-ghost btn-xs btn-circle'
          >
            <MdClose size={15} />
          </button>
        </div>
      </div>

      {actionHint && (
        <div className='bg-base-200/80 text-base-content/85 border-base-content/10 border-b px-3 py-1.5 text-[11px]'>
          {actionHint}
        </div>
      )}

      {/* 3-mode selector */}
      <div className='border-base-content/10 flex items-center gap-1 border-b px-3 py-2'>
        {MODE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type='button'
            onClick={() => setRecommendMode(opt.value)}
            className={clsx(
              'flex-1 rounded-full px-2 py-1 text-[11px] font-medium transition-colors',
              recommendMode === opt.value
                ? 'btn-contrast'
                : 'bg-base-200/70 text-base-content/75 hover:bg-base-200',
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Conversation & recommendation cards */}
      <div className='flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5'>
        {turns.length === 0 && (
          <div className='space-y-2.5'>
            <p className='text-base-content/80 select-text text-xs leading-relaxed'>
              不知道翻哪本？点个状态标签，或者直接告诉我你现在想看什么感觉的书。
            </p>
            <div className='flex flex-wrap gap-1.5'>
              {QUICK_MOOD_TAGS.map((tag) => (
                <button
                  key={tag}
                  type='button'
                  disabled={loading}
                  onClick={() => void handleAsk({ moodTag: tag })}
                  className='eink-bordered border-base-content/15 hover:bg-base-200 rounded-full border px-2.5 py-1 text-[11px]'
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn, idx) => {
          const turnCopyKey = `turn-${idx}`;
          const isTurnCopied = copiedKey === turnCopyKey;
          return (
            <div
              key={idx}
              className={clsx(
                'flex flex-col gap-1.5',
                turn.role === 'user' ? 'items-end' : 'items-start',
              )}
            >
              <div
                className={clsx(
                  'select-text cursor-text max-w-[92%] rounded-2xl px-3 py-2 text-xs leading-relaxed',
                  turn.role === 'user'
                    ? 'bg-base-200 text-base-content rounded-br-sm'
                    : 'eink-bordered border-base-content/12 bg-base-100 rounded-bl-sm border',
                )}
              >
                <p className='whitespace-pre-wrap break-words'>{turn.content}</p>
                {turn.role === 'assistant' && (
                  <div className='mt-1 flex justify-end'>
                    <button
                      type='button'
                      onClick={() => void handleCopyText(turnCopyKey, turn.content)}
                      className='text-base-content/50 hover:text-base-content inline-flex items-center gap-0.5 text-[10px]'
                    >
                      {isTurnCopied ? <MdCheck size={11} /> : <MdContentCopy size={11} />}
                      {isTurnCopied ? '已复制' : '复制'}
                    </button>
                  </div>
                )}
              </div>

              {turn.recommendations && turn.recommendations.length > 0 && (
                <div className='w-full space-y-1.5'>
                  {turn.recommendations.map((rec, rIdx) => {
                    const cardKey = `rec-${idx}-${rIdx}`;
                    const isShelf = rec.source === 'BOOKSHELF';
                    const openable = canOpenBook(rec);

                    return (
                      <div
                        key={`${rec.title}-${rIdx}`}
                        className='eink-bordered border-base-content/15 bg-base-100 select-text rounded-xl border p-2.5'
                      >
                        <div className='flex items-start justify-between gap-2'>
                          <div className='min-w-0 flex-1'>
                            <div className='flex items-center gap-1.5'>
                              <span className='truncate text-xs font-semibold'>{rec.title}</span>
                              <span className='bg-base-200 text-base-content/75 shrink-0 rounded px-1.5 py-0.5 text-[10px]'>
                                {rec.statusBadge || (isShelf ? '在你的书架' : '书架外发现')}
                              </span>
                            </div>
                            {rec.author && (
                              <div className='text-base-content/60 mt-0.5 truncate text-[11px]'>
                                {rec.author}
                              </div>
                            )}
                          </div>
                        </div>
                        <p className='text-base-content/85 mt-1.5 whitespace-pre-line text-xs leading-relaxed'>
                          {rec.reason}
                        </p>
                        {openable && (
                          <div className='mt-2 flex justify-end'>
                            <button
                              type='button'
                              disabled={openingKey === cardKey}
                              onClick={() => void handleOpenBook(cardKey, rec)}
                              className='btn btn-contrast btn-xs gap-1 rounded-full px-3 text-[11px]'
                            >
                              <MdMenuBook size={13} />
                              {openingKey === cardKey ? '正在打开…' : '立刻开读'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {loading && <div className='text-base-content/60 text-xs'>Noe 正在帮你翻书单…</div>}
      </div>

      {/* Input bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) {
            void handleAsk();
          }
        }}
        className='border-base-content/10 flex items-center gap-1.5 border-t px-2.5 py-2'
      >
        <input
          type='text'
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder='说说你想看什么内容或氛围…'
          className='eink-bordered input input-xs bg-base-200/60 h-9 sm:h-8 flex-1 rounded-full px-3 text-[16px] sm:text-xs focus:outline-none'
          disabled={loading}
        />
        <button
          type='submit'
          disabled={loading || !query.trim()}
          aria-label='发送'
          className='btn btn-contrast btn-xs btn-circle h-8 w-8'
        >
          <MdSend size={14} />
        </button>
      </form>
    </div>
  );
};

export default NoePopover;
