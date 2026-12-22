// 1.28.1: the extra buttons of the GameSir Tarantula 8K on Linux, read from the controller's own USB channel.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extraButtons, findExtraPads, hasButtonChannel, PadExtraReader, type PadIo } from '../src/main/padExtra';
import { buttonLabel, cleanCombo, heldButtons, PAD_EXTRA, PadChords, padComboLabel, PadRecorder, type PadExtraInfo } from '../src/shared/pad';

const { L4, R4, C1, C2, C3, C4, T1, T2, T3, M, Share } = PAD_EXTRA;
/** A 0x12 report with nothing pressed, and these two button bytes. */
function report(b60 = 0, b61 = 0) {
  const r = Buffer.alloc(64);
  r.set([0x12, 128, 128, 128, 128, 0x0f]);
  r[58] = 0x0f;
  r[60] = b60;
  r[61] = b61;
  r[62] = 255; // the triggers, all the way down: not buttons
  r[63] = 255;
  return r;
}
const CHANNEL = Buffer.from('06f0ff0901a101850f09021500 26ff007508953f9102 85100903953f8102 85120904953f8102c0'.replace(/ /g, ''), 'hex');
const GAMEPAD = Buffer.from('05010905a10185010509190129 0f150025017501950f8102c0'.replace(/ /g, ''), 'hex');
const denied = () => Object.assign(new Error('EACCES'), { code: 'EACCES' });

/** Pretend controllers: name -> product id, descriptor, waiting reports. */
class FakeIo implements PadIo {
  devices = new Map<string, { product: string; descriptor: Buffer; reports: Buffer[]; gone?: boolean; denied?: boolean; vendor?: string }>();
  opened: string[] = [];
  closed: number[] = [];
  written: Buffer[] = [];
  pendingWrites: (() => void)[] = [];
  holdWrites = false;
  private fds = new Map<number, string>();
  list = () => [...this.devices.keys()];
  info = (name: string, file: string) => {
    const d = this.devices.get(name)!;
    return file === 'uevent' ? Buffer.from(`DRIVER=hid-generic\nHID_ID=0003:${(d.vendor ?? '3537').padStart(8, '0').toUpperCase()}:${d.product.padStart(8, '0').toUpperCase()}\nHID_NAME=x\n`) : d.descriptor;
  };
  open = (name: string) => {
    if (this.devices.get(name)!.denied) throw denied();
    const fd = 100 + this.opened.push(name);
    this.fds.set(fd, name);
    return fd;
  };
  read = (fd: number, buffer: Buffer) => {
    const d = this.devices.get(this.fds.get(fd)!);
    if (!d || d.gone) throw Object.assign(new Error('EIO'), { code: 'EIO' });
    const r = d.reports.shift();
    if (!r) return 0;
    r.copy(buffer);
    return r.length;
  };
  write = (_fd: number, data: Buffer, done: () => void) => {
    this.written.push(data);
    if (this.holdWrites) this.pendingWrites.push(done);
    else done();
  };
  close = (fd: number) => void this.closed.push(fd);
}

describe('the report', () => {
  it('gives each extra button its own number', () => {
    expect(extraButtons(report())).toEqual([]);
    expect(extraButtons(report(0x02))).toEqual([Share]);
    expect(extraButtons(report(0x08))).toEqual([L4]);
    expect(extraButtons(report(0x10))).toEqual([R4]);
    expect(extraButtons(report(0x20))).toEqual([M]);
    expect([0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40].map((b) => extraButtons(report(0, b)))).toEqual([[C1], [C2], [C3], [C4], [T1], [T2], [T3]]);
  });
  it('leaves Home to the normal gamepad, and ignores other reports', () => {
    expect(extraButtons(report(0x01))).toEqual([]);
    const reply = report(0xff, 0xff);
    reply[0] = 0x10;
    expect(extraButtons(reply)).toBeNull();
    expect(extraButtons(report(0xff, 0xff).subarray(0, 40))).toBeNull();
  });
});

describe('finding the controller', () => {
  it("needs GameSir's own channel, not only a gamepad", () => {
    expect(hasButtonChannel(CHANNEL)).toBe(true);
    expect(hasButtonChannel(GAMEPAD)).toBe(false);
    expect(hasButtonChannel(Buffer.alloc(0))).toBe(false);
  });
  it('takes the Tarantula in PC mode (both ids) and leaves other devices alone', () => {
    const io = new FakeIo();
    io.devices.set('hidraw0', { product: '103d', descriptor: GAMEPAD, reports: [] });
    io.devices.set('hidraw1', { product: '103d', descriptor: CHANNEL, reports: [] });
    io.devices.set('hidraw2', { product: '10ff', descriptor: CHANNEL, reports: [] });
    io.devices.set('hidraw3', { product: '0ce6', vendor: '054c', descriptor: CHANNEL, reports: [] });
    io.devices.set('hidraw4', { product: '1053', descriptor: CHANNEL, reports: [] });
    expect(findExtraPads(io).map((p) => p.name)).toEqual(['hidraw1', 'hidraw2']);
  });
});

