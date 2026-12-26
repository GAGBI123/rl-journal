// 1.43 (owner's wish): the shared leaderboard. Optional: nothing is sent until the player joins with Discord.
// Only this summary leaves the PC: a name, the rank, and per day the timed training minutes, ranked games, wins
// and losses. The online part is server/worker.ts, in the owner's Cloudflare account.

/** The online part (server/, a Cloudflare Worker). Empty = the leaderboard doesn't show in the app at all. */
export const LEADERBOARD = { url: 'https://rl-journal-leaderboard.skullend.workers.dev' };

export const leaderboardOn = () => !!LEADERBOARD.url;

/** Where Discord's sign-in comes back to on this PC. */
export const LB_PORT = 47823;

export interface LbDay {
  date: string;
  minutes: number;
  games: number;
  wins: number;
  losses: number;
}

export interface LbSummary {
  level: number;
  days: LbDay[];
}

export interface LbRow {
  name: string;
  level: number;
  /** Whole hours of timed training. */
  hours: number;
  games: number;
  wins: number;
  losses: number;
  me: boolean;
}

export interface LbStatus {
  /** 'needsName': signed in, but not on the board yet (the name was taken). */
  state: 'out' | 'signingIn' | 'needsName' | 'joined';
  name?: string;
  /** When the scores last reached the leaderboard. */
  lastSent?: string;
  /** Something is still waiting to be sent (it's tried again by itself). */
  waiting?: boolean;
  error?: string;
}

export type LbBoard = { rows: LbRow[] } | { error: string };

/** How a day was last sent, to see whether it changed. */
export const dayKey = (d: LbDay) => [d.minutes, d.games, d.wins, d.losses].join(',');
const EMPTY = '0,0,0,0';

/**
 * The days that differ from what was sent before. A day that was sent but is gone from the journal goes out as
 * zeros, except when the journal is empty (a new PC or a fresh install must never wipe the scores).
 */
export function changedDays(days: LbDay[], sent: Record<string, string>): LbDay[] {
  const out = days.filter((d) => (sent[d.date] ?? EMPTY) !== dayKey(d));
  if (!days.length) return out;
  const have = new Set(days.map((d) => d.date));
  for (const [date, key] of Object.entries(sent)) if (!have.has(date) && key !== EMPTY) out.push({ date, minutes: 0, games: 0, wins: 0, losses: 0 });
  return out;
}
