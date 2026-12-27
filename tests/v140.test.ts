// 1.40: a routine's training is done once it has its time; "+5 min" for the one that was just done while the next one
// waits; on KDE Wayland, KWin says whether the game is in front (it can be a window the X server doesn't have).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { AppData } from '../src/shared/model';
import type { TimerCompletion, TimerStart, TimerState } from '../src/shared/timer';

const userData = mkdtempSync(join(tmpdir(), 'rlj-v140-'));
vi.mock('electron', () => ({ app: { getPath: () => userData } }));
vi.mock('../src/main/log', () => ({ log: () => undefined }));

const store = vi.hoisted(() => {
  const s: { state: any; subs: (() => void)[] } = { state: null, subs: [] };
  const useStore: any = () => undefined;
  useStore.getState = () => s.state;
  useStore.setState = (p: any) => {
    s.state = { ...s.state, ...p };
    s.subs.forEach((f) => f());
  };
  useStore.subscribe = (f: () => void) => s.subs.push(f);
  return { s, useStore };
});
vi.mock('../src/renderer/store', () => ({ useStore: store.useStore, flushSave: () => undefined }));

import { kwinScript, onKWinWayland } from '../src/main/kwinFocus';
import { TimerService } from '../src/main/timer';
import { EMPTY_MAPS } from '../src/shared/maps';
import {
  addRoutineTime,
  completeRoutineItem,
  createDefaultData,
  createRoutine,
  createSeason,
  dayTotal,
  entrySessions,
  nextRoutineItem,
  routineItemState,
  routineProgress,
  startRoutineOnDay,
  undoRoutineItem,
} from '../src/renderer/lib/journal';
import { logTimer } from '../src/renderer/syncRuntime';
import { moreOfPrevious, skipRoutineItemNow } from '../src/renderer/lib/routineTimer';

const MIN = 60_000;
const ITEMS = [
  { activityId: 'act-freeplay', minutes: 10 },
  { activityId: 'act-aerials', minutes: 15 },
  { activityId: 'act-shots', kind: 'amount' as const, minutes: 0, amount: 50 },
];
function journal() {
  const data: AppData = createDefaultData();
  data.settings.timerSound = false;
  data.settings.systemNotifications = false;
  data.activities.push({ id: 'act-aerials', sectionId: 'sec-training', name: 'Aerials', defaultMeasure: 'time', order: 1, createdAt: '' });
  data.activities.push({ id: 'act-shots', sectionId: 'sec-training', name: 'Air roll shots', defaultMeasure: 'amount', order: 2, createdAt: '' });
  const season = createSeason(data, 25, '2026-12-14');
  const day = season.days[0];
  const dr = startRoutineOnDay(day, createRoutine(data, 'Warm-up', ITEMS));
  return { data, season, day, dr };
}

