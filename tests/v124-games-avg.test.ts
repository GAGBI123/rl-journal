// 1.24 (owner's wish): from Warrior up, climbing with the average also needs an average of ranked games a
// day over the same 7 days: Warrior 5, Possessed 10, Ascended 15, Kami! 20. Keeping a rank doesn't.
// 1.25: Journeyman (rank 5) came in below Passionate, so Passionate … Kami! are ranks 6 … 10, and 40+ min a
// day for 3 days reaches Journeyman on the way.
// 1.28 (owner's wish): Passionate needs 3 ranked games a day too, Warrior 8 (was 5), Possessed 12 (was 10).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { RANKS, fmtGames, nextRankProgress, rankDef, rankGamesAvg, rankNotes, rankNow, reachText, seasonRanks } from '../src/renderer/lib/ranks';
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

const rankOn = (data: AppData, n: number) => seasonRanks(data, day(n))[0];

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

describe('the ranked games average', () => {
  it('Passionate needs 3, Warrior 8, Possessed 12, Ascended 15 and Kami! 20 ranked games a day, over 7 days', () => {
    expect(RANKS.map((r) => [r.name, r.avgGames])).toEqual([
      ['Not Invested', undefined],
      ['Casual', undefined],
      ['Rookie Trainer', undefined],
      ['Enthusiast', undefined],
      ['Journeyman', undefined],
      ['Passionate', 3],
      ['Warrior', 8],
      ['Possessed', 12],
      ['Ascended', 15],
      ['Kami!', 20],
    ]);
    for (const r of RANKS) if (r.avgGames !== undefined) expect(r.avgDays).toBe(7);
  });

  it('is in the words of the rank list', () => {
    expect(reachText(rankDef(7))).toBe('75 min of timed training and 8 ranked games a day on average over 7 days in a row.');
    expect(reachText(rankDef(10))).toContain('domain of the gods'); // 1.26: Kami!'s rules are secret
    expect(reachText(rankDef(6))).toBe('60 min of timed training and 3 ranked games a day on average over 7 days in a row.');
    expect(reachText(rankDef(5))).toBe('40 min of timed training a day on average over 3 days in a row.');
  });

  it('Passionate: 60 min and 3 games a day (2 is still Journeyman) (1.28)', () => {
    const r = rankOn(week(60, 3).data, 7);
    expect(r.level).toBe(6);
    expect(r.events.at(-1)).toEqual({ date: day(7), from: 5, to: 6, how: 'avg' });
    expect(rankOn(week(60, 2).data, 7).level).toBe(5);
    expect(rankOn(week(60, 0).data, 7).level).toBe(5);
  });

  it('Warrior: 75 min and 8 games a day, not 7 (1.28)', () => {
    const r = rankOn(week(75, 8).data, 7);
    expect(r.level).toBe(7);
    expect(r.events.at(-1)).toEqual({ date: day(7), from: 5, to: 7, how: 'avg' }); // from Journeyman, straight past Passionate
    expect(rankOn(week(75, 7).data, 7).level).toBe(6);
  });

  it('counts the average, not each day: 56 games in 7 days is enough, 55 is not', () => {
    const with56 = week(75, 8);
    expect(rankGamesAvg(rankOn(with56.data, 7), 7)).toBe(8);
    expect(rankOn(with56.data, 7).level).toBe(7);
    const { data, season } = setup();
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 75);
      games(data, season, day(n), n === 4 ? 7 : 8);
    }
    expect(rankOn(data, 7).level).toBe(6);
  });

  it('Possessed needs 12 a day (11 is still Warrior) (1.28)', () => {
    expect(rankOn(week(105, 12).data, 7).level).toBe(8);
    expect(rankOn(week(105, 11).data, 7).level).toBe(7);
  });

  it('Ascended needs 15 a day (14 is still Possessed)', () => {
    expect(rankOn(week(125, 15).data, 7).level).toBe(9);
    expect(rankOn(week(125, 14).data, 7).level).toBe(8);
  });

  it('Kami! needs 20 a day (19 is still Ascended)', () => {
    const kami = rankOn(week(145, 20).data, 7);
    expect(kami.level).toBe(10);
    expect(kami.events.at(-1)?.how).toBe('avg');
    expect(rankOn(week(145, 19).data, 7).level).toBe(9);
  });

  it("doesn't count games typed in by hand or casual games", () => {
    const { data, season } = setup();
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 75);
      games(data, season, day(n), 0, 'ranked-2s', 10);
      games(data, season, day(n), 10, 'casual-2s');
    }
    const r = rankOn(data, 7);
    expect(rankGamesAvg(r, 7)).toBe(0);
    expect(r.level).toBe(5); // 1.28: Passionate needs ranked games too, so Journeyman
  });

  it('needs 7 days before it counts', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 6; n++) games(data, season, day(n), 10);
    expect(rankGamesAvg(rankOn(data, 6), 7)).toBeUndefined();
    expect(rankGamesAvg(rankOn(data, 7), 7)).toBeCloseTo(60 / 7);
  });

  it('keeping a rank needs fewer games than reaching it (1.38: at most 2 a day under)', () => {
    const { data, season } = week(75, 8);
    for (let n = 8; n <= 20; n++) {
      train(season, day(n), 70);
      games(data, season, day(n), 6);
    }
    expect(rankOn(data, 21).level).toBe(7);
  });
});

describe('progress toward a rank with a games average', () => {
  it('is as far along as the average that is further behind', () => {
    const p = nextRankProgress(rankNow(week(70, 4).data, day(7)))!;
    expect(p.next.name).toBe('Warrior');
    expect(p.avg).toBe(70);
    expect(p.games).toBe(4);
    expect(p.share).toBeCloseTo(1 / 5); // 1.34: from Passionate's 3 to Warrior's 8
    expect(nextRankProgress(rankNow(week(70, 8).data, day(7)))!.share).toBeCloseTo(10 / 15); // 1.34: from 60 to 75
  });

  it('the notification gives both averages', () => {
    const { data, season } = week(70, 6);
    const { notes } = rankNotes(rankNow(data, day(7)), { seasonId: season.id, level: 6, avgStep: 0, dayStep: 0, date: day(6) });
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe('50% of the way to Warrior');
    expect(notes[0].body).toBe('Your 7-day average is 70 of 75 min of timed training and 6 of 8 ranked games a day.');
  });

  it('shows games with one decimal, rounded down', () => {
    expect([5, 40 / 7, 4.99, 0, 12.25].map(fmtGames)).toEqual(['5', '5.7', '4.9', '0', '12.2']);
  });

  it('the Ranks page shows the games average for the next rank and explains it', () => {
    const { data } = week(70, 4);
    const html = render(data, 7, RanksPage);
    expect(html).toContain('Reach both averages');
    expect(html).toContain('day ranked games average');
    expect(html).toContain('4 / 8 games a day');
    expect(html).toContain('Passionate: 3 a day, Warrior: 8 a day'); // 1.28
    expect(html).not.toContain('Possessed: 12'); // 1.26: the secret ranks' numbers aren't shown
    expect(html).not.toContain('NaN');
  });

  it('the bar on the day shows the games average too', () => {
    const { data, season } = week(70, 4);
    const html = render(data, 7, NextRankBar, { seasonId: season.id });
    expect(html).toContain('Warrior');
    expect(html).toContain('20%');
    expect(html).toContain('Ranked games average: 4 of 8 a day');
  });

  it("toward a rank without one, nothing about games", () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 10);
    const html = render(data, 3, NextRankBar, { seasonId: season.id });
    expect(html).toContain('Casual');
    expect(html).not.toContain('Ranked games');
  });
});
