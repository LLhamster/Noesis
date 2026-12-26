import type { LibraryBookSnapshot, NoeNudge } from './types';

export const LIBRARY_NUDGE_COOLDOWN_MS = 30 * 60 * 1000;
export const READER_OPEN_COOLDOWN_MS = 20 * 60 * 1000;
export const CHAPTER_COMPLETE_COOLDOWN_MS = 8 * 60 * 1000;
export const LONG_SESSION_THRESHOLD_MINUTES = 40;
export const LONG_SESSION_COOLDOWN_MS = 40 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

const shortTitle = (title: string): string => {
  const trimmed = title.trim();
  if (trimmed.length <= 14) return trimmed;
  return `${trimmed.slice(0, 13)}…`;
};

export interface LibraryNudgeInput {
  books: LibraryBookSnapshot[];
  todayReadingMinutes?: number;
  streakDays?: number;
  lastShownAt?: number;
  nowMs?: number;
}

export function evaluateLibraryNudge(input: LibraryNudgeInput): NoeNudge | null {
  const nowMs = input.nowMs ?? Date.now();
  if (input.lastShownAt && nowMs - input.lastShownAt < LIBRARY_NUDGE_COOLDOWN_MS) {
    return null;
  }

  const todayMinutes = Math.floor(input.todayReadingMinutes ?? 0);
  if (todayMinutes >= 30) {
    return {
      id: `lib-today-${nowMs}`,
      kind: 'library-welcome',
      mood: 'celebrate',
      text: `今天已经安静读了 ${todayMinutes} 分钟，状态挺稳嘛。`,
      createdAt: nowMs,
    };
  }

  if ((input.streakDays ?? 0) >= 3) {
    return {
      id: `lib-streak-${nowMs}`,
      kind: 'library-welcome',
      mood: 'celebrate',
      text: `连续第 ${input.streakDays} 天来翻书了，老朋友给你点个赞。`,
      createdAt: nowMs,
    };
  }

  const stalledBook = input.books
    .filter((b) => {
      const pct = b.progressPercent ?? 0;
      const idleDays = b.updatedAt ? Math.floor((nowMs - b.updatedAt) / DAY_MS) : 0;
      return pct >= 5 && pct < 92 && idleDays >= 7;
    })
    .sort((a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0))[0];

  if (stalledBook && stalledBook.updatedAt) {
    const idleDays = Math.max(7, Math.floor((nowMs - stalledBook.updatedAt) / DAY_MS));
    return {
      id: `lib-stalled-${stalledBook.id}-${nowMs}`,
      kind: 'library-welcome',
      mood: 'witty',
      text: `《${shortTitle(stalledBook.title)}》已经在角落躺了 ${idleDays} 天了，今天要救它出来吗？`,
      createdAt: nowMs,
    };
  }

  const unreadCount = input.books.filter((b) => (b.progressPercent ?? 0) < 3).length;
  if (unreadCount >= 3) {
    return {
      id: `lib-unread-${nowMs}`,
      kind: 'library-welcome',
      mood: 'witty',
      text: `书架里躺着 ${unreadCount} 本「总有一天会看」的书。今天打算宠幸哪一位？`,
      createdAt: nowMs,
    };
  }

  if (input.books.length === 0) {
    return {
      id: `lib-empty-${nowMs}`,
      kind: 'library-welcome',
      mood: 'reading',
      text: '书架还空着呢，不知道读什么的话，随时点我聊聊。',
      createdAt: nowMs,
    };
  }

  return {
    id: `lib-hello-${nowMs}`,
    kind: 'library-welcome',
    mood: 'reading',
    text: '来了？今天想翻哪一本，拿不定主意可以点我。',
    createdAt: nowMs,
  };
}

export interface ReaderBreakpointNudgeInput {
  event: 'open' | 'chapter-complete' | 'halfway' | 'session-tick';
  bookTitle: string;
  progressPercent?: number;
  idleDays?: number;
  isLateNight?: boolean;
  sessionMinutes: number;
  lastShownAt?: number;
  lastLongSessionAlertAt?: number;
  nowMs?: number;
}

export const REUNION_IDLE_DAYS = 3;

export function isLateNightLocalHour(nowMs: number = Date.now()): boolean {
  const d = new Date(nowMs);
  const minutes = d.getHours() * 60 + d.getMinutes();
  return minutes >= 23 * 60 + 30 || minutes < 5 * 60;
}

export function shouldShowReaderNoeDock(input: {
  barVisible: boolean;
  hasActiveNudge: boolean;
  isPopoverOpen: boolean;
}): boolean {
  return input.barVisible || input.hasActiveNudge || input.isPopoverOpen;
}

