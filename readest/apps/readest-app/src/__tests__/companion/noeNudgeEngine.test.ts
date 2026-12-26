import { describe, expect, it } from 'vitest';
import {
  CHAPTER_COMPLETE_COOLDOWN_MS,
  LIBRARY_NUDGE_COOLDOWN_MS,
  LONG_SESSION_COOLDOWN_MS,
  READER_OPEN_COOLDOWN_MS,
  computeNoeReaderDockBottomOffset,
  evaluateLibraryNudge,
  evaluateReaderBreakpointNudge,
  shouldShowReaderNoeDock,
} from '@/components/companion/noeNudgeEngine';

const NOW = 1_750_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

describe('noeNudgeEngine', () => {
  describe('evaluateLibraryNudge', () => {
    it('respects cooldown window', () => {
      const result = evaluateLibraryNudge({
        books: [{ id: '1', title: '乡土中国', progressPercent: 0 }],
        lastShownAt: NOW - LIBRARY_NUDGE_COOLDOWN_MS + 1000,
        nowMs: NOW,
      });
      expect(result).toBeNull();
    });

    it('celebrates today reading minutes >= 30 first', () => {
      const result = evaluateLibraryNudge({
        books: [],
        todayReadingMinutes: 42,
        nowMs: NOW,
      });
      expect(result?.mood).toBe('celebrate');
      expect(result?.text).toContain('42 分钟');
    });

    it('teases stalled in-progress book after >= 7 idle days', () => {
      const result = evaluateLibraryNudge({
        books: [
          {
            id: 'b1',
            title: '人类简史',
            progressPercent: 35,
            updatedAt: NOW - 12 * DAY_MS,
          },
        ],
        nowMs: NOW,
      });
      expect(result?.mood).toBe('witty');
      expect(result?.text).toContain('人类简史');
      expect(result?.text).toContain('12 天');
    });

    it('teases unread pile when >= 3 unread books', () => {
      const result = evaluateLibraryNudge({
        books: [
          { id: '1', title: 'Book A', progressPercent: 0 },
          { id: '2', title: 'Book B', progressPercent: 1 },
          { id: '3', title: 'Book C', progressPercent: 0 },
        ],
        nowMs: NOW,
      });
      expect(result?.mood).toBe('witty');
      expect(result?.text).toContain('3 本');
    });
  });

  describe('evaluateReaderBreakpointNudge', () => {
    it('does not trigger rest nudge before 40 minutes', () => {
      const result = evaluateReaderBreakpointNudge({
        event: 'session-tick',
        bookTitle: '三体',
        sessionMinutes: 35,
        nowMs: NOW,
      });
      expect(result).toBeNull();
    });

    it('triggers rest nudge at >= 40 minutes and respects cooldown', () => {
      const first = evaluateReaderBreakpointNudge({
        event: 'session-tick',
        bookTitle: '三体',
        sessionMinutes: 45,
        nowMs: NOW,
      });
      expect(first?.mood).toBe('rest');
      expect(first?.kind).toBe('long-session');
      expect(first?.text).toContain('45 分钟');

      const blocked = evaluateReaderBreakpointNudge({
        event: 'session-tick',
        bookTitle: '三体',
        sessionMinutes: 50,
        lastLongSessionAlertAt: NOW - LONG_SESSION_COOLDOWN_MS + 5000,
        nowMs: NOW,
      });
      expect(blocked).toBeNull();
    });

    it('triggers chapter-complete celebration with cooldown', () => {
      const nudge = evaluateReaderBreakpointNudge({
        event: 'chapter-complete',
        bookTitle: '三体',
        sessionMinutes: 12,
        nowMs: NOW,
      });
      expect(nudge?.mood).toBe('celebrate');
      expect(nudge?.kind).toBe('chapter-complete');

      const blocked = evaluateReaderBreakpointNudge({
        event: 'chapter-complete',
        bookTitle: '三体',
        sessionMinutes: 14,
        lastShownAt: NOW - CHAPTER_COMPLETE_COOLDOWN_MS + 1000,
        nowMs: NOW,
      });
      expect(blocked).toBeNull();
    });

    it('triggers open nudge with progress and respects cooldown', () => {
      const nudge = evaluateReaderBreakpointNudge({
        event: 'open',
        bookTitle: '原则',
        progressPercent: 42,
        sessionMinutes: 0,
        nowMs: NOW,
      });
      expect(nudge?.mood).toBe('reading');
      expect(nudge?.text).toContain('42%');

      const blocked = evaluateReaderBreakpointNudge({
        event: 'open',
        bookTitle: '原则',
        progressPercent: 42,
        sessionMinutes: 0,
        lastShownAt: NOW - READER_OPEN_COOLDOWN_MS + 1000,
        nowMs: NOW,
      });
      expect(blocked).toBeNull();
    });

    it('triggers reunion recap nudge when book was idle >= 3 days', () => {
      const nudge = evaluateReaderBreakpointNudge({
        event: 'open',
        bookTitle: '沙丘',
        progressPercent: 35,
        idleDays: 5,
        sessionMinutes: 0,
        nowMs: NOW,
      });
      expect(nudge?.kind).toBe('reunion');
      expect(nudge?.action).toBe('recap');
      expect(nudge?.text).toContain('5 天');
    });

    it('triggers late-night eye-care nudge with tts action on chapter complete', () => {
      const nudge = evaluateReaderBreakpointNudge({
        event: 'chapter-complete',
        bookTitle: '沙丘',
        isLateNight: true,
        sessionMinutes: 20,
        nowMs: NOW,
      });
      expect(nudge?.kind).toBe('late-night');
      expect(nudge?.mood).toBe('rest');
      expect(nudge?.action).toBe('tts');
    });
  });

  describe('Plan A reader dock visibility and clearance', () => {
    it('stays completely hidden during immersive reading and shows on chrome/nudge/popover', () => {
      expect(
        shouldShowReaderNoeDock({ barVisible: false, hasActiveNudge: false, isPopoverOpen: false }),
      ).toBe(false);
      expect(
        shouldShowReaderNoeDock({ barVisible: true, hasActiveNudge: false, isPopoverOpen: false }),
      ).toBe(true);
      expect(
        shouldShowReaderNoeDock({ barVisible: false, hasActiveNudge: true, isPopoverOpen: false }),
      ).toBe(true);
      expect(
        shouldShowReaderNoeDock({ barVisible: false, hasActiveNudge: false, isPopoverOpen: true }),
      ).toBe(true);
    });

    it('lifts above mobile bottom navigation bar and active TTSMiniPlayer', () => {
      const mobileBarOnly = computeNoeReaderDockBottomOffset({
        barVisible: true,
        usesMobileBar: true,
        panelTopOffset: 0,
        ttsActive: false,
        ttsBottomOffset: 72,
      });
      expect(mobileBarOnly).toBeGreaterThanOrEqual(76);

      const mobileBarWithTts = computeNoeReaderDockBottomOffset({
        barVisible: true,
        usesMobileBar: true,
        panelTopOffset: 0,
        ttsActive: true,
        ttsBottomOffset: 72,
        ttsMiniPlayerHeight: 56,
      });
      expect(mobileBarWithTts).toBeGreaterThanOrEqual(72 + 56 + 12);

      const expandedPanel = computeNoeReaderDockBottomOffset({
        barVisible: true,
        usesMobileBar: true,
        panelTopOffset: 180,
        ttsActive: false,
        ttsBottomOffset: 188,
      });
      expect(expandedPanel).toBe(192);
    });
  });
});
