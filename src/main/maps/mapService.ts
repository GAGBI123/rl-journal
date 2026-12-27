// The map loader: keeps the list of maps up to date, loads one into Underpass (waiting until the player leaves
// Free Play when the game has the file open) and puts the original back.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, promises as fs, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { EMPTY_MAPS, type MapItem, type MapJob, type MapLoadSource, type MapsConfig, type MapsState } from '../../shared/maps';
import { importMaps, isImageFile, scanMaps, unpackZips, type FoundMap, type ImportResult } from './library';
import { cookedDir, deepFingerprint, fingerprint, MapSwapper, SwapError } from './swap';

export interface MapServiceOptions {
  /** Where the app keeps the saved original and the user's map pictures. */
  dataDir: string;
  /** Backup folders of the separate RL Map Loader app (read only). */
  legacyBackups?: string[];
  onState: (s: MapsState) => void;
  log?: (...args: unknown[]) => void;
  /** Address of a map's picture for the app's pages. */
  imageUrl: (id: string, version: string) => string;
  /** How often to try again while the game has Underpass open (tests make it shorter). */
  retryMs?: number;
}

const DONE_SHOWN_MS = 6000;

export class MapService {
  private cfg: MapsConfig = { dir: '', installDir: '', hotkey: '', restoreOnExit: true, sort: 'name', favorites: [], images: {} };
  private state: MapsState = { ...EMPTY_MAPS };
  private found: FoundMap[] = [];
  private swapper: MapSwapper;
  private watcher: FSWatcher | null = null;
  private watchTimer: NodeJS.Timeout | null = null;
  private abort: AbortController | null = null;
  /** Everything that writes to the game folder runs one after the other. */
  private running: Promise<unknown> = Promise.resolve();
  private scanAgain = false;
  private stopped = false;
  private log: (...args: unknown[]) => void;

  constructor(private opts: MapServiceOptions) {
    this.log = opts.log ?? (() => undefined);
    this.swapper = new MapSwapper(path.join(opts.dataDir, 'maps'), opts.legacyBackups, this.log);
  }

  getState() {
    return this.state;
  }

  private set(patch: Partial<MapsState>) {
    this.state = { ...this.state, ...patch };
    this.opts.onState(this.state);
  }

  private get cooked() {
    return cookedDir(this.cfg.installDir);
  }

  async configure(cfg: MapsConfig) {
    const old = this.cfg;
    this.cfg = cfg;
    const dirChanged = cfg.dir !== old.dir;
    const installChanged = cfg.installDir !== old.installDir;
    if (cfg.sort !== this.state.sort) this.set({ sort: cfg.sort });
    if (installChanged) {
      const cooked = this.cooked;
      if (cooked) await this.swapper.cleanUp(cooked);
    }
    if (dirChanged || JSON.stringify(cfg.images) !== JSON.stringify(old.images)) {
      if (dirChanged) this.watch();
      await this.rescan();
    } else {
      if (cfg.favorites.join('|') !== old.favorites.join('|')) this.set({ maps: this.items() });
      if (installChanged) await this.refreshStatus();
    }
  }

  setHotkey(hotkey: string, hotkeyOk: boolean) {
    if (hotkey !== this.state.hotkey || hotkeyOk !== this.state.hotkeyOk) this.set({ hotkey, hotkeyOk });
  }

  // ------------------------------------------------------------ the library

  private items(): MapItem[] {
    const favorites = new Set(this.cfg.favorites.map((f) => f.toLowerCase()));
    return this.found.map(({ imagePath, ...m }) => ({
      ...m,
      image: imagePath ? this.opts.imageUrl(m.id, createHash('sha1').update(imagePath).digest('hex').slice(0, 8)) : undefined,
      favorite: favorites.has(m.path.toLowerCase()) || undefined,
    }));
  }

  /** The picture of a map in the list (only those are ever served to the pages). */
  imagePath(id: string) {
    return this.found.find((m) => m.id === id)?.imagePath;
  }

  mapPath(id: string) {
    return this.found.find((m) => m.id === id)?.path;
  }

