import type { ReadingAnswerMode } from './ai';

export type TurnStoppedStage = 'planning' | 'gathering' | 'answering' | 'repairing';

export interface TurnFeedbackPayload {
  switchedQuickToDeep?: boolean;
  stoppedStage?: TurnStoppedStage;
  stoppedAtCharCount?: number;
  answerDwellMs?: number;
  jumpedToQuote?: boolean;
  copiedAnswer?: boolean;
  savedToNote?: boolean;
  resumedReadingAfterAnswer?: boolean;
  followUpRequestId?: string;
}

interface TrackedTurnState {
  requestId: string;
  mode: ReadingAnswerMode;
  questionKey: string;
  visibleSinceMs: number | null;
  accumulatedDwellMs: number;
  payload: TurnFeedbackPayload;
}

const QUICK_TO_DEEP_WINDOW_MS = 120_000;

const normalizeQuestionKey = (question: string, selectedText?: string | null): string =>
  `${question.trim().toLowerCase()}|${(selectedText ?? '').trim().slice(0, 120).toLowerCase()}`;

/**
 * Pure lifecycle tracker for implicit QA feedback on the active reading chat turn.
 * Tracks answer dwell time, quick-to-deep retries, stop stage/chars, adoption actions,
 * and follow-up vs resumed-reading transitions without touching React or DOM directly.
 */
export class TurnFeedbackTracker {
  private current: TrackedTurnState | null = null;
  private lastCompletedAtMs: number | null = null;

  startTurn(params: {
    requestId: string;
    mode: ReadingAnswerMode;
    question: string;
    selectedText?: string | null;
    nowMs: number;
  }): { previousRequestId: string; payload: TurnFeedbackPayload } | null {
    const previous = this.current;
    const nextKey = normalizeQuestionKey(params.question, params.selectedText);
    let flushed: { previousRequestId: string; payload: TurnFeedbackPayload } | null = null;

    if (previous) {
      this.pauseDwell(previous, params.nowMs);
      previous.payload.followUpRequestId = params.requestId;
      if (
        previous.mode === 'quick' &&
        params.mode === 'deep' &&
        previous.questionKey === nextKey &&
        this.lastCompletedAtMs !== null &&
        params.nowMs - this.lastCompletedAtMs <= QUICK_TO_DEEP_WINDOW_MS
      ) {
        previous.payload.switchedQuickToDeep = true;
      }
      flushed = {
        previousRequestId: previous.requestId,
        payload: this.buildPayload(previous),
      };
    }

    this.current = {
      requestId: params.requestId,
      mode: params.mode,
      questionKey: nextKey,
      visibleSinceMs: null,
      accumulatedDwellMs: 0,
      payload: {},
    };
    this.lastCompletedAtMs = null;
    return flushed;
  }

  markAnswerReady(requestId: string, nowMs: number): void {
    if (!this.current || this.current.requestId !== requestId) return;
    if (this.current.visibleSinceMs === null) {
      this.current.visibleSinceMs = nowMs;
    }
    this.lastCompletedAtMs = nowMs;
  }

  markVisibilityChanged(visible: boolean, nowMs: number): void {
    if (!this.current) return;
    if (visible) {
      if (this.current.visibleSinceMs === null && this.lastCompletedAtMs !== null) {
        this.current.visibleSinceMs = nowMs;
      }
    } else {
      this.pauseDwell(this.current, nowMs);
    }
  }

  markStopped(
    requestId: string,
    stage: TurnStoppedStage,
    charCount: number,
    nowMs: number,
  ): void {
    if (!this.current || this.current.requestId !== requestId) return;
    this.current.payload.stoppedStage = stage;
    this.current.payload.stoppedAtCharCount = Math.max(0, Math.floor(charCount));
    this.lastCompletedAtMs = nowMs;
  }

  markJumpedToQuote(requestId: string): void {
    if (!this.current || this.current.requestId !== requestId) return;
    this.current.payload.jumpedToQuote = true;
  }

  markCopiedAnswer(requestId: string): void {
    if (!this.current || this.current.requestId !== requestId) return;
    this.current.payload.copiedAnswer = true;
  }

  markSavedToNote(requestId: string): void {
    if (!this.current || this.current.requestId !== requestId) return;
    this.current.payload.savedToNote = true;
  }

  markResumedReading(nowMs: number): void {
    if (!this.current || this.lastCompletedAtMs === null) return;
    this.pauseDwell(this.current, nowMs);
    this.current.payload.resumedReadingAfterAnswer = true;
  }

  flushCurrent(nowMs: number): { requestId: string; payload: TurnFeedbackPayload } | null {
    const active = this.current;
    if (!active) return null;
    this.pauseDwell(active, nowMs);
    const payload = this.buildPayload(active);
    this.current = null;
    this.lastCompletedAtMs = null;
    if (Object.keys(payload).length === 0) return null;
    return { requestId: active.requestId, payload };
  }

  private pauseDwell(state: TrackedTurnState, nowMs: number): void {
    if (state.visibleSinceMs !== null) {
      state.accumulatedDwellMs += Math.max(0, Math.round(nowMs - state.visibleSinceMs));
      state.visibleSinceMs = null;
    }
  }

  private buildPayload(state: TrackedTurnState): TurnFeedbackPayload {
    return {
      ...state.payload,
      ...(state.accumulatedDwellMs > 0 ? { answerDwellMs: state.accumulatedDwellMs } : {}),
    };
  }
}
