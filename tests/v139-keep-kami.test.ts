// 1.39: holding Kami!, a bar shows what you need to keep it (120 min today, 18 ranked games a day over 7 days).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { GODS_TEXT, keepProgress, rankNow } from '../src/renderer/lib/ranks';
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

describe('the bar to keep Kami!', () => {
  /** Kami! on day 7, then day 8 with `minutes` of training and 20 ranked games. */
  function kami(minutes: number) {
    const { data, season } = week(145, 20);
    if (minutes) train(season, day(8), minutes);
    games(data, season, day(8), 20);
    return { data, season };
  }

  it('is on the day page, with training today and the ranked games average', () => {
    const { data, season } = kami(60);
    expect(rankNow(data, day(8)).level).toBe(10);
    const html = render(data, 8, NextRankBar, { seasonId: season.id });
    expect(html).toContain('Keep your rank');
    expect(html).toContain('width:50%');
    expect(html).toContain('Timed training today: 60 of 120 min');
    expect(html).toContain('7-day ranked games average: 20 of 18 a day');
  });

  it('is full once both are there, and follows the one further behind', () => {
    expect(keepProgress(rankNow(kami(130).data, day(8)))!.share).toBe(1);
    const { data, season } = week(145, 20);
    train(season, day(8), 130); // no ranked games on day 8: 120 in 7 days, 17.1 a day
    expect(keepProgress(rankNow(data, day(8)))!.share).toBeCloseTo(120 / 7 / 18);
  });

  it('is on the Ranks page too, and the list of ranks stays secret', () => {
    const html = render(kami(60).data, 8, RanksPage);
    expect(html).toContain('60 min (needs 120)');
    expect(html).toContain('20 (needs 18)');
    expect(html).toContain('Fill both bars before the day is over');
    expect(html).toContain(GODS_TEXT);
  });

  it('is only for Kami!', () => {
    for (const [minutes, count] of [[125, 15], [105, 12], [75, 8]]) {
      const { data, season } = week(minutes, count);
      expect(keepProgress(rankNow(data, day(7)))).toBeUndefined();
      expect(render(data, 7, NextRankBar, { seasonId: season.id })).not.toContain('Keep your rank');
    }
  });
});
