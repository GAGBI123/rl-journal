// 1.35: the bar toward a secret rank stays hidden at first and never shows the averages.
// 1.37: Possessed 105 min, Ascended 125, Kami! 145, and the bar of all three shows from 50 %.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { GODS_TEXT, nextRankProgress, rankDef, rankNow, secretBarPct } from '../src/renderer/lib/ranks';
import { useStore } from '../src/renderer/store';
import { RanksPage } from '../src/renderer/pages/RanksPage';
import { NextRankBar } from '../src/renderer/components/NextRankBar';
import type { AppData, Season } from '../src/shared/model';

// The store adds a 'save before closing' listener to the app window when it loads: give it a stand-in.
vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const START = '2026-03-01';
const day = (n: number) => addDays(START, n - 1);

function setup() {
  const data = createDefaultData();
  const season = createSeason(data, 20, START, 60);
  return { data, season };
}

function train(season: Season, date: string, minutes: number) {
  addToDay(season.days.find((d) => d.date === date)!, { activityId: 'act-freeplay', measure: 'time', minutes }, true, { by: 'timer' });
}

/** Ranked games the app logged from the game (tracked matches), plus `typed` games added by hand. */
function games(data: AppData, season: Season, date: string, amount: number, key = 'ranked-2s', typed = 0) {
  const act = data.activities.find((a) => a.key === key)!;
  const d = season.days.find((x) => x.date === date)!;
  const e = newEntry({ activityId: act.id, measure: 'amount', amount: amount + typed });
  e.auto = { source: 'game' };
  for (let i = 0; i < amount; i++) {
    data.matches.push({ id: `${e.id}-${i}`, at: `${date}T12:00:00.000Z`, date, seasonId: season.id, dayId: d.id, entryId: e.id, activityId: act.id, mode: act.name, result: 'win', source: 'game' });
  }
  d.entries.push(e);
}

/** `minutes` of timed training and `count` ranked games on each of the first 7 days. */
function week(minutes: number, count: number) {
  const { data, season } = setup();
  for (let n = 1; n <= 7; n++) {
    train(season, day(n), minutes);
    if (count) games(data, season, day(n), count);
  }
  return { data, season };
}

/** Render a page with `data` in the store, on day `n` of the season. */
function render(data: AppData, n: number, el: (props: any) => any, props: object = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  const [y, m, d] = day(n).split('-').map(Number);
  vi.setSystemTime(new Date(y, m - 1, d, 12));
  useStore.setState({ data });
  (useStore.getInitialState() as any).data = data;
  return renderToStaticMarkup(createElement(el, props));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the bar toward the secret ranks', () => {
  it('1.37: Possessed needs 105 min, Ascended 125 and Kami! 145', () => {
    expect([8, 9, 10].map((l) => rankDef(l).avg)).toEqual([105, 125, 145]);
    expect(rankNow(week(104, 12).data, day(7)).level).toBe(7);
    expect(rankNow(week(105, 12).data, day(7)).level).toBe(8);
    expect(rankNow(week(125, 15).data, day(7)).level).toBe(9);
    expect(rankNow(week(145, 20).data, day(7)).level).toBe(10);
  });

  it('is hidden below 50 %', () => {
    const { data, season } = week(89, 12); // Warrior, 14 of the 30 min to Possessed: 46 %
    expect(rankNow(data, day(7)).level).toBe(7);
    expect(secretBarPct(nextRankProgress(rankNow(data, day(7))))).toBeUndefined();
    const bar = render(data, 7, NextRankBar, { seasonId: season.id });
    expect(bar).not.toContain('rank-bar');
    expect(bar).not.toContain('next-rank-pct');
    expect(render(data, 7, RanksPage)).not.toContain('Your progress');
  });

  it.each([
    ['Possessed', 90, 12, 105],
    ['Ascended', 115, 14, 125],
    ['Kami!', 135, 18, 145],
  ])('%s: appears from 50 %, without the averages', (name, minutes, count, needs) => {
    const { data, season } = week(minutes, count);
    expect(nextRankProgress(rankNow(data, day(7)))!.next.name).toBe(name);
    const bar = render(data, 7, NextRankBar, { seasonId: season.id });
    expect(bar).toContain('50%');
    expect(bar).toContain('width:50%');
    expect(bar).toContain(GODS_TEXT);
    expect(bar).not.toContain(' min');
    const page = render(data, 7, RanksPage);
    expect(page).toContain('Your progress');
    expect(page).not.toContain(`/ ${needs} min`);
    expect(page).not.toContain('ranked games average');
  });

  it('needs the ranked games to be half way too', () => {
    expect(secretBarPct(nextRankProgress(rankNow(week(100, 9).data, day(7))))).toBeUndefined();
  });

  it('hides again when you fall back under 50 %', () => {
    expect(secretBarPct({ next: rankDef(8), share: 0.5, avgDays: 7 })).toBe(50);
    expect(secretBarPct({ next: rankDef(8), share: 0.49, avgDays: 7 })).toBeUndefined();
  });
});
