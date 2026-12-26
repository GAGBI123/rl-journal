// 1.44: the leaderboard uses the journal's profile name, and players can open each other's profile.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason } from '../src/renderer/lib/journal';
import { leaderboardSummary } from '../src/renderer/lib/leaderboard';
import { todayISO } from '../src/renderer/lib/dates';
import { cleanProfile } from '../server/worker';
import type { LbPlayer, LbProfile, LbSummary } from '../src/shared/leaderboard';
import { PlayerProfile } from '../src/renderer/pages/PlayerPage';
import { online, pc, rows } from './leaderboardOnline';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const PICTURE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const profile: LbProfile = { picture: PICTURE, title: { level: 7, season: 24 }, activities: [{ name: 'Free play', minutes: 150 }, { name: 'Aerials', minutes: 20 }] };
const today = new Date().toISOString().slice(0, 10);
const summary = (name: string, x: Partial<LbSummary> = {}): LbSummary => ({ level: 7, name, profile, days: [{ date: '2020-01-01', minutes: 600, games: 2, wins: 1, losses: 1 }, { date: today, minutes: 125, games: 1, wins: 1, losses: 0 }], ...x });
const open = async (p: ReturnType<typeof pc>, name: string) => (await p.lb.player(name)) as LbPlayer & { error?: string };

describe('one name', () => {
  it('follows the name of the Profile page', async () => {
    const { s, lb } = pc(online());
    await lb.join('Me');
    await lb.update(summary('Me'));
    await lb.update(summary('New me'));
    expect(lb.status()).toMatchObject({ name: 'New me', nameTaken: undefined });
    expect((await rows(lb)).map((r) => r.name)).toEqual(['New me']);
    // No name in the journal any more: the last one stays, and nothing is asked again and again.
    const n = s.calls.filter((c) => c === '/join').length;
    await lb.update(summary('New me', { name: undefined }));
    await lb.update(summary('New me'));
    expect(s.calls.filter((c) => c === '/join')).toHaveLength(n);
  });

  it('keeps the old name and still sends the scores when the new one is taken', async () => {
    const o = online();
    await pc(o).lb.join('Sam');
    const { s, lb } = pc(o, '100002');
    await lb.join('Me');
    await lb.update(summary('sam'));
    await lb.update(summary('sam', { level: 8 }));
    expect(lb.status()).toMatchObject({ state: 'joined', name: 'Me', nameTaken: 'sam', error: undefined });
    expect(s.calls.filter((c) => c === '/join')).toHaveLength(2);
    expect((await rows(lb)).find((r) => r.me)).toMatchObject({ name: 'Me', hours: 12, level: 8 });
    await lb.update(summary('Me'));
    expect(lb.status().nameTaken).toBeUndefined();
  });
});

