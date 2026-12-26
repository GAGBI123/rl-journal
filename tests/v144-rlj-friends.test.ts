// 1.44: friends are RL Journal players, recognized in games on every Rocket League account they connected.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AppData, LiveMatchResult } from '../src/shared/model';
import type { LbSummary } from '../src/shared/leaderboard';
import { createDefaultData, createSeason, normalizeData } from '../src/renderer/lib/journal';
import { todayISO } from '../src/renderer/lib/dates';
import { applyLiveMatch } from '../src/renderer/lib/sync';
import { leaderboardProfile } from '../src/renderer/lib/leaderboard';
import { addFriend, addPlayer, applyRecognized, connectFriend, friendRecord, playedText, playersToAdd, seenAccounts, setMatchFriends } from '../src/renderer/lib/friends';
import { online, pc } from './leaderboardOnline';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});
import { useStore } from '../src/renderer/store';
import { recognizeMatch } from '../src/renderer/lib/recognize';
import { FriendsPage } from '../src/renderer/pages/FriendsPage';
import { PlayedWith } from '../src/renderer/components/AddPlayer';

let games = 0;
/** A game on this PC: [name, account id, team] for everybody else; team 0 is yours. */
function play(data: AppData, others: [string, string, number][], playlistId = 11, won = true) {
  const stats = { score: 100, goals: 1, assists: 0, saves: 0, shots: 1, demos: 0 };
  const result: LiveMatchResult = {
    guid: `G${++games}`,
    playlistId,
    endedAt: new Date(Date.now() - 100_000 + games * 1000).toISOString(),
    teams: [
      { teamNum: 0, score: won ? 3 : 1 },
      { teamNum: 1, score: won ? 1 : 3 },
    ],
    winnerTeamNum: won ? 0 : 1,
    players: [{ name: 'Me', primaryId: 'Epic|me|0', teamNum: 0, ...stats }, ...others.map(([name, primaryId, teamNum]) => ({ name, primaryId, teamNum, ...stats }))],
    localPlayer: { name: 'Me', primaryId: 'Epic|me|0', teamNum: 0 },
  } as LiveMatchResult;
  const out = applyLiveMatch(data, result);
  expect(out.logged).toBe(true);
  return { match: data.matches[data.matches.length - 1], note: out.notification! };
}
const setup = () => {
  const data = createDefaultData();
  createSeason(data, 24, todayISO(), 10);
  return data;
};
const summary = (accounts: string[]): LbSummary => ({ level: 3, days: [], profile: { activities: [], accounts } });
const SAM = { id: 'tag-sam', name: 'Sam' };
const [A, B] = ['Epic|sam-main|0', 'Steam|765|0'];

