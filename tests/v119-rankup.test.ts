// 1.19: the "Congratulations!" rank-up screen and the redrawn Possessed, Ascended and Kami! emblems.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RankEmblem } from '../src/renderer/components/RankEmblem';
import { useStore } from '../src/renderer/store';
import { RANKS } from '../src/renderer/lib/ranks';

// The store adds a 'save before closing' listener to the app window when it loads: give it a stand-in.
vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const svg = (level: number) => renderToStaticMarkup(createElement(RankEmblem, { level, size: 64 }));

describe('rank emblems', () => {
  it.each(RANKS.map((r) => r.level))('emblem %i draws without broken numbers or missing pieces', (level) => {
    const out = svg(level);
    expect(out.startsWith('<svg')).toBe(true);
    expect(out).not.toMatch(/NaN|undefined|Infinity/);
    // Every gradient, clip, filter or shape an emblem points to is drawn in that same emblem.
    const ids = new Set([...out.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    const refs = [...out.matchAll(/url\(#([^)]+)\)|href="#([^"]+)"/g)].map((m) => m[1] ?? m[2] ?? '');
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(ids.has(ref)).toBe(true);
  });

  it('ids inside one emblem are all different', () => {
    for (const r of RANKS) {
      const ids = [...svg(r.level).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('Ascended and Kami! have a wing on each side (one drawn, one mirrored)', () => {
    // 1.47 (drawn sharper): Ascended = 9 long + 7 short feathers, Kami! = 9 red + 6 white ones; each feather is
    // 3 paths (shape, lit half, spine). (1.25: Journeyman came in below them, so they're ranks 9 and 10.)
    for (const [level, feathers] of [
      [9, 16],
      [10, 15],
    ]) {
      const out = svg(level);
      expect(out).toContain('<use');
      expect(out).toContain('matrix(-1 0 0 1 64 0)');
      const wing = out.slice(out.indexOf('W"'), out.indexOf('<use'));
      expect(wing.match(/<path /g)?.length).toBe(feathers * 3);
    }
  });

  it('1.19.2: Kami!\'s medal has petals round a bright star instead of the shrine gate', () => {
    const out = svg(10);
    expect(out).toMatch(/fill="url\(#\w+pb\)"/);
    expect(out).toMatch(/fill="url\(#\w+pf\)"/);
    expect(out).toContain('d="M32 35.5 L'); // the cut star in the middle (1.47)
    expect(out).not.toContain('<rect x="27.1"');
  });

  it('Possessed has two glowing eyes and the cracks of light', () => {
    const out = svg(8);
    expect(out.match(/<ellipse /g)?.length).toBe(6);
    expect(out).toContain('scale(0.08)');
  });
});

describe('rank-up screen', () => {
  it('opens with the new rank and closes with Continue', () => {
    expect(useStore.getState().rankUp).toBeNull();
    useStore.getState().showRankUp(7);
    expect(useStore.getState().rankUp).toBe(7);
    useStore.getState().showRankUp(8);
    expect(useStore.getState().rankUp).toBe(8);
    useStore.getState().closeRankUp();
    expect(useStore.getState().rankUp).toBeNull();
  });
});
