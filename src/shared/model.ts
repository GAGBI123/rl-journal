// Core data model shared by the main and renderer processes.

import type { MapsConfig, MapSort } from './maps';

export type Measure = 'time' | 'amount';
export type Platform = 'epic' | 'steam' | 'psn' | 'xbl' | 'switch' | 'other';

/** Current save-file schema. Older files are migrated in normalizeData(). */
export const DATA_VERSION = 3;

export interface Section {
  id: string;
  name: string;
  color: string;
  /** Built-in sections (Training, Games) can be renamed but not deleted. */
  builtIn?: boolean;
  /** Marks the section whose amount-entries count as "games" (enables wins). Sub-sections copy their top section's kind. */
  kind?: 'training' | 'games' | 'other';
  /** Set for a section inside another section (e.g. Freeplay inside Training). */
  parentId?: string;
  /** Position among its sibling sections. */
  order: number;
}

/** What a training is done in: Free Play, or a map from the maps folder (found by its path, else its file name). */
export type TrainingPlace = { kind: 'freeplay' } | { kind: 'map'; path: string; file: string; name: string };

export interface Activity {
  id: string;
  sectionId: string;
  name: string;
  defaultMeasure: Measure;
  builtIn?: boolean;
  /**
   * Stable id for game modes the live game connection logs to ("ranked-3s", "honor-duel", …).
   * Lets the user rename an activity without breaking automatic logging.
   */
  key?: string;
  /** Position inside its section (lower = first). */
  order: number;
  createdAt: string;
  /** 1.11: where this training is done (optional): opened, or prepared, when it starts. */
  place?: TrainingPlace;
}

export interface Entry {
  id: string;
  activityId: string;
  measure: Measure;
  /** Stored in minutes when measure === 'time'. */
  minutes?: number;
  /** Count when measure === 'amount'. */
  amount?: number;
  /** Wins among the games of this entry whose result is known. */
  wins?: number;
  /** Losses among the games of this entry whose result is known. */
  losses?: number;
  /** Optional description of what was done (e.g. "aerials, flicks"). */
  note?: string;
  createdAt: string;
  /**
   * Set when (part of) the entry was added by the live game connection. Each account's games get
   * their own entry (accountId); `merged` = games from all accounts go into this one entry.
   */
  auto?: { source: 'game'; accountId?: string; merged?: boolean };
  /**
   * 1.10: each time something was added to the entry by hand, by a timer or by a routine (the
   * entry's total is their sum; for game entries, the part not from tracked matches). Notes then
   * live on the sessions, not on the entry. Missing on entries from before 1.10 (one session).
   */
  sessions?: EntrySession[];
}

/** How a session got onto the day. */
export type SessionSource = 'hand' | 'timer' | 'stopwatch' | 'routine';

/** One part of an entry: e.g. 5 minutes of dribbling from a timer, then 10 more later. */
export interface EntrySession {
  id: string;
  /** Minutes (time entries) or the count (amount entries). */
  value: number;
  note?: string;
  /** When it was logged. */
  at: string;
  by?: SessionSource;
  /** The routine item that logged it (so unticking the item takes exactly this off). */
  routineItemId?: string;
}

export interface Day {
  id: string;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  entries: Entry[];
  note?: string;
  /** Hide this day's wins / losses on the day page (the user's choice, per day). */
  hideRecord?: boolean;
  /** Training routines started on this day (a copy of the routine, ticked off item by item). */
  routines?: DayRoutine[];
}

/**
 * How a routine item is measured: 'time' = a set number of minutes (countdown timer),
 * 'amount' = a count (e.g. 50 shots), 'stopwatch' = no set length, timed with a stopwatch.
 */
export type RoutineItemKind = 'time' | 'amount' | 'stopwatch';

/** One thing to do in a routine: an activity for a number of minutes, an amount, or a stopwatch. */
export interface RoutineItem {
  id: string;
  activityId: string;
  /** Missing in 1.4 saves (= 'time'). */
  kind?: RoutineItemKind;
  /** Planned minutes for 'time' items (0 for the other kinds). */
  minutes: number;
  /** Planned count for 'amount' items. */
  amount?: number;
  note?: string;
}

/** A saved training routine, e.g. "Warm-up": Freeplay 10 min, Aerials 15 min, … */
export interface Routine {
  id: string;
  name: string;
  items: RoutineItem[];
  createdAt: string;
}

