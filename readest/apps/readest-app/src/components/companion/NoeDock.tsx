'use client';

import clsx from 'clsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MdClose } from 'react-icons/md';

import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { useLibraryStore } from '@/store/libraryStore';
import { useBookDataStore } from '@/store/bookDataStore';
import { useBookProgress } from '@/store/readerProgressStore';
import { saveSysSettings } from '@/helpers/settings';
import { NoeAvatar } from './NoeAvatar';
import { NoePopover } from './NoePopover';
import { useNoeStore } from './noeStore';
import { evaluateLibraryNudge, evaluateReaderBreakpointNudge } from './noeNudgeEngine';
import type { LibraryBookSnapshot } from './types';

interface NoeDockProps {
  variant: 'library' | 'reader';
  bookKey?: string;
  bottomInset?: number;
  popoverContent?: React.ReactNode;
}

const BUBBLE_AUTO_DISMISS_MS = 8500;
const SESSION_TICK_INTERVAL_MS = 60_000;

/**
 * Floating Noe companion dock shared between Library and Reader.
 * Renders nothing (zero timers/listeners) when `settings.noeCompanionEnabled === false`.
 */
export const NoeDock: React.FC<NoeDockProps> = ({
  variant,
  bookKey,
  bottomInset = 0,
  popoverContent,
}) => {
  const noeEnabled = useSettingsStore((s) => s.settings.noeCompanionEnabled ?? true);
  if (!noeEnabled) return null;

  return (
    <NoeDockActive
      variant={variant}
      bookKey={bookKey}
      bottomInset={bottomInset}
      popoverContent={popoverContent}
    />
  );
};

