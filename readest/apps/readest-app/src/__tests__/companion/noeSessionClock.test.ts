import { describe, expect, it } from 'vitest';
import {
  NOE_AWAY_RESET_MS,
  NOE_IDLE_TIMEOUT_MS,
  NOE_TIMER_AWAY_CLEAR_MS,
  NoeSessionClock,
  createMinuteReaderTimer,
  getMinuteTimerRemainingMs,
  syncMinuteTimerWithClock,
} from '@/components/companion/noeSessionClock';

const MIN = 60_000;
const BASE = 1_750_000_000_000;

describe('NoeSessionClock', () => {
  it('accumulates active reading time when user stays active', () => {
    const clock = new NoeSessionClock(BASE);
    clock.onActivity(BASE + 1 * MIN);
    clock.onActivity(BASE + 2 * MIN);
    clock.onActivity(BASE + 3 * MIN);
    expect(clock.getActiveMs(BASE + 3.5 * MIN)).toBe(3.5 * MIN);
    expect(clock.isRunning(BASE + 3.5 * MIN)).toBe(true);
  });

  it('pauses when hidden in background and excludes background time on resume', () => {
    const clock = new NoeSessionClock(BASE);
    clock.onActivity(BASE + 1 * MIN);
    clock.onVisibilityChange(true, BASE + 2 * MIN);

    // 10 minutes in background (< 15 min away reset)
    expect(clock.isRunning(BASE + 12 * MIN)).toBe(false);
    expect(clock.getActiveMs(BASE + 12 * MIN)).toBe(2 * MIN);

    const resumed = clock.onVisibilityChange(false, BASE + 12 * MIN);
    expect(resumed.wasReset).toBe(false);
    expect(clock.isRunning(BASE + 12 * MIN)).toBe(true);
    expect(clock.getActiveMs(BASE + 13 * MIN)).toBe(3 * MIN);
  });

  it('pauses when desktop window loses focus and resumes on focus', () => {
    const clock = new NoeSessionClock(BASE);
    clock.onFocusChange(false, BASE + 1 * MIN);
    expect(clock.getActiveMs(BASE + 6 * MIN)).toBe(1 * MIN);

    clock.onFocusChange(true, BASE + 6 * MIN);
    expect(clock.getActiveMs(BASE + 7 * MIN)).toBe(2 * MIN);
  });

  it('pauses after 2 minutes of inactivity without billing idle tail', () => {
    const clock = new NoeSessionClock(BASE);
    clock.onActivity(BASE + 1 * MIN);

    // Still active before 2-minute idle threshold
    expect(clock.isRunning(BASE + 2.5 * MIN)).toBe(true);

    // At 1 min + 2 min idle = 3 min, freezes at lastActivityMs (1 min)
    expect(clock.isRunning(BASE + 1 * MIN + NOE_IDLE_TIMEOUT_MS)).toBe(false);
    expect(clock.getActiveMs(BASE + 10 * MIN)).toBe(1 * MIN);

    // Resuming before 15 min keeps prior 1 min
    const resumed = clock.onActivity(BASE + 10 * MIN);
    expect(resumed.wasReset).toBe(false);
    expect(clock.getActiveMs(BASE + 11 * MIN)).toBe(2 * MIN);
  });

  it('resets session duration to 0 when away for >= 15 minutes', () => {
    const clock = new NoeSessionClock(BASE);
    clock.onActivity(BASE + 1 * MIN);
    clock.onVisibilityChange(true, BASE + 2 * MIN);

    // Away for 15 minutes
    const resumed = clock.onVisibilityChange(false, BASE + 2 * MIN + NOE_AWAY_RESET_MS);
    expect(resumed.wasReset).toBe(true);
    expect(clock.getActiveMs(BASE + 2 * MIN + NOE_AWAY_RESET_MS)).toBe(0);
    expect(clock.getActiveMs(BASE + 3 * MIN + NOE_AWAY_RESET_MS)).toBe(1 * MIN);
  });

  it('pauses visual-reading timer during TTS narration', () => {
    const clock = new NoeSessionClock(BASE);
    clock.onTtsChange(true, BASE + 1 * MIN);
    expect(clock.isRunning(BASE + 5 * MIN)).toBe(false);
    expect(clock.getActiveMs(BASE + 5 * MIN)).toBe(1 * MIN);

    clock.onTtsChange(false, BASE + 5 * MIN);
    expect(clock.getActiveMs(BASE + 6 * MIN)).toBe(2 * MIN);
  });
});

describe('minute reader timer sync', () => {
  it('pauses countdown when clock pauses and resumes remaining time', () => {
    const timer = createMinuteReaderTimer('book-1', 15, BASE, true);
    expect(getMinuteTimerRemainingMs(timer, BASE + 5 * MIN)).toBe(10 * MIN);

    const paused = syncMinuteTimerWithClock(timer, false, BASE + 5 * MIN);
    expect(paused).not.toBeNull();
    expect(paused?.runningSinceMs).toBeNull();
    expect(getMinuteTimerRemainingMs(paused!, BASE + 12 * MIN)).toBe(10 * MIN);

    // Resume after 5 min break (< 10 min clear threshold)
    const resumed = syncMinuteTimerWithClock(paused!, true, BASE + 10 * MIN);
    expect(resumed).not.toBeNull();
    expect(getMinuteTimerRemainingMs(resumed!, BASE + 12 * MIN)).toBe(8 * MIN);
  });

  it('auto-clears eye-rest timer if user already rested >= 10 minutes', () => {
    const timer = createMinuteReaderTimer('book-1', 15, BASE, true);
    const paused = syncMinuteTimerWithClock(timer, false, BASE + 5 * MIN)!;
    const cleared = syncMinuteTimerWithClock(
      paused,
      true,
      BASE + 5 * MIN + NOE_TIMER_AWAY_CLEAR_MS,
    );
    expect(cleared).toBeNull();
  });
});
