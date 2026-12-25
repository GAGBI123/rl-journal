// 1.17: Ranks: climbing with a 7-day average or one big day, holding a rank, and the season reset.
// Only timer / stopwatch training and ranked games the app logged count.
// 1.18: 3-day averages for the first ranks; Possessed / Ascended judged on 2 days, Kami! on 1.
// 1.25: Journeyman came in between Enthusiast and Passionate, so the ranks from Passionate up are one higher.
// 1.28: Passionate needs 3 ranked games a day on average, Warrior 8, Possessed 12; one big day is switched off
// in the app, but switched on here (see below).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addToDay, createDefaultData, createSeason, createSection, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { BIG_DAY, RANKS, holdText, rankAvg, rankDef, rankNow, reachText, seasonRanks, seasonTotals, timedMinutes } from '../src/renderer/lib/ranks';
import type { AppData, Season, SessionSource } from '../src/shared/model';

const START = '2026-03-01';
/** Day n of the season (day 1 = the start date). */
const day = (n: number, start = START) => addDays(start, n - 1);

function setup(start = START, days = 60) {
  const data = createDefaultData();
  const season = createSeason(data, 20, start, days);
  return { data, season };
}

/** Training timed with the timer (or logged another way with `by`). */
function train(season: Season, date: string, minutes: number, by: SessionSource = 'timer', activityId = 'act-freeplay') {
  addToDay(season.days.find((d) => d.date === date)!, { activityId, measure: 'time', minutes }, true, { by });
}

/** Ranked games the app logged from the game (tracked matches), plus `typed` games added by hand. */
function games(data: AppData, season: Season, date: string, amount: number, key = 'ranked-2s', typed = 0) {
  const act = data.activities.find((a) => a.key === key)!;
  const day = season.days.find((d) => d.date === date)!;
  const e = newEntry({ activityId: act.id, measure: 'amount', amount: amount + typed });
  e.auto = { source: 'game' };
  for (let i = 0; i < amount; i++) {
    data.matches.push({ id: `${e.id}-${i}`, at: `${date}T12:00:00.000Z`, date, seasonId: season.id, dayId: day.id, entryId: e.id, activityId: act.id, mode: act.name, result: 'win', source: 'game' });
  }
  day.entries.push(e);
}

const levelOn = (data: AppData, today: string, i = 0) => seasonRanks(data, today)[i].level;

// 1.28: the app has the one big day way switched off "for now". These tests still check how it works when it's
// on (and use it to set up a rank quickly), so they switch it back on. v128-rank-rules.test.ts checks the app
// the way it is now.
beforeAll(() => {
  BIG_DAY.on = true;
});
afterAll(() => {
  BIG_DAY.on = false;
});