export interface DayRoutineItem extends RoutineItem {
  done?: boolean;
  /** Minutes added to the day when it was completed (taken off again when it's unticked). */
  loggedMinutes?: number;
  /** Count added to the day when an 'amount' item was completed (taken off again when it's unticked). */
  loggedAmount?: number;
  /**
   * Only count what the routine logs for this item, not other work logged that day (set when the
   * user unticks an item that work logged outside the routine covered).
   */
  separate?: boolean;
  /**
   * Skipped (1.11.2): the routine went on without it and comes back to it once everything else is done.
   * A rising number, so items skipped again come back after the others, in order.
   */
  skips?: number;
}

/** A routine started on a day. Items are copied so later edits to the routine don't change past days. */
export interface DayRoutine {
  id: string;
  routineId?: string;
  name: string;
  items: DayRoutineItem[];
  startedAt: string;
  /** When an item's timer ends, start the next item's timer by itself. */
  autoNext?: boolean;
}

export interface Season {
  id: string;
  number: number;
  name?: string;
  startDate: string;
  status: 'active' | 'closed';
  closedAt?: string;
  createdAt: string;
  days: Day[];
}

export interface Account {
  id: string;
  label: string;
  platform: Platform;
  /** In-game names used to find you in live matches. */
  inGameNames: string[];
  /** Platform IDs ("Epic|abc|0") seen in live matches and linked to this account. */
  primaryIds: string[];
  /** Log this account's matches automatically. */
  liveGame: boolean;
  color: string;
  createdAt: string;
}

export interface MatchPlayer {
  name: string;
  primaryId?: string;
  teamNum: number;
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  demos: number;
  touches?: number;
}

/** A single game recorded by the live game connection. */
export interface MatchRecord {
  id: string;
  guid?: string;
  at: string;
  date: string;
  seasonId: string;
  dayId: string;
  entryId: string;
  activityId: string;
  accountId?: string;
  playlistId?: number;
  mode: string;
  arena?: string;
  result: 'win' | 'loss' | 'unknown';
  leftEarly?: boolean;
  me?: MatchPlayer;
  teamScore?: number;
  opponentScore?: number;
  overtime?: boolean;
  /** The user's note about this game. */
  note?: string;
  /** 1.32, private matches: the players on the other team. */
  opponents?: LocalPlayer[];
  /** 1.32, private matches: the friends it was played against (missing = not chosen yet, [] = nobody on the list). */
  friendIds?: string[];
  /** 1.44: the other players of the game (private matches: only your teammates, see `opponents` for the rest). */
  others?: OtherPlayer[];
  source: 'game';
}

export interface AppNotification {
  id: string;
  at: string;
  title: string;
  body: string;
  read: boolean;
  /** 'rank' (1.21): rank ups, drops and progress toward the next rank. */
  kind: 'sync' | 'info' | 'error' | 'rank';
  /** Optional navigation target. */
  target?: { seasonId: string; dayId?: string };
  /** 1.21: a page to open instead (1.27: or the Profile, for a new title). */
  page?: 'ranks' | 'profile' | 'friends';
}

/**
 * 1.21: what the notifications last said about your rank, so nothing is said twice (also after a
 * restart). Kept in the settings.
 */
export interface RankNotifyState {
  seasonId?: string;
  level: number;
  /** Highest progress step (25 / 50 / 75 / 90 %) toward the next rank told with the average, this climb. */
  avgStep: number;
  /** Highest step told with one big day of training + ranked games, on `date`. */
  dayStep: number;
  date?: string;
}

export interface LocalPlayer {
  name: string;
  primaryId?: string;
}

export interface OtherPlayer extends LocalPlayer {
  /** On your team. */
  mate?: boolean;
}

/** 1.44: an RL Journal player recognized in your games, with the accounts they were seen on. */
export interface RljPlayer {
  id: string;
  name: string;
  accounts: string[];
}

export function cleanRljPlayers(raw: unknown): RljPlayer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && p.id && typeof p.name === 'string' && p.name && Array.isArray(p.accounts))
    .map((p) => ({ id: p.id, name: p.name, accounts: p.accounts.filter((a: unknown) => typeof a === 'string') }));
}

