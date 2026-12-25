// 1.28 (owner's wish): Passionate also needs a ranked games average (3 a day), Warrior 8 (was 5) and Possessed 12
// (was 10). The one big day way to climb is switched off "for now" (BIG_DAY.on is false): only the average
// reaches a rank. Its numbers and code stay, so it can be switched back on.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { BIG_DAY, RANKS, nextRankProgress, rankDef, rankNow, reachText, reachesByDay, seasonRanks } from '../src/renderer/lib/ranks';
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

/** Ranked games the app logged from the game (tracked matches). */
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

/** `minutes` of timed training and `count` ranked games on each of the first 7 days. */
function week(minutes: number, count: number) {
  const { data, season } = setup();
  for (let n = 1; n <= 7; n++) {
    train(season, day(n), minutes);
    if (count) games(data, season, day(n), count);
  }
  return { data, season };
}

const at = (data: AppData, n: number) => seasonRanks(data, day(n))[0];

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
  BIG_DAY.on = false;
});

describe('one big day is switched off', () => {
  it('is off in the app', () => {
    expect(BIG_DAY.on).toBe(false);
    expect(reachesByDay(rankDef(2), { minutes: 600, games: 100 })).toBe(false);
  });

  it('a huge day of training and ranked games no longer jumps you up', () => {
    const { data, season } = setup();
    train(season, day(1), 200);
    games(data, season, day(1), 30);
    const r = at(data, 1);
    expect(r.level).toBe(1);
    expect(r.events).toEqual([]);
    expect(r.oneDay).toBe(false);
  });

  it('the average still works: 3 days for Journeyman, 7 days for the ranks above', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 200);
      games(data, season, day(n), 30);
    }
    expect(at(data, 2).level).toBe(1);
    expect(at(data, 3).level).toBe(5);
    expect(at(data, 6).level).toBe(5);
    expect(at(data, 7).level).toBe(10);
    expect(at(data, 7).events.map((e) => [e.date, e.to, e.how])).toEqual([
      [day(3), 5, 'avg'],
      [day(7), 10, 'avg'],
    ]);
  });

  it('keeps its numbers for later', () => {
    expect(RANKS.filter((r) => r.dayMinutes !== undefined)).toHaveLength(9);
  });

  it('switched back on, it works like before', () => {
    BIG_DAY.on = true;
    const { data, season } = setup();
    train(season, day(1), 85);
    games(data, season, day(1), 15);
    expect(at(data, 1).level).toBe(6);
    expect(at(data, 1).events.at(-1)?.how).toBe('day');
  });
});

describe('the ranked games averages', () => {
  it('Passionate 3, Warrior 8, Possessed 12, Ascended 15 and Kami! 20 a day', () => {
    expect(RANKS.filter((r) => r.avgGames !== undefined).map((r) => [r.name, r.avgGames])).toEqual([
      ['Passionate', 3],
      ['Warrior', 8],
      ['Possessed', 12],
      ['Ascended', 15],
      ['Kami!', 20],
    ]);
  });

  it('Passionate: 60 min and 3 ranked games a day on a 7-day average (2 is still Journeyman)', () => {
    expect(at(week(60, 3).data, 7).level).toBe(6);
    expect(at(week(60, 2).data, 7).level).toBe(5);
    expect(reachText(rankDef(6))).toBe('60 min of timed training and 3 ranked games a day on average over 7 days in a row.');
  });

  it('Warrior: 8 a day (7 is Passionate), Possessed: 12 a day (11 is Warrior)', () => {
    expect(at(week(75, 8).data, 7).level).toBe(7);
    expect(at(week(75, 7).data, 7).level).toBe(6);
    expect(at(week(105, 12).data, 7).level).toBe(8);
    expect(at(week(105, 11).data, 7).level).toBe(7);
  });

  it('keeping Passionate needs 55 min and (1.38) 1 ranked game a day', () => {
    const { data, season } = week(60, 3);
    for (let n = 8; n <= 30; n++) {
      train(season, day(n), 55);
      games(data, season, day(n), 1);
    }
    expect(at(data, 31).level).toBe(6);
  });

  it('the bar on the day shows the games average toward Passionate', () => {
    const { data, season } = week(50, 1); // Journeyman, half way from 40 to 60 min, with 1 of 3 ranked games a day toward Passionate
    const p = nextRankProgress(rankNow(data, day(7)))!;
    expect(p.next.name).toBe('Passionate');
    expect(p.games).toBe(1);
    expect(p.share).toBeCloseTo(1 / 3);
    const html = render(data, 7, NextRankBar, { seasonId: season.id });
    expect(html).toContain('Ranked games average: 1 of 3 a day');
    expect(html).toContain('width:33%');
  });

  it('the Ranks page lists the open ranks that need ranked games, never the secret ones', () => {
    const html = render(week(40, 1).data, 7, RanksPage);
    expect(html).toContain('Passionate: 3 a day, Warrior: 8 a day');
    expect(html).toContain('Reach both averages');
    expect(html).toContain('1 / 3 games a day');
    for (const secret of ['Possessed: 12', 'Ascended: 15', 'Kami!: 20']) expect(html).not.toContain(secret);
    expect(html).not.toContain('NaN');
  });
});
