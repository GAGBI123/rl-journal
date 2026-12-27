// Linux: the extra buttons of the GameSir Tarantula 8K (L4, R4, C1-C4, T1-T3, M, Share). Linux's gamepad driver
// doesn't report them, so the app window never sees them. In PC mode the controller also sends all its buttons on a
// USB channel of its own (hidraw); that one is read here, only while it's needed: a timer runs and a shortcut uses one
// of these buttons, or a shortcut is being recorded. Nothing is changed on the controller.
//
// The report's layout and the keep-alive come from the Deadband project (github.com/broroeror/deadband, MIT):
//   every 0.5 s:  0f f2 00 ...  (64 bytes) keeps the reports coming; GameSir's own app does the same
//   report 0x12:  byte 60 = Home 01, Share 02, L4 08, R4 10, M 20; byte 61 = C1-C4 01-08, T1-T3 10-40
// Reading it needs permission (a udev rule, see PAD_RULE_COMMAND), which Deadband's install also sets up.
import fs from 'node:fs';
import path from 'node:path';
import { PAD_EXTRA, type PadExtraInfo, type PadExtraState } from '../shared/pad';

const GAMESIR = 0x3537;
/** The Tarantula 8K in PC mode (10ff: newer units). */
const PC_MODE = [0x103d, 0x10ff];
/** The same controller in its other mode: the channel is there, but never says anything. */
const OTHER_MODE = [0x103c];
const REPORT_SIZE = 64;
const KEEP_ALIVE = Buffer.alloc(REPORT_SIZE);
KEEP_ALIVE.set([0x0f, 0xf2]);

const BITS: ReadonlyArray<readonly [byte: number, mask: number, button: number]> = [
  [60, 0x02, PAD_EXTRA.Share],
  [60, 0x08, PAD_EXTRA.L4],
  [60, 0x10, PAD_EXTRA.R4],
  [60, 0x20, PAD_EXTRA.M],
  [61, 0x01, PAD_EXTRA.C1],
  [61, 0x02, PAD_EXTRA.C2],
  [61, 0x04, PAD_EXTRA.C3],
  [61, 0x08, PAD_EXTRA.C4],
  [61, 0x10, PAD_EXTRA.T1],
  [61, 0x20, PAD_EXTRA.T2],
  [61, 0x40, PAD_EXTRA.T3],
];

/** The extra buttons held in a report, or null for another kind of report. */
export function extraButtons(report: Uint8Array): number[] | null {
  if (report.length < 62 || report[0] !== 0x12) return null;
  return BITS.filter(([byte, mask]) => report[byte] & mask).map(([, , button]) => button);
}

/** Does this HID descriptor have GameSir's own channel (reports 0f / 10 / 12 on a vendor page)? */
export function hasButtonChannel(descriptor: Uint8Array): boolean {
  let vendorPage = false;
  for (let i = 0; i < descriptor.length; ) {
    const head = descriptor[i];
    if (head === 0xfe) {
      i += 3 + (descriptor[i + 1] ?? 0); // long item
      continue;
    }
    const size = [0, 1, 2, 4][head & 3];
    let value = 0;
    for (let b = 0; b < size; b++) value += (descriptor[i + 1 + b] ?? 0) * 2 ** (8 * b);
    if ((head & 0xfc) === 0x04) vendorPage = value >= 0xff00;
    else if ((head & 0xfc) === 0x84 && vendorPage && [0x0f, 0x10, 0x12].includes(value)) return true;
    i += 1 + size;
  }
  return false;
}

/** The files this needs; replaced in tests. */
export interface PadIo {
  /** Names in /sys/class/hidraw ("hidraw3"). */
  list(): string[];
  /** A file of the device in sysfs ("uevent", "report_descriptor"). */
  info(name: string, file: string): Buffer;
  open(name: string): number;
  /** One report, or 0 when there's none waiting. Throws when the controller is gone. */
  read(fd: number, buffer: Buffer): number;
  write(fd: number, data: Buffer, done: () => void): void;
  close(fd: number): void;
}

const realIo: PadIo = {
  list: () => {
    try {
      return fs.readdirSync('/sys/class/hidraw');
    } catch {
      return [];
    }
  },
  info: (name, file) => fs.readFileSync(path.join('/sys/class/hidraw', name, 'device', file)),
  open: (name) => fs.openSync(path.join('/dev', name), fs.constants.O_RDWR | fs.constants.O_NONBLOCK),
  read: (fd, buffer) => {
    try {
      return fs.readSync(fd, buffer, 0, buffer.length, null);
    } catch (e: any) {
      if (e?.code === 'EAGAIN') return 0;
      throw e;
    }
  },
  // Not the sync version: a controller that hangs would hold up the whole app.
  write: (fd, data, done) => fs.write(fd, data, 0, data.length, null, () => done()),
  close: (fd) => fs.closeSync(fd),
};

