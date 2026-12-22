// 1.17: Ranks. Every season starts at a rank (3 below where the last season ended) and you climb by
// training: a 7-day average of training minutes, or one big day of training + ranked games.
// Everything is worked out from the journal itself, so nothing new is saved in journal.json.
// Only training timed with the timer or stopwatch, and ranked games the app logged from the game,
// count: anything typed in (or ticked off) by hand doesn't.
import type { AppData, Entry, Season } from '../../shared/model';
import { addDays, diffDays } from './dates';
import { isTrainingSection } from './profile';

/** How a rank can be lost during a season. */
export type RankHold =
  /** Can't be lost until the season ends. */
  | { kind: 'locked' }
  /** One rank down when the 7-day average is under `min` minutes a day. */
  | { kind: 'below'; min: number }
  /** One rank down when the 7-day average is under `min` for `days` days in a row. */
  | { kind: 'streak'; min: number; days: number };

export interface RankDef {
  /** 1 (Not Invested) … 9 (Kami!). */
  level: number;
  name: string;
  tagline: string;
  /** Training minutes a day, averaged over 7 days in a row, that reach this rank. */
  avg?: number;
  /** Or one day with at least this much training… */
  dayMinutes?: number;
  /** …and at least this many ranked games. */
  dayGames?: number;
  hold: RankHold;
  /** Emblem colors: light, dark, accent. */
  colors: [string, string, string];
}

export const RANKS: RankDef[] = [
  { level: 1, name: 'Not Invested', tagline: 'Every journey starts somewhere.', hold: { kind: 'locked' }, colors: ['#9aa3b2', '#3a4150', '#c9ced8'] },
  { level: 2, name: 'Casual', tagline: 'The ball is rolling.', avg: 15, dayMinutes: 60, dayGames: 10, hold: { kind: 'locked' }, colors: ['#e7a774', '#8a4b22', '#ffd9b8'] },
  { level: 3, name: 'Rookie Trainer', tagline: 'Cones out. Training has begun.', avg: 25, dayMinutes: 75, dayGames: 12, hold: { kind: 'locked' }, colors: ['#eef2f7', '#7d8899', '#ff8a3d'] },
  { level: 4, name: 'Enthusiast', tagline: 'You actually love this.', avg: 30, dayMinutes: 80, dayGames: 12, hold: { kind: 'locked' }, colors: ['#5ee08f', '#13723d', '#eafff1'] },
  { level: 5, name: 'Passionate', tagline: 'Fired up, every single day.', avg: 60, dayMinutes: 85, dayGames: 15, hold: { kind: 'below', min: 55 }, colors: ['#ffa94d', '#c62d1f', '#fff1c1'] },
  { level: 6, name: 'Grinder', tagline: 'The hours keep stacking.', avg: 75, dayMinutes: 90, dayGames: 16, hold: { kind: 'below', min: 70 }, colors: ['#6fb4ff', '#1b46b0', '#e3f1ff'] },
  { level: 7, name: 'Possessed', tagline: 'Something has taken over.', avg: 90, dayMinutes: 120, dayGames: 17, hold: { kind: 'below', min: 85 }, colors: ['#c084fc', '#3f1786', '#ff4d7e'] },
  { level: 8, name: 'Ascended', tagline: 'Beyond the ceiling.', avg: 100, dayMinutes: 120, dayGames: 20, hold: { kind: 'streak', min: 90, days: 3 }, colors: ['#fff3b8', '#d39200', '#ffffff'] },
  { level: 9, name: 'Kami!', tagline: 'A Rocket League deity.', avg: 120, dayMinutes: 120, dayGames: 22, hold: { kind: 'below', min: 100 }, colors: ['#ff4d4d', '#6e000e', '#ffd75e'] },
];

export const TOP_LEVEL = RANKS.length;
/** Days in the average ("7 days in a row"). */
export const AVG_DAYS = 7;
/** Days at a new rank before it can be lost. */
export const SAFE_DAYS = 7;
/** Ranks taken off when a new season starts. */
export const SEASON_RESET = 3;

export function rankDef(level: number): RankDef {
  return RANKS[Math.min(TOP_LEVEL, Math.max(1, Math.round(level) || 1)) - 1];
}

export interface DayTotals {
  /** Minutes timed with the timer or stopwatch in the Training section (and sections inside it). */
  minutes: number;
  /** Ranked games (Ranked 1s, 2s, 3s, Ranked Hoops, …) the app logged from Rocket League. */
  games: number;
}