  async rescan() {
    if (this.state.scanning) {
      this.scanAgain = true;
      return;
    }
    const dir = this.cfg.dir;
    this.set({ dir, dirOk: !!dir && existsSync(dir), scanning: true });
    do {
      this.scanAgain = false;
      try {
        await unpackZips(this.cfg.dir, this.log);
        this.found = await scanMaps(this.cfg.dir, this.cfg.images, this.log);
      } catch (err) {
        this.log('maps scan failed', String(err));
      }
    } while (this.scanAgain);
    this.set({ dir: this.cfg.dir, dirOk: !!this.cfg.dir && existsSync(this.cfg.dir), scanning: false, maps: this.items() });
    await this.refreshStatus();
  }

  /** Maps added to (or removed from) the folder show up by themselves. */
  private watch() {
    this.watcher?.close();
    this.watcher = null;
    if (this.stopped || !this.cfg.dir || !existsSync(this.cfg.dir)) return;
    try {
      this.watcher = watch(this.cfg.dir, { recursive: true }, (_e, name) => {
        const f = String(name ?? '');
        // Half-written files (.adding, .unzipping, a browser's .crdownload …) don't matter yet.
        if (f && path.extname(f) && !/\.(upk|udk|zip|json)$/i.test(f) && !isImageFile(f)) return;
        if (this.watchTimer) clearTimeout(this.watchTimer);
        this.watchTimer = setTimeout(() => void this.rescan(), 1200);
      });
      this.watcher.on('error', () => undefined);
    } catch (err) {
      this.log('maps folder not watched', String(err));
    }
  }

  async import(sources: string[], overwrite: boolean): Promise<ImportResult> {
    const res = await importMaps(sources, this.cfg.dir, overwrite);
    this.log('maps added', { added: res.added.length, conflicts: res.conflicts.length, skipped: res.skipped.length });
    await this.rescan();
    return res;
  }

  /** Keep a copy of the picture the user picked for a map. Returns where it is. */
  async saveImage(id: string, source: string): Promise<{ map: string; image: string } | null> {
    const map = this.mapPath(id);
    if (!map || !isImageFile(source)) return null;
    const dir = path.join(this.opts.dataDir, 'maps', 'images');
    await fs.mkdir(dir, { recursive: true });
    // A new name each time, so the old picture isn't shown from the cache.
    const image = path.join(dir, `${id}-${Date.now().toString(36)}${path.extname(source).toLowerCase()}`);
    await fs.copyFile(source, image);
    for (const f of await fs.readdir(dir)) if (f.startsWith(`${id}-`) && f !== path.basename(image)) await fs.rm(path.join(dir, f), { force: true });
    return { map, image };
  }

  // ------------------------------------------------------------ what's in Underpass

  async refreshStatus() {
    const cooked = this.cooked;
    if (!cooked) {
      this.set({ installDir: this.cfg.installDir, underpass: 'no-game', loadedId: undefined, customSize: undefined });
      return;
    }
    try {
      const st = await this.swapper.status(cooked);
      const loadedId = st.state === 'custom' ? await this.identify(this.swapper.target(cooked), st.size ?? 0, st.fingerprint) : undefined;
      this.set({ installDir: this.cfg.installDir, underpass: st.state, loadedId, customSize: loadedId ? undefined : st.size });
    } catch (err) {
      this.log('underpass status failed', String(err));
    }
  }

  /** Which map of the list is this? Several versions of a map can share their size and first part. */
  private async identify(target: string, size: number, fp: string | null | undefined): Promise<string | undefined> {
    const same: FoundMap[] = [];
    for (const m of this.found) if (m.size === size && fp && (await fingerprint(m.path)) === fp) same.push(m);
    if (same.length <= 1) return same[0]?.id;
    const deep = await deepFingerprint(target);
    for (const m of same) if ((await deepFingerprint(m.path)) === deep) return m.id;
    return same[0].id;
  }

  // ------------------------------------------------------------ loading

  /** Load a map. A load that's still going (or waiting) is replaced. */
  load(id: string, source: MapLoadSource): Promise<MapJob> {
    const map = this.found.find((m) => m.id === id);
    const job: MapJob = { id: randomUUID(), mapId: id, name: map?.name ?? 'Map', source, phase: 'copying', progress: 0 };
    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    const run = this.running.then(() => this.runJob(job, map, abort));
    this.running = run.catch(() => undefined);
    return run;
  }

