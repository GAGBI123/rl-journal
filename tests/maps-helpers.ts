// Builders for the map loader tests: fake Unreal packages, zips and Epic manifests.
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

/** An Unreal package: Psyonix's have a licensee version, maps made with UDK have 0. */
export function pkg(licensee: number, body: string, version = 868, size = 5000) {
  const b = Buffer.alloc(size, body);
  b.writeUInt32LE(0x9e2a83c1, 0);
  b.writeUInt16LE(version, 4);
  b.writeUInt16LE(licensee, 6);
  return b;
}

const i32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32LE(n);
  return b;
};
const str = (s: string) => Buffer.concat([i32(s.length + 1), Buffer.from(`${s}\0`, 'latin1')]);

/** A readable UDK package with these names in its name table. */
export function udk(names: string[]) {
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x9e2a83c1, 0);
  head.writeUInt16LE(868, 4);
  const folder = str('None');
  const counts = Buffer.concat([i32(0), i32(names.length), i32(head.length + folder.length + 12)]);
  return Buffer.concat([head, folder, counts, ...names.flatMap((n) => [str(n), Buffer.alloc(8)]), Buffer.alloc(2000)]);
}

/** A small binary manifest like Epic's: the game's exe, then the given file (in two parts). */
export function manifest(name: string, content: Buffer) {
  const files = [
    { name: 'Binaries/Win64/RocketLeague.exe', content: Buffer.from('exe') },
    { name, content },
  ];
  const part = (size: number) => Buffer.concat([i32(28), Buffer.alloc(16), i32(0), i32(size)]);
  const body = Buffer.concat([
    i32(12),
    Buffer.alloc(8), // metadata
    i32(8),
    Buffer.alloc(4), // chunks
    i32(0),
    Buffer.from([0]),
    i32(files.length),
    ...files.map((f) => str(f.name)),
    ...files.map(() => i32(0)), // symlinks
    ...files.map((f) => createHash('sha1').update(f.content).digest()),
    Buffer.alloc(files.length), // flags
    i32(1),
    str('tag'),
    i32(0), // install tags
    i32(1),
    part(3),
    i32(2),
    part(content.length - 1000),
    part(1000),
  ]);
  const head = Buffer.alloc(41);
  head.writeUInt32LE(0x44bec00c, 0);
  head.writeInt32LE(41, 4);
  head.writeInt32LE(body.length, 8);
  head[36] = 1;
  return Buffer.concat([head, deflateSync(body)]);
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A zip with these files (not compressed). */
export function zip(files: Record<string, Buffer>) {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const n = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(crc(body), 14);
    h.writeUInt32LE(body.length, 18);
    h.writeUInt32LE(body.length, 22);
    h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt32LE(crc(body), 16);
    c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(body.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(at, 42);
    local.push(h, n, body);
    central.push(c, n);
    at += h.length + n.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, dir, end]);
}

/** Another program opens the file the way games do (others may read it, not replace it). Returns how to close it. */
export async function holdOpen(file: string): Promise<() => Promise<void>> {
  const script = `$f=[IO.File]::Open('${file.replace(/'/g, "''")}','Open','Read','Read'); 'open'; [Console]::In.ReadLine() | Out-Null; $f.Close()`;
  const p: ChildProcess = spawn('powershell.exe', ['-NoProfile', '-Command', script], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  await new Promise<void>((resolve, reject) => {
    p.stdout!.on('data', (d) => String(d).includes('open') && resolve());
    p.on('exit', () => reject(new Error('could not open the file')));
  });
  return () =>
    new Promise<void>((resolve) => {
      p.removeAllListeners('exit');
      p.on('exit', () => resolve());
      p.stdin!.end('\n');
    });
}