export interface RankEvent {
  date: string;
  from: number;
  to: number;
  /** 'avg' = reached with the 7-day average, 'day' = with one big day, 'drop' = the average fell too low. */
  how: 'avg' | 'day' | 'drop';
}

export interface SeasonRank {
  seasonId: string;
  /** Rank at the start of the season. */
  start: number;
  /** Rank now, or when the season ended. */
  level: number;
  /** Highest rank of the season. */
  peak: number;
  /** Date the current rank was reached (the season's start date if it never changed). */
  since: string;
  /** Rank changes, oldest first. */
  events: RankEvent[];
  /** Last date worked out (the current day for a season that's still going). Unset before the season starts. */
  lastDate?: string;
  /** 7-day average (minutes a day) up to lastDate; unset during the season's first 6 days. */
  avg?: number;
  /** Training and ranked games of lastDate. */
  today: DayTotals;
  /** Days in a row the average has been under the hold line (Ascended). */
  lowDays: number;
  /** The season is over: closed, or a newer season has started. */
  over: boolean;
  /** First date the 7-day average counts (the season's 7th day). */
  avgFrom: string;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

type Kind = 'training' | 'ranked';

function activityKinds(data: AppData): Map<string, Kind> {
  const out = new Map<string, Kind>();
  for (const a of data.activities) {
    if (a.key?.startsWith('ranked-')) out.set(a.id, 'ranked');
    else if (isTrainingSection(data, a.sectionId)) out.set(a.id, 'training');
  }
  return out;
}

/**
 * The minutes of a time entry that a timer or stopwatch logged (routine items run with their timer
 * included). Typed-in time, routine items ticked off by hand and entries from before 1.10 (which
 * don't say how they were logged) don't count.
 */
export function timedMinutes(e: Entry): number {
  if (e.measure !== 'time' || !e.sessions) return 0;
  const timed = e.sessions.reduce((t, s) => t + (s.by === 'timer' || s.by === 'stopwatch' ? num(s.value) : 0), 0);
  return Math.min(timed, num(e.minutes));
}

/** Games per entry that came from tracked matches (logged by the app, not typed in). */
function trackedGames(data: AppData): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of data.matches) out.set(m.entryId, (out.get(m.entryId) ?? 0) + 1);
  return out;
}

/** Timed training minutes and app-logged ranked games per date of one season. */
export function seasonTotals(data: AppData, season: Season, kinds = activityKinds(data), tracked = trackedGames(data)): Map<string, DayTotals> {
  const out = new Map<string, DayTotals>();
  for (const d of season.days) {
    let minutes = 0;
    let games = 0;
    for (const e of d.entries) {
      const k = kinds.get(e.activityId);
      if (k === 'training') minutes += timedMinutes(e);
      else if (k === 'ranked' && e.measure === 'amount') games += Math.min(num(e.amount), tracked.get(e.id) ?? 0);
    }
    const t = out.get(d.date);
    if (t) {
      t.minutes += minutes;
      t.games += games;
    } else out.set(d.date, { minutes, games });
  }
  return out;
}

export function reachesByAvg(r: RankDef, avg: number | undefined) {
  return r.avg !== undefined && avg !== undefined && avg >= r.avg;
}

export function reachesByDay(r: RankDef, t: DayTotals) {
  return r.dayMinutes !== undefined && t.minutes >= r.dayMinutes && t.games >= (r.dayGames ?? 0);
}

/** Seasons in the order they happened. */
function seasonOrder(data: AppData): Season[] {
  return [...data.seasons].sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : a.number - b.number));
}

/**
 * Every season's rank, oldest season first. `today` is the current day's date: it can still give a
 * rank up, but a rank is only lost on days that are over.
 */
