// 1.21: rank ups, drops, a new season and progress toward the next rank go to the notifications, each once.
import { describe, expect, it } from 'vitest';
import { addToDay, createDefaultData, createSeason, newEntry, normalizeData } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { progressStep, rankNotes, rankNow } from '../src/renderer/lib/ranks';
import { notify } from '../src/renderer/lib/sync';
import type { AppData, RankNotifyState, Season } from '../src/shared/model';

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

/** What was told so far, for `season` at `level`. */
const told = (season: Season, level: number, more: Partial<RankNotifyState> = {}): RankNotifyState => ({ seasonId: season.id, level, avgStep: 0, dayStep: 0, date: day(1), ...more });

describe('progress steps', () => {
  it('are 25, 50, 75 and 90 %', () => {
    expect([0, 0.24, 0.25, 0.49, 0.5, 0.74, 0.75, 0.89, 0.9, 0.99, 1].map(progressStep)).toEqual([0, 0, 25, 25, 50, 50, 75, 75, 90, 90, 90]);
  });
});

describe('rank notifications', () => {
  it('the first time, says nothing at 0% and remembers where you are', () => {
    const { data, season } = setup();
    const { state, notes } = rankNotes(rankNow(data, day(1)), undefined);
    expect(notes).toEqual([]);
    expect(state).toEqual({ seasonId: season.id, level: 1, avgStep: 0, dayStep: 0, date: day(1) });
  });

  it('tells a new step of the average once', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 8); // 8 of 15 min a day: 53%
    const now = rankNow(data, day(3));
    const first = rankNotes(now, told(season, 1, { date: day(3) }));
    expect(first.notes).toHaveLength(1);
    expect(first.notes[0].title).toBe('50% of the way to Casual');
    expect(first.notes[0].body).toContain('3-day average is 8 of 15 min');
    expect(first.state.avgStep).toBe(50);
    // Nothing new: nothing told.
    expect(rankNotes(now, first.state).notes).toEqual([]);
  });

  it("doesn't tell an average step again after the average fell and came back", () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 8);
    const { state, notes } = rankNotes(rankNow(data, day(3)), told(season, 1, { avgStep: 75, date: day(3) }));
    expect(notes).toEqual([]);
    expect(state.avgStep).toBe(75);
  });

  it('1.23: never tells one big day steps (one big day is hidden)', () => {
    const { data, season } = setup();
    train(season, day(2), 30); // 30 of 60 min…
    games(data, season, day(2), 6); // …and 6 of 10 games: 50% of one big day
    const now = rankNow(data, day(2));
    expect(rankNotes(now, undefined).notes).toEqual([]);
    const { state, notes } = rankNotes(now, told(season, 1, { date: day(1) }));
    expect(notes).toEqual([]);
    expect(state.dayStep).toBe(0);
  });

  it('tells a rank up, with how far along the next rank already is', () => {
    const { data, season } = setup();
    // 7-day average 70: Passionate, and 70 toward Warrior's 75 from Passionate's 60 (1.24: with its ranked games already there; 1.28: 8 a day).
    for (let n = 1; n <= 7; n++) {
      train(season, day(n), 70);
      games(data, season, day(n), 8);
    }
    // Journeyman (rank 5 since 1.25) came on day 3 with the 3-day average.
    const { state, notes } = rankNotes(rankNow(data, day(7)), told(season, 5, { date: day(6) }));
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe('Ranked up to Passionate!');
    expect(notes[0].body).toContain('Next up: Warrior.');
    expect(notes[0].body).toContain('66% of the way there');
    expect(state.level).toBe(6);
  });

  it('tells a drop and a new season', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 15); // Casual
    const now = rankNow(data, day(3));
    expect(now.level).toBe(2);
    expect(rankNotes(now, told(season, 3)).notes[0].title).toBe('You dropped to Casual');
    expect(rankNotes(now, { level: 5, avgStep: 0, dayStep: 0, seasonId: 'older-season' }).notes[0].title).toBe('New season: you start as Casual');
  });

  it('notifications open the Ranks page and keep their kind', () => {
    const data = createDefaultData();
    const n = notify(data, { kind: 'rank', page: 'ranks', title: 'Ranked up to Casual!', body: '' });
    expect(data.notifications[0]).toBe(n);
    expect(n.read).toBe(false);
    expect(n.page).toBe('ranks');
  });

  it('what was told survives saving and a broken value is dropped', () => {
    const data = createDefaultData();
    data.settings.rankNotify = { seasonId: 's', level: 4, avgStep: 50, dayStep: 25, date: '2026-03-02' };
    expect(normalizeData(JSON.parse(JSON.stringify(data))).settings.rankNotify).toEqual(data.settings.rankNotify);
    const broken = JSON.parse(JSON.stringify(data));
    broken.settings.rankNotify = 'oops';
    expect(normalizeData(broken).settings.rankNotify).toBeUndefined();
  });
});
