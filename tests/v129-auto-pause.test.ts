// 1.29: the timer pauses while Rocket League isn't the window in front and resumes when it is again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const userData = mkdtempSync(join(tmpdir(), 'rlj-focus-'));
vi.mock('electron', () => ({ app: { getPath: () => userData } }));
vi.mock('../src/main/log', () => ({ log: () => undefined }));

import { TimerService } from '../src/main/timer';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { elapsedMs, isAutoPaused, isRunning, type TimerStart } from '../src/shared/timer';

const MIN = 60_000;
const input = (x: Partial<TimerStart> = {}): TimerStart => ({ activityId: 'a', label: 'Freeplay', activityName: 'Freeplay', seasonId: 's', dayId: 'd', date: '2026-12-23', durationMs: 0, mode: 'up', ...x });

describe('auto-pause', () => {
  let timer: TimerService;
  const wait = (min: number) => vi.advanceTimersByTime(min * MIN);
  const counted = () => elapsedMs(timer.get()!) / MIN;
  beforeEach(() => {
    vi.useFakeTimers();
    timer = new TimerService({ onState: () => undefined, onComplete: () => undefined });
  });
  afterEach(() => {
    timer.control('cancel');
    vi.useRealTimers();
  });

  it('pauses away from the game and resumes back in it', () => {
    timer.setFocus('front');
    timer.start(input());
    wait(5);
    timer.setFocus('away');
    expect(isAutoPaused(timer.get())).toBe(true);
    wait(10);
    expect(counted()).toBe(5);
    timer.setFocus('front');
    expect(isAutoPaused(timer.get())).toBe(false);
    wait(2);
    expect(counted()).toBe(7);
  });

  it('a countdown does not run out while away', () => {
    timer.setFocus('front');
    timer.start(input({ mode: 'down', durationMs: 10 * MIN }));
    wait(5);
    timer.setFocus('away');
    wait(30);
    expect(timer.get()!.endedAt).toBeUndefined();
    timer.setFocus('front');
    wait(6);
    expect(timer.get()!.endedAt).toBeDefined();
  });

  it('started in the app while the game is open: waits for the game', () => {
    timer.setFocus('away');
    timer.start(input());
    expect(isRunning(timer.get()!)).toBe(false);
    wait(3);
    timer.setFocus('front');
    wait(1);
    expect(counted()).toBe(1);
  });

  it('one the user paused stays paused', () => {
    timer.setFocus('front');
    timer.start(input());
    timer.control('toggle');
    timer.setFocus('away');
    timer.setFocus('front');
    expect(isRunning(timer.get()!)).toBe(false);
  });

  it('resumed outside the game: runs until the next time the game is left', () => {
    timer.setFocus('front');
    timer.start(input());
    timer.setFocus('away');
    timer.control('toggle');
    expect(isRunning(timer.get()!)).toBe(true);
    timer.setFocus('front');
    expect(isRunning(timer.get()!)).toBe(true);
    timer.setFocus('away');
    expect(isAutoPaused(timer.get())).toBe(true);
  });

  it('closing the game pauses; without the game timers just run', () => {
    timer.setFocus('front');
    timer.start(input());
    timer.setFocus('closed');
    expect(isAutoPaused(timer.get())).toBe(true);
    timer.start(input());
    expect(isRunning(timer.get()!)).toBe(true);
  });

  it('a "ready" timer (auto-next) is not started by coming back', () => {
    timer.setFocus('away');
    timer.start(input({ paused: true }));
    timer.setFocus('front');
    expect(timer.get()!.ready).toBe(true);
    expect(isRunning(timer.get()!)).toBe(false);
  });

  it('turned off: a waiting timer becomes a normal paused one', () => {
    timer.setFocus('away');
    timer.start(input());
    timer.forgetAutoPause();
    expect(isAutoPaused(timer.get())).toBe(false);
    timer.control('toggle');
    expect(isRunning(timer.get()!)).toBe(true);
  });

  it('is on by default, also for older journals', () => {
    const d: any = createDefaultData();
    expect(d.settings.timerAutoPause).toBe(true);
    delete d.settings.timerAutoPause;
    expect(normalizeData(d).settings.timerAutoPause).toBe(true);
    d.settings.timerAutoPause = false;
    expect(normalizeData(d).settings.timerAutoPause).toBe(false);
  });
});