export interface Settings {
  favorites: string[];
  liveGameEnabled: boolean;
  liveGamePort: number;
  ignorePrivateMatches: boolean;
  /** Private / third-party matches count in your wins and losses (off: they're logged as games only). */
  privateInRecord: boolean;
  /** Games from different accounts get their own entry on a day (off: one entry per mode, like before 1.8). */
  splitAccounts: boolean;
  /** Record wins and losses for auto-logged games (all modes except Honor Duel). */
  trackResultsGames: boolean;
  /** Record wins and losses for auto-logged Honor Duels. */
  trackResultsHonorDuel: boolean;
  systemNotifications: boolean;
  /** 1.21: what the notifications last said about your rank (unset until the first time). */
  rankNotify?: RankNotifyState;
  /** 1.27: ids of the ranked reward titles already announced (the "New item" screen), so none is shown twice. */
  titlesSeen?: string[];
  /** 1.33: who the user is playing private matches against now; only for games of that day (`date`). */
  friendSession?: { friendIds: string[]; date: string };
  closeToTray: boolean;
  /** Start when the user logs in (Windows and Linux). */
  startWithWindows: boolean;
  /** Download and install updates by itself. Off: only tell the user. */
  autoUpdate: boolean;
  /** Check GitHub for new versions at all (off = only when the user clicks "Check for updates"). */
  updateChecks: boolean;
  /** Show the small timer overlay on top of Rocket League while a timer runs. */
  timerOverlay: boolean;
  overlayPosition: OverlayPosition;
  /** How big the in-game timer overlay is, in % of its normal size (1.13; 100 = normal). */
  overlayScale: number;
  /** 1.12 only: the size picked from 4 sizes. Turned into overlayScale when the file is loaded. */
  overlaySize?: OverlaySize;
  /** Global shortcut that pauses / resumes the timer, also while in game ('' = off). Electron accelerator. */
  timerHotkey: string;
  /** Global shortcut that stops the timer / stopwatch and logs the time so far ('' = off). */
  timerFinishHotkey: string;
  /** Global shortcut that closes the overlay and brings it back (1.48; '' = off). */
  overlayHotkey: string;
  /** Global shortcut that skips the routine item the timer is for ('' = off). */
  timerSkipHotkey: string;
  /** Controller shortcuts: buttons held together (standard gamepad layout), [] = off. */
  padPause: number[];
  padFinish: number[];
  padSkip: number[];
  /** The controller the shortcuts were recorded with (for the button names while none is connected). */
  padStyle?: 'playstation' | 'xbox' | 'other';
  /** Pause a running timer while Rocket League isn't the window in front; go on when it's back. */
  timerPauseAway: boolean;
  /** Play a short sound when a timer finishes. */
  timerSound: boolean;
  /** After a minute in Free Play without a timer, offer to track it with a stopwatch. */
  freeplayOffer: boolean;
  /** The activity Free Play is tracked as (missing or deleted: "Freeplay" in the training section). */
  freeplayActivityId?: string;
  /** What happens when a training with a map starts: its map is loaded, you're asked first, or nothing. */
  trainingMaps: 'load' | 'ask' | 'off';
  /** The workshop maps folder ('' = the map loader isn't set up). */
  mapsDir: string;
  /** The Rocket League install maps are loaded into, when it isn't rlInstallDir (picked on the Maps page). */
  mapsInstallDir?: string;
  /** Global shortcut of the in-game map picker ('' = off). */
  mapHotkey: string;
  /** Put the original Underpass back when the app quits. */
  mapRestoreOnExit: boolean;
  mapSort: MapSort;
  /** Paths of favorite maps. */
  mapFavorites: string[];
  /** The user's own pictures for maps, by map path. */
  mapImages: Record<string, string>;
  /** The separate RL Map Loader app's settings were looked for (they're taken over once). */
  mapsImported?: boolean;
  /** Day page: the tracked matches card is open (remembered when the user opens or closes it). */
  dayMatchesOpen: boolean;
  /** Day page: the Training box shows minutes only (96 min), not hours and minutes (1.31.1, off by
   * default; click the time to switch). 1.31.0 saved it as `dayTrainingMinutes`, on by default: ignored. */
  dayMinutesOnly: boolean;
  /** 1.40: how the ranks look: the journal's own (unset) or Rocket League's (only for the owner's profile name for now). */
  rankStyle?: 'journal' | 'rl';
  /** Day page: how the tracked matches are sorted. */
  dayMatchesSort: MatchSort;
  /** Day page: how the entries of the games section(s) are sorted. */
  dayGamesSort: EntrySort;
  /**
   * Days end when the user presses "End day" (default), not at midnight: games keep going to the
   * current day, so a session past midnight counts for the day it started.
   */
  endDayManually: boolean;
  /** With endDayManually: the date of the day games are logged to (the current day). */
  openDay?: string;
  /** The date the user last ended with "End day" (it can be reopened while it's the day before the current one). */
  endedDay?: string;
  /** Players seen in the last live match, used for "that's me" linking. */
  lastMatchPlayers?: LocalPlayer[];
  /** The player last seen controlling the game on this PC. */
  lastLocalPlayer?: LocalPlayer;
  /** App version that last opened this file (used for the "updated" message). */
  lastRunVersion?: string;
  /**
   * The Rocket League install folder (picked by the user or found), remembered so the Stats API can
   * be turned back on after a game update resets it.
   */
  rlInstallDir?: string;
  /** Rocket League season dates downloaded from the project's GitHub (newer than the ones built in). */
  rlSeasons?: RlSeasonInfo[];
  /** The app's look: 'aurora' (1.7, default) or 'classic' (the original look). */
  theme: ThemeId;
  /** The user's own colors on top of the look (CSS hex colors). */
  customColors?: CustomColors;
  /** How long times are shown: 'days' = 1d 4h 20m (default), 'hours' = 28h 20m (never in days). */
  timeFormat: TimeFormat;
  /** One-time settings changes already applied to this file (see normalizeData). */
  settingsRev?: number;
}

