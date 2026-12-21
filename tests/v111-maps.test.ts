// 1.11: the map loader (temp folders only: never the real game).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importMaps, looksLikeMap, prettify, scanMaps, unpackZips } from '../src/main/maps/library';
import { legacyHotkey, readLegacySettings } from '../src/main/maps/legacy';
import { readManifestEntry } from '../src/main/maps/manifest';
import { MapService } from '../src/main/maps/mapService';
import { cookedDir, MapSwapper } from '../src/main/maps/swap';
import { fmtSize, searchMaps, sortMaps, type MapItem, type MapsState } from '../src/shared/maps';
import { holdOpen, manifest, pkg, udk, zip } from './maps-helpers';

let tmp: string;
let game: string;
let cooked: string;
let maps: string;
let data: string;
beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'rlj-maps-'));
  game = path.join(tmp, 'game');
  cooked = path.join(game, 'TAGame', 'CookedPCConsole');
  maps = path.join(tmp, 'maps');
  data = path.join(tmp, 'data');
  for (const d of [cooked, maps, data]) mkdirSync(d, { recursive: true });
});
afterEach(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const underpass = () => path.join(cooked, 'Labs_Underpass_P.upk');
const original = pkg(32, 'original underpass');
const read = (f: string) => readFileSync(f);
const swapper = () => new MapSwapper(path.join(data, 'maps'));
const put = (name: string, content: Buffer | string) => {
  const f = path.join(maps, name);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, content);
  return f;
};
const load = async (s: MapSwapper, map: string) => s.commit(cooked, await s.prepare(cooked, map));

describe('swapping a map into Underpass', () => {
  it('keeps the original, loads one map after another and puts the original back', async () => {
    writeFileSync(underpass(), original);
    const a = put('A.upk', pkg(0, 'map a'));
    const b = put('B.udk', pkg(0, 'map b'));
    const s = swapper();
    expect((await s.status(cooked)).state).toBe('original');
    await load(s, a);
    expect(read(underpass())).toEqual(read(a));
    expect(read(`${underpass()}.bak`)).toEqual(original);
    expect(read(path.join(data, 'maps', 'Labs_Underpass_P.upk'))).toEqual(original);
    expect((await s.status(cooked)).state).toBe('custom');
    await load(s, b);
    expect(read(underpass())).toEqual(read(b));
    expect(read(`${underpass()}.bak`)).toEqual(original);
    await s.restore(cooked);
    expect(read(underpass())).toEqual(original);
    expect((await s.status(cooked)).state).toBe('original');
    // The map files themselves are never touched, and nothing is left behind.
    expect(read(a)).toEqual(pkg(0, 'map a'));
    expect(existsSync(`${underpass()}.rlj-tmp`)).toBe(false);
  });

  it('changes nothing when there is no original to go back to', async () => {
    const foreign = pkg(0, 'a map loaded some other way');
    writeFileSync(underpass(), foreign);
    await expect(swapper().prepare(cooked, put('A.upk', pkg(0, 'map a')))).rejects.toMatchObject({ code: 'no-original' });
    expect(read(underpass())).toEqual(foreign);
    await expect(swapper().restore(cooked)).rejects.toMatchObject({ code: 'no-original' });
  });

  it('refuses files that aren’t maps', async () => {
    writeFileSync(underpass(), original);
    await expect(swapper().prepare(cooked, put('x.upk', 'just text, not a package'))).rejects.toMatchObject({ code: 'bad-map' });
    await expect(swapper().prepare(cooked, path.join(maps, 'gone.upk'))).rejects.toMatchObject({ code: 'bad-map' });
    expect(read(underpass())).toEqual(original);
  });

  it('never takes a loaded map with a Psyonix-like header for the original', async () => {
    writeFileSync(underpass(), original);
    const s = swapper();
    await load(s, put('Odd.upk', pkg(32, 'a map with a psyonix header')));
    expect((await s.status(cooked)).state).toBe('custom');
    await load(s, put('B.upk', pkg(0, 'map b')));
    expect(read(`${underpass()}.bak`)).toEqual(original);
    await s.restore(cooked);
    expect(read(underpass())).toEqual(original);
  });

  it('restores from the safety copy when the .bak is gone', async () => {
    writeFileSync(underpass(), original);
    const s = swapper();
    await load(s, put('A.upk', pkg(0, 'map a')));
    rmSync(`${underpass()}.bak`);
    await s.restore(cooked);
    expect(read(underpass())).toEqual(original);
  });

  it('uses the original saved by RL Map Loader', async () => {
    const legacy = path.join(tmp, 'legacy');
    mkdirSync(legacy);
    writeFileSync(path.join(legacy, 'Labs_Underpass_P.upk'), original);
    writeFileSync(underpass(), pkg(0, 'loaded with the old app'));
    const s = new MapSwapper(path.join(data, 'maps'), [legacy]);
    await load(s, put('A.upk', pkg(0, 'map a')));
    await s.restore(cooked);
    expect(read(underpass())).toEqual(original);
    expect(read(path.join(legacy, 'Labs_Underpass_P.upk'))).toEqual(original);
  });

  it('after a game update, an old original isn’t put back without asking and the new one replaces it', async () => {
    const others = (v: number) => ['Stadium_P.upk', 'Park_P.upk'].forEach((f) => writeFileSync(path.join(cooked, f), pkg(32, 'other', v)));
    others(868);
    writeFileSync(underpass(), original);
    const s = swapper();
    await load(s, put('A.upk', pkg(0, 'map a')));
    // The update brings newer maps; ours stays loaded and only the old original is saved.
    others(870);
    await expect(s.restore(cooked)).rejects.toMatchObject({ code: 'outdated' });
    expect(read(underpass())).toEqual(pkg(0, 'map a'));
    // Verifying the game's files puts the new original in place.
    const newer = pkg(32, 'new original', 870);
    writeFileSync(underpass(), newer);
    expect((await s.status(cooked)).state).toBe('original');
    await load(s, put('B.upk', pkg(0, 'map b')));
    expect(read(`${underpass()}.bak`)).toEqual(newer);
    await s.restore(cooked);
    expect(read(underpass())).toEqual(newer);
  });

  it('an outdated original goes back when the user says so', async () => {
    writeFileSync(underpass(), original);
    const s = swapper();
    await load(s, put('A.upk', pkg(0, 'map a')));
    writeFileSync(path.join(cooked, 'Stadium_P.upk'), pkg(32, 'other', 870));
    await s.restore(cooked, true);
    expect(read(underpass())).toEqual(original);
    expect((await s.status(cooked)).state).toBe('outdated');
  });

  it('checks the original against Epic’s own file list', async () => {
    mkdirSync(path.join(game, '.egstore'));
    writeFileSync(path.join(game, '.egstore', 'x.manifest'), manifest('TAGame/CookedPCConsole/Labs_Underpass_P.upk', original));
    writeFileSync(underpass(), original);
    const s = swapper();
    expect((await s.status(cooked)).state).toBe('original');
    writeFileSync(underpass(), pkg(32, 'damaged original'));
    expect((await s.status(cooked)).state).toBe('outdated');
    // The right one was saved, so it goes back.
    await s.restore(cooked);
    expect(read(underpass())).toEqual(original);
  });

  it('reads the size and SHA-1 of a file in a manifest', () => {
    const name = 'TAGame/CookedPCConsole/Labs_Underpass_P.upk';
    const e = readManifestEntry(manifest(name, original), (n) => n === name);
    expect(e).toEqual({ name, size: original.length, sha1: createHash('sha1').update(original).digest('hex') });
    expect(readManifestEntry(Buffer.from('{"json": "manifest"}'.padEnd(60)), () => true)).toBeNull();
  });
});

