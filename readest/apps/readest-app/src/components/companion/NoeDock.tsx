'use client';

import clsx from 'clsx';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MdClose, MdHeadphones, MdHistory } from 'react-icons/md';

import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { useLibraryStore } from '@/store/libraryStore';
import { useBookDataStore } from '@/store/bookDataStore';
import { useReaderStore } from '@/store/readerStore';
import { useBookProgress } from '@/store/readerProgressStore';
import { saveSysSettings } from '@/helpers/settings';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import { eventDispatcher } from '@/utils/event';
import { isForcedMobileLayout } from '@/app/reader/utils/mobileLayout';
import {
  TTS_MINI_PLAYER_HEIGHT,
  getTTSMiniPlayerBottomOffset,
} from '@/app/reader/utils/ttsMiniPlayerPosition';
import { NoeAvatar } from './NoeAvatar';
import { NoePopover } from './NoePopover';
import { NoeReaderPopover } from './NoeReaderPopover';
import { useNoeStore } from './noeStore';
import {
  computeNoeReaderDockBottomOffset,
  evaluateLibraryNudge,
  evaluateReaderBreakpointNudge,
  isLateNightLocalHour,
  shouldShowReaderNoeDock,
} from './noeNudgeEngine';
import {
  NoeSessionClock,
  createMinuteReaderTimer,
  getMinuteTimerRemainingMs,
  syncMinuteTimerWithClock,
} from './noeSessionClock';
import type { LibraryBookSnapshot } from './types';

interface NoeDockProps {
  variant: 'library' | 'reader';
  bookKey?: string;
  bottomInset?: number;
  popoverContent?: React.ReactNode;
}

const BUBBLE_AUTO_DISMISS_MS = 8500;
const SESSION_TICK_INTERVAL_MS = 60_000;
const TIMER_POLL_INTERVAL_MS = 15_000;
const ACTIVITY_THROTTLE_MS = 5_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const IFRAME_ACTIVITY_TYPES = new Set([
  'iframe-single-click',
  'iframe-wheel',
  'iframe-keydown',
  'iframe-mouseup',
]);