describe('the ranks', () => {
  it('has 10 ranks from Not Invested to Kami!', () => {
    expect(RANKS.map((r) => r.name)).toEqual(['Not Invested', 'Casual', 'Rookie Trainer', 'Enthusiast', 'Journeyman', 'Passionate', 'Warrior', 'Possessed', 'Ascended', 'Kami!']);
    expect(RANKS.map((r) => r.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rankDef(0).level).toBe(1);
    expect(rankDef(42).level).toBe(10);
  });

  it('describes how to reach and keep each rank', () => {
    expect(reachText(rankDef(2))).toContain('15 min of timed training a day on average over 3 days');
    // 1.23: one big day is hidden, so the words only give the average (1.28: with Passionate's ranked games average).
    expect(reachText(rankDef(6))).toContain('60 min of timed training and 3 ranked games a day on average over 7 days');
    expect(reachText(rankDef(6))).not.toContain('85');
    expect(holdText(rankDef(3))).toContain("Can't be lost");
    expect(holdText(rankDef(7))).toContain('7-day average falls under 70 min');
    expect(holdText(rankDef(5))).toContain('3-day average falls under 35 min'); // 1.26: Journeyman can be lost
    // 1.26 (owner's wish): Possessed, Ascended and Kami! keep their rules secret.
    expect(reachText(rankDef(9))).toContain('domain of the gods');
    expect(holdText(rankDef(10))).not.toMatch(/\d/);
  });

  it('starts at Not Invested', () => {
    const data = createDefaultData();
    const now = rankNow(data, START);
    expect(now.level).toBe(1);
    expect(now.season).toBeUndefined();
  });
});

describe('climbing', () => {
  it('reaches Casual with 15 min a day for 3 days in a row', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 15);
    expect(levelOn(data, day(2))).toBe(1);
    const r = seasonRanks(data, day(3))[0];
    expect(r.level).toBe(2);
    expect(r.events).toEqual([{ date: day(3), from: 1, to: 2, how: 'avg' }]);
    expect(rankAvg(r, 3)).toBe(15);
    expect(rankAvg(r, 7)).toBeUndefined();
  });

  it('reaches Casual with one day of 1 hour of training and 10 ranked games', () => {
    const { data, season } = setup();
    train(season, day(2), 60);
    games(data, season, day(2), 9);
    expect(levelOn(data, day(2))).toBe(1);
    games(data, season, day(2), 1);
    expect(levelOn(data, day(2))).toBe(2);
    expect(seasonRanks(data, day(2))[0].events[0].how).toBe('day');
  });

  it('only counts ranked games and training time', () => {
    const { data, season } = setup();
    train(season, day(1), 60);
    games(data, season, day(1), 30, 'casual-2s');
    expect(levelOn(data, day(1))).toBe(1);
    games(data, season, day(1), 10, 'ranked-3s');
    expect(levelOn(data, day(1))).toBe(2);
  });

  it('counts sections inside Training, but not amounts or game time', () => {
    const { data, season } = setup();
    const training = data.sections.find((s) => s.kind === 'training')!;
    const mech = createSection(data, 'Mechanics', '#22c55e', training.id);
    data.activities.push({ id: 'act-dribble', sectionId: mech.id, name: 'Dribbling', defaultMeasure: 'time', order: 0, createdAt: '' });
    const d = season.days[0];
    train(season, d.date, 25, 'stopwatch', 'act-dribble');
    train(season, d.date, 15, 'timer', 'act-dribble');
    addToDay(d, { activityId: 'act-freeplay', measure: 'amount', amount: 50 }, true, { by: 'timer' });
    const casual = data.activities.find((a) => a.key === 'casual-1s')!;
    addToDay(d, { activityId: casual.id, measure: 'time', minutes: 300 }, true, { by: 'timer' });
    train(season, d.date, 20);
    games(data, season, d.date, 4, 'ranked-1s');
    expect(seasonTotals(data, season).get(d.date)).toEqual({ minutes: 60, games: 4 });
  });

  it("doesn't count training typed in or ticked off by hand", () => {
    const { data, season } = setup();
    const d = season.days[0];
    train(season, d.date, 100, 'hand');
    train(season, d.date, 100, 'routine');
    d.entries.push(newEntry({ activityId: 'act-freeplay', measure: 'time', minutes: 100 })); // from before 1.10
    expect(seasonTotals(data, season).get(d.date)?.minutes).toBe(0);
    train(season, d.date, 30);
    expect(seasonTotals(data, season).get(d.date)?.minutes).toBe(30);
  });

  it('counts only the timed part of an entry, and never more than its total', () => {
    const { season } = setup();
    const d = season.days[0];
    train(season, d.date, 40, 'hand');
    train(season, d.date, 25, 'timer');
    const e = d.entries[0];
    expect(e.minutes).toBe(65);
    expect(timedMinutes(e)).toBe(25);
    e.minutes = 10;
    expect(timedMinutes(e)).toBe(10);
  });

  it("doesn't count ranked games typed in by hand", () => {
    const { data, season } = setup();
    train(season, day(1), 60);
    games(data, season, day(1), 0, 'ranked-2s', 10);
    expect(levelOn(data, day(1))).toBe(1);
    games(data, season, day(1), 9, 'ranked-3s', 5);
    expect(seasonTotals(data, season).get(day(1))?.games).toBe(9);
    expect(levelOn(data, day(1))).toBe(1);
    games(data, season, day(1), 1);
    expect(levelOn(data, day(1))).toBe(2);
  });

  it('jumps straight to the highest rank a day reaches', () => {
    const { data, season } = setup();
    train(season, day(1), 120);
    games(data, season, day(1), 22);
    expect(levelOn(data, day(1))).toBe(10);
  });

  it('climbs step by step: 3-day average up to Journeyman, 7-day average above', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 30);
    expect(levelOn(data, day(3))).toBe(4);
    for (let n = 4; n <= 10; n++) {
      train(season, day(n), 60);
      games(data, season, day(n), 3); // 1.28: Passionate needs 3 ranked games a day on average
    }
    expect(levelOn(data, day(4))).toBe(5); // (30 + 30 + 60) / 3 = 40: Journeyman (1.25)
    expect(levelOn(data, day(9))).toBe(5);
    expect(levelOn(data, day(10))).toBe(6);
    // 1.24: the average also needs ranked games (1.28: Warrior 8 a day, Possessed 12).
    // Day 14: days 8–14 are 3 × 60 + 4 × 105 = 85 min and 3 × 3 + 4 × 12 = 8.1 games a day: Warrior.
    for (let n = 11; n <= 17; n++) {
      train(season, day(n), 105);
      games(data, season, day(n), 12);
    }
    expect(levelOn(data, day(14))).toBe(7);
    expect(levelOn(data, day(17))).toBe(8);
  });
});

