// 1.17: Ranks. Every season starts at a rank (3 below where the last season ended) and you climb by
// training: an average of training minutes over the last days, or one big day of training + ranked
// games. Everything is worked out from the journal itself, so nothing new is saved in journal.json.
// Only training timed with the timer or stopwatch, and ranked games the app logged from the game,
// count: anything typed in (or ticked off) by hand doesn't.
// 1.18: the first ranks use a 3-day average; Possessed and Ascended are judged on the last 2 days and
// Kami! on the last day (and are only safe that long after you reach them).
// 1.22: a rank won with one big day is only safe for 1 day: from the end of the next day it drops one rank
// when the average is under its keep line (the first ranks, which can't be lost otherwise: one check that
// day, against the average that reaches them). Early in a season the days it has so far make the average.
// 1.23 (owner's wish): the one big day way still works, but it's hidden: the app only ever shows the
// average (reachText, holdText, the next-rank bar, the notifications and the Ranks page say nothing about it).
// 1.24 (owner's wish): from Warrior up, climbing with the average also needs an average of ranked games a
// day over the same 7 days (Warrior 5, Possessed 10, Ascended 15, Kami! 20). Keeping a rank doesn't.
// 1.25 (owner's wish): a new rank, Journeyman, between Enthusiast and Passionate: 40 min a day on a 3-day
// average (or one big day of 80 min + 13 ranked games).
// 1.26 (owner's wish): Journeyman can be lost: one rank down when the 3-day average falls under 35 min a day
// (safe for the first 3 days). Only Casual … Enthusiast can't be lost in a season now.
// 1.26 (owner's wish): Possessed, Ascended and Kami! are `secret`: their rules still work exactly the same,
// but the app never says what they are (GODS_TEXT instead: rank list, next-rank card and bar, notifications).
// 1.28 (owner's wish): Passionate also needs a ranked games average (3 a day), Warrior 8 (was 5) and Possessed
// 12 (was 10). The one big day way is switched off "for now" (`BIG_DAY.on`): its numbers and code stay, so it
// can be switched back on.
// 1.34 (owner's wish): progress toward the next rank starts at 0 % at what the rank you hold needs (Passionate 60 →
// Warrior 75 min: only those 15 min are the bar), so every rank up starts a new bar.
// 1.37 (owner's wish): Possessed 105 min (was 90), Ascended 125 (was 100), Kami! 145 (was 120); keeping them is
// unchanged. The bar toward each of the three shows from 50 % (only the bar and its %, never the averages).
// 1.38 (owner's wish): from Passionate up a rank also drops when the 7-day ranked games average falls more than 2 a day
// under what reaches it (`hold.games`), and Possessed / Ascended / Kami! are kept with 95 / 110 / 120 min (1.38.2;
// were 85 / 90 / 100, and 99 / 113 / 121 in 1.38.1). Journeyman, Passionate and Warrior are only safe for 2
// days after you reach them (`hold.safe`; was 3 / 7 / 7), still judged on the same 3- and 7-day averages.
import type { AppData, AppNotification, Entry, RankNotifyState, Season } from '../../shared/model';
import { addDays, diffDays } from './dates';
import { isTrainingSection } from './profile';

/** How a rank can be lost during a season. */
export type RankHold =
  /** Can't be lost until the season ends. */
  | { kind: 'locked' }
  /**
   * One rank down when the average of the last `days` days is under `min` minutes a day. A rank
   * you just reached is safe for `safe` days (1.38), or `days` days when that isn't set.
   */
  | {
      kind: 'below';
      min: number;
      days: number;
      /** 1.38: also one rank down when the average of ranked games over the last `avgDays` (7) days is under this. */
      games?: number;
      safe?: number;
    };

