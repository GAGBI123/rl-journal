// Wires the live game connection and app updates into the store.
import type { AppNotification, LocalPlayer, MainSettings } from '../shared/model';
import { fmtCount, fullMinutes, isCount, isEnded, type TimerCompletion, type TimerStart, type TimerState } from '../shared/timer';
import { applyLiveMatch, notify } from './lib/sync';
import {
  activityById,
  addRoutineTime,
  addToDay,
  completeRoutineItem,
  dayNumber,
  ensureSyncDay,
  findDayRoutine,
  findSeason,
  itemKind,
  fmtItemValue,
  nextRoutineItem,
  routineItemState,
  routineItemStates,
  seasonLabel,
  skipRoutineItem,
} from './lib/journal';
import { leaderboardOn } from '../shared/leaderboard';
import { leaderboardSummary } from './lib/leaderboard';
import { recognize, recognizeMatch } from './lib/recognize';
import { currentDate } from './lib/journal';
import { shortcutLabel } from './lib/shortcut';
import type { AppData } from '../shared/model';
import { moreOfPrevious, skippableTimer, skipRoutineItemNow, startRoutineItemTimer, type RoutineItemRef } from './lib/routineTimer';
import { fmtMinutes } from './lib/format';
import { todayISO } from './lib/dates';
import { playChime } from './lib/sound';
import { flushSave, useStore } from './store';
import { startMaps } from './mapsRuntime';
import { startPad } from './lib/padRuntime';

function announce(n: AppNotification | undefined) {
  if (!n) return;
  const { toast, data } = useStore.getState();
  toast({
    title: n.title,
    body: n.body,
    kind: n.kind === 'error' ? 'error' : n.kind === 'sync' ? 'success' : 'info',
    view: n.page ? { name: n.page } : n.target?.dayId ? { name: 'day', seasonId: n.target.seasonId, dayId: n.target.dayId } : undefined,
  });
  if (data.settings.systemNotifications && (n.kind === 'sync' || n.kind === 'error')) {
    window.rlj.notify({ title: n.title, body: n.body });
  }
}

const samePlayer = (a?: LocalPlayer, b?: LocalPlayer) => !!a && !!b && a.name === b.name && (a.primaryId ?? '') === (b.primaryId ?? '');

let started = false;

export function startSyncRuntime() {
  if (started) return;
  started = true;
  // Before liveReady(): the main process then sends any timer that finished while the app was loading.
  startTimers();
  // "End days yourself": the first time, the current day is today.
  const s0 = useStore.getState().data.settings;
  if (s0.endDayManually && !s0.openDay) useStore.getState().mutate((d) => void (d.settings.openDay = todayISO()));

  window.rlj.onLiveStatus((s) => {
    useStore.setState({ liveStatus: s });
    // Remember who plays on this PC, so "Game connected · <account>" works before the next match.
    if (s.state === 'connected' && s.player) {
      const { data, mutate } = useStore.getState();
      if (!samePlayer(data.settings.lastLocalPlayer, s.player)) {
        mutate((d) => {
          d.settings.lastLocalPlayer = { name: s.player!.name, primaryId: s.player!.primaryId };
        });
      }
    }
  });
  window.rlj.onLivePlayers((p) => useStore.setState({ livePlayers: p }));
  // The install set up before the app remembered it: keep it, so its Stats API stays on after game updates.
  window.rlj.onStatsApiFound(({ installDir, webPort }) => {
    useStore.getState().mutate((d) => {
      if (!d.settings.rlInstallDir) d.settings.rlInstallDir = installDir;
      if (webPort) d.settings.liveGamePort = webPort;
    });
  });
  // A Rocket League update turned the Stats API off and the main process turned it back on.
  window.rlj.onStatsApiReenabled(({ rlRunning }) => {
    let note: AppNotification | undefined;
    useStore.getState().mutate((d) => {
      note = notify(d, {
        kind: rlRunning ? 'error' : 'info',
        title: rlRunning ? 'Restart Rocket League to log games' : 'Stats API turned back on',
        body: rlRunning
          ? "A Rocket League update turned off the game's Stats API, so games weren't logged. RL Journal NewPath turned it back on: restart Rocket League and your games are logged again."
          : "A Rocket League update turned off the game's Stats API. RL Journal NewPath turned it back on, so your next games are logged.",
      });
    });
    announce(note);
  });
  window.rlj.onLiveMatch((m) => {
    let note: AppNotification | undefined;
    let logged: string | undefined;
    useStore.getState().mutate((d) => {
      const out = applyLiveMatch(d, m);
      note = out.notification;
      if (out.logged) logged = d.matches[d.matches.length - 1].id;
    });
    announce(note);
    if (logged) void recognizeMatch(logged).then(announce);
  });

  // Push settings that the main process needs, now and whenever they change.
  let lastKey = '';
  const pushSettings = () => {
    const s = useStore.getState().data.settings;
    const main: MainSettings = {
      closeToTray: s.closeToTray,
      startWithWindows: s.startWithWindows,
      autoUpdate: s.autoUpdate,
      updateChecks: s.updateChecks,
      timerOverlay: s.timerOverlay,
      overlayPosition: s.overlayPosition,
      overlayScale: s.overlayScale,
      timerHotkey: s.timerHotkey,
      timerFinishHotkey: s.timerFinishHotkey,
      overlayHotkey: s.overlayHotkey,
      timerSkipHotkey: s.timerSkipHotkey,
      timerPauseAway: s.timerPauseAway,
      statsApiDir: s.liveGameEnabled ? s.rlInstallDir ?? '' : '',
      statsApiFind: s.liveGameEnabled && !s.rlInstallDir,
      statsApiUsed: !!s.lastLocalPlayer,
      maps: {
        dir: s.mapsDir,
        installDir: s.mapsInstallDir || s.rlInstallDir || '',
        hotkey: s.mapHotkey,
        restoreOnExit: s.mapRestoreOnExit,
        sort: s.mapSort,
        favorites: s.mapFavorites,
        images: s.mapImages,
      },
    };
    const key = JSON.stringify([s.liveGameEnabled, s.liveGamePort, main]);
    if (key === lastKey) return;
    lastKey = key;
    window.rlj.liveConfigure({ enabled: s.liveGameEnabled, port: s.liveGamePort }).then((st) => useStore.setState({ liveStatus: st }));
    window.rlj.applySettings(main);
  };
  pushSettings();
  useStore.subscribe(pushSettings);
  window.rlj.liveReady().then((st) => useStore.setState({ liveStatus: st }));

  startUpdates();
  startMaps();
  startLeaderboard();
}

