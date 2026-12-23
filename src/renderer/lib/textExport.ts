// Seasons as plain text files for Notepad: one file per season, one block per day, the season's totals at the end.
// Days go by number ("day 12"), not date, and training not done that day stays in as "x", like the Notepad template.
// Whole numbers only and no wins / losses anywhere (1.30, owner's wish).
import type { AppData, Day, Entry, Season } from '../../shared/model';
import { diffDays, formatDate, todayISO } from './dates';
import { fmtMinutes, fmtNum } from './format';
import { dayNumber, entryNotes, seasonLabel, sectionActivities, sortedSections } from './journal';
import { rankedBySize, seasonRecap } from './recap';

const LINE = '-'.repeat(100);
const EQUALS = '='.repeat(100);
const RANKED_SIZES: Record<string, string> = { 'ranked-1s': '1vs1', 'ranked-2s': '2vs2', 'ranked-3s': '3vs3' };

/** Rounded to a whole number; something done that would round to 0 is "<1". */
const whole = (n: number) => (n > 0 && n < 0.5 ? '<1' : fmtNum(n));
const minutes = (m: number) => `${whole(m)} min`;
const date = (iso: string) => formatDate(iso, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

/** File name for a season's text export ("RL Journal NewPath - Season 21.txt"). */
export function seasonFileName(season: Season) {
  const name = season.name?.trim() ? ` - ${season.name.trim()}` : '';
  return `RL Journal NewPath - Season ${season.number}${name}.txt`.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '');
}

/**
 * One day as text: every training activity (x for the ones not done that day, like the Notepad template),
 * other things logged, the training total, then ranked 1vs1 / 2vs2 / 3vs3 games (x when none).
 */
export function dayText(data: AppData, season: Season, day: Day): string[] {
  const out = [LINE, `day ${dayNumber(season, day)}`, '---------', '-------------------------------------'];
  const acts = new Map(data.activities.map((a) => [a.id, a]));
  const lines: string[] = [];
  let training = 0;
  const ranked = new Map<string, number>();
  // Section order, then the activity order inside each section.
  for (const section of sortedSections(data)) {
    const entries = day.entries
      .filter((e) => acts.get(e.activityId)?.sectionId === section.id)
      .sort((a, b) => (acts.get(a.activityId)?.order ?? 0) - (acts.get(b.activityId)?.order ?? 0));
    if (section.kind === 'training') {
      for (const a of sectionActivities(data, section.id)) {
        const done = entries.filter((e) => e.activityId === a.id);
        if (!done.length) lines.push(`${a.name} : x`);
        for (const e of done) {
          if (e.measure === 'time') training += e.minutes ?? 0;
          const value = e.measure === 'time' ? minutes(e.minutes ?? 0) : whole(e.amount ?? 0);
          lines.push(`${a.name} : ${value}${noteText(e)}`);
        }
      }
      continue;
    }
    for (const e of entries) {
      const a = acts.get(e.activityId)!;
      const size = a.key ? RANKED_SIZES[a.key] : undefined;
      if (size && e.measure === 'amount') {
        ranked.set(size, (ranked.get(size) ?? 0) + (e.amount ?? 0));
        const notes = entryNotes(e);
        if (notes.length) lines.push(`${size} notes: ${notes.join('; ')}`);
        continue;
      }
      const games = section.kind === 'games' && e.measure === 'amount';
      const value = e.measure === 'time' ? minutes(e.minutes ?? 0) : whole(e.amount ?? 0);
      const label = games && !/match|duel/i.test(a.name) ? `${a.name} matches` : a.name;
      lines.push(`${label} : ${value}${noteText(e)}`);
    }
  }
  for (const l of lines) out.push(l, '');
  if (day.note?.trim()) {
    const [first, ...rest] = day.note.trim().split(/\r?\n/);
    out.push(`notes: ${first}`, ...rest.map((l) => `       ${l}`), '');
  }
  out.push(`total training time : ${training > 0 ? `${minutes(training)}${training >= 60 ? ` (${fmtMinutes(training)})` : ''}` : 'x'}`, '');
  for (const size of ['1vs1', '2vs2', '3vs3']) {
    const games = ranked.get(size);
    out.push(`${size} matches: ${games ? whole(games) : 'x'}`);
  }
  return out;
}

const noteText = (e: Entry) => {
  const notes = entryNotes(e).map((n) => n.replace(/\s*\n\s*/g, '; '));
  return notes.length ? ` - ${notes.join('; ')}` : '';
};

/** "day 12" for a date inside the season (the text file names days by number, not date). */
function dayRef(season: Season, iso: string) {
  const n = diffDays(season.startDate, iso) + 1;
  return n >= 1 && n <= season.days.length ? `day ${n}` : date(iso);
}