export interface RankDef {
  /** 1 (Not Invested) … 10 (Kami!). */
  level: number;
  name: string;
  tagline: string;
  /** Training minutes a day, averaged over the last `avgDays` days in a row, that reach this rank. */
  avg?: number;
  avgDays?: number;
  /** 1.24: …and at least this many ranked games a day, averaged over the same `avgDays` days (1.28: from Passionate up). */
  avgGames?: number;
  /** Or one day with at least this much training… (only while `BIG_DAY.on`; off since 1.28) */
  dayMinutes?: number;
  /** …and at least this many ranked games. */
  dayGames?: number;
  hold: RankHold;
  /** 1.26: the app doesn't say how to reach or keep this rank (it shows GODS_TEXT instead). */
  secret?: boolean;
  /** 1.35: a secret rank whose bar (only the bar and its %) appears once you're this far along (0–1). */
  barFrom?: number;
  /** 1.39 (owner's wish): a secret rank that shows what keeps it, with bars, to the player who holds it (Kami!). */
  showHold?: boolean;
  /** Emblem colors: light, dark, accent. */
  colors: [string, string, string];
}

export const RANKS: RankDef[] = [
  { level: 1, name: 'Not Invested', tagline: 'Every journey starts somewhere.', hold: { kind: 'locked' }, colors: ['#9aa3b2', '#3a4150', '#c9ced8'] },
  { level: 2, name: 'Casual', tagline: 'The ball is rolling.', avg: 15, avgDays: 3, dayMinutes: 60, dayGames: 10, hold: { kind: 'locked' }, colors: ['#e7a774', '#8a4b22', '#ffd9b8'] },
  { level: 3, name: 'Rookie Trainer', tagline: 'Cones out. Training has begun.', avg: 25, avgDays: 3, dayMinutes: 75, dayGames: 12, hold: { kind: 'locked' }, colors: ['#eef2f7', '#7d8899', '#ff8a3d'] },
  { level: 4, name: 'Enthusiast', tagline: 'You actually love this.', avg: 30, avgDays: 3, dayMinutes: 80, dayGames: 12, hold: { kind: 'locked' }, colors: ['#5fd4ff', '#0a5e9c', '#e6f8ff'] },
  { level: 5, name: 'Journeyman', tagline: 'On the road to greatness.', avg: 40, avgDays: 3, dayMinutes: 80, dayGames: 13, hold: { kind: 'below', min: 35, days: 3, safe: 2 }, colors: ['#b9f2ff', '#2f7fb5', '#ffffff'] },
  { level: 6, name: 'Passionate', tagline: 'Fired up, every single day.', avg: 60, avgDays: 7, avgGames: 3, dayMinutes: 85, dayGames: 15, hold: { kind: 'below', min: 55, days: 7, safe: 2, games: 1 }, colors: ['#ffa94d', '#c62d1f', '#fff1c1'] },
  { level: 7, name: 'Warrior', tagline: 'The hours keep stacking.', avg: 75, avgDays: 7, avgGames: 8, dayMinutes: 90, dayGames: 16, hold: { kind: 'below', min: 70, days: 7, safe: 2, games: 6 }, colors: ['#8fd8ff', '#1f5fae', '#eef9ff'] },
  { level: 8, name: 'Possessed', tagline: 'Something has taken over.', avg: 105, avgDays: 7, avgGames: 12, dayMinutes: 120, dayGames: 17, hold: { kind: 'below', min: 95, days: 2, games: 10 }, secret: true, barFrom: 0.5, colors: ['#ff2a3d', '#1a0207', '#ffb3b3'] },
  { level: 9, name: 'Ascended', tagline: 'Beyond the ceiling.', avg: 125, avgDays: 7, avgGames: 15, dayMinutes: 120, dayGames: 20, hold: { kind: 'below', min: 110, days: 2, games: 13 }, secret: true, barFrom: 0.5, colors: ['#fff3b8', '#d39200', '#ffffff'] },
  { level: 10, name: 'Kami!', tagline: 'A Rocket League deity.', avg: 145, avgDays: 7, avgGames: 20, dayMinutes: 120, dayGames: 22, hold: { kind: 'below', min: 120, days: 1, games: 18 }, secret: true, showHold: true, barFrom: 0.5, colors: ['#ff4d4d', '#6e000e', '#ffd75e'] },
];

export const TOP_LEVEL = RANKS.length;
/** The most days any average looks back. */
export const MAX_AVG_DAYS = 7;
/** Ranks taken off when a new season starts. */
export const SEASON_RESET = 3;

export function rankDef(level: number): RankDef {
  return RANKS[Math.min(TOP_LEVEL, Math.max(1, Math.round(level) || 1)) - 1];
}