describe('a training is done once it has its time', () => {
  it('stopped early: logged, not done, and the routine comes back for the rest at the end', () => {
    const { day, dr } = journal();
    const [free, aerials, shots] = dr.items;
    expect(completeRoutineItem(day, dr.id, free.id, 6, undefined, 'timer')).toBe(true);
    expect(routineItemState(day, free.id)).toMatchObject({ progress: 6, remaining: 4, done: false });
    expect(dayTotal(day, 'act-freeplay', 'time')).toBe(6);
    expect(routineProgress(day, dr)).toMatchObject({ done: 0, total: 3, complete: false });
    expect(nextRoutineItem(day, dr)).toBe(aerials);
    completeRoutineItem(day, dr.id, aerials.id, 15, undefined, 'timer');
    completeRoutineItem(day, dr.id, shots.id);
    expect(nextRoutineItem(day, dr)).toBe(free);
    completeRoutineItem(day, dr.id, free.id, 4, undefined, 'timer');
    expect(routineItemState(day, free.id)).toMatchObject({ progress: 10, done: true });
    expect(routineProgress(day, dr).complete).toBe(true);
    expect(free.skips).toBeUndefined();
  });

  it('the last one left stays the next one, and several short tries add up', () => {
    const { day, dr } = journal();
    completeRoutineItem(day, dr.id, dr.items[1].id);
    completeRoutineItem(day, dr.id, dr.items[2].id);
    completeRoutineItem(day, dr.id, dr.items[0].id, 3, undefined, 'timer');
    completeRoutineItem(day, dr.id, dr.items[0].id, 3, undefined, 'timer');
    expect(nextRoutineItem(day, dr)).toBe(dr.items[0]);
    expect(routineItemState(day, dr.items[0].id)).toMatchObject({ progress: 6, remaining: 4, done: false });
    completeRoutineItem(day, dr.id, dr.items[0].id, 5, undefined, 'timer');
    expect(routineItemState(day, dr.items[0].id)).toMatchObject({ progress: 11, done: true });
  });

  it('ticked off by hand adds the missing time, so it is done', () => {
    const { day, dr } = journal();
    completeRoutineItem(day, dr.id, dr.items[0].id, 6, undefined, 'timer');
    completeRoutineItem(day, dr.id, dr.items[0].id);
    expect(routineItemState(day, dr.items[0].id)).toMatchObject({ progress: 10, done: true });
    expect(dayTotal(day, 'act-freeplay', 'time')).toBe(10);
  });

  it('what older versions counted as done stays done', () => {
    const { day, dr } = journal();
    dr.items[0].done = true;
    dr.items[0].loggedMinutes = 6;
    expect(routineItemState(day, dr.items[0].id).done).toBe(true);
  });

  it('extra time is the item’s own, and comes off with it', () => {
    const { day, dr } = journal();
    completeRoutineItem(day, dr.id, dr.items[0].id, 10, undefined, 'timer');
    expect(addRoutineTime(day, dr.id, dr.items[0].id, 5)).toBe(true);
    expect(routineItemState(day, dr.items[0].id)).toMatchObject({ progress: 15, done: true, outside: 0 });
    expect(entrySessions(day.entries[0]).map((s) => s.value)).toEqual([10, 5]);
    undoRoutineItem(day, dr.id, dr.items[0].id);
    expect(dayTotal(day, 'act-freeplay', 'time')).toBe(0);
    expect(addRoutineTime(day, dr.id, dr.items[2].id, 5)).toBe(false); // an amount has no time
    expect(addRoutineTime(day, dr.id, 'gone', 5)).toBe(false);
  });
});