describe('connected accounts', () => {
  it('finds a player by any of their accounts, without the server learning an account id', async () => {
    const o = online();
    const sam = pc(o);
    const me = pc(o, '100002');
    await sam.lb.join('Sam');
    await sam.lb.update(summary([A, B]));
    await me.lb.join('Me');
    await me.lb.update(summary(['Epic|me|0']));
    const found = (await me.lb.recognize(['STEAM|765|0', A, 'Epic|stranger|0', 'Epic|me|0']))!;
    expect(found.map((f) => [f.account, f.name]).sort()).toEqual([[A, 'Sam'], ['STEAM|765|0', 'Sam']]);
    expect(new Set(found.map((f) => f.id)).size).toBe(1);
    const p = await me.lb.player('sam');
    expect(p).toMatchObject({ name: 'Sam', tag: found[0].id });
    expect(found[0].id).not.toContain('100001');
    const stored = JSON.stringify([o.db.prepare('SELECT * FROM accounts').all(), o.db.prepare('SELECT * FROM tags').all()]);
    for (const secret of ['sam-main', '765', 'stranger']) expect(stored).not.toContain(secret);
    // Same player under a new name.
    await sam.lb.update({ ...summary([A]), name: 'Sammy' });
    expect(await me.lb.recognize([A, B])).toEqual([{ account: A, id: found[0].id, name: 'Sammy' }]);
  });

  it('stops when the player hides, is hidden or leaves', async () => {
    const o = online();
    const sam = pc(o);
    const me = pc(o, '100002');
    await sam.lb.join('Sam');
    await sam.lb.update(summary([A]));
    await me.lb.join('Me');
    o.db.exec('UPDATE players SET hidden = 1 WHERE id = (SELECT player_id FROM accounts)');
    expect(await me.lb.recognize([A])).toEqual([]);
    o.db.exec('UPDATE players SET hidden = 0');
    expect(await me.lb.recognize([A])).toHaveLength(1);
    await sam.lb.setShare(false);
    expect(await me.lb.recognize([A])).toEqual([]);
    expect(await me.lb.player('Sam')).not.toHaveProperty('tag');
    // Not connected yourself: nothing is asked.
    const n = sam.s.calls.length;
    expect(await sam.lb.recognize([A])).toBeNull();
    expect(sam.s.calls).toHaveLength(n);
    await sam.lb.setShare(true);
    expect(await me.lb.recognize([A])).toHaveLength(1);
    await sam.lb.leave();
    for (const t of ['accounts', 'tags']) expect(o.db.prepare('SELECT * FROM ' + t).all()).toEqual([]);
  });

  it('gives an account to one player only', async () => {
    const o = online();
    const sam = pc(o);
    const other = pc(o, '100002');
    await sam.lb.join('Sam');
    await sam.lb.update(summary([A]));
    await other.lb.join('Other');
    await other.lb.update(summary([A, B]));
    expect(other.lb.status().accountTaken).toBe(true);
    const third = pc(o, '100003');
    await third.lb.join('Third');
    expect((await third.lb.recognize([A, B]))!.map((f) => f.name).sort()).toEqual(['Other', 'Sam']);
    await other.lb.update(summary([B]));
    expect(other.lb.status().accountTaken).toBeUndefined();
  });

  it('asks in parts', async () => {
    const { s, lb } = pc(online());
    await lb.join('Me');
    expect(await lb.recognize([...Array(1100)].map((_, i) => `Epic|p${i}|0`))).toEqual([]);
    expect(s.calls.filter((c) => c === '/recognize')).toHaveLength(3);
  });

  it('connects your own accounts from the journal', () => {
    const data = setup();
    play(data, [['X', 'Epic|x|0', 1]]);
    expect(leaderboardProfile(data, todayISO()).accounts).toEqual(['Epic|me|0']);
    data.accounts[0].liveGame = false;
    expect(leaderboardProfile(data, todayISO()).accounts).toEqual([]);
  });
});

