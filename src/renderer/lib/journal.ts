// Pure operations on the journal data (no React). Mutating helpers take a draft copy.
import { cleanCombo } from '../../shared/pad';
import {
  DATA_VERSION,
  clampOverlayScale,
  cleanFriends,
  cleanRljPlayers,
  cleanProfile,
  OVERLAY_SIZE_PCT,
  type Activity,
  type AppData,
  type Day,
  type DayRoutine,
  type DayRoutineItem,
  type Entry,
  type EntrySession,
  type EntrySort,
  type MatchRecord,
  type MatchSort,
  type Measure,
  type Routine,
  type RoutineItem,
  type RoutineItemKind,
  type Season,
  type Section,
  type SessionSource,
  type Settings,
  type TrainingPlace,
} from '../../shared/model';
import type { MapSort } from '../../shared/maps';
import { DEFAULT_GAME_MODES, HONOR_DUEL_KEY, keyForLegacyName, playlistInfo, PRACTICE_MODE_NAMES, PRIVATE_KEYS } from '../../shared/playlists';
import { addDays, diffDays, todayISO } from './dates';
import { fmtMinutes, fmtNum, uid } from './format';

export const DEFAULT_SEASON_DAYS = 90;

export const DEFAULT_SETTINGS: Settings = {
  favorites: ['training.totalTime', 'games.total', 'training.dailyAvg', 'games.byMode', 'streak.current'],
  liveGameEnabled: true,
  liveGamePort: 49124,
  ignorePrivateMatches: false,
  privateInRecord: true,
  splitAccounts: true,
  trackResultsGames: true,
  trackResultsHonorDuel: true,
  systemNotifications: true,
  closeToTray: true,
  startWithWindows: false,
  autoUpdate: true,
  updateChecks: true,
  timerOverlay: true,
  overlayPosition: 'top-center',
  overlayScale: 100,
  timerHotkey: 'Control+Alt+P',
  timerFinishHotkey: 'Control+Alt+O',
  overlayHotkey: 'Control+Alt+H',
  timerSkipHotkey: '',
  padPause: [],
  padFinish: [],
  padSkip: [],
  timerPauseAway: true,
  timerSound: true,
  freeplayOffer: true,
  trainingMaps: 'load',
  mapsDir: '',
  mapHotkey: 'F3',
  mapRestoreOnExit: true,
  mapSort: 'name',
  mapFavorites: [],
  mapImages: {},
  dayMatchesOpen: true,
  dayMinutesOnly: false,
  dayMatchesSort: 'recent',
  dayGamesSort: 'logged',
  endDayManually: true,
  theme: 'aurora',
  timeFormat: 'days',
  settingsRev: 3,
};

/** Latest one-time settings change (see normalizeData). */
const SETTINGS_REV = 3;
/** When 1.7.0 came out. Its game scores counted goals again when a goal replay showed them. */
const V170_RELEASED = '2026-11-26T00:20:00.000Z';
const THEMES = new Set(['aurora', 'classic']);
const MATCH_SORTS = new Set<MatchSort>(['recent', 'oldest', 'mode', 'account', 'result', 'points']);
const ENTRY_SORTS = new Set<EntrySort>(['logged', 'mode', 'account', 'games', 'wins']);
const MAP_SORTS = new Set<MapSort>(['name', 'recent', 'size']);
const COLOR_KEYS = new Set(['accent', 'accent2', 'background', 'surface', 'text', 'win', 'loss']);

/** Settings keys from older versions that no longer exist. */
const REMOVED_SETTINGS = ['trackerPollMinutes', 'trackerBaseUrl', 'countCasualAsRanked'];

export const SECTION_COLORS = ['#3b82f6', '#f97316', '#22c55e', '#a855f7', '#eab308', '#ec4899', '#14b8a6', '#ef4444'];

/** Activity ids used by the built-in game modes (1.0 used act-1s/2s/3s for plain "1s"/"2s"/"3s"). */
const GAME_MODE_IDS: Record<string, string> = {
  'ranked-1s': 'act-1s',
  'ranked-2s': 'act-2s',
  'ranked-3s': 'act-3s',
  'casual-1s': 'act-casual-1s',
  'casual-2s': 'act-casual-2s',
  'casual-3s': 'act-casual-3s',
  'honor-duel': 'act-honor-duel',
};

function gameModeActivity(key: string, name: string, sectionId: string, order: number, now: string): Activity {
  return {
    id: GAME_MODE_IDS[key] ?? uid(),
    sectionId,
    name,
    key,
    defaultMeasure: 'amount',
    builtIn: true,
    order,
    createdAt: now,
  };
}

export function createDefaultData(): AppData {
  const now = new Date().toISOString();
  const training: Section = { id: 'sec-training', name: 'Training', color: '#3b82f6', builtIn: true, kind: 'training', order: 0 };
  const games: Section = { id: 'sec-games', name: 'Games', color: '#f97316', builtIn: true, kind: 'games', order: 1 };
  return {
    version: DATA_VERSION,
    seasons: [],
    sections: [training, games],
    routines: [],
    activities: [
      {
        id: 'act-freeplay',
        sectionId: training.id,
        name: 'Freeplay',
        defaultMeasure: 'time',
        builtIn: true,
        order: 0,
        createdAt: now,
      },
      ...DEFAULT_GAME_MODES.map((m, i) => gameModeActivity(m.key, m.name, games.id, i, now)),
    ],
    accounts: [],
    matches: [],
    notifications: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

// ---------------------------------------------------------------- load + migrate

/** Fill in anything missing from older / imported files and migrate them to the current schema. */
export function normalizeData(raw: any): AppData {
  const base = createDefaultData();
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.seasons)) return base;
  const fromVersion = typeof raw.version === 'number' ? raw.version : 1;
  const data: AppData = {
    version: DATA_VERSION,
    seasons: raw.seasons ?? [],
    sections: Array.isArray(raw.sections) && raw.sections.length ? raw.sections : base.sections,
    activities: Array.isArray(raw.activities) ? raw.activities : base.activities,
    routines: Array.isArray(raw.routines) ? raw.routines : [],
    accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
    matches: Array.isArray(raw.matches) ? raw.matches : [],
    notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) },
  };
  // 1.15: profile name + picture.
  const profile = cleanProfile(raw.profile);
  if (profile) data.profile = profile;
  // 1.32: friends you play private matches against.
  const friends = cleanFriends(raw.friends);
  if (friends.length) data.friends = friends;
  const rlj = cleanRljPlayers(raw.rljPlayers);
  if (rlj.length) data.rljPlayers = rlj;
  for (const k of REMOVED_SETTINGS) delete (data.settings as any)[k];
  // 1.21: what the notifications last said about your rank: dropped if it's not readable.
  const rn = (data.settings as any).rankNotify;
  if (rn !== undefined && (!rn || typeof rn !== 'object' || typeof rn.level !== 'number')) delete data.settings.rankNotify;
  // 1.27: the titles already announced: only text ids are kept.
  const ts = (data.settings as any).titlesSeen;
  if (ts !== undefined) {
    if (Array.isArray(ts)) data.settings.titlesSeen = ts.filter((x: unknown) => typeof x === 'string');
    else delete data.settings.titlesSeen;
  }
  // 1.33: who private matches are played against now: dropped if it's not readable.
  const fs = data.settings.friendSession as any;
  if (fs !== undefined) {
    const ids = Array.isArray(fs?.friendIds) ? fs.friendIds.filter((id: unknown) => friends.some((f) => f.id === id)) : [];
    if (ids.length && typeof fs.date === 'string') data.settings.friendSession = { friendIds: ids, date: fs.date };
    else delete data.settings.friendSession;
  }
  // 1.7: private matches are logged unless the user turns that off (they were ignored by default before).
  const rev = typeof raw.settings?.settingsRev === 'number' ? raw.settings.settingsRev : 0;
  if (rev < 1) data.settings.ignorePrivateMatches = false;
  // 1.25: Journeyman came in as rank 5, so Passionate and every rank above moved up one place. What the
  // notifications last said moves with them (else holding Passionate would be told as a new rank up).
  const told = data.settings.rankNotify;
  if (rev < 3 && told && told.level >= 5) data.settings.rankNotify = { ...told, level: told.level + 1 };
  // 1.7.1: scores of games logged by 1.7.0 are too high (replayed goals counted again) and can't be
  // worked out afterwards, so they're removed. Wins and losses came from the game and stay.
  if (rev === 1) {
    for (const m of data.matches) {
      if (m?.source === 'game' && typeof m.at === 'string' && m.at >= V170_RELEASED) {
        delete m.teamScore;
        delete m.opponentScore;
      }
    }
  }
  data.settings.settingsRev = Math.max(rev, SETTINGS_REV);
  if (!THEMES.has(data.settings.theme)) data.settings.theme = DEFAULT_SETTINGS.theme;
  if (!MATCH_SORTS.has(data.settings.dayMatchesSort)) data.settings.dayMatchesSort = DEFAULT_SETTINGS.dayMatchesSort;
  if (!ENTRY_SORTS.has(data.settings.dayGamesSort)) data.settings.dayGamesSort = DEFAULT_SETTINGS.dayGamesSort;
  if (data.settings.rankStyle !== 'rl') delete data.settings.rankStyle;
  if (data.settings.timeFormat !== 'hours') data.settings.timeFormat = 'days';
  if (typeof data.settings.timerSkipHotkey !== 'string') data.settings.timerSkipHotkey = '';
  data.settings.padPause = cleanCombo(data.settings.padPause);
  data.settings.padFinish = cleanCombo(data.settings.padFinish);
  data.settings.padSkip = cleanCombo(data.settings.padSkip);
  // The friend's app (same data folder) has its own switch for the pause while out of the game.
  if ((raw.settings as any)?.timerAutoPause === false) data.settings.timerPauseAway = false;
  delete (data.settings as any).timerAutoPause;
  if (data.settings.timerPauseAway !== false) data.settings.timerPauseAway = true;
  normalizeMapSettings(data.settings);
  // 1.13: the overlay size is a %; 1.12's Small … Extra large become the same size in %.
  const oldSize = raw.settings?.overlaySize;
  if (typeof raw.settings?.overlayScale !== 'number' && typeof oldSize === 'string' && Object.prototype.hasOwnProperty.call(OVERLAY_SIZE_PCT, oldSize))
    data.settings.overlayScale = OVERLAY_SIZE_PCT[oldSize as keyof typeof OVERLAY_SIZE_PCT];
  data.settings.overlayScale = clampOverlayScale(data.settings.overlayScale);
  delete data.settings.overlaySize;
  const colors = data.settings.customColors;
  if (colors && typeof colors === 'object') {
    const clean = Object.fromEntries(Object.entries(colors).filter(([k, v]) => COLOR_KEYS.has(k) && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)));
    if (Object.keys(clean).length) data.settings.customColors = clean;
    else delete data.settings.customColors;
  } else delete data.settings.customColors;
  data.settings.favorites = (data.settings.favorites ?? []).filter((f) => typeof f === 'string' && !f.startsWith('mmr:'));

  for (const s of data.seasons) {
    s.days = (s.days ?? []).map((d: Day) => ({ ...d, entries: d.entries ?? [] }));
    for (const d of s.days) {
      // 1.4: times are always minutes (the "hours" unit is gone; minutes were always stored).
      for (const e of d.entries) {
        delete (e as any).unit;
        normalizeSessions(e);
      }
      if (d.routines !== undefined) {
        d.routines = Array.isArray(d.routines) ? d.routines.filter((r) => r && Array.isArray(r.items)) : [];
        if (!d.routines.length) delete d.routines;
        // 1.5.0 stored work done before the routine was added; it's worked out from the day's log now.
        for (const r of d.routines ?? []) for (const i of r.items) delete (i as any).prior;
      }
    }
    sortDays(s);
  }
  data.routines = data.routines
    .filter((r: any) => r && typeof r === 'object')
    .map((r: any) => ({
      id: r.id ?? uid(),
      name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Routine',
      items: (Array.isArray(r.items) ? r.items : []).filter((i: any) => i && routineItemValid(i)).map((i: any) => tidyItem({ ...i, id: i.id ?? uid() })),
      createdAt: r.createdAt ?? new Date().toISOString(),
    }));
  // Guarantee the two built-in top-level sections exist.
  for (const sec of base.sections) {
    if (!data.sections.some((s) => s.kind === sec.kind && !s.parentId)) data.sections.push(sec);
  }
  // Sub-sections: drop links to missing parents (and loops), and inherit the top section's kind.
  const byId = new Map(data.sections.map((s) => [s.id, s]));
  for (const s of data.sections) {
    if (s.parentId && (!byId.has(s.parentId) || s.parentId === s.id || s.builtIn)) delete s.parentId;
  }
  for (const s of data.sections) {
    if (!s.parentId) continue;
    const path = sectionPath(data, s.id);
    if (path[0]?.parentId) delete s.parentId; // loop: make it top-level
    else s.kind = path[0]?.kind ?? 'other';
  }
  data.accounts = data.accounts.map((a: any) => {
    const names: string[] = Array.isArray(a.inGameNames) ? a.inGameNames : [];
    // 1.0 accounts had a tracker.gg username; it doubles as an in-game name.
    if (!names.length && typeof a.username === 'string' && a.username.trim()) names.push(a.username.trim());
    return {
      id: a.id ?? uid(),
      label: a.label ?? 'Account',
      platform: a.platform ?? 'other',
      inGameNames: names,
      primaryIds: Array.isArray(a.primaryIds) ? a.primaryIds : [],
      liveGame: a.liveGame !== false,
      color: a.color ?? SECTION_COLORS[0],
      createdAt: a.createdAt ?? new Date().toISOString(),
    };
  });
  for (const a of data.activities) {
    a.createdAt = a.createdAt ?? new Date().toISOString();
    delete (a as any).defaultUnit;
    const place = validPlace(a.place);
    if (place) a.place = place;
    else delete a.place;
  }
  for (const m of data.matches) {
    if (m && typeof m === 'object' && (typeof m.note !== 'string' || !m.note.trim())) delete m.note;
    if (m && typeof m === 'object' && m.friendIds !== undefined) {
      const kept = Array.isArray(m.friendIds) ? m.friendIds.filter((id) => friends.some((f) => f.id === id)) : [];
      // A game whose friends are all gone can be chosen again; [] (nobody on the list) stays.
      if (kept.length || (Array.isArray(m.friendIds) && !m.friendIds.length)) m.friendIds = kept;
      else delete m.friendIds;
    }
    if (m && typeof m === 'object' && m.opponents !== undefined && !Array.isArray(m.opponents)) delete m.opponents;
    if (m && typeof m === 'object' && m.others !== undefined && !Array.isArray(m.others)) delete m.others;
  }
  if (fromVersion < 2) migrateToV2(data);
  ensureActivityOrder(data);
  markMergedEntries(data);
  return data;
}

