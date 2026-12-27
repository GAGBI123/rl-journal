// Owns the training timer: start / pause / resume / finish / cancel, saved to disk so it survives
// restarts and updates. The app window and the overlay only display it and send commands.
import { app } from 'electron';
import { promises as fs, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  ADD_TIME_ACTIONS,
  earlyMinutes,
  extendTimer,
  fullMinutes,
  isAddTime,
  isCount,
  isCountUp,
  isEnded,
  isReady,
  isRunning,
  logsBeforeNext,
  parseAddMinutes,
  pauseTimer,
  remainingMs,
  resumeTimer,
  type TimerAction,
  type TimerCompletion,
  type TimerSource,
  type TimerStart,
  type TimerState,
} from '../shared/timer';
import { log } from './log';

export interface TimerEvents {
  onState: (t: TimerState | null) => void;
  onComplete: (c: TimerCompletion) => void;
}

const file = () => path.join(app.getPath('userData'), 'timer.json');

export class TimerService {
  private timer: TimerState | null = null;
  private endTimeout: NodeJS.Timeout | null = null;

  constructor(private events: TimerEvents) {}

  /** Restore a timer from the last run (it kept counting while the app was closed). */
  restore() {
    try {
      const t = JSON.parse(readFileSync(file(), 'utf8')) as TimerState;
      if (t && typeof t.durationMs === 'number' && t.activityId) {
        // Left by the friend's app (same data folder), which has its own name for "paused while out of the game".
        const theirs = t as TimerState & { autoPaused?: boolean; awayOk?: boolean };
        if (theirs.autoPaused && !isRunning(t)) t.pausedBy = 'away';
        delete theirs.autoPaused;
        delete theirs.awayOk;
        this.timer = t;
        log('timer restored', { activity: t.activityName, running: isRunning(t) });
        this.schedule();
      }
    } catch {
      /* no saved timer */
    }
  }

  get() {
    return this.timer;
  }

  start(input: TimerStart): TimerState {
    const now = Date.now();
    // A finished countdown still waiting for done, or Free Play being tracked, is logged first, so starting
    // another never loses it.
    const waiting = this.timer;
    if (waiting && logsBeforeNext(waiting)) {
      const minutes = isEnded(waiting) ? fullMinutes(waiting) : earlyMinutes(waiting, now);
      log('timer logged before a new one', { activity: waiting.activityName });
      this.timer = null;
      if (minutes > 0) this.events.onComplete({ timer: waiting, minutes, early: !isEnded(waiting) });
    }
    const { paused, elapsedMs, ...rest } = input;
    const ready = !!paused && input.mode !== 'count';
    this.timer = {
      ...rest,
      durationMs: input.mode === 'up' || input.mode === 'count' ? 0 : Math.max(1000, Math.round(input.durationMs)),
      id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      startedAt: ready ? null : now,
      accumulatedMs: input.mode === 'up' ? Math.max(0, Math.round(elapsedMs ?? 0)) : 0,
      createdAt: now,
      ...(ready ? { ready: true } : {}),
    };
    log('timer started', {
      activity: input.activityName,
      mode: input.mode ?? 'down',
      ...(input.mode === 'count' ? { amount: input.amount } : { minutes: Math.round(input.durationMs / 60000) }),
      ...(ready ? { ready: true } : {}),
    });
    this.changed();
    return this.timer;
  }

  /** Add a typed-in number of minutes to a countdown (also a finished one: it runs again). */
  addMinutes(minutes: unknown, source: TimerSource = 'app'): TimerState | null {
    const t = this.timer;
    const m = parseAddMinutes(minutes);
    if (!t || m === null || isCount(t) || isCountUp(t)) return t;
    log('timer add', { minutes: m, source });
    this.timer = extendTimer(t, Math.round(m * 60_000), Date.now());
    this.changed();
    return this.timer;
  }

