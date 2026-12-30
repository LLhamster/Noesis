'use client';

import clsx from 'clsx';
import React, { useCallback, useEffect, useState } from 'react';
import {
  MdAlarm,
  MdClose,
  MdHeadphones,
  MdHistory,
  MdNotificationsOff,
  MdNotificationsActive,
  MdSupport,
  MdVisibilityOff,
} from 'react-icons/md';

import { useBookDataStore } from '@/store/bookDataStore';
import { useReaderStore } from '@/store/readerStore';
import { useBookProgress } from '@/store/readerProgressStore';
import { getReadingAssistantBookId } from '@/services/readingAssistant/library';
import {
  requestNoeReaderRecap,
  requestNoeReaderRescue,
} from '@/services/readingAssistant/companion';
import { eventDispatcher } from '@/utils/event';
import { NoeAvatar } from './NoeAvatar';
import { createMinuteReaderTimer, getMinuteTimerRemainingMs } from './noeSessionClock';
import { useNoeStore } from './noeStore';
import type { NoeReaderRecapResult, NoeReaderRescueResult } from './types';

interface NoeReaderPopoverProps {
  bookKey: string;
  getActiveSessionMs: () => number;
  isSessionRunning: () => boolean;
  onClose: () => void;
  onHideNoe: () => void;
}

const TIMER_PRESETS = [15, 25, 45] as const;

const extractCurrentSectionPlainText = (
  view: ReturnType<ReturnType<typeof useReaderStore.getState>['getView']>,
): string => {
  try {
    const contents = view?.renderer?.getContents?.() ?? [];
    const text = contents
      .map((item) => item.doc?.body?.innerText || item.doc?.body?.textContent || '')
      .join('\n')
      .replace(/\s+/g, ' ')
      .trim();
    return text.slice(0, 6000);
  } catch {
    return '';
  }
};

