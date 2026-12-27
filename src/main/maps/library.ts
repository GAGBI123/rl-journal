// The user's maps folder: finds workshop maps with their pictures and details, and adds new ones from
// .upk / .udk / .zip files. Ported from RL Map Loader (MapLibrary.cs).
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, openSync, promises as fs, readSync, closeSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import * as yauzl from 'yauzl';

export const isMapFile = (f: string) => /\.(upk|udk)$/i.test(f);
export const isImageFile = (f: string) => /\.(png|jpe?g|jfif|webp|bmp|gif)$/i.test(f);
const isZip = (f: string) => /\.zip$/i.test(f);
const PREFERRED_IMAGE = /preview|thumb|cover|banner|screenshot|image/i;
const MAX_DEPTH = 6;
const PACKAGE_TAG = 0x9e2a83c1;

export interface FoundMap {
  id: string;
  path: string;
  file: string;
  name: string;
  ext: string;
  size: number;
  modified: number;
  imagePath?: string;
  imageIsCustom?: boolean;
  author?: string;
  desc?: string;
}

const key = (p: string) => (process.platform === 'linux' ? path.resolve(p) : path.resolve(p).toLowerCase());
export const mapId = (file: string) => createHash('sha1').update(key(file)).digest('hex').slice(0, 16);

const baseName = (f: string) => path.basename(f, path.extname(f));

async function walk(root: string, depth = 0, out: string[] = []): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) {
      if (depth < MAX_DEPTH) await walk(p, depth + 1, out);
    } else out.push(p);
  }
  return out;
}

/** Reads a file in blocks, with a moving position. */
class FileCursor {
  private block = Buffer.alloc(0);
  private start = 0;
  constructor(
    private fd: number,
    public pos = 0,
  ) {}
  take(n: number): Buffer {
    if (this.pos < this.start || this.pos + n > this.start + this.block.length) {
      const b = Buffer.alloc(Math.max(65536, n));
      const got = readSync(this.fd, b, 0, b.length, this.pos);
      this.block = b.subarray(0, got);
      this.start = this.pos;
      if (got < n) throw new Error('file ends early');
    }
    const at = this.pos - this.start;
    this.pos += n;
    return this.block.subarray(at, at + n);
  }
  i32() {
    return this.take(4).readInt32LE(0);
  }
  str(): string | null {
    const len = this.i32();
    if (len === 0) return '';
    if (len > 0 && len < 1024) return this.take(len).toString('latin1').replace(/\0+$/, '');
    if (len < 0 && len > -1024) return this.take(-len * 2).toString('utf16le').replace(/\0+$/, '');
    return null;
  }
}

/**
 * Leaves out packages that aren't maps (texture packs …) when they can be read; anything that can't be
 * parsed counts as a map, so nothing real is ever hidden.
 */
export function looksLikeMap(file: string): boolean {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const c = new FileCursor(fd);
    if (c.take(4).readUInt32LE(0) !== PACKAGE_TAG) return false;
    if (c.take(4).readUInt16LE(2) !== 0) return true; // made by Psyonix: can't be inspected
    c.i32(); // header size
    const folder = c.i32();
    c.pos += folder >= 0 ? folder : -folder * 2;
    c.i32(); // flags
    const names = c.i32();
    const offset = c.i32();
    if (names <= 0 || names > 500_000 || offset <= 0) return true;
    c.pos = offset;
    for (let i = 0; i < names; i++) {
      const n = c.str();
      if (n === null) return true;
      if (/^(PersistentLevel|TheWorld|WorldInfo)$/i.test(n)) return true;
      c.take(8);
    }
    return false;
  } catch {
    return true;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const isLower = (c: string) => c !== c.toUpperCase() && c === c.toLowerCase();
const isUpper = (c: string) => c !== c.toLowerCase() && c === c.toUpperCase();
const isLetter = (c: string) => /\p{L}/u.test(c);
const isDigit = (c: string) => c >= '0' && c <= '9';

/** "DribbleChallenge2Overhaul" → "Dribble Challenge 2 Overhaul" */
export function prettify(raw: string): string {
  const s = raw.replace(/[_-]/g, ' ').trim();
  let out = '';
  let word = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === ' ') {
      if (out && !out.endsWith(' ')) out += ' ';
      word = 0;
      continue;
    }
    const p = s[i - 1];
    if (p && p !== ' ') {
      const next = s[i + 1] ?? '';
      const split =
        (isLower(p) && isUpper(c)) ||
        (isLetter(p) && isDigit(c) && word >= 3) ||
        (isDigit(p) && isLetter(c) && !/[svx]/i.test(c) && word >= 1 && isLetter(next)) ||
        (isUpper(p) && isUpper(c) && isLower(next));
      if (split) {
        out += ' ';
        word = 0;
      }
    }
    out += c;
    word++;
  }
  out = out.trim();
  return out ? out[0].toUpperCase() + out.slice(1) : raw;
}