/** Days a rank you just reached can't be lost (0 for ranks that can't be lost at all). */
export function safeDays(r: RankDef) {
  return r.hold.kind === 'below' ? (r.hold.safe ?? r.hold.days) : 0;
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
  /** 'avg' = reached with the average, 'day' = with one big day, 'drop' = the average fell too low. */
  how: 'avg' | 'day' | 'drop';
  /** 1.38: a drop only because of the ranked games average (else the training average fell too low). */
  by?: 'games';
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
  /** Training minutes of the last (up to 7) days up to lastDate, oldest first. */
  recent: number[];
  /** 1.24: ranked games of the same days, oldest first. */
  recentGames: number[];
  /** Training and ranked games of lastDate. */
  today: DayTotals;
  /** The season is over: closed, or a newer season has started. */
  over: boolean;
  /**
   * 1.22: the rank you hold was won with one big day, so it's only safe for 1 day (Casual … Enthusiast:
   * until their one check at the end of the next day).
   */
  oneDay: boolean;
}

/** Average of the last `n` numbers, or undefined when there aren't that many yet. */
function lastAvg(list: number[], n: number): number | undefined {
  if (n < 1 || list.length < n) return undefined;
  let sum = 0;
  for (let i = list.length - n; i < list.length; i++) sum += list[i];
  return sum / n;
}

/** A season's average over its last `days` days up to lastDate (undefined until the season has that many days). */
export function rankAvg(r: SeasonRank, days: number): number | undefined {
  return lastAvg(r.recent, days);
}

/** 1.24: a season's average of ranked games a day over its last `days` days (undefined until it has that many days). */
export function rankGamesAvg(r: SeasonRank, days: number): number | undefined {
  return lastAvg(r.recentGames, days);
}

/** 1.24: whether these averages reach a rank (training minutes, and ranked games from Warrior up). */
function reachesByAvg(def: RankDef, minutes: number | undefined, games: number | undefined) {
  if (def.avg === undefined || minutes === undefined || minutes < def.avg) return false;
  return def.avgGames === undefined || (games !== undefined && games >= def.avgGames);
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

/**
 * 1.28 (owner's wish): whether the one big day way to climb is on. Switched off "for now": then a rank can only
 * be reached with the average. Set `on` back to true to bring it back (the tests for it do that).
 */
export const BIG_DAY = { on: false };

export function reachesByDay(r: RankDef, t: DayTotals) {
  return BIG_DAY.on && r.dayMinutes !== undefined && t.minutes >= r.dayMinutes && t.games >= (r.dayGames ?? 0);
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
    let lastDate: string | undefined;
    let dayTotals = zero;
    const recent: number[] = [];
    const recentGames: number[] = [];
    // How the rank you hold was reached ('checked': a first rank won with one big day that passed its check).
    let how: 'start' | RankEvent['how'] | 'checked' = 'start';

    const count = diffDays(season.startDate, end);
    for (let n = 0; n <= count; n++) {
      const date = addDays(season.startDate, n);
      const t = totals.get(date) ?? zero;
      recent.push(t.minutes);
      if (recent.length > MAX_AVG_DAYS) recent.shift();
      recentGames.push(t.games);
      if (recentGames.length > MAX_AVG_DAYS) recentGames.shift();

      // Losing a rank: only on days that are over, judged on the days after you reached it.
      if (closed || date < today) {
        const def = rankDef(level);
        const line = checkLine(def, how === 'day', diffDays(since, date));
        if (line) {
          const avg = lastAvg(recent, how === 'day' ? Math.min(line.days, recent.length) : line.days);
          const lowTraining = avg !== undefined && avg < line.min;
          // 1.38: the ranked games average too (not for a rank won with one big day, which never needed one).
          const gamesMin = how === 'day' ? undefined : holdGames(def);
          const gamesAvg = lastAvg(recentGames, def.avgDays ?? MAX_AVG_DAYS);
          const lowGames = gamesMin !== undefined && gamesAvg !== undefined && gamesAvg < gamesMin;
          if (lowTraining || lowGames) {
            events.push({ date, from: level, to: level - 1, how: 'drop', ...(lowTraining ? {} : { by: 'games' as const }) });
            level -= 1;
            since = date;
            how = 'drop';
          } else if (def.hold.kind === 'locked') how = 'checked';
        }
      }

      // Climbing: straight to the highest rank this day reaches (also on a day you dropped: a rank
      // can be won back the same day).
      for (let r = TOP_LEVEL; r > level; r--) {
        const def = rankDef(r);
        const byAvg = !!def.avgDays && reachesByAvg(def, lastAvg(recent, def.avgDays), lastAvg(recentGames, def.avgDays));
        if (byAvg || reachesByDay(def, t)) {
          how = byAvg ? 'avg' : 'day';
          events.push({ date, from: level, to: r, how });
          level = r;
          peak = Math.max(peak, r);
          since = date;
          break;
        }
      }
      lastDate = date;
      dayTotals = t;
    }

    carry = level;
    out.push({ seasonId: season.id, start, level, peak, since, events, lastDate, recent, recentGames, today: dayTotals, over, oneDay: how === 'day' });
  });
  return out;
}