/** 1.43: sends the player's summary 15 s after the journal last changed and every half hour, once they've joined. */
function startLeaderboard() {
  if (!leaderboardOn()) return;
  const joined = () => useStore.getState().leaderboard.state === 'joined';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const push = () => {
    if (!joined()) return;
    const { data } = useStore.getState();
    void window.rlj.leaderboardUpdate(leaderboardSummary(data, currentDate(data.settings, todayISO())));
  };
  const soon = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(push, ms);
  };
  useStore.subscribe((s, prev) => {
    // Players who connected since the last time: at the start (or when you connect) and once a day.
    if (s.leaderboard.share && !prev.leaderboard.share) void recognize();
    if (!joined()) return;
    if (prev.leaderboard.state !== 'joined') soon(0);
    else if (s.data !== prev.data) soon(15_000);
  });
  setInterval(push, 30 * 60_000);
  setInterval(() => void recognize(), 24 * 3600_000);
  window.rlj.onLeaderboardStatus((leaderboard) => useStore.setState({ leaderboard }));
  void window.rlj.leaderboardGet().then((leaderboard) => leaderboard && useStore.setState({ leaderboard }));
}

/** Log a finished timer to the day it was started on. */
/** Timers already logged (by id), so a completion delivered twice never adds its time twice. */
const loggedTimers = new Set<string>();