/** 1.11: settings of the map loader. */
function normalizeMapSettings(s: Settings) {
  if (typeof s.mapsDir !== 'string') s.mapsDir = '';
  if (s.mapsInstallDir !== undefined && typeof s.mapsInstallDir !== 'string') delete s.mapsInstallDir;
  if (typeof s.mapHotkey !== 'string') s.mapHotkey = DEFAULT_SETTINGS.mapHotkey;
  if (!MAP_SORTS.has(s.mapSort)) s.mapSort = DEFAULT_SETTINGS.mapSort;
  if (s.trainingMaps !== 'ask' && s.trainingMaps !== 'off') s.trainingMaps = 'load';
  s.freeplayOffer = s.freeplayOffer !== false;
  s.mapRestoreOnExit = s.mapRestoreOnExit !== false;
  s.mapFavorites = Array.isArray(s.mapFavorites) ? s.mapFavorites.filter((f) => typeof f === 'string') : [];
  const images = s.mapImages && typeof s.mapImages === 'object' && !Array.isArray(s.mapImages) ? s.mapImages : {};
  s.mapImages = Object.fromEntries(Object.entries(images).filter(([, v]) => typeof v === 'string'));
}

/** What a training is done in, if it's a valid one. */
export function validPlace(p: unknown): TrainingPlace | undefined {
  if (!p || typeof p !== 'object') return undefined;
  const { kind, path, file, name } = p as Record<string, unknown>;
  if (kind === 'freeplay') return { kind };
  if (kind !== 'map' || typeof file !== 'string' || !file) return undefined;
  return { kind, file, path: typeof path === 'string' ? path : '', name: typeof name === 'string' && name ? name : file };
}

/**
 * 1.8: each account's games get their own entry. Entries from before that already hold games from
 * several accounts are marked as merged, so they stay one entry (and later games that day join them).
 */
function markMergedEntries(data: AppData) {
  const accounts = new Map<string, Set<string>>();
  for (const m of data.matches) {
    if (!m?.entryId || !m.accountId) continue;
    const set = accounts.get(m.entryId) ?? new Set<string>();
    set.add(m.accountId);
    accounts.set(m.entryId, set);
  }
  for (const { entry } of allEntries(data)) {
    if (!entry.auto || entry.auto.merged) continue;
    if ((accounts.get(entry.id)?.size ?? 0) > 1) entry.auto = { source: 'game', merged: true };
  }
}

function allEntries(data: AppData) {
  const out: { season: Season; day: Day; entry: Entry }[] = [];
  for (const season of data.seasons) for (const day of season.days) for (const entry of day.entries) out.push({ season, day, entry });
  return out;
}

/** Move every entry and match of activity `from` to activity `to`, then delete `from`. */
function mergeActivities(data: AppData, from: Activity, to: Activity) {
  for (const { entry } of allEntries(data)) if (entry.activityId === from.id) entry.activityId = to.id;
  for (const m of data.matches) if (m.activityId === from.id) m.activityId = to.id;
  data.activities = data.activities.filter((a) => a.id !== from.id);
}

/**
 * 1.0 → 1.1:
 * - "1s/2s/3s" become "Ranked 1s/2s/3s"; Casual 1s/2s/3s and Honor Duel are added ("Playlist 53" becomes Honor Duel).
 * - Games wrongly logged from freeplay/training are removed.
 * - Same activity logged twice on one day is merged into one entry.
 * - tracker.gg leftovers are dropped.
 */
