// 1.11.3: controller shortcuts, and pausing the timer while you're out of Rocket League.
import { describe, expect, it } from 'vitest';
import { cleanCombo, comboTakenBy, heldButtons, PadChords, padComboLabel, PadRecorder, padStyle } from '../src/shared/pad';
import { AWAY_GRACE_MS, AwayPauser, type AwayTimer } from '../src/shared/awayPause';
import { pauseTimer, resumeTimer, type TimerState } from '../src/shared/timer';
import { normalizeData } from '../src/renderer/lib/journal';

const set = (...b: number[]) => new Set(b);

describe('controller shortcuts', () => {
  it('fire once when all their buttons are held, not again until let go', () => {
    const c = new PadChords();
    c.setCombos({ pause: [16], finish: [10, 11] });
    expect(c.frame(set(0))).toEqual([]);
    expect(c.frame(set(0, 16))).toEqual(['pause']);
    expect(c.frame(set(16))).toEqual([]);
    expect(c.frame(set())).toEqual([]);
    expect(c.frame(set(10))).toEqual([]);
    expect(c.frame(set(10, 11, 1))).toEqual(['finish']);
    expect(c.frame(set(10, 11))).toEqual([]);
    expect(c.frame(set(11))).toEqual([]);
    expect(c.frame(set(10, 11))).toEqual(['finish']);
  });

  it('a shortcut inside a bigger one fires on release, unless the bigger one was pressed', () => {
    const c = new PadChords();
    c.setCombos({ pause: [16], skip: [16, 12] });
    expect(c.frame(set(16))).toEqual([]);
    expect(c.frame(set(16, 12))).toEqual(['skip']);
    expect(c.frame(set())).toEqual([]);
    // PS alone: on release.
    expect(c.frame(set(16))).toEqual([]);
    expect(c.frame(set())).toEqual(['pause']);
  });

  it('records what was held together, ignoring buttons already down at the start', () => {
    const r = new PadRecorder();
    expect(r.frame(set(0))).toBeNull(); // held from before
    expect(r.frame(set())).toBeNull();
    expect(r.frame(set(16))).toBeNull();
    expect(r.frame(set(16, 12))).toBeNull();
    expect(r.frame(set(12))).toBeNull();
    expect(r.frame(set())).toEqual([12, 16]);
  });

  it('names buttons by controller and reads triggers from halfway', () => {
    expect(padStyle('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'standard')).toBe('playstation');
    expect(padStyle('Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'standard')).toBe('xbox');
    expect(padStyle('GameSir-G7 (Vendor: 3537 Product: 1010)', 'standard')).toBe('xbox');
    expect(padStyle('Some pad (Vendor: 1234)', '')).toBe('other');
    expect(padComboLabel([16, 12], 'playstation')).toBe('PS + D-pad up');
    expect(padComboLabel([0, 3], 'xbox')).toBe('A + Y');
    expect(padComboLabel([20], 'other')).toBe('Button 21');
    const b = (pressed: boolean, value = pressed ? 1 : 0) => ({ pressed, value });
    const pad = { buttons: [b(true), b(false), b(false), b(false), b(false), b(false), b(true, 0.3), b(true, 0.8)] };
    expect([...heldButtons([pad, null])]).toEqual([0, 7]);
  });

  it('saved combos are cleaned up and clashes found', () => {
    expect(cleanCombo([3, 1, 1, 'x', -2, 2.5])).toEqual([1, 3]);
    expect(cleanCombo('nope')).toEqual([]);
    expect(cleanCombo([1, 2, 3, 4, 5])).toEqual([]);
    expect(comboTakenBy([10, 11], { pause: [10, 11], finish: [] }, 'finish')).toBe('pause');
    expect(comboTakenBy([10, 11], { pause: [10, 11] }, 'pause')).toBeNull();
    const data = normalizeData({ version: 3, seasons: [], settings: { padPause: [16, 16, 12] } } as never);
    expect(data.settings.padPause).toEqual([12, 16]);
    expect(data.settings.padFinish).toEqual([]);
    expect(data.settings.timerPauseAway).toBe(true);
    expect(data.settings.timerSkipHotkey).toBe('');
  });
});

describe('pausing while out of Rocket League', () => {
  const running = (startedAt = 0): AwayTimer => ({ running: true, pausable: true, pausedByAway: false, startedAt });
  const awayPaused: AwayTimer = { running: false, pausable: true, pausedByAway: true, startedAt: null };

  it('pauses from when you left the game, and goes on when you are back', () => {
    const p = new AwayPauser();
    expect(p.tick('game', running(), 1000)).toBeNull();
    expect(p.tick('away', running(), 2000)).toBeNull();
    expect(p.tick('away', running(), 2000 + AWAY_GRACE_MS - 1)).toBeNull();
    expect(p.tick('away', running(), 2000 + AWAY_GRACE_MS)).toEqual({ do: 'pause', at: 2000 });
    expect(p.tick('away', awayPaused, 9000)).toBeNull();
    expect(p.tick('game', awayPaused, 9500)).toEqual({ do: 'resume' });
  });

  it('a quick look elsewhere does nothing', () => {
    const p = new AwayPauser();
    p.tick('game', running(), 0);
    expect(p.tick('away', running(), 500)).toBeNull();
    expect(p.tick('game', running(), 1000)).toBeNull();
    expect(p.tick('away', running(), 1500)).toBeNull();
    expect(p.tick('away', running(), 1500 + AWAY_GRACE_MS)).toEqual({ do: 'pause', at: 1500 });
  });

  it('a timer started elsewhere keeps running until you have been in the game and leave', () => {
    const p = new AwayPauser();
    expect(p.tick('away', running(), 0)).toBeNull();
    expect(p.tick('away', running(), 10_000)).toBeNull();
    expect(p.tick('game', running(), 11_000)).toBeNull();
    p.tick('away', running(), 12_000);
    expect(p.tick('away', running(), 12_000 + AWAY_GRACE_MS)).toEqual({ do: 'pause', at: 12_000 });
  });

  it('leaves paused timers, amounts and timers paused by hand alone', () => {
    const p = new AwayPauser();
    p.tick('game', null, 0);
    p.tick('away', { running: false, pausable: true, pausedByAway: false, startedAt: null }, 100);
    expect(p.tick('away', { running: false, pausable: true, pausedByAway: false, startedAt: null }, 100 + AWAY_GRACE_MS)).toBeNull();
    expect(p.tick('game', { running: false, pausable: true, pausedByAway: false, startedAt: null }, 5000)).toBeNull();
    p.tick('away', { running: true, pausable: false, pausedByAway: false, startedAt: 0 }, 6000);
    expect(p.tick('away', { running: true, pausable: false, pausedByAway: false, startedAt: 0 }, 6000 + AWAY_GRACE_MS)).toBeNull();
    // Can't tell where the user is: nothing changes.
    expect(p.tick(null, awayPaused, 9000)).toBeNull();
  });

  it('never pauses before the timer started, and resuming clears the away mark', () => {
    const p = new AwayPauser();
    p.tick('game', running(5000), 4000);
    p.tick('away', running(5000), 4500);
    expect(p.tick('away', running(5000), 4500 + AWAY_GRACE_MS)).toEqual({ do: 'pause', at: 5000 });
    const t: TimerState = {
      id: 't',
      activityId: 'a',
      activityName: 'Freeplay',
      label: 'Freeplay',
      durationMs: 600_000,
      seasonId: 's',
      dayId: 'd',
      startedAt: 1000,
      accumulatedMs: 0,
      createdAt: 1000,
    } as TimerState;
    const paused = { ...pauseTimer(t, 61_000), pausedBy: 'away' as const };
    expect(paused.accumulatedMs).toBe(60_000);
    const back = resumeTimer(paused, 100_000);
    expect(back.pausedBy).toBeUndefined();
    expect(back.startedAt).toBe(100_000);
  });
});
