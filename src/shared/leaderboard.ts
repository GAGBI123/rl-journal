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

/** 1.44: what other players see when they open your profile (only while you share it). */
export interface LbProfile {
  picture?: string;
  /** The ranked reward title you show. */
  title?: { level: number; season: number };
  /** Most trained activities, all time. */
  activities: { name: string; minutes: number }[];
  /** Your Rocket League account ids. They only leave the PC as hashes (src/main/leaderboard.ts). */
  accounts?: string[];
}

export interface LbSummary {
  level: number;
  days: LbDay[];
  /** 1.44 (owner's wish): the name of the journal's Profile page, also your name on the leaderboard. */
  name?: string;
  profile?: LbProfile;
}

/** Limits of a shared profile (the app's own pictures are 256 px JPEGs, well under this). */
export const LB_PICTURE_MAX = 150_000;
export const LB_ACTIVITIES = 8;
/** Most connected accounts of one player, and most accounts asked about at once. */
export const LB_ACCOUNTS = 50;
export const LB_ASK = 500;

/** 1.44: an account from your games that belongs to an RL Journal player. */
export interface LbFound {
  account: string;
  /** The player's id for friends: random, stays the same when they change their name. */
  id: string;
  name: string;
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
  /** 1.45: averages a day over the last 7 days and this season. */
  weekMinutes: number;
  weekGames: number;
  seasonMinutes: number;
  seasonGames: number;
}

export type LbTotals = Pick<LbRow, 'hours' | 'games' | 'wins' | 'losses'>;

/** 1.44: a player's profile, as others see it. */
export interface LbPlayer {
  name: string;
  level: number;
  me: boolean;
  /** The day they joined. */
  joined: string;
  season: LbTotals;
  all: LbTotals;
  /** False: this player doesn't share a picture, title and activities. */
  shared: boolean;
  /** Their id for friends; missing while no Rocket League account is connected. */
  tag?: string;
  picture?: string;
  title?: { level: number; season: number };
  activities: { name: string; hours: number }[];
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
  /** 1.44: other players can see your picture, title and most trained activities. */
  share?: boolean;
  /** 1.44: the profile name that's already taken by somebody else, so the leaderboard still shows `name`. */
  nameTaken?: string;
  /** 1.44: one of your Rocket League accounts is already connected to somebody else. */
  accountTaken?: boolean;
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
