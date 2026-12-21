// 1.11: maps for trainings, and tracking Free Play.
import { describe, expect, it } from 'vitest';
import { createDefaultData, findOrCreateActivity, normalizeData } from '../src/renderer/lib/journal';
import {
  canHavePlace,
  ensureFreeplayActivity,
  findMap,
  FreeplayFollower,
  FreeplayWatch,
  freeplayActivity,
  inFreeplay,
  jobPrompt,
  OFFER_AFTER_MS,
  OFFER_SHOWN_MS,
  placeName,
  placeOf,
  prepare,
  SAME_VISIT_MS,
  trainingsOf,
} from '../src/renderer/lib/maps';
import { MatchTracker } from '../src/main/matchTracker';
import type { LiveStatus } from '../src/shared/model';
import { EMPTY_MAPS, type MapItem, type MapJob, type MapsState } from '../src/shared/maps';

const map = (name: string): MapItem => ({ id: name, path: `D:\\Maps\\${name}\\${name}.upk`, file: `${name}.upk`, name, ext: 'UPK', size: 1, modified: 1 });
const rings = map('Rings');
const dribble = map('Dribble');
const maps = (more: Partial<MapsState> = {}): MapsState => ({ ...EMPTY_MAPS, dir: 'D:\\Maps', dirOk: true, underpass: 'original', maps: [rings, dribble], ...more });
const menu: LiveStatus = { state: 'connected', inMatch: false };
const playing = (playlistId: number, arena = 'Stadium_P'): LiveStatus => ({ state: 'connected', inMatch: true, playlistId, arena });

function journal() {
  const data = createDefaultData();
  const air = findOrCreateActivity(data, 'sec-training', 'Air dribbles', 'time');
  air.place = placeOf(rings);
  return { data, air };
}

describe('the map of a training', () => {
  it('is found by its path, else by its file name', () => {
    expect(findMap([rings, dribble], placeOf(rings))?.id).toBe('Rings');
    expect(findMap([rings, dribble], { kind: 'map', path: 'E:\\Elsewhere\\RINGS.UPK', file: 'RINGS.UPK', name: 'Rings' })?.id).toBe('Rings');
    expect(findMap([dribble], placeOf(rings))).toBeUndefined();
    expect(placeName(placeOf(rings), [])).toBe('Rings');
    expect(placeName({ kind: 'freeplay' })).toBe('Free Play');
  });

  it('is only for trainings, not for game modes', () => {
    const { data, air } = journal();
    expect(canHavePlace(data, air)).toBe(true);
    expect(canHavePlace(data, data.activities.find((a) => a.key))).toBe(false);
    expect(trainingsOf(data, rings, [rings]).map((a) => a.name)).toEqual(['Air dribbles']);
  });

  it('survives a save, and broken ones are dropped', () => {
    const { data, air } = journal();
    const free = findOrCreateActivity(data, 'sec-training', 'Free', 'time');
    free.place = { kind: 'freeplay' };
    const bad = findOrCreateActivity(data, 'sec-training', 'Bad', 'time');
    (bad as any).place = { kind: 'map', path: 5 };
    const again = normalizeData(JSON.parse(JSON.stringify(data)));
    const place = (id: string) => again.activities.find((a) => a.id === id)?.place;
    expect(place(air.id)).toEqual(placeOf(rings));
    expect(place(free.id)).toEqual({ kind: 'freeplay' });
    expect(place(bad.id)).toBeUndefined();
  });

  it('settings from before 1.11 get the defaults', () => {
    const data = createDefaultData() as any;
    for (const k of ['freeplayOffer', 'trainingMaps', 'mapsDir', 'mapHotkey', 'mapFavorites', 'mapImages']) delete data.settings[k];
    data.settings.mapSort = 'nonsense';
    const { settings } = normalizeData(data);
    expect(settings).toMatchObject({ freeplayOffer: true, trainingMaps: 'load', mapsDir: '', mapHotkey: 'F3', mapSort: 'name', mapFavorites: [], mapImages: {}, mapRestoreOnExit: true });
  });
});

