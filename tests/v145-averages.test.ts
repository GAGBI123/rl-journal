// 1.45: averages a day on the leaderboard: the last 7 days and the season.
import { describe, expect, it } from 'vitest';
import { dayAverages } from '../server/worker';
import { currentSeason, seasonCalendar } from '../src/shared/rlSeasons';
import { online, pc, rows } from './leaderboardOnline';

const d = (date: string, minutes: number, games = 0) => ({ date, minutes, games, wins: 0, losses: 0 });

describe('averages a day', () => {
  it('counts the last 7 days, today too, and empty days as 0', () => {
    const a = dayAverages([d('2026-12-20', 70, 7), d('2026-12-26', 140, 4)], { minutes: 0, games: 0 }, '2026-12-26');
    expect(a).toEqual({ weekMinutes: 30, weekGames: 1.6, seasonMinutes: 0, seasonGames: 0 });
    // Already the 27th where the player lives: the 20th is 8 days ago there.
    expect(dayAverages([d('2026-12-20', 70), d('2026-12-27', 140)], { minutes: 0, games: 0 }, '2026-12-26').weekMinutes).toBe(20);
    expect(dayAverages([], { minutes: 0, games: 0 }, '2026-12-26').weekMinutes).toBe(0);
  });

  it("divides the season's total by its days so far", () => {
    const season = (start: string) => dayAverages([], { minutes: 700, games: 35, start }, '2026-12-26');
    expect(season('2026-12-07')).toMatchObject({ seasonMinutes: 35, seasonGames: 1.8 });
    expect(season('2026-12-25').seasonMinutes).toBe(350);
    expect(season('2026-12-26').seasonMinutes).toBe(700);
  });

  it('comes with the board, only for the days that count', async () => {
    const o = online();
    const sam = pc(o);
    await sam.lb.join('Sam');
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    await sam.lb.update({ level: 7, days: [d('2020-01-01', 900, 90), d(day(8), 700, 70), d(day(6), 70, 7), d(day(0), 70, 7)] });
    const other = pc(o, '100002');
    await other.lb.join('Other');
    const [r] = (await rows(other.lb)).filter((x) => x.name === 'Sam');
    expect(r).toMatchObject({ weekMinutes: 20, weekGames: 2 });
    const start = currentSeason(seasonCalendar(), day(0))!.start;
    const n = Math.round((Date.parse(day(0)) - Date.parse(start)) / 86_400_000) + 1;
    if (start <= day(8)) expect(r).toMatchObject({ seasonMinutes: Math.round(840 / n), seasonGames: Math.round(840 / n) / 10 });
    expect(Object.keys(r).sort()).toEqual(['games', 'hours', 'level', 'losses', 'me', 'name', 'seasonGames', 'seasonMinutes', 'weekGames', 'weekMinutes', 'wins']);
    // The season tab has the same averages.
    expect((await rows(other.lb, 'season')).find((x) => x.name === 'Sam')).toMatchObject({ weekMinutes: r.weekMinutes, seasonMinutes: r.seasonMinutes });
  });
});
