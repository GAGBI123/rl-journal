// 1.23 (owner's wish): one big day of training + ranked games still works, but it's hidden. The app only
// shows the average rules: the rank list, the Ranks page, the next-rank bar and the notifications say
// nothing about it.
// 1.24: ranked games now show up in the average rules from Warrior up (the owner's wish), so the pages may
// say "ranked games"; one big day itself stays hidden.
// 1.28: one big day is switched off in the app; switched back on here to check it stays hidden when it's on.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { BIG_DAY, RANKS, holdText, nextRankProgress, rankDef, rankNotes, rankNow, reachText } from '../src/renderer/lib/ranks';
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
const HIDDEN = /big day|one day/i;

function setup() {
  const data = createDefaultData();
  const season = createSeason(data, 20, START, 60);
  return { data, season };
}

function train(season: Season, date: string, minutes: number) {
  addToDay(season.days.find((d) => d.date === date)!, { activityId: 'act-freeplay', measure: 'time', minutes }, true, { by: 'timer' });
}

function games(data: AppData, season: Season, date: string, amount: number) {
  const act = data.activities.find((a) => a.key === 'ranked-2s')!;
  const d = season.days.find((x) => x.date === date)!;
  const e = newEntry({ activityId: act.id, measure: 'amount', amount });
  e.auto = { source: 'game' };
  for (let i = 0; i < amount; i++) {
    data.matches.push({ id: `${e.id}-${i}`, at: `${date}T12:00:00.000Z`, date, seasonId: season.id, dayId: d.id, entryId: e.id, activityId: act.id, mode: act.name, result: 'win', source: 'game' });
  }
  d.entries.push(e);
}

/** One big day: `minutes` of timed training and `count` ranked games. */
function bigDay(data: AppData, season: Season, n: number, minutes: number, count: number) {
  train(season, day(n), minutes);
  games(data, season, day(n), count);
}

/** Render a page with `data` in the store, on day `n` of the season. */
function render(data: AppData, n: number, el: (props: any) => any, props: object = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  const [y, m, d] = day(n).split('-').map(Number);
  vi.setSystemTime(new Date(y, m - 1, d, 12));
  useStore.setState({ data });
  // A page drawn outside the app window reads the store's first state: put the journal there too.
  (useStore.getInitialState() as any).data = data;
  return renderToStaticMarkup(createElement(el, props));
}

afterEach(() => {
  vi.useRealTimers();
});

// 1.28: the app has the one big day way switched off "for now". These tests still check how it works when it's
// on (and use it to set up a rank quickly), so they switch it back on. v128-rank-rules.test.ts checks the app
// the way it is now.
beforeAll(() => {
  BIG_DAY.on = true;
});
afterAll(() => {
  BIG_DAY.on = false;
});

describe('one big day is hidden', () => {
  it('still works behind the scenes', () => {
    const { data, season } = setup();
    bigDay(data, season, 1, 85, 15);
    const now = rankNow(data, day(1));
    expect(now.level).toBe(6); // Passionate (rank 6 since 1.25)
    expect(now.rank!.events.at(-1)!.how).toBe('day');
  });

  it('the rank list only gives the average rules', () => {
    for (const r of RANKS) {
      expect(reachText(r)).not.toMatch(HIDDEN);
      expect(holdText(r)).not.toMatch(HIDDEN);
    }
    expect(reachText(rankDef(6))).toBe('60 min of timed training and 3 ranked games a day on average over 7 days in a row.'); // 1.28
    for (const r of RANKS.filter((x) => x.avgGames === undefined)) expect(reachText(r)).not.toMatch(/ranked games/i);
    expect(holdText(rankDef(4))).toBe("Can't be lost until the season ends.");
    expect(holdText(rankDef(6))).toBe('Drops to Journeyman if your 7-day average falls under 55 min or 1 ranked game a day. Safe for the first 2 days after you reach it.');
  });

  it('the next-rank bar only follows the average', () => {
    const { data, season } = setup();
    train(season, day(1), 5);
    bigDay(data, season, 2, 30, 9); // half of one big day for Casual, but that doesn't show
    train(season, day(3), 1);
    const now = rankNow(data, day(3));
    expect(now.level).toBe(1);
    const p = nextRankProgress(now)!;
    expect(Object.keys(p).sort()).toEqual(['avg', 'avgDays', 'games', 'next', 'share']);
    expect(p.games).toBeUndefined(); // Casual needs no ranked games average
    expect(p.next.name).toBe('Casual');
    expect(p.avg).toBeCloseTo(12); // (5 + 30 + 1) / 3
    expect(p.share).toBeCloseTo(12 / 15);
  });

  it('the notifications never tell big-day progress', () => {
    const { data, season } = setup();
    bigDay(data, season, 2, 55, 9); // 90% of one big day for Casual
    const now = rankNow(data, day(2));
    expect(rankNotes(now, undefined).notes).toEqual([]);
    expect(rankNotes(now, { seasonId: season.id, level: 1, avgStep: 0, dayStep: 0, date: day(1) }).notes).toEqual([]);
  });

  it('a rank won with one big day: the Ranks page says nothing about how', () => {
    const { data, season } = setup();
    bigDay(data, season, 1, 85, 15); // Passionate, only safe for 1 day
    const html = render(data, 1, RanksPage);
    expect(html).toContain('Passionate');
    expect(html).toContain('timed training');
    expect(html).not.toMatch(HIDDEN);
    expect(html).not.toContain('NaN');
  });

  it('a first rank waiting for its check: the Ranks page says "not locked in yet"', () => {
    const { data, season } = setup();
    bigDay(data, season, 6, 80, 12); // Enthusiast, checked at the end of day 7
    const html = render(data, 6, RanksPage);
    expect(html).toContain('Not locked in yet');
    expect(html).not.toMatch(HIDDEN);
  });

  it('the bar on the day shows only the average', () => {
    const { data, season } = setup();
    bigDay(data, season, 2, 55, 9);
    const html = render(data, 2, NextRankBar, { seasonId: season.id });
    expect(html).toContain('Casual');
    expect(html).toContain('0%');
    expect(html).toContain('3-day timed training average');
    expect(html).not.toMatch(HIDDEN);
    expect(html).not.toMatch(/ranked games/i);
  });
});