describe('a routine run by its timers', () => {
  let started: TimerStart[];
  let toasts: any[];
  let ref: { seasonId: string; dayId: string; dayRoutineId: string };
  let ids: string[];
  const timerFor = (s: TimerStart): TimerState => {
    const { paused, ...rest } = s;
    return { ...rest, id: `t${Math.random()}`, startedAt: paused ? null : Date.now(), accumulatedMs: 0, createdAt: Date.now(), ...(paused ? { ready: true } : {}) };
  };
  const today = () => store.s.state.data.seasons[0].days[0];
  const itemState = (n: number) => routineItemState(today(), ids[n]);
  const settle = () => new Promise((r) => setTimeout(r, 0));
  /** The timer of an item ends (or is stopped) with these minutes. */
  const finish = async (n: number, minutes: number, early: boolean) => {
    const timer = store.s.state.timer ?? timerFor({ activityId: ITEMS[n].activityId, activityName: ITEMS[n].activityId, label: '', date: '2026-12-14', durationMs: ITEMS[n].minutes * MIN, seasonId: ref.seasonId, dayId: ref.dayId, routine: { dayRoutineId: ref.dayRoutineId, itemId: ids[n] } });
    store.useStore.setState({ timer: null });
    logTimer({ timer, minutes, early });
    await settle();
  };

  beforeEach(() => {
    started = [];
    toasts = [];
    store.s.subs = [];
    const { data, season, day, dr } = journal();
    ref = { seasonId: season.id, dayId: day.id, dayRoutineId: dr.id };
    ids = dr.items.map((i) => i.id);
    store.s.state = {
      data,
      timer: null,
      maps: EMPTY_MAPS,
      liveStatus: { state: 'waiting' },
      prompt: null,
      toast: (t: any) => toasts.push(t),
      mutate: (fn: (d: AppData) => void) => {
        const draft = structuredClone(store.s.state.data);
        fn(draft);
        store.useStore.setState({ data: draft });
      },
    };
    (globalThis as any).window = {
      rlj: {
        timerStart: async (s: TimerStart) => {
          started.push(s);
          store.useStore.setState({ timer: timerFor(s) });
          return null;
        },
        timerControl: async (a: string) => {
          if (a === 'cancel') store.useStore.setState({ timer: null });
          return null;
        },
        notify: () => undefined,
        setOverlayPrompt: async () => undefined,
        mapsLoad: async () => undefined,
        mapsCancel: async () => undefined,
      },
    };
  });

  it('the next training waits, and the one before it can get 5 more minutes, again and again', async () => {
    await finish(0, 10, false);
    expect(started.at(-1)).toMatchObject({ paused: true, routine: { itemId: ids[1] }, after: { itemId: ids[0], name: 'act-freeplay' } });

    expect(await moreOfPrevious()).toBe(true);
    expect(started.at(-1)).toMatchObject({ extra: true, durationMs: 5 * MIN, mode: 'down', routine: { itemId: ids[0] } });
    expect(started.at(-1)!.paused).toBeUndefined();
    expect(await moreOfPrevious()).toBe(false); // it's running now
    await finish(0, 5, false);
    expect(itemState(0)).toMatchObject({ progress: 15, done: true, outside: 0 });
    expect(started.at(-1)).toMatchObject({ paused: true, durationMs: 15 * MIN, routine: { itemId: ids[1] }, after: { itemId: ids[0] } });

    // Once more, stopped early: what was trained is added, and it's still done.
    await moreOfPrevious();
    await finish(0, 2, true);
    expect(itemState(0)).toMatchObject({ progress: 17, done: true });
    expect(dayTotal(today(), 'act-freeplay', 'time')).toBe(17);
    expect(started.at(-1)).toMatchObject({ paused: true, routine: { itemId: ids[1] } });
  });

  it('also while an amount waits on the overlay', async () => {
    await finish(0, 10, false);
    await finish(1, 15, false);
    expect(started.at(-1)).toMatchObject({ mode: 'count', amount: 50, after: { itemId: ids[1] } });
    expect(await moreOfPrevious()).toBe(true);
    await finish(1, 5, false);
    expect(itemState(1)).toMatchObject({ progress: 20, done: true });
    expect(started.at(-1)).toMatchObject({ mode: 'count', amount: 50, routine: { itemId: ids[2] } });
  });

  it('stopped early: moves on, says what is left, and comes back for it', async () => {
    await finish(0, 6, true);
    expect(itemState(0)).toMatchObject({ progress: 6, done: false });
    expect(toasts.at(-1).body).toBe('4m to go, so it isn’t done yet and comes back at the end. Next up: Aerials (15m) is ready: press ▶ to start.');
    expect(started.at(-1)).toMatchObject({ paused: true, routine: { itemId: ids[1] } });
    expect(started.at(-1)!.after).toBeUndefined(); // it isn't done: it comes back with what's left
    await finish(1, 15, false);
    await finish(2, 0, false);
    expect(started.at(-1)).toMatchObject({ paused: true, durationMs: 4 * MIN, routine: { itemId: ids[0] } });
    // The last one, stopped early again: it stays to do, without a new timer by itself.
    const n = started.length;
    await finish(0, 1, true);
    expect(started).toHaveLength(n);
    expect(itemState(0)).toMatchObject({ progress: 7, remaining: 3, done: false });
    expect(toasts.at(-1).body).toBe('3m to go, so it isn’t done yet. Continue it from the day.');
  });

  it('done pressed right after the start logs nothing and moves on', async () => {
    await finish(0, 0, true);
    expect(today().entries).toHaveLength(0);
    expect(itemState(0)).toMatchObject({ progress: 0, done: false });
    expect(toasts.at(-1).title).toContain('nothing logged');
    expect(started.at(-1)).toMatchObject({ paused: true, routine: { itemId: ids[1] } });
  });

  it('skipping the one that waits keeps the +5 for the one before', async () => {
    await finish(0, 10, false);
    expect(await skipRoutineItemNow({ ...ref, itemId: ids[1] })).toBe(true);
    expect(itemState(1).done).toBe(false);
    expect(started.at(-1)).toMatchObject({ mode: 'count', routine: { itemId: ids[2] }, after: { itemId: ids[0] } });
  });
});

