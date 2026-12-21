// 1.11.1: a season's start date can be changed. Days whose date is still in the season keep it (only
// their day number changes); days before the new start go to the day number they had.
import { describe, expect, it } from 'vitest';
import {
  addToDay,
  changeSeasonStart,
  closeSeason,
  createDefaultData,
  createRoutine,
  createSeason,
  dayNumber,
  entryNotes,
  lastUsedDate,
  planSeasonStart,
  setSeasonEnd,
  startRoutineOnDay,
} from '../src/renderer/lib/journal';
import { applyLiveMatch } from '../src/renderer/lib/sync';
import type { Day, LiveMatchResult } from '../src/shared/model';

function setup(start = '2026-12-09', days = 91) {
  const data = createDefaultData();
  data.settings.endDayManually = false;
  const season = createSeason(data, 25, start, days);
  const day = (date: string) => season.days.find((d) => d.date === date)!;
  return { data, season, day };
}

let n = 0;
const game = (y: number, m: number, d: number, h = 20): LiveMatchResult => ({
  guid: `G${++n}`,
  endedAt: new Date(y, m - 1, d, h, 0).toISOString(),
  playlistId: 11,
  leftEarly: false,
  overtime: false,
  winnerTeamNum: 0,
  teams: [
    { teamNum: 0, score: 3 },
    { teamNum: 1, score: 1 },
  ],
  players: [{ name: 'Me', primaryId: 'Epic|abc|0', teamNum: 0, score: 400, goals: 2, assists: 1, saves: 1, shots: 4, demos: 0 }],
  localPlayer: { name: 'Me', primaryId: 'Epic|abc|0', teamNum: 0 },
});
const minutes = (day: Day) => day.entries.find((e) => e.activityId === 'act-freeplay')?.minutes;
const ranked2s = (day: Day) => day.entries.find((e) => e.activityId === 'act-2s');

