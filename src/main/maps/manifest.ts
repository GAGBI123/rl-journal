// Epic's own list of the game's files (size + SHA-1 of each), used to tell the genuine Underpass of this
// install from an older or damaged copy. Ported from RL Map Loader (GameManifest.cs).
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';

const MAGIC = 0x44bec00c;
export const UNDERPASS = 'Labs_Underpass_P.upk';

export interface ManifestEntry {
  name: string;
  sha1: string;
  size: number;
}

class Reader {
  pos = 0;
  constructor(private b: Buffer) {}
  i32() {
    const v = this.b.readInt32LE(this.pos);
    this.pos += 4;
    return v;
  }
  bytes(n: number) {
    const v = this.b.subarray(this.pos, this.pos + n);
    if (v.length < n) throw new Error('manifest ends early');
    this.pos += n;
    return v;
  }
  str() {
    const len = this.i32();
    if (len === 0) return '';
    if (len < 0) return this.bytes(-len * 2).subarray(0, -2).toString('utf16le');
    return this.bytes(len).subarray(0, -1).toString('utf8');
  }
}

/** The first file in a binary Epic manifest whose name matches, or null (also for unknown formats). */
export function readManifestEntry(raw: Buffer, match: (name: string) => boolean): ManifestEntry | null {
  if (raw.length < 41 || raw.readUInt32LE(0) !== MAGIC) return null;
  const headerSize = raw.readInt32LE(4);
  const body = raw.subarray(headerSize);
  const r = new Reader(raw[36] & 1 ? inflateSync(body) : body);
  r.pos = r.i32(); // skip the metadata
  const chunks = r.pos;
  r.pos = chunks + r.i32(); // skip the chunk list
  r.pos += 5; // size, version
  const count = r.i32();
  if (count < 0 || count > 2_000_000) return null;
  const names: string[] = [];
  for (let i = 0; i < count; i++) names.push(r.str());
  for (let i = 0; i < count; i++) r.str(); // symlink targets
  const hashes = r.pos;
  r.pos += count * 21; // SHA-1 of each file, then a flag byte of each
  const index = names.findIndex((n) => match(n.replace(/\\/g, '/')));
  if (index < 0) return null;
  for (let i = 0; i < count; i++) for (let t = r.i32(); t > 0; t--) r.str(); // install tags
  let size = 0;
  for (let i = 0; i <= index; i++) {
    for (let parts = r.i32(); parts > 0; parts--) {
      const start = r.pos;
      const recordSize = r.i32();
      r.pos += 20; // chunk id, offset in the chunk
      const partSize = r.i32() >>> 0;
      if (i === index) size += partSize;
      r.pos = start + recordSize;
    }
  }
  const at = hashes + index * 20;
  r.pos = at;
  return { name: names[index], sha1: r.bytes(20).toString('hex'), size };
}

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

function candidates(cooked: string): string[] {
  const game = path.dirname(path.dirname(path.resolve(cooked)));
  const out: string[] = [];
  const egstore = path.join(game, '.egstore');
  if (existsSync(egstore)) {
    const files = readdirSync(egstore)
      .filter((f) => /\.manifest$/i.test(f))
      .map((f) => path.join(egstore, f));
    out.push(...files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs));
  }
  if (process.platform === 'win32') return out;
  // Legendary / Heroic: installed.json says which app lives where; only that app's manifest fits this folder.
  const home = os.homedir();
  const config = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  for (const dir of [
    path.join(config, 'heroic', 'legendaryConfig', 'legendary'),
    path.join(home, '.var', 'app', 'com.heroicgameslauncher.hgl', 'config', 'heroic', 'legendaryConfig', 'legendary'),
    path.join(config, 'legendary'),
  ]) {
    try {
      const installed = JSON.parse(readFileSync(path.join(dir, 'installed.json'), 'utf8'));
      for (const [app, v] of Object.entries<any>(installed)) {
        if (typeof v?.install_path === 'string' && real(v.install_path) === real(game)) out.push(path.join(dir, 'manifests', `${app}.manifest`));
      }
    } catch {
      /* not used here */
    }
  }
  return out;
}

const cache = new Map<string, ManifestEntry | null>();

/** Size and SHA-1 of the genuine Underpass of this install, when the launcher's manifest is readable. */
export function underpassInManifest(cooked: string): ManifestEntry | null {
  for (const file of candidates(cooked)) {
    try {
      const st = statSync(file);
      const key = `${file}|${st.size}|${st.mtimeMs}`;
      if (!cache.has(key)) {
        cache.set(
          key,
          readManifestEntry(readFileSync(file), (n) => n.toLowerCase().endsWith(`cookedpcconsole/${UNDERPASS.toLowerCase()}`)),
        );
      }
      const hit = cache.get(key);
      if (hit) return hit;
    } catch {
      /* unreadable or another format: try the next one */
    }
  }
  return null;
}
