// 1.40 (owner's wish): the ranks can also look like Rocket League's: Wood, Bronze … Supersonic Legend, with their own
// emblems (components/RlEmblems.tsx). Only the names, colours and emblems change: the rules, levels and everything saved
// stay the same. The journal's own ranks are the default. For now only the owner's profile name can switch it on.
//
// The names and colours are swapped inside RANKS / TITLE_COLORS themselves, so every page, text and notification that
// uses rankDef() follows along. The store does that whenever the journal changes, before React draws.
import type { AppData } from '../../shared/model';
import { RANKS } from './ranks';
import { TESTER_NAME, TITLE_COLORS } from './titles';

export type RankStyle = 'journal' | 'rl';

/** By level 1 … 10. Rocket League's list is one shorter, so the first two are both Wood. */
const RL_LOOK: { name: string; colors: [string, string, string] }[] = [
  { name: 'Wood', colors: ['#c79a6b', '#573417', '#e8bd88'] },
  { name: 'Wood', colors: ['#c79a6b', '#573417', '#e8bd88'] },
  { name: 'Bronze', colors: ['#e0935a', '#6d3512', '#ffd2a6'] },
  { name: 'Silver', colors: ['#cfd8e2', '#5d6878', '#ffffff'] },
  { name: 'Gold', colors: ['#ffd04a', '#935a00', '#fff6bf'] },
  { name: 'Platinum', colors: ['#6be6e6', '#0d6b78', '#e2ffff'] },
  { name: 'Diamond', colors: ['#5aa6ff', '#0c3a9c', '#e0f1ff'] },
  { name: 'Champion', colors: ['#c08bff', '#4a158f', '#f3dcff'] },
  { name: 'Grand Champion', colors: ['#ff4a55', '#7a0618', '#ffd98a'] },
  { name: 'Supersonic Legend', colors: ['#f0d4ff', '#8a3fd0', '#ffffff'] },
];
const RL_TITLE_COLORS: Record<number, string> = { 7: '#5aa6ff', 8: '#b878ff', 9: '#ff3b48', 10: '#e9b8ff' };

const JOURNAL_LOOK = RANKS.map((r) => ({ name: r.name, colors: r.colors }));
const JOURNAL_TITLE_COLORS = { ...TITLE_COLORS };

let current: RankStyle = 'journal';

/** The look the ranks have right now. */
export const rankStyle = () => current;

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Whether this profile name may switch to the Rocket League look (the owner's name, with or without the accent). */
export function canUseRlRanks(name: string | undefined) {
  return !!name && plain(name) === plain(TESTER_NAME);
}

/** The look this journal asks for (back to the journal's own ranks when the profile name can't use the other). */
export function wantedRankStyle(data: AppData): RankStyle {
  return data.settings.rankStyle === 'rl' && canUseRlRanks(data.profile?.name) ? 'rl' : 'journal';
}

export function setRankStyle(style: RankStyle) {
  if (style === current) return;
  current = style;
  const look = style === 'rl' ? RL_LOOK : JOURNAL_LOOK;
  RANKS.forEach((r, i) => Object.assign(r, look[i]));
  Object.assign(TITLE_COLORS, style === 'rl' ? RL_TITLE_COLORS : JOURNAL_TITLE_COLORS);
}
