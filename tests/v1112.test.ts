// 1.11.2: skipping the item a routine is on. It stays to do, the routine moves on, and skipped items
// come back once everything else is done, in the order they were skipped.
import { describe, expect, it } from 'vitest';
import {
  canSkipRoutineItem,
  completeRoutineItem,
  createDefaultData,
  createRoutine,
  createSeason,
  dayTotal,
  entrySessions,
  nextRoutineItem,
  routineItemState,
  skipRoutineItem,
  startRoutineOnDay,
  undoRoutineItem,
} from '../src/renderer/lib/journal';

function setup(items: { activityId: string; minutes: number; kind?: 'time' | 'stopwatch' | 'amount'; amount?: number }[]) {
  const data = createDefaultData();
  const season = createSeason(data, 25, '2026-12-14');
  const day = season.days[0];
  const routine = createRoutine(data, 'Mechanics', items);
  const dr = startRoutineOnDay(day, routine);
  const id = (n: number) => dr.items[n].id;
  const next = () => dr.items.indexOf(nextRoutineItem(day, dr)!);
  return { data, day, dr, id, next };
}

const four = [
  { activityId: 'act-freeplay', minutes: 10 },
  { activityId: 'act-1s', minutes: 0, kind: 'amount' as const, amount: 5 },
  { activityId: 'act-2s', minutes: 0, kind: 'amount' as const, amount: 3 },
  { activityId: 'act-3s', minutes: 0, kind: 'amount' as const, amount: 2 },
];

describe('skipping a routine item', () => {
  it('moves on, and comes back to the skipped item once the rest is done', () => {
    const { day, dr, id, next } = setup(four);
    expect(next()).toBe(0);
    expect(skipRoutineItem(day, dr.id, id(0))).toBe(dr.items[1]);
    expect(next()).toBe(1);
    expect(routineItemState(day, id(0)).done).toBe(false);
    completeRoutineItem(day, dr.id, id(1));
    expect(next()).toBe(2);
    completeRoutineItem(day, dr.id, id(2));
    completeRoutineItem(day, dr.id, id(3));
    expect(next()).toBe(0);
    // The last thing left can't be skipped.
    expect(canSkipRoutineItem(day, dr, id(0))).toBe(false);
    expect(skipRoutineItem(day, dr.id, id(0))).toBeUndefined();
    completeRoutineItem(day, dr.id, id(0));
    expect(nextRoutineItem(day, dr)).toBeUndefined();
    expect(dr.items[0].skips).toBeUndefined();
  });

  it('brings skipped items back in the order they were skipped, also when one is skipped again', () => {
    const { day, dr, id, next } = setup(four);
    completeRoutineItem(day, dr.id, id(0));
    skipRoutineItem(day, dr.id, id(1)); // on 2
    expect(next()).toBe(2);
    skipRoutineItem(day, dr.id, id(2)); // on 3
    expect(next()).toBe(3);
    completeRoutineItem(day, dr.id, id(3));
    expect(next()).toBe(1);
    skipRoutineItem(day, dr.id, id(1)); // skipped again: after item 3 (index 2)
    expect(next()).toBe(2);
    completeRoutineItem(day, dr.id, id(2));
    expect(next()).toBe(1);
  });

  it('logs what its timer already ran, so only the rest is left when it comes back', () => {
    const { day, dr, id } = setup(four);
    skipRoutineItem(day, dr.id, id(0), 4, 'timer', 'flicks');
    expect(dayTotal(day, 'act-freeplay', 'time')).toBe(4);
    const entry = day.entries.find((e) => e.activityId === 'act-freeplay')!;
    expect(entrySessions(entry).map((s) => [s.value, s.by, s.routineItemId, s.note])).toEqual([[4, 'timer', id(0), 'flicks']]);
    expect(routineItemState(day, id(0))).toMatchObject({ progress: 4, remaining: 6, done: false, outside: 0 });
    // Later its timer runs the remaining 6 minutes.
    completeRoutineItem(day, dr.id, id(0), 6, undefined, 'timer');
    expect(routineItemState(day, id(0))).toMatchObject({ progress: 10, done: true });
    expect(dayTotal(day, 'act-freeplay', 'time')).toBe(10);
    // Unticking takes all of it off again.
    undoRoutineItem(day, dr.id, id(0));
    expect(dayTotal(day, 'act-freeplay', 'time')).toBe(0);
  });

  it('a skipped stopwatch with time on it stays to do until its stopwatch is stopped', () => {
    const { day, dr, id, next } = setup([
      { activityId: 'act-freeplay', minutes: 0, kind: 'stopwatch' },
      { activityId: 'act-1s', minutes: 0, kind: 'amount', amount: 5 },
    ]);
    skipRoutineItem(day, dr.id, id(0), 5, 'stopwatch');
    expect(routineItemState(day, id(0))).toMatchObject({ progress: 5, done: false });
    expect(next()).toBe(1);
    completeRoutineItem(day, dr.id, id(1));
    expect(next()).toBe(0);
    completeRoutineItem(day, dr.id, id(0), 7, undefined, 'stopwatch');
    expect(routineItemState(day, id(0))).toMatchObject({ progress: 12, done: true });
    expect(dayTotal(day, 'act-freeplay', 'time')).toBe(12);
  });

  it('an amount is skipped without logging anything', () => {
    const { day, dr, id, next } = setup(four);
    completeRoutineItem(day, dr.id, id(0));
    skipRoutineItem(day, dr.id, id(1), 3);
    expect(dayTotal(day, 'act-1s', 'amount')).toBe(0);
    expect(next()).toBe(2);
  });
});