describe('reading it', () => {
  let io: FakeIo;
  let got: PadExtraInfo[];
  let reader: PadExtraReader;
  const last = () => got[got.length - 1];
  beforeEach(() => {
    vi.useFakeTimers();
    io = new FakeIo();
    got = [];
    reader = new PadExtraReader((i) => got.push(i), () => undefined, io);
  });
  afterEach(() => {
    reader.stop();
    vi.useRealTimers();
  });
  const plugIn = (over = {}) => {
    const d = { product: '103d', descriptor: CHANNEL, reports: [] as Buffer[], ...over };
    io.devices.set('hidraw5', d);
    return d as typeof d & { gone?: boolean; denied?: boolean };
  };

  it('opens nothing until asked, and closes it afterwards', () => {
    const pad = plugIn();
    vi.advanceTimersByTime(5000);
    expect(io.opened).toEqual([]);
    reader.start();
    expect(last()).toEqual({ state: 'open', held: [] });
    pad.reports.push(report(0, 0x01));
    vi.advanceTimersByTime(20);
    expect(last().held).toEqual([C1]);
    reader.stop();
    expect(last()).toEqual({ state: 'off', held: [] });
    expect(io.closed).toHaveLength(1);
    vi.advanceTimersByTime(5000);
    expect(io.opened).toHaveLength(1);
  });

  it('only ever writes the keep-alive, twice a second', () => {
    plugIn();
    reader.start();
    vi.advanceTimersByTime(1000);
    expect(io.written).toHaveLength(3);
    for (const w of io.written) expect(w.equals(Buffer.concat([Buffer.from([0x0f, 0xf2]), Buffer.alloc(62)]))).toBe(true);
  });

  it('keeps a button held between reports, and sees a press that came and went in one go', () => {
    const pad = plugIn();
    reader.start();
    pad.reports.push(report(0x08));
    vi.advanceTimersByTime(20);
    vi.advanceTimersByTime(200); // nothing new: still held
    expect(last().held).toEqual([L4]);
    pad.reports.push(report());
    vi.advanceTimersByTime(20);
    expect(last().held).toEqual([]);
    pad.reports.push(report(0, 0x10), report());
    vi.advanceTimersByTime(20);
    expect(last().held).toEqual([T1]);
    vi.advanceTimersByTime(20);
    expect(last().held).toEqual([]);
  });

  it('says so when it may not read the controller, and goes on once it may', () => {
    const pad = plugIn({ denied: true });
    reader.start();
    expect(last().state).toBe('denied');
    pad.denied = false;
    vi.advanceTimersByTime(2000);
    expect(last().state).toBe('open');
  });

  it('tells the other mode apart, and finds the controller again after it switched or was unplugged', () => {
    const pad = plugIn({ product: '103c' });
    reader.start();
    expect(last().state).toBe('other-mode');
    expect(io.opened).toEqual([]);
    pad.product = '103d';
    vi.advanceTimersByTime(2000);
    expect(last().state).toBe('open');
    pad.reports.push(report(0x08));
    vi.advanceTimersByTime(20);
    pad.gone = true;
    vi.advanceTimersByTime(20);
    expect(last().held).toEqual([]); // not stuck
    io.devices.clear();
    vi.advanceTimersByTime(2000);
    expect(last().state).toBe('none');
    plugIn();
    vi.advanceTimersByTime(2000);
    expect(last().state).toBe('open');
  });

  it('closes only after a write that is still on its way', () => {
    plugIn();
    io.holdWrites = true;
    reader.start();
    vi.advanceTimersByTime(3000);
    expect(io.written).toHaveLength(1); // no pile of writes on a controller that hangs
    reader.stop();
    expect(io.closed).toEqual([]);
    io.pendingWrites.forEach((done) => done());
    expect(io.closed).toHaveLength(1);
  });
});

describe('as shortcuts', () => {
  it('have their own names with any controller style', () => {
    expect(buttonLabel(C1, 'xbox')).toBe('C1');
    expect(buttonLabel(L4, 'playstation')).toBe('L4');
    expect(padComboLabel([0, T3], 'xbox')).toBe('A + T3');
    expect(buttonLabel(30, 'other')).toBe('Button 31');
  });
  it('are kept when saved, recorded and fired, alone or with a normal button', () => {
    expect(cleanCombo([Share, L4])).toEqual([L4, Share]);
    const rec = new PadRecorder();
    expect(rec.frame(new Set())).toBeNull();
    expect(rec.frame(new Set([C1]))).toBeNull();
    expect(rec.frame(new Set([C1, 0]))).toBeNull();
    expect(rec.frame(new Set())).toEqual([0, C1]);
    const chords = new PadChords();
    chords.setCombos({ pause: [C1], finish: [T1, T2] });
    expect(chords.frame(new Set([C1]))).toEqual(['pause']);
    expect(chords.frame(new Set([C1]))).toEqual([]);
    expect(chords.frame(new Set([T1]))).toEqual([]);
    expect(chords.frame(new Set([T1, T2]))).toEqual(['finish']);
  });
  it("can't be mixed up with a button the browser reports", () => {
    const pad = { buttons: Array.from({ length: 32 }, () => ({ pressed: true, value: 1 })) };
    expect(Math.max(...heldButtons([pad]))).toBeLessThan(Math.min(...Object.values(PAD_EXTRA)));
  });
});