export function seasonRanks(data: AppData, today: string): SeasonRank[] {
  const kinds = activityKinds(data);
  const tracked = trackedGames(data);
  const seasons = seasonOrder(data);
  const out: SeasonRank[] = [];
  const zero: DayTotals = { minutes: 0, games: 0 };
  let carry = 1;
  seasons.forEach((season, i) => {
    const start = i === 0 ? 1 : Math.max(1, carry - SEASON_RESET);
    const next = seasons[i + 1];
    const nextStart = next && next.startDate > season.startDate ? next.startDate : undefined;
    const closed = season.status === 'closed';
    const over = closed || (nextStart !== undefined && nextStart <= today);

    let end = today;
    if (closed) {
      const last = season.days[season.days.length - 1]?.date ?? addDays(season.startDate, -1);
      if (last < end) end = last;
    }
    if (nextStart && addDays(nextStart, -1) < end) end = addDays(nextStart, -1);

    const totals = seasonTotals(data, season, kinds, tracked);
    const events: RankEvent[] = [];
    let level = start;
    let peak = start;
    let since = season.startDate;
    let lowDays = 0;
    let avg: number | undefined;
    let lastDate: string | undefined;
    let dayTotals = zero;
    const recent: number[] = [];
    let sum = 0;

    const count = diffDays(season.startDate, end);
    for (let n = 0; n <= count; n++) {
      const date = addDays(season.startDate, n);
      const t = totals.get(date) ?? zero;
      recent.push(t.minutes);
      sum += t.minutes;
      if (recent.length > AVG_DAYS) sum -= recent.shift()!;
      avg = recent.length === AVG_DAYS ? sum / AVG_DAYS : undefined;

      // Losing a rank: only on days that are over, and only after a full week at the rank.
      const finished = closed || date < today;
      if (finished && avg !== undefined && diffDays(since, date) >= SAFE_DAYS) {
        const hold = rankDef(level).hold;
        let drop = false;
        if (hold.kind === 'below') drop = avg < hold.min;
        else if (hold.kind === 'streak') {
          lowDays = avg < hold.min ? lowDays + 1 : 0;
          drop = lowDays >= hold.days;
        }
        if (drop) {
          events.push({ date, from: level, to: level - 1, how: 'drop' });
          level -= 1;
          since = date;
          lowDays = 0;
        }
      }

      // Climbing: straight to the highest rank this day reaches.
      for (let r = TOP_LEVEL; r > level; r--) {
        const def = rankDef(r);
        const byAvg = reachesByAvg(def, avg);
        if (byAvg || reachesByDay(def, t)) {
          events.push({ date, from: level, to: r, how: byAvg ? 'avg' : 'day' });
          level = r;
          peak = Math.max(peak, r);
          since = date;
          lowDays = 0;
          break;
        }
      }
      lastDate = date;
      dayTotals = t;
    }

    carry = level;
    out.push({
      seasonId: season.id,
      start,
      level,
      peak,
      since,
      events,
      lastDate,
      avg,
      today: dayTotals,
      lowDays,
      over,
      avgFrom: addDays(season.startDate, AVG_DAYS - 1),
    });
  });
  return out;
}

export interface RankNow {
  /** The rank to show. */
  level: number;
  /** The season it belongs to (none before the first season starts). */
  season?: Season;
  rank?: SeasonRank;
  /** The season is still going, so the rank can still change. */
  live: boolean;
  /** Rank the next season starts at. */
  nextStart: number;
  /** Every season's result, oldest first. */
  all: SeasonRank[];
}

/** The rank right now: the season that's going on (else the last one that started). */
export function rankNow(data: AppData, today: string): RankNow {
  const all = seasonRanks(data, today);
  const byId = new Map(all.map((r) => [r.seasonId, r]));
  const started = seasonOrder(data).filter((s) => s.startDate <= today);
  const going = [...started].reverse().find((s) => s.status === 'active' && !byId.get(s.id)?.over);
  const season = going ?? started[started.length - 1];
  const rank = season ? byId.get(season.id) : undefined;
  const level = rank?.level ?? 1;
  return { level, season, rank, live: !!going, nextStart: Math.max(1, level - SEASON_RESET), all };
}

/** 59.9 → "59 min": rounded down, so it never shows a number that isn't reached yet. */
export function fmtAvg(avg: number) {
  return `${Math.floor(avg)} min`;
}

/** How to reach a rank, in words. */
export function reachText(r: RankDef): string {
  if (r.avg === undefined) return 'Where every player starts.';
  return `${r.avg} min of timed training a day on average over 7 days, or one day with ${r.dayMinutes} min of timed training and ${r.dayGames} ranked games.`;
}

/** How a rank can be lost, in words. */
export function holdText(r: RankDef): string {
  const below = rankDef(r.level - 1).name;
  switch (r.hold.kind) {
    case 'locked':
      return r.level === 1 ? 'The lowest rank.' : "Can't be lost until the season ends.";
    case 'below':
      return `Drops to ${below} if your 7-day average falls under ${r.hold.min} min a day.`;
    case 'streak':
      return `Drops to ${below} if your 7-day average stays under ${r.hold.min} min a day for more than ${r.hold.days - 1} days in a row.`;
  }
}
