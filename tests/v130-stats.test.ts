// 1.30: the Statistics page only offers the critical stats.
import { describe, expect, it } from 'vitest';
import { createDefaultData } from '../src/renderer/lib/journal';
import { allStats, MAIN_STATS } from '../src/renderer/lib/stats';

describe('main stats', () => {
  it('is a short list of stats that exist', () => {
    const ids = allStats(createDefaultData()).map((d) => d.id);
    expect(MAIN_STATS.length).toBeLessThanOrEqual(10);
    for (const id of MAIN_STATS) expect(ids).toContain(id);
  });

  it('includes the stats pinned by default', () => {
    for (const id of createDefaultData().settings.favorites) expect(MAIN_STATS).toContain(id);
  });
});
