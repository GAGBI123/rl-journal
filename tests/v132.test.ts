// 1.32: the friend's 1.28.0 – 1.31.1 merged in. Our pause while out of the game stays (Windows and Linux) and takes over
// the one thing theirs did on top: a timer started while the game is open in the background waits for it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let userData = mkdtempSync(join(tmpdir(), 'rlj-wait-'));
vi.mock('electron', () => ({ app: { getPath: () => userData } }));
vi.mock('../src/main/log', () => ({ log: () => undefined }));

import { TimerService } from '../src/main/timer';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { allStats, MAIN_STATS } from '../src/renderer/lib/stats';
import { elapsedMs, isRunning, isWaitingForGame, type TimerStart, type TimerState } from '../src/shared/timer';

const MIN = 60_000;
const input = (x: Partial<TimerStart> = {}): TimerStart => ({ activityId: 'a', label: 'Freeplay', activityName: 'Freeplay', seasonId: 's', dayId: 'd', date: '2026-12-23', durationMs: 0, mode: 'up', ...x });
const yes = async () => true;
const no = async () => false;

describe('a timer started with the game in the background', () => {
  let timer: TimerService;
  const minutes = () => elapsedMs(timer.get()!) / MIN;
  beforeEach(() => {
    vi.useFakeTimers();
    timer = new TimerService({ onState: () => undefined, onComplete: () => undefined });
  });
  afterEach(() => {
    timer.control('cancel');
    vi.useRealTimers();
  });

  it('waits, and starts from 0 in the game', async () => {
    timer.start(input());
    // Finding out whether the game is open takes a moment: that moment doesn't count.
    await timer.waitForGame(async () => {
      vi.advanceTimersByTime(300);
      return true;
    });
    expect(isWaitingForGame(timer.get())).toBe(true);
    vi.advanceTimersByTime(3 * MIN);
    expect(minutes()).toBe(0);
    timer.resumeAway();
    expect(isWaitingForGame(timer.get())).toBe(false);
    vi.advanceTimersByTime(2 * MIN);
    expect(minutes()).toBe(2);
  });

  it('a countdown waits too, with all its time left', async () => {
    timer.start(input({ mode: 'down', durationMs: 10 * MIN }));
    await timer.waitForGame(yes);
    vi.advanceTimersByTime(30 * MIN);
    expect(timer.get()!.endedAt).toBeUndefined();
    timer.resumeAway();
    vi.advanceTimersByTime(9 * MIN);
    expect(timer.get()!.endedAt).toBeUndefined();
    vi.advanceTimersByTime(2 * MIN);
    expect(timer.get()!.endedAt).toBeDefined();
  });

  it('just runs in the game or without it', async () => {
    timer.start(input());
    await timer.waitForGame(no);
    vi.advanceTimersByTime(MIN);
    expect(minutes()).toBe(1);
  });

  it('resuming it by hand runs it outside the game', async () => {
    timer.start(input());
    await timer.waitForGame(yes);
    timer.control('toggle');
    expect(isRunning(timer.get()!)).toBe(true);
    expect(timer.get()!.pausedBy).toBeUndefined();
  });

  it('leaves a timer alone that was paused, resumed or replaced while it was finding out', async () => {
    timer.start(input());
    await timer.waitForGame(async () => {
      vi.advanceTimersByTime(1000);
      timer.control('pause');
      vi.advanceTimersByTime(1000);
      timer.control('resume');
      return true;
    });
    expect(isRunning(timer.get()!)).toBe(true);
    await timer.waitForGame(async () => {
      timer.start(input({ activityName: 'Aerials' }));
      return true;
    });
    expect(timer.get()!.activityName).toBe('Aerials');
    expect(isRunning(timer.get()!)).toBe(true);
  });

  it('Free Play tracked from when it began keeps the time so far; amounts and "ready" items do not wait', async () => {
    timer.start(input({ elapsedMs: 2 * MIN, follows: 'freeplay' }));
    await timer.waitForGame(yes);
    expect(minutes()).toBe(2);
    expect(timer.get()!.pausedBy).toBe('away');
    expect(isWaitingForGame(timer.get())).toBe(false);
    timer.control('cancel');
    timer.start(input({ mode: 'count', amount: 50 }));
    await timer.waitForGame(yes);
    expect(timer.get()!.pausedBy).toBeUndefined();
    timer.start(input({ paused: true }));
    await timer.waitForGame(yes);
    expect(timer.get()!.ready).toBe(true);
    expect(timer.get()!.pausedBy).toBeUndefined();
  });

  it("goes on with a timer the friend's app paused", () => {
    // Its own folder: the test before this one may still be removing its timer.json.
    userData = mkdtempSync(join(tmpdir(), 'rlj-wait-'));
    const saved = { ...input(), id: 't', startedAt: null, accumulatedMs: 5 * MIN, createdAt: Date.now(), autoPaused: true };
    writeFileSync(join(userData, 'timer.json'), JSON.stringify(saved));
    timer.restore();
    const t = timer.get() as TimerState & { autoPaused?: boolean };
    expect(t.pausedBy).toBe('away');
    expect(t.autoPaused).toBeUndefined();
    timer.resumeAway();
    vi.advanceTimersByTime(MIN);
    expect(minutes()).toBe(6);
  });
});

describe("the friend's settings and statistics", () => {
  it('turning the pause off in their app keeps it off here', () => {
    const d: any = createDefaultData();
    d.settings.timerAutoPause = false;
    const n: any = normalizeData(d);
    expect(n.settings.timerPauseAway).toBe(false);
    expect('timerAutoPause' in n.settings).toBe(false);
    const on: any = createDefaultData();
    on.settings.timerAutoPause = true;
    on.settings.timerPauseAway = false;
    expect(normalizeData(on).settings.timerPauseAway).toBe(false);
    expect(normalizeData(createDefaultData()).settings.timerPauseAway).toBe(true);
  });

  it('every main stat exists, and the full list is still there', () => {
    const ids = allStats(createDefaultData()).map((s) => s.id);
    for (const id of MAIN_STATS) expect(ids).toContain(id);
    expect(ids.length).toBeGreaterThan(MAIN_STATS.length + 20);
  });
});