export type ThemeId = 'aurora' | 'classic';
export type TimeFormat = 'days' | 'hours';

/** Orders for the tracked matches on the day page (newest first within each group). */
export type MatchSort = 'recent' | 'oldest' | 'mode' | 'account' | 'result' | 'points';

/** Orders for the entries of a games section on the day page ('logged' = most recent first; ties keep the order they were logged in). */
export type EntrySort = 'logged' | 'mode' | 'account' | 'games' | 'wins';

/** Colors the user can change in Settings → Appearance. */
export type ColorKey = 'accent' | 'accent2' | 'background' | 'surface' | 'text' | 'win' | 'loss';
export type CustomColors = Partial<Record<ColorKey, string>>;

/** Start (and end, when known) of an official Rocket League competitive season. */
export interface RlSeasonInfo {
  number: number;
  start: string;
  end?: string;
}

export type OverlayPosition = 'top-left' | 'top-center' | 'top-right';

/** 1.12's overlay sizes (Small … Extra large) and the % each one became in 1.13. */
export type OverlaySize = 'small' | 'medium' | 'large' | 'xlarge';
export const OVERLAY_SIZE_PCT: Record<OverlaySize, number> = { small: 80, medium: 100, large: 130, xlarge: 160 };

/** Overlay size limits, in %. 0% means the overlay isn't shown at all. */
export const OVERLAY_SCALE_MIN = 0;
export const OVERLAY_SCALE_MAX = 400;

/** A whole % between the limits (100 for anything that isn't a number). */
export function clampOverlayScale(pct: unknown): number {
  const n = typeof pct === 'number' && Number.isFinite(pct) ? Math.round(pct) : 100;
  return Math.min(OVERLAY_SCALE_MAX, Math.max(OVERLAY_SCALE_MIN, n));
}

/** Settings the main process needs (sent whenever they change). */
export interface MainSettings {
  closeToTray: boolean;
  startWithWindows: boolean;
  autoUpdate: boolean;
  updateChecks: boolean;
  timerOverlay: boolean;
  overlayPosition: OverlayPosition;
  /** Overlay size in % (1.13). */
  overlayScale?: number;
  timerHotkey: string;
  timerFinishHotkey: string;
  overlayHotkey?: string;
  timerSkipHotkey: string;
  timerPauseAway: boolean;
  /** The install whose Stats API is kept on after game updates ('' = none: auto-logging off or no folder known). */
  statsApiDir?: string;
  /** Auto-logging is on but no install is remembered yet: look for one that was set up before. */
  statsApiFind?: boolean;
  /** The game was connected before (it reported who plays), so its Stats API had been turned on. */
  statsApiUsed?: boolean;
  maps: MapsConfig;
}

export interface AppData {
  version: number;
  seasons: Season[];
  sections: Section[];
  activities: Activity[];
  routines: Routine[];
  accounts: Account[];
  matches: MatchRecord[];
  notifications: AppNotification[];
  settings: Settings;
  /** 1.15: the Profile page (a name and a picture). Missing until the user sets one. */
  profile?: Profile;
  /** 1.32: friends you play private matches against (Friends page). */
  friends?: Friend[];
  /** 1.44: RL Journal players recognized in your games. */
  rljPlayers?: RljPlayer[];
}

