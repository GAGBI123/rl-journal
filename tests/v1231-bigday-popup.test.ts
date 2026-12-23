// 1.23.1 (owner's wish): a rank won with one big day gets "Hard work pays off! Keep showing up!" on the
// rank-up screen, then "Congratulations! You have now reached:". A rank won with the average keeps the
// normal screen.
// 1.28: one big day is switched off in the app; switched back on here to check the screen still works.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { BIG_DAY, rankNow, wonWithBigDay } from '../src/renderer/lib/ranks';
import { useStore } from '../src/renderer/store';
import { RankUpPopup } from '../src/renderer/components/RankUpPopup';
import type { AppData, Season } from '../src/shared/model';

// The store adds a 'save before closing' listener to the app window when it loads: give it a stand-in.
vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const START = '2026-03-01';
const day = (n: number) => addDays(START, n - 1);

function setup() {
  const data = createDefaultData();
  const season = createSeason(data, 20, START, 60);
  return { data, season };
}

function train(season: Season, date: string, minutes: number) {
  addToDay(season.days.find((d) => d.date === date)!, { activityId: 'act-freeplay', measure: 'time', minutes }, true, { by: 'timer' });
}

function games(data: AppData, season: Season, date: string, amount: number) {
  const act = data.activities.find((a) => a.key === 'ranked-2s')!;
  const d = season.days.find((x) => x.date === date)!;
  const e = newEntry({ activityId: act.id, measure: 'amount', amount });
  e.auto = { source: 'game' };
  for (let i = 0; i < amount; i++) {
    data.matches.push({ id: `${e.id}-${i}`, at: `${date}T12:00:00.000Z`, date, seasonId: season.id, dayId: d.id, entryId: e.id, activityId: act.id, mode: act.name, result: 'win', source: 'game' });
  }
  d.entries.push(e);
}

// 1.28: the app has the one big day way switched off "for now". These tests still check how it works when it's
// on (and use it to set up a rank quickly), so they switch it back on. v128-rank-rules.test.ts checks the app
// the way it is now.
beforeAll(() => {
  BIG_DAY.on = true;
});
afterAll(() => {
  BIG_DAY.on = false;
});

/** The rank-up screen for `level`, drawn outside the app window (it reads the store's first state). */
function popup(level: number, bigDay: boolean) {
  Object.assign(useStore.getInitialState(), { rankUp: level, rankUpBigDay: bigDay });
  const html = renderToStaticMarkup(createElement(RankUpPopup));
  Object.assign(useStore.getInitialState(), { rankUp: null, rankUpBigDay: false });
  return html;
}

describe('which rank ups were won with one big day', () => {
  it('one big day: yes', () => {
    const { data, season } = setup();
    train(season, day(1), 85);
    games(data, season, day(1), 15); // Passionate
    const now = rankNow(data, day(1));
    expect(now.level).toBe(6); // 1.25: Passionate is rank 6
    expect(wonWithBigDay(now, 6)).toBe(true);
  });

  it('the average: no', () => {
    const { data, season } = setup();
    for (let n = 1; n <= 3; n++) train(season, day(n), 15); // Casual with the 3-day average
    const now = rankNow(data, day(3));
    expect(now.level).toBe(2);
    expect(wonWithBigDay(now, 2)).toBe(false);
  });

  it('no season: no', () => {
    expect(wonWithBigDay(rankNow(createDefaultData(), START), 1)).toBe(false);
  });
});

describe('the rank-up screen', () => {
  it('won with one big day: "Hard work pays off! Keep showing up!" first, then "Congratulations!"', () => {
    const html = popup(6, true);
    const hard = html.indexOf('Hard work pays off!');
    const keep = html.indexOf('Keep showing up!');
    const congrats = html.indexOf('<b>Congratulations!</b>');
    expect(hard).toBeGreaterThan(-1);
    expect(keep).toBeGreaterThan(hard);
    expect(congrats).toBeGreaterThan(keep);
    expect(html).toContain('You have now reached:');
    expect(html).toContain('Passionate');
  });

  it('won with the average: the normal screen', () => {
    const html = popup(6, false);
    expect(html).toContain('Congratulations!');
    expect(html).toContain('You have now reached:');
    expect(html).not.toContain('Hard work pays off!');
    expect(html).not.toContain('Keep showing up!');
  });

  it('showRankUp remembers how the rank was won and Continue forgets it', () => {
    useStore.getState().showRankUp(6, true);
    expect(useStore.getState().rankUp).toBe(6);
    expect(useStore.getState().rankUpBigDay).toBe(true);
    useStore.getState().closeRankUp();
    expect(useStore.getState().rankUp).toBeNull();
    expect(useStore.getState().rankUpBigDay).toBe(false);
    useStore.getState().showRankUp(7);
    expect(useStore.getState().rankUpBigDay).toBe(false);
  });
});
