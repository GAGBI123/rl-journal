// 1.26 (owner's wish):
// - Journeyman can be lost: one rank down when the 3-day average falls under 35 min a day (safe for 3 days).
// - Possessed, Ascended and Kami! are secret: their rules work as before, but the app never says what they
//   are ("If you want to enter the domain of the gods, you should figure out how to do so yourself!").
// - The Journeyman emblem is purple since 1.46 (it was diamond coloured), with a cut diamond on top.
// 1.28: Warrior needs 8 ranked games a day on average (was 5) and Possessed 12 (was 10).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { GODS_HOLD_TEXT, GODS_TEXT, RANKS, holdText, rankDef, rankNotes, rankNow, reachText, seasonRanks } from '../src/renderer/lib/ranks';
import { useStore } from '../src/renderer/store';
import { RanksPage } from '../src/renderer/pages/RanksPage';
import { NextRankBar } from '../src/renderer/components/NextRankBar';
import { RankEmblem } from '../src/renderer/components/RankEmblem';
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

/** `minutes` of timed training and `count` ranked games on each of the first 7 days. */
function week(minutes: number, count: number) {
  const { data, season } = setup();
  for (let n = 1; n <= 7; n++) {
    train(season, day(n), minutes);
    games(data, season, day(n), count);
  }
  return { data, season };
}

/** Journeyman on day 3: 40 min a day for 3 days. */
function journeyman() {
  const { data, season } = setup();
  for (let n = 1; n <= 3; n++) train(season, day(n), 40);
  return { data, season };
}

const at = (data: AppData, n: number) => seasonRanks(data, day(n))[0];
const count = (html: string, text: string) => html.split(text).length - 1;

/** Render a page with `data` in the store, on day `n` of the season. */
function render(data: AppData, n: number, el: (props: any) => any, props: object = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  const [y, m, d] = day(n).split('-').map(Number);
  vi.setSystemTime(new Date(y, m - 1, d, 12));
  useStore.setState({ data });
  (useStore.getInitialState() as any).data = data;
  return renderToStaticMarkup(createElement(el, props));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Journeyman can be lost', () => {
  it('drops to Enthusiast when the 3-day average falls under 35, after its 2 safe days (1.38)', () => {
    const { data } = journeyman();
    expect(at(data, 3).level).toBe(5);
    expect(at(data, 5).level).toBe(5); // day 4 is safe, and day 5 isn't over yet
    const r = at(data, 6);
    expect(r.level).toBe(4);
    expect(r.events.at(-1)).toEqual({ date: day(5), from: 5, to: 4, how: 'drop' });
    expect(at(data, 40).level).toBe(4); // Enthusiast can't be lost
  });

  it('holds at 35 min a day, drops at 34', () => {
    const hold = (minutes: number) => {
      const { data, season } = journeyman();
      for (let n = 4; n <= 20; n++) train(season, day(n), minutes);
      return at(data, 21).level;
    };
    expect(hold(35)).toBe(5);
    expect(hold(34)).toBe(4);
  });

  it('says so in the rank list and on the Ranks page', () => {
    expect(holdText(rankDef(5))).toBe('Drops to Enthusiast if your 3-day average falls under 35 min a day. Safe for the first 2 days after you reach it.');
    const html = render(journeyman().data, 3, RanksPage);
    expect(html).toContain('40 min (needs 35)'); // the keep bar: 3-day average 40, keep line 35
    expect(html).toContain('Journeyman: your last 3 days; Passionate and Warrior: your last 7 days');
    expect(html).toContain('Journeyman, Passionate and Warrior are safe for the first 2 days');
  });
});

describe('Possessed, Ascended and Kami! are secret', () => {
  it('the rank list gives no rules for them', () => {
    expect(RANKS.filter((r) => r.secret).map((r) => r.name)).toEqual(['Possessed', 'Ascended', 'Kami!']);
    for (const level of [8, 9, 10]) {
      expect(reachText(rankDef(level))).toBe(GODS_TEXT);
      expect(holdText(rankDef(level))).toBe(GODS_HOLD_TEXT);
    }
    expect(GODS_TEXT).toBe('If you want to enter the domain of the gods, you should figure out how to do so yourself!');
    expect(reachText(rankDef(7))).toContain('75 min');
  });

  it('their rules still work behind the scenes', () => {
    expect(at(week(105, 12).data, 7).level).toBe(8);
    expect(at(week(105, 11).data, 7).level).toBe(7);
  });

  it('the Ranks page shows the gods line instead of their numbers', () => {
    const html = render(journeyman().data, 3, RanksPage);
    expect(count(html, GODS_TEXT)).toBe(4); // 3 in the list of ranks + 1 in "How ranks work"
    expect(html).toContain('<b>Possessed, Ascended and Kami!</b> are different.');
    expect(html).toContain('Warrior: 8 a day');
    for (const secret of ['85 min', '90 min', '100 min', '105 min', '125 min', '145 min', 'Possessed: 12', 'Possessed 12', '2 days for', '1 day for']) expect(html).not.toContain(secret);
  });

  it('as the next rank: no averages on the Ranks page or the bar on the day', () => {
    const { data, season } = week(75, 8); // Warrior
    const page = render(data, 7, RanksPage);
    expect(count(page, GODS_TEXT)).toBe(5); // + the next-rank card
    expect(page).not.toContain('ranked games average');
    expect(page).not.toContain('/ 105 min');
    const bar = render(data, 7, NextRankBar, { seasonId: season.id });
    expect(bar).toContain('Possessed');
    expect(bar).toContain(GODS_TEXT);
    expect(bar).not.toContain('next-rank-pct'); // no percentage…
    expect(bar).not.toContain('rank-bar'); // …and no bar
    expect(bar).not.toContain(' min');
  });

  it('holding one: nothing about when it drops', () => {
    const page = render(week(105, 12).data, 7, RanksPage); // Possessed
    expect(page).toContain(GODS_HOLD_TEXT);
    for (const secret of ['needs 85', 'needs 95', 'needs 10', 'Holding strong', 'in danger', 'drop before']) expect(page).not.toContain(secret);
  });

  it('the notifications never tell progress toward them', () => {
    const { data, season } = week(75, 8); // Warrior: 75 of 105 min and 8 of 12 games toward Possessed
    const { notes, state } = rankNotes(rankNow(data, day(7)), { seasonId: season.id, level: 7, avgStep: 0, dayStep: 0, date: day(6) });
    expect(notes).toEqual([]);
    expect(state.avgStep).toBe(0);
  });

  it('the rank-up notification points at them with the gods line', () => {
    const { data, season } = week(75, 8);
    const { notes } = rankNotes(rankNow(data, day(7)), { seasonId: season.id, level: 5, avgStep: 0, dayStep: 0, date: day(6) });
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe('Ranked up to Warrior!');
    expect(notes[0].body).toBe(`Next up: Possessed. ${GODS_TEXT}`);
  });
});

describe('the Journeyman emblem', () => {
  it('is purple, with a cut diamond on top', () => {
    const out = renderToStaticMarkup(createElement(RankEmblem, { level: 5, size: 64 }));
    expect(rankDef(5).colors[0]).toBe('#b57bff');
    expect(out).toContain('#b57bff');
    expect(out).toContain('M27.6 5.4 L30 2.2');
    expect(out).not.toContain('#5ee0a0');
    expect(out).not.toMatch(/NaN|undefined|Infinity/);
  });
});
