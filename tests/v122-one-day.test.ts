// 1.22: a rank won with one big day is only safe for 1 day. From the end of the next day it drops one rank
// when the average is under its keep line; Casual … Enthusiast get one check that day, against the average
// that reaches them. Early in a season the days it has so far make the average.
// 1.25: Journeyman (rank 5) came in between Enthusiast and Passionate, so Passionate drops to Journeyman.
// 1.28: one big day is switched off in the app; these tests switch it back on to check it still works.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { BIG_DAY, holdText, rankCheck, rankDef, rankNotes, rankNow, seasonRanks } from '../src/renderer/lib/ranks';
import type { AppData, Season } from '../src/shared/model';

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

/** One big day: `minutes` of timed training and `count` ranked games. */
function bigDay(data: AppData, season: Season, n: number, minutes: number, count: number) {
  train(season, day(n), minutes);
  games(data, season, day(n), count);
}

const at = (data: AppData, n: number) => seasonRanks(data, day(n))[0];

// 1.28: the app has the one big day way switched off "for now". These tests still check how it works when it's
// on (and use it to set up a rank quickly), so they switch it back on. v128-rank-rules.test.ts checks the app
// the way it is now.
beforeAll(() => {
  BIG_DAY.on = true;
});
afterAll(() => {
  BIG_DAY.on = false;
});

describe('a rank won with one big day', () => {
  it('drops one rank at the end of the next day when the average is under the keep line', () => {
    const { data, season } = setup();
    bigDay(data, season, 1, 85, 15); // Passionate
    train(season, day(2), 20); // (85 + 20) / 2 = 52.5, under 55
    expect(at(data, 2).level).toBe(6); // the day you're on never counts against you
    const r = at(data, 3);
    expect(r.level).toBe(5);
    expect(r.events.at(-1)).toEqual({ date: day(2), from: 6, to: 5, how: 'drop' });
  });

  it('stays when the average is enough', () => {
    const { data, season } = setup();
    bigDay(data, season, 1, 85, 15);
    train(season, day(2), 30); // 57.5
    expect(at(data, 3).level).toBe(6);
  });

  it('is only safe for 1 day in the middle of a season too (it used to be 7)', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 10; n++) train(season, day(n), 40);
    expect(at(data, 10).level).toBe(5); // 40 min a day: Journeyman
    bigDay(data, season, 11, 85, 15);
    train(season, day(12), 40);
    expect(at(data, 11).level).toBe(6);
    // Days 6–12: 5 × 40 + 85 + 40 = 325 → 46 min a day, under 55.
    const r = at(data, 13);
    expect(r.level).toBe(5);
    expect(r.events.at(-1)).toEqual({ date: day(12), from: 6, to: 5, how: 'drop' });
  });

  it('a rank reached with the average still gets its full time', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 60); // Passionate with the 7-day average on day 7…
      games(data, season, day(n), 3); // …and 3 ranked games a day (1.28)
    }
    expect(at(data, 7).oneDay).toBe(false);
    expect(at(data, 9).level).toBe(6);
  });
});

describe('Casual, Rookie Trainer and Enthusiast won with one big day', () => {
  it('drop one rank if the average that reaches them is not there at the end of the next day', () => {
    const { data, season } = setup();
    bigDay(data, season, 6, 80, 12); // Enthusiast
    expect(at(data, 6).level).toBe(4);
    // Days 5–7: (0 + 80 + 0) / 3 = 26.7, under 30.
    const r = at(data, 30);
    expect(r.level).toBe(3);
    expect(r.events.at(-1)).toEqual({ date: day(7), from: 4, to: 3, how: 'drop' });
  });

  it('are kept for the season once they pass the check', () => {
    const { data, season } = setup();
    bigDay(data, season, 6, 80, 12);
    train(season, day(7), 10); // (0 + 80 + 10) / 3 = 30
    expect(at(data, 30).level).toBe(4);
    expect(at(data, 30).oneDay).toBe(false);
  });

  it('shows what the check is judged on', () => {
    const { data, season } = setup();
    bigDay(data, season, 6, 80, 12);
    const r = at(data, 6);
    expect(r.oneDay).toBe(true);
    const c = rankCheck(r)!;
    expect(c.days).toBe(3);
    expect(c.min).toBe(30);
    expect(c.avg).toBeCloseTo(80 / 3);
    train(season, day(7), 10);
    expect(rankCheck(at(data, 8))).toBeUndefined();
  });
});

describe('early in a season', () => {
  it('judges on the days the season has so far', () => {
    const { data, season } = setup();
    bigDay(data, season, 1, 85, 15);
    const c = rankCheck(at(data, 1))!;
    expect(c).toEqual({ days: 1, min: 55, avg: 85 });
  });
});

// 1.23 (owner's wish): one big day is hidden, so the words no longer explain this rule.
describe('words', () => {
  it('the rank list says nothing about one big day', () => {
    expect(holdText(rankDef(5))).not.toContain('big day');
    expect(holdText(rankDef(4))).toBe("Can't be lost until the season ends.");
    expect(holdText(rankDef(9))).not.toContain('big day');
  });

  it('the rank-up notification says to keep training tomorrow, without naming the big day', () => {
    const { data, season } = setup();
    bigDay(data, season, 1, 85, 15);
    const { notes } = rankNotes(rankNow(data, day(1)), { seasonId: season.id, level: 1, avgStep: 0, dayStep: 0, date: day(1) });
    expect(notes[0].title).toBe('Ranked up to Passionate!');
    expect(notes[0].body).toContain('Keep training tomorrow to hold on to it.');
    expect(notes[0].body).not.toMatch(/big day/i);
  });
});
