// Training timer: shared by the main process (which owns it), the app window and the overlay.
// All times are wall-clock based so a timer keeps counting through app restarts and updates.

export interface TimerStart {
  activityId: string;
  /** e.g. "Training › Freeplay · Flicks" */
  label: string;
  /** Short name shown in the overlay, e.g. "Flicks". */
  activityName: string;
  color?: string;
  seasonId: string;
  dayId: string;
  date: string;
  /** Countdown length; 0 for a stopwatch or a count. */
  durationMs: number;
  note?: string;
  /**
   * 'down' = timer that ends by itself (default), 'up' = stopwatch you stop when you're done,
   * 'count' = an amount to do (routine amount item): no clock, it waits on the overlay until you press done.
   */
  mode?: 'down' | 'up' | 'count';
  /** With mode 'count': how many to do (shown on the overlay, e.g. 50×). */
  amount?: number;
  /** Set up the timer without starting it (auto-next): it waits, "ready", until the user starts it. */
  paused?: boolean;
  /** Set when the timer runs an item of a routine started on that day. */
  routine?: { dayRoutineId: string; itemId: string };
}

export interface TimerState extends TimerStart {
  id: string;
  /** Running since (epoch ms); null while paused. */
  startedAt: number | null;
  /** Time counted before the current run. */
  accumulatedMs: number;
  createdAt: number;
  /** Not started yet (set up by auto-next): shown as "ready" until the user starts it. */
  ready?: boolean;
  /**
   * When a countdown reached 0 (epoch ms). It then stays, at 0:00, until the user presses done to log
   * it (or auto-next logs it and moves on).
   */
  endedAt?: number;
  /** Paused by the app because Rocket League isn't the window in front (1.29): it resumes when the user is back. */
  autoPaused?: boolean;
  /** The user resumed it outside the game: leave it running until they've been back in Rocket League. */
  awayOk?: boolean;
}

/** Rocket League's window: in front, open but behind another window, or not running. */
export type GameFocus = 'front' | 'away' | 'closed';

/** Sent to the app when a timer ends (or is finished early) so it can be logged. */
export interface TimerCompletion {
  timer: TimerState;
  minutes: number;
  early: boolean;
}

export type TimerAction = 'pause' | 'resume' | 'toggle' | 'finish' | 'cancel' | 'add1' | 'add5' | 'add10';
/** Where a timer command came from (written to the log, to tell what works in game). */
export type TimerSource = 'app' | 'overlay' | 'hotkey';

export function elapsedMs(t: TimerState, now = Date.now()) {
  return Math.max(0, t.accumulatedMs + (t.startedAt !== null ? now - t.startedAt : 0));
}

export function remainingMs(t: TimerState, now = Date.now()) {
  return Math.max(0, t.durationMs - elapsedMs(t, now));
}

export function isCountUp(t: Pick<TimerState, 'mode'>) {
  return t.mode === 'up';
}

/** An amount to do (no clock): ends only when the user presses done. */
export function isCount(t: Pick<TimerState, 'mode'> | null | undefined) {
  return t?.mode === 'count';
}

/** 50× · 12.5× */
export function fmtCount(n: number | undefined) {
  return `${+(n ?? 0).toFixed(2)}×`;
}

/** What to show: time left for a timer, time so far for a stopwatch. */
export function displayMs(t: TimerState, now = Date.now()) {
  return isCountUp(t) ? elapsedMs(t, now) : remainingMs(t, now);
}

export function isRunning(t: TimerState) {
  return t.startedAt !== null;
}

/** Set up but not started yet (auto-next moved to it). */
export function isReady(t: TimerState | null | undefined) {
  return !!t?.ready;
}

/** A countdown that reached 0 and waits for done. */
export function isEnded(t: TimerState | null | undefined) {
  return !!t?.endedAt;
}

