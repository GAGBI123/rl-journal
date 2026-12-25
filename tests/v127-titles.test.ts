// 1.27 (owner's wish): ranked reward titles like Rocket League's season titles ("SEASON 20 WARRIOR"; 1.27.1: "SEASON", not "S"): hold Warrior,
// Possessed, Ascended or Kami! (or a higher rank) for 7 days in a row in a season and you earn that title for
// that season. Shown on the Profile (pick one to show under your name), announced with a "New item" screen.
// The profile name "Ascènd!" gets all four straight away.
// 1.28: Warrior needs 8 ranked games a day on average (was 5), and one big day is switched off.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry, normalizeData } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { TITLE_COLORS, TITLE_LEVELS, isTester, shownTitle, titleState, titleText, type PlayerTitle } from '../src/renderer/lib/titles';
import { rankDef } from '../src/renderer/lib/ranks';
import { useStore } from '../src/renderer/store';
import { ProfilePage } from '../src/renderer/pages/ProfilePage';
import { TitlePopup } from '../src/renderer/components/TitlePopup';
import { cleanProfile, type AppData, type Season } from '../src/shared/model';

// The store adds a 'save before closing' listener to the app window when it loads: give it a stand-in.
vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const START = '2026-03-01';
const day = (n: number) => addDays(START, n - 1);
const TESTER = 'Ascènd!';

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

/** `minutes` of timed training and `count` ranked games on each of days `from` … `to`. */
function days(data: AppData, season: Season, from: number, to: number, minutes: number, count: number) {
  for (let n = from; n <= to; n++) {
    train(season, day(n), minutes);
    if (count) games(data, season, day(n), count);
  }
}

const texts = (list: PlayerTitle[]) => list.map((t) => t.text);

/** Render with `data` in the store, on day `n` of the season. */
function render(data: AppData, n: number, el: (props: any) => any, state: object = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  const [y, m, d] = day(n).split('-').map(Number);
  vi.setSystemTime(new Date(y, m - 1, d, 12));
  const all = { data, rankUp: null, titleQueue: [], ...state };
  useStore.setState(all);
  Object.assign(useStore.getInitialState(), all);
  return renderToStaticMarkup(createElement(el));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the titles', () => {
  it('name the season and the rank, each rank in its own colour', () => {
    expect(TITLE_LEVELS.map((l) => rankDef(l).name)).toEqual(['Warrior', 'Possessed', 'Ascended', 'Kami!']);
    expect(titleText(21, 7)).toBe('SEASON 21 WARRIOR');
    expect(titleText(21, 10)).toBe('SEASON 21 KAMI!');
    expect(new Set(TITLE_LEVELS.map((l) => TITLE_COLORS[l])).size).toBe(4);
  });

  it('Warrior for 7 days in a row earns SEASON 20 WARRIOR, once the 7th day is over', () => {
    const { data, season } = setup();
    days(data, season, 1, 7, 75, 8); // Warrior on day 7 (and safe for its first 7 days)
    const before = titleState(data, day(13)); // days 7–12: 6 in a row
    expect(before.titles).toEqual([]);
    expect(before.liveSeason).toBe(20);
    expect(before.runs[7]).toBe(6);
    expect(before.runs[8]).toBe(0);
    expect(titleState(data, day(14)).titles).toEqual([{ id: `${season.id}:7`, level: 7, season: 20, seasonId: season.id, date: day(13), text: 'SEASON 20 WARRIOR' }]);
  });

  it('a higher rank counts too: 7 days at Kami! earn all four', () => {
    const { data, season } = setup();
    days(data, season, 1, 13, 120, 20); // Kami! from day 7
    expect(texts(titleState(data, day(14)).titles)).toEqual(['SEASON 20 KAMI!', 'SEASON 20 ASCENDED', 'SEASON 20 POSSESSED', 'SEASON 20 WARRIOR']);
    expect(titleState(data, day(14)).runs).toEqual({});
  });

  it('needs the days in a row: 5 at Possessed or higher is not enough', () => {
    const { data, season } = setup();
    days(data, season, 1, 7, 120, 20); // Kami! with the average on day 7, then nothing: it drops a rank at a time
    // End of each day: Kami! (day 7), Ascended (8–9), Possessed (10–11), Warrior (12–18), then lower.
    // 1.28: one big day is switched off, so this used to start with one big day of Kami! on day 1.
    const t = titleState(data, day(30)).titles;
    expect(texts(t)).toEqual(['SEASON 20 WARRIOR']);
    expect(t[0].date).toBe(day(13));
  });

  it('keeps the titles of a season that is over, with its own number', () => {
    const data = createDefaultData();
    const a = createSeason(data, 20, '2026-01-01', 30);
    for (let n = 0; n < 7; n++) {
      train(a, addDays('2026-01-01', n), 75);
      games(data, a, addDays('2026-01-01', n), 8);
    }
    a.status = 'closed';
    createSeason(data, 21, '2026-02-01', 60);
    const s = titleState(data, '2026-02-03');
    expect(texts(s.titles)).toEqual(['SEASON 20 WARRIOR']);
    expect(s.titles[0].date).toBe('2026-01-13');
    expect(s.liveSeason).toBe(21);
  });
});

