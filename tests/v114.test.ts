// 1.14: overlay size 0–400 %, and "add time" takes a typed-in number of minutes.
import { describe, expect, it } from 'vitest';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { clampOverlayScale, OVERLAY_SCALE_MAX, OVERLAY_SCALE_MIN } from '../src/shared/model';
import { extendTimer, fullMinutes, parseAddMinutes, type TimerState } from '../src/shared/timer';

describe('overlay size 0–400 %', () => {
  it('has the new limits', () => {
    expect(OVERLAY_SCALE_MIN).toBe(0);
    expect(OVERLAY_SCALE_MAX).toBe(400);
    expect(clampOverlayScale(0)).toBe(0);
    expect(clampOverlayScale(400)).toBe(400);
    expect(clampOverlayScale(401)).toBe(400);
    expect(clampOverlayScale(30)).toBe(30);
  });

  it('keeps a saved 0 % and 350 %', () => {
    const d = createDefaultData() as any;
    d.settings.overlayScale = 0;
    expect(normalizeData(d).settings.overlayScale).toBe(0);
    d.settings.overlayScale = 350;
    expect(normalizeData(d).settings.overlayScale).toBe(350);
  });
});

describe('typed-in minutes to add', () => {
  it('reads plain numbers, decimals and m:ss', () => {
    expect(parseAddMinutes('3')).toBe(3);
    expect(parseAddMinutes(' 12 ')).toBe(12);
    expect(parseAddMinutes('2.5')).toBe(2.5);
    expect(parseAddMinutes('2,5')).toBe(2.5);
    expect(parseAddMinutes('.5')).toBe(0.5);
    expect(parseAddMinutes('1:30')).toBe(1.5);
    expect(parseAddMinutes(7)).toBe(7);
  });

  it('refuses nothing, zero, negatives, text and too much', () => {
    for (const bad of ['', '0', '-3', 'abc', '5min', '1:75', '601', NaN, Infinity, null, undefined, {}]) {
      expect(parseAddMinutes(bad)).toBeNull();
    }
    expect(parseAddMinutes('600')).toBe(600);
  });

  it('adds the typed minutes to a finished timer', () => {
    const ended: TimerState = {
      id: 't',
      activityId: 'a',
      label: 'Training › Flicks',
      activityName: 'Flicks',
      seasonId: 's',
      dayId: 'd',
      date: '2026-12-11',
      durationMs: 10 * 60_000,
      startedAt: null,
      accumulatedMs: 10 * 60_000,
      createdAt: 0,
      endedAt: 1000,
    };
    const t = extendTimer(ended, Math.round(parseAddMinutes('7')! * 60_000), 5_000_000);
    expect(fullMinutes(t)).toBe(17);
  });
});
