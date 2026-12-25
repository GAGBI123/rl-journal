// 1.32: who a private match was played against, and the records against friends.
import { describe, expect, it } from 'vitest';
import { createDefaultData, createSeason, normalizeData } from '../src/renderer/lib/journal';
import { todayISO } from '../src/renderer/lib/dates';
import { applyLiveMatch } from '../src/renderer/lib/sync';
import { addFriend, countByHand, deleteFriend, friendRecord, friendRecords, matchesWithoutFriend, renameFriend, setMatchFriends } from '../src/renderer/lib/friends';
import type { AppData, LiveMatchResult } from '../src/shared/model';

const stats = { score: 100, goals: 1, assists: 0, saves: 0, shots: 2, demos: 0 };
let n = 0;
function play(data: AppData, mine: number, theirs: number, opponents: [string, string][] = [['SamRL', 'Epic|sam|0']], playlistId = 6) {
  const at = new Date(Date.now() + ++n * 1000).toISOString();
  const result: LiveMatchResult = {
    guid: `F${n}`,
    endedAt: at,
    playlistId,
    leftEarly: false,
    overtime: false,
    winnerTeamNum: mine > theirs ? 0 : 1,
    teams: [
      { teamNum: 0, score: mine },
      { teamNum: 1, score: theirs },
    ],
    players: [
      { name: 'Me', primaryId: 'Epic|me|0', teamNum: 0, ...stats },
      ...opponents.map(([name, primaryId]) => ({ name, primaryId, teamNum: 1, ...stats })),
    ],
    localPlayer: { name: 'Me', primaryId: 'Epic|me|0', teamNum: 0 },
  };
  const out = applyLiveMatch(data, result);
  expect(out.logged).toBe(true);
  return { match: data.matches[data.matches.length - 1], note: out.notification! };
}
function setup() {
  const data = createDefaultData();
  createSeason(data, 40, todayISO(), 10);
  return data;
}

describe('friends', () => {
  it('chooses who a private match was against, then recognizes them', () => {
    const data = setup();
    const first = play(data, 3, 1);
    const second = play(data, 0, 2);
    expect(first.match.opponents).toEqual([{ name: 'SamRL', primaryId: 'Epic|sam|0' }]);
    expect(first.match.friendIds).toBeUndefined();
    expect(first.note.page).toBe('friends');
    expect(matchesWithoutFriend(data)).toHaveLength(2);
    const sam = addFriend(data, ' Sam ')!;
    expect(setMatchFriends(data, first.match.id, [sam.id])).toBe(true);
    // The other game against the same player is filled in, and so is the next one.
    expect(second.match.friendIds).toEqual([sam.id]);
    const third = play(data, 5, 2);
    expect(third.match.friendIds).toEqual([sam.id]);
    expect(third.note.page).toBeUndefined();
    expect(third.note.body).toContain('vs Sam, now 2–1');
    expect(friendRecord(data, sam)).toMatchObject({ wins: 2, losses: 1, goalsFor: 8, goalsAgainst: 5, streak: { result: 'win', count: 1 } });
    expect(matchesWithoutFriend(data)).toHaveLength(0);
  });

  it('only private matches have an opponent', () => {
    const data = setup();
    const { match, note } = play(data, 2, 1, undefined, 10);
    expect(match.opponents).toBeUndefined();
    expect(note.page).toBeUndefined();
    expect(setMatchFriends(data, match.id, [addFriend(data, 'Sam')!.id])).toBe(false);
  });

  it('counts for every friend in a bigger game, without guessing who is who', () => {
    const data = setup();
    const { match } = play(data, 1, 4, [['A', 'Epic|a|0'], ['B', 'Epic|b|0']]);
    const a = addFriend(data, 'Alex')!;
    const b = addFriend(data, 'Bo')!;
    setMatchFriends(data, match.id, [a.id, b.id]);
    expect(friendRecords(data).map((r) => [r.friend.name, r.wins, r.losses])).toEqual([['Alex', 0, 1], ['Bo', 0, 1]]);
    expect(a.primaryIds).toEqual([]);
  });

  it('never links a bot, and a cleared game stays cleared', () => {
    const data = setup();
    const { match } = play(data, 1, 0, [['Bot', 'Unknown|0|0']]);
    const sam = addFriend(data, 'Sam')!;
    setMatchFriends(data, match.id, [sam.id]);
    expect(sam.primaryIds).toEqual([]);
    setMatchFriends(data, match.id, []);
    expect(matchesWithoutFriend(data)).toHaveLength(0);
    expect(friendRecord(data, sam)).toMatchObject({ wins: 0, losses: 0 });
  });

  it('keeps score when wins and losses are not tracked in the journal', () => {
    const data = setup();
    data.settings.trackResultsGames = false;
    const { match } = play(data, 4, 1);
    const sam = addFriend(data, 'Sam')!;
    setMatchFriends(data, match.id, [sam.id]);
    expect(match.result).toBe('unknown');
    expect(friendRecord(data, sam)).toMatchObject({ wins: 1, losses: 0 });
  });

  it('adds by hand, renames and removes', () => {
    const data = setup();
    const { match } = play(data, 1, 0);
    const sam = addFriend(data, 'Sam')!;
    expect(addFriend(data, 'sam')).toBe(sam);
    expect(addFriend(data, '  ')).toBeNull();
    setMatchFriends(data, match.id, [sam.id]);
    countByHand(data, sam.id, 'loss', 1);
    countByHand(data, sam.id, 'loss', 1);
    countByHand(data, sam.id, 'win', -1);
    expect(friendRecord(data, sam)).toMatchObject({ wins: 1, losses: 2 });
    addFriend(data, 'Alex');
    expect(renameFriend(data, sam.id, 'ALEX')).toBe(false);
    expect(renameFriend(data, sam.id, 'Sammy')).toBe(true);
    deleteFriend(data, sam.id);
    expect(data.matches).toHaveLength(1);
    expect(match.friendIds).toBeUndefined();
  });

  it('survives saving and loading, and cleans broken files', () => {
    const data = setup();
    const { match } = play(data, 1, 0);
    const sam = addFriend(data, 'Sam')!;
    setMatchFriends(data, match.id, [sam.id]);
    const raw = JSON.parse(JSON.stringify(data));
    expect(friendRecords(normalizeData(raw))[0]).toMatchObject({ wins: 1, losses: 0 });
    const broken = JSON.parse(JSON.stringify(data));
    broken.friends = [null, { id: 'x' }, { id: 'y', name: 'Yo', extraWins: -3, primaryIds: 'no' }];
    const out = normalizeData(broken);
    expect(out.friends).toMatchObject([{ id: 'y', name: 'Yo', primaryIds: [] }]);
    expect(out.friends![0].extraWins).toBeUndefined();
    expect(out.matches[0].friendIds).toBeUndefined();
    expect(normalizeData({ version: 3, seasons: [] }).friends).toBeUndefined();
  });
});
