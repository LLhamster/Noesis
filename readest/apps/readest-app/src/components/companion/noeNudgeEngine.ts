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
  sessionMinutes: number;
  lastShownAt?: number;
  lastLongSessionAlertAt?: number;
  nowMs?: number;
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
      text: `已经连看 ${mins} 分钟了，书不会长腿跑掉，眼睛得省着用。`,
      createdAt: nowMs,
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
  const text =
    pct >= 5 && pct < 98
      ? `接着翻《${title}》（已读 ${pct}%），我在角落陪你。`
      : `开翻《${title}》啦，我在角落安静陪你。`;
  return {
    id: `reader-open-${nowMs}`,
    kind: 'reader-open',
    mood: 'reading',
    text,
    createdAt: nowMs,
  };
}