describe('profiles', () => {
  it('shows a profile to other players', async () => {
    const o = online();
    const sam = pc(o);
    const me = pc(o, '100002');
    await sam.lb.join('Sam');
    await sam.lb.update(summary('Sam'));
    expect((await open(me, 'Sam')).error).toBeTruthy();
    await me.lb.join('Me');
    const p = await open(me, 'sam');
    expect(p).toEqual({
      name: 'Sam', level: 7, me: false, joined: today, shared: true, picture: PICTURE, title: { level: 7, season: 24 },
      season: { hours: 2, games: 1, wins: 1, losses: 0 }, all: { hours: 12, games: 3, wins: 2, losses: 1 },
      activities: [{ name: 'Free play', hours: 2 }, { name: 'Aerials', hours: 0 }],
    });
    expect(JSON.stringify(p)).not.toContain('100001');
    expect((await open(sam, 'Sam')).me).toBe(true);
    // The same profile isn't sent twice.
    await sam.lb.update(summary('Sam', { level: 8 }));
    expect(sam.s.calls.filter((c) => c === '/profile')).toHaveLength(1);
    o.db.exec("UPDATE players SET hidden = 1 WHERE name = 'Sam'");
    expect((await open(me, 'Sam')).error).toContain("isn't on the leaderboard");
  });

  it('can be hidden, and stays hidden after signing in again', async () => {
    const o = online();
    const { s, lb, ...rest } = pc(o);
    await lb.join('Me');
    await lb.update(summary('Me'));
    s.online = false;
    expect(await lb.setShare(false)).toMatchObject({ share: true, error: expect.stringContaining('still shows') });
    s.online = true;
    expect(await lb.setShare(false)).toMatchObject({ share: false, error: undefined });
    await lb.update(summary('Me', { level: 9 }));
    const hidden = await open({ s, lb, ...rest }, 'Me');
    expect(hidden).toMatchObject({ shared: false, level: 9, activities: [] });
    expect(hidden.picture).toBeUndefined();
    await lb.signOut();
    expect(await lb.join('Me')).toMatchObject({ state: 'joined', share: false });
    expect(await lb.setShare(true)).toMatchObject({ share: true });
    expect((await open({ s, lb, ...rest }, 'Me')).picture).toBe(PICTURE);
  });

  it('sends no profile for players who joined before there were any, until they say so', async () => {
    const o = online();
    const first = pc(o);
    await first.lb.join('Me');
    const { share: _share, ...old } = first.s.file!;
    const { s, lb } = pc(o, '100001', old);
    await lb.update(summary('Me'));
    expect(lb.status()).toMatchObject({ state: 'joined', share: false });
    expect(s.calls).not.toContain('/profile');
    await lb.setShare(true);
    expect(s.calls).toContain('/profile');
  });

  it('only takes what belongs in a profile', () => {
    expect(cleanProfile({ picture: 'https://evil.test/x.png', title: { level: 3, season: 1 }, activities: 'x' })).toEqual({ picture: null, title: null, activities: [] });
    expect(cleanProfile({ picture: 'data:image/svg+xml;base64,AAAA' }).picture).toBeNull();
    expect(cleanProfile({ picture: `data:image/png;base64,${'A'.repeat(200_000)}` }).picture).toBeNull();
    expect(cleanProfile({ activities: [...Array(20)].map((_, i) => ({ name: `a${i}\n`, minutes: 5 })) }).activities).toHaveLength(8);
    expect(cleanProfile(undefined)).toEqual({ picture: null, title: null, activities: [] });
  });

  it('is made from the journal without notes', () => {
    const data = createDefaultData();
    data.profile = { name: ' Ascènd! ', picture: PICTURE, title: 'tester:10' };
    const season = createSeason(data, 24, todayISO(), 10);
    addToDay(season.days[0], { activityId: 'act-freeplay', measure: 'time', minutes: 90, note: 'private words' }, true, { by: 'timer' });
    const s = leaderboardSummary(data, todayISO());
    expect(s).toMatchObject({ name: 'Ascènd!', profile: { picture: PICTURE, title: { level: 10, season: 24 }, activities: [{ minutes: 90 }] } });
    expect(JSON.stringify(s)).not.toContain('private words');
  });

  it('draws the page', () => {
    const totals = { hours: 12, games: 3, wins: 2, losses: 1 };
    const p: LbPlayer = { name: 'Sam', level: 8, me: false, joined: '2026-12-26', season: totals, all: totals, shared: true, picture: PICTURE, title: { level: 7, season: 24 }, activities: [{ name: 'Free play', hours: 2 }, { name: 'Aerials', hours: 0 }] };
    const html = renderToStaticMarkup(createElement(PlayerProfile, { p }));
    for (const t of ['Sam', 'Possessed', 'SEASON 24 WARRIOR', PICTURE, '67%', '2 h', 'under 1 h']) expect(html).toContain(t);
    expect(html).not.toMatch(/average|NaN|undefined/i);
    expect(renderToStaticMarkup(createElement(PlayerProfile, { p: { ...p, shared: false, activities: [] } }))).toContain('Sam doesn&#x27;t show this');
  });
});
