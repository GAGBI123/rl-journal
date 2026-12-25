// 1.20: new Passionate and Warrior emblems, and how close you are to the next rank (the bar on the day page).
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

  it('1.23: leaves one big day out (it is hidden): only the average moves the bar', () => {
    const { data, season } = setup();
    train(season, day(2), 30); // 30 of 60 min
    games(data, season, day(2), 4); // 4 of 10 games
    const p = nextRankProgress(rankNow(data, day(2)))!;
    expect(p.share).toBe(0);
    expect(p).not.toHaveProperty('way');
  });

  it('follows the average', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 10); // 10 of 15 min a day
    const p = nextRankProgress(rankNow(data, day(3)))!;
    expect(p.avg).toBe(10);
    expect(p.share).toBeCloseTo(10 / 15);
  });

  it('points at the rank above the one you have', () => {
    const { data, season } = setup();
    // 1.28: one big day is switched off, so Passionate with the average: 60 min and 3 ranked games a day for 7 days.
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 60);
      games(data, season, day(n), 3);
    }
    const now = rankNow(data, day(7));
    expect(now.level).toBe(6);
    expect(nextRankProgress(now)!.next.name).toBe('Warrior');
  });

  it('is gone at the top rank and when the season is over', () => {
    const { data, season } = setup();
    // 1.28: Kami! with the average (one big day is switched off): 145 min and 20 ranked games a day for 7 days.
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 145);
      games(data, season, day(n), 20);
    }
    expect(rankNow(data, day(7)).level).toBe(10);
    expect(nextRankProgress(rankNow(data, day(7)))).toBeUndefined();

    const other = setup();
    other.season.status = 'closed';
    expect(nextRankProgress(rankNow(other.data, day(1)))).toBeUndefined();
  });
});

describe('1.20 emblems', () => {
  const svg = (level: number) => renderToStaticMarkup(createElement(RankEmblem, { level, size: 64 }));

  it('Passionate has a wing on each side and a triangle with a flame cut out of it', () => {
    const out = svg(6); // 1.25: Passionate is rank 6
    expect(out).toContain('matrix(-1 0 0 1 217 0)');
    expect(out).toContain('fill-rule="evenodd"');
    expect(out).not.toMatch(/NaN|undefined/);
  });

  it('Warrior has both halves (one drawn, one mirrored) in white and light blue', () => {
    const out = svg(7); // 1.25: Warrior is rank 7
    expect(out.match(/matrix\(-1 0 0 1 286 0\)/g)?.length).toBe(2);
    expect(out).toContain('#9fdcff');
    expect(rankDef(7).colors[0]).toBe('#8fd8ff');
    expect(out).not.toMatch(/NaN|undefined/);
  });
});