export function logTimer(c: TimerCompletion) {
  const { mutate, toast, data } = useStore.getState();
  if (loggedTimers.has(c.timer.id)) return;
  loggedTimers.add(c.timer.id);
  let where = '';
  let target: { seasonId: string; dayId: string } | null = null;
  let next: RoutineItemRef | null = null;
  let nextLabel = '';
  let routineDone = '';
  let alreadyDone = false;
  /** Minutes the routine item still needs: stopped before its time was up, so it isn't done yet. */
  let toGo = 0;
  let after: TimerStart['after'];
  const count = isCount(c.timer);
  // A countdown that ran to 0 already played the sound when it ended.
  const ended = isEnded(c.timer);
  const advancing = autoAdvancing.delete(c.timer.id);
  mutate((d) => {
    const t = c.timer;
    let season = findSeason(d, t.seasonId);
    let day = season?.days.find((x) => x.id === t.dayId);
    if (!season || !day) {
      // The day was deleted meanwhile: use that date in an active season instead.
      const hit = ensureSyncDay(d, t.date);
      season = hit?.season;
      day = hit?.day;
    }
    if (!season || !day || !activityById(d, t.activityId)) return;
    // A routine item: tick it off (that also logs the time) and line up the next one.
    const dr = t.routine ? findDayRoutine(day, t.routine.dayRoutineId) : undefined;
    const item = dr?.items.find((i) => i.id === t.routine!.itemId);
    // completeRoutineItem logs the time (or, for a count, what's left of the amount) itself; if the
    // item is already done (e.g. logged meanwhile outside the routine), a timer's time is logged as a
    // plain entry instead. Never both.
    const by = t.mode === 'up' ? 'stopwatch' : count ? 'routine' : 'timer';
    let completed = false;
    if (!count && c.minutes <= 0) {
      // Stopped right after it started: nothing to log, the routine goes on without it for now.
      if (dr && item && !t.extra) skipRoutineItem(day, dr.id, item.id);
    } else if (t.extra && dr && item) completed = addRoutineTime(day, dr.id, item.id, c.minutes, t.note, by);
    else completed = !!dr && !!item && completeRoutineItem(day, dr.id, item.id, count ? undefined : c.minutes, t.note, by);
    if (!completed && (count || c.minutes > 0)) {
      // A count whose item was ticked off meanwhile (or removed) has nothing more to log.
      if (count) alreadyDone = true;
      else addToDay(day, { activityId: t.activityId, measure: 'time', minutes: c.minutes, note: t.note }, d.settings.splitAccounts, { by });
    }
    if (dr && item) {
      const st = routineItemState(day, item.id);
      toGo = st.remaining;
      const n = nextRoutineItem(day, dr);
      if (!n) {
        if (completed) routineDone = dr.name;
      } else if (dr.autoNext && n.id !== item.id) {
        // (The last one left, stopped early, isn't set up again by itself.)
        if (st.done && !count) after = { itemId: item.id, name: t.activityName };
        // Auto-next moves on to the next item and sets it up, not started: the user starts it when
        // they begin. An amount goes on the overlay with a done button.
        const name = activityById(d, n.activityId)?.name ?? 'next item';
        const kind = itemKind(n);
        const left = routineItemState(day, n.id).remaining;
        next = { seasonId: season.id, dayId: day.id, dayRoutineId: dr.id, itemId: n.id };
        nextLabel =
          kind === 'amount'
            ? `${fmtItemValue(n, left)} ${name}, on the overlay: press ✓ when done`
            : `${name} (${kind === 'stopwatch' ? 'stopwatch' : fmtMinutes(left)}) is ready: press ▶ to start`;
      }
    }
    where = `${seasonLabel(season)}, Day ${dayNumber(season, day)}`;
    target = { seasonId: season.id, dayId: day.id };
  });
  const tgt = target as { seasonId: string; dayId: string } | null;
  const what = c.timer.mode === 'up' ? 'Stopwatch stopped' : c.early ? 'Timer stopped' : 'Timer done';
  const title = count
    ? alreadyDone
      ? `${c.timer.activityName} was already ticked off`
      : `Done: ${fmtCount(c.timer.amount)} ${c.timer.activityName} logged`
    : c.minutes > 0
      ? `${what}: ${fmtMinutes(c.minutes)} ${c.timer.activityName} logged`
      : `${c.timer.activityName}: less than a minute, nothing logged`;
  if (!tgt) {
    toast({ kind: 'error', title: 'Timer finished but not logged', body: 'Its day or activity no longer exists, and no active season covers that date.' });
    return;
  }
  const left = toGo > 0 && !count ? `${fmtMinutes(Math.max(1, toGo))} to go, so it isn’t done yet${next ? ' and comes back at the end' : ''}. ` : '';
  const body = routineDone
    ? `Routine “${routineDone}” complete. Added to ${where}.`
    : next
      ? `${left}Next up: ${nextLabel}.`
      : left
        ? `${left}Continue it from the day.`
      : alreadyDone
        ? 'Nothing more was logged.'
        : `Added to ${where}.`;
  toast({ kind: left || c.minutes <= 0 ? (count ? 'success' : 'info') : 'success', title, body, view: { name: 'day', seasonId: tgt.seasonId, dayId: tgt.dayId } });
  if (data.settings.timerSound && !ended) playChime();
  // Logging a finished timer by pressing done needs no notification (it came when the time ran out).
  if (data.settings.systemNotifications && (!ended || advancing)) window.rlj.notify({ title, body, timer: true });
  const nextRef = next as RoutineItemRef | null;
  if (nextRef) void startRoutineItemTimer(nextRef, false, true, { after });
}

/** Finished timers that auto-next logs right away (so they get the usual notification). */
const autoAdvancing = new Set<string>();
/** Finished timers already handled (sound, auto-next), by id. */
const endedSeen = new Set<string>();

/**
 * Does a finished routine timer move on by itself? Only with auto-next on and another item of the
 * routine still to do; otherwise (no routine, the last item, auto-next off) it waits at 0:00 for done.
 */
export function advancesOnEnd(data: AppData, t: TimerState): boolean {
  if (!t.routine) return false;
  const day = findSeason(data, t.seasonId)?.days.find((x) => x.id === t.dayId);
  const dr = day ? findDayRoutine(day, t.routine.dayRoutineId) : undefined;
  if (!day || !dr?.autoNext) return false;
  const states = routineItemStates(day);
  return dr.items.some((i) => i.id !== t.routine!.itemId && !states.get(i.id)?.done);
}