export const NoeReaderPopover: React.FC<NoeReaderPopoverProps> = ({
  bookKey,
  getActiveSessionMs,
  isSessionRunning,
  onClose,
  onHideNoe,
}) => {
  const mood = useNoeStore((s) => s.mood);
  const setMood = useNoeStore((s) => s.setMood);
  const lastReaderNudge = useNoeStore((s) => s.lastReaderNudge);
  const mutedBookKey = useNoeStore((s) => s.mutedBookKey);
  const setMutedBookKey = useNoeStore((s) => s.setMutedBookKey);
  const readerTimer = useNoeStore((s) => s.readerTimer);
  const setReaderTimer = useNoeStore((s) => s.setReaderTimer);
  const pendingReaderAction = useNoeStore((s) => s.pendingReaderAction);
  const setPendingReaderAction = useNoeStore((s) => s.setPendingReaderAction);

  const getBookData = useBookDataStore((s) => s.getBookData);
  const getView = useReaderStore((s) => s.getView);
  const getViewState = useReaderStore((s) => s.getViewState);
  const progress = useBookProgress(bookKey);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeCard, setActiveCard] = useState<'none' | 'recap' | 'rescue'>('none');
  const [loading, setLoading] = useState(false);
  const [recapResult, setRecapResult] = useState<NoeReaderRecapResult | null>(null);
  const [rescueResult, setRescueResult] = useState<NoeReaderRescueResult | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const bookData = getBookData(bookKey);
  const book = bookData?.book;
  const bookTitle = book?.title || '当前书籍';
  const bookAuthor = book?.author || '';
  const viewState = getViewState(bookKey);
  const ttsEnabled = Boolean(viewState?.ttsEnabled);
  const isMuted = mutedBookKey === bookKey;

  const activeSessionMs = getActiveSessionMs();
  const sessionMinutes = Math.floor(activeSessionMs / 60_000);
  const sessionDurationLabel =
    sessionMinutes < 1 ? '本次已读 < 1 分钟' : `本次已读 ${sessionMinutes} 分钟`;
  const chapterIndex = Math.max(1, (progress?.index ?? 0) + 1);
  const sectionLabel = progress?.sectionLabel || `第 ${chapterIndex} 节`;
  const progressPercent =
    progress?.pageinfo && progress.pageinfo.total > 0
      ? Math.round(((progress.pageinfo.current ?? 0) / progress.pageinfo.total) * 100)
      : 0;

  // Estimate remaining minutes in the current chapter from section page info
  const sectionRemainingMins = (() => {
    const current = progress?.section?.current;
    const total = progress?.section?.total;
    if (typeof current === 'number' && typeof total === 'number' && total > current) {
      const remainingPages = Math.max(1, total - current);
      return Math.max(1, Math.round(remainingPages * 0.9));
    }
    return null;
  })();

  const handleRecap = useCallback(async () => {
    if (loading) return;
    setActiveCard('recap');
    setLoading(true);
    try {
      const view = getView(bookKey);
      const currentText = extractCurrentSectionPlainText(view);
      const priorExcerpt = currentText ? currentText.slice(0, 1200) : '';
      const cloudBookId = book?.hash ? getReadingAssistantBookId(book.hash) : null;
      const result = await requestNoeReaderRecap({
        bookId: cloudBookId,
        bookTitle,
        author: bookAuthor,
        chapterIndex,
        sectionLabel,
        progressPercent,
        priorExcerpt,
      });
      setRecapResult(result);
      setMood(result.moodState);
    } finally {
      setLoading(false);
    }
  }, [
    book,
    bookAuthor,
    bookKey,
    bookTitle,
    chapterIndex,
    getView,
    loading,
    progressPercent,
    sectionLabel,
    setMood,
  ]);

  const handleRescue = useCallback(async () => {
    if (loading) return;
    setActiveCard('rescue');
    setLoading(true);
    try {
      const view = getView(bookKey);
      const currentSectionText = extractCurrentSectionPlainText(view);
      const cloudBookId = book?.hash ? getReadingAssistantBookId(book.hash) : null;
      const result = await requestNoeReaderRescue({
        bookId: cloudBookId,
        bookTitle,
        author: bookAuthor,
        chapterIndex,
        sectionLabel,
        currentSectionText,
      });
      setRescueResult(result);
      setMood(result.moodState);
    } finally {
      setLoading(false);
    }
  }, [book, bookAuthor, bookKey, bookTitle, chapterIndex, getView, loading, sectionLabel, setMood]);

  // Auto-run action when opened from a reunion / rescue nudge bubble
  useEffect(() => {
    if (!pendingReaderAction) return;
    const action = pendingReaderAction;
    setPendingReaderAction(null);
    if (action === 'recap') {
      void handleRecap();
    } else if (action === 'rescue') {
      void handleRescue();
    }
  }, [pendingReaderAction, setPendingReaderAction, handleRecap, handleRescue]);

  const handleToggleTts = () => {
    eventDispatcher.dispatch(ttsEnabled ? 'tts-stop' : 'tts-speak', { bookKey });
    if (!ttsEnabled) {
      onClose();
    }
  };

  const handleSelectMinuteTimer = (minutes: number) => {
    if (
      readerTimer &&
      readerTimer.bookKey === bookKey &&
      readerTimer.mode === 'minutes' &&
      readerTimer.minutes === minutes
    ) {
      setReaderTimer(null);
      return;
    }
    const now = Date.now();
    setReaderTimer(createMinuteReaderTimer(bookKey, minutes, now, isSessionRunning()));
  };

  const handleToggleChapterTimer = () => {
    if (readerTimer && readerTimer.bookKey === bookKey && readerTimer.mode === 'chapter') {
      setReaderTimer(null);
      return;
    }
    setReaderTimer({
      mode: 'chapter',
      bookKey,
      armedSectionHref: progress?.sectionHref ?? null,
    });
  };

  const activeTimerForBook = readerTimer && readerTimer.bookKey === bookKey ? readerTimer : null;
  const remainingTimerMins =
    activeTimerForBook?.mode === 'minutes'
      ? Math.max(1, Math.ceil(getMinuteTimerRemainingMs(activeTimerForBook, nowMs) / 60_000))
      : null;

  return (
    <div className='flex min-h-0 flex-1 flex-col text-sm'>
      {/* Header */}
      <div className='border-base-content/10 flex items-center justify-between gap-2 border-b px-3.5 py-2.5'>
        <div className='flex min-w-0 items-center gap-2'>
          <NoeAvatar mood={mood} size={28} />
          <div className='min-w-0'>
            <div className='truncate text-sm font-semibold leading-tight'>Noe · 陪读管家</div>
            <div className='text-base-content/55 truncate text-[11px]'>
              防剧透接进度 · 卡壳破冰 · 护眼定时
            </div>
          </div>
        </div>
        <div className='flex shrink-0 items-center gap-1'>
          <button
            type='button'
            onClick={() => setMutedBookKey(isMuted ? null : bookKey)}
            title={isMuted ? '恢复本次提醒' : '本次阅读静默'}
            aria-label={isMuted ? '恢复本次提醒' : '本次阅读静默'}
            className={clsx(
              'btn btn-ghost btn-xs btn-circle',
              isMuted ? 'text-primary' : 'text-base-content/60 hover:text-base-content',
            )}
          >
            {isMuted ? <MdNotificationsOff size={15} /> : <MdNotificationsActive size={15} />}
          </button>
          <button
            type='button'
            onClick={onHideNoe}
            title='关闭 Noe（可在设置中重新开启）'
            aria-label='隐藏 Noe'
            className='btn btn-ghost btn-xs btn-circle text-base-content/60 hover:text-base-content'
          >
            <MdVisibilityOff size={15} />
          </button>
          <button
            type='button'
            onClick={onClose}
            aria-label='收起面板'
            className='btn btn-ghost btn-xs btn-circle text-base-content/60 hover:text-base-content'
          >
            <MdClose size={16} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className='min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3'>
        {/* 1. Session pacing strip */}
        <div className='eink-bordered bg-base-200/60 border-base-content/10 rounded-xl border px-3 py-2 text-xs'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <span className='font-medium'>{sessionDurationLabel}</span>
            <span className='text-base-content/65'>
              {sectionRemainingMins !== null
                ? `本章约剩 ${sectionRemainingMins} 分钟`
                : `总进度 ${progressPercent}%`}
            </span>
          </div>
          {lastReaderNudge && (
            <p className='text-base-content/65 mt-1.5 border-t border-base-content/10 pt-1.5 leading-relaxed'>
              「{lastReaderNudge.text}」
            </p>
          )}
        </div>

        {/* 2. Core soul actions (no free-text chat box) */}
        <div className='grid grid-cols-2 gap-2'>
          <button
            type='button'
            disabled={loading}
            onClick={() => void handleRecap()}
            className={clsx(
              'eink-bordered flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors',
              activeCard === 'recap'
                ? 'btn-contrast border-transparent'
                : 'bg-base-100 hover:bg-base-200 border-base-content/15',
            )}
          >
            <span className='flex items-center gap-1.5 text-xs font-semibold'>
              <MdHistory size={15} />
              帮我接上进度
            </span>
            <span
              className={clsx(
                'text-[11px] leading-snug',
                activeCard === 'recap' ? 'opacity-80' : 'text-base-content/60',
              )}
            >
              仅看已读，30 秒防剧透回溯
            </span>
          </button>

          <button
            type='button'
            disabled={loading}
            onClick={() => void handleRescue()}
            className={clsx(
              'eink-bordered flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors',
              activeCard === 'rescue'
                ? 'btn-contrast border-transparent'
                : 'bg-base-100 hover:bg-base-200 border-base-content/15',
            )}
          >
            <span className='flex items-center gap-1.5 text-xs font-semibold'>
              <MdSupport size={15} />
              有点读不下去
            </span>
            <span
              className={clsx(
                'text-[11px] leading-snug',
                activeCard === 'rescue' ? 'opacity-80' : 'text-base-content/60',
              )}
            >
              只拆当前这一小节的主干
            </span>
          </button>
        </div>

        {/* Result card */}
        {loading && (
          <div className='eink-bordered bg-base-200/50 border-base-content/10 text-base-content/70 rounded-xl border px-3 py-3 text-xs'>
            {activeCard === 'recap'
              ? 'Noe 正在只翻你读过的前文，放心不剧透…'
              : 'Noe 正在把当前这一小节拆成大白话地图…'}
          </div>
        )}

        {!loading && activeCard === 'recap' && recapResult && (
          <div className='eink-bordered bg-base-200/40 border-base-content/15 space-y-2 rounded-xl border p-3 text-xs leading-relaxed'>
            <div className='font-medium'>{recapResult.reply}</div>
            {recapResult.storySoFar && (
              <p className='text-base-content/85'>{recapResult.storySoFar}</p>
            )}
            {recapResult.keyAnchors.length > 0 && (
              <ul className='space-y-1 pt-0.5'>
                {recapResult.keyAnchors.map((anchor, idx) => (
                  <li key={idx} className='text-base-content/80 flex gap-1.5'>
                    <span className='text-base-content/45 shrink-0'>•</span>
                    <span>{anchor}</span>
                  </li>
                ))}
              </ul>
            )}
            {recapResult.resumeCue && (
              <div className='text-base-content/65 border-base-content/10 border-t pt-1.5 text-[11px]'>
                {recapResult.resumeCue}
              </div>
            )}
          </div>
        )}

        {!loading && activeCard === 'rescue' && rescueResult && (
          <div className='eink-bordered bg-base-200/40 border-base-content/15 space-y-2 rounded-xl border p-3 text-xs leading-relaxed'>
            <div className='font-medium'>{rescueResult.reply}</div>
            {rescueResult.sectionMap.length > 0 && (
              <ol className='space-y-1.5'>
                {rescueResult.sectionMap.map((step, idx) => (
                  <li key={idx} className='text-base-content/85 flex gap-1.5'>
                    <span className='text-base-content/50 shrink-0 font-semibold'>{idx + 1}.</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            )}
            {rescueResult.pacingAdvice && (
              <div className='text-base-content/75 border-base-content/10 border-t pt-1.5'>
                {rescueResult.pacingAdvice}
              </div>
            )}
            {rescueResult.suggestTts && (
              <div className='flex items-center justify-between gap-2 pt-1'>
                <span className='text-base-content/60 text-[11px]'>{rescueResult.ttsReason}</span>
                <button
                  type='button'
                  onClick={handleToggleTts}
                  className='btn btn-xs btn-contrast shrink-0 gap-1'
                >
                  <MdHeadphones size={13} />
                  {ttsEnabled ? '停止听书' : '切听书'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* 3. Companion timer & TTS shortcut */}
        <div className='border-base-content/10 space-y-2 border-t pt-2.5'>
          <div className='flex items-center justify-between text-xs'>
            <span className='text-base-content/70 flex items-center gap-1 font-medium'>
              <MdAlarm size={14} />
              陪读定时提醒
            </span>
            {activeTimerForBook && (
              <button
                type='button'
                onClick={() => setReaderTimer(null)}
                className='text-base-content/55 hover:text-base-content text-[11px] underline'
              >
                {activeTimerForBook.mode === 'chapter'
                  ? '本章结束后提醒 · 取消'
                  : `剩余约 ${remainingTimerMins} 分钟 · 取消`}
              </button>
            )}
          </div>
          <div className='flex flex-wrap gap-1.5'>
            {TIMER_PRESETS.map((mins) => {
              const selected =
                activeTimerForBook?.mode === 'minutes' && activeTimerForBook.minutes === mins;
              return (
                <button
                  key={mins}
                  type='button'
                  onClick={() => handleSelectMinuteTimer(mins)}
                  className={clsx(
                    'eink-bordered rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    selected
                      ? 'btn-contrast border-transparent'
                      : 'border-base-content/15 hover:bg-base-200',
                  )}
                >
                  {mins} 分钟
                </button>
              );
            })}
            <button
              type='button'
              onClick={handleToggleChapterTimer}
              className={clsx(
                'eink-bordered rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                activeTimerForBook?.mode === 'chapter'
                  ? 'btn-contrast border-transparent'
                  : 'border-base-content/15 hover:bg-base-200',
              )}
            >
              读完本章
            </button>
          </div>
        </div>
      </div>

      {/* Footer quick action: Eye-rest TTS handoff */}
      <div className='border-base-content/10 flex items-center justify-between gap-2 border-t px-3.5 py-2'>
        <span className='text-base-content/55 text-[11px]'>
          {isMuted ? '本次阅读已静默提醒' : '眼睛累了可以闭眼听书'}
        </span>
        <button
          type='button'
          onClick={handleToggleTts}
          className='eink-bordered border-base-content/15 hover:bg-base-200 flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium'
        >
          <MdHeadphones size={14} />
          {ttsEnabled ? '停止听书' : '切听书闭眼听'}
        </button>
      </div>
    </div>
  );
};

export default NoeReaderPopover;
