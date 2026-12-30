import type { NoeReaderTimerState } from './types';

export const NOE_IDLE_TIMEOUT_MS = 2 * 60 * 1000;
export const NOE_AWAY_RESET_MS = 15 * 60 * 1000;
export const NOE_TIMER_AWAY_CLEAR_MS = 10 * 60 * 1000;

export interface NoeSessionClockOptions {
  idleTimeoutMs?: number;
  awayResetMs?: number;
  initialHidden?: boolean;
  initialFocused?: boolean;
  initialTtsActive?: boolean;
}

export interface NoeClockTransitionResult {
  wasReset: boolean;
  awayMs: number;
}

/**
 * Pure active-reading session clock for Noe.
 *
 * Only counts foreground, focused, non-TTS, non-idle reading segments:
 * - Pauses immediately on tab/app hide (`document.hidden`), window blur, or TTS playback.
 * - Pauses after `idleTimeoutMs` (default 2 min) without reading/UI activity, freezing at
 *   the last active timestamp so idle tail time is not billed.
 * - Resets the current session ("本次已读") to 0 when resuming after being paused/away
 *   for at least `awayResetMs` (default 15 min).
 */
export class NoeSessionClock {
  private readonly idleTimeoutMs: number;
  private readonly awayResetMs: number;

  private accumulatedActiveMs = 0;
  private activeSinceMs: number | null = null;
  private lastActivityMs: number;
  private pausedAtMs: number | null = null;

  private hidden: boolean;
  private unfocused: boolean;
  private ttsActive: boolean;
  private idle = false;

  constructor(nowMs: number = Date.now(), options: NoeSessionClockOptions = {}) {
    this.idleTimeoutMs = options.idleTimeoutMs ?? NOE_IDLE_TIMEOUT_MS;
    this.awayResetMs = options.awayResetMs ?? NOE_AWAY_RESET_MS;
    this.hidden = Boolean(options.initialHidden);
    this.unfocused = options.initialFocused === false;
    this.ttsActive = Boolean(options.initialTtsActive);
    this.lastActivityMs = nowMs;

    if (this.canRun()) {
      this.activeSinceMs = nowMs;
      this.pausedAtMs = null;
    } else {
      this.activeSinceMs = null;
      this.pausedAtMs = nowMs;
    }
  }

  reset(nowMs: number = Date.now()): void {
    this.accumulatedActiveMs = 0;
    this.lastActivityMs = nowMs;
    this.idle = false;
    if (this.canRun()) {
      this.activeSinceMs = nowMs;
      this.pausedAtMs = null;
    } else {
      this.activeSinceMs = null;
      this.pausedAtMs = nowMs;
    }
  }

  onVisibilityChange(hidden: boolean, nowMs: number = Date.now()): NoeClockTransitionResult {
    this.syncIdle(nowMs);
    this.hidden = hidden;
    if (hidden) {
      this.freeze(nowMs);
      return { wasReset: false, awayMs: 0 };
    }
    this.idle = false;
    return this.tryResume(nowMs);
  }

  onFocusChange(focused: boolean, nowMs: number = Date.now()): NoeClockTransitionResult {
    this.syncIdle(nowMs);
    this.unfocused = !focused;
    if (!focused) {
      this.freeze(nowMs);
      return { wasReset: false, awayMs: 0 };
    }
    this.idle = false;
    return this.tryResume(nowMs);
  }

  onTtsChange(ttsActive: boolean, nowMs: number = Date.now()): NoeClockTransitionResult {
    this.syncIdle(nowMs);
    this.ttsActive = ttsActive;
    if (ttsActive) {
      this.freeze(nowMs);
      return { wasReset: false, awayMs: 0 };
    }
    this.idle = false;
    return this.tryResume(nowMs);
  }

  onActivity(nowMs: number = Date.now()): NoeClockTransitionResult {
    this.syncIdle(nowMs);
    if (this.hidden || this.unfocused || this.ttsActive) {
      return { wasReset: false, awayMs: 0 };
    }
    this.idle = false;
    this.lastActivityMs = nowMs;
    if (this.activeSinceMs === null) {
      return this.tryResume(nowMs);
    }
    return { wasReset: false, awayMs: 0 };
  }