export function pauseTimer(t: TimerState, now = Date.now()): TimerState {
  if (t.startedAt === null) return t;
  return { ...t, accumulatedMs: elapsedMs(t, now), startedAt: null };
}

export function resumeTimer(t: TimerState, now = Date.now()): TimerState {
  if (t.startedAt !== null) return t;
  const { ready: _ready, autoPaused, ...rest } = t;
  // Resumed by hand while it waited for the game: the user wants it to run outside the game.
  return { ...rest, startedAt: now, ...(autoPaused ? { awayOk: true } : {}) };
}

/** Paused by the app until the user is back in Rocket League. */
export function isAutoPaused(t: TimerState | null | undefined) {
  return !!t?.autoPaused;
}

/**
 * Pause a running timer while Rocket League is behind another window, and resume it when the game is in
 * front again. One the user paused stays paused, and one they resumed outside the game keeps running.
 * With the game closed nothing changes, so timers can be used without it. Returns the same object if
 * nothing changes.
 */
export function followGame(t: TimerState, focus: GameFocus | null, now = Date.now()): TimerState {
  if (isCount(t) || isEnded(t) || isReady(t)) return t;
  if (focus === 'away' && isRunning(t) && !t.awayOk) return { ...pauseTimer(t, now), autoPaused: true };
  if (focus === 'front' && (t.autoPaused || t.awayOk)) {
    const { awayOk: _awayOk, ...rest } = t.autoPaused ? resumeTimer(t, now) : t;
    return rest;
  }
  return t;
}

/** Minutes a countdown logs when it ran to the end (its full length). */
export function fullMinutes(t: TimerState) {
  return Math.round((t.durationMs / 60000) * 100) / 100;
}

/** 5:07 · 12:30 · 1:02:03 */
export function fmtClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Minutes to log for a timer stopped early (whole minutes; under 30 seconds logs nothing). */
export function earlyMinutes(t: TimerState, now = Date.now()) {
  const ms = elapsedMs(t, now);
  if (ms < 30_000) return 0;
  return Math.max(1, Math.round(ms / 60_000));
}

/** Adding time to a countdown: +1, +5 or +10 minutes. */
export const ADD_TIME_ACTIONS = { add1: 1, add5: 5, add10: 10 } as const;
export type AddTimeAction = keyof typeof ADD_TIME_ACTIONS;
export function isAddTime(action: unknown): action is AddTimeAction {
  return typeof action === 'string' && Object.prototype.hasOwnProperty.call(ADD_TIME_ACTIONS, action);
}

/** Most minutes that can be added at once (typed in by the user). */
export const ADD_TIME_MAX_MINUTES = 600;

/** Minutes typed in for "add time": a number above 0, up to 600; "1:30" means 1½ min. null if it isn't valid. */
export function parseAddMinutes(input: unknown): number | null {
  let n: number;
  if (typeof input === 'number') n = input;
  else if (typeof input === 'string') {
    const s = input.trim().replace(',', '.');
    const clock = /^(\d+):([0-5]?\d)$/.exec(s);
    n = clock ? Number(clock[1]) + Number(clock[2]) / 60 : /^\d*\.?\d+$/.test(s) ? Number(s) : NaN;
  } else return null;
  if (!Number.isFinite(n) || n <= 0 || n > ADD_TIME_MAX_MINUTES) return null;
  return n;
}

/**
 * Give a countdown more time. A finished one starts running again for the extra minutes (it then
 * logs its full new length); a running, paused or ready one just gets longer.
 */
export function extendTimer(t: TimerState, ms: number, now = Date.now()): TimerState {
  if (isCountUp(t) || isCount(t) || ms <= 0) return t;
  if (isEnded(t)) {
    const { endedAt: _endedAt, ...rest } = t;
    return { ...rest, durationMs: t.durationMs + ms, accumulatedMs: t.durationMs, startedAt: now };
  }
  return { ...t, durationMs: t.durationMs + ms };
}
