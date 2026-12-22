// 1.13: the overlay size is a % (50–250), and a countdown can get more time, also after it finished.
import { describe, expect, it } from 'vitest';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { clampOverlayScale } from '../src/shared/model';
import { elapsedMs, extendTimer, fullMinutes, isAddTime, isEnded, isRunning, remainingMs, type TimerState } from '../src/shared/timer';

describe('overlay size in %', () => {
  it('defaults to 100%', () => {
    expect(createDefaultData().settings.overlayScale).toBe(100);
  });

  it("turns 1.12's sizes into the same size in %", () => {
    const pct = (size: string | undefined) => {
      const d = createDefaultData() as any;
      delete d.settings.overlayScale;
      if (size) d.settings.overlaySize = size;
      const out = normalizeData(d).settings;
      expect(out.overlaySize).toBeUndefined();
      return out.overlayScale;
    };
    expect(pct('small')).toBe(80);
    expect(pct('medium')).toBe(100);
    expect(pct('large')).toBe(130);
    expect(pct('xlarge')).toBe(160);
    expect(pct('toString')).toBe(100);
    expect(pct(undefined)).toBe(100);
  });

  it('keeps a saved % and clamps odd values', () => {
    const d = createDefaultData() as any;
    d.settings.overlayScale = 175;
    expect(normalizeData(d).settings.overlayScale).toBe(175);
    d.settings.overlayScale = 999;
    expect(normalizeData(d).settings.overlayScale).toBe(400); // 1.14: up to 400%
    expect(clampOverlayScale(-10)).toBe(0); // 1.14: down to 0%
    expect(clampOverlayScale('big')).toBe(100);
    expect(clampOverlayScale(NaN)).toBe(100);
    expect(clampOverlayScale(112.4)).toBe(112);
  });
});

describe('more time on a timer', () => {
  const base: TimerState = {
    id: 't',
    activityId: 'a',
    label: 'Training › Flicks',
    activityName: 'Flicks',
    seasonId: 's',
    dayId: 'd',
    date: '2026-12-10',
    durationMs: 10 * 60_000,
    startedAt: null,
    accumulatedMs: 10 * 60_000,
    createdAt: 0,
    endedAt: 1000,
  };

  it('a finished timer runs again for the extra minutes and then logs the full length', () => {
    const now = 5_000_000;
    const t = extendTimer(base, 5 * 60_000, now);
    expect(isEnded(t)).toBe(false);
    expect(isRunning(t)).toBe(true);
    expect(remainingMs(t, now)).toBe(5 * 60_000);
    expect(elapsedMs(t, now + 60_000)).toBe(11 * 60_000);
    expect(fullMinutes(t)).toBe(15);
  });

  it('a running timer just gets longer', () => {
    const running: TimerState = { ...base, endedAt: undefined, startedAt: 0, accumulatedMs: 0 };
    const t = extendTimer(running, 60_000, 120_000);
    expect(t.durationMs).toBe(11 * 60_000);
    expect(remainingMs(t, 120_000)).toBe(9 * 60_000);
  });

  it('stopwatches and amounts are left alone', () => {
    expect(extendTimer({ ...base, mode: 'up' }, 60_000)).toEqual({ ...base, mode: 'up' });
    expect(extendTimer({ ...base, mode: 'count' }, 60_000)).toEqual({ ...base, mode: 'count' });
  });

  it('knows the add-time actions', () => {
    expect(isAddTime('add5')).toBe(true);
    expect(isAddTime('toggle')).toBe(false);
    expect(isAddTime('constructor')).toBe(false);
  });
});