/**
 * Details in the usual download format: a folder named after the map with the map, preview.jpg and info.json
 * ({"author": …, "desc": …}); a "MapName.json" next to the map works too.
 */
async function readInfo(map: string, alone: boolean, root: string): Promise<{ title?: string; author?: string; desc?: string }> {
  const dir = path.dirname(map);
  const files: [string, boolean][] = [[path.join(dir, `${baseName(map)}.json`), false]];
  if (alone) files.push([path.join(dir, 'info.json'), true]);
  for (const [file, folderInfo] of files) {
    let json: any;
    try {
      json = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
    } catch {
      continue;
    }
    if (!json || typeof json !== 'object') continue;
    const str = (...keys: string[]) => {
      for (const k of keys)
        for (const [n, v] of Object.entries(json)) if (n.toLowerCase() === k && typeof v === 'string' && v.trim()) return v.trim();
      return undefined;
    };
    let title = str('title', 'name', 'mapname');
    if (!title && folderInfo && key(dir) !== key(root)) title = path.basename(dir);
    return { title, author: str('author', 'creator', 'by'), desc: str('desc', 'description', 'about') };
  }
  return {};
}

/** A picture with the map's name; else any picture in a folder that holds only this map. */
async function findImage(map: string, alone: boolean, images: string[]): Promise<string | undefined> {
  if (!images.length) return undefined;
  const name = baseName(map).toLowerCase();
  const same = images.find((i) => baseName(i).toLowerCase() === name) ?? images.find((i) => baseName(i).toLowerCase().startsWith(name));
  if (same || !alone) return same;
  const preferred = images.find((i) => PREFERRED_IMAGE.test(path.basename(i)));
  if (preferred) return preferred;
  const sized = await Promise.all(images.map(async (i) => ({ i, size: (await fs.stat(i).catch(() => null))?.size ?? 0 })));
  return sized.reduce((a, b) => (b.size > a.size ? b : a)).i;
}

const mapCache = new Map<string, boolean>();

export async function scanMaps(root: string, customImages: Record<string, string> = {}, log: (...a: unknown[]) => void = () => undefined): Promise<FoundMap[]> {
  if (!root || !existsSync(root)) return [];
  const all = await walk(root);
  const files = all.filter(isMapFile);
  const perDir = new Map<string, number>();
  for (const f of files) perDir.set(key(path.dirname(f)), (perDir.get(key(path.dirname(f))) ?? 0) + 1);
  const imagesIn = new Map<string, string[]>();
  for (const f of all.filter(isImageFile)) {
    const d = key(path.dirname(f));
    imagesIn.set(d, [...(imagesIn.get(d) ?? []), f]);
  }
  const custom = new Map(Object.entries(customImages).map(([k, v]) => [key(k), v]));
  const out: FoundMap[] = [];
  for (const f of files) {
    try {
      const st = await fs.stat(f);
      if (st.size < 1024) continue;
      const ck = `${key(f)}|${st.size}|${st.mtimeMs}`;
      if (!mapCache.has(ck)) mapCache.set(ck, looksLikeMap(f));
      if (!mapCache.get(ck)) continue;
      const dir = key(path.dirname(f));
      const alone = (perDir.get(dir) ?? 1) === 1;
      const own = custom.get(key(f));
      const ownOk = !!own && existsSync(own);
      const info = await readInfo(f, alone, root);
      out.push({
        id: mapId(f),
        path: f,
        file: path.basename(f),
        name: info.title ?? prettify(baseName(f)),
        ext: path.extname(f).slice(1).toUpperCase(),
        size: st.size,
        modified: st.mtimeMs,
        imagePath: ownOk ? own : await findImage(f, alone, imagesIn.get(dir) ?? []),
        imageIsCustom: ownOk || undefined,
        author: info.author,
        desc: info.desc,
      });
    } catch (err) {
      log('map skipped', path.basename(f), String(err));
    }
  }
  return out;
}

