// Which window is in front: Rocket League, one of ours, or something else. Used to pause the timer while
// you're out of the game. Only the front window's program is looked at (no input, nothing in the game).
// Windows: GetForegroundWindow → its process's exe. Linux: the X server's _NET_ACTIVE_WINDOW (the game runs
// under XWayland / X11 through Proton) → its WM_CLASS, its title when that's a Proton window, or its process.
// KDE Plasma on Wayland: KWin says it (kwinFocus.ts), because the X server doesn't know a game that runs as a
// native Wayland window (Proton's Wayland mode) or inside gamescope.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Where } from '../shared/awayPause';
import { onKWinWayland, watchKWin, type KWinWatcher } from './kwinFocus';

export type Foreground = 'game' | 'self' | 'other';
export interface ForegroundReader {
  (): Foreground | null;
  /** Not needed for now (no timer): stop anything that runs for it. The next read starts it again. */
  rest?: () => void;
  /** The program in front at the last read, for the log (Windows). */
  program?: () => string;
}
type Log = (...args: unknown[]) => void;

/** Is the user playing right now? When that can't be told (null): whenever the game runs. */
export const inGame = (where: Where | null, gameRunning: boolean) => (where === null ? gameRunning : where === 'game');

const GAME_EXE = /^rocketleague\.exe$/i;
const GAME_CLASS = /rocketleague|steam_app_252950/i;
/** What Proton calls a game started outside Steam (Heroic, Lutris): "steam_app_default", "steam_app_0", … */
const PROTON_CLASS = /steam_app_|steam_proton|\.exe\b|\bwine\b/i;

/**
 * Linux: is the front window Rocket League, going by its WM_CLASS and, for a Proton window whose class doesn't say
 * which game it is, its title ("Rocket League (64-bit, DX11, Cooked)")? Null = its process has to tell.
 */
export function isGameWindow(wmClass: string, title: () => string): true | null {
  if (GAME_CLASS.test(wmClass)) return true;
  return PROTON_CLASS.test(wmClass) && /^\s*rocket\s?league\b/i.test(title()) ? true : null;
}

/** `dir` = a folder of the app's own (for the script KWin gets). */
export function createForegroundReader(log: Log, dir: string): ForegroundReader | null {
  // Tests: the answer comes from a file ("game", "self" or "other").
  const fake = process.env.RLJ_FAKE_FOREGROUND;
  if (fake) {
    return () => {
      try {
        const v = readFileSync(fake, 'utf8').trim();
        return v === 'game' || v === 'self' || v === 'other' ? v : null;
      } catch {
        return null;
      }
    };
  }
  try {
    if (process.platform === 'win32') return windowsReader();
  } catch (err) {
    log('game focus unavailable', String((err as Error)?.message ?? err));
  }
  return process.platform === 'linux' ? linuxReader(log, dir) : null;
}

function linuxReader(log: Log, dir: string): ForegroundReader | null {
  let x11: ForegroundReader | null = null;
  try {
    x11 = x11Reader();
  } catch (err) {
    log('game focus: no X server', String((err as Error)?.message ?? err));
  }
  if (!onKWinWayland(process.env)) return x11;

  let kwin: KWinWatcher | null = null;
  let failed = false;
  const reader: ForegroundReader = () => {
    if (!kwin && !failed) {
      try {
        kwin = watchKWin(path.join(dir, 'kwin-focus.js'));
        log('game focus: asking KWin');
      } catch (err) {
        failed = true;
        log('game focus: KWin unavailable', String((err as Error)?.message ?? err));
      }
    }
    const front = kwin?.read();
    if (!front) return x11?.() ?? null;
    if (front.kind === 'other' && front.pid && isGameProcess(front.pid)) return 'game';
    return front.kind;
  };
  reader.rest = () => {
    kwin?.close();
    kwin = null;
    failed = false;
  };
  return reader;
}

/** Linux: is this process Rocket League? (Not known when its launcher is a Flatpak: it has its own process numbers.) */
function isGameProcess(pid: number) {
  try {
    return /rocketleague\.exe/i.test(readFileSync(`/proc/${pid}/cmdline`, 'latin1'));
  } catch {
    return false;
  }
}

function windowsReader(): ForegroundReader {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const GetForegroundWindow = user32.func('void* __stdcall GetForegroundWindow()');
  const GetWindowThreadProcessId = user32.func('uint32 __stdcall GetWindowThreadProcessId(void* hWnd, _Out_ uint32* pid)');
  const OpenProcess = kernel32.func('void* __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)');
  const QueryFullProcessImageNameW = kernel32.func('bool __stdcall QueryFullProcessImageNameW(void* h, uint32 flags, _Out_ uint16* buf, _Inout_ uint32* size)');
  const CloseHandle = kernel32.func('bool __stdcall CloseHandle(void* h)');
  const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

  const exeOf = (pid: number) => {
    const h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (!h) return '';
    try {
      const buf = Buffer.alloc(2 * 1024);
      const size = [1024];
      return QueryFullProcessImageNameW(h, 0, buf, size) ? path.win32.basename(buf.toString('utf16le', 0, size[0] * 2)) : '';
    } finally {
      CloseHandle(h);
    }
  };
  // The same program stays in front most of the time: remember its name for a few seconds.
  let last = { pid: 0, exe: '', at: 0 };
  let program = '';
  const reader: ForegroundReader = () => {
    program = '';
    const hwnd = GetForegroundWindow();
    if (!hwnd) return 'other';
    const out = [0];
    GetWindowThreadProcessId(hwnd, out);
    const pid = out[0];
    if (!pid) return 'other';
    if (pid === process.pid) return 'self';
    const now = Date.now();
    if (pid !== last.pid || now - last.at > 10_000) last = { pid, exe: exeOf(pid), at: now };
    program = last.exe;
    return GAME_EXE.test(last.exe) ? 'game' : 'other';
  };
  reader.program = () => program;
  return reader;
}