/** A countdown reached 0: play the sound, then log it and move on (auto-next) or say it waits for done. */
export function timerEnded(t: TimerState) {
  if (endedSeen.has(t.id)) return;
  endedSeen.add(t.id);
  const { data, toast } = useStore.getState();
  // It may have ended while the app was closed: no sound or notification for that.
  const fresh = Date.now() - (t.endedAt ?? 0) < 60_000;
  if (fresh && data.settings.timerSound) playChime();
  if (advancesOnEnd(data, t)) {
    autoAdvancing.add(t.id);
    void window.rlj.timerControl('finish');
    return;
  }
  const key = data.settings.timerFinishHotkey;
  const title = `Time’s up: ${fmtMinutes(fullMinutes(t))} ${t.activityName}`;
  const body = `Press ✓ on the overlay${key ? ` (or ${shortcutLabel(key)})` : ''} or Done in the app to log it.`;
  toast({ kind: 'success', title, body, view: { name: 'day', seasonId: t.seasonId, dayId: t.dayId } });
  if (fresh && data.settings.systemNotifications) window.rlj.notify({ title, body, timer: true });
}

function onTimerState(t: TimerState | null) {
  useStore.setState({ timer: t });
  if (t && isEnded(t)) timerEnded(t);
}

function startTimers() {
  window.rlj.timerGet().then(onTimerState);
  window.rlj.onTimerState(onTimerState);
  void window.rlj.overlayClose().then((overlayClosed) => useStore.setState({ overlayClosed }));
  window.rlj.onOverlayClosed((overlayClosed) => useStore.setState({ overlayClosed }));
  window.rlj.onTimerComplete((c) => logTimer(c));
  watchCountTimer();
  watchSkippable();
  startPad();
  // Skip pressed on the overlay.
  window.rlj.onRoutineSkip(() => {
    const ref = skippableTimer(useStore.getState().timer);
    if (ref) void skipRoutineItemNow(ref);
  });
  // "+5" pressed while the next training of a routine waits.
  window.rlj.onRoutineMore(() => void moreOfPrevious());
}

/** Tells the overlay whether the running routine item can be skipped (something else in the routine is still to do). */
function watchSkippable() {
  let last: boolean | null = null;
  const check = () => {
    const on = !!skippableTimer(useStore.getState().timer);
    if (on === last) return;
    last = on;
    window.rlj.setOverlaySkippable(on);
  };
  check();
  return useStore.subscribe(check);
}

/**
 * An amount waiting on the overlay whose item was ticked off another way (a different amount logged
 * with the pen, enough logged by hand, the routine removed) comes off the overlay.
 */
export function watchCountTimer() {
  let dropped = '';
  const check = () => {
    const { timer, data } = useStore.getState();
    if (!timer || !isCount(timer) || !timer.routine || dropped === timer.id) return;
    const day = findSeason(data, timer.seasonId)?.days.find((x) => x.id === timer.dayId);
    const dr = day ? findDayRoutine(day, timer.routine.dayRoutineId) : undefined;
    const item = dr?.items.find((i) => i.id === timer.routine!.itemId);
    if (day && item && !routineItemState(day, item.id).done) return;
    dropped = timer.id;
    void window.rlj.timerControl('cancel');
  };
  return useStore.subscribe(check);
}

function startUpdates() {
  let announced = '';
  window.rlj.updateStatus().then((u) => useStore.setState({ update: u }));
  window.rlj.onUpdateStatus((u) => {
    useStore.setState({ update: u });
    const { data, toast } = useStore.getState();
    // With automatic updates off, say once per version that an update is waiting.
    if (u.state === 'available' && announced !== u.version) {
      announced = u.version;
      toast({ kind: 'info', title: `Update ${u.version} available`, body: 'Open Settings to install it with one click.', view: { name: 'settings', tab: 'app' } });
      if (data.settings.systemNotifications) window.rlj.notify({ title: 'RL Journal NewPath update available', body: `Version ${u.version} is ready to install.` });
    }
  });
  // Save right away before the updater restarts the app.
  window.rlj.onBeforeUpdate(() => flushSave());

  // "Updated to vX" after an update restarted the app.
  window.rlj.version().then((version) => {
    const { data, mutate, toast } = useStore.getState();
    const prev = data.settings.lastRunVersion;
    if (prev === version) return;
    mutate((d) => {
      d.settings.lastRunVersion = version;
    });
    if (prev && prev !== version) {
      toast({ kind: 'success', title: `Updated to version ${version}`, body: 'RL Journal NewPath installed the latest update. Your journal was kept.' });
      if (data.settings.systemNotifications) window.rlj.notify({ title: 'RL Journal NewPath updated', body: `Now on version ${version}.` });
    }
  });
}
