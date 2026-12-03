import { describe, expect, it } from 'vitest';
import { TurnFeedbackTracker } from '@/services/readingAssistant/turnFeedbackTracker';

describe('TurnFeedbackTracker', () => {
  it('detects quick-to-deep retry on the same question within 120s and records followUpRequestId', () => {
    const tracker = new TurnFeedbackTracker();
    tracker.startTurn({
      requestId: 'req-1',
      mode: 'quick',
      question: '这句话什么意思？',
      selectedText: '差序格局',
      nowMs: 1_000,
    });
    tracker.markAnswerReady('req-1', 2_000);
    tracker.markJumpedToQuote('req-1');

    const flushed = tracker.startTurn({
      requestId: 'req-2',
      mode: 'deep',
      question: '这句话什么意思？',
      selectedText: '差序格局',
      nowMs: 15_000,
    });

    expect(flushed).not.toBeNull();
    expect(flushed?.previousRequestId).toBe('req-1');
    expect(flushed?.payload.switchedQuickToDeep).toBe(true);
    expect(flushed?.payload.jumpedToQuote).toBe(true);
    expect(flushed?.payload.answerDwellMs).toBe(13_000);
    expect(flushed?.payload.followUpRequestId).toBe('req-2');
  });

  it('tracks early stop stage/charCount, visibility pause, note save, and resumed reading', () => {
    const tracker = new TurnFeedbackTracker();
    tracker.startTurn({
      requestId: 'req-3',
      mode: 'deep',
      question: '举个具体例子',
      nowMs: 10_000,
    });
    tracker.markStopped('req-3', 'answering', 38, 12_000);
    tracker.markAnswerReady('req-3', 12_000);
    tracker.markVisibilityChanged(false, 16_000);
    tracker.markVisibilityChanged(true, 26_000);
    tracker.markSavedToNote('req-3');
    tracker.markResumedReading(30_000);

    const flushed = tracker.flushCurrent(35_000);
    expect(flushed).not.toBeNull();
    expect(flushed?.requestId).toBe('req-3');
    expect(flushed?.payload.stoppedStage).toBe('answering');
    expect(flushed?.payload.stoppedAtCharCount).toBe(38);
    expect(flushed?.payload.answerDwellMs).toBe(8_000);
    expect(flushed?.payload.savedToNote).toBe(true);
    expect(flushed?.payload.resumedReadingAfterAnswer).toBe(true);
  });
});