/**
 * The line a rank is judged against on a day that's over, `days` days after you reached it, or undefined
 * when it's safe that day. A rank is safe for its first days (`safeDays()`); 1.22: one won with
 * one big day (`oneDay`) only for 1 day. The first ranks can't be lost, but won with one big day they're
 * checked once, the next day, against the average that reaches them.
 */
function checkLine(def: RankDef, oneDay: boolean, days: number): { days: number; min: number } | undefined {
  if (def.hold.kind === 'below') return days >= (oneDay ? 1 : safeDays(def)) ? { days: def.hold.days, min: def.hold.min } : undefined;
  if (oneDay && days >= 1 && def.avg !== undefined && def.avgDays) return { days: def.avgDays, min: def.avg };
  return undefined;
}

/**
 * 1.22: the average your rank is judged on and the line it must stay at (undefined for a rank that can't
 * be lost). A rank won with one big day early in a season is judged on the days the season has so far.
 */
export function rankCheck(r: SeasonRank): { days: number; min: number; avg?: number } | undefined {
  const line = checkLine(rankDef(r.level), r.oneDay, Infinity);
  if (!line) return undefined;
  const days = r.oneDay ? Math.max(1, Math.min(line.days, r.recent.length)) : line.days;
  return { days, min: line.min, avg: lastAvg(r.recent, days) };
}

/** 1.38: the ranked games a day a rank needs to be kept (undefined when it needs none). */
function holdGames(def: RankDef): number | undefined {
  return def.hold.kind === 'below' ? def.hold.games : undefined;
}

/** 1.38: the ranked games average your rank is judged on and the line it must stay at (undefined when it needs none). */
export function rankGamesCheck(r: SeasonRank): { days: number; min: number; avg?: number } | undefined {
  const def = rankDef(r.level);
  const min = r.oneDay ? undefined : holdGames(def);
  if (min === undefined) return undefined;
  const days = def.avgDays ?? MAX_AVG_DAYS;
  return { days, min, avg: rankGamesAvg(r, days) };
}

export interface KeepProgress {
  def: RankDef;
  /** 0-1: how much of what keeps the rank is there: the lower of training and ranked games. */
  share: number;
  training: { days: number; min: number; avg: number };
  games?: { days: number; min: number; avg: number };
}