/** 1.32: a friend you keep score against in private matches. */
export interface Friend {
  id: string;
  name: string;
  /** Platform ids seen in games against them, so their next games are recognized. */
  primaryIds: string[];
  /** 1.44: the RL Journal player this is (missing for friends added by name before 1.44, until they're connected). */
  playerId?: string;
  /** Wins / losses against them counted by hand (games the app didn't log). */
  extraWins?: number;
  extraLosses?: number;
  createdAt: string;
}

export const FRIEND_NAME_MAX = 40;

/** Clean friends list from a file: only ones with an id and a name. */
export function cleanFriends(raw: unknown): Friend[] {
  if (!Array.isArray(raw)) return [];
  const count = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.floor(n) : undefined);
  const out: Friend[] = [];
  for (const f of raw) {
    if (!f || typeof f !== 'object' || typeof f.id !== 'string' || !f.id || typeof f.name !== 'string' || !f.name.trim()) continue;
    if (out.some((x) => x.id === f.id)) continue;
    const extraWins = count(f.extraWins);
    const extraLosses = count(f.extraLosses);
    out.push({
      id: f.id,
      name: f.name.trim().slice(0, FRIEND_NAME_MAX),
      primaryIds: Array.isArray(f.primaryIds) ? f.primaryIds.filter((x: unknown) => typeof x === 'string') : [],
      ...(typeof f.playerId === 'string' && f.playerId ? { playerId: f.playerId } : {}),
      ...(extraWins ? { extraWins } : {}),
      ...(extraLosses ? { extraLosses } : {}),
      createdAt: typeof f.createdAt === 'string' ? f.createdAt : new Date().toISOString(),
    });
  }
  return out;
}

/** The player's profile (Profile page). */
export interface Profile {
  name?: string;
  /** Square picture as a small data URL (JPEG, 256 px). */
  picture?: string;
  /** 1.27: the ranked reward title shown on the profile (its id, see lib/titles.ts). */
  title?: string;
}

/** Longest profile name / largest profile picture data URL kept. */
export const PROFILE_NAME_MAX = 40;
export const PROFILE_PICTURE_MAX = 1_500_000;

/** A clean profile, or undefined if there's nothing valid in it. */
export function cleanProfile(raw: unknown): Profile | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: Profile = {};
  if (typeof r.name === 'string' && r.name.trim()) out.name = r.name.trim().slice(0, PROFILE_NAME_MAX);
  if (typeof r.picture === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(r.picture) && r.picture.length <= PROFILE_PICTURE_MAX) out.picture = r.picture;
  if (typeof r.title === 'string' && r.title && r.title.length <= 100) out.title = r.title;
  return out.name || out.picture || out.title ? out : undefined;
}

/** Payload sent from the main process when a live match finishes. */
export interface LiveMatchResult {
  guid?: string;
  endedAt: string;
  playlistId?: number;
  arena?: string;
  winnerTeamNum?: number;
  leftEarly: boolean;
  overtime: boolean;
  teams: { teamNum: number; score: number; name?: string }[];
  players: MatchPlayer[];
  /** The player controlling the game on this PC (the camera target), when known. */
  localPlayer?: { name: string; primaryId?: string; teamNum: number };
  /**
   * The game never got going (e.g. cancelled because a player didn't join): no touches, goals or
   * clock time. Never logged.
   */
  notStarted?: boolean;
  /**
   * The player on this PC only watched this game (e.g. an Honor Duel between two others after a
   * match in the same lobby). Never logged.
   */
  spectated?: boolean;
}

export type LiveStatus =
  | { state: 'disabled' }
  | { state: 'waiting'; detail?: string }
  | { state: 'connected'; inMatch: boolean; playlistId?: number; arena?: string; player?: LocalPlayer };

export interface StatsApiSetupResult {
  ok: boolean;
  /** The install folder that was used. */
  installDir?: string;
  path?: string;
  message: string;
  needsRestart?: boolean;
}

export type UpdateStatus =
  | { state: 'unsupported'; reason: string }
  | { state: 'idle'; lastCheck?: string }
  | { state: 'checking' }
  | { state: 'none'; lastCheck: string }
  | { state: 'available'; version: string; notes?: string }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'downloaded'; version: string; notes?: string }
  | { state: 'installing'; version: string }
  | { state: 'error'; message: string };
