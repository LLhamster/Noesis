import type { StatsTrackingConfig } from '@/types/statistics';

export type ViewportKind = 'mobile' | 'desktop' | 'eink';

export interface RelocateSignal {
  chapterIndex: number;
  pageCurrent: number;
  pageTotal: number;
  visibleCharCount?: number;
  isTocJump?: boolean;
  viewportKind?: ViewportKind;
  nowSeconds: number;
}

export interface ChapterBehaviorSnapshot {
  chapterIndex: number;
  date: string;
  effectiveDurationSeconds: number;
  charactersRead: number;
  backtrackCount: number;
  repeatDwellCount: number;
  tocJumpCount: number;
  lookupCount: number;
  longestFocusSeconds: number;
  viewportKind?: ViewportKind;
}

interface ActiveDwell {
  chapterIndex: number;
  pageCurrent: number;
  startSeconds: number;
  visibleCharCount: number;
  viewportKind?: ViewportKind;
}

const BACKTRACK_WINDOW_SECONDS = 120;
const DEFAULT_CHARS_PER_PAGE_FALLBACK = 350;

const toLocalDateKey = (unixSeconds: number): string => {
  const date = new Date(unixSeconds * 1000);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/**
 * Pure chapter-level reading behavior accumulator.
 * Aggregates effective reading duration, estimated characters read, short-window
 * backtracks, repeat page dwells, TOC jumps, dictionary lookups, and focus peaks
 * per (chapterIndex, localDate) without coupling to React or DOM.
 */
export class ReadingBehaviorAccumulator {
  private activeDwell: ActiveDwell | null = null;
  private focusStartSeconds: number | null = null;
  private lastRelocate: { chapterIndex: number; pageCurrent: number; atSeconds: number } | null =
    null;
  private readonly visitedPages = new Set<string>();
  private readonly buckets = new Map<string, ChapterBehaviorSnapshot>();

  constructor(private readonly cfg: StatsTrackingConfig) {}

  onRelocate(signal: RelocateSignal): void {
    const chapterIndex = Math.max(0, Math.floor(signal.chapterIndex));
    const pageCurrent = Math.max(0, Math.floor(signal.pageCurrent));
    const dateKey = toLocalDateKey(signal.nowSeconds);

    if (
      this.activeDwell &&
      this.activeDwell.chapterIndex === chapterIndex &&
      this.activeDwell.pageCurrent === pageCurrent
    ) {
      if (signal.viewportKind) {
        this.activeDwell.viewportKind = signal.viewportKind;
      }
      return;
    }

    const previous = this.lastRelocate;
    const isForwardWithinChapter =
      previous !== null &&
      previous.chapterIndex === chapterIndex &&
      pageCurrent > previous.pageCurrent;

    this.flushDwell(signal.nowSeconds, isForwardWithinChapter);

    const bucket = this.getOrCreateBucket(chapterIndex, dateKey, signal.viewportKind);
    if (previous !== null) {
      const sameChapter = previous.chapterIndex === chapterIndex;
      const elapsedSeconds = signal.nowSeconds - previous.atSeconds;
      if (
        sameChapter &&
        pageCurrent < previous.pageCurrent &&
        elapsedSeconds <= BACKTRACK_WINDOW_SECONDS
      ) {
        bucket.backtrackCount += 1;
      } else if (signal.isTocJump || Math.abs(chapterIndex - previous.chapterIndex) > 1) {
        bucket.tocJumpCount += 1;
      }
    } else if (signal.isTocJump) {
      bucket.tocJumpCount += 1;
    }

    if (this.focusStartSeconds === null) {
      this.focusStartSeconds = signal.nowSeconds;
    }

    this.lastRelocate = { chapterIndex, pageCurrent, atSeconds: signal.nowSeconds };
    this.activeDwell = {
      chapterIndex,
      pageCurrent,
      startSeconds: signal.nowSeconds,
      visibleCharCount:
        signal.visibleCharCount !== undefined && signal.visibleCharCount > 0
          ? Math.round(signal.visibleCharCount)
          : DEFAULT_CHARS_PER_PAGE_FALLBACK,
      viewportKind: signal.viewportKind,
    };
  }

  onLookup(chapterIndex: number, nowSeconds: number, viewportKind?: ViewportKind): void {
    const normalizedChapter = Math.max(0, Math.floor(chapterIndex));
    const bucket = this.getOrCreateBucket(
      normalizedChapter,
      toLocalDateKey(nowSeconds),
      viewportKind,
    );
    bucket.lookupCount += 1;
  }

  onIdle(nowSeconds: number): void {
    this.endFocusSession(nowSeconds);
  }

  onHide(nowSeconds: number): void {
    this.endFocusSession(nowSeconds);
  }

  onClose(nowSeconds: number): void {
    this.endFocusSession(nowSeconds);
  }

  getSnapshots(): ChapterBehaviorSnapshot[] {
    return [...this.buckets.values()].map((item) => ({ ...item }));
  }

  private endFocusSession(nowSeconds: number): void {
    const chapterIndex = this.activeDwell?.chapterIndex;
    const viewportKind = this.activeDwell?.viewportKind;
    this.flushDwell(nowSeconds, false);
    if (this.focusStartSeconds !== null && chapterIndex !== undefined) {
      const focusDuration = Math.max(0, Math.round(nowSeconds - this.focusStartSeconds));
      const bucket = this.getOrCreateBucket(chapterIndex, toLocalDateKey(nowSeconds), viewportKind);
      if (focusDuration > bucket.longestFocusSeconds) {
        bucket.longestFocusSeconds = focusDuration;
      }
    }
    this.focusStartSeconds = null;
  }

  private flushDwell(nowSeconds: number, countCharacters: boolean): void {
    const dwell = this.activeDwell;
    this.activeDwell = null;
    if (!dwell) return;

    const rawSeconds = nowSeconds - dwell.startSeconds;
    const effectiveSeconds = Math.min(Math.max(rawSeconds, 0), this.cfg.maxEventSeconds);
    if (effectiveSeconds < this.cfg.minEventSeconds) {
      return;
    }

    const bucket = this.getOrCreateBucket(
      dwell.chapterIndex,
      toLocalDateKey(dwell.startSeconds),
      dwell.viewportKind,
    );
    bucket.effectiveDurationSeconds += Math.round(effectiveSeconds);
    if (countCharacters) {
      bucket.charactersRead += dwell.visibleCharCount;
    }

    const pageKey = `${dwell.chapterIndex}:${dwell.pageCurrent}`;
    if (this.visitedPages.has(pageKey)) {
      bucket.repeatDwellCount += 1;
    } else {
      this.visitedPages.add(pageKey);
    }

    if (this.focusStartSeconds !== null) {
      const focusDuration = Math.max(0, Math.round(nowSeconds - this.focusStartSeconds));
      if (focusDuration > bucket.longestFocusSeconds) {
        bucket.longestFocusSeconds = focusDuration;
      }
    }
  }

  private getOrCreateBucket(
    chapterIndex: number,
    date: string,
    viewportKind?: ViewportKind,
  ): ChapterBehaviorSnapshot {
    const key = `${chapterIndex}|${date}`;
    const existing = this.buckets.get(key);
    if (existing) {
      if (viewportKind) existing.viewportKind = viewportKind;
      return existing;
    }
    const created: ChapterBehaviorSnapshot = {
      chapterIndex,
      date,
      effectiveDurationSeconds: 0,
      charactersRead: 0,
      backtrackCount: 0,
      repeatDwellCount: 0,
      tocJumpCount: 0,
      lookupCount: 0,
      longestFocusSeconds: 0,
      ...(viewportKind ? { viewportKind } : {}),
    };
    this.buckets.set(key, created);
    return created;
  }
}
