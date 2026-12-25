// 1.38: from Passionate up a rank also drops when the 7-day ranked games average falls more than 2 a day under what
// reaches it, and Possessed / Ascended / Kami! are kept with 95 / 110 / 120 min a day (1.38.2).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { RANKS, holdText, rankDef, rankGamesCheck, rankNotes, rankNow, safeDays, seasonRanks } from '../src/renderer/lib/ranks';
import { useStore } from '../src/renderer/store';
import { RanksPage } from '../src/renderer/pages/RanksPage';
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

/** `week()`, then `minutes` and `count` games on each of days 8 … 20. */
function after(first: [number, number], minutes: number, count: number) {
  const { data, season } = week(...first);
  for (let n = 8; n <= 20; n++) {
    train(season, day(n), minutes);
    if (count) games(data, season, day(n), count);
  }
  return { data, season };
}
const at = (data: AppData, n: number) => seasonRanks(data, day(n))[0];

describe('keeping the top 5 ranks', () => {
  it('needs at most 2 ranked games a day less than reaching them', () => {
    expect(RANKS.filter((r) => r.hold.kind === 'below').map((r) => [r.name, (r.hold as any).min, (r.hold as any).games])).toEqual([
      ['Journeyman', 35, undefined],
      ['Passionate', 55, 1],
      ['Warrior', 70, 6],
      ['Possessed', 95, 10],
      ['Ascended', 110, 13],
      ['Kami!', 120, 18],
    ]);
    for (const r of RANKS) if (r.avgGames !== undefined) expect((r.hold as any).games).toBe(r.avgGames - 2);
  });

  it('Warrior holds at 6 games a day and drops at 5, once the average is under 6', () => {
    expect(at(after([75, 8], 75, 6).data, 21).level).toBe(7);
    const { data } = after([75, 8], 75, 5);
    // Days 6–12: 2 × 8 + 5 × 5 = 41 games, 5.9 a day.
    expect(at(data, 12).level).toBe(7); // the day you're on never counts against you
    const r = at(data, 21);
    expect(r.level).toBe(6);
    expect(r.events.at(-1)).toEqual({ date: day(12), from: 7, to: 6, how: 'drop', by: 'games' });
  });

  it('Passionate drops to Journeyman without ranked games, and Journeyman needs none', () => {
    const r = at(after([60, 3], 60, 0).data, 21);
    expect(r.level).toBe(5);
    expect(rankGamesCheck(r)).toBeUndefined();
  });

  it('Possessed holds at 95 min and 10 games, drops at 94 min or 9 games', () => {
    expect(at(after([105, 12], 95, 10).data, 21).level).toBe(8);
    const training = at(after([105, 12], 94, 12).data, 21).events.at(-1)!;
    expect(training).toEqual({ date: day(9), from: 8, to: 7, how: 'drop' });
    const ranked = at(after([105, 12], 95, 9).data, 21).events.at(-1)!;
    expect([ranked.from, ranked.to, ranked.by]).toEqual([8, 7, 'games']);
  });

  it('Journeyman, Passionate and Warrior are safe for 2 days', () => {
    expect([5, 6, 7, 8, 9, 10].map((l) => safeDays(rankDef(l)))).toEqual([2, 2, 2, 2, 2, 1]);
    const { data } = week(75, 8); // Warrior on day 7, then nothing
    expect(at(data, 9).level).toBe(7);
    expect(at(data, 10).events.at(-1)).toEqual({ date: day(9), from: 7, to: 6, how: 'drop' });
  });

  it('says so for the open ranks', () => {
    expect(holdText(rankDef(7))).toBe('Drops to Passionate if your 7-day average falls under 70 min or 6 ranked games a day. Safe for the first 2 days after you reach it.');
    const html = render(week(75, 8).data, 7, RanksPage);
    expect(html).toContain('8 (needs 6)');
    expect(html).not.toContain('Keeping a rank only needs training');
  });

  it('warns on the Ranks page, and the notification tells to play more', () => {
    const { data, season } = after([75, 8], 75, 5);
    expect(render(data, 12, RanksPage)).toContain('Your ranked games average is under the line');
    expect(render(data, 13, RanksPage)).toContain('ranked games fell under the line');
    const { notes } = rankNotes(rankNow(data, day(13)), { seasonId: season.id, level: 7, avgStep: 0, dayStep: 0, date: day(12) });
    expect(notes[0]).toEqual({ title: 'You dropped to Passionate', body: 'Play more ranked games to climb back to Warrior.' });
  });
});