describe("changing a season's start date", () => {
  it('keeps every day on its date when they are all after the new start: Dec 16 goes from day 8 to day 3', () => {
    const { data, season, day } = setup();
    const dec16 = day('2026-12-16');
    addToDay(dec16, { activityId: 'act-freeplay', measure: 'time', minutes: 40, note: 'air rolls' });
    dec16.note = 'good day';
    applyLiveMatch(data, game(2026, 12, 16));
    expect(dayNumber(season, dec16)).toBe(8);

    const plan = planSeasonStart(season, '2026-12-14');
    expect(plan.moved.every((m) => m.day.entries.length === 0)).toBe(true);
    expect(plan.renumbered.map((r) => [r.day.date, r.from, r.to])).toEqual([['2026-12-16', 8, 3]]);
    expect(plan.end).toBe('2027-03-14');

    expect(changeSeasonStart(data, season.id, '2026-12-14')).toBe(true);
    expect(season.startDate).toBe('2026-12-14');
    expect(season.days[0].date).toBe('2026-12-14');
    expect(season.days).toHaveLength(91); // an active season keeps its length
    expect(season.days[season.days.length - 1].date).toBe('2027-03-14');
    // The same day, with everything on it.
    expect(day('2026-12-16')).toBe(dec16);
    expect(dayNumber(season, dec16)).toBe(3);
    expect(minutes(dec16)).toBe(40);
    expect(dec16.note).toBe('good day');
    expect(data.matches[0]).toMatchObject({ dayId: dec16.id, date: '2026-12-16' });
    // Contiguous, one day per date.
    season.days.forEach((d, i) => expect(dayNumber(season, d)).toBe(i + 1));
  });

  it('moves days before the new start to the same day number, joining what is already there', () => {
    const { data, season, day } = setup();
    const dec9 = day('2026-12-09'); // old day 1
    const dec10 = day('2026-12-10'); // old day 2
    const dec14 = day('2026-12-14'); // old day 6, new day 1
    addToDay(dec9, { activityId: 'act-freeplay', measure: 'time', minutes: 20, note: 'kickoffs' });
    dec9.note = 'first day';
    applyLiveMatch(data, game(2026, 12, 9));
    const routine = createRoutine(data, 'Warm-up', [{ activityId: 'act-freeplay', minutes: 10 }]);
    startRoutineOnDay(dec9, routine);
    addToDay(dec14, { activityId: 'act-freeplay', measure: 'time', minutes: 30, note: 'aerials' });
    dec14.note = 'sixth day';
    applyLiveMatch(data, game(2026, 12, 14));
    addToDay(dec10, { activityId: 'act-freeplay', measure: 'time', minutes: 15 });
    applyLiveMatch(data, game(2026, 12, 10));
    const [m9, m14, m10] = data.matches;

    const plan = planSeasonStart(season, '2026-12-14');
    expect(plan.moved.filter((m) => m.day.entries.length).map((m) => [m.day.date, m.to, m.joins?.date])).toEqual([
      ['2026-12-09', '2026-12-14', '2026-12-14'],
      ['2026-12-10', '2026-12-15', '2026-12-15'],
    ]);

    changeSeasonStart(data, season.id, '2026-12-14');
    // Day 1 now has old day 1 and what was already on Dec 14.
    expect(season.days[0]).toBe(dec14);
    expect(minutes(dec14)).toBe(50);
    expect(entryNotes(dec14.entries.find((e) => e.activityId === 'act-freeplay')!).sort()).toEqual(['aerials', 'kickoffs']);
    expect(ranked2s(dec14)?.amount).toBe(2);
    expect(dec14.note).toBe('sixth day\n\nfirst day');
    expect(dec14.routines).toHaveLength(1);
    expect(m9).toMatchObject({ dayId: dec14.id, date: '2026-12-14', entryId: ranked2s(dec14)!.id });
    expect(m14).toMatchObject({ dayId: dec14.id, date: '2026-12-14' });
    // Old day 2 goes to the new day 2 (Dec 15), which had nothing: what was on it joins Dec 15.
    const dec15 = day('2026-12-15');
    expect(minutes(dec15)).toBe(15);
    expect(m10).toMatchObject({ dayId: dec15.id, date: '2026-12-15', entryId: ranked2s(dec15)!.id });
    // Nothing before the new start is left, and every game is on a day of the season.
    expect(season.days.some((d) => d.date < '2026-12-14')).toBe(false);
    const ids = new Set(season.days.map((d) => d.id));
    expect(data.matches.every((m) => ids.has(m.dayId))).toBe(true);
    expect(season.days).toHaveLength(91);
  });

  it('a day moves as it is (same id) when nothing in the season has its new date', () => {
    // A short season that starts after its old end: every day is before the new start.
    const { data, season, day } = setup('2026-12-01', 3);
    const dec2 = day('2026-12-02');
    addToDay(dec2, { activityId: 'act-freeplay', measure: 'time', minutes: 25 });
    applyLiveMatch(data, game(2026, 12, 2));
    changeSeasonStart(data, season.id, '2026-12-20');
    expect(season.days.map((d) => d.date)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
    expect(season.days[1]).toBe(dec2);
    expect(minutes(dec2)).toBe(25);
    expect(data.matches[0]).toMatchObject({ dayId: dec2.id, date: '2026-12-21' });
  });

  it('an earlier start adds days at the front; empty days past the new end go, days with something stay', () => {
    const { data, season, day } = setup('2026-12-14', 10); // Dec 14 – Dec 23
    const dec22 = day('2026-12-22');
    addToDay(dec22, { activityId: 'act-freeplay', measure: 'time', minutes: 10 });
    const dec16 = day('2026-12-16');
    addToDay(dec16, { activityId: 'act-freeplay', measure: 'time', minutes: 5 });
    changeSeasonStart(data, season.id, '2026-12-09');
    expect(season.days[0].date).toBe('2026-12-09');
    expect(dayNumber(season, dec16)).toBe(8);
    // 10 days would end on Dec 18, but Dec 22 has something on it: the season runs to it.
    expect(season.days[season.days.length - 1]).toBe(dec22);
    expect(season.days).toHaveLength(14);
    expect(minutes(dec22)).toBe(10);
  });

  it('a completed season keeps its last day', () => {
    const { data, season } = setup('2026-09-23', 90);
    closeSeason(data, season.id, '2026-12-21');
    const last = season.days[season.days.length - 1].date;
    changeSeasonStart(data, season.id, '2026-09-28');
    expect(season.days[season.days.length - 1].date).toBe(last);
    expect(season.days).toHaveLength(85);
    changeSeasonStart(data, season.id, '2026-09-20');
    expect(season.days[0].date).toBe('2026-09-20');
    expect(season.days[season.days.length - 1].date).toBe(last);
    expect(season.days).toHaveLength(93);
  });

  it('does nothing for the same date or a date that is not one', () => {
    const { data, season } = setup();
    const before = JSON.stringify(season);
    expect(changeSeasonStart(data, season.id, '2026-12-09')).toBe(false);
    expect(changeSeasonStart(data, season.id, '')).toBe(false);
    expect(changeSeasonStart(data, season.id, '12/14/2026')).toBe(false);
    expect(changeSeasonStart(data, 'nope', '2026-12-14')).toBe(false);
    expect(JSON.stringify(season)).toBe(before);
  });
});

describe("setting a season's end date", () => {
  it('adds days up to the new last day, or removes them from the end', () => {
    const { data, season } = setup('2026-12-14', 91);
    expect(setSeasonEnd(data, season.id, '2027-03-31')).toBe(true);
    expect(season.days).toHaveLength(108);
    expect(season.days[season.days.length - 1].date).toBe('2027-03-31');
    expect(setSeasonEnd(data, season.id, '2027-01-12')).toBe(true);
    expect(season.days).toHaveLength(30);
    season.days.forEach((d, i) => expect(dayNumber(season, d)).toBe(i + 1));
    expect(setSeasonEnd(data, season.id, '2027-01-12')).toBe(false); // already its end
  });

  it('never cuts off a day with something on it, and never ends before the start', () => {
    const { data, season, day } = setup('2026-12-14', 30);
    addToDay(day('2026-12-20'), { activityId: 'act-freeplay', measure: 'time', minutes: 10 });
    expect(lastUsedDate(season)).toBe('2026-12-20');
    expect(setSeasonEnd(data, season.id, '2026-12-19')).toBe(false);
    expect(setSeasonEnd(data, season.id, '2026-12-13')).toBe(false);
    expect(season.days).toHaveLength(30);
    expect(setSeasonEnd(data, season.id, '2026-12-20')).toBe(true);
    expect(season.days).toHaveLength(7);
  });

  it('knows where the last logged day ends up after a new start date', () => {
    const { season, day } = setup('2026-12-09', 91);
    addToDay(day('2026-12-10'), { activityId: 'act-freeplay', measure: 'time', minutes: 10 }); // old day 2
    expect(lastUsedDate(season, planSeasonStart(season, '2026-12-14'))).toBe('2026-12-15');
    addToDay(day('2026-12-18'), { activityId: 'act-freeplay', measure: 'time', minutes: 10 });
    expect(lastUsedDate(season, planSeasonStart(season, '2026-12-14'))).toBe('2026-12-18');
  });
});