  control(action: TimerAction, source: TimerSource = 'app'): TimerState | null {
    const t = this.timer;
    if (!t) {
      log('timer command without a timer', { action, source });
      return null;
    }
    const now = Date.now();
    if (action !== 'cancel') log('timer', action, { source, running: isRunning(t) });
    // More time for a countdown (also after it finished: it runs again for the extra minutes).
    if (isAddTime(action)) {
      if (isCount(t) || isCountUp(t)) return t;
      this.timer = extendTimer(t, ADD_TIME_ACTIONS[action] * 60_000, now);
      this.changed();
      return this.timer;
    }
    // The pause key / ▶ on a finished countdown adds 5 minutes (handy in game).
    if (isEnded(t) && !isCount(t) && action === 'toggle') return this.control('add5', source);
    // A count has no clock and a finished countdown has nothing left: pausing does nothing, done logs it.
    if ((isCount(t) || isEnded(t)) && (action === 'pause' || action === 'resume' || action === 'toggle')) return t;
    switch (action) {
      case 'pause':
        this.timer = pauseTimer(t, now);
        break;
      case 'resume':
        this.timer = resumeTimer(t, now);
        break;
      case 'toggle':
        this.timer = isRunning(t) ? pauseTimer(t, now) : resumeTimer(t, now);
        break;
      case 'finish': {
        if (isCount(t) || isEnded(t)) {
          // A count ticks its item off; a finished countdown logs its full length.
          this.timer = null;
          this.changed();
          this.events.onComplete({ timer: t, minutes: isCount(t) ? 0 : fullMinutes(t), early: false });
          return null;
        }
        // Not started yet: there's nothing to log (cancel takes it away).
        if (isReady(t)) return t;
        // Stop now and log the time done so far (a routine moves on, also with nothing to log yet).
        const minutes = earlyMinutes(t, now);
        this.timer = null;
        this.changed();
        if (minutes > 0 || t.routine) this.events.onComplete({ timer: t, minutes, early: true });
        return null;
      }
      case 'cancel':
        log('timer cancelled', { source });
        this.timer = null;
        break;
    }
    // Paused or resumed by hand: it no longer waits for the game to come back.
    if (this.timer?.pausedBy) {
      const { pausedBy: _pausedBy, ...rest } = this.timer;
      this.timer = rest;
    }
    this.changed();
    return this.timer;
  }

  /** Rocket League went out of focus (at `at`): pause from then on, until it's back in front. */
  pauseAway(at: number) {
    const t = this.timer;
    if (!t || !isRunning(t) || isCount(t) || isEnded(t)) return;
    const when = Math.min(Date.now(), Math.max(at, t.startedAt ?? at));
    this.timer = { ...pauseTimer(t, when), pausedBy: 'away' };
    log('timer paused', { source: 'away' });
    this.changed();
  }

  /**
   * Just started from outside the game: with Rocket League open behind another window, the clock waits until
   * the game is in front. Resuming it by hand runs it anyway.
   */
  async waitForGame(inBackground: () => Promise<boolean>) {
    const t = this.timer;
    if (!t || t.startedAt === null || isCount(t)) return;
    const startedAt = t.startedAt;
    if (!(await inBackground())) return;
    // Paused, resumed, finished or replaced meanwhile: the user has decided.
    if (this.timer?.id !== t.id || this.timer.startedAt !== startedAt) return;
    log('timer waits for Rocket League');
    this.pauseAway(startedAt);
  }

  /** Back in Rocket League: a timer paused for being away goes on. */
  resumeAway() {
    const t = this.timer;
    if (!t || t.pausedBy !== 'away' || isRunning(t)) return;
    this.timer = resumeTimer(t);
    log('timer resumed', { source: 'away' });
    this.changed();
  }

  private changed() {
    this.schedule();
    this.events.onState(this.timer);
    void this.persist();
  }

  /** Quitting: a stopwatch that follows Free Play can't see it any more, so it doesn't run on meanwhile. */
  pauseForQuit() {
    const t = this.timer;
    if (!t?.follows || !isRunning(t)) return;
    this.timer = pauseTimer(t);
    try {
      writeFileSync(file(), JSON.stringify(this.timer), 'utf8');
    } catch (err) {
      log('timer save failed', String(err));
    }
  }

  private async persist() {
    try {
      if (this.timer) await fs.writeFile(file(), JSON.stringify(this.timer), 'utf8');
      else await fs.unlink(file()).catch(() => undefined);
    } catch (err) {
      log('timer save failed', String(err));
    }
  }

  /** Fire exactly when the remaining time runs out (re-armed on every change). */
  private schedule() {
    if (this.endTimeout) clearTimeout(this.endTimeout);
    this.endTimeout = null;
    const t = this.timer;
    if (!t || !isRunning(t) || isCountUp(t) || isCount(t) || isEnded(t)) return; // a stopwatch or a count only ends when you stop it
    const left = remainingMs(t);
    if (left <= 0) return this.end();
    // Timers can drift over long waits; re-check at most every minute.
    this.endTimeout = setTimeout(() => this.schedule(), Math.min(left + 50, 60_000));
  }

  /**
   * The countdown reached 0: it stays (at 0:00) until the user presses done, which logs it. The app
   * plays the sound, and with auto-next it logs it right away and moves on to the next item.
   */
  private end() {
    const t = this.timer;
    if (!t || t.startedAt === null) return;
    // When it actually ran out (the app may have been closed then).
    const endedAt = t.startedAt + Math.max(0, t.durationMs - t.accumulatedMs);
    this.timer = { ...t, startedAt: null, accumulatedMs: t.durationMs, endedAt };
    log('timer finished', { activity: t.activityName });
    this.changed();
  }
}