/** 1.39: what keeps the rank you hold, for a rank with `showHold` (Kami!) while the season is going. */
export function keepProgress(now: RankNow): KeepProgress | undefined {
  const def = rankDef(now.level);
  if (!def.showHold || !now.live || !now.rank) return undefined;
  const check = rankCheck(now.rank);
  if (!check) return undefined;
  const training = { days: check.days, min: check.min, avg: check.avg ?? 0 };
  const g = rankGamesCheck(now.rank);
  const games = g?.avg !== undefined ? { days: g.days, min: g.min, avg: g.avg } : undefined;
  const share = Math.min(1, training.avg / training.min, games ? games.avg / games.min : 1);
  return { def, share, training, games };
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

/**
 * 1.23.1: whether `level` was last reached with one big day this season (the rank-up screen then starts
 * with "Hard work pays off! Keep showing up!").
 */
export function wonWithBigDay(now: RankNow, level: number): boolean {
  const up = [...(now.rank?.events ?? [])].reverse().find((e) => e.to === level && e.how !== 'drop');
  return up?.how === 'day';
}

/** 1.20: how close you are to the next rank (for the bar on the day page). */
export interface NextRankProgress {
  next: RankDef;
  /** 0–1: how far from the rank you hold to the next one (1.34) the average is (1.23: one big day is hidden). */
  share: number;
  avgDays: number;
  /** The average over `avgDays` days (unset until the season has that many days). */
  avg?: number;
  /** 1.24: the ranked games average over `avgDays` days, when the next rank needs one (else unset). */
  games?: number;
}

/** 1.34: 0–1, how far `value` is on the way from `from` (what the rank you hold needs) to `to` (the next one). */
export function climbShare(value: number | undefined, from: number | undefined, to: number | undefined): number {
  const start = from ?? 0;
  if (value === undefined || !to) return 0;
  if (to <= start) return value >= to ? 1 : 0;
  return Math.min(1, Math.max(0, (value - start) / (to - start)));
}

/** Progress toward the next rank, or undefined at the top rank or when no season is going on. */
export function nextRankProgress(now: RankNow): NextRankProgress | undefined {
  const rank = now.rank;
  if (!now.live || !rank || now.level >= TOP_LEVEL) return undefined;
  const next = rankDef(now.level + 1);
  const avgDays = next.avgDays ?? MAX_AVG_DAYS;
  const avg = rankAvg(rank, avgDays);
  const held = rankDef(now.level);
  const training = climbShare(avg, held.avg, next.avg);
  // 1.24: with a games average too, you're as far along as the one that's further behind.
  const games = next.avgGames !== undefined ? rankGamesAvg(rank, avgDays) : undefined;
  const share = next.avgGames !== undefined ? Math.min(training, climbShare(games, held.avgGames, next.avgGames)) : training;
  return { next, share, avgDays, avg, games };
}

/**
 * 1.35 (owner's wish): the % for the bar toward a secret rank, or undefined while it stays hidden. 1.37:
 * Possessed, Ascended and Kami! all show it from 50 % (`barFrom`), and hide it again below. The averages themselves are never shown.
 */
export function secretBarPct(p: NextRankProgress | undefined): number | undefined {
  if (!p?.next.secret || p.next.barFrom === undefined || p.share < p.next.barFrom - 1e-9) return undefined;
  return Math.floor(p.share * 100 + 1e-9);
}

/** 1.21: the progress steps toward the next rank that get a notification. */
export const PROGRESS_STEPS = [25, 50, 75, 90];

/** The highest step reached with this share (0 below the first step). */
export function progressStep(share: number): number {
  const pct = Math.floor(share * 100 + 1e-9);
  let step = 0;
  for (const s of PROGRESS_STEPS) if (pct >= s) step = s;
  return step;
}

export type RankNote = Pick<AppNotification, 'title' | 'body'>;

/**
 * 1.21: what to tell the player about their rank in the notifications, since what they were last told
 * (`before`). A rank up, a drop, a new season, or a new progress step of the average toward the next
 * rank, once per climb (1.23: one big day is hidden, so it has no steps). Returns what to remember next time.
 * The first time (nothing remembered yet) only says how far along you already are.
 */
export function rankNotes(now: RankNow, before: RankNotifyState | undefined): { state: RankNotifyState; notes: RankNote[] } {
  const p = nextRankProgress(now);
  const date = now.rank?.lastDate;
  // 1.26: no progress steps toward a secret rank (they'd give its numbers away).
  const avgStep = p && !p.next.secret ? progressStep(p.share) : 0;
  // 1.23: one big day is hidden, so its steps are never told (dayStep stays 0, kept for older files).
  const state: RankNotifyState = { seasonId: now.season?.id, level: now.level, avgStep, dayStep: 0, date };
  const notes: RankNote[] = [];
  const def = rankDef(now.level);
  const prev = before && typeof before === 'object' && typeof before.level === 'number' ? before : undefined;

  const progress = (): RankNote | undefined => {
    if (!p) return undefined;
    const { next } = p;
    return {
      title: `${avgStep}% of the way to ${next.name}`,
      body:
        `Your ${p.avgDays}-day average is ${Math.floor(p.avg ?? 0)} of ${next.avg} min of timed training` +
        (next.avgGames !== undefined ? ` and ${fmtGames(p.games ?? 0)} of ${next.avgGames} ranked games a day.` : ' a day.'),
    };
  };
  const add = (n: RankNote | undefined) => n && notes.push(n);

  if (!prev) {
    if (avgStep) add(progress());
  } else if (prev.seasonId !== state.seasonId) {
    if (now.live) add({ title: `New season: you start as ${def.name}`, body: 'Train to climb back up.' });
  } else if (now.level > prev.level) {
    const ahead = p?.next.secret
      ? ` ${GODS_TEXT}`
      : p && p.share >= 0.25
        ? ` You're already ${Math.floor(p.share * 100)}% of the way there.`
        : ' Keep training to climb higher.';
    // 1.22: a rank won with one big day is only safe for 1 day (1.23: said without naming the big day).
    const oneDay = now.rank?.oneDay && now.level > 1 ? 'Keep training tomorrow to hold on to it. ' : '';
    add({ title: `Ranked up to ${def.name}!`, body: oneDay + (p ? `Next up: ${p.next.name}.${ahead}` : 'The highest rank there is. Now hold on to it.') });
  } else if (now.level < prev.level) {
    const games = now.rank?.events.at(-1)?.by === 'games';
    add({ title: `You dropped to ${def.name}`, body: `${games ? 'Play more ranked games' : 'Train a little more'} to climb back to ${rankDef(now.level + 1).name}.` });
  } else {
    // Same rank: only steps higher than what was already told.
    const toldAvg = num(prev.avgStep);
    state.avgStep = Math.max(avgStep, toldAvg);
    if (avgStep > toldAvg) add(progress());
  }
  return { state, notes };
}

/** 59.9 → "59 min": rounded down, so it never shows a number that isn't reached yet. */
export function fmtAvg(avg: number) {
  return `${Math.floor(avg)} min`;
}

/** 1.24: a games average, 4.97 → "4.9": one decimal, rounded down (never more than is reached). */
export function fmtGames(games: number) {
  return String(Math.floor(Math.max(0, games) * 10 + 1e-9) / 10);
}

/** "your 7-day average", "your average over the last 2 days", "your training on the last day". */
export function avgName(days: number) {
  if (days === 1) return 'your timed training that day';
  if (days === 2) return 'your average over the last 2 days';
  return `your ${days}-day average`;
}

/** 1.26 (owner's wish): what the app says instead of the rules of a secret rank (Possessed, Ascended, Kami!). */
export const GODS_TEXT = 'If you want to enter the domain of the gods, you should figure out how to do so yourself!';

/** 1.26: what the app says about keeping a secret rank you hold. */
export const GODS_HOLD_TEXT = 'The gods keep their rules to themselves. Keep training to stay among them.';

/** How to reach a rank, in words (1.23: only the average; one big day is hidden; 1.24: ranked games from Warrior up). */
export function reachText(r: RankDef): string {
  if (r.secret) return GODS_TEXT;
  if (r.avg === undefined) return 'Where every player starts.';
  if (r.avgGames !== undefined) return `${r.avg} min of timed training and ${r.avgGames} ranked games a day on average over ${r.avgDays} days in a row.`;
  return `${r.avg} min of timed training a day on average over ${r.avgDays} days in a row.`;
}

/** How a rank can be lost, in words (1.23: nothing about one big day, which is hidden). */
export function holdText(r: RankDef): string {
  if (r.secret) return GODS_HOLD_TEXT;
  const below = rankDef(r.level - 1).name;
  if (r.hold.kind === 'locked') return r.level === 1 ? 'The lowest rank.' : "Can't be lost until the season ends.";
  const { min, days, games } = r.hold;
  const kept = safeDays(r);
  const safe = `Safe for ${kept === 1 ? 'the first day' : `the first ${kept} days`} after you reach it.`;
  if (days === 1) return `Drops to ${below} after any day with less than ${min} min of timed training. ${safe}`;
  return `Drops to ${below} if ${avgName(days)} falls under ${min} min${games !== undefined ? ` or ${games} ranked ${games === 1 ? 'game' : 'games'}` : ''} a day. ${safe}`;
}
