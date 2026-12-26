// 1.43: what the leaderboard gets from the journal, and the order of the board.
import type { AppData } from '../../shared/model';
import { LB_ACTIVITIES, type LbDay, type LbProfile, type LbRow, type LbSummary } from '../../shared/leaderboard';
import { trainingHours } from './profile';
import { realId } from './friends';
import { shownTitle, titleState } from './titles';
import { rankNow, seasonTotals } from './ranks';

/** Your rank and the totals of every day with timed training or tracked ranked games (the same ones the ranks count). */
export function leaderboardSummary(data: AppData, today: string): LbSummary {
  const ranked = new Set(data.activities.filter((a) => a.key?.startsWith('ranked-')).map((a) => a.id));
  const results = new Map<string, { wins: number; losses: number }>();
  for (const m of data.matches) {
    if (m.result === 'unknown') continue;
    const r = results.get(m.entryId) ?? { wins: 0, losses: 0 };
    r[m.result === 'win' ? 'wins' : 'losses'] += 1;
    results.set(m.entryId, r);
  }
  const days = new Map<string, LbDay>();
  for (const s of data.seasons) {
    const add = (date: string) => {
      const d = days.get(date) ?? { date, minutes: 0, games: 0, wins: 0, losses: 0 };
      days.set(date, d);
      return d;
    };
    for (const [date, t] of seasonTotals(data, s)) {
      const d = add(date);
      d.minutes += t.minutes;
      d.games += t.games;
    }
    for (const day of s.days) {
      for (const e of day.entries) {
        const r = ranked.has(e.activityId) ? results.get(e.id) : undefined;
        if (!r) continue;
        const d = add(day.date);
        d.wins += r.wins;
        d.losses += r.losses;
      }
    }
  }
  const out: LbDay[] = [];
  for (const d of days.values()) {
    d.minutes = Math.round(d.minutes);
    d.games = Math.round(d.games);
    d.wins = Math.min(d.wins, d.games);
    d.losses = Math.min(d.losses, d.games - d.wins);
    if (d.minutes || d.games) out.push(d);
  }
  out.sort((a, b) => (a.date < b.date ? -1 : 1));
  const name = data.profile?.name?.trim();
  return { level: rankNow(data, today).level, days: out, ...(name ? { name } : {}), profile: leaderboardProfile(data, today) };
}

/** 1.44: what others see on your profile. Sent only while you share it. */
export function leaderboardProfile(data: AppData, today: string): LbProfile {
  const title = shownTitle(titleState(data, today).titles, data.profile?.title);
  const picture = data.profile?.picture;
  return {
    ...(picture ? { picture } : {}),
    ...(title ? { title: { level: title.level, season: title.season } } : {}),
    accounts: data.accounts.filter((a) => a.liveGame).flatMap((a) => a.primaryIds.filter(realId)),
    activities: trainingHours(data)
      .rows.slice(0, LB_ACTIVITIES)
      .map((r) => ({ name: r.name, minutes: Math.round(r.minutes) })),
  };
}

export type LbSort = 'training' | 'rank' | 'games' | 'winrate';

/** Games with a result needed for a place by win rate, so 1 win out of 1 isn't first. */
export const WINRATE_GAMES = 20;

export function winRate(r: Pick<LbRow, 'wins' | 'losses'>): number | undefined {
  const n = r.wins + r.losses;
  return n ? r.wins / n : undefined;
}

export function sortBoard(rows: LbRow[], by: LbSort): LbRow[] {
  const rate = (r: LbRow) => (r.wins + r.losses >= WINRATE_GAMES ? winRate(r)! : -1);
  const value: Record<LbSort, (r: LbRow) => number> = { training: (r) => r.hours, rank: (r) => r.level, games: (r) => r.games, winrate: rate };
  const v = value[by];
  return [...rows].sort((a, b) => v(b) - v(a) || b.hours - a.hours || b.games - a.games || a.name.localeCompare(b.name));
}