describe('starting a training', () => {
  it('loads its map, asks first, or does nothing', () => {
    const { data, air } = journal();
    expect(prepare(data, air, maps(), menu)).toMatchObject({ do: 'load', map: { id: 'Rings' } });
    data.settings.trainingMaps = 'ask';
    expect(prepare(data, air, maps(), menu)).toMatchObject({ do: 'ask', prompt: { title: 'Load Rings?', accept: 'Load it' } });
    // "Load now" doesn't ask.
    expect(prepare(data, air, maps(), menu, true)).toMatchObject({ do: 'load' });
    data.settings.trainingMaps = 'off';
    expect(prepare(data, air, maps(), menu)).toEqual({ do: 'nothing' });
    expect(prepare(data, air, maps(), menu, true)).toMatchObject({ do: 'load' });
    delete air.place;
    data.settings.trainingMaps = 'load';
    expect(prepare(data, air, maps(), menu)).toEqual({ do: 'nothing' });
  });

  it('with its map already loaded, only says where to go (or nothing when they’re in it)', () => {
    const { data, air } = journal();
    const loaded = maps({ underpass: 'custom', loadedId: 'Rings' });
    expect(prepare(data, air, loaded, menu)).toMatchObject({ do: 'go', prompt: { tone: 'ok', body: 'Open it: Training → Free Play → Underpass' } });
    expect(prepare(data, air, loaded, playing(9))).toMatchObject({ do: 'go' });
    expect(prepare(data, air, loaded, playing(9, 'Labs_Underpass_P'))).toEqual({ do: 'nothing' });
    // The game may give the map's own name instead.
    expect(prepare(data, air, loaded, playing(19, 'rings'))).toEqual({ do: 'nothing' });
  });

  it('Free Play: says to open it, unless they’re in it already', () => {
    const { data, air } = journal();
    air.place = { kind: 'freeplay' };
    expect(prepare(data, air, maps(), menu)).toMatchObject({ do: 'go', prompt: { title: 'Air dribbles: Free Play' } });
    expect(prepare(data, air, maps(), playing(9))).toEqual({ do: 'nothing' });
    // Underpass itself is fine too, but not with a workshop map in it.
    expect(prepare(data, air, maps(), playing(9, 'Labs_Underpass_P'))).toEqual({ do: 'nothing' });
    expect(prepare(data, air, maps({ underpass: 'custom', loadedId: 'Rings' }), playing(9, 'Labs_Underpass_P'))).toMatchObject({ do: 'go' });
  });

  it('says when the map is gone', () => {
    const { data, air } = journal();
    expect(prepare(data, air, maps({ maps: [dribble] }), menu)).toEqual({ do: 'missing', name: 'Rings' });
  });

  it('the overlay follows the load', () => {
    const job: MapJob = { id: 'j', mapId: 'Rings', name: 'Rings', source: 'training', phase: 'copying', progress: 0.5 };
    expect(jobPrompt(job)).toMatchObject({ tone: 'busy', progress: 0.5 });
    expect(jobPrompt({ ...job, phase: 'waiting' })).toMatchObject({ tone: 'wait', title: 'Leave Free Play for Rings' });
    expect(jobPrompt({ ...job, phase: 'done' })).toMatchObject({ tone: 'ok', title: 'Rings is loaded', id: 'job-j' });
    expect(jobPrompt({ ...job, phase: 'error', message: 'No space' })).toMatchObject({ tone: 'error', body: 'No space' });
  });
});

describe('what Free Play is tracked as', () => {
  it('the Freeplay activity, the picked one, or the training that uses the loaded map', () => {
    const { data, air } = journal();
    const free = data.activities.find((a) => a.id === 'act-freeplay')!;
    expect(freeplayActivity(data, playing(9), maps())?.id).toBe(free.id);
    const loaded = maps({ underpass: 'custom', loadedId: 'Rings' });
    expect(freeplayActivity(data, playing(9, 'Labs_Underpass_P'), loaded)?.id).toBe(air.id);
    // Somewhere else than the loaded map: plain Free Play.
    expect(freeplayActivity(data, playing(9), loaded)?.id).toBe(free.id);
    // Two trainings use the map: which one isn't known.
    const flicks = findOrCreateActivity(data, 'sec-training', 'Flicks', 'time');
    flicks.place = placeOf(rings);
    expect(freeplayActivity(data, playing(9, 'Labs_Underpass_P'), loaded)?.id).toBe(free.id);
    data.settings.freeplayActivityId = flicks.id;
    expect(freeplayActivity(data, playing(9), maps())?.id).toBe(flicks.id);
  });

  it('is made when there’s none, and found inside a Freeplay section', () => {
    const { data } = journal();
    data.activities = data.activities.filter((a) => a.id !== 'act-freeplay');
    expect(freeplayActivity(data, playing(9), maps())).toBeUndefined();
    const made = ensureFreeplayActivity(data, playing(9), maps());
    expect(made).toMatchObject({ name: 'Freeplay', sectionId: 'sec-training' });
    expect(ensureFreeplayActivity(data, playing(9), maps()).id).toBe(made.id);
    data.activities = data.activities.filter((a) => a.id !== made.id);
    data.sections.push({ id: 'fp', name: 'Free play', color: '#fff', kind: 'training', parentId: 'sec-training', builtIn: false, order: 1 } as any);
    expect(ensureFreeplayActivity(data, playing(9), maps())).toMatchObject({ sectionId: 'fp', name: 'Overall' });
  });
});

