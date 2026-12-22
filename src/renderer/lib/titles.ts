// 1.27 (owner's wish): ranked reward titles, like the season titles in Rocket League ("SEASON 21 GRINDER").
// Hold Grinder, Possessed, Ascended or Kami! (or any rank above it) for 7 days in a row in a season and you
// earn that rank's title for that season: "SEASON <number> <RANK>" (1.27.1, owner's wish: "SEASON", not "S"), each rank in its own colour. Worked out
// from the rank history like the ranks themselves; only what you show (`profile.title`) and which titles were
// already announced (`settings.titlesSeen`) are saved. A day counts once it's over (until then a rank can
// still drop that day), going by the rank you had at the end of it.
// The profile name "Ascènd!" gets all four titles straight away (the owner's way to try them out).
import type { AppData } from '../../shared/model';
import { currentSeason, seasonCalendar } from '../../shared/rlSeasons';
import { addDays } from './dates';
import { rankDef, rankNow } from './ranks';

/** The ranks with a title: Grinder, Possessed, Ascended and Kami!. */
export const TITLE_LEVELS = [7, 8, 9, 10];
/** Days in a row at the rank (or higher) that earn its title. */
export const TITLE_DAYS = 7;
/** The profile name that gets every title straight away (the owner, trying them out). */
export const TESTER_NAME = 'Ascènd!';
/** Each title's own colour (also the popup's): icy blue, blood red, gold, sakura pink. */
export const TITLE_COLORS: Record<number, string> = { 7: '#7fd3ff', 8: '#ff3b4a', 9: '#ffcf4a', 10: '#ff7ac0' };

export interface PlayerTitle {
  /** `<season id>:<level>`, or `tester:<level>` for the tester's titles. */
  id: string;
  /** The rank it's for (7 … 10). */
  level: number;
  /** Rocket League season number it was earned in. */
  season: number;
  seasonId?: string;
  /** The day that made it 7 in a row (unset for the tester's titles). */
  date?: string;
  /** "SEASON 21 GRINDER". */
  text: string;
}

/** "SEASON 21 GRINDER", "SEASON 21 KAMI!". */
export function titleText(season: number, level: number) {
  return `SEASON ${season} ${rankDef(level).name.toUpperCase()}`;
}

/** Whether a profile name is the tester's (spaces around it and how the è is typed don't matter). */
export function isTester(name: string | undefined) {
  return !!name && name.normalize('NFC').trim() === TESTER_NAME.normalize('NFC');
}

export interface TitleState {
  /** Every title earned, newest season first and the highest rank first. */
  titles: PlayerTitle[];
  /** The season going on now (its number), if any. */
  liveSeason?: number;
  /** Days in a row so far this season at each title's rank or higher, for the titles not earned yet. */
  runs: Record<number, number>;
}

/** The titles earned (and how far along the rest are this season), worked out from the rank history. */
export function titleState(data: AppData, today: string): TitleState {
  const titles: PlayerTitle[] = [];
  const runs: Record<number, number> = {};
  const now = rankNow(data, today);
  const seasons = new Map(data.seasons.map((s) => [s.id, s]));
  for (const r of now.all) {
    const season = seasons.get(r.seasonId);
    if (!season || !r.lastDate) continue;
    const live = now.live && now.season?.id === season.id;
    const run = new Map<number, number>();
    let level = r.start;
    let e = 0;
    for (let date = season.startDate; date <= r.lastDate; date = addDays(date, 1)) {
      // The rank at the end of the day (a rank can drop and be won back on the same day).
      while (e < r.events.length && r.events[e].date <= date) level = r.events[e++].to;
      if (!r.over && date >= today) break;
      for (const t of TITLE_LEVELS) {
        const n = level >= t ? (run.get(t) ?? 0) + 1 : 0;
        run.set(t, n);
        if (n === TITLE_DAYS && !titles.some((x) => x.seasonId === season.id && x.level === t)) {
          titles.push({ id: `${season.id}:${t}`, level: t, season: season.number, seasonId: season.id, date, text: titleText(season.number, t) });
        }
      }
    }
    if (live) for (const t of TITLE_LEVELS) if (!titles.some((x) => x.seasonId === season.id && x.level === t)) runs[t] = run.get(t) ?? 0;
  }

  // The tester gets every title of the season going on now (or the latest one) straight away.
  if (isTester(data.profile?.name)) {
    const latest = [...data.seasons].sort((a, b) => b.number - a.number)[0];
    const number = now.season?.number ?? latest?.number ?? currentSeason(seasonCalendar(), today)?.number ?? 1;
    for (const t of TITLE_LEVELS) {
      if (!titles.some((x) => x.season === number && x.level === t)) titles.push({ id: `tester:${t}`, level: t, season: number, text: titleText(number, t) });
    }
  }

  titles.sort((a, b) => b.season - a.season || b.level - a.level);
  return { titles, liveSeason: now.live ? now.season?.number : undefined, runs };
}

/** The title you show on your profile, if you have it. */
export function shownTitle(titles: PlayerTitle[], id: string | undefined): PlayerTitle | undefined {
  return id ? titles.find((t) => t.id === id) : undefined;
}
