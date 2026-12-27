// Starts the timer for an item of a routine that was started on a day.
import { useStore } from '../store';
import {
  activityById,
  canSkipRoutineItem,
  findDayRoutine,
  findSeason,
  fmtItemValue,
  itemKind,
  nextRoutineItem,
  routineItemState,
  routineItemStates,
  sectionById,
  skipRoutineItem,
} from './journal';
import { plural } from './format';
import { confirmDialog } from '../components/ui';
import { replaceTimerQuestion } from '../components/TimerPill';
import { earlyMinutes, isCount, isEnded, isReady, logsBeforeNext, MORE_MINUTES, type TimerStart, type TimerState } from '../../shared/timer';
import { prepareTraining } from '../mapsRuntime';

export interface RoutineItemRef {
  seasonId: string;
  dayId: string;
  dayRoutineId: string;
  itemId: string;
}

/**
 * Start the timer for a routine item: a countdown for what's left of a 'time' item, a stopwatch for a
 * 'stopwatch' item, and for an 'amount' item a count: the amount waits on the overlay with a done
 * button (no clock). `ask` confirms first if another timer is running. `ready` sets it up without
 * starting it (auto-next): it waits until the user starts it. `more`: `after` = the training that was just done
 * (it can still get 5 more minutes); `extra` = that many more minutes for an item that's already done.
 */
export async function startRoutineItemTimer(ref: RoutineItemRef, ask = true, ready = false, more: { after?: TimerStart['after']; extra?: number } = {}): Promise<boolean> {
  const { data, timer, toast } = useStore.getState();
  const day = findSeason(data, ref.seasonId)?.days.find((d) => d.id === ref.dayId);
  const dr = day ? findDayRoutine(day, ref.dayRoutineId) : undefined;
  const item = dr?.items.find((i) => i.id === ref.itemId);
  if (!day || !dr || !item) return false;
  const kind = more.extra ? 'time' : itemKind(item);
  const act = activityById(data, item.activityId);
  if (!act) {
    toast({ kind: 'error', title: 'This activity was deleted', body: 'Tick it off by hand or remove it from the routine.' });
    return false;
  }
  // A finished timer waiting for done (or tracked Free Play) is logged when another one starts, so nothing to ask then.
  if (ask && timer && !logsBeforeNext(timer) && !(timer.routine?.itemId === item.id)) {
    const ok = await confirmDialog({ ...replaceTimerQuestion(timer), confirmLabel: 'Start this one' });
    if (!ok) return false;
  }
  const idx = dr.items.indexOf(item);
  const left = routineItemState(day, item.id).remaining;
  await window.rlj.timerStart({
    activityId: act.id,
    activityName: act.name,
    label: `${dr.name} ${idx + 1}/${dr.items.length} · ${act.name}`,
    color: sectionById(data, act.sectionId)?.color,
    seasonId: ref.seasonId,
    dayId: ref.dayId,
    date: day.date,
    durationMs: kind === 'time' ? Math.round((more.extra ?? (left || item.minutes)) * 60_000) : 0,
    note: item.note,
    mode: kind === 'stopwatch' ? 'up' : kind === 'amount' ? 'count' : 'down',
    ...(kind === 'amount' ? { amount: left || item.amount || 0 } : {}),
    ...(ready ? { paused: true } : {}),
    ...(more.extra ? { extra: true } : more.after ? { after: more.after } : {}),
    routine: { dayRoutineId: dr.id, itemId: item.id },
  });
  // Its map (or Free Play), if it has one.
  prepareTraining(act.id);
  return true;
}

/**
 * "+5 min" while the next item of a routine waits: the training before it runs again for 5 more minutes (added to
 * that item), and then the next one is set up again.
 */
export async function moreOfPrevious(): Promise<boolean> {
  const t = useStore.getState().timer;
  if (!t?.after || !t.routine || !(isReady(t) || isCount(t))) return false;
  return startRoutineItemTimer({ seasonId: t.seasonId, dayId: t.dayId, dayRoutineId: t.routine.dayRoutineId, itemId: t.after.itemId }, false, false, { extra: MORE_MINUTES });
}