  getActiveMs(nowMs: number = Date.now()): number {
    this.syncIdle(nowMs);
    if (this.activeSinceMs === null) {
      return this.accumulatedActiveMs;
    }
    return this.accumulatedActiveMs + Math.max(0, nowMs - this.activeSinceMs);
  }

  getActiveMinutes(nowMs: number = Date.now()): number {
    return this.getActiveMs(nowMs) / 60_000;
  }

  isRunning(nowMs: number = Date.now()): boolean {
    this.syncIdle(nowMs);
    return this.activeSinceMs !== null;
  }

  private canRun(): boolean {
    return !this.hidden && !this.unfocused && !this.ttsActive && !this.idle;
  }

  private freeze(atMs: number): void {
    if (this.activeSinceMs !== null) {
      this.accumulatedActiveMs += Math.max(0, atMs - this.activeSinceMs);
      this.activeSinceMs = null;
    }
    if (this.pausedAtMs === null) {
      this.pausedAtMs = atMs;
    }
  }

  private syncIdle(nowMs: number): void {
    if (this.activeSinceMs !== null && nowMs - this.lastActivityMs >= this.idleTimeoutMs) {
      const freezeAt = Math.max(this.activeSinceMs, Math.min(nowMs, this.lastActivityMs));
      this.idle = true;
      this.freeze(freezeAt);
      this.pausedAtMs = freezeAt;
    }
  }

  private tryResume(nowMs: number): NoeClockTransitionResult {
    if (!this.canRun() || this.activeSinceMs !== null) {
      return { wasReset: false, awayMs: 0 };
    }
    const awayMs = this.pausedAtMs !== null ? Math.max(0, nowMs - this.pausedAtMs) : 0;
    let wasReset = false;
    if (this.pausedAtMs !== null && awayMs >= this.awayResetMs) {
      this.accumulatedActiveMs = 0;
      wasReset = true;
    }
    this.activeSinceMs = nowMs;
    this.pausedAtMs = null;
    this.lastActivityMs = nowMs;
    return { wasReset, awayMs };
  }
}

export type MinuteReaderTimerState = Extract<NoeReaderTimerState, { mode: 'minutes' }>;

export function createMinuteReaderTimer(
  bookKey: string,
  minutes: number,
  nowMs: number = Date.now(),
  running: boolean = true,
): MinuteReaderTimerState {
  return {
    mode: 'minutes',
    bookKey,
    minutes,
    remainingMs: Math.max(0, minutes * 60_000),
    runningSinceMs: running ? nowMs : null,
    pausedAtMs: running ? null : nowMs,
  };
}

export function getMinuteTimerRemainingMs(
  timer: MinuteReaderTimerState,
  nowMs: number = Date.now(),
): number {
  if (timer.runningSinceMs === null) {
    return Math.max(0, timer.remainingMs);
  }
  return Math.max(0, timer.remainingMs - Math.max(0, nowMs - timer.runningSinceMs));
}

/**
 * Syncs an active minute-mode eye-rest timer with the reading clock's running state.
 * - Pauses countdown while reading is paused (hidden / blurred / idle / TTS).
 * - Auto-clears (returns `null`) if the user has already rested away for >= 10 minutes.
 */
export function syncMinuteTimerWithClock(
  timer: MinuteReaderTimerState,
  clockRunning: boolean,
  nowMs: number = Date.now(),
  awayClearMs: number = NOE_TIMER_AWAY_CLEAR_MS,
): MinuteReaderTimerState | null {
  if (!clockRunning) {
    if (timer.runningSinceMs === null) return timer;
    return {
      ...timer,
      remainingMs: getMinuteTimerRemainingMs(timer, nowMs),
      runningSinceMs: null,
      pausedAtMs: nowMs,
    };
  }

  if (timer.runningSinceMs !== null) {
    return timer;
  }

  const awayMs = timer.pausedAtMs !== null ? Math.max(0, nowMs - timer.pausedAtMs) : 0;
  if (timer.pausedAtMs !== null && awayMs >= awayClearMs) {
    return null;
  }

  return {
    ...timer,
    runningSinceMs: nowMs,
    pausedAtMs: null,
  };
}
