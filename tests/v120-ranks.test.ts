// 1.20: new Passionate and Grinder emblems, and how close you are to the next rank (the bar on the day page).
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { nextRankProgress, rankDef, rankNow } from '../src/renderer/lib/ranks';
import { RankEmblem } from '../src/renderer/components/RankEmblem';
import type { AppData, Season } from '../src/shared/model';

// Nothing here should need the app window, but keep a stand-in like the 1.19 test in case a module touches it.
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

/** Ranked games the app logged from the game. */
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

describe('progress toward the next rank', () => {
  it('is not shown before any season', () => {
    expect(nextRankProgress(rankNow(createDefaultData(), START))).toBeUndefined();
  });

  it('starts at 0% toward Casual', () => {
    const { data } = setup();
    const p = nextRankProgress(rankNow(data, day(1)))!;
    expect(p.next.name).toBe('Casual');
    expect(p.share).toBe(0);
    expect(p.avgDays).toBe(3);
    expect(p.avg).toBeUndefined();
  });

  it('follows one big day when it is closer: as far as the training or the games, whichever is behind', () => {
    const { data, season } = setup();
    train(season, day(2), 30); // 30 of 60 min
    games(data, season, day(2), 4); // 4 of 10 games
    const p = nextRankProgress(rankNow(data, day(2)))!;
    expect(p.way).toBe('day');
    expect(p.share).toBeCloseTo(0.4);
    expect(p.minutes).toBe(30);
    expect(p.games).toBe(4);
  });

  it('follows the average when it is closer', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 10); // 10 of 15 min a day
    const p = nextRankProgress(rankNow(data, day(3)))!;
    expect(p.way).toBe('avg');
    expect(p.avg).toBe(10);
    expect(p.share).toBeCloseTo(10 / 15);
  });

  it('points at the rank above the one you have', () => {
    const { data, season } = setup();
    train(season, day(1), 85); // one big day for Passionate
    games(data, season, day(1), 15);
    const now = rankNow(data, day(1));
    expect(now.level).toBe(5);
    expect(nextRankProgress(now)!.next.name).toBe('Grinder');
  });

  it('is gone at the top rank and when the season is over', () => {
    const { data, season } = setup();
    train(season, day(1), 120);
    games(data, season, day(1), 22);
    expect(rankNow(data, day(1)).level).toBe(9);
    expect(nextRankProgress(rankNow(data, day(1)))).toBeUndefined();

    const other = setup();
    other.season.status = 'closed';
    expect(nextRankProgress(rankNow(other.data, day(1)))).toBeUndefined();
  });
});

describe('1.20 emblems', () => {
  const svg = (level: number) => renderToStaticMarkup(createElement(RankEmblem, { level, size: 64 }));

  it('Passionate has a wing on each side and a triangle with a flame cut out of it', () => {
    const out = svg(5);
    expect(out).toContain('matrix(-1 0 0 1 217 0)');
    expect(out).toContain('fill-rule="evenodd"');
    expect(out).not.toMatch(/NaN|undefined/);
  });

  it('Grinder has both halves (one drawn, one mirrored) in white and light blue', () => {
    const out = svg(6);
    expect(out.match(/matrix\(-1 0 0 1 286 0\)/g)?.length).toBe(2);
    expect(out).toContain('#9fdcff');
    expect(rankDef(6).colors[0]).toBe('#8fd8ff');
    expect(out).not.toMatch(/NaN|undefined/);
  });
});
