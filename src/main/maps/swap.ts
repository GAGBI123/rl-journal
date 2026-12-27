// Puts a workshop map in the place of Labs_Underpass_P.upk (played with Free Play → Underpass) and the
// original back. Ported from RL Map Loader (MapSwapper.cs), with the same safety rules:
//  - the original is kept as Labs_Underpass_P.upk.bak, plus a private safety copy;
//  - an original is recognised by its package header (Psyonix's have a licensee version, UDK maps have 0),
//    and a map this app loaded is never taken for the original, whatever its header says;
//  - an original from an older game version is never put back without asking (it can crash the game).
import { createHash } from 'node:crypto';
import { existsSync, openSync, promises as fs, readdirSync, readFileSync, readlinkSync, readSync, closeSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { UNDERPASS, underpassInManifest, type ManifestEntry } from './manifest';
import type { UnderpassState } from '../../shared/maps';

const PACKAGE_TAG = 0x9e2a83c1;
const TMP_SUFFIX = '.rlj-tmp';

export type SwapErrorCode = 'in-use' | 'denied' | 'outdated' | 'no-original' | 'bad-map' | 'cancelled' | 'failed';

/** An error whose message is meant for the user. */
export class SwapError extends Error {
  constructor(
    public code: SwapErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const VERIFY = 'verify Rocket League’s files in your launcher (Epic Games: Library → ⋯ → Manage → Verify; Steam: Properties → Installed Files → Verify; Heroic: ⋮ → Verify and Repair)';
export const IN_USE_MESSAGE = 'Rocket League has Underpass open. Leave Free Play (back to the main menu) and try again.';
const DENIED_MESSAGE =
  process.platform === 'win32'
    ? 'Windows blocked writing to the Rocket League folder. Run RL Journal NewPath as administrator once and try again.'
    : 'No permission to write to the Rocket League folder.';

export interface PackageHeader {
  version: number;
  licensee: number;
}

/** Version numbers of an Unreal package, or null when the file isn't one. */
export function readHeader(file: string): PackageHeader | null {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const b = Buffer.alloc(8);
    if (readSync(fd, b, 0, 8, 0) < 8 || b.readUInt32LE(0) !== PACKAGE_TAG) return null;
    return { version: b.readUInt16LE(4), licensee: b.readUInt16LE(6) };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const versionOf = (file: string) => {
  const h = readHeader(file);
  return h ? h.version * 65536 + h.licensee : 0;
};

/** Size + SHA-256 of the first 64 KB: cheap, and enough to tell maps apart. */
export async function fingerprint(file: string): Promise<string | null> {
  try {
    const fh = await fs.open(file, 'r');
    try {
      const { size } = await fh.stat();
      const buf = Buffer.alloc(Math.min(65536, size));
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      return `${size}:${createHash('sha256').update(buf.subarray(0, bytesRead)).digest('hex').toUpperCase()}`;
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}

/** Stronger identity for files of the same size: the whole file when small, else 32 spread samples. */
export async function deepFingerprint(file: string): Promise<string | null> {
  try {
    const fh = await fs.open(file, 'r');
    try {
      const { size } = await fh.stat();
      const sha = createHash('sha256');
      const buf = Buffer.alloc(128 * 1024);
      if (size <= 16 * 1024 * 1024) {
        for (let pos = 0; ; ) {
          const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
          if (!bytesRead) break;
          sha.update(buf.subarray(0, bytesRead));
          pos += bytesRead;
        }
      } else {
        for (let i = 0; i < 32; i++) {
          const { bytesRead } = await fh.read(buf, 0, buf.length, Math.floor(((size - buf.length) * i) / 31));
          sha.update(buf.subarray(0, bytesRead));
        }
      }
      return `${size}:${sha.digest('hex')}`;
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}

const shaCache = new Map<string, string>();
async function sha1(file: string): Promise<string> {
  const st = await fs.stat(file);
  const key = `${file}|${st.size}|${st.mtimeMs}`;
  const known = shaCache.get(key);
  if (known) return known;
  const hash = createHash('sha1');
  const fh = await fs.open(file, 'r');
  try {
    for await (const chunk of fh.createReadStream({ autoClose: false })) hash.update(chunk as Buffer);
  } finally {
    await fh.close();
  }
  const hex = hash.digest('hex');
  if (shaCache.size > 64) shaCache.clear();
  shaCache.set(key, hex);
  return hex;
}

/** A file in a folder, whatever the case of its name (Linux). */
function child(dir: string, name: string) {
  const exact = path.join(dir, name);
  if (process.platform === 'win32' || existsSync(exact)) return exact;
  try {
    const hit = readdirSync(dir).find((f) => f.toLowerCase() === name.toLowerCase());
    return hit ? path.join(dir, hit) : exact;
  } catch {
    return exact;
  }
}

/** The game's map folder of an install ("…\TAGame\CookedPCConsole"), or null. */
export function cookedDir(installDir: string | undefined | null): string | null {
  if (!installDir) return null;
  const dir = child(child(installDir, 'TAGame'), 'CookedPCConsole');
  return existsSync(dir) ? dir : null;
}

/** The package version of the installed game: the most common one among its other maps (0 = can't tell). */
export function gameVersion(cooked: string): number {
  const counts = new Map<number, number>();
  try {
    let seen = 0;
    for (const f of readdirSync(cooked)) {
      if (!/_P\.upk$/i.test(f) || /^Labs_Underpass/i.test(f)) continue;
      const h = readHeader(path.join(cooked, f));
      if (!h || !h.licensee) continue;
      const v = h.version * 65536 + h.licensee;
      counts.set(v, (counts.get(v) ?? 0) + 1);
      if (++seen >= 15) break;
    }
  } catch {
    return 0;
  }
  let best = 0;
  let n = 0;
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c];
  return best;
}

/** Linux doesn't stop anyone from replacing a file the game has open, so look at the game's open files. */
function openedByGame(target: string): boolean {
  if (process.platform !== 'linux') return false;
  try {
    const wanted = new Set([path.resolve(target), realpathSync(target)]);
    for (const pid of readdirSync('/proc')) {
      if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue;
      try {
        // Under Proton / Wine the game shows up as "RocketLeague.ex"; wineserver keeps its files open too.
        const comm = readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
        if (!/^RocketLeague/i.test(comm) && comm !== 'wineserver') continue;
        for (const fd of readdirSync(`/proc/${pid}/fd`)) {
          try {
            if (wanted.has(readlinkSync(`/proc/${pid}/fd/${fd}`))) return true;
          } catch {
            /* closed meanwhile */
          }
        }
      } catch {
        /* not ours to look at */
      }
    }
  } catch {
    /* no such file */
  }
  return false;
}

/** Can the Underpass file be replaced right now? (Windows refuses while the game has it open.) */
export async function targetLock(target: string): Promise<'free' | 'in-use' | 'denied'> {
  if (!existsSync(target)) return 'free';
  if (openedByGame(target)) return 'in-use';
  if (process.platform !== 'win32') return 'free';
  try {
    // Renaming a file to its own name changes nothing, but needs the same access as replacing it.
    await fs.rename(target, target);
    const fh = await fs.open(target, 'r+');
    await fh.close();
    return 'free';
  } catch (err: any) {
    if (err?.code === 'EBUSY') return 'in-use';
    if (err?.code === 'EPERM' || err?.code === 'EACCES') return 'denied';
    throw err;
  }
}

/** Tells the genuine Underpass of this install from older or damaged copies (which have the same header). */
class Judge {
  expected: ManifestEntry | null;
  version: number;
  constructor(
    cooked: string,
    private swap: MapSwapper,
  ) {
    this.expected = underpassInManifest(cooked);
    this.version = gameVersion(cooked);
  }
  async genuine(file: string): Promise<boolean> {
    if (!(await this.swap.isOriginal(file))) return false;
    if (this.expected) {
      try {
        return statSync(file).size === this.expected.size && (await sha1(file)) === this.expected.sha1;
      } catch {
        return false;
      }
    }
    return this.version === 0 || versionOf(file) >= this.version;
  }
}

export interface SwapStatus {
  state: Exclude<UnderpassState, 'no-game'>;
  size?: number;
  fingerprint?: string | null;
}

export class MapSwapper {
  /**
   * `dir`: where the safety copy and the note of the last loaded map are kept. `legacyDirs`: the same folder
   * of the separate RL Map Loader app (only read: its saved original and its note count too).
   */
  constructor(
    private dir: string,
    private legacyDirs: string[] = [],
    private log: (...args: unknown[]) => void = () => undefined,
  ) {}

  target(cooked: string) {
    return child(cooked, UNDERPASS);
  }
  bak(cooked: string) {
    return child(cooked, `${UNDERPASS}.bak`);
  }
  private get safety() {
    return path.join(this.dir, UNDERPASS);
  }
  private get note() {
    return path.join(this.dir, 'loaded-map.txt');
  }

  // ------------------------------------------------------------ what counts as the original

  private async loadedByUs(file: string): Promise<boolean> {
    const notes: string[] = [];
    for (const f of [this.note, ...this.legacyDirs.map((d) => path.join(d, 'loaded-map.txt'))]) {
      try {
        const v = (await fs.readFile(f, 'utf8')).trim();
        if (v) notes.push(v.toUpperCase());
      } catch {
        /* nothing noted */
      }
    }
    if (!notes.length) return false;
    const fp = await fingerprint(file);
    return !!fp && notes.includes(fp.toUpperCase());
  }

  async isOriginal(file: string): Promise<boolean> {
    return !!readHeader(file)?.licensee && !(await this.loadedByUs(file));
  }

  private async writeNote(fp: string | null) {
    try {
      if (!fp) await fs.rm(this.note, { force: true });
      else {
        await fs.mkdir(this.dir, { recursive: true });
        await fs.writeFile(this.note, fp, 'utf8');
      }
    } catch (err) {
      this.log('noting the loaded map failed', String(err));
    }
  }

  /** The saved original to put back: a genuine one if there is one (.bak first), else the newest version. */
  private async bestBackup(cooked: string, judge: Judge): Promise<{ file: string; outdated: boolean } | null> {
    const found: string[] = [];
    for (const f of [this.bak(cooked), this.safety, ...this.legacyDirs.map((d) => path.join(d, UNDERPASS))]) {
      if (await this.isOriginal(f)) found.push(f);
    }
    for (const f of found) if (await judge.genuine(f)) return { file: f, outdated: false };
    if (!found.length) return null;
    return { file: found.reduce((a, b) => (versionOf(b) > versionOf(a) ? b : a)), outdated: true };
  }

  /** Keep a private copy of the original, so a deleted .bak can't lose it. Never replaced by a worse one. */
  private async keepSafetyCopy(file: string, judge: Judge) {
    try {
      if (!(await this.isOriginal(file))) return;
      if (existsSync(this.safety) && (await fingerprint(this.safety)) === (await fingerprint(file))) return;
      const genuine = await judge.genuine(file);
      if (judge.expected && !genuine) return;
      if (!genuine && (await judge.genuine(this.safety))) return;
      if ((await this.isOriginal(this.safety)) && versionOf(this.safety) > versionOf(file)) return;
      await fs.mkdir(this.dir, { recursive: true });
      await fs.copyFile(file, `${this.safety}.tmp`);
      await fs.rename(`${this.safety}.tmp`, this.safety);
    } catch (err) {
      this.log('safety copy of Underpass failed', String(err));
    }
  }

  async status(cooked: string): Promise<SwapStatus> {
    const judge = new Judge(cooked, this);
    const target = this.target(cooked);
    if (await judge.genuine(target)) {
      await this.keepSafetyCopy(target, judge);
      return { state: 'original' };
    }
    await this.keepSafetyCopy(this.bak(cooked), judge);
    if (await this.isOriginal(target)) return { state: 'outdated' };
    if (!existsSync(target)) return { state: 'missing' };
    return { state: 'custom', size: statSync(target).size, fingerprint: await fingerprint(target) };
  }

  // ------------------------------------------------------------ load

  /**
   * First half of loading a map: check it and copy it next to the game's Underpass (the slow part; the game's
   * files aren't touched yet). `commit` then swaps it in.
   */
  async prepare(cooked: string, map: string, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<string> {
    if (!existsSync(map)) throw new SwapError('bad-map', 'That map file no longer exists. Refresh the list.');
    if (!readHeader(map)) throw new SwapError('bad-map', 'This file isn’t a Rocket League map (.upk / .udk).');
    const target = this.target(cooked);
    if (!(await this.isOriginal(target)) && !(await this.bestBackup(cooked, new Judge(cooked, this)))) {
      throw new SwapError('no-original', `The original Underpass map wasn’t found, so nothing was changed. To get it back, ${VERIFY}, then try again.`);
    }
    const tmp = target + TMP_SUFFIX;
    try {
      await copyFile(map, tmp, onProgress, signal);
      return tmp;
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw this.friendly(err);
    }
  }

  /** Second half: keep the original, then put the prepared map in place. Throws 'in-use' while the game has it open. */
  async commit(cooked: string, tmp: string): Promise<void> {
    const target = this.target(cooked);
    const bak = this.bak(cooked);
    await this.throwIfLocked(target);
    try {
      const judge = new Judge(cooked, this);
      const best = await this.bestBackup(cooked, judge);
      const original = await this.isOriginal(target);
      if ((await judge.genuine(target)) || (original && (!best || (best.outdated && versionOf(target) >= versionOf(best.file))))) {
        // The game's own file (or the best original there is) becomes the backup.
        await this.keepSafetyCopy(target, judge);
        await fs.rename(target, bak);
      } else if (best && !samePath(best.file, bak)) {
        await fs.copyFile(best.file, bak); // .bak is missing, wrong or older than the saved copy
      }
      // Noted first, so the map is never mistaken for the original.
      const before = await fs.readFile(this.note, 'utf8').catch(() => null);
      await this.writeNote(await fingerprint(tmp));
      try {
        await fs.rename(tmp, target);
      } catch (err) {
        if (!existsSync(target) && existsSync(bak)) await fs.copyFile(bak, target);
        await this.writeNote(before);
        throw err;
      }
    } catch (err) {
      throw this.friendly(err);
    }
  }

  async discard(tmp: string) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
  }

  /** Remove a copy left behind by a load that never finished (e.g. the computer was turned off). */
  async cleanUp(cooked: string) {
    await this.discard(this.target(cooked) + TMP_SUFFIX);
  }

  // ------------------------------------------------------------ restore

  /** Put the original Underpass back. An outdated copy is only used with `allowOutdated`. */
  async restore(cooked: string, allowOutdated = false): Promise<void> {
    const target = this.target(cooked);
    const bak = this.bak(cooked);
    const judge = new Judge(cooked, this);
    if (await judge.genuine(target)) return;
    const original = await this.isOriginal(target);
    const best = await this.bestBackup(cooked, judge);
    // With only wrong copies around, one that's no newer than the file in place doesn't help.
    if (best && !(original && best.outdated && versionOf(best.file) <= versionOf(target))) {
      if (best.outdated && !allowOutdated) {
        throw new SwapError(
          'outdated',
          `The saved original Underpass is from an older Rocket League version (or damaged). Putting it back would likely crash the game when you open Underpass. Better: ${VERIFY}.`,
        );
      }
      await this.throwIfLocked(target);
      try {
        if (samePath(best.file, bak)) {
          await this.keepSafetyCopy(bak, judge);
          await fs.rename(bak, target);
        } else {
          const tmp = target + TMP_SUFFIX;
          await fs.copyFile(best.file, tmp);
          await fs.rename(tmp, target);
        }
      } catch (err) {
        await this.cleanUp(cooked);
        throw this.friendly(err);
      }
      await this.writeNote(null);
      return;
    }
    throw new SwapError(
      'no-original',
      original
        ? `The Underpass file in the game folder is from an older version (or damaged), and no right copy is saved. To fix it, ${VERIFY}.`
        : `No copy of the original Underpass was found. To get it back, ${VERIFY}.`,
    );
  }

  private async throwIfLocked(target: string) {
    const lock = await targetLock(target);
    if (lock === 'in-use') throw new SwapError('in-use', IN_USE_MESSAGE);
    if (lock === 'denied') throw new SwapError('denied', DENIED_MESSAGE);
  }

  private friendly(err: any): SwapError {
    if (err instanceof SwapError) return err;
    if (err?.name === 'AbortError') return new SwapError('cancelled', 'Cancelled');
    this.log('map swap failed', String(err));
    if (err?.code === 'EBUSY') return new SwapError('in-use', IN_USE_MESSAGE);
    if (err?.code === 'EPERM' || err?.code === 'EACCES') return new SwapError('denied', DENIED_MESSAGE);
    if (err?.code === 'ENOSPC') return new SwapError('failed', 'There isn’t enough free space on the drive Rocket League is on.');
    return new SwapError('failed', `Loading the map failed: ${err?.message ?? err}`);
  }
}

const samePath = (a: string, b: string) => {
  const [x, y] = [path.resolve(a), path.resolve(b)];
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

async function copyFile(src: string, dst: string, onProgress?: (p: number) => void, signal?: AbortSignal) {
  const from = await fs.open(src, 'r');
  try {
    const to = await fs.open(dst, 'w');
    try {
      const total = Math.max(1, (await from.stat()).size);
      const buf = Buffer.allocUnsafe(4 * 1024 * 1024);
      onProgress?.(0);
      for (let done = 0; ; ) {
        signal?.throwIfAborted();
        const { bytesRead } = await from.read(buf, 0, buf.length, done);
        if (!bytesRead) break;
        await to.write(buf, 0, bytesRead, done);
        done += bytesRead;
        onProgress?.(Math.min(1, done / total));
      }
    } finally {
      await to.close();
    }
  } finally {
    await from.close();
  }
}