function migrateToV2(data: AppData) {
  const games = gamesSection(data);
  const now = new Date().toISOString();

  // Game mode keys + new names for the old plain modes.
  for (const a of data.activities) {
    if (a.sectionId !== games.id) continue;
    const key = a.key ?? keyForLegacyName(a.name);
    if (!key) continue;
    a.key = key;
    const def = DEFAULT_GAME_MODES.find((d) => d.key === key);
    if (def && /^(1s|2s|3s|playlist \d+)$/i.test(a.name.trim())) a.name = def.name;
    if (def) a.builtIn = true;
  }

  // The same mode/name twice in a section (e.g. "Honor Duel" + renamed "Playlist 53") becomes one activity.
  for (const a of [...data.activities]) {
    if (!data.activities.includes(a)) continue;
    const twin = data.activities.find(
      (b) =>
        b !== a &&
        b.sectionId === a.sectionId &&
        ((a.key && b.key === a.key) || b.name.trim().toLowerCase() === a.name.trim().toLowerCase()),
    );
    if (twin) {
      const keep = twin.builtIn && !a.builtIn ? twin : a;
      mergeActivities(data, keep === a ? twin : a, keep);
    }
  }

  // Add the default modes that are missing.
  for (const def of DEFAULT_GAME_MODES) {
    if (data.activities.some((a) => a.sectionId === games.id && a.key === def.key)) continue;
    const act = gameModeActivity(def.key, def.name, games.id, 0, now);
    if (data.activities.some((a) => a.id === act.id)) act.id = uid();
    data.activities.push(act);
  }

  // Remove games that were logged from freeplay / training / offline (no online match id).
  const bogus = data.matches.filter((m) => !m.guid || playlistInfo(m.playlistId).kind === 'practice');
  if (bogus.length) {
    const ids = new Set(bogus.map((m) => m.id));
    for (const m of bogus) {
      const day = data.seasons.find((s) => s.id === m.seasonId)?.days.find((d) => d.id === m.dayId);
      const entry = day?.entries.find((e) => e.id === m.entryId);
      if (!day || !entry || entry.measure !== 'amount') continue;
      entry.amount = Math.max(0, (entry.amount ?? 0) - 1);
      if (m.result === 'win' && entry.wins) entry.wins--;
      if (m.result === 'loss' && entry.losses) entry.losses--;
      if (entry.auto && !entry.amount) day.entries = day.entries.filter((e) => e !== entry);
    }
    data.matches = data.matches.filter((m) => !ids.has(m.id));
    const used = new Set(allEntries(data).map((x) => x.entry.activityId));
    data.activities = data.activities.filter(
      (a) => !(a.sectionId === games.id && !a.builtIn && !used.has(a.id) && PRACTICE_MODE_NAMES.has(a.name.trim().toLowerCase())),
    );
  }

  // Wins without losses meant "the rest were losses"; store both so merged entries add up.
  const gameActs = new Set(data.activities.filter((a) => a.sectionId === games.id).map((a) => a.id));
  for (const { entry } of allEntries(data)) {
    if ((entry.auto as any)?.source && (entry.auto as any).source !== 'game') entry.auto = { source: 'game', accountId: entry.auto?.accountId };
    if (entry.measure === 'amount' && gameActs.has(entry.activityId) && entry.wins !== undefined && entry.losses === undefined) {
      entry.losses = Math.max(0, (entry.amount ?? 0) - entry.wins);
    }
  }

  // One entry per activity per day.
  for (const season of data.seasons) {
    for (const day of season.days) {
      const kept: Entry[] = [];
      for (const e of day.entries) {
        const target = kept.find((k) => k.activityId === e.activityId && k.measure === e.measure);
        if (!target) {
          kept.push(e);
          continue;
        }
        mergeInto(target, e);
        for (const m of data.matches) if (m.entryId === e.id) m.entryId = target.id;
      }
      day.entries = kept;
    }
  }

  // Default order: built-in modes first (Ranked, Casual, Honor Duel), then the rest oldest → newest.
  for (const section of data.sections) {
    const acts = data.activities.filter((a) => a.sectionId === section.id);
    const rank = (a: Activity) => {
      const i = DEFAULT_GAME_MODES.findIndex((d) => d.key === a.key);
      if (section.kind === 'games' && i >= 0) return i;
      if (a.builtIn && section.kind !== 'games') return -1;
      return 1000;
    };
    acts.sort((a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt));
    acts.forEach((a, i) => (a.order = i));
  }
}

/** Give activities without a position one at the end of their section (newest last). */
function ensureActivityOrder(data: AppData) {
  const missing = data.activities.filter((a) => typeof a.order !== 'number' || !Number.isFinite(a.order));
  missing.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const a of missing) a.order = nextActivityOrder(data, a.sectionId, a);
}

// ---------------------------------------------------------------- seasons & days