describe('games with RL Journal players', () => {
  it('adds up all games with a friend, whatever account they played on', () => {
    const data = setup();
    play(data, [['SamMain', A, 0], ['X', 'Epic|x|0', 1]]);
    play(data, [['SamAlt', B, 0], ['Y', 'Epic|y|0', 1]], 11, false);
    play(data, [['SamAlt', B, 1], ['Bot', 'Unknown|0|0', 1]], 10);
    const priv = play(data, [['SamAlt', B, 1]], 6, false).match;
    play(data, [['X', 'Epic|x|0', 1]]);
    expect(seenAccounts(data.matches).sort()).toEqual([A, B, 'Epic|x|0', 'Epic|y|0'].sort());
    applyRecognized(data, [A, B], [A, B].map((account) => ({ account, ...SAM })));
    expect(playedText(data, data.matches[0])).toBe('with Sam');
    expect(playedText(data, data.matches[2])).toBe('vs Sam');
    expect(playersToAdd(data)).toEqual([{ ...SAM, games: 4 }]);
    const sam = addPlayer(data, SAM);
    expect(addPlayer(data, SAM)).toBe(sam);
    expect(playersToAdd(data)).toEqual([]);
    expect(priv.friendIds).toEqual([sam.id]);
    expect(friendRecord(data, sam)).toMatchObject({ wins: 0, losses: 1, mates: { games: 2, wins: 1, losses: 1 }, online: { games: 1, wins: 1, losses: 0 } });
    expect(friendRecord(data, sam).all).toHaveLength(4);
    // The next game says so right away.
    expect(play(data, [['SamAlt', B, 0], ['X', 'Epic|x|0', 1]]).note.body).toContain('with Sam');
    const again = normalizeData(JSON.parse(JSON.stringify(data)));
    expect(friendRecord(again, again.friends![0]).all).toHaveLength(5);
    expect(again.rljPlayers).toEqual(data.rljPlayers);
  });

  it('keeps friends from before, and connects them', () => {
    const data = setup();
    const { match } = play(data, [['SamMain', A, 1]], 6);
    const old = addFriend(data, 'My buddy')!;
    setMatchFriends(data, match.id, [old.id]);
    // Recognized by the account they already had: connected by itself, under your own name for them.
    applyRecognized(data, [A], [{ account: A, ...SAM }]);
    expect(old).toMatchObject({ playerId: SAM.id, name: 'My buddy' });
    expect(addPlayer(data, SAM)).toBe(old);
    const alex = addFriend(data, 'Alex')!;
    expect(connectFriend(data, alex.id, SAM)).toBe(false);
    expect(addPlayer(data, { id: 'tag-alex', name: 'alex' })).toBe(alex);
    expect(data.friends).toHaveLength(2);
  });

  it('follows new names, and forgets players who disconnected but not friends', () => {
    const data = setup();
    play(data, [['S', A, 0], ['T', B, 1]]);
    applyRecognized(data, [A, B], [{ account: A, ...SAM }, { account: B, id: 'tag-t', name: 'Tom' }]);
    const sam = addPlayer(data, SAM);
    applyRecognized(data, [A, B], [{ account: A, id: SAM.id, name: 'Sammy' }]);
    expect(sam.name).toBe('Sammy');
    expect(playedText(data, data.matches[0])).toBe('with Sammy');
    applyRecognized(data, [A, B], []);
    expect(data.rljPlayers).toBeUndefined();
    expect(friendRecord(data, sam).all).toHaveLength(1);
  });
});

describe('in the app', () => {
  let data: AppData;
  beforeEach(() => {
    data = setup();
    (window as any).rlj = { saveData: () => undefined, leaderboardRecognize: vi.fn(async (ids: string[]) => ids.filter((x) => x === A).map((account) => ({ account, ...SAM }))) };
    useStore.setState({ data, leaderboard: { state: 'joined', share: true } });
    Object.assign(useStore.getInitialState(), { data, leaderboard: { state: 'joined', share: true } });
  });

  it('says once when an RL Journal player was in the game', async () => {
    const { match } = play(data, [['S', A, 0], ['X', 'Epic|x|0', 1]]);
    expect(await recognizeMatch(match.id)).toMatchObject({ title: 'You played with Sam', page: 'friends' });
    const { match: next } = play(useStore.getState().data, [['S', A, 0]]);
    expect(await recognizeMatch(next.id)).toBeUndefined();
  });

  it('asks nothing while you are not connected', async () => {
    const { match } = play(data, [['S', A, 0]]);
    useStore.setState({ leaderboard: { state: 'joined', share: false } });
    expect(await recognizeMatch(match.id)).toBeUndefined();
    expect((window as any).rlj.leaderboardRecognize).not.toHaveBeenCalled();
  });

  it('draws the Friends page', () => {
    const { match } = play(data, [['S', A, 0], ['T', B, 1]]);
    applyRecognized(data, [A, B], [{ account: A, ...SAM }, { account: B, id: 'tag-t', name: 'Tom' }]);
    addPlayer(data, SAM);
    const html = renderToStaticMarkup(createElement(FriendsPage));
    for (const t of ['Their RL Journal name', 'RL Journal players in your games', 'Tom', '1 game together', '1 game as teammates']) expect(html).toContain(t);
    expect(renderToStaticMarkup(createElement(PlayedWith, { match }))).toContain('with Sam, vs Tom');
    useStore.getInitialState().leaderboard = { state: 'out' };
    expect(renderToStaticMarkup(createElement(FriendsPage))).toContain('Join on the Leaderboard page');
  });
});
