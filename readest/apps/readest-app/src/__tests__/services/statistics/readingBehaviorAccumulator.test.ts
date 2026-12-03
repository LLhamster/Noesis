import { describe, expect, it } from 'vitest';
import { ReadingBehaviorAccumulator } from '@/services/statistics/readingBehaviorAccumulator';
import { DEFAULT_STATS_TRACKING_CONFIG } from '@/types/statistics';

describe('ReadingBehaviorAccumulator', () => {
  const baseTime = 1_796_256_000; // 2026-12-03 00:00:00 UTC

  it('accumulates effective duration and characters read on forward page turns while ignoring rapid flips', () => {
    const acc = new ReadingBehaviorAccumulator(DEFAULT_STATS_TRACKING_CONFIG);
    // Page 1 -> 2 after 30s (valid dwell)
    acc.onRelocate({
      chapterIndex: 2,
      pageCurrent: 1,
      pageTotal: 10,
      visibleCharCount: 400,
      viewportKind: 'desktop',
      nowSeconds: baseTime,
    });
    acc.onRelocate({
      chapterIndex: 2,
      pageCurrent: 2,
      pageTotal: 10,
      visibleCharCount: 450,
      viewportKind: 'desktop',
      nowSeconds: baseTime + 30,
    });
    // Rapid flip after 1s (< minEventSeconds) should not add duration or characters
    acc.onRelocate({
      chapterIndex: 2,
      pageCurrent: 3,
      pageTotal: 10,
      visibleCharCount: 500,
      viewportKind: 'desktop',
      nowSeconds: baseTime + 31,
    });
    acc.onClose(baseTime + 71);

    const snapshots = acc.getSnapshots();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.chapterIndex).toBe(2);
    expect(snapshots[0]?.effectiveDurationSeconds).toBe(70);
    expect(snapshots[0]?.charactersRead).toBe(400);
    expect(snapshots[0]?.longestFocusSeconds).toBe(71);
    expect(snapshots[0]?.viewportKind).toBe('desktop');
  });

  it('tracks short-window backtracks, repeat page dwells, TOC jumps, and dictionary lookups', () => {
    const acc = new ReadingBehaviorAccumulator(DEFAULT_STATS_TRACKING_CONFIG);
    acc.onRelocate({
      chapterIndex: 1,
      pageCurrent: 1,
      pageTotal: 10,
      visibleCharCount: 300,
      viewportKind: 'eink',
      nowSeconds: baseTime,
    });
    acc.onRelocate({
      chapterIndex: 1,
      pageCurrent: 2,
      pageTotal: 10,
      visibleCharCount: 300,
      viewportKind: 'eink',
      nowSeconds: baseTime + 20,
    });
    // Backtrack to page 1 within 120s
    acc.onRelocate({
      chapterIndex: 1,
      pageCurrent: 1,
      pageTotal: 10,
      visibleCharCount: 300,
      viewportKind: 'eink',
      nowSeconds: baseTime + 45,
    });
    acc.onLookup(1, baseTime + 55, 'eink');
    // Jump via TOC to chapter 5 (flushes repeat dwell on chapter 1 page 1)
    acc.onRelocate({
      chapterIndex: 5,
      pageCurrent: 1,
      pageTotal: 8,
      isTocJump: true,
      viewportKind: 'eink',
      nowSeconds: baseTime + 70,
    });
    acc.onIdle(baseTime + 90);

    const ch1 = acc.getSnapshots().find((s) => s.chapterIndex === 1);
    const ch5 = acc.getSnapshots().find((s) => s.chapterIndex === 5);

    expect(ch1?.backtrackCount).toBe(1);
    expect(ch1?.repeatDwellCount).toBe(1);
    expect(ch1?.lookupCount).toBe(1);
    expect(ch1?.viewportKind).toBe('eink');
    expect(ch5?.tocJumpCount).toBe(1);
    expect(ch5?.effectiveDurationSeconds).toBe(20);
  });
});