describe('keeping a rank', () => {
  it("can't lose the first 4 ranks during a season", () => {
    const { data, season } = setup();
    train(season, day(1), 80);
    games(data, season, day(1), 12);
    expect(levelOn(data, day(1))).toBe(4);
    expect(levelOn(data, day(45))).toBe(4);
  });

  it('keeps a rank reached with the average safe for 2 days (1.38; was 7), and the current day never counts against you', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 60);
      games(data, season, day(n), 3); // 1.28: Passionate needs 3 ranked games a day on average
    }
    expect(levelOn(data, day(7))).toBe(6);
    expect(seasonRanks(data, day(7))[0].events.at(-1)?.how).toBe('avg');
    expect(levelOn(data, day(9))).toBe(6);
    const r = seasonRanks(data, day(10))[0];
    expect(r.level).toBe(5);
    expect(r.events.at(-1)).toEqual({ date: day(9), from: 6, to: 5, how: 'drop' });
  });

  it('drops one rank when the average is more than 5 min under, never below Enthusiast', () => {
    const { data, season } = setup();
    train(season, day(1), 90);
    games(data, season, day(1), 16);
    expect(levelOn(data, day(1))).toBe(7);
    // Nothing after that: Warrior was won with one big day, so it drops the next day (1.22); then
    // Passionate drops once the season has 7 days to judge, to Journeyman (1.25), which is safe for 2 days (1.38) and drops to
    // Enthusiast (1.26), where it stays.
    const r = seasonRanks(data, day(40))[0];
    expect(r.level).toBe(4);
    expect(r.peak).toBe(7);
    expect(r.events.map((e) => [e.date, e.to])).toEqual([
      [day(1), 7],
      [day(2), 6],
      [day(7), 5],
      [day(9), 4],
    ]);
  });

  it('holds Passionate at 55 min a day, drops at 54', () => {
    const hold = (minutes: number) => {
      const { data, season } = setup();
      train(season, day(1), 85);
      games(data, season, day(1), 15);
      for (let n = 2; n <= 30; n++) train(season, day(n), minutes);
      return levelOn(data, day(31));
    };
    expect(hold(55)).toBe(6);
    expect(hold(54)).toBe(5);
  });

  it('judges Possessed on the last 2 days', () => {
    const { data, season } = setup();
    train(season, day(1), 120);
    games(data, season, day(1), 17);
    train(season, day(2), 95); // 1.38.2: Possessed is kept with 95 min a day (was 85)
    train(season, day(3), 95);
    train(season, day(4), 90);
    expect(levelOn(data, day(4))).toBe(8);
    const r = seasonRanks(data, day(5))[0];
    expect(r.level).toBe(7);
    expect(r.events.at(-1)).toEqual({ date: day(4), from: 8, to: 7, how: 'drop' });
  });

  it('keeps Possessed reached with the average safe for its first 2 days', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 105);
      games(data, season, day(n), 12); // 1.24: Possessed also needs ranked games (1.28: 12 a day on average)
    }
    expect(levelOn(data, day(7))).toBe(8);
    expect(levelOn(data, day(9))).toBe(8);
    expect(levelOn(data, day(10))).toBe(7);
  });

  it('keeps Possessed won with one big day safe for 1 day only (1.22)', () => {
    const { data, season } = setup();
    train(season, day(1), 120);
    games(data, season, day(1), 17);
    expect(levelOn(data, day(2))).toBe(8);
    expect(levelOn(data, day(3))).toBe(7);
  });

  it('judges Ascended on the last 2 days: holds at 110 min, drops at 109 (1.38.2)', () => {
    const ascended = (minutes: number) => {
      const { data, season } = setup();
      train(season, day(1), 120);
      games(data, season, day(1), 20);
      for (let n = 2; n <= 20; n++) {
        train(season, day(n), minutes);
        games(data, season, day(n), 13); // 1.38: ranked games keep a rank too
      }
      return seasonRanks(data, day(20))[0];
    };
    expect(ascended(110).level).toBe(9);
    const dropped = ascended(109);
    expect(dropped.level).toBe(8);
    expect(dropped.events.at(-1)).toEqual({ date: day(3), from: 9, to: 8, how: 'drop' });
  });

  it('judges Kami! on every single day', () => {
    const kami = (bad: number) => {
      const { data, season } = setup();
      train(season, day(1), 120);
      games(data, season, day(1), 22);
      for (let n = 2; n <= 30; n++) {
        train(season, day(n), n === 11 ? bad : 120); // 1.38.2: 120 min (was 100)
        games(data, season, day(n), 15);
      }
      return seasonRanks(data, day(30))[0];
    };
    expect(kami(120).level).toBe(10);
    const dropped = kami(119);
    expect(dropped.level).toBe(9);
    expect(dropped.events.at(-1)).toEqual({ date: day(11), from: 10, to: 9, how: 'drop' });
  });

  it('keeps Kami! safe only on the day you reach it', () => {
    const { data, season } = setup();
    train(season, day(1), 120);
    games(data, season, day(1), 22);
    expect(levelOn(data, day(2))).toBe(10);
    expect(levelOn(data, day(3))).toBe(9);
  });

  it('can win a rank back on the same day it drops', () => {
    const { data, season } = setup();
    train(season, day(1), 120);
    games(data, season, day(1), 22);
    for (let n = 2; n <= 8; n++) train(season, day(n), 170);
    for (let n = 2; n <= 9; n++) games(data, season, day(n), 20); // 1.24: Kami! also needs 20 ranked games a day on average
    train(season, day(9), 50);
    // Day 9 is under 120 min, so Kami! drops; but the 7-day average is still over 145, so it's back.
    const r = seasonRanks(data, day(10))[0];
    expect(r.level).toBe(10);
    expect(r.events.slice(1)).toEqual([
      { date: day(9), from: 10, to: 9, how: 'drop' },
      { date: day(9), from: 9, to: 10, how: 'avg' },
    ]);
  });
});