  private async runJob(job: MapJob, map: FoundMap | undefined, abort: AbortController): Promise<MapJob> {
    const { signal } = abort;
    let last = job;
    const update = (patch: Partial<MapJob>) => {
      last = { ...last, ...patch };
      if (!signal.aborted) this.set({ job: last });
    };
    try {
      if (signal.aborted) throw new SwapError('cancelled', 'Cancelled');
      if (!map) throw new SwapError('bad-map', 'That map isn’t in your maps folder any more.');
      const cooked = this.cooked;
      if (!cooked) throw new SwapError('failed', 'The Rocket League folder isn’t known yet. Choose it on the Maps page.');
      update({});
      await this.refreshStatus();
      if (this.state.loadedId !== map.id) await this.swapIn(cooked, map, signal, () => last.phase, update);
      await this.refreshStatus();
      this.log('map loaded', { source: job.source });
      update({ phase: 'done', progress: 1 });
    } catch (err) {
      const e = err instanceof SwapError ? err : new SwapError('failed', String((err as Error)?.message ?? err));
      if (e.code === 'cancelled' || signal.aborted) return { ...last, phase: 'error', message: 'Cancelled' };
      this.log('map not loaded', { source: job.source, code: e.code });
      await this.refreshStatus();
      update({ phase: 'error', message: e.message });
    } finally {
      if (this.abort === abort) this.abort = null;
      setTimeout(() => {
        if (this.state.job?.id === job.id) this.set({ job: null });
      }, DONE_SHOWN_MS).unref();
    }
    return last;
  }

  /** Copy the map next to Underpass, then swap it in as soon as the game doesn't have Underpass open. */
  private async swapIn(cooked: string, map: FoundMap, signal: AbortSignal, phase: () => MapJob['phase'], update: (patch: Partial<MapJob>) => void) {
    let shown = 0;
    const tmp = await this.swapper.prepare(
      cooked,
      map.path,
      (p) => {
        if (p - shown < 0.02 && p < 1) return;
        shown = p;
        update({ progress: p });
      },
      signal,
    );
    try {
      for (;;) {
        if (signal.aborted) throw new SwapError('cancelled', 'Cancelled');
        try {
          await this.swapper.commit(cooked, tmp);
          return;
        } catch (err) {
          if (!(err instanceof SwapError) || err.code !== 'in-use') throw err;
          if (phase() !== 'waiting') {
            this.log('map waits: the game has Underpass open');
            update({ phase: 'waiting', progress: 1 });
          }
          await sleep(this.opts.retryMs ?? 1000, signal);
        }
      }
    } finally {
      await this.swapper.discard(tmp);
    }
  }

  /** Stop a load that's copying or waiting for the game (only one asked for by `source`, if given). */
  cancel(source?: MapLoadSource) {
    const job = this.state.job;
    if (!job || (job.phase !== 'copying' && job.phase !== 'waiting') || (source && job.source !== source)) return;
    this.abort?.abort();
    this.set({ job: null });
  }

  /** Put the original Underpass back. */
  restore(allowOutdated = false): Promise<{ ok: boolean; code?: string; message?: string }> {
    this.cancel();
    const run = this.running.then(async () => {
      const cooked = this.cooked;
      if (!cooked) return { ok: false, code: 'failed', message: 'The Rocket League folder isn’t known yet.' };
      this.set({ restoring: true });
      try {
        await this.swapper.restore(cooked, allowOutdated);
        this.log('original Underpass is back');
        return { ok: true };
      } catch (err) {
        const e = err instanceof SwapError ? err : new SwapError('failed', String((err as Error)?.message ?? err));
        this.log('original Underpass not restored', { code: e.code });
        return { ok: false, code: e.code, message: e.message };
      } finally {
        await this.refreshStatus();
        this.set({ restoring: false });
      }
    });
    this.running = run.catch(() => undefined);
    return run;
  }

  /** Does quitting have something to put back? */
  needsRestore() {
    return this.cfg.restoreOnExit && this.state.underpass === 'custom' && !!this.cooked;
  }

  /** Before quitting: stop a load (its half-done copy is removed) and stop watching the folder. */
  async stop() {
    this.stopped = true;
    this.watcher?.close();
    this.watcher = null;
    if (this.watchTimer) clearTimeout(this.watchTimer);
    this.abort?.abort();
    await this.running;
  }
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal.addEventListener('abort', done);
    if (signal.aborted) done();
  });
}
