// 1.31: the day page's Training box shows minutes only, unless the user switched it.
import { expect, it } from 'vitest';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';

it('shows minutes only by default, also in older journals, and keeps the choice', () => {
  const d: any = createDefaultData();
  delete d.settings.dayTrainingMinutes;
  expect(normalizeData(d).settings.dayTrainingMinutes).toBe(true);
  d.settings.dayTrainingMinutes = false;
  expect(normalizeData(d).settings.dayTrainingMinutes).toBe(false);
});