export function sortDays(season: Season) {
  season.days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function makeDays(startDate: string, count: number, offset = 0): Day[] {
  return Array.from({ length: count }, (_, i) => ({ id: uid(), date: addDays(startDate, offset + i), entries: [] }));
}

export function createSeason(data: AppData, number: number, startDate: string, days = DEFAULT_SEASON_DAYS, name?: string): Season {
  const season: Season = {
    id: uid(),
    number,
    name: name?.trim() || undefined,
    startDate,
    status: 'active',
    createdAt: new Date().toISOString(),
    days: makeDays(startDate, days),
  };
  data.seasons.push(season);
  return season;
}

/** Day number relative to the season start (Day 1 = start date). */
export function dayNumber(season: Season, day: Day): number {
  return diffDays(season.startDate, day.date) + 1;
}

/** Append n days after the last existing day. */
export function addDaysToSeason(season: Season, n: number) {
  const last = season.days[season.days.length - 1]?.date ?? addDays(season.startDate, -1);
  season.days.push(...makeDays(addDays(last, 1), n));
}

const dayHasContent = (d: Day) => d.entries.length > 0 || !!d.note?.trim();

/** Empty a day (its entries, notes and tracked matches). The day itself stays: days are only removed from the end. */
export function clearDay(data: AppData, seasonId: string, dayId: string) {
  const day = findSeason(data, seasonId)?.days.find((d) => d.id === dayId);
  if (!day) return 0;
  const n = day.entries.length;
  day.entries = [];
  delete day.note;
  delete day.hideRecord;
  data.matches = data.matches.filter((m) => m.dayId !== dayId);
  return n;
}

/** Remove the season's last day (the only day that can be removed). */
export function removeLastDay(data: AppData, seasonId: string): Day | null {
  const season = findSeason(data, seasonId);
  const last = season?.days[season.days.length - 1];
  if (!season || !last) return null;
  season.days.pop();
  data.matches = data.matches.filter((m) => m.dayId !== last.id);
  return last;
}

/** Add one day after the season's last day. */
export function addOneDay(data: AppData, seasonId: string): Day | null {
  const season = findSeason(data, seasonId);
  if (!season) return null;
  addDaysToSeason(season, 1);
  return season.days[season.days.length - 1];
}

/** Close a season: mark it completed and remove the remaining days after today (any with content are kept). */
export function closeSeason(data: AppData, seasonId: string, today = todayISO()) {
  const season = findSeason(data, seasonId);
  if (!season) return 0;
  season.status = 'closed';
  season.closedAt = new Date().toISOString();
  const before = season.days.length;
  season.days = season.days.filter((d) => d.date <= today || dayHasContent(d));
  return before - season.days.length;
}

// ---------------------------------------------------------------- changing a season's start date

const dayUsed = (d: Day) => dayHasContent(d) || !!d.routines?.length;

export interface StartPlan {
  start: string;
  /** The season's new last day. */
  end: string;
  /** Days before the new start: what's on them goes to the same day number (`to`), joining what's there. */
  moved: { day: Day; to: string; joins?: Day }[];
  /** Days with something on them that keep their date but get a new day number. */
  renumbered: { day: Day; from: number; to: number }[];
}

/**
 * What a new start date does. A day whose date is still in the season keeps it (it happened then), so
 * only its day number changes. A day before the new start has no place any more, so what's on it goes
 * to the day with the number it had (old day 1 → the new day 1). An active season keeps its length;
 * a completed one keeps its last day. Days with something on them are never cut off at the end.
 */
export function planSeasonStart(season: Season, start: string): StartPlan {
  const days = [...season.days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const oldStart = season.startDate;
  const oldEnd = days[days.length - 1]?.date ?? oldStart;
  let end = season.status === 'closed' && oldEnd >= start ? oldEnd : addDays(start, Math.max(1, days.length) - 1);
  const byDate = new Map(days.filter((d) => d.date >= start).map((d) => [d.date, d]));
  const moved: StartPlan['moved'] = [];
  for (const day of days) {
    if (day.date >= start) {
      if (dayUsed(day) && day.date > end) end = day.date;
      continue;
    }
    const to = addDays(start, diffDays(oldStart, day.date));
    moved.push({ day, to, joins: byDate.get(to) });
    if (dayUsed(day) && to > end) end = to;
  }
  const renumbered = days
    .filter((d) => d.date >= start && dayUsed(d))
    .map((day) => ({ day, from: diffDays(oldStart, day.date) + 1, to: diffDays(start, day.date) + 1 }))
    .filter((r) => r.from !== r.to);
  return { start, end, moved, renumbered };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Change a season's start date (see planSeasonStart). Returns false when there's nothing to change. */
export function changeSeasonStart(data: AppData, seasonId: string, start: string): boolean {
  const season = findSeason(data, seasonId);
  if (!season || !ISO_DATE.test(start) || start === season.startDate) return false;
  const plan = planSeasonStart(season, start);
  const slots = new Map(season.days.filter((d) => d.date >= start && d.date <= plan.end).map((d) => [d.date, d]));
  for (const { day, to } of plan.moved) {
    const there = slots.get(to);
    if (!there) {
      // Nothing there yet: the day itself moves (with its id, so its games and routines stay linked).
      day.date = to;
      slots.set(to, day);
      for (const m of data.matches) if (m.dayId === day.id) m.date = to;
    } else if (dayUsed(day)) {
      joinDay(data, season, day, there);
    }
  }
  const days: Day[] = [];
  for (let d = start; d <= plan.end; d = addDays(d, 1)) days.push(slots.get(d) ?? { id: uid(), date: d, entries: [] });
  season.days = days;
  season.startDate = start;
  return true;
}

/** The season's last date with something on it; with a plan, where that ends up after the new start date. */
export function lastUsedDate(season: Season, plan?: StartPlan): string | undefined {
  let last: string | undefined;
  const see = (date: string) => {
    if (!last || date > last) last = date;
  };
  for (const d of season.days) if (dayUsed(d) && (!plan || d.date >= plan.start)) see(d.date);
  if (plan) for (const m of plan.moved) if (dayUsed(m.day)) see(m.to);
  return last;
}

/**
 * Make `end` the season's last day: days are added, or removed from the end. Never before its start,
 * and never cutting off a day with something on it (returns false then).
 */
export function setSeasonEnd(data: AppData, seasonId: string, end: string): boolean {
  const season = findSeason(data, seasonId);
  if (!season || !ISO_DATE.test(end) || end < season.startDate) return false;
  const used = lastUsedDate(season);
  if (used && end < used) return false;
  sortDays(season);
  const current = seasonEndDate(season) ?? addDays(season.startDate, -1);
  if (end === current) return false;
  if (end < current) season.days = season.days.filter((d) => d.date <= end);
  else addDaysToSeason(season, diffDays(current, end));
  return true;
}

/** Everything on one day goes to another day of the season: entries (with their games), routines and the note. */
function joinDay(data: AppData, season: Season, from: Day, to: Day) {
  if (from.routines?.length) {
    to.routines = [...(to.routines ?? []), ...from.routines];
    from.routines = [];
  }
  const note = [to.note, from.note].map((n) => n?.trim()).filter(Boolean).join('\n\n');
  if (note) to.note = note;
  if (from.hideRecord) to.hideRecord = true;
  for (const e of [...from.entries]) moveEntry(data, { seasonId: season.id, dayId: from.id }, e.id, { seasonId: season.id, dayId: to.id });
}

export function seasonLabel(season: Season): string {
  return season.name ? `Season ${season.number} · ${season.name}` : `Season ${season.number}`;
}

export function seasonEndDate(season: Season): string | undefined {
  return season.days[season.days.length - 1]?.date;
}

export function findSeason(data: AppData, id: string) {
  return data.seasons.find((s) => s.id === id);
}

export function findDay(data: AppData, seasonId: string, dayId: string) {
  return findSeason(data, seasonId)?.days.find((d) => d.id === dayId);
}

// ---------------------------------------------------------------- sections & activities

export function activityById(data: AppData, id: string) {
  return data.activities.find((a) => a.id === id);
}

export function sectionById(data: AppData, id: string) {
  return data.sections.find((s) => s.id === id);
}

export function sectionOfActivity(data: AppData, activityId: string) {
  const a = activityById(data, activityId);
  return a ? sectionById(data, a.sectionId) : undefined;
}

/** The top-level Games section (where live matches are logged). */
export function gamesSection(data: AppData) {
  return data.sections.find((s) => s.kind === 'games' && !s.parentId) ?? data.sections.find((s) => s.kind === 'games')!;
}

/** Sections directly inside `parentId` (top-level sections when undefined), in the user's order. */
export function childSections(data: AppData, parentId?: string): Section[] {
  return data.sections.filter((s) => (s.parentId ?? undefined) === parentId).sort((a, b) => a.order - b.order);
}

/** All sections in tree order: each section followed by the sections inside it. */
export function sortedSections(data: AppData): Section[] {
  const out: Section[] = [];
  const walk = (parentId: string | undefined, seen: Set<string>) => {
    for (const s of childSections(data, parentId)) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
      walk(s.id, seen);
    }
  };
  walk(undefined, new Set());
  return out;
}

/** Root → section, e.g. [Training, Freeplay]. */
export function sectionPath(data: AppData, sectionId: string): Section[] {
  const out: Section[] = [];
  let cur = sectionById(data, sectionId);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.unshift(cur);
    cur = cur.parentId ? sectionById(data, cur.parentId) : undefined;
  }
  return out;
}

/** "Training › Freeplay" */
export function sectionLabel(data: AppData, sectionId: string, sep = ' › ') {
  return sectionPath(data, sectionId)
    .map((s) => s.name)
    .join(sep);
}

export function sectionDepth(data: AppData, sectionId: string) {
  return Math.max(0, sectionPath(data, sectionId).length - 1);
}

/** The section and every section inside it (any depth). */
export function descendantSectionIds(data: AppData, sectionId: string): Set<string> {
  const ids = new Set<string>([sectionId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of data.sections) {
      if (s.parentId && ids.has(s.parentId) && !ids.has(s.id)) {
        ids.add(s.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** "Training › Freeplay · Flicks" */
export function activityLabel(data: AppData, activityId: string) {
  const a = activityById(data, activityId);
  if (!a) return 'Unknown';
  return `${sectionLabel(data, a.sectionId)} · ${a.name}`;
}

/** Create a section, optionally inside another one (it then inherits its kind and color). */
export function createSection(data: AppData, name: string, color: string, parentId?: string): Section {
  const parent = parentId ? sectionById(data, parentId) : undefined;
  const siblings = childSections(data, parent?.id);
  const section: Section = {
    id: uid(),
    name: name.trim(),
    color,
    kind: parent ? parent.kind ?? 'other' : 'other',
    parentId: parent?.id,
    order: siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0,
  };
  data.sections.push(section);
  return section;
}

/**
 * Turn an activity into a section with the same name, in the same place. Everything logged so far
 * moves to an "Overall" activity inside it, so nothing is lost (e.g. Freeplay → Freeplay › Overall).
 */
export function activityToSection(data: AppData, activityId: string, innerName = 'Overall'): Section | null {
  const a = activityById(data, activityId);
  const parent = a ? sectionById(data, a.sectionId) : undefined;
  if (!a || !parent) return null;
  const section = createSection(data, a.name, parent.color, parent.id);
  a.sectionId = section.id;
  a.name = innerName;
  a.order = 0;
  a.builtIn = false;
  return section;
}

/** Delete a section with everything inside it. Returns how many activities were removed. */
export function deleteSectionTree(data: AppData, sectionId: string) {
  const ids = descendantSectionIds(data, sectionId);
  const acts = new Set(data.activities.filter((a) => ids.has(a.sectionId)).map((a) => a.id));
  data.sections = data.sections.filter((s) => !ids.has(s.id));
  data.activities = data.activities.filter((a) => !acts.has(a.id));
  for (const s of data.seasons) for (const d of s.days) d.entries = d.entries.filter((e) => !acts.has(e.activityId));
  data.matches = data.matches.filter((m) => !acts.has(m.activityId));
  dropActivitiesFromRoutines(data, acts);
  return acts.size;
}

/** Deleted activities leave the saved routines (routines already started on a day keep them). */
export function dropActivitiesFromRoutines(data: AppData, ids: Set<string>) {
  for (const r of data.routines) r.items = r.items.filter((i) => !ids.has(i.activityId));
}

/** Move a section among its siblings. */
export function moveSection(data: AppData, sectionId: string, index: number) {
  const s = sectionById(data, sectionId);
  if (!s) return;
  const list = childSections(data, s.parentId).filter((x) => x.id !== s.id);
  list.splice(Math.max(0, Math.min(list.length, index)), 0, s);
  list.forEach((x, i) => (x.order = i));
}

/** A section's activities in the user's order. */
export function sectionActivities(data: AppData, sectionId: string): Activity[] {
  return data.activities
    .filter((a) => a.sectionId === sectionId)
    .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
}

export function nextActivityOrder(data: AppData, sectionId: string, except?: Activity) {
  const orders = data.activities
    .filter((a) => a.sectionId === sectionId && a !== except && typeof a.order === 'number' && Number.isFinite(a.order))
    .map((a) => a.order);
  return orders.length ? Math.max(...orders) + 1 : 0;
}

/** Move an activity to position `index` inside its section and renumber the section. */
export function moveActivity(data: AppData, activityId: string, index: number) {
  const a = activityById(data, activityId);
  if (!a) return;
  const list = sectionActivities(data, a.sectionId).filter((x) => x.id !== a.id);
  const at = Math.max(0, Math.min(list.length, index));
  list.splice(at, 0, a);
  list.forEach((x, i) => (x.order = i));
}

export function isHonorDuel(a: Activity | undefined) {
  return a?.key === HONOR_DUEL_KEY;
}

/** Today's (or any date's) day in active seasons, newest season first. */
export function dayForDate(data: AppData, date: string): { season: Season; day: Day } | null {
  const seasons = [...data.seasons].filter((s) => s.status === 'active').sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
  for (const season of seasons) {
    const day = season.days.find((d) => d.date === date);
    if (day) return { season, day };
  }
  return null;
}

export function anyDayForDate(data: AppData, date: string): { season: Season; day: Day } | null {
  for (const season of data.seasons) {
    const day = season.days.find((d) => d.date === date);
    if (day) return { season, day };
  }
  return null;
}

// ---------------------------------------------------------------- the current day

/**
 * The date of the current day: games are logged to it and the app shows it as today. With
 * "End days yourself" (the default) it stays until the user ends it, so playing past midnight still
 * counts for the day the session started. A day left open for a whole extra day moves on by itself
 * (nobody plays that long in one go), and with the setting off a new day starts at midnight.
 */
export function currentDate(settings: Settings, today = todayISO()): string {
  const open = settings.endDayManually ? settings.openDay : undefined;
  if (!open || diffDays(open, today) >= 2 || diffDays(today, open) > 1) return today;
  return open;
}

/** The current day can be ended once its date has come (not when it's already tomorrow's day). */
export function canEndDay(settings: Settings, today = todayISO()) {
  return settings.endDayManually && currentDate(settings, today) <= today;
}

/** End the current day: from now on games go to the next day. Returns the new current date. */
export function endDay(data: AppData, today = todayISO()): string | null {
  const s = data.settings;
  if (!canEndDay(s, today)) return null;
  const ended = currentDate(s, today);
  s.endedDay = ended;
  s.openDay = addDays(ended, 1);
  return s.openDay;
}

/** The day the user just ended, while it can still be reopened (it's the day before the current one). */
export function reopenableDate(settings: Settings, today = todayISO()): string | null {
  const ended = settings.endDayManually ? settings.endedDay : undefined;
  if (!ended || diffDays(ended, today) > 1) return null;
  return addDays(currentDate(settings, today), -1) === ended ? ended : null;
}

/** Make the day that was just ended the current day again. */
export function reopenDay(data: AppData, today = todayISO()): boolean {
  const date = reopenableDate(data.settings, today);
  if (!date) return false;
  data.settings.openDay = date;
  delete data.settings.endedDay;
  return true;
}

/**
 * Find the day sync results go to. If an active season has started but has no day for
 * that date (e.g. it ran past 90 days), the missing days are appended up to that date.
 */
export function ensureSyncDay(data: AppData, date: string): { season: Season; day: Day; created: boolean } | null {
  const hit = dayForDate(data, date);
  if (hit) return { ...hit, created: false };
  const season = [...data.seasons]
    .filter((s) => s.status === 'active' && s.startDate <= date)
    .sort((a, b) => (a.startDate < b.startDate ? 1 : -1))[0];
  if (!season) return null;
  const last = season.days[season.days.length - 1]?.date;
  if (last && last > date) {
    // Date falls inside the season but its day was deleted: recreate just that day.
    const day: Day = { id: uid(), date, entries: [] };
    season.days.push(day);
    sortDays(season);
    return { season, day, created: true };
  }
  const missing = last ? diffDays(last, date) : diffDays(season.startDate, date) + 1;
  if (missing > 31) return null; // too far past the season's end: probably a stale season
  addDaysToSeason(season, missing);
  return { season, day: season.days.find((d) => d.date === date)!, created: true };
}

/** Find an activity by key (game modes) or name in a section, or create it at the end of the section. */
export function findOrCreateActivity(
  data: AppData,
  sectionId: string,
  name: string,
  measure: Measure,
  key?: string,
): Activity {
  const trimmed = name.trim();
  if (key) {
    // A game mode may live in a sub-section (e.g. after "turn into section"), so look in the whole tree.
    const tree = descendantSectionIds(data, sectionId);
    const byKey = data.activities.find((a) => tree.has(a.sectionId) && a.key === key);
    if (byKey) return byKey;
  }
  const existing = data.activities.find((a) => a.sectionId === sectionId && a.name.trim().toLowerCase() === trimmed.toLowerCase());
  if (existing) {
    if (key && !existing.key) existing.key = key;
    return existing;
  }
  const activity: Activity = {
    id: uid(),
    sectionId,
    name: trimmed,
    key,
    defaultMeasure: measure,
    order: nextActivityOrder(data, sectionId),
    createdAt: new Date().toISOString(),
  };
  data.activities.push(activity);
  return activity;
}

// ---------------------------------------------------------------- entries

export type EntryInput = Omit<Entry, 'id' | 'createdAt'>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Add `add` onto `target` (same activity + measure): times and amounts are summed, results are
 * summed, descriptions are kept.
 */
export function mergeInto(target: Entry, add: EntryInput | Entry, meta?: SessionMeta) {
  // What's added becomes a session of the entry (games from the live game connection are tracked
  // matches instead). Its note goes onto that session.
  const isEntry = 'id' in add && 'createdAt' in add;
  let parts: EntrySession[] = [];
  let noteOnSession = false;
  if (add.sessions) parts = add.sessions.map((s) => ({ ...s }));
  else if (isEntry) {
    parts = entrySessions(add as Entry).map((s) => ({ ...s }));
    noteOnSession = !add.auto;
  } else if (!add.auto && totalOf(add) > 0) {
    parts = [newSession(totalOf(add), add.note, meta)];
    noteOnSession = true;
  }
  if (parts.length) (target.auto ? (target.sessions ??= []) : ownSessions(target)).push(...parts);
  if (target.measure === 'time') {
    target.minutes = round2((target.minutes ?? 0) + (add.minutes ?? 0));
  } else {
    target.amount = (target.amount ?? 0) + (add.amount ?? 0);
    if (add.wins !== undefined || add.losses !== undefined) {
      target.wins = (target.wins ?? 0) + (add.wins ?? 0);
      target.losses = (target.losses ?? 0) + (add.losses ?? 0);
    }
  }
  const notes = [target.note, noteOnSession ? undefined : add.note].map((n) => n?.trim()).filter((n): n is string => !!n);
  target.note = notes.length ? [...new Set(notes)].join('\n') : undefined;
  if (add.auto) {
    const t = target.auto;
    const merged = { source: 'game' as const, merged: true };
    if (!t) target.auto = add.auto.merged ? merged : { source: 'game', accountId: add.auto.accountId };
    else if (t.merged) return;
    else if (add.auto.merged) target.auto = merged;
    // Games with no known account join whatever is there; an entry of only those is taken by the first account.
    else if (!add.auto.accountId) return;
    else if (!t.accountId) target.auto = { source: 'game', accountId: add.auto.accountId };
    else if (t.accountId !== add.auto.accountId) target.auto = merged;
  }
}

/** The day's entry that new values for this activity + measure are added to, if any. */
export function findDayEntry(day: Day, activityId: string, measure: Measure, excludeId?: string) {
  return day.entries.find((e) => e.id !== excludeId && e.activityId === activityId && e.measure === measure);
}

/** The day's entries for an activity + measure (one per account when games from different accounts are kept apart). */
export function dayEntriesOf(day: Day, activityId: string, measure: Measure, excludeId?: string) {
  return day.entries.filter((e) => e.id !== excludeId && e.activityId === activityId && e.measure === measure);
}

/** The day's total for an activity + measure, over all its entries. */
export function dayTotal(day: Day, activityId: string, measure: Measure) {
  return round2(dayEntriesOf(day, activityId, measure).reduce((a, e) => a + entryValue(e, measure), 0));
}

/**
 * The day's entry that new values for an activity are added to, if any.
 * - Games from the live game connection go to their account's entry, or to the entry where every
 *   account's games are merged. A hand-logged entry (or one with games of no known account) takes the
 *   games of the first account that plays.
 *   With `splitAccounts` off, all of an activity's games go into one entry (like before 1.8).
 * - Values added by hand go to the hand-logged entry, the merged one, or the only entry there is.
 */
export function entryTarget(
  day: Day,
  input: Pick<EntryInput, 'activityId' | 'measure' | 'auto'>,
  splitAccounts = true,
  excludeId?: string,
): Entry | undefined {
  const same = dayEntriesOf(day, input.activityId, input.measure, excludeId);
  const merged = same.find((e) => e.auto?.merged);
  const hand = same.find((e) => !e.auto);
  if (!input.auto) return hand ?? merged ?? (same.length === 1 ? same[0] : undefined);
  if (!splitAccounts || input.auto.merged) return merged ?? same[0];
  const id = input.auto.accountId;
  // A game with no known account (the player wasn't detected) joins any game entry.
  if (!id) return merged ?? same.find((e) => e.auto) ?? hand;
  return merged ?? same.find((e) => e.auto?.accountId === id) ?? same.find((e) => e.auto && !e.auto.accountId) ?? hand;
}

/** Add to the day's entry for the same activity (and account, for games), or create a new one next to its others. */
export function addToDay(day: Day, input: EntryInput, splitAccounts = true, meta?: SessionMeta): { entry: Entry; merged: boolean } {
  const target = entryTarget(day, input, splitAccounts);
  if (target) {
    mergeInto(target, input, meta);
    return { entry: target, merged: true };
  }
  const entry = newEntry(input);
  // Logged by hand, by a timer or a routine: the entry's first session (its note goes with it).
  if (!entry.auto && !entry.sessions && totalOf(entry) > 0) {
    entry.sessions = [newSession(totalOf(entry), entry.note, meta)];
    delete entry.note;
  }
  const siblings = dayEntriesOf(day, input.activityId, input.measure);
  if (siblings.length) day.entries.splice(day.entries.indexOf(siblings[siblings.length - 1]) + 1, 0, entry);
  else day.entries.push(entry);
  return { entry, merged: false };
}

/** One account's part of a game entry (from its tracked matches). */
export interface AccountPart {
  accountId?: string;
  games: number;
  wins: number;
  losses: number;
}

/** Which accounts an entry's games were played on (tracked matches), and how many were added by hand. */
export function entryAccountParts(data: AppData, entry: Entry): { parts: AccountPart[]; byHand: number } {
  const own = data.matches.filter((m) => m.entryId === entry.id);
  const map = new Map<string, AccountPart>();
  for (const m of own) {
    const k = m.accountId ?? '';
    const p = map.get(k) ?? { accountId: m.accountId, games: 0, wins: 0, losses: 0 };
    p.games++;
    if (m.result === 'win') p.wins++;
    else if (m.result === 'loss') p.losses++;
    map.set(k, p);
  }
  const order = new Map(data.accounts.map((a, i) => [a.id, i]));
  const rank = (p: AccountPart) => (p.accountId ? order.get(p.accountId) ?? 999 : 1000);
  const parts = [...map.values()].sort((a, b) => rank(a) - rank(b));
  const byHand = entry.measure === 'amount' ? Math.max(0, (entry.amount ?? 0) - own.length) : 0;
  return { parts, byHand };
}

/**
 * Put all of a day's entries for an activity (e.g. one per account) into one entry. Games played on
 * any account later that day join it. Returns the merged entry.
 */
export function mergeAccountEntries(data: AppData, seasonId: string, dayId: string, entryId: string): Entry | null {
  const day = findDay(data, seasonId, dayId);
  const entry = day?.entries.find((e) => e.id === entryId);
  if (!day || !entry) return null;
  const same = dayEntriesOf(day, entry.activityId, entry.measure);
  if (same.length < 2) return null;
  const [target, ...rest] = same;
  for (const e of rest) {
    mergeInto(target, e);
    for (const m of data.matches) if (m.entryId === e.id) m.entryId = target.id;
  }
  day.entries = day.entries.filter((e) => !rest.includes(e));
  if (target.auto) target.auto = { source: 'game', merged: true };
  return target;
}

/**
 * Give each account's games in an entry their own entry again. The account that played first stays
 * in this entry, with whatever was added by hand. Returns the entries, this one first.
 */
export function splitEntryByAccount(data: AppData, seasonId: string, dayId: string, entryId: string): Entry[] {
  const day = findDay(data, seasonId, dayId);
  const entry = day?.entries.find((e) => e.id === entryId);
  if (!day || !entry || entry.measure !== 'amount' || !entry.auto) return [];
  const own = data.matches.filter((m) => m.entryId === entry.id).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const groups = new Map<string, MatchRecord[]>();
  for (const m of own) groups.set(m.accountId ?? '', [...(groups.get(m.accountId ?? '') ?? []), m]);
  const keys = [...groups.keys()];
  entry.auto = { source: 'game', accountId: keys[0] || undefined };
  const results = entry.wins !== undefined || entry.losses !== undefined;
  const out = [entry];
  let at = day.entries.indexOf(entry);
  for (const k of keys.slice(1)) {
    const list = groups.get(k)!;
    const wins = list.filter((m) => m.result === 'win').length;
    const losses = list.filter((m) => m.result === 'loss').length;
    const e = newEntry({
      activityId: entry.activityId,
      measure: 'amount',
      amount: list.length,
      ...(results ? { wins, losses } : {}),
      auto: { source: 'game', accountId: k || undefined },
    });
    entry.amount = Math.max(0, (entry.amount ?? 0) - list.length);
    if (results) {
      entry.wins = Math.max(0, (entry.wins ?? 0) - wins);
      entry.losses = Math.max(0, (entry.losses ?? 0) - losses);
    }
    for (const m of list) m.entryId = e.id;
    day.entries.splice(++at, 0, e);
    out.push(e);
  }
  return out;
}

/** Whether a game mode's wins and losses count in your record (private matches can be left out in Settings). */
export function inRecord(data: AppData, activityId: string): boolean {
  if (data.settings.privateInRecord !== false) return true;
  const key = activityById(data, activityId)?.key;
  return !key || !PRIVATE_KEYS.has(key);
}

/** Whether a tracked game's result counts in your record. */
export function matchInRecord(data: AppData, m: MatchRecord): boolean {
  if (data.settings.privateInRecord !== false) return true;
  return playlistInfo(m.playlistId).kind !== 'private' && inRecord(data, m.activityId);
}

/** What part of an entry to move to another day (all of it when left out). */
export interface MovePart {
  minutes?: number;
  amount?: number;
  wins?: number;
  losses?: number;
  /** Tracked matches of the entry that go along with the moved games. */
  matchIds?: string[];
  /** Sessions of the entry to move (their minutes or amounts are what's moved). */
  sessionIds?: string[];
}

/**
 * Move an entry, or part of it, to another day. It's added to that day's entry for the same
 * activity (and account) and the tracked matches it moves go along.
 * Returns the entry it ended up in on the other day.
 */
export function moveEntry(
  data: AppData,
  from: { seasonId: string; dayId: string },
  entryId: string,
  to: { seasonId: string; dayId: string },
  part?: MovePart,
): Entry | null {
  const src = findDay(data, from.seasonId, from.dayId);
  const toSeason = findSeason(data, to.seasonId);
  const dst = toSeason?.days.find((d) => d.id === to.dayId);
  const entry = src?.entries.find((e) => e.id === entryId);
  if (!src || !dst || !toSeason || !entry || src === dst) return null;
  const own = data.matches.filter((m) => m.entryId === entry.id);
  const upTo = (v: number | undefined, max: number, all: number) => Math.min(max, Math.max(0, round2(v ?? all)));
  const input: EntryInput = { activityId: entry.activityId, measure: entry.measure };
  // Whole sessions picked: what they add up to is what moves.
  const pickedIds = new Set(part?.sessionIds ?? []);
  const picked = pickedIds.size ? entrySessions(entry).filter((s) => pickedIds.has(s.id)) : [];
  if (pickedIds.size) {
    if (!picked.length) return null;
    const sum = round2(picked.reduce((a, s) => a + s.value, 0));
    part = entry.measure === 'time' ? { minutes: sum, sessionIds: part!.sessionIds } : { amount: sum, sessionIds: part!.sessionIds };
  }
  let whole: boolean;
  let moving = own;
  let movedSessions: EntrySession[] = [];
  if (entry.measure === 'time') {
    const total = entry.minutes ?? 0;
    const m = upTo(part?.minutes, total, total);
    whole = m >= total;
    if (!whole && m <= 0) return null;
    input.minutes = m;
    if (!whole) {
      entry.minutes = round2(total - m);
      movedSessions = picked.length ? takeSessions(entry, pickedIds) : takeFromEnd(entry, m);
    }
  } else {
    const total = entry.amount ?? 0;
    const a = upTo(part?.amount, total, total);
    whole = a >= total;
    if (!whole && a <= 0) return null;
    input.amount = a;
    if (entry.wins !== undefined || entry.losses !== undefined) {
      const w = whole ? entry.wins ?? 0 : Math.min(a, upTo(part?.wins, entry.wins ?? 0, 0));
      const l = whole ? entry.losses ?? 0 : Math.min(a - w, upTo(part?.losses, entry.losses ?? 0, 0));
      input.wins = w;
      input.losses = l;
      if (!whole) {
        entry.wins = (entry.wins ?? 0) - w;
        entry.losses = (entry.losses ?? 0) - l;
      }
    }
    if (!whole) {
      const ids = new Set(part?.matchIds ?? []);
      moving = own.filter((m) => ids.has(m.id)).slice(0, a);
      entry.amount = total - a;
      // The games added by hand that go along come off the entry's latest sessions.
      movedSessions = picked.length ? takeSessions(entry, pickedIds) : takeFromEnd(entry, a - moving.length);
    }
  }
  if (whole) {
    // Its sessions go along (their notes with them); a game entry's own note too.
    input.note = entry.auto ? entry.note : undefined;
    movedSessions = entry.auto ? entry.sessions ?? [] : entrySessions(entry);
    src.entries = src.entries.filter((e) => e !== entry);
  }
  if (movedSessions.length) input.sessions = movedSessions.map((s) => ({ ...s }));
  if (entry.auto && (whole || moving.length)) {
    input.auto = { ...entry.auto };
    // Part of a merged entry, all from one account: it goes to that account's entry there.
    const keys = new Set(moving.map((m) => m.accountId ?? ''));
    if (!whole && entry.auto.merged && keys.size === 1) input.auto = { source: 'game', accountId: [...keys][0] || undefined };
  }
  const { entry: target } = addToDay(dst, input, data.settings.splitAccounts);
  for (const m of moving) {
    m.seasonId = toSeason.id;
    m.dayId = dst.id;
    m.date = dst.date;
    m.entryId = target.id;
  }
  trimRoutineLogs(src, entry.activityId, entry.measure);
  return target;
}

/**
 * Delete one tracked game (e.g. a game that wasn't yours or was cancelled). It's taken off its
 * entry too: one game less, and its win or loss. An entry left with no games is removed.
 */
export function deleteMatch(data: AppData, matchId: string): boolean {
  const match = data.matches.find((m) => m.id === matchId);
  if (!match) return false;
  data.matches = data.matches.filter((m) => m !== match);
  const day = findDay(data, match.seasonId, match.dayId);
  const entry = day?.entries.find((e) => e.id === match.entryId);
  if (!day || !entry || entry.measure !== 'amount') return true;
  const amount = Math.max(0, (entry.amount ?? 0) - 1);
  if (amount <= 0) {
    day.entries = day.entries.filter((e) => e !== entry);
  } else {
    entry.amount = amount;
    if (entry.wins !== undefined || entry.losses !== undefined) {
      let wins = entry.wins ?? 0;
      let losses = entry.losses ?? 0;
      if (match.result === 'win' && wins > 0) wins--;
      else if (match.result === 'loss' && losses > 0) losses--;
      // Never more results than games.
      losses = Math.min(losses, amount);
      wins = Math.min(wins, amount - losses);
      entry.wins = wins;
      entry.losses = losses;
    }
  }
  trimRoutineLogs(day, entry.activityId, 'amount');
  return true;
}

/** After work left a day, its routine items keep only what the day still has (and open again if that's not enough). */
function trimRoutineLogs(day: Day, activityId: string, measure: Measure) {
  const items = (day.routines ?? []).flatMap((r) => r.items).filter((i) => i.activityId === activityId && itemMeasure(i) === measure);
  if (!items.length) return;
  let left = dayTotal(day, activityId, measure);
  for (const i of items) {
    const own = ownLogged(i);
    const keep = Math.min(own, left);
    left = round2(left - keep);
    if (keep >= own) continue;
    if (measure === 'amount') i.loggedAmount = keep;
    else i.loggedMinutes = keep;
    if (!keep) {
      delete i.loggedAmount;
      delete i.loggedMinutes;
    }
    // Done again right away if what the day still has covers it.
    i.done = false;
  }
}

export function entryValue(e: Entry, measure: Measure): number {
  if (e.measure !== measure) return 0;
  return measure === 'time' ? e.minutes ?? 0 : e.amount ?? 0;
}

export function describeEntry(e: Entry): string {
  if (e.measure === 'time') return `${+(e.minutes ?? 0).toFixed(1)} min`;
  return `${e.amount ?? 0}`;
}

export function isToday(date: string) {
  return date === todayISO();
}

export function newEntry(partial: EntryInput): Entry {
  return { id: uid(), createdAt: new Date().toISOString(), ...partial };
}

// ---------------------------------------------------------------- sessions (1.10)

/** How a session was logged (passed along when something is added to a day). */
export interface SessionMeta {
  by?: SessionSource;
  routineItemId?: string;
}

/** An entry's total in its own measure. */
const totalOf = (e: Pick<Entry, 'measure' | 'minutes' | 'amount'>) => (e.measure === 'time' ? e.minutes ?? 0 : e.amount ?? 0);

function newSession(value: number, note?: string, meta?: SessionMeta): EntrySession {
  const s: EntrySession = { id: uid(), value: round2(value), at: new Date().toISOString() };
  const n = note?.trim();
  if (n) s.note = n;
  if (meta?.by) s.by = meta.by;
  if (meta?.routineItemId) s.routineItemId = meta.routineItemId;
  return s;
}

/**
 * The sessions an entry is made of, oldest first. An entry from before 1.10 is one session (with the
 * entry's note); a game entry without a list has none (its games are the tracked matches).
 */
export function entrySessions(e: Entry): EntrySession[] {
  if (e.sessions) return e.sessions;
  if (e.auto) return [];
  const v = totalOf(e);
  if (v <= 0) return [];
  const s: EntrySession = { id: `${e.id}-0`, value: round2(v), at: e.createdAt };
  if (e.note?.trim()) s.note = e.note.trim();
  return [s];
}

/** The entry's own session list (made from its total for entries from before 1.10, the note moving onto it). */
function ownSessions(e: Entry): EntrySession[] {
  if (!e.sessions) {
    e.sessions = entrySessions(e).map((s) => ({ ...s }));
    if (!e.auto) delete e.note;
  }
  return e.sessions;
}

/** Every note of an entry: its own (game entries) and each session's. */
export function entryNotes(e: Entry): string[] {
  const all = [e.note, ...entrySessions(e).map((s) => s.note)].map((n) => n?.trim()).filter((n): n is string => !!n);
  return [...new Set(all)];
}

/** Take `v` off the entry's latest sessions (splitting one if needed). Returns what was taken, oldest first. */
function takeFromEnd(e: Entry, v: number): EntrySession[] {
  if (!e.sessions && e.auto) return [];
  const list = ownSessions(e);
  const out: EntrySession[] = [];
  let left = round2(v);
  while (left > 0 && list.length) {
    const s = list[list.length - 1];
    if (s.value <= left) {
      list.pop();
      out.unshift(s);
      left = round2(left - s.value);
    } else {
      // Part of a session: the note stays with the part that stays.
      s.value = round2(s.value - left);
      const piece: EntrySession = { id: uid(), value: left, at: s.at };
      if (s.by) piece.by = s.by;
      out.unshift(piece);
      left = 0;
    }
  }
  return out;
}

/** Take these sessions out of the entry. */
function takeSessions(e: Entry, ids: Set<string>): EntrySession[] {
  const list = ownSessions(e);
  const out = list.filter((s) => ids.has(s.id));
  e.sessions = list.filter((s) => !ids.has(s.id));
  return out;
}

/** Take `v` off an entry's sessions: first off what a routine item logged, then off the latest. */
function takeOff(e: Entry, v: number, routineItemId?: string) {
  if (!e.sessions && e.auto) return;
  const list = ownSessions(e);
  let left = round2(v);
  for (const s of list) {
    if (!routineItemId || s.routineItemId !== routineItemId || left <= 0) continue;
    const t = Math.min(left, s.value);
    s.value = round2(s.value - t);
    left = round2(left - t);
  }
  e.sessions = list.filter((s) => s.value > 0);
  if (left > 0) takeFromEnd(e, left);
}

/**
 * After an entry's total changed outside its sessions (edited by hand): the sessions follow. More is
 * added to the latest session, less comes off the latest ones. `handTotal` is the entry's total
 * (for game entries, the part not from tracked matches).
 */
export function fitSessions(e: Entry, handTotal: number) {
  if (!e.sessions && e.auto) return;
  const list = ownSessions(e);
  const diff = round2(handTotal - list.reduce((a, s) => a + s.value, 0));
  if (diff > 0) {
    if (list.length) list[list.length - 1].value = round2(list[list.length - 1].value + diff);
    else list.push(newSession(diff, undefined, { by: 'hand' }));
  } else if (diff < 0) takeFromEnd(e, -diff);
}

/** Load-time check of an entry's sessions (dropped if broken; their sum always matches the entry's total). */
function normalizeSessions(e: Entry) {
  if (!Array.isArray(e.sessions)) {
    delete e.sessions;
    return;
  }
  e.sessions = e.sessions
    .filter((s: any) => s && typeof s === 'object' && typeof s.value === 'number' && Number.isFinite(s.value) && s.value > 0)
    .map((s: any) => {
      const out: EntrySession = { ...s, id: typeof s.id === 'string' && s.id ? s.id : uid(), at: typeof s.at === 'string' ? s.at : e.createdAt };
      if (typeof out.note !== 'string' || !out.note.trim()) delete out.note;
      return out;
    });
  if (!e.auto) fitSessions(e, totalOf(e));
}

/**
 * Change one session of an entry (its minutes or amount, and/or its note); the entry's total follows.
 * A session at 0 is removed, and an entry left with nothing goes away. Returns false if not found.
 */
export function updateSession(
  data: AppData,
  seasonId: string,
  dayId: string,
  entryId: string,
  sessionId: string,
  change: { value?: number; note?: string },
): boolean {
  const day = findDay(data, seasonId, dayId);
  const e = day?.entries.find((x) => x.id === entryId);
  if (!day || !e) return false;
  if (!entrySessions(e).some((x) => x.id === sessionId)) return false;
  const s = ownSessions(e).find((x) => x.id === sessionId)!;
  if (change.note !== undefined) {
    const n = change.note.trim();
    if (n) s.note = n;
    else delete s.note;
  }
  if (change.value !== undefined) {
    const v = round2(Math.max(0, change.value));
    const diff = round2(v - s.value);
    if (!diff) return true;
    s.value = v;
    if (e.measure === 'time') e.minutes = round2(Math.max(0, (e.minutes ?? 0) + diff));
    else {
      e.amount = round2(Math.max(0, (e.amount ?? 0) + diff));
      if (e.wins !== undefined || e.losses !== undefined) {
        // Never more results than games.
        e.losses = Math.min(e.losses ?? 0, e.amount);
        e.wins = Math.min(e.wins ?? 0, e.amount - e.losses);
      }
    }
    if (v <= 0) e.sessions = e.sessions!.filter((x) => x !== s);
    if (totalOf(e) <= 0 && !e.auto) day.entries = day.entries.filter((x) => x !== e);
    if (diff < 0) trimRoutineLogs(day, e.activityId, e.measure);
  }
  return true;
}

/** Delete one session of an entry (its minutes or amount come off the day). */
export function deleteSession(data: AppData, seasonId: string, dayId: string, entryId: string, sessionId: string): boolean {
  return updateSession(data, seasonId, dayId, entryId, sessionId, { value: 0 });
}

/** Set (or clear) the note of one tracked game. */
export function setMatchNote(data: AppData, matchId: string, note: string): boolean {
  const m = data.matches.find((x) => x.id === matchId);
  if (!m) return false;
  const n = note.trim();
  if (n) m.note = n;
  else delete m.note;
  return true;
}

// ---------------------------------------------------------------- routines

export function routineById(data: AppData, id: string) {
  return data.routines.find((r) => r.id === id);
}

export function itemKind(i: { kind?: RoutineItemKind }): RoutineItemKind {
  return i.kind === 'amount' || i.kind === 'stopwatch' ? i.kind : 'time';
}

/** The entry measure an item logs to (amounts as a count, everything else as time). */
export function itemMeasure(i: { kind?: RoutineItemKind }): Measure {
  return itemKind(i) === 'amount' ? 'amount' : 'time';
}

/** What an item asks for: minutes, or a count for 'amount' items. Undefined for a stopwatch item. */
export function itemTarget(i: RoutineItem): number | undefined {
  const k = itemKind(i);
  if (k === 'stopwatch') return undefined;
  return k === 'amount' ? i.amount ?? 0 : i.minutes;
}

/** Whether an item is complete enough to keep: an activity, and a time or amount unless it's a stopwatch. */
export function routineItemValid(i: Partial<RoutineItem>): boolean {
  if (!i.activityId) return false;
  const k = itemKind(i);
  if (k === 'stopwatch') return true;
  return k === 'amount' ? Number(i.amount) > 0 : Number(i.minutes) > 0;
}

/** Keep only the fields an item's kind uses ('time' is stored without a kind, like 1.4 saves). */
export function tidyItem<T extends RoutineItem>(i: T): T {
  const kind = itemKind(i);
  const out = { ...i, minutes: kind === 'time' ? round2(Number(i.minutes) || 0) : 0 };
  if (kind === 'time') delete out.kind;
  else out.kind = kind;
  if (kind === 'amount') out.amount = round2(Number(i.amount) || 0);
  else delete out.amount;
  return out;
}

/** Planned minutes of the 'time' items. */
export function routineMinutes(items: RoutineItem[]) {
  return items.reduce((a, i) => a + (itemKind(i) === 'time' && i.minutes > 0 ? i.minutes : 0), 0);
}

export function hasStopwatchItems(items: RoutineItem[]) {
  return items.some((i) => itemKind(i) === 'stopwatch');
}

/** A value of an item in its unit: "10m" for time, "50×" for an amount. */
export function fmtItemValue(i: { kind?: RoutineItemKind }, value: number) {
  return itemMeasure(i) === 'amount' ? `${fmtNum(value, 2)}×` : fmtMinutes(value);
}

/** What an item asks for: "10m", "50×" or "Stopwatch". */
export function fmtItemPlan(i: RoutineItem) {
  const t = itemTarget(i);
  return t === undefined ? 'Stopwatch' : fmtItemValue(i, t);
}

/** How long a routine takes: "25m", "25m + stopwatch", "stopwatch", or '' when it's only amounts. */
export function routineLengthLabel(items: RoutineItem[]) {
  const min = routineMinutes(items);
  const sw = hasStopwatchItems(items);
  if (min > 0) return sw ? `${fmtMinutes(min)} + stopwatch` : fmtMinutes(min);
  return sw ? 'stopwatch' : '';
}

/** Save a new routine (items without an activity, or without a time / amount, are dropped). */
export function createRoutine(data: AppData, name: string, items: Omit<RoutineItem, 'id'>[]): Routine {
  const routine: Routine = {
    id: uid(),
    name: name.trim() || 'Routine',
    items: items.filter(routineItemValid).map((i) => tidyItem({ ...i, id: uid(), note: i.note?.trim() || undefined })),
    createdAt: new Date().toISOString(),
  };
  data.routines.push(routine);
  return routine;
}

/** What the routine itself added to the day for an item (taken off again when it's unticked). */
function ownLogged(i: DayRoutineItem) {
  return (itemMeasure(i) === 'amount' ? i.loggedAmount : i.loggedMinutes) ?? 0;
}

/** How far along a routine item is on its day. */
export interface RoutineItemState {
  /** What counts towards the item (minutes, or a count for 'amount' items). */
  progress: number;
  done: boolean;
  /** What's left to reach its target (0 when done, and for stopwatch items). */
  remaining: number;
  /** The part of `progress` that was logged outside the routine (before or after it was added). */
  outside: number;
}

/**
 * Where every routine item on a day stands, worked out from what the day's log really has, so
 * nothing is ever counted twice: an item only ever adds what's missing. For each activity, the
 * day's total goes first to what the routines logged themselves, then what was logged outside
 * them (timers, manual entries, before or after the routine was added) fills the items in order,
 * and anything beyond the plan shows on the first stopwatch item, or else on the last item.
 */
export function routineItemStates(day: Day): Map<string, RoutineItemState> {
  const items = (day.routines ?? []).flatMap((r) => r.items);
  const progress = new Map<string, number>();
  const byKey = new Map<string, DayRoutineItem[]>();
  for (const i of items) {
    const k = `${i.activityId}|${itemMeasure(i)}`;
    byKey.set(k, [...(byKey.get(k) ?? []), i]);
  }
  for (const list of byKey.values()) {
    const measure = itemMeasure(list[0]);
    let left = dayTotal(day, list[0].activityId, measure);
    for (const i of list) {
      const own = Math.min(left, ownLogged(i));
      progress.set(i.id, own);
      left = round2(left - own);
    }
    // Items the user unticked while other work covered them only count what they log themselves.
    const shared = list.filter((i) => !i.separate);
    for (const i of shared) {
      const t = itemTarget(i);
      if (t === undefined || left <= 0) continue;
      const take = Math.min(left, Math.max(0, t - progress.get(i.id)!));
      progress.set(i.id, progress.get(i.id)! + take);
      left = round2(left - take);
    }
    if (left > 0) {
      const to = shared.find((i) => itemKind(i) === 'stopwatch') ?? [...shared].reverse().find((i) => itemTarget(i) !== undefined);
      if (to) progress.set(to.id, progress.get(to.id)! + left);
    }
  }
  const out = new Map<string, RoutineItemState>();
  for (const i of items) {
    const p = round2(progress.get(i.id) ?? 0);
    const t = itemTarget(i);
    const done = !!i.done || (t !== undefined ? p >= t : !i.separate && p > 0);
    out.set(i.id, {
      progress: p,
      done,
      remaining: done || t === undefined ? 0 : round2(Math.max(0, t - p)),
      outside: round2(Math.max(0, p - ownLogged(i))),
    });
  }
  return out;
}

export function routineItemState(day: Day, itemId: string): RoutineItemState {
  return routineItemStates(day).get(itemId) ?? { progress: 0, done: false, remaining: 0, outside: 0 };
}

/** Start a routine on a day: its items are copied onto the day. What the day already has counts towards them. */
export function startRoutineOnDay(day: Day, routine: Routine): DayRoutine {
  const dr: DayRoutine = {
    id: uid(),
    routineId: routine.id,
    name: routine.name,
    items: routine.items.map((i) => tidyItem({ id: uid(), activityId: i.activityId, kind: i.kind, minutes: i.minutes, amount: i.amount, note: i.note })),
    startedAt: new Date().toISOString(),
    autoNext: true,
  };
  day.routines = [...(day.routines ?? []), dr];
  return dr;
}

export function findDayRoutine(day: Day, dayRoutineId: string) {
  return day.routines?.find((r) => r.id === dayRoutineId);
}

/** The first item that isn't done yet. */
/** The item a routine is on: the first one not done yet; skipped items come after the others, in order. */
export function nextRoutineItem(day: Day, dr: DayRoutine) {
  const states = routineItemStates(day);
  let next: DayRoutineItem | undefined;
  for (const i of dr.items) if (!states.get(i.id)?.done && (!next || (i.skips ?? 0) < (next.skips ?? 0))) next = i;
  return next;
}

/** An item can be skipped while it isn't done and something else in its routine still is to do. */
export function canSkipRoutineItem(day: Day, dr: DayRoutine, itemId: string) {
  const states = routineItemStates(day);
  const open = dr.items.filter((i) => !states.get(i.id)?.done);
  return open.some((i) => i.id === itemId) && open.length > 1;
}

/** The routine comes back to this item once everything else in it is done. */
function putLast(day: Day, dr: DayRoutine, item: DayRoutineItem) {
  const states = routineItemStates(day);
  item.skips = Math.max(0, ...dr.items.filter((i) => !states.get(i.id)?.done).map((i) => i.skips ?? 0)) + 1;
}

/**
 * Skip an item: it stays to do and the routine moves on; it comes back once everything else is done
 * (several skipped items in the order they were skipped). `trained` = minutes its timer already ran:
 * logged for the item, so only the rest is left when it comes back. Returns the item the routine is on now.
 */
export function skipRoutineItem(day: Day, dayRoutineId: string, itemId: string, trained = 0, by: SessionSource = 'timer', note?: string) {
  const dr = findDayRoutine(day, dayRoutineId);
  const item = dr?.items.find((i) => i.id === itemId);
  if (!dr || !item || !canSkipRoutineItem(day, dr, itemId)) return undefined;
  putLast(day, dr, item);
  const minutes = round2(Math.max(0, trained));
  if (minutes > 0 && itemMeasure(item) === 'time') {
    logRoutineTime(day, item, minutes, note, by);
    // A stopwatch item counts as done with any time on it: this one stays to do until its stopwatch is stopped.
    if (itemKind(item) === 'stopwatch') item.separate = true;
  }
  return nextRoutineItem(day, dr);
}

export function routineProgress(day: Day, dr: DayRoutine) {
  const states = routineItemStates(day);
  const st = (i: DayRoutineItem) => states.get(i.id) ?? { progress: 0, done: false };
  const done = dr.items.filter((i) => st(i).done).length;
  const sum = (kind: RoutineItemKind) => round2(dr.items.reduce((a, i) => a + (itemKind(i) === kind ? st(i).progress : 0), 0));
  return {
    done,
    total: dr.items.length,
    /** Time done on the items with a set time (including time logged outside the routine). */
    minutesDone: sum('time'),
    minutesTotal: routineMinutes(dr.items),
    /** Time done on the stopwatch items (no set time, so not part of minutesTotal). */
    stopwatchMinutes: sum('stopwatch'),
    complete: dr.items.length > 0 && done === dr.items.length,
  };
}

/**
 * Tick off a routine item and add it to the day. `value` (minutes, or a count for 'amount' items)
 * defaults to what's still missing, so work already on the day is never added again; a timer
 * passes what was actually done, a stopwatch item ticked by hand adds nothing.
 * A training with less time than it asks for isn't done: its time is logged, the rest stays to do and
 * the routine comes back to it at the end (like a skipped one).
 * Returns false if it was already done.
 */
export function completeRoutineItem(day: Day, dayRoutineId: string, itemId: string, value?: number, note?: string, by: SessionSource = 'routine') {
  const dr = findDayRoutine(day, dayRoutineId);
  const item = dr?.items.find((i) => i.id === itemId);
  if (!dr || !item) return false;
  const st = routineItemState(day, itemId);
  if (st.done) return false;
  const v = round2(Math.max(0, value ?? st.remaining));
  if (itemKind(item) === 'time' && v < st.remaining) {
    if (canSkipRoutineItem(day, dr, itemId)) putLast(day, dr, item);
    if (v > 0) logRoutineTime(day, item, v, note, by);
    return true;
  }
  item.done = true;
  delete item.skips;
  if (itemMeasure(item) === 'amount') {
    item.loggedAmount = v;
    if (v > 0) addToDay(day, { activityId: item.activityId, measure: 'amount', amount: v, note: note ?? item.note }, true, { by, routineItemId: item.id });
  } else {
    logRoutineTime(day, item, v, note, by);
  }
  return true;
}

/** Time trained for a routine item: on the day, and counted as the item's own. */
function logRoutineTime(day: Day, item: DayRoutineItem, minutes: number, note: string | undefined, by: SessionSource) {
  item.loggedMinutes = round2((item.loggedMinutes ?? 0) + minutes);
  if (minutes > 0) addToDay(day, { activityId: item.activityId, measure: 'time', minutes, note: note ?? item.note }, true, { by, routineItemId: item.id });
}

/** More time for a training of a routine that's already done ("+5 min" before the next one). False = not in it (any more). */
export function addRoutineTime(day: Day, dayRoutineId: string, itemId: string, minutes: number, note?: string, by: SessionSource = 'timer') {
  const item = findDayRoutine(day, dayRoutineId)?.items.find((i) => i.id === itemId);
  if (!item || itemMeasure(item) !== 'time') return false;
  logRoutineTime(day, item, round2(Math.max(0, minutes)), note, by);
  return true;
}

/**
 * Untick a routine item and take what it added off the day again. What was logged outside the
 * routine stays on the day; if that alone covers the item, the item stops counting it.
 */
export function undoRoutineItem(day: Day, dayRoutineId: string, itemId: string) {
  const item = findDayRoutine(day, dayRoutineId)?.items.find((i) => i.id === itemId);
  if (!item || !routineItemState(day, itemId).done) return false;
  const measure = itemMeasure(item);
  const v = ownLogged(item);
  // The entry the routine added to (the hand-logged one).
  const entry = entryTarget(day, { activityId: item.activityId, measure }) ?? findDayEntry(day, item.activityId, measure);
  if (entry && v > 0) {
    takeOff(entry, v, item.id);
    if (measure === 'amount') entry.amount = round2(Math.max(0, (entry.amount ?? 0) - v));
    else entry.minutes = round2(Math.max(0, (entry.minutes ?? 0) - v));
    if (!entryValue(entry, measure) && !entry.auto) day.entries = day.entries.filter((e) => e !== entry);
  }
  item.done = false;
  delete item.loggedMinutes;
  delete item.loggedAmount;
  if (routineItemState(day, itemId).done) item.separate = true;
  return true;
}

/** Take a routine off a day. What it already logged stays on the day. */
export function removeDayRoutine(day: Day, dayRoutineId: string) {
  day.routines = (day.routines ?? []).filter((r) => r.id !== dayRoutineId);
  if (!day.routines.length) delete day.routines;
}