// ------------------------------------------------------------ adding maps

const safeName = (n: string) =>
  n
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim()
    .replace(/\.+$/, '');

interface ZipFile {
  zip: yauzl.ZipFile;
  entries: yauzl.Entry[];
}

function openZip(file: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zip) => {
      if (err || !zip) return reject(err ?? new Error('not a zip'));
      const entries: yauzl.Entry[] = [];
      zip.on('entry', (e: yauzl.Entry) => {
        entries.push(e);
        zip.readEntry();
      });
      zip.on('end', () => resolve({ zip, entries }));
      zip.on('error', (e: Error) => {
        zip.close();
        reject(e);
      });
      zip.readEntry();
    });
  });
}

const isJunk = (n: string) => /^__MACOSX\//i.test(n);
const parts = (n: string) => n.split('/').filter(Boolean);
const wanted = (e: yauzl.Entry) => e.uncompressedSize > 0 && !e.fileName.endsWith('/') && !isJunk(e.fileName);

/** The one folder every file in the zip sits in ("Ice Rings/…"), or null. */
function singleTopFolder(entries: yauzl.Entry[]): string | null {
  let top: string | null = null;
  for (const e of entries) {
    if (e.fileName.endsWith('/') || isJunk(e.fileName)) continue;
    const p = parts(e.fileName);
    if (p.length < 2) return null;
    if (top === null) top = p[0];
    else if (top.toLowerCase() !== p[0].toLowerCase()) return null;
  }
  return top && safeName(top) ? top : null;
}

/**
 * Takes the maps, pictures and .json files out of a zip into `target`, keeping sub-folders. Files can't end
 * up outside `target`. Maps already there are kept unless `overwrite`; they're returned as conflicts.
 */