describe('seasons', () => {
  it('starts a new season 3 ranks below where the last one ended', () => {
    const data = createDefaultData();
    const a = createSeason(data, 20, '2026-01-01', 5);
    train(a, '2026-01-01', 90);
    games(data, a, '2026-01-01', 16);
    // Warrior was won with one big day: enough training after it keeps it (1.22).
    for (const d of ['2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05']) train(a, d, 70);
    a.status = 'closed';
    const b = createSeason(data, 21, '2026-02-01', 60);
    const now = rankNow(data, '2026-02-03');
    // Warrior is rank 7 since 1.25, so the next season starts 3 below it, at Enthusiast.
    expect(now.all.map((r) => [r.start, r.level])).toEqual([
      [1, 7],
      [4, 4],
    ]);
    expect(now.season?.id).toBe(b.id);
    expect(now.live).toBe(true);
    expect(now.level).toBe(4);
  });

  it('never goes below Not Invested', () => {
    const data = createDefaultData();
    const a = createSeason(data, 20, '2026-01-01', 5);
    train(a, '2026-01-01', 60);
    games(data, a, '2026-01-01', 10);
    a.status = 'closed';
    createSeason(data, 21, '2026-02-01', 60);
    expect(rankNow(data, '2026-02-03').all.map((r) => r.start)).toEqual([1, 1]);
  });

  it('ends a season when the next one starts, even if it was never closed', () => {
    const data = createDefaultData();
    const a = createSeason(data, 20, '2026-01-01', 60);
    train(a, '2026-01-01', 120);
    games(data, a, '2026-01-01', 17);
    createSeason(data, 21, '2026-01-20', 60);
    const [ra, rb] = seasonRanks(data, '2026-02-10');
    expect(ra.over).toBe(true);
    expect(ra.lastDate).toBe('2026-01-19');
    // Possessed won with one big day → Warrior the next day (1.22) → Passionate (day 7, the first with
    // a 7-day average) → Journeyman (day 9) → Enthusiast (day 11): 2 safe days each (1.38).
    expect(ra.events.map((e) => [e.date, e.to])).toEqual([
      ['2026-01-01', 8],
      ['2026-01-02', 7],
      ['2026-01-07', 6],
      ['2026-01-09', 5],
      ['2026-01-11', 4],
    ]);
    expect(ra.level).toBe(4);
    expect(rb.start).toBe(1);
  });

  it('shows the last season after it closes, with the rank the next one starts at', () => {
    const data = createDefaultData();
    const a = createSeason(data, 20, '2026-01-01', 5);
    train(a, '2026-01-01', 85);
    games(data, a, '2026-01-01', 15);
    // Won with one big day: training after it keeps Passionate (1.22).
    for (const d of ['2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05']) train(a, d, 55);
    a.status = 'closed';
    const now = rankNow(data, '2026-01-20');
    expect(now.season?.id).toBe(a.id);
    expect(now.live).toBe(false);
    expect(now.level).toBe(6);
    expect(now.nextStart).toBe(3);
  });
});