describe('the maps folder', () => {
  it('finds maps with pictures and details', async () => {
    put('LethIceRings/LethIceRings.udk', pkg(0, 'rings'));
    put('LethIceRings/preview.jpg', 'jpg');
    put('LethIceRings/info.json', JSON.stringify({ author: 'Leth', desc: 'Fly through rings' }));
    put('AirDribble_Challenge.upk', pkg(0, 'air dribble'));
    put('AirDribble_Challenge.png', 'png');
    put('DribbleChallenge2Overhaul.upk', pkg(0, 'dribble'));
    put('tiny.upk', 'x');
    put('Textures.upk', udk(['Texture2D', 'Material']));
    put('Real.upk', udk(['Texture2D', 'TheWorld']));
    const by = Object.fromEntries((await scanMaps(maps)).map((m) => [m.file, m]));
    expect(Object.keys(by).sort()).toEqual(['AirDribble_Challenge.upk', 'DribbleChallenge2Overhaul.upk', 'LethIceRings.udk', 'Real.upk']);
    expect(by['LethIceRings.udk']).toMatchObject({
      name: 'LethIceRings',
      author: 'Leth',
      desc: 'Fly through rings',
      ext: 'UDK',
      imagePath: path.join(maps, 'LethIceRings', 'preview.jpg'),
    });
    expect(by['AirDribble_Challenge.upk']).toMatchObject({ name: 'Air Dribble Challenge', imagePath: path.join(maps, 'AirDribble_Challenge.png') });
    // Several maps in the folder: another map's picture isn't used.
    expect(by['DribbleChallenge2Overhaul.upk'].imagePath).toBeUndefined();
    expect(looksLikeMap(path.join(maps, 'Textures.upk'))).toBe(false);
  });

  it('a chosen picture wins, and one that’s gone doesn’t', async () => {
    const m = put('A.upk', pkg(0, 'a'));
    put('A.png', 'png');
    const own = path.join(data, 'mine.webp');
    writeFileSync(own, 'webp');
    expect((await scanMaps(maps, { [m]: own }))[0]).toMatchObject({ imagePath: own, imageIsCustom: true });
    expect((await scanMaps(maps, { [m]: `${own}.gone` }))[0].imagePath).toBe(path.join(maps, 'A.png'));
  });

  it('makes readable names', () => {
    expect(prettify('AirDribble_Challenge_Fixed')).toBe('Air Dribble Challenge Fixed');
    expect(prettify('DribbleChallenge2Overhaul')).toBe('Dribble Challenge 2 Overhaul');
    expect(prettify('AimTrainingRL')).toBe('Aim Training RL');
    expect(prettify('r3')).toBe('R3');
  });

  it('adds maps with their pictures, and asks before replacing one', async () => {
    const dl = path.join(tmp, 'downloads');
    mkdirSync(dl);
    const src = path.join(dl, 'Rings.upk');
    const dest = path.join(maps, 'Rings', 'Rings.upk');
    writeFileSync(src, pkg(0, 'rings'));
    writeFileSync(path.join(dl, 'Rings_preview.png'), 'png');
    writeFileSync(path.join(dl, 'notes.txt'), 'x');
    expect(await importMaps([src, path.join(dl, 'notes.txt')], maps)).toEqual({ added: [dest], conflicts: [], skipped: ['notes.txt'] });
    expect(existsSync(path.join(maps, 'Rings', 'Rings_preview.png'))).toBe(true);
    writeFileSync(src, pkg(0, 'newer rings'));
    expect((await importMaps([src], maps)).conflicts).toEqual([{ source: src, name: 'Rings.upk' }]);
    expect(read(dest)).toEqual(pkg(0, 'rings'));
    await importMaps([src], maps, true);
    expect(read(dest)).toEqual(pkg(0, 'newer rings'));
  });

  it('unpacks zips (added or dropped in the folder) once, and never outside it', async () => {
    const z = path.join(tmp, 'Ice Rings.zip');
    writeFileSync(z, zip({ 'Ice Rings/IceRings.udk': pkg(0, 'ice'), 'Ice Rings/preview.jpg': Buffer.from('jpg'), 'Ice Rings/readme.exe': Buffer.from('no') }));
    expect((await importMaps([z], maps)).added).toEqual([path.join(maps, 'Ice Rings', 'IceRings.udk')]);
    expect(existsSync(path.join(maps, 'Ice Rings', 'preview.jpg'))).toBe(true);
    expect(existsSync(path.join(maps, 'Ice Rings', 'readme.exe'))).toBe(false);

    put('Loose.zip', zip({ 'Loose.upk': pkg(0, 'loose') }));
    expect(await unpackZips(maps)).toEqual([path.join(maps, 'Loose', 'Loose.upk')]);
    expect(await unpackZips(maps)).toEqual([]);

    const evil = path.join(tmp, 'evil.zip');
    writeFileSync(evil, zip({ '../../evil.upk': pkg(0, 'evil') }));
    expect((await importMaps([evil], maps)).added).toEqual([]);
    expect(existsSync(path.join(tmp, 'evil.upk'))).toBe(false);
    expect(existsSync(path.join(path.dirname(tmp), 'evil.upk'))).toBe(false);
  });

  it('sorts favorites first and searches names, files and authors', () => {
    const m = (name: string, more: Partial<MapItem> = {}): MapItem => ({ id: name, path: name, file: `${name}.upk`, name, ext: 'UPK', size: 1, modified: 1, ...more });
    const list = [m('B', { size: 5 }), m('A', { modified: 9 }), m('C', { favorite: true, author: 'Leth' })];
    expect(sortMaps(list, 'name').map((x) => x.name)).toEqual(['C', 'A', 'B']);
    expect(sortMaps(list, 'size').map((x) => x.name)).toEqual(['C', 'B', 'A']);
    expect(sortMaps(list, 'recent').map((x) => x.name)).toEqual(['C', 'A', 'B']);
    expect(searchMaps(list, 'leth').map((x) => x.name)).toEqual(['C']);
    expect(fmtSize(81 * 1024 * 1024)).toBe('81 MB');
    expect(fmtSize(1.5 * 1024 ** 3)).toBe('1.5 GB');
  });
});

