// 1.31.1: the day page's Training box can show minutes only: an option, off by default.
import { expect, it } from 'vitest';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';

it('is off by default, also after 1.31.0 saved it as on, and keeps the choice', () => {
  const d: any = createDefaultData();
  expect(d.settings.dayMinutesOnly).toBe(false);
  delete d.settings.dayMinutesOnly;
  d.settings.dayTrainingMinutes = true;
  expect(normalizeData(d).settings.dayMinutesOnly).toBe(false);
  d.settings.dayMinutesOnly = true;
  expect(normalizeData(d).settings.dayMinutesOnly).toBe(true);
});
