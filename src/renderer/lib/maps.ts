// Maps for trainings: which map (or Free Play) belongs to an activity, and what the overlay says about it.
import type { Activity, AppData, LiveStatus, TrainingPlace } from '../../shared/model';
import { OPEN_UNDERPASS, type MapItem, type MapJob, type MapsState } from '../../shared/maps';
import type { OverlayPrompt } from '../../shared/prompt';
import { activityById, childSections, createSection, findOrCreateActivity, sectionActivities, sectionOfActivity } from './journal';

/** A color for a map without a picture, always the same for the same name. */
export function hueOf(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

/** The map of the library a training uses: by its path, else (the folder moved, another PC) by its file name. */
export function findMap(maps: MapItem[], place: TrainingPlace | undefined): MapItem | undefined {
  if (place?.kind !== 'map') return undefined;
  const path = place.path.toLowerCase();
  const file = place.file.toLowerCase();
  return maps.find((m) => m.path.toLowerCase() === path) ?? maps.find((m) => m.file.toLowerCase() === file);
}

export const placeOf = (m: MapItem): TrainingPlace => ({ kind: 'map', path: m.path, file: m.file, name: m.name });

export function placeName(place: TrainingPlace, maps: MapItem[] = []) {
  return place.kind === 'freeplay' ? 'Free Play' : (findMap(maps, place)?.name ?? place.name);
}

/** Can this activity have a map? (trainings and the user's own sections, not game modes) */
export function canHavePlace(data: AppData, a: Activity | undefined) {
  return !!a && !a.key && sectionOfActivity(data, a.id)?.kind !== 'games';
}

/** The trainings a map is used by. */
export function trainingsOf(data: AppData, map: MapItem, maps: MapItem[]) {
  return data.activities.filter((a) => a.place?.kind === 'map' && findMap(maps, a.place)?.id === map.id);
}

// ------------------------------------------------------------ Free Play

/** Free Play playlists of the Stats API: 9 = Free Play, 19 = a workshop map. */
const FREEPLAY_LISTS = new Set([9, 19]);
export const inFreeplay = (s: LiveStatus) => s.state === 'connected' && s.inMatch && s.playlistId !== undefined && FREEPLAY_LISTS.has(s.playlistId);
const onUnderpass = (s: LiveStatus) => s.state === 'connected' && /underpass/i.test(s.arena ?? '');
/** Is the loaded map being played? The game may report Underpass or the map's own name. */
function playingLoaded(s: LiveStatus, maps: MapsState) {
  if (maps.underpass !== 'custom' || s.state !== 'connected') return false;
  const file = maps.maps.find((m) => m.id === maps.loadedId)?.file.replace(/\.[^.]+$/, '').toLowerCase();
  return onUnderpass(s) || (!!file && s.arena?.toLowerCase() === file);
}

/**
 * What Free Play is tracked as: the training whose map is being played (when exactly one uses the loaded map),
 * the activity picked in Settings, or an activity called "Freeplay". Undefined = there's none yet (see
 * ensureFreeplayActivity).
 */
export function freeplayActivity(data: AppData, status: LiveStatus, maps: MapsState): Activity | undefined {
  if (maps.loadedId && playingLoaded(status, maps)) {
    const map = maps.maps.find((m) => m.id === maps.loadedId);
    const users = map ? trainingsOf(data, map, maps.maps) : [];
    if (users.length === 1) return users[0];
  }
  const picked = data.settings.freeplayActivityId ? activityById(data, data.settings.freeplayActivityId) : undefined;
  if (picked) return picked;
  const named = (s: string) => /^free\s*-?\s*play$/i.test(s.trim());
  const trainings = data.activities.filter((a) => canHavePlace(data, a));
  const direct = trainings.find((a) => named(a.name));
  if (direct) return direct;
  // "Freeplay" is a section with things inside: its "Overall", else the first one.
  const section = data.sections.find((s) => s.kind !== 'games' && named(s.name));
  if (!section) return undefined;
  const inside = sectionActivities(data, section.id);
  return inside.find((a) => a.name.trim().toLowerCase() === 'overall') ?? inside[0];
}

/** The same, made when it doesn't exist (in the training section). */
export function ensureFreeplayActivity(data: AppData, status: LiveStatus, maps: MapsState): Activity {
  const hit = freeplayActivity(data, status, maps);
  if (hit) return hit;
  const named = data.sections.find((s) => s.kind !== 'games' && /^free\s*-?\s*play$/i.test(s.name.trim()));
  if (named) return findOrCreateActivity(data, named.id, 'Overall', 'time');
  const training = data.sections.find((s) => s.kind === 'training' && !s.parentId) ?? childSections(data, undefined)[0] ?? createSection(data, 'Training', '#3b82f6');
  return findOrCreateActivity(data, training.id, 'Freeplay', 'time');
}

/** How long to be in Free Play before the offer, and how long the offer stays. */
export const OFFER_AFTER_MS = 60_000;
export const OFFER_SHOWN_MS = 45_000;
/** Leaving Free Play for less than this (changing the map, a restart) is the same visit. */
export const SAME_VISIT_MS = 60_000;

/**
 * Decides when to offer tracking Free Play: once per visit, after a minute without a timer. Declined or ignored:
 * not again until the player left Free Play for a while.
 */
export class FreeplayWatch {
  private since: number | null = null;
  private leftAt: number | null = null;
  private answered = false;
  private offeredAt: number | null = null;

  /** Call about once a second. True while the offer should be shown. */
  tick(s: { inFreeplay: boolean; busy: boolean; enabled: boolean }, now: number): boolean {
    if (!s.inFreeplay) {
      if (this.since !== null) {
        this.since = null;
        this.leftAt = now;
      }
      // Leaving while it's asked: no answer needed any more.
      this.offeredAt = null;
      if (this.leftAt !== null && now - this.leftAt >= SAME_VISIT_MS) this.answered = false;
      return false;
    }
    if (this.since === null) this.since = now;
    if (s.busy || !s.enabled) {
      // Already tracked: the minute starts over when that ends.
      this.since = now;
      this.offeredAt = null;
      return false;
    }
    if (this.answered) return false;
    if (this.offeredAt === null) {
      if (now - this.since < OFFER_AFTER_MS) return false;
      this.offeredAt = now;
    }
    if (now - this.offeredAt >= OFFER_SHOWN_MS) {
      this.answer();
      return false;
    }
    return true;
  }

  /** The user said yes or no (or nothing, for a while). */
  answer() {
    this.answered = true;
    this.offeredAt = null;
  }

  /** Time in Free Play so far, without a timer. */
  elapsed(now: number) {
    return this.since === null ? 0 : now - this.since;
  }
}

/**
 * A stopwatch that follows Free Play: paused when the player leaves it, going again when they're soon back, and
 * logged when they stay away.
 */
export class FreeplayFollower {
  private leftAt: number | null = null;
  private pausedByUs = '';
  private seen = '';

  tick(t: { id: string; running: boolean } | null, inside: boolean, now: number): 'pause' | 'resume' | 'finish' | null {
    if (!t) {
      this.leftAt = null;
      this.pausedByUs = '';
      return null;
    }
    if (this.seen !== t.id) {
      this.seen = t.id;
      // Found paused (the app was restarted): it was paused for the restart.
      if (!t.running) this.pausedByUs = t.id;
    }
    if (inside) {
      this.leftAt = null;
      if (this.pausedByUs !== t.id) return null;
      this.pausedByUs = '';
      return t.running ? null : 'resume';
    }
    if (this.leftAt === null) {
      this.leftAt = now;
      if (t.running) {
        this.pausedByUs = t.id;
        return 'pause';
      }
      return null;
    }
    if (now - this.leftAt < SAME_VISIT_MS) return null;
    this.leftAt = null;
    this.pausedByUs = '';
    return 'finish';
  }
}

// ------------------------------------------------------------ what the overlay says

export type Preparation =
  | { do: 'nothing' }
  /** Open Free Play (on Underpass for a loaded map). */
  | { do: 'go'; prompt: OverlayPrompt }
  | { do: 'ask'; map: MapItem; prompt: OverlayPrompt }
  | { do: 'load'; map: MapItem }
  | { do: 'missing'; name: string };

const FREEPLAY_PATH = 'Training → Free Play';

/** What starting a training means for its map: nothing, load it, ask, or just tell where to go. */
export function prepare(data: AppData, activity: Activity | undefined, maps: MapsState, status: LiveStatus, loadNow = false): Preparation {
  const mode = loadNow ? 'load' : data.settings.trainingMaps;
  const place = activity?.place;
  if (!activity || !place || mode === 'off') return { do: 'nothing' };
  if (place.kind === 'freeplay') {
    // Already in Free Play (not on a workshop map): nothing to do.
    if (inFreeplay(status) && !playingLoaded(status, maps)) return { do: 'nothing' };
    return { do: 'go', prompt: { id: `go-${activity.id}`, kind: 'go', tone: 'ask', title: `${activity.name}: Free Play`, body: `Open ${FREEPLAY_PATH} in Rocket League.` } };
  }
  const map = findMap(maps.maps, place);
  if (!map) return { do: 'missing', name: place.name };
  if (maps.underpass === 'custom' && maps.loadedId === map.id) {
    if (inFreeplay(status) && playingLoaded(status, maps)) return { do: 'nothing' };
    return { do: 'go', prompt: loadedPrompt(map.name, `go-${activity.id}`) };
  }
  if (mode === 'ask') {
    return { do: 'ask', map, prompt: { id: `ask-${activity.id}`, kind: 'map-ask', tone: 'ask', title: `Load ${map.name}?`, body: `For ${activity.name}`, accept: 'Load it' } };
  }
  return { do: 'load', map };
}

function loadedPrompt(name: string, id: string): OverlayPrompt {
  return { id, kind: 'go', tone: 'ok', title: `${name} is loaded`, body: `Open it: ${OPEN_UNDERPASS}` };
}

/** What the overlay says while a map is loaded. */
export function jobPrompt(job: MapJob): OverlayPrompt {
  const base = { id: `job-${job.id}`, kind: 'map' as const };
  if (job.phase === 'copying') return { ...base, tone: 'busy', title: `Loading ${job.name}`, progress: job.progress };
  if (job.phase === 'waiting') return { ...base, tone: 'wait', title: `Leave Free Play for ${job.name}`, body: 'It loads by itself as soon as you’re back in the main menu.' };
  if (job.phase === 'done') return { ...loadedPrompt(job.name, base.id), kind: 'map' };
  return { ...base, tone: 'error', title: `${job.name} wasn’t loaded`, body: job.message };
}