describe('RL Map Loader’s settings', () => {
  it('are taken over', () => {
    const cfg = path.join(tmp, 'RLMapLoader');
    mkdirSync(cfg);
    writeFileSync(
      path.join(cfg, 'settings.json'),
      JSON.stringify({
        CookedPath: cooked,
        MapsPath: maps,
        HotkeyKey: 'F4',
        HotkeyModifiers: 6,
        RestoreOnExit: false,
        SortMode: 'Newest',
        Favorites: ['a.upk'],
        CustomImages: { 'a.upk': 'a.png' },
      }),
    );
    expect(readLegacySettings(cfg)).toEqual({
      dir: maps,
      installDir: game,
      hotkey: 'Control+Shift+F4',
      restoreOnExit: false,
      sort: 'recent',
      favorites: ['a.upk'],
      images: { 'a.upk': 'a.png' },
    });
    expect(readLegacySettings(path.join(tmp, 'nothing'))).toBeNull();
    expect(cookedDir(game)).toBe(cooked);
    expect(legacyHotkey('D5', 1)).toBe('Alt+5');
    expect(legacyHotkey('SomethingOdd', 0)).toBe('F3');
  });
});

describe('MapService', () => {
  const service = (onState: (s: MapsState) => void = () => undefined) => new MapService({ dataDir: data, onState, imageUrl: (id) => `img:${id}`, retryMs: 60 });
  const config = (more = {}) => ({ dir: maps, installDir: game, hotkey: 'F3', restoreOnExit: true, sort: 'name' as const, favorites: [] as string[], images: {}, ...more });
  const byFile = (s: MapService, f: string) => s.getState().maps.find((m) => m.file === f)!;

  it('loads a map, says which one is loaded, and restores', async () => {
    writeFileSync(underpass(), original);
    const a = put('A.upk', pkg(0, 'map a'));
    put('B.upk', pkg(0, 'map b'));
    const s = service();
    await s.configure(config({ favorites: [a] }));
    const item = byFile(s, 'A.upk');
    expect(item.favorite).toBe(true);
    expect(s.getState().underpass).toBe('original');
    expect(s.needsRestore()).toBe(false);
    expect(await s.load(item.id, 'app')).toMatchObject({ phase: 'done', name: 'A' });
    expect(s.getState()).toMatchObject({ underpass: 'custom', loadedId: item.id });
    expect(s.needsRestore()).toBe(true);
    expect(await s.restore()).toEqual({ ok: true });
    expect(s.getState()).toMatchObject({ underpass: 'original', loadedId: undefined });
    await s.stop();
  });

  it('tells apart maps of the same size and start', async () => {
    writeFileSync(underpass(), original);
    const big = (tail: string) => {
      const b = pkg(0, 'same', 868, 200_000);
      b.write(tail, 150_000);
      return b;
    };
    put('V1.upk', big('one'));
    put('V2.upk', big('two'));
    const s = service();
    await s.configure(config());
    await s.load(byFile(s, 'V2.upk').id, 'app');
    expect(s.getState().loadedId).toBe(byFile(s, 'V2.upk').id);
    await s.stop();
  });

  it('says so when the game folder or the map is missing', async () => {
    const s = service();
    put('A.upk', pkg(0, 'a'));
    await s.configure(config({ installDir: '' }));
    expect(s.getState().underpass).toBe('no-game');
    expect(await s.load(byFile(s, 'A.upk').id, 'app')).toMatchObject({ phase: 'error' });
    expect(await s.load('nope', 'app')).toMatchObject({ phase: 'error' });
    await s.stop();
  });

  // Windows only: that's where a file the game has open can't be replaced.
  it.runIf(process.platform === 'win32')(
    'waits while the game has Underpass open, then swaps the map in; it can be cancelled',
    async () => {
      writeFileSync(underpass(), original);
      put('A.upk', pkg(0, 'map a'));
      put('B.upk', pkg(0, 'map b'));
      const s = service();
      await s.configure(config());
      const waiting = async () => {
        for (let i = 0; i < 100 && s.getState().job?.phase !== 'waiting'; i++) await new Promise((r) => setTimeout(r, 50));
        expect(s.getState().job?.phase).toBe('waiting');
      };
      let release = await holdOpen(underpass());
      const loading = s.load(byFile(s, 'A.upk').id, 'training');
      await waiting();
      expect(read(underpass())).toEqual(original);
      await release();
      expect(await loading).toMatchObject({ phase: 'done' });
      expect(read(underpass())).toEqual(pkg(0, 'map a'));
      // With a map already loaded the swap fails in another way on Windows. Cancelled this time.
      release = await holdOpen(underpass());
      const second = s.load(byFile(s, 'B.upk').id, 'training');
      await waiting();
      s.cancel('training');
      await second;
      expect(s.getState().job).toBeNull();
      expect(existsSync(`${underpass()}.rlj-tmp`)).toBe(false);
      expect(await s.restore()).toMatchObject({ ok: false, code: 'in-use' });
      await release();
      expect(read(underpass())).toEqual(pkg(0, 'map a'));
      await s.stop();
    },
    40_000,
  );
});
