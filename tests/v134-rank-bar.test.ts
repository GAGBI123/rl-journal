// 1.34: the bar toward the next rank only covers what's left after the rank you hold.
import { describe, expect, it } from 'vitest';
import { climbShare, RANKS } from '../src/renderer/lib/ranks';

describe('progress from the rank you hold to the next', () => {
  it('Passionate (60) to Grinder (75): the 15 min in between are the whole bar', () => {
    expect(climbShare(60, 60, 75)).toBe(0);
    expect(climbShare(67.5, 60, 75)).toBe(0.5);
    expect(climbShare(75, 60, 75)).toBe(1);
  });

  it('stays between 0 and 1, also when the average fell under the rank you hold', () => {
    expect(climbShare(56, 60, 75)).toBe(0);
    expect(climbShare(200, 60, 75)).toBe(1);
    expect(climbShare(undefined, 60, 75)).toBe(0);
  });

  it('starts from nothing when the rank you hold has no average', () => {
    expect(climbShare(10, undefined, 15)).toBeCloseTo(2 / 3);
  });

  it('every rank up starts a new bar at 0%', () => {
    for (let i = 1; i < RANKS.length - 1; i++) expect(climbShare(RANKS[i].avg, RANKS[i].avg, RANKS[i + 1].avg)).toBe(0);
  });
});
