// 1.25 (owner's wish): a new rank, Journeyman, between Enthusiast and Passionate: 40 min of timed training a
// day on a 3-day average (hidden big day: 80 min + 13 ranked games). Like the ranks below it, it can't be
// lost during a season. The ranks above it moved up one place, and so does what the notifications last said.
// 1.26 (owner's wish): Journeyman can be lost (under 35 min on the 3-day average) and its emblem is diamond
// coloured; those tests are in v126-gods.test.ts, the ones here were changed for it.
// 1.28: one big day is switched off in the app; switched back on here for the big-day tests.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry, normalizeData } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { BIG_DAY, RANKS, holdText, rankDef, rankNow, reachText, seasonRanks } from '../src/renderer/lib/ranks';
import { useStore } from '../src/renderer/store';
import { RanksPage } from '../src/renderer/pages/RanksPage';
import { RankEmblem } from '../src/renderer/components/RankEmblem';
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

const at = (data: AppData, n: number) => seasonRanks(data, day(n))[0];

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

describe('Journeyman', () => {
  it('sits between Enthusiast and Passionate', () => {
    expect(RANKS).toHaveLength(10);
    const j = rankDef(5);
    expect([rankDef(4).name, j.name, rankDef(6).name]).toEqual(['Enthusiast', 'Journeyman', 'Passionate']);
    expect(j).toMatchObject({ avg: 40, avgDays: 3, dayMinutes: 80, dayGames: 13, hold: { kind: 'below', min: 35, days: 3 } });
    expect(j.avgGames).toBeUndefined();
  });

  it('is reached with 40 min a day on a 3-day average (39 is still Enthusiast)', () => {
    const reach = (minutes: number) => {
      const { data, season } = setup();
      for (let n = 1; n <= 3; n++) train(season, day(n), minutes);
      return at(data, 3);
    };
    const r = reach(40);
    expect(r.level).toBe(5);
    expect(r.events).toEqual([{ date: day(3), from: 1, to: 5, how: 'avg' }]);
    expect(reach(39).level).toBe(4);
  });

  it('is reached with one big day of 80 min and 13 ranked games (12 is still Enthusiast)', () => {
    const big = (count: number) => {
      const { data, season } = setup();
      train(season, day(1), 80);
      games(data, season, day(1), count);
      return at(data, 1).level;
    };
    expect(big(13)).toBe(5);
    expect(big(12)).toBe(4);
  });

  it('is kept as long as the 3-day average stays at 35 min a day (1.26)', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 40);
    for (let n = 4; n <= 39; n++) train(season, day(n), 35);
    expect(at(data, 40).level).toBe(5);
  });

  it('won with one big day, it is only safe for 1 day (1.26: like the ranks above it)', () => {
    const lost = setup();
    train(lost.season, day(6), 80);
    games(lost.data, lost.season, day(6), 13);
    // Days 5–7: (0 + 80 + 0) / 3 = 26.7, under 35.
    const r = at(lost.data, 30);
    expect(r.level).toBe(4);
    expect(r.events.at(-1)).toEqual({ date: day(7), from: 5, to: 4, how: 'drop' });

    const kept = setup();
    train(kept.season, day(6), 80);
    games(kept.data, kept.season, day(6), 13);
    for (let n = 7; n <= 29; n++) train(kept.season, day(n), 35); // (0 + 80 + 35) / 3 = 38.3, then 35 a day
    expect(at(kept.data, 30).level).toBe(5);
  });

  it('is where Passionate drops to', () => {
    expect(holdText(rankDef(6))).toContain('Drops to Journeyman');
  });

  it('a season that ends at Journeyman: the next one starts at Casual', () => {
    const data = createDefaultData();
    const a = createSeason(data, 20, '2026-01-01', 5);
    for (const d of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05']) train(a, d, 40); // 1.38: only safe for 2 days, so keep training
    a.status = 'closed';
    createSeason(data, 21, '2026-02-01', 60);
    expect(rankNow(data, '2026-02-03').all.map((r) => [r.start, r.level])).toEqual([
      [1, 5],
      [2, 2],
    ]);
  });

  it('has its words in the rank list', () => {
    expect(reachText(rankDef(5))).toBe('40 min of timed training a day on average over 3 days in a row.');
    expect(holdText(rankDef(5))).toBe('Drops to Enthusiast if your 3-day average falls under 35 min a day. Safe for the first 2 days after you reach it.');
  });

  it('has its own emblem: a compass medal (diamond coloured since 1.26)', () => {
    const out = renderToStaticMarkup(createElement(RankEmblem, { level: 5, size: 64 }));
    expect(out).toContain('aria-label="Journeyman"');
    expect(out).toContain('#b9f2ff');
    expect(out).toContain('clipPath');
    expect(out).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('shows up on the Ranks page, with the 3-day ranks named in the help', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 40);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 2, 3, 12));
    useStore.setState({ data });
    (useStore.getInitialState() as any).data = data;
    const html = renderToStaticMarkup(createElement(RanksPage));
    expect(html).toContain('Journeyman');
    expect(html).toContain('On the road to greatness.');
    expect(html).toContain('Casual, Rookie Trainer, Enthusiast and Journeyman');
    expect(html).not.toContain('NaN');
  });
});

describe('what the notifications last said, after the update', () => {
  const file = (settingsRev: number, level: number) => ({
    version: 3,
    seasons: [],
    settings: { settingsRev, rankNotify: { seasonId: 's', level, avgStep: 25, dayStep: 0, date: '2026-12-20' } },
  });

  it('moves up one place from Passionate up, so holding Passionate is not told as a rank up', () => {
    expect(normalizeData(file(2, 6)).settings.rankNotify?.level).toBe(7); // Warrior stays Warrior
    expect(normalizeData(file(2, 5)).settings.rankNotify?.level).toBe(6); // Passionate stays Passionate
    expect(normalizeData(file(2, 4)).settings.rankNotify?.level).toBe(4); // Enthusiast stays Enthusiast
  });

  it('only once, and without changing the file it was read from', () => {
    const raw = file(2, 5);
    const once = normalizeData(raw);
    expect(raw.settings.rankNotify.level).toBe(5);
    expect(once.settings.settingsRev).toBe(3);
    expect(normalizeData(JSON.parse(JSON.stringify(once))).settings.rankNotify?.level).toBe(6);
    expect(normalizeData(file(3, 5)).settings.rankNotify?.level).toBe(5);
  });
});