describe('the tester', () => {
  it('"Ascènd!" gets all four titles straight away', () => {
    const { data } = setup();
    data.profile = { name: TESTER };
    const t = titleState(data, day(1)).titles;
    expect(texts(t)).toEqual(['SEASON 20 KAMI!', 'SEASON 20 ASCENDED', 'SEASON 20 POSSESSED', 'SEASON 20 WARRIOR']);
    expect(t.map((x) => x.id)).toEqual(['tester:10', 'tester:9', 'tester:8', 'tester:7']);
  });

  it('only that name, however the è is typed', () => {
    expect(isTester(TESTER)).toBe(true);
    expect(isTester(` ${TESTER.normalize('NFD')} `)).toBe(true);
    expect(isTester('Ascend!')).toBe(false);
    expect(isTester(undefined)).toBe(false);
  });

  it('with no season yet, the titles carry the season going on in Rocket League', () => {
    const data = createDefaultData();
    data.profile = { name: TESTER };
    expect(titleState(data, '2026-12-22').titles[3].text).toMatch(/^SEASON \d+ WARRIOR$/);
  });

  it("doesn't get a title twice when it's earned too", () => {
    const { data, season } = setup();
    days(data, season, 1, 7, 75, 8);
    data.profile = { name: TESTER };
    const t = titleState(data, day(14)).titles;
    expect(texts(t).filter((x) => x === 'SEASON 20 WARRIOR')).toHaveLength(1);
    expect(t.find((x) => x.text === 'SEASON 20 WARRIOR')!.id).toBe(`${season.id}:7`);
  });
});

describe('saving', () => {
  it('keeps the title you show with the profile', () => {
    expect(cleanProfile({ title: 'abc:7' })).toEqual({ title: 'abc:7' });
    expect(cleanProfile({ title: 42 })).toBeUndefined();
    const data = createDefaultData();
    data.profile = { name: 'Me', title: 'abc:7' };
    data.settings.titlesSeen = ['abc:7'];
    const back = normalizeData(JSON.parse(JSON.stringify(data)));
    expect(back.profile).toEqual({ name: 'Me', title: 'abc:7' });
    expect(back.settings.titlesSeen).toEqual(['abc:7']);
  });

  it('drops a broken list of announced titles', () => {
    const data: any = JSON.parse(JSON.stringify(createDefaultData()));
    data.settings.titlesSeen = 'oops';
    expect(normalizeData(data).settings.titlesSeen).toBeUndefined();
    data.settings.titlesSeen = ['a', 3, null, 'b'];
    expect(normalizeData(data).settings.titlesSeen).toEqual(['a', 'b']);
  });

  it('finds the title you show (nothing when you no longer have it)', () => {
    const { data } = setup();
    data.profile = { name: TESTER };
    const { titles } = titleState(data, day(1));
    expect(shownTitle(titles, 'tester:9')?.text).toBe('SEASON 20 ASCENDED');
    expect(shownTitle(titles, 'gone:7')).toBeUndefined();
    expect(shownTitle(titles, undefined)).toBeUndefined();
  });
});

describe('the "New item" screen', () => {
  const kami = (): PlayerTitle => ({ id: 'tester:10', level: 10, season: 20, text: 'SEASON 20 KAMI!' });

  it('shows the title with your name over it', () => {
    const { data } = setup();
    data.profile = { name: TESTER };
    const html = render(data, 1, TitlePopup, { titleQueue: [kami()] });
    for (const text of ['New item', 'Title: SEASON 20 KAMI!', 'Ranked reward title', TESTER, 'Equip now', 'OK to all']) expect(html).toContain(text);
    expect(html).toContain('pt-10');
  });

  it('says "Player" without a name, and waits while the rank-up screen is open', () => {
    const { data } = setup();
    expect(render(data, 1, TitlePopup, { titleQueue: [kami()] })).toContain('Player');
    expect(render(data, 1, TitlePopup, { titleQueue: [kami()], rankUp: 7 })).toBe('');
    expect(render(data, 1, TitlePopup)).toBe('');
  });

  it('goes through the titles waiting one by one, or all at once', () => {
    const warrior: PlayerTitle = { id: 'tester:7', level: 7, season: 20, text: 'SEASON 20 WARRIOR' };
    useStore.setState({ titleQueue: [] });
    useStore.getState().showTitles([warrior, kami()]);
    useStore.getState().showTitles([warrior]); // already waiting
    expect(useStore.getState().titleQueue.map((t) => t.id)).toEqual(['tester:7', 'tester:10']);
    useStore.getState().closeTitle();
    expect(useStore.getState().titleQueue.map((t) => t.id)).toEqual(['tester:10']);
    useStore.getState().showTitles([warrior]);
    useStore.getState().closeTitle(true);
    expect(useStore.getState().titleQueue).toEqual([]);
  });
});

describe('the Profile page', () => {
  it('lists the titles earned, and the one you show sits under your name', () => {
    const { data } = setup();
    data.profile = { name: TESTER, title: 'tester:10' };
    const html = render(data, 1, ProfilePage);
    expect(html).toContain('Titles');
    expect(html).toContain('4 earned');
    for (const t of ['SEASON 20 KAMI!', 'SEASON 20 ASCENDED', 'SEASON 20 POSSESSED', 'SEASON 20 WARRIOR']) expect(html).toContain(t);
    expect(html).toContain('class="profile-title"');
    expect(html).toContain('Tester title');
    expect(html).not.toContain('title-tile locked');
  });

  it("shows this season's titles still to earn, greyed out", () => {
    const { data, season } = setup();
    days(data, season, 1, 3, 30, 0); // Enthusiast
    const html = render(data, 3, ProfilePage);
    expect(html.split('title-tile locked').length - 1).toBe(4);
    expect(html).toContain('SEASON 20 WARRIOR');
    expect(html).toContain('7 days in a row at Warrior');
    expect(html).not.toContain('class="profile-title"');
  });
});
