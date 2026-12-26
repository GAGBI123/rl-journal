// 1.40: the ranks can look like Rocket League's (names, colours, emblems), only for the owner's profile name for now.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDefaultData, createSeason, normalizeData } from '../src/renderer/lib/journal';
import { RANKS, rankDef, reachText } from '../src/renderer/lib/ranks';
import { canUseRlRanks, rankStyle, wantedRankStyle } from '../src/renderer/lib/rankStyle';
import { TESTER_NAME, TITLE_COLORS, titleText } from '../src/renderer/lib/titles';
import { useStore } from '../src/renderer/store';
import { RankEmblem } from '../src/renderer/components/RankEmblem';
import { TitleText } from '../src/renderer/components/PlayerTitle';
import { RanksPage } from '../src/renderer/pages/RanksPage';
import { RankStyleSetting } from '../src/renderer/pages/SettingsPage';

// The store adds a 'save before closing' listener to the app window when it loads: give it a stand-in.
vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const RL = ['Wood', 'Wood', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion', 'Grand Champion', 'Supersonic Legend'];

/** Put a journal in the store, like the app does (the look of the ranks follows it). */
function use(name: string | undefined, style?: 'journal' | 'rl') {
  const data = createDefaultData();
  createSeason(data, 20, '2026-03-01', 60);
  if (name) data.profile = { name };
  if (style) data.settings.rankStyle = style;
  useStore.setState({ data });
  (useStore.getInitialState() as any).data = data;
  return data;
}
const html = (el: any, props: object = {}) => renderToStaticMarkup(createElement(el, props));

afterEach(() => {
  use(undefined);
});

describe('the Rocket League look', () => {
  it("is off by default: the journal's own ranks", () => {
    use(TESTER_NAME);
    expect(rankStyle()).toBe('journal');
    expect(rankDef(10).name).toBe('Kami!');
  });

  it('changes the names, titles and colours, not the rules, and goes back', () => {
    const rules = RANKS.map((r) => [r.level, r.avg, r.avgGames, r.hold]);
    const colors = { ...TITLE_COLORS };
    use(TESTER_NAME, 'rl');
    expect(RANKS.map((r) => r.name)).toEqual(RL);
    expect(RANKS.map((r) => [r.level, r.avg, r.avgGames, r.hold])).toEqual(rules);
    expect(reachText(rankDef(3))).toContain('25 min');
    expect(titleText(21, 10)).toBe('SEASON 21 SUPERSONIC LEGEND');
    expect(TITLE_COLORS).not.toEqual(colors);
    expect(html(TitleText, { level: 7, text: 'x' })).toContain('pt-rl-7');
    use(TESTER_NAME, 'journal');
    expect(rankDef(7).name).toBe('Warrior');
    expect(TITLE_COLORS).toEqual(colors);
    expect(html(TitleText, { level: 7, text: 'x' })).toContain('ptitle pt-7');
  });

  it("is only for the owner's profile name", () => {
    for (const name of [TESTER_NAME, 'Ascend!', 'ASCEND!', ' ascend! ']) expect(canUseRlRanks(name)).toBe(true);
    for (const name of [undefined, '', 'Ascend', 'Someone']) expect(canUseRlRanks(name)).toBe(false);
    expect(wantedRankStyle(use('Someone', 'rl'))).toBe('journal');
    expect(rankDef(10).name).toBe('Kami!');
    expect(html(RankStyleSetting)).toBe('');
    use(TESTER_NAME);
    expect(html(RankStyleSetting)).toContain('Rank names and logos');
  });

  it('every emblem draws, with every piece it refers to', () => {
    use(TESTER_NAME, 'rl');
    for (const r of RANKS) {
      const out = html(RankEmblem, { level: r.level, size: 64 });
      expect(out).toContain(`aria-label="${r.name}"`);
      expect(out).not.toMatch(/NaN|undefined|Infinity/);
      const ids = new Set([...out.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
      for (const m of out.matchAll(/url\(#([^)]+)\)|href="#([^"]+)"/g)) expect(ids.has(m[1] ?? m[2])).toBe(true);
    }
  });

  it('the Ranks page uses the new names everywhere', () => {
    use(TESTER_NAME, 'rl');
    const page = html(RanksPage);
    for (const name of RL) expect(page).toContain(name);
    for (const old of ['Not Invested', 'Casual', 'Rookie Trainer', 'Enthusiast', 'Journeyman', 'Passionate', 'Warrior', 'Possessed', 'Ascended', 'Kami!']) expect(page).not.toContain(old);
  });

  it('is kept when saved; anything else is dropped', () => {
    const data = createDefaultData();
    data.settings.rankStyle = 'rl';
    expect(normalizeData(JSON.parse(JSON.stringify(data))).settings.rankStyle).toBe('rl');
    (data.settings as any).rankStyle = 'oops';
    expect(normalizeData(JSON.parse(JSON.stringify(data))).settings.rankStyle).toBeUndefined();
  });
});
