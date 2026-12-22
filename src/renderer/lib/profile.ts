// 1.15: Profile page numbers: training time per activity, in hours.
import type { AppData } from '../../shared/model';
import { sectionPath } from './journal';

export interface ActivityHours {
  activityId: string;
  name: string;
  /** Section path, e.g. "Training › Mechanics" (empty for activities right in Training). */
  group: string;
  color: string;
  minutes: number;
  /** Days with time logged on this activity. */
  days: number;
}

export interface TrainingSummary {
  rows: ActivityHours[];
  totalMinutes: number;
  /** Days with any training time. */
  trainingDays: number;
}

/** Is this section (or the top section it's in) a Training section? */
export function isTrainingSection(data: AppData, sectionId: string) {
  const path = sectionPath(data, sectionId);
  return path.length > 0 && (path[0].kind === 'training' || path[path.length - 1].kind === 'training');
}

/** Training time per activity, most first. `seasonId` = one season, otherwise all time. */
export function trainingHours(data: AppData, seasonId?: string): TrainingSummary {
  const acts = new Map(data.activities.map((a) => [a.id, a]));
  const minutes = new Map<string, number>();
  const days = new Map<string, Set<string>>();
  const trainingDates = new Set<string>();
  for (const s of data.seasons) {
    if (seasonId && s.id !== seasonId) continue;
    for (const d of s.days) {
      for (const e of d.entries) {
        if (e.measure !== 'time' || !(typeof e.minutes === 'number' && e.minutes > 0)) continue;
        const a = acts.get(e.activityId);
        if (!a || !isTrainingSection(data, a.sectionId)) continue;
        minutes.set(a.id, (minutes.get(a.id) ?? 0) + e.minutes);
        if (!days.has(a.id)) days.set(a.id, new Set());
        days.get(a.id)!.add(d.date);
        trainingDates.add(d.date);
      }
    }
  }
  const rows: ActivityHours[] = [...minutes.entries()].map(([id, m]) => {
    const a = acts.get(id)!;
    const path = sectionPath(data, a.sectionId);
    return {
      activityId: id,
      name: a.name,
      group: path.length > 1 ? path.map((p) => p.name).join(' › ') : '',
      color: path[path.length - 1]?.color ?? '#3b82f6',
      minutes: m,
      days: days.get(id)?.size ?? 0,
    };
  });
  rows.sort((x, y) => y.minutes - x.minutes || x.name.localeCompare(y.name));
  return { rows, totalMinutes: rows.reduce((t, r) => t + r.minutes, 0), trainingDays: trainingDates.size };
}

/** 90 minutes → "1.5 hrs", 20 → "0.3 hrs", 600 → "10 hrs". */
export function fmtHours(minutes: number) {
  const h = minutes / 60;
  const shown = h >= 100 ? Math.round(h).toString() : (Math.round(h * 10) / 10).toString();
  return `${shown} ${shown === '1' ? 'hr' : 'hrs'}`;
}
