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
    for (const level of [8, 9]) {
      const out = svg(level);
      expect(out).toContain('<use');
      expect(out).toContain('matrix(-1 0 0 1 64 0)');
      // 8 long feathers + 5 short ones in the drawn wing.
      const wing = out.slice(out.indexOf('wing"'), out.indexOf('<use'));
      expect(wing.match(/<path /g)?.length).toBe(13);
    }
  });

  it('Possessed has two glowing eyes and the cracks of light', () => {
    const out = svg(7);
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