/**
 * Floating Noe companion dock shared between Library and Reader.
 * - Library: persistent corner dock with book-recommendation popover.
 * - Reader (Plan A): completely hidden during immersive reading (zero text occlusion);
 *   appears alongside the reader toolbar and auto-lifts above mobile NavigationBar & TTSMiniPlayer,
 *   or briefly peeks out on natural breakpoints / timer completion.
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
  const { envConfig, appService } = useEnv();
  const safeAreaBottom = useThemeStore((s) => s.safeAreaInsets?.bottom ?? 0);
  const isIPhoneDuo = useThemeStore((s) => s.isIPhoneDuo);
  const mood = useNoeStore((s) => s.mood);
  const activeNudge = useNoeStore((s) => s.activeNudge);
  const isPopoverOpen = useNoeStore((s) => s.isPopoverOpen);
  const mutedBookKey = useNoeStore((s) => s.mutedBookKey);
  const readerTimer = useNoeStore((s) => s.readerTimer);
  const showNudge = useNoeStore((s) => s.showNudge);
  const dismissNudge = useNoeStore((s) => s.dismissNudge);
  const setPopoverOpen = useNoeStore((s) => s.setPopoverOpen);
  const setReaderTimer = useNoeStore((s) => s.setReaderTimer);
  const setPendingReaderAction = useNoeStore((s) => s.setPendingReaderAction);

  const [viewportMaxHeight, setViewportMaxHeight] = useState<number | null>(null);
  const [keyboardLiftPx, setKeyboardLiftPx] = useState(0);
  const [panelTopOffset, setPanelTopOffset] = useState(0);

  const library = useLibraryStore((s) => s.library);
  const getBookData = useBookDataStore((s) => s.getBookData);
  const hoveredBookKey = useReaderStore((s) => s.hoveredBookKey);
  const bottomBarTab = useReaderStore((s) => s.bottomBarTab);
  const getViewSettings = useReaderStore((s) => s.getViewSettings);
  const getViewState = useReaderStore((s) => s.getViewState);
  const progress = useBookProgress(variant === 'reader' ? (bookKey ?? null) : null);

  const sessionClockRef = useRef<NoeSessionClock>(
    new NoeSessionClock(Date.now(), {
      initialHidden: typeof document !== 'undefined' ? document.hidden : false,
      initialFocused: typeof document !== 'undefined' ? document.hasFocus() : true,
    }),
  );
  const lastActivitySignalRef = useRef<number>(0);
  const prevSectionHrefRef = useRef<string | null>(null);
  const halfwayAlertedRef = useRef<boolean>(false);
  const openedBookKeyRef = useRef<string | null>(null);

  const isReader = variant === 'reader';
  const barVisible = isReader && Boolean(bookKey) && hoveredBookKey === bookKey;
  const viewSettings = isReader && bookKey ? getViewSettings(bookKey) : null;
  const viewState = isReader && bookKey ? getViewState(bookKey) : null;
  const ttsActive = Boolean(viewState?.ttsEnabled);
  const isMuted = isReader && Boolean(bookKey) && mutedBookKey === bookKey;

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

  // Measure open footer bar / expanded mobile action panel to clear it cleanly (mirrors TTSMiniPlayer)
  useLayoutEffect(() => {
    if (!isReader || !bookKey || !barVisible || typeof document === 'undefined') {
      setPanelTopOffset(0);
      return;
    }
    const cell = document.getElementById(`gridcell-${bookKey}`);
    const footer = cell?.querySelector<HTMLElement>('.footer-bar');
    if (!cell || !footer) {
      setPanelTopOffset(0);
      return;
    }
    const panel = bottomBarTab
      ? footer.querySelector<HTMLElement>(`.footerbar-${bottomBarTab}-mobile`)
      : null;
    const measure = () => {
      const parent = footer.offsetParent;
      const footerTop =
        footer.offsetTop + (parent ? parent.getBoundingClientRect().top + parent.clientTop : 0);
      const settledTop = panel?.getBoundingClientRect().height
        ? footerTop + footer.clientTop + panel.offsetTop
        : footerTop;
      setPanelTopOffset(
        Math.max(0, Math.round(cell.getBoundingClientRect().bottom - settledTop - safeAreaBottom)),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(cell);
    observer.observe(footer);
    if (panel) observer.observe(panel);
    return () => observer.disconnect();
  }, [isReader, bookKey, barVisible, bottomBarTab, safeAreaBottom]);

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

  // Keep reader session clock & minute countdown in sync with foreground/focus/idle/activity
  useEffect(() => {
    if (!isReader || !bookKey || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const syncTimer = (now: number) => {
      const current = useNoeStore.getState().readerTimer;
      if (!current || current.bookKey !== bookKey || current.mode !== 'minutes') return;
      const synced = syncMinuteTimerWithClock(current, sessionClockRef.current.isRunning(now), now);
      if (synced !== current) {
        setReaderTimer(synced);
      }
    };

    const noteActivity = () => {
      const now = Date.now();
      if (now - lastActivitySignalRef.current < ACTIVITY_THROTTLE_MS) return;
      lastActivitySignalRef.current = now;
      sessionClockRef.current.onActivity(now);
      syncTimer(now);
    };

    const onVisibilityChange = () => {
      const now = Date.now();
      sessionClockRef.current.onVisibilityChange(document.hidden, now);
      syncTimer(now);
    };

    const onBlur = () => {
      const now = Date.now();
      sessionClockRef.current.onFocusChange(false, now);
      syncTimer(now);
    };

    const onFocus = () => {
      const now = Date.now();
      sessionClockRef.current.onFocusChange(true, now);
      syncTimer(now);
    };

    const onMessage = (event: MessageEvent) => {
      if (
        event.data &&
        event.data.bookKey === bookKey &&
        typeof event.data.type === 'string' &&
        IFRAME_ACTIVITY_TYPES.has(event.data.type)
      ) {
        noteActivity();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pointerdown', noteActivity, { passive: true });
    window.addEventListener('touchstart', noteActivity, { passive: true });
    window.addEventListener('wheel', noteActivity, { passive: true });
    window.addEventListener('keydown', noteActivity, { passive: true });
    window.addEventListener('message', onMessage);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pointerdown', noteActivity);
      window.removeEventListener('touchstart', noteActivity);
      window.removeEventListener('wheel', noteActivity);
      window.removeEventListener('keydown', noteActivity);
      window.removeEventListener('message', onMessage);
    };
  }, [isReader, bookKey, setReaderTimer]);

  // Pause visual-reading clock while TTS narration is active
  useEffect(() => {
    if (!isReader || !bookKey) return;
    const now = Date.now();
    sessionClockRef.current.onTtsChange(ttsActive, now);
    const current = useNoeStore.getState().readerTimer;
    if (current && current.bookKey === bookKey && current.mode === 'minutes') {
      const synced = syncMinuteTimerWithClock(current, sessionClockRef.current.isRunning(now), now);
      if (synced !== current) {
        setReaderTimer(synced);
      }
    }
  }, [isReader, bookKey, ttsActive, setReaderTimer]);

  // Reader breakpoint 1: opening a book (reunion / late-night / hello) + 40-minute rest timer
  useEffect(() => {
    if (variant !== 'reader' || !bookKey) return;
    if (openedBookKeyRef.current !== bookKey) {
      openedBookKeyRef.current = bookKey;
      const now = Date.now();
      sessionClockRef.current.onVisibilityChange(
        typeof document !== 'undefined' ? document.hidden : false,
        now,
      );
      sessionClockRef.current.onFocusChange(
        typeof document !== 'undefined' ? document.hasFocus() : true,
        now,
      );
      sessionClockRef.current.onTtsChange(ttsActive, now);
      sessionClockRef.current.reset(now);
      prevSectionHrefRef.current = null;
      halfwayAlertedRef.current = false;

      if (useNoeStore.getState().mutedBookKey !== bookKey) {
        const bookData = getBookData(bookKey);
        const bookTitle = bookData?.book?.title ?? '';
        const bookHash = bookData?.book?.hash;
        const matchedLibBook = bookHash ? library.find((b) => b.hash === bookHash) : undefined;
        const idleDays =
          matchedLibBook?.updatedAt && matchedLibBook.updatedAt > 0
            ? Math.max(0, Math.floor((Date.now() - matchedLibBook.updatedAt) / DAY_MS))
            : 0;
        const pct =
          progress?.pageinfo && progress.pageinfo.total > 0
            ? Math.round(((progress.pageinfo.current ?? 0) / progress.pageinfo.total) * 100)
            : matchedLibBook &&
                Array.isArray(matchedLibBook.progress) &&
                matchedLibBook.progress.length >= 2 &&
                matchedLibBook.progress[1]! > 0
              ? Math.round((matchedLibBook.progress[0]! / matchedLibBook.progress[1]!) * 100)
              : undefined;
        const { lastReaderNudgeAt } = useNoeStore.getState();
        const nudge = evaluateReaderBreakpointNudge({
          event: 'open',
          bookTitle,
          progressPercent: pct,
          idleDays,
          isLateNight: isLateNightLocalHour(),
          sessionMinutes: 0,
          lastShownAt: lastReaderNudgeAt,
        });
        if (nudge) {
          showNudge(nudge, 'reader');
        }
      }
    }

    const timer = setInterval(() => {
      const now = Date.now();
      if (!sessionClockRef.current.isRunning(now)) return;
      if (useNoeStore.getState().mutedBookKey === bookKey) return;
      const bookData = getBookData(bookKey);
      const bookTitle = bookData?.book?.title ?? '';
      const sessionMinutes = sessionClockRef.current.getActiveMinutes(now);
      const { lastReaderNudgeAt, lastLongSessionAlertAt } = useNoeStore.getState();
      const nudge = evaluateReaderBreakpointNudge({
        event: 'session-tick',
        bookTitle,
        sessionMinutes,
        lastShownAt: lastReaderNudgeAt,
        lastLongSessionAlertAt,
        nowMs: now,
      });
      if (nudge) {
        showNudge(nudge, 'reader');
      }
    }, SESSION_TICK_INTERVAL_MS);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant, bookKey]);

  // Reader companion custom minute timer watcher (pauses with reading clock)
  useEffect(() => {
    if (!isReader || !bookKey) return;
    if (!readerTimer || readerTimer.bookKey !== bookKey || readerTimer.mode !== 'minutes') {
      return;
    }
    const check = () => {
      const now = Date.now();
      const current = useNoeStore.getState().readerTimer;
      if (!current || current.bookKey !== bookKey || current.mode !== 'minutes') return;
      const running = sessionClockRef.current.isRunning(now);
      const synced = syncMinuteTimerWithClock(current, running, now);
      if (!synced) {
        setReaderTimer(null);
        return;
      }
      if (synced !== current) {
        setReaderTimer(synced);
      }
      if (synced.runningSinceMs !== null && getMinuteTimerRemainingMs(synced, now) <= 0) {
        setReaderTimer(null);
        showNudge(
          {
            id: `reader-timer-${now}`,
            kind: 'timer-done',
            mood: 'rest',
            text: `定好的 ${synced.minutes} 分钟到点啦！歇歇眼睛，或者切听书闭眼听？`,
            createdAt: now,
            action: 'tts',
          },
          'reader',
        );
      }
    };
    check();
    const id = setInterval(check, TIMER_POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [isReader, bookKey, readerTimer, setReaderTimer, showNudge]);

  // Reader breakpoint 2: chapter completion (including chapter-timer trigger) & halfway milestone
  useEffect(() => {
    if (variant !== 'reader' || !bookKey || !progress) return;
    const now = Date.now();
    sessionClockRef.current.onActivity(now);
    const currentHref = progress.sectionHref ?? null;
    const bookTitle = getBookData(bookKey)?.book?.title ?? '';
    const sessionMinutes = sessionClockRef.current.getActiveMinutes(now);

    if (
      !isMuted &&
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
      const activeTimer = useNoeStore.getState().readerTimer;
      if (activeTimer && activeTimer.bookKey === bookKey && activeTimer.mode === 'chapter') {
        setReaderTimer(null);
        showNudge(
          {
            id: `reader-chapter-timer-${Date.now()}`,
            kind: 'timer-done',
            mood: 'rest',
            text: '这一章读完啦，按约定提醒你歇一会，或者切听书闭眼听？',
            createdAt: Date.now(),
            action: 'tts',
          },
          'reader',
        );
      } else if (!isMuted) {
        const { lastReaderNudgeAt } = useNoeStore.getState();
        const nudge = evaluateReaderBreakpointNudge({
          event: 'chapter-complete',
          bookTitle,
          isLateNight: isLateNightLocalHour(),
          sessionMinutes,
          lastShownAt: lastReaderNudgeAt,
        });
        if (nudge) {
          showNudge(nudge, 'reader');
        }
      }
    }
    if (currentHref) {
      prevSectionHrefRef.current = currentHref;
    }
  }, [variant, bookKey, progress, getBookData, showNudge, setReaderTimer, isMuted]);

  // Dismiss expanded Noe popover on Android system Back (edge swipe) / Escape,
  // acquiring native back-key interception only while the popover is open so
  // Library root Back still exits the app once Noe is closed.
  useKeyDownActions({
    onCancel: () => {
      setPopoverOpen(false);
      (document.activeElement as HTMLElement)?.blur();
    },
    enabled: isPopoverOpen,
  });

  // Ensure popover state never stays stuck open if NoeDock unmounts across routes
  useEffect(() => {
    return () => {
      if (useNoeStore.getState().isPopoverOpen) {
        useNoeStore.getState().setPopoverOpen(false);
      }
    };
  }, []);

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

  const handleBubbleClick = () => {
    if (isReader && activeNudge?.action === 'recap') {
      setPendingReaderAction('recap');
    }
    setPopoverOpen(true);
  };

  const handleBubbleTtsClick = () => {
    if (!bookKey) return;
    dismissNudge();
    eventDispatcher.dispatch('tts-speak', { bookKey });
  };

  const handleSnoozeTenMins = () => {
    if (!bookKey) return;
    const now = Date.now();
    dismissNudge();
    setReaderTimer(
      createMinuteReaderTimer(bookKey, 10, now, sessionClockRef.current.isRunning(now)),
    );
  };

  // Plan A: in reader, stay completely invisible during immersive reading
  if (
    isReader &&
    !shouldShowReaderNoeDock({
      barVisible,
      hasActiveNudge: Boolean(activeNudge),
      isPopoverOpen,
    })
  ) {
    return null;
  }

  const effectiveBottomInset = Math.max(bottomInset, safeAreaBottom);
  const forceMobileLayout = isForcedMobileLayout(appService?.isMobile, isIPhoneDuo);
  const usesMobileBar =
    forceMobileLayout ||
    (typeof window !== 'undefined' && (window.innerWidth < 640 || window.innerHeight < 640));

  const ttsBottomOffset =
    isReader && viewSettings
      ? getTTSMiniPlayerBottomOffset(viewSettings, { barVisible, usesMobileBar, panelTopOffset })
      : 16;

  const readerBottomOffsetPx = isReader
    ? computeNoeReaderDockBottomOffset({
        barVisible,
        usesMobileBar,
        panelTopOffset,
        ttsActive,
        ttsBottomOffset,
        ttsMiniPlayerHeight: TTS_MINI_PLAYER_HEIGHT,
      })
    : 0;

  const dockStyle = {
    '--noe-bottom-inset': `${effectiveBottomInset}px`,
    '--noe-keyboard-lift': `${keyboardLiftPx}px`,
    '--noe-reader-offset': `${readerBottomOffsetPx}px`,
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
          'fixed end-3 sm:end-4 z-30 flex flex-col items-end gap-2 pointer-events-none transition-[bottom] duration-200',
          isReader
            ? 'bottom-[calc(var(--noe-bottom-inset)+var(--noe-keyboard-lift)+var(--noe-reader-offset))] sm:end-5'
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
            aria-label={isReader ? 'Noe 陪读管家' : 'Noe 阅读伴侣'}
          >
            {popoverContent ??
              (isReader && bookKey ? (
                <NoeReaderPopover
                  bookKey={bookKey}
                  getActiveSessionMs={() => sessionClockRef.current.getActiveMs(Date.now())}
                  isSessionRunning={() => sessionClockRef.current.isRunning(Date.now())}
                  onClose={() => setPopoverOpen(false)}
                  onHideNoe={handleHideNoe}
                />
              ) : (
                <NoePopover
                  librarySnapshots={librarySnapshots}
                  onClose={() => setPopoverOpen(false)}
                  onHideNoe={handleHideNoe}
                />
              ))}
          </div>
        )}

        {/* Transient speech bubble */}
        {!isPopoverOpen && activeNudge && (
          <div
            className={clsx(
              'pointer-events-auto select-text eink-bordered bg-base-100 text-base-content',
              'border-base-content/15 max-w-[min(78vw,272px)] rounded-2xl rounded-br-sm border px-3 py-2 text-xs leading-relaxed shadow-md',
              'flex flex-col gap-1.5',
            )}
            role='status'
          >
            <div className='flex items-start gap-2'>
              <span
                onClick={handleBubbleClick}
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
            {isReader && activeNudge.action === 'recap' && (
              <div className='flex justify-end'>
                <button
                  type='button'
                  onClick={handleBubbleClick}
                  className='btn btn-xs btn-contrast gap-1'
                >
                  <MdHistory size={13} />
                  帮我接上进度
                </button>
              </div>
            )}
            {isReader && activeNudge.action === 'tts' && (
              <div className='flex items-center justify-end gap-1.5'>
                {activeNudge.kind === 'timer-done' && (
                  <button
                    type='button'
                    onClick={handleSnoozeTenMins}
                    className='eink-bordered border-base-content/15 hover:bg-base-200 rounded-full border px-2 py-0.5 text-[11px]'
                  >
                    再读 10 分钟
                  </button>
                )}
                <button
                  type='button'
                  onClick={handleBubbleTtsClick}
                  className='btn btn-xs btn-contrast gap-1'
                >
                  <MdHeadphones size={13} />
                  切听书
                </button>
              </div>
            )}
          </div>
        )}

        {/* Mascot button (min 44px touch target on mobile) */}
        <button
          type='button'
          onClick={() => setPopoverOpen(!isPopoverOpen)}
          aria-label={
            isPopoverOpen ? '收起 Noe' : isReader ? '打开陪读管家 Noe' : '打开阅读伴侣 Noe'
          }
          title={isReader ? 'Noe · 陪读管家' : 'Noe · 阅读伴侣'}
          className={clsx(
            'pointer-events-auto eink-bordered bg-base-100 text-base-content border-base-content/15',
            'flex items-center justify-center rounded-full border shadow-md transition-all duration-200 hover:scale-105 active:scale-95',
            isReader
              ? 'h-11 w-11 opacity-90 hover:opacity-100'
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