/** The routine item a timer is for, if it can be skipped now (not finished, and something else is still to do). */
export function skippableTimer(t: TimerState | null): RoutineItemRef | null {
  if (!t?.routine || isEnded(t)) return null;
  const { data } = useStore.getState();
  const day = findSeason(data, t.seasonId)?.days.find((d) => d.id === t.dayId);
  const dr = day ? findDayRoutine(day, t.routine.dayRoutineId) : undefined;
  if (!day || !dr || !canSkipRoutineItem(day, dr, t.routine.itemId)) return null;
  return { seasonId: t.seasonId, dayId: t.dayId, dayRoutineId: dr.id, itemId: t.routine.itemId };
}

/**
 * Skip the item a routine is on and move on to the next one. It stays to do and comes back once the
 * rest is done. If its timer already ran, that time is logged for it, so only the rest is left then.
 */
export async function skipRoutineItemNow(ref: RoutineItemRef): Promise<boolean> {
  const { data, timer, mutate, toast } = useStore.getState();
  const day = findSeason(data, ref.seasonId)?.days.find((d) => d.id === ref.dayId);
  const dr = day ? findDayRoutine(day, ref.dayRoutineId) : undefined;
  const item = dr?.items.find((i) => i.id === ref.itemId);
  if (!day || !dr || !item || !canSkipRoutineItem(day, dr, item.id)) return false;
  const own = timer?.routine?.dayRoutineId === dr.id && timer.routine.itemId === item.id ? timer : null;
  if (own && isEnded(own)) return false; // its time is up: it's done, not skipped
  const trained = own && !isCount(own) ? earlyMinutes(own) : 0;
  if (own) await window.rlj.timerControl('cancel');
  let next: RoutineItemRef | null = null;
  let nextName = '';
  mutate((d) => {
    const dy = findSeason(d, ref.seasonId)?.days.find((x) => x.id === ref.dayId);
    if (!dy) return;
    const n = skipRoutineItem(dy, dr.id, item.id, trained, own?.mode === 'up' ? 'stopwatch' : 'timer', own?.note);
    if (n) {
      next = { ...ref, itemId: n.id };
      nextName = activityById(d, n.activityId)?.name ?? 'next item';
    }
  });
  const name = activityById(data, item.activityId)?.name ?? 'This item';
  toast({
    kind: 'info',
    title: `Skipped ${name}`,
    body: `${trained ? `Its ${trained}m so far is logged. ` : ''}It comes back when the rest of ${dr.name} is done. Next up: ${nextName}.`,
  });
  // Like auto-next: the next item is set up, and starts when you start it.
  const nextRef = next as RoutineItemRef | null;
  const after = own && (isReady(own) || isCount(own)) ? own.after : undefined;
  if (nextRef && (dr.autoNext || own)) await startRoutineItemTimer(nextRef, false, true, { after });
  return true;
}

/**
 * After a routine was added to a day: say what already counted towards it (logged earlier that day)
 * and, with `runNow`, start the timer of the first item that isn't done yet.
 */
export async function afterRoutineAdded(ref: Omit<RoutineItemRef, 'itemId'>, runNow: boolean) {
  const { data, toast } = useStore.getState();
  const day = findSeason(data, ref.seasonId)?.days.find((d) => d.id === ref.dayId);
  const dr = day ? findDayRoutine(day, ref.dayRoutineId) : undefined;
  if (!day || !dr) return;
  const states = routineItemStates(day);
  const done = dr.items.filter((i) => states.get(i.id)?.done).length;
  const partly = dr.items.filter((i) => !states.get(i.id)?.done && states.get(i.id)?.progress).length;
  const parts = [done && `${plural(done, 'item')} done`, partly && `${plural(partly, 'item')} partly done`].filter(Boolean);
  const already = parts.length ? `What you already logged today counts: ${parts.join(', ')}.` : '';
  const next = nextRoutineItem(day, dr);
  if (!next) {
    toast({ kind: 'success', title: `${dr.name}: already done today`, body: 'Everything in it was already logged today, so it is ticked off.' });
    return;
  }
  const name = activityById(data, next.activityId)?.name ?? 'next item';
  if (runNow) {
    const started = await startRoutineItemTimer({ ...ref, itemId: next.id });
    if (started && already) toast({ kind: 'info', title: `${dr.name} started`, body: already });
    return;
  }
  const hint = runNow ? `First up: ${fmtItemValue(next, states.get(next.id)?.remaining ?? 0)} ${name}. Tick it off when you're done.` : 'Tick items off as you go, or press Start to run their timers.';
  toast({ kind: 'success', title: `${dr.name} added to the day`, body: already ? `${already} ${hint}` : hint });
}