function x11Reader(): ForegroundReader | null {
  if (!process.env.DISPLAY) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi');
  const xcb = koffi.load('libxcb.so.1');
  const Cookie = koffi.struct('rlj_xcb_cookie_t', { sequence: 'uint32' });
  const ScreenIterator = koffi.struct('rlj_xcb_screen_iterator_t', { data: 'void*', rem: 'int', index: 'int' });
  const xcb_connect = xcb.func('void* xcb_connect(const char* display, _Out_ int* screen)');
  const xcb_connection_has_error = xcb.func('int xcb_connection_has_error(void* c)');
  const xcb_get_setup = xcb.func('void* xcb_get_setup(void* c)');
  const xcb_setup_roots_iterator = xcb.func('xcb_setup_roots_iterator', ScreenIterator, ['void*']);
  const xcb_intern_atom = xcb.func('xcb_intern_atom', Cookie, ['void*', 'uint8', 'uint16', 'const char*']);
  const xcb_intern_atom_reply = xcb.func('xcb_intern_atom_reply', 'void*', ['void*', Cookie, koffi.out(koffi.pointer('void*'))]);
  const xcb_get_property = xcb.func('xcb_get_property', Cookie, ['void*', 'uint8', 'uint32', 'uint32', 'uint32', 'uint32', 'uint32']);
  const xcb_get_property_reply = xcb.func('xcb_get_property_reply', 'void*', ['void*', Cookie, koffi.out(koffi.pointer('void*'))]);
  const xcb_get_property_value = xcb.func('void* xcb_get_property_value(void* r)');
  const xcb_get_property_value_length = xcb.func('int xcb_get_property_value_length(void* r)');
  // Replies are malloc'ed by libxcb. Electron replaces malloc / free for the whole process (Chromium's allocator), so
  // they must be freed through that one: koffi.free calls free from koffi's own code, which resolves to it. (Calling
  // libc.so.6's free directly crashed the app.)
  const free = (p: unknown) => koffi.free(p);

  const conn = xcb_connect(null, [0]);
  if (!conn || xcb_connection_has_error(conn)) throw new Error('no X server');
  const root: number = koffi.decode(xcb_setup_roots_iterator(xcb_get_setup(conn)).data, 'uint32');

  const atom = (name: string): number => {
    const err = [null];
    const reply = xcb_intern_atom_reply(conn, xcb_intern_atom(conn, 0, name.length, name), err);
    if (err[0]) free(err[0]);
    if (!reply) return 0;
    // xcb_intern_atom_reply_t: response_type, pad0 (uint8), sequence (uint16), length (uint32), atom (uint32)
    const a: number = koffi.decode(reply, 8, 'uint32');
    free(reply);
    return a;
  };
  const ACTIVE = atom('_NET_ACTIVE_WINDOW');
  const CLIENTS = atom('_NET_CLIENT_LIST');
  const PID = atom('_NET_WM_PID');
  const WM_NAME = 39;
  const WM_CLASS = 67;
  if (!ACTIVE) throw new Error('no _NET_ACTIVE_WINDOW');

  const property = (window: number, prop: number, longs: number): Buffer | null => {
    const err = [null];
    const reply = xcb_get_property_reply(conn, xcb_get_property(conn, 0, window, prop, 0, 0, longs), err);
    if (err[0]) free(err[0]);
    if (!reply) return null;
    try {
      const len = xcb_get_property_value_length(reply);
      return len > 0 ? Buffer.from(koffi.decode(xcb_get_property_value(reply), 'uint8', len) as number[]) : Buffer.alloc(0);
    } finally {
      free(reply);
    }
  };
  const kindOf = (win: number): Foreground => {
    const cls = property(win, WM_CLASS, 64)?.toString('latin1') ?? '';
    if (isGameWindow(cls, () => property(win, WM_NAME, 64)?.toString('latin1') ?? '')) return 'game';
    const pidProp = PID ? property(win, PID, 1) : null;
    const pid = pidProp && pidProp.length >= 4 ? pidProp.readUInt32LE(0) : 0;
    if (pid === process.pid) return 'self';
    return pid && isGameProcess(pid) ? 'game' : 'other';
  };
  const hasGameWindow = () => {
    const list = CLIENTS ? property(root, CLIENTS, 256) : null;
    for (let i = 0; list && i + 4 <= list.length; i += 4) if (kindOf(list.readUInt32LE(i)) === 'game') return true;
    return false;
  };

  // On a Wayland desktop the game can be a window the X server doesn't have. Until it was seen here, anything else in
  // front says nothing about the game (null), so a timer doesn't wait for a game that is never "in front".
  const wayland = process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY;
  let known = !wayland;
  return () => {
    if (xcb_connection_has_error(conn)) return null;
    const active = property(root, ACTIVE, 1);
    if (!active) return null;
    const win = active.length >= 4 ? active.readUInt32LE(0) : 0;
    // None: a native Wayland window (or nothing) is in front.
    const front = win ? kindOf(win) : 'other';
    if (front === 'game') known = true;
    if (!known) known = hasGameWindow();
    return known ? front : null;
  };
}
