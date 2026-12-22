// 1.15: Profile page: name + picture, and training hours per activity.
import { describe, expect, it } from 'vitest';
import { createDefaultData, createSeason, createSection, newEntry, normalizeData } from '../src/renderer/lib/journal';
import { fmtHours, trainingHours } from '../src/renderer/lib/profile';
import { cleanProfile } from '../src/shared/model';

const PIC = 'data:image/jpeg;base64,AAAA';

describe('profile', () => {
  it('keeps a valid name and picture through loading', () => {
    const d = createDefaultData() as any;
    d.profile = { name: '  Ascend  ', picture: PIC };
    expect(normalizeData(d).profile).toEqual({ name: 'Ascend', picture: PIC });
  });

  it('drops bad or empty profiles', () => {
    expect(cleanProfile(undefined)).toBeUndefined();
    expect(cleanProfile({ name: '   ' })).toBeUndefined();
    expect(cleanProfile({ picture: 'https://example.com/a.png' })).toBeUndefined();
    expect(cleanProfile({ name: 'x'.repeat(80) })?.name).toHaveLength(40);
    const d = createDefaultData() as any;
    d.profile = { picture: 'javascript:alert(1)' };
    expect(normalizeData(d).profile).toBeUndefined();
  });
});

describe('training hours', () => {
  const setup = () => {
    const data = createDefaultData();
    const training = data.sections.find((s) => s.kind === 'training')!;
    const mech = createSection(data, 'Mechanics', '#22c55e', training.id);
    data.activities.push({ id: 'act-dribble', sectionId: mech.id, name: 'Dribbling', defaultMeasure: 'time', order: 0, createdAt: '' });
    const s1 = createSeason(data, 20, '2026-01-01', 3);
    const s2 = createSeason(data, 21, '2026-04-01', 3);
    s1.days[0].entries.push(newEntry({ activityId: 'act-freeplay', measure: 'time', minutes: 90 }));
    s1.days[1].entries.push(newEntry({ activityId: 'act-freeplay', measure: 'time', minutes: 30 }));
    s1.days[1].entries.push(newEntry({ activityId: 'act-dribble', measure: 'time', minutes: 45 }));
    s2.days[0].entries.push(newEntry({ activityId: 'act-dribble', measure: 'time', minutes: 60 }));
    // Games and amounts don't count as training hours.
    const game = data.activities.find((a) => a.sectionId === 'sec-games')!;
    s2.days[0].entries.push(newEntry({ activityId: game.id, measure: 'time', minutes: 300 }));
    s2.days[1].entries.push(newEntry({ activityId: 'act-dribble', measure: 'amount', amount: 50 }));
    return { data, s1, s2 };
  };

  it('adds up all time per training activity, most first', () => {
    const { data } = setup();
    const sum = trainingHours(data);
    expect(sum.rows.map((r) => [r.name, r.minutes, r.days])).toEqual([
      ['Freeplay', 120, 2],
      ['Dribbling', 105, 2],
    ]);
    expect(sum.rows[1].group).toBe('Training › Mechanics');
    expect(sum.totalMinutes).toBe(225);
    expect(sum.trainingDays).toBe(3);
  });

  it('can show one season', () => {
    const { data, s2 } = setup();
    const sum = trainingHours(data, s2.id);
    expect(sum.rows.map((r) => r.name)).toEqual(['Dribbling']);
    expect(sum.totalMinutes).toBe(60);
  });

  it('shows hours', () => {
    expect(fmtHours(90)).toBe('1.5 hrs');
    expect(fmtHours(60)).toBe('1 hr');
    expect(fmtHours(0)).toBe('0 hrs');
    expect(fmtHours(20)).toBe('0.3 hrs');
    expect(fmtHours(150 * 60 + 20)).toBe('150 hrs');
  });
});