describe('offering to track Free Play', () => {
  const on = { inFreeplay: true, busy: false, enabled: true };
  const off = { ...on, inFreeplay: false };

  it('asks after a minute, once per visit', () => {
    const w = new FreeplayWatch();
    expect(w.tick(on, 0)).toBe(false);
    expect(w.tick(on, OFFER_AFTER_MS - 1)).toBe(false);
    expect(w.tick(on, OFFER_AFTER_MS)).toBe(true);
    expect(w.elapsed(OFFER_AFTER_MS + 5000)).toBe(OFFER_AFTER_MS + 5000);
    // Not answered: gone after a while, and not asked again.
    expect(w.tick(on, OFFER_AFTER_MS + OFFER_SHOWN_MS)).toBe(false);
    expect(w.tick(on, 600_000)).toBe(false);
    // Back from a short break is the same visit; a longer one isn't.
    w.tick(off, 600_000);
    w.tick(off, 600_000 + SAME_VISIT_MS - 1);
    w.tick(on, 610_000 + SAME_VISIT_MS);
    expect(w.tick(on, 700_000 + SAME_VISIT_MS + OFFER_AFTER_MS)).toBe(false);
    w.tick(off, 900_000);
    w.tick(off, 900_000 + SAME_VISIT_MS);
    w.tick(on, 1_000_000);
    expect(w.tick(on, 1_000_000 + OFFER_AFTER_MS)).toBe(true);
    w.answer();
    expect(w.tick(on, 1_000_000 + OFFER_AFTER_MS + 1000)).toBe(false);
  });

  it('not while a timer runs, when turned off, or outside Free Play', () => {
    const w = new FreeplayWatch();
    w.tick({ ...on, busy: true }, 0);
    expect(w.tick({ ...on, busy: true }, 120_000)).toBe(false);
    // The timer ended: a full minute from then.
    expect(w.tick(on, 121_000)).toBe(false);
    expect(w.tick(on, 120_000 + OFFER_AFTER_MS)).toBe(true);
    expect(w.tick({ ...on, enabled: false }, 200_000)).toBe(false);
    expect(w.tick(off, 400_000)).toBe(false);
  });

  it('only Free Play counts', () => {
    expect([playing(9), playing(19), playing(21), playing(11), menu, { state: 'waiting' } as LiveStatus].map(inFreeplay)).toEqual([true, true, false, false, false, false]);
  });

  it('the stopwatch pauses outside, goes on when they’re soon back, else is logged', () => {
    const f = new FreeplayFollower();
    const t = (running: boolean) => ({ id: 'a', running });
    expect(f.tick(t(true), true, 0)).toBeNull();
    expect(f.tick(t(true), false, 1000)).toBe('pause');
    expect(f.tick(t(false), false, 2000)).toBeNull();
    expect(f.tick(t(false), true, 20_000)).toBe('resume');
    expect(f.tick(t(true), true, 21_000)).toBeNull();
    // Paused by the player: not resumed for them.
    expect(f.tick(t(false), true, 30_000)).toBeNull();
    expect(f.tick(t(true), false, 40_000)).toBe('pause');
    expect(f.tick(t(false), false, 40_000 + SAME_VISIT_MS)).toBe('finish');
    expect(f.tick(null, false, 200_000)).toBeNull();
    // After a restart of the app it's found paused, and goes on when they're in Free Play.
    expect(new FreeplayFollower().tick(t(false), true, 0)).toBe('resume');
  });
});

describe('the live status', () => {
  it('says which map is played, also when it changes', () => {
    const seen: unknown[] = [];
    const tracker = new MatchTracker({ onMatchState: (...a) => seen.push(a) });
    const state = (PlaylistId: number, Arena: string) => ({ Players: [{ Name: 'Me', PrimaryId: 'Epic|1|0', TeamNum: 0 }], Game: { PlaylistId, Arena } });
    tracker.handle('UpdateState', state(9, 'Stadium_P'));
    tracker.handle('UpdateState', state(9, 'Stadium_P'));
    tracker.handle('UpdateState', state(9, 'Labs_Underpass_P'));
    tracker.handle('MatchDestroyed', {});
    expect(seen).toEqual([[true], [true, 9, 'Stadium_P'], [true, 9, 'Labs_Underpass_P'], [false]]);
  });
});