/** The Tarantulas connected now: the channel to read, or the controller being in its other mode. */
export function findExtraPads(io: PadIo = realIo): { name: string; product: number; pcMode: boolean }[] {
  const out: { name: string; product: number; pcMode: boolean }[] = [];
  for (const name of io.list()) {
    try {
      const id = /^HID_ID=[0-9a-f]+:([0-9a-f]+):([0-9a-f]+)/im.exec(io.info(name, 'uevent').toString('utf8'));
      if (!id || parseInt(id[1], 16) !== GAMESIR) continue;
      const product = parseInt(id[2], 16);
      const pcMode = PC_MODE.includes(product);
      if ((pcMode && hasButtonChannel(io.info(name, 'report_descriptor'))) || OTHER_MODE.includes(product)) out.push({ name, product, pcMode });
    } catch {
      // unplugged meanwhile
    }
  }
  return out;
}

interface OpenPad {
  name: string;
  fd: number;
  /** Buttons in the last report. */
  last: number[];
  spoke: boolean;
  writing: boolean;
  closed: boolean;
}

const TICK_MS = 20;
const LOOK_MS = 2000;
const KEEP_ALIVE_MS = 500;

export class PadExtraReader {
  private pads: OpenPad[] = [];
  private state: PadExtraState = 'off';
  private held: number[] = [];
  private timers: NodeJS.Timeout[] = [];
  private logged = '';
  private buffer = Buffer.alloc(REPORT_SIZE);

  constructor(
    private onChange: (info: PadExtraInfo) => void,
    private log: (...args: unknown[]) => void,
    private io: PadIo = realIo,
  ) {}

  info(): PadExtraInfo {
    return { state: this.state, held: this.held };
  }

  start() {
    if (this.timers.length) return this.onChange(this.info()); // asked again (the window was reloaded)
    this.look();
    this.keepAlive();
    this.timers = [setInterval(() => this.tick(), TICK_MS), setInterval(() => this.look(), LOOK_MS), setInterval(() => this.keepAlive(), KEEP_ALIVE_MS)];
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.pads.forEach((p) => this.drop(p));
    this.pads = [];
    this.update('off', []);
  }

  /** Finds controllers: at the start, plugged in later, and back after they switched profile or mode. */
  look() {
    const found = findExtraPads(this.io);
    let denied = false;
    for (const f of found) {
      if (!f.pcMode || this.pads.some((p) => p.name === f.name)) continue;
      try {
        this.pads.push({ name: f.name, fd: this.io.open(f.name), last: [], spoke: false, writing: false, closed: false });
      } catch (e: any) {
        if (e?.code === 'EACCES' || e?.code === 'EPERM') denied = true;
      }
    }
    const state = this.pads.length ? 'open' : denied ? 'denied' : found.length ? 'other-mode' : 'none';
    const products = [...new Set(found.map((f) => f.product.toString(16)))].join(' ');
    if (state !== 'none' && this.logged !== `${state} ${products}`) {
      this.logged = `${state} ${products}`;
      this.log('controller extra buttons', { state, products });
    }
    this.update(state, this.held);
  }

  /** Reads what came in since the last time. A button pressed and let go in between still counts as held once. */
  tick() {
    const held = new Set<number>();
    for (const pad of [...this.pads]) {
      const seen = new Set<number>();
      let reports = 0;
      try {
        for (let i = 0; i < 128; i++) {
          const size = this.io.read(pad.fd, this.buffer);
          if (!size) break;
          const now = extraButtons(this.buffer.subarray(0, size));
          if (!now) continue;
          reports++;
          pad.last = now;
          now.forEach((b) => seen.add(b));
        }
      } catch {
        this.pads = this.pads.filter((p) => p !== pad);
        this.drop(pad);
        continue;
      }
      if (reports && !pad.spoke) {
        pad.spoke = true;
        this.log('controller extra buttons', { state: 'reporting' });
      }
      (reports ? seen : pad.last).forEach((b) => held.add(b));
    }
    this.update(this.state, [...held].sort((a, b) => a - b));
  }

  private keepAlive() {
    for (const pad of this.pads) {
      if (pad.writing) continue;
      pad.writing = true;
      this.io.write(pad.fd, KEEP_ALIVE, () => {
        pad.writing = false;
        if (pad.closed) this.close(pad);
      });
    }
  }

  /** Closes it, after a write that's still on its way (its file number could belong to another file by then). */
  private drop(pad: OpenPad) {
    pad.closed = true;
    if (!pad.writing) this.close(pad);
  }

  private close(pad: OpenPad) {
    try {
      this.io.close(pad.fd);
    } catch {
      // already gone
    }
  }

  private update(state: PadExtraState, held: number[]) {
    if (state === this.state && held.length === this.held.length && held.every((b, i) => b === this.held[i])) return;
    this.state = state;
    this.held = held;
    this.onChange(this.info());
  }
}