async function extract(z: ZipFile, target: string, stripTop: boolean, overwrite: boolean): Promise<{ maps: string[]; conflicts: string[] }> {
  const maps: string[] = [];
  const conflicts: string[] = [];
  const root = path.resolve(target) + path.sep;
  for (const e of z.entries) {
    if (!wanted(e)) continue;
    const map = isMapFile(e.fileName);
    if (!map && !isImageFile(e.fileName) && !/\.json$/i.test(e.fileName)) continue;
    let p = parts(e.fileName);
    if (stripTop && p.length > 1) p = p.slice(1);
    if (p.some((x) => x === '.' || x === '..')) continue;
    const safe = p.map(safeName);
    if (safe.some((x) => !x)) continue;
    const dest = path.resolve(target, ...safe);
    if (!dest.startsWith(root)) continue;
    if (existsSync(dest) && !overwrite) {
      if (map) conflicts.push(path.basename(dest));
      continue;
    }
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.unzipping`;
    const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) =>
      z.zip.openReadStream(e, (err, s) => (err || !s ? reject(err ?? new Error('unreadable')) : resolve(s))),
    );
    try {
      await pipeline(stream, createWriteStream(tmp));
      await fs.rename(tmp, dest);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
    if (map) maps.push(dest);
  }
  return { maps, conflicts };
}

export interface ImportResult {
  added: string[];
  /** Files whose map is already in the folder (add them again with overwrite to replace it). */
  conflicts: { source: string; name: string }[];
  /** Files that hold no map, or couldn't be read. */
  skipped: string[];
}

/** Copy maps (and zips with maps and pictures in them) into the maps folder, each in a folder of its own. */
export async function importMaps(sources: string[], root: string, overwrite = false): Promise<ImportResult> {
  const res: ImportResult = { added: [], conflicts: [], skipped: [] };
  await fs.mkdir(root, { recursive: true });
  for (const src of sources) {
    if (isMapFile(src)) {
      const name = baseName(src);
      const dir = path.join(root, safeName(name));
      const dest = path.join(dir, path.basename(src));
      // Already in the maps folder: nothing to copy.
      if (key(src) === key(dest) || key(src).startsWith(key(root) + path.sep)) continue;
      if (existsSync(dest) && !overwrite) {
        res.conflicts.push({ source: src, name: path.basename(dest) });
        continue;
      }
      await fs.mkdir(dir, { recursive: true });
      await fs.copyFile(src, `${dest}.adding`);
      await fs.rename(`${dest}.adding`, dest);
      // Pictures with the map's name that sit next to it come along.
      const beside = await fs.readdir(path.dirname(src)).catch(() => [] as string[]);
      for (const f of beside) {
        if (isImageFile(f) && f.toLowerCase().startsWith(name.toLowerCase())) await fs.copyFile(path.join(path.dirname(src), f), path.join(dir, f));
      }
      res.added.push(dest);
    } else if (isZip(src)) {
      const z = await openZip(src).catch(() => null);
      if (!z) {
        res.skipped.push(path.basename(src));
        continue;
      }
      try {
        if (!z.entries.some((e) => wanted(e) && isMapFile(e.fileName))) {
          res.skipped.push(path.basename(src));
          continue;
        }
        const top = singleTopFolder(z.entries);
        const got = await extract(z, path.join(root, safeName(top ?? baseName(src)) || 'Map'), top !== null, overwrite);
        res.added.push(...got.maps);
        if (got.conflicts.length) res.conflicts.push({ source: src, name: got.conflicts.join(', ') });
      } finally {
        z.zip.close();
      }
    } else res.skipped.push(path.basename(src));
  }
  return res;
}

/**
 * Zips dropped into the maps folder count as maps: each one that holds a map is unpacked next to itself,
 * unless its maps are already there. The zip is kept.
 */
export async function unpackZips(root: string, log: (...a: unknown[]) => void = () => undefined): Promise<string[]> {
  if (!root || !existsSync(root)) return [];
  const all = await walk(root);
  const zips = all.filter(isZip);
  if (!zips.length) return [];
  const mark = (name: string, size: number) => `${path.basename(name).toLowerCase()}|${size}`;
  const present = new Set<string>();
  for (const f of all.filter(isMapFile)) present.add(mark(f, (await fs.stat(f).catch(() => null))?.size ?? 0));
  const out: string[] = [];
  for (const file of zips) {
    let z: ZipFile | null = null;
    try {
      z = await openZip(file);
      const maps = z.entries.filter((e) => wanted(e) && isMapFile(e.fileName));
      if (!maps.length || maps.every((e) => present.has(mark(e.fileName, e.uncompressedSize)))) continue;
      const top = singleTopFolder(z.entries);
      const target = path.join(path.dirname(file), safeName(top ?? baseName(file)) || 'Map');
      const got = await extract(z, target, top !== null, false);
      out.push(...got.maps);
      for (const e of maps) present.add(mark(e.fileName, e.uncompressedSize));
      log('maps unpacked', { zip: path.basename(file), maps: got.maps.length });
    } catch (err) {
      // e.g. still downloading: tried again on the next scan
      log('zip not unpacked', path.basename(file), String(err));
    } finally {
      z?.zip.close();
    }
  }
  return out;
}