export interface ReaderNoeDockOffsetInput {
  barVisible: boolean;
  usesMobileBar: boolean;
  panelTopOffset: number;
  ttsActive: boolean;
  ttsBottomOffset: number;
  ttsMiniPlayerHeight?: number;
  baseOffset?: number;
}

/**
 * Computes bottom offset (px, excluding safe-area inset) for the in-reader Noe dock
 * so it never overlaps the mobile bottom NavigationBar (especially the rightmost TTS button),
 * any expanded bottom action panel, or an active TTSMiniPlayer.
 */
export function computeNoeReaderDockBottomOffset(input: ReaderNoeDockOffsetInput): number {
  const baseOffset = input.baseOffset ?? 20;
  const ttsHeight = input.ttsMiniPlayerHeight ?? 56;
  const barClearance = input.barVisible
    ? Math.max(input.usesMobileBar ? 76 : 64, input.panelTopOffset + 12)
    : baseOffset;
  if (input.ttsActive) {
    return Math.max(barClearance, input.ttsBottomOffset + ttsHeight + 12);
  }
  return barClearance;
}

export function evaluateReaderBreakpointNudge(input: ReaderBreakpointNudgeInput): NoeNudge | null {
  const nowMs = input.nowMs ?? Date.now();
  const title = shortTitle(input.bookTitle || '这本书');

  if (input.event === 'session-tick') {
    if (input.sessionMinutes < LONG_SESSION_THRESHOLD_MINUTES) {
      return null;
    }
    if (
      input.lastLongSessionAlertAt &&
      nowMs - input.lastLongSessionAlertAt < LONG_SESSION_COOLDOWN_MS
    ) {
      return null;
    }
    const mins = Math.floor(input.sessionMinutes);
    return {
      id: `reader-rest-${nowMs}`,
      kind: 'long-session',
      mood: 'rest',
      text: `已经连看 ${mins} 分钟了，歇歇眼睛，或者切听书闭眼听一段？`,
      createdAt: nowMs,
      action: 'tts',
    };
  }

  if (input.event === 'halfway') {
    if (input.lastShownAt && nowMs - input.lastShownAt < CHAPTER_COMPLETE_COOLDOWN_MS) {
      return null;
    }
    return {
      id: `reader-halfway-${nowMs}`,
      kind: 'halfway',
      mood: 'celebrate',
      text: `《${title}》已经过半啦，这波节奏挺稳。`,
      createdAt: nowMs,
    };
  }

  if (input.event === 'chapter-complete') {
    if (input.lastShownAt && nowMs - input.lastShownAt < CHAPTER_COMPLETE_COOLDOWN_MS) {
      return null;
    }
    if (input.isLateNight) {
      return {
        id: `reader-night-${nowMs}`,
        kind: 'late-night',
        mood: 'rest',
        text: '这章看完了，夜已经深了，要不切听书闭眼听，或者早点睡？',
        createdAt: nowMs,
        action: 'tts',
      };
    }
    return {
      id: `reader-chapter-${nowMs}`,
      kind: 'chapter-complete',
      mood: 'celebrate',
      text: '这章拿下了！顺势开下一章，还是歇两分钟？',
      createdAt: nowMs,
    };
  }

  // event === 'open'
  if (input.lastShownAt && nowMs - input.lastShownAt < READER_OPEN_COOLDOWN_MS) {
    return null;
  }
  const pct = Math.round(input.progressPercent ?? 0);
  const idleDays = Math.floor(input.idleDays ?? 0);
  if (idleDays >= REUNION_IDLE_DAYS && pct >= 5 && pct < 98) {
    return {
      id: `reader-reunion-${nowMs}`,
      kind: 'reunion',
      mood: 'witty',
      text: `隔了 ${idleDays} 天再翻《${title}》，要不要我 30 秒帮你接上前面进度？`,
      createdAt: nowMs,
      action: 'recap',
    };
  }
  if (input.isLateNight) {
    return {
      id: `reader-night-open-${nowMs}`,
      kind: 'late-night',
      mood: 'rest',
      text: `夜深啦，看《${title}》别太累眼睛，随时可以切听书闭眼听。`,
      createdAt: nowMs,
      action: 'tts',
    };
  }
  const text =
    pct >= 5 && pct < 98
      ? `接着翻《${title}》（已读 ${pct}%），呼出工具栏随时喊我。`
      : `开翻《${title}》啦，呼出工具栏随时喊我。`;
  return {
    id: `reader-open-${nowMs}`,
    kind: 'reader-open',
    mood: 'reading',
    text,
    createdAt: nowMs,
  };
}
