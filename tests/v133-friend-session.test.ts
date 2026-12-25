// 1.33: choose who you played against for a whole session at once.
import { describe, expect, it } from 'vitest';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { addFriend, deleteFriend, newMatchFriends, sessionFriends, setDayFriends, setFriendSession } from '../src/renderer/lib/friends';
import type { MatchRecord } from '../src/shared/model';

const DAY = '2026-12-24';
const player = (id: string) => ({ name: id, primaryId: `Epic|${id}|0` });
const match = (id: string, dayId: string, opp: string, playlistId = 6): MatchRecord => ({
  id, dayId, playlistId, at: `${DAY}T10:00:00Z`, date: DAY, seasonId: 's', entryId: 'e', activityId: 'a', mode: 'Private Match', result: 'win', source: 'game', opponents: [player(opp)],
});
function setup() {
  const data = createDefaultData();
  const sam = addFriend(data, 'Sam')!;
  const alex = addFriend(data, 'Alex')!;
  return { data, sam, alex };
}

describe('a whole session', () => {
  it("marks the day's private matches without a friend, and nothing else", () => {
    const { data, sam, alex } = setup();
    data.matches = [match('1', 'd1', 'sam'), match('2', 'd1', 'other'), match('3', 'd1', 'x'), match('4', 'd2', 'y'), match('5', 'd1', 'z', 10)];
    data.matches[2].friendIds = [alex.id];
    expect(setDayFriends(data, '1', [sam.id])).toBe(true);
    expect(data.matches.map((m) => m.friendIds)).toEqual([[sam.id], [sam.id], [alex.id], undefined, undefined]);
    // Only the player of the chosen game is remembered.
    expect(sam.primaryIds).toEqual(['Epic|sam|0']);
  });

  it('fills in new matches that day, unless another friend is recognized', () => {
    const { data, sam, alex } = setup();
    alex.primaryIds = ['Epic|alex|0'];
    expect(newMatchFriends(data, [player('new')], DAY)).toBeUndefined();
    setFriendSession(data, [sam.id], DAY);
    expect(newMatchFriends(data, [player('new')], DAY)).toEqual([sam.id]);
    expect(newMatchFriends(data, [player('alex')], DAY)).toEqual([alex.id]);
    expect(newMatchFriends(data, [player('new')], '2026-12-25')).toBeUndefined();
    setFriendSession(data, [sam.id, alex.id], DAY);
    expect(newMatchFriends(data, [player('alex'), player('new')], DAY)).toEqual([sam.id, alex.id]);
    setFriendSession(data, [], DAY);
    expect(data.settings.friendSession).toBeUndefined();
  });

  it('is saved, and cleaned when the friend is gone', () => {
    const { data, sam } = setup();
    setFriendSession(data, [sam.id], DAY);
    expect(sessionFriends(normalizeData(JSON.parse(JSON.stringify(data))), DAY)).toEqual([sam.id]);
    const broken = JSON.parse(JSON.stringify(data));
    broken.settings.friendSession = { friendIds: ['gone'], date: DAY };
    expect(normalizeData(broken).settings.friendSession).toBeUndefined();
    deleteFriend(data, sam.id);
    expect(data.settings.friendSession).toBeUndefined();
  });
});