const NoeDockActive: React.FC<NoeDockProps> = ({
  variant,
  bookKey,
  bottomInset = 0,
  popoverContent,
}) => {
  const { envConfig } = useEnv();
  const safeAreaBottom = useThemeStore((s) => s.safeAreaInsets?.bottom ?? 0);
  const mood = useNoeStore((s) => s.mood);
  const activeNudge = useNoeStore((s) => s.activeNudge);
  const isPopoverOpen = useNoeStore((s) => s.isPopoverOpen);
  const showNudge = useNoeStore((s) => s.showNudge);
  const dismissNudge = useNoeStore((s) => s.dismissNudge);
  const setPopoverOpen = useNoeStore((s) => s.setPopoverOpen);

  const [viewportMaxHeight, setViewportMaxHeight] = useState<number | null>(null);
  const [keyboardLiftPx, setKeyboardLiftPx] = useState(0);

  const library = useLibraryStore((s) => s.library);
  const getBookData = useBookDataStore((s) => s.getBookData);
  const progress = useBookProgress(variant === 'reader' ? (bookKey ?? null) : null);

  const sessionStartRef = useRef<number>(Date.now());
  const prevSectionHrefRef = useRef<string | null>(null);
  const halfwayAlertedRef = useRef<boolean>(false);
  const openedBookKeyRef = useRef<string | null>(null);

  const librarySnapshots: LibraryBookSnapshot[] = useMemo(() => {
    return library
      .filter((b) => !b.deletedAt)
      .map((b) => ({
        id: b.hash,
        title: b.title || '未命名书籍',
        author: b.author,
        progressPercent:
          Array.isArray(b.progress) && b.progress.length >= 2 && b.progress[1]! > 0
            ? Math.round((b.progress[0]! / b.progress[1]!) * 100)
            : 0,
        updatedAt: b.updatedAt,
      }));
  }, [library]);

  // Library welcome nudge on mount (respects cooldown)
  useEffect(() => {
    if (variant !== 'library') return;
    const { lastLibraryNudgeAt, isPopoverOpen: openNow } = useNoeStore.getState();
    if (openNow) return;
    const nudge = evaluateLibraryNudge({
      books: librarySnapshots,
      lastShownAt: lastLibraryNudgeAt,
    });
    if (nudge) {
      showNudge(nudge, 'library');
    }
  }, [variant, librarySnapshots, showNudge]);

  // Reader breakpoint 1: opening a book + 40-minute rest timer
  useEffect(() => {
    if (variant !== 'reader' || !bookKey) return;
    if (openedBookKeyRef.current !== bookKey) {
      openedBookKeyRef.current = bookKey;
      sessionStartRef.current = Date.now();
      prevSectionHrefRef.current = null;
      halfwayAlertedRef.current = false;

      const bookData = getBookData(bookKey);
      const bookTitle = bookData?.book?.title ?? '';
      const pct =
        progress?.pageinfo && progress.pageinfo.total > 0
          ? Math.round(((progress.pageinfo.current ?? 0) / progress.pageinfo.total) * 100)
          : undefined;
      const { lastReaderNudgeAt } = useNoeStore.getState();
      const nudge = evaluateReaderBreakpointNudge({
        event: 'open',
        bookTitle,
        progressPercent: pct,
        sessionMinutes: 0,
        lastShownAt: lastReaderNudgeAt,
      });
      if (nudge) {
        showNudge(nudge, 'reader');
      }
    }

    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const bookData = getBookData(bookKey);
      const bookTitle = bookData?.book?.title ?? '';
      const sessionMinutes = (Date.now() - sessionStartRef.current) / 60_000;
      const { lastReaderNudgeAt, lastLongSessionAlertAt } = useNoeStore.getState();
      const nudge = evaluateReaderBreakpointNudge({
        event: 'session-tick',
        bookTitle,
        sessionMinutes,
        lastShownAt: lastReaderNudgeAt,
        lastLongSessionAlertAt,
      });
      if (nudge) {
        showNudge(nudge, 'reader');
      }
    }, SESSION_TICK_INTERVAL_MS);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant, bookKey]);

  // Reader breakpoint 2: chapter completion & halfway milestone (never interrupts mid-page)
  useEffect(() => {
    if (variant !== 'reader' || !bookKey || !progress) return;
    const currentHref = progress.sectionHref ?? null;
    const bookTitle = getBookData(bookKey)?.book?.title ?? '';
    const sessionMinutes = (Date.now() - sessionStartRef.current) / 60_000;

    if (
      !halfwayAlertedRef.current &&
      progress.pageinfo &&
      progress.pageinfo.total >= 10 &&
      progress.pageinfo.current !== undefined
    ) {
      const pct = (progress.pageinfo.current / progress.pageinfo.total) * 100;
      if (pct >= 50 && pct <= 53) {
        halfwayAlertedRef.current = true;
        const { lastReaderNudgeAt } = useNoeStore.getState();
        const nudge = evaluateReaderBreakpointNudge({
          event: 'halfway',
          bookTitle,
          progressPercent: pct,
          sessionMinutes,
          lastShownAt: lastReaderNudgeAt,
        });
        if (nudge) {
          showNudge(nudge, 'reader');
        }
      }
    }

    if (currentHref && prevSectionHrefRef.current && currentHref !== prevSectionHrefRef.current) {
      const { lastReaderNudgeAt } = useNoeStore.getState();
      const nudge = evaluateReaderBreakpointNudge({
        event: 'chapter-complete',
        bookTitle,
        sessionMinutes,
        lastShownAt: lastReaderNudgeAt,
      });
      if (nudge) {
        showNudge(nudge, 'reader');
      }
    }
    if (currentHref) {
      prevSectionHrefRef.current = currentHref;
    }
  }, [variant, bookKey, progress, getBookData, showNudge]);

  // Auto-dismiss transient bubble after a short pause
  useEffect(() => {
    if (!activeNudge) return;
    const timer = setTimeout(() => {
      dismissNudge();
    }, BUBBLE_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [activeNudge, dismissNudge]);

  // Keep popover visible above mobile virtual keyboard via visualViewport
  useEffect(() => {
    if (!isPopoverOpen || typeof window === 'undefined' || !window.visualViewport) {
      setViewportMaxHeight(null);
      setKeyboardLiftPx(0);
      return;
    }
    const vv = window.visualViewport;
    const syncViewport = () => {
      const keyboardHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardLiftPx(keyboardHeight > 80 ? keyboardHeight : 0);
      const available = Math.max(240, Math.min(520, Math.floor(vv.height * 0.72)));
      setViewportMaxHeight(available);
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [isPopoverOpen]);

  const handleHideNoe = () => {
    setPopoverOpen(false);
    dismissNudge();
    void saveSysSettings(envConfig, 'noeCompanionEnabled', false);
  };

  const isReader = variant === 'reader';
  const effectiveBottomInset = Math.max(bottomInset, safeAreaBottom);
  const dockStyle = {
    '--noe-bottom-inset': `${effectiveBottomInset}px`,
    '--noe-keyboard-lift': `${keyboardLiftPx}px`,
  } as React.CSSProperties;

  return (
    <>
      {/* Click-outside backdrop to dismiss popover easily on mobile & desktop */}
      {isPopoverOpen && (
        <div
          className='fixed inset-0 z-[29] bg-black/15 sm:bg-transparent [html[data-eink=true]_&]:bg-transparent'
          onClick={() => setPopoverOpen(false)}
          aria-hidden='true'
        />
      )}

      <div
        className={clsx(
          'fixed end-3 sm:end-4 z-30 flex flex-col items-end gap-2 pointer-events-none',
          isReader
            ? 'bottom-[calc(var(--noe-bottom-inset)+var(--noe-keyboard-lift)+20px)] sm:end-5'
            : 'bottom-[calc(var(--noe-bottom-inset)+var(--noe-keyboard-lift)+72px)] sm:bottom-[calc(var(--noe-bottom-inset)+var(--noe-keyboard-lift)+20px)]',
        )}
        style={dockStyle}
        data-testid={`noe-dock-${variant}`}
      >
        {/* Popover panel */}
        {isPopoverOpen && (
          <div
            className={clsx(
              'pointer-events-auto select-text eink-bordered bg-base-100 text-base-content',
              'border-base-content/15 w-[calc(100vw-24px)] sm:w-[min(92vw,356px)] rounded-2xl border shadow-xl',
              'flex flex-col overflow-hidden',
            )}
            style={
              viewportMaxHeight
                ? { maxHeight: `${viewportMaxHeight}px` }
                : { maxHeight: 'min(72dvh, 520px)' }
            }
            role='dialog'
            aria-label='Noe 阅读伴侣'
          >
            {popoverContent ?? (
              <NoePopover
                librarySnapshots={librarySnapshots}
                onClose={() => setPopoverOpen(false)}
                onHideNoe={handleHideNoe}
              />
            )}
          </div>
        )}

        {/* Transient speech bubble */}
        {!isPopoverOpen && activeNudge && (
          <div
            className={clsx(
              'pointer-events-auto select-text eink-bordered bg-base-100 text-base-content',
              'border-base-content/15 max-w-[min(78vw,260px)] rounded-2xl rounded-br-sm border px-3 py-2 text-xs leading-relaxed shadow-md',
              'flex items-start gap-2',
            )}
            role='status'
          >
            <span
              onClick={() => setPopoverOpen(true)}
              className='cursor-pointer text-left flex-1 select-text'
            >
              {activeNudge.text}
            </span>
            <button
              type='button'
              onClick={dismissNudge}
              aria-label='关闭提示'
              className='text-base-content/50 hover:text-base-content mt-0.5 shrink-0'
            >
              <MdClose size={13} />
            </button>
          </div>
        )}

        {/* Mascot button (min 44px touch target on mobile) */}
        <button
          type='button'
          onClick={() => setPopoverOpen(!isPopoverOpen)}
          aria-label={isPopoverOpen ? '收起 Noe' : '打开阅读伴侣 Noe'}
          title='Noe · 阅读伴侣'
          className={clsx(
            'pointer-events-auto eink-bordered bg-base-100 text-base-content border-base-content/15',
            'flex items-center justify-center rounded-full border shadow-md transition-all duration-200 hover:scale-105 active:scale-95',
            isReader
              ? 'h-11 w-11 opacity-80 hover:opacity-100'
              : 'h-12 w-12 opacity-95 hover:opacity-100',
          )}
        >
          <NoeAvatar mood={mood} size={isReader ? 34 : 42} />
        </button>
      </div>
    </>
  );
};

export default NoeDock;