describe('done in the timer service', () => {
  const BASE: TimerStart = { activityId: 'a', label: '', activityName: 'A', seasonId: 's', dayId: 'd', date: '2026-12-25', durationMs: 10 * MIN };
  const routine = { dayRoutineId: 'dr', itemId: 'i' };

  it('does nothing on a training that isn’t started', () => {
    const done: TimerCompletion[] = [];
    const svc = new TimerService({ onState: () => undefined, onComplete: (c) => done.push(c) });
    const t = svc.start({ ...BASE, routine, paused: true });
    expect(svc.control('finish', 'hotkey')).toBe(t);
    expect(svc.get()).toBe(t);
    expect(done).toHaveLength(0);
    svc.control('cancel');
  });

  it('tells the routine about a training stopped within its first seconds, and nobody about another timer', () => {
    vi.useFakeTimers();
    const done: TimerCompletion[] = [];
    const svc = new TimerService({ onState: () => undefined, onComplete: (c) => done.push(c) });
    svc.start({ ...BASE, routine });
    vi.advanceTimersByTime(5000);
    svc.control('finish');
    svc.start(BASE);
    vi.advanceTimersByTime(5000);
    svc.control('finish');
    expect(done.map((c) => [c.minutes, c.early, !!c.timer.routine])).toEqual([[0, true, true]]);
    vi.useRealTimers();
  });
});

describe('KDE Plasma: which window is in front', () => {
  const signal = () => {
    const subs: ((...a: any[]) => void)[] = [];
    return { connect: (f: any) => void subs.push(f), disconnect: (f: any) => void subs.splice(subs.indexOf(f), 1), emit: (...a: any[]) => [...subs].forEach((f) => f(...a)), subs };
  };
  const win = (resourceClass: string, caption = '', pid = 7) => ({ resourceClass, resourceName: '', caption, pid, captionChanged: signal() });
  function run(first: any, plasma5 = false) {
    const activated = signal();
    const sent: any[][] = [];
    const workspace: any = plasma5 ? { clientActivated: activated, activeClient: first } : { windowActivated: activated, activeWindow: first };
    runInNewContext(kwinScript(':1.42', 99), { workspace, callDBus: (...a: any[]) => sent.push(a) });
    const front = (w: any) => {
      workspace[plasma5 ? 'activeClient' : 'activeWindow'] = w;
      activated.emit(w);
      return sent.at(-1)![4];
    };
    return { sent, front };
  }

  it('knows the game as an XWayland window, a Wayland window or in gamescope', () => {
    const { sent, front } = run(null);
    expect(sent).toEqual([[':1.42', '/', 'com.rljournal.Focus', 'front', 'other', '0']]);
    const title = 'Rocket League (64-bit, DX11, Cooked)';
    for (const cls of ['steam_app_252950', 'rocketleague.exe']) expect(front(win(cls))).toBe('game');
    for (const cls of ['steam_app_default', 'steam_app_0', 'steam_proton', 'gamescope']) expect(front(win(cls, title))).toBe('game');
    expect(front(win('steam_app_1234', 'Another Game'))).toBe('other');
    expect(front(win('firefox', 'Rocket League - YouTube'))).toBe('other');
    expect(front(win('rl-journal', 'RL Journal NewPath', 99))).toBe('self');
    expect(front(null)).toBe('other');
  });

  it('follows a title that comes later, only of the window in front, and sends no titles', () => {
    const { sent, front } = run(null);
    const game = win('steam_app_default', '');
    expect(front(game)).toBe('other');
    game.caption = 'Rocket League (64-bit, DX11, Cooked)';
    game.captionChanged.emit();
    expect(sent.at(-1)!.slice(4)).toEqual(['game', '7']);
    front(win('discord', 'secret chat'));
    expect(game.captionChanged.subs).toHaveLength(0);
    expect(JSON.stringify(sent)).not.toMatch(/secret|discord|Cooked/);
  });

  it('works with Plasma 5’s names, and is only used on Plasma Wayland', () => {
    const { sent, front } = run(win('steam_app_252950'), true);
    expect(sent.at(-1)![4]).toBe('game');
    expect(front(win('firefox'))).toBe('other');
    expect(onKWinWayland({ XDG_CURRENT_DESKTOP: 'KDE', XDG_SESSION_TYPE: 'wayland' })).toBe(true);
    expect(onKWinWayland({ XDG_CURRENT_DESKTOP: 'KDE', XDG_SESSION_TYPE: 'x11' })).toBe(false);
    expect(onKWinWayland({ XDG_CURRENT_DESKTOP: 'GNOME', XDG_SESSION_TYPE: 'wayland' })).toBe(false);
  });
});