/** The season's totals, like an end-of-season write-up. */
export function recapText(data: AppData, season: Season, today = todayISO()): string[] {
  const r = seasonRecap(data, season, today);
  const done = season.status === 'closed';
  const out = [EQUALS, `${seasonLabel(season)} (${done ? 'end of season' : 'season so far'})`, LINE];
  out.push(`Total ranked games in ${r.days} days: ${fmtNum(r.ranked.games)}`);
  for (const { size, mode } of rankedBySize(r)) out.push(`${size}: ${whole(mode.games)}`);
  const otherRanked = r.modes.filter((m) => m.key?.startsWith('ranked-') && !RANKED_SIZES[m.key]);
  for (const m of otherRanked) out.push(`${m.name}: ${whole(m.games)}`);
  out.push('');
  const others = r.modes.filter((m) => !m.key?.startsWith('ranked-'));
  if (others.length) {
    out.push('Other games');
    for (const m of others) out.push(`${m.name}: ${whole(m.games)}`);
    out.push('');
  }
  out.push(`All games (no honor duels): ${fmtNum(r.games)}`);
  if (r.mostGamesDay) out.push(`Most games in a day: ${fmtNum(r.mostGamesDay.value)} on day ${r.mostGamesDay.number}`);
  out.push('');
  out.push(`Total training time: ${fmtMinutes(r.training)} (${minutes(r.training)})`);
  out.push(`Average training: ${fmtMinutes(r.training / Math.max(1, r.days))} a day, ${fmtMinutes(r.training / Math.max(1, r.trainingDays))} on days you trained`);
  if (r.bestTrainingDay) out.push(`Best training day: ${fmtMinutes(r.bestTrainingDay.value)} on day ${r.bestTrainingDay.number}`);
  if (r.topTraining.length) {
    out.push('Most trained:');
    r.topTraining.slice(0, 8).forEach((t, i) => out.push(`  ${i + 1}. ${t.name}: ${fmtMinutes(t.minutes)}`));
  }
  if (r.amounts.length) {
    out.push('Counted:');
    for (const a of r.amounts.slice(0, 8)) out.push(`  ${a.name}: ${whole(a.amount)}`);
  }
  out.push('');
  out.push(`Active days: ${r.activeDays} of ${r.days} (${r.trainingDays} with training, ${r.gameDays} with games)`);
  out.push(`Longest streak: ${r.longestStreak} day${r.longestStreak === 1 ? '' : 's'} in a row`);
  if (r.tracked.games) {
    const t = r.tracked;
    const per = (n: number) => whole(n / t.games);
    out.push('');
    out.push(`Tracked matches: ${fmtNum(t.games)}`);
    out.push(`Per game: ${per(t.goals)} goals, ${per(t.assists)} assists, ${per(t.saves)} saves, ${per(t.shots)} shots`);
    if (t.shots) out.push(`Shooting: ${fmtNum((t.goals / t.shots) * 100)}% (${t.goals} goals from ${t.shots} shots)`);
    if (t.overtime) out.push(`Overtime games: ${t.overtime}`);
    if (t.best) out.push(`Best match: ${fmtNum(t.best.score)} points, ${t.best.mode} on ${dayRef(season, t.best.date)} (${t.best.goals}G ${t.best.assists}A ${t.best.saves}S)`);
    for (const a of r.accounts) out.push(`On ${a.label}: ${fmtNum(a.games)} games`);
  }
  out.push(EQUALS);
  return out;
}

/** A whole season as one text file (Windows line endings, so Notepad shows it right everywhere). */
export function seasonText(data: AppData, season: Season, today = todayISO()): string {
  const last = season.status === 'closed' ? season.days[season.days.length - 1]?.date ?? today : today;
  const days = season.days.filter((d) => d.date <= last || d.entries.length || d.note?.trim());
  const first = season.days[0]?.date ?? season.startDate;
  const out = [
    `RL Journal NewPath - ${seasonLabel(season)}`,
    `${date(first)} - ${date(season.days[season.days.length - 1]?.date ?? first)} (${season.days.length} days${season.status === 'closed' ? ', completed' : ''})`,
    `Exported ${date(today)}`,
    '',
  ];
  for (const day of days) out.push(...dayText(data, season, day));
  out.push(LINE, '', '', ...recapText(data, season, today), '');
  return out.join('\r\n');
}

/** Every season that has days, as { name, content } files. */
export function allSeasonTexts(data: AppData, today = todayISO()) {
  const used = new Set<string>();
  return [...data.seasons]
    .filter((s) => s.days.length)
    .sort((a, b) => a.number - b.number || a.startDate.localeCompare(b.startDate))
    .map((s) => {
      // Two seasons with the same number and name get "(2)", "(3)", … so neither file is overwritten.
      let name = seasonFileName(s);
      for (let i = 2; used.has(name.toLowerCase()); i++) name = seasonFileName(s).replace(/\.txt$/, ` (${i}).txt`);
      used.add(name.toLowerCase());
      return { name, content: seasonText(data, s, today) };
    });
}
