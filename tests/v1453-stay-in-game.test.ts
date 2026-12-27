// 1.45.3: the end of a routine timer doesn't open, close or start anything over the game.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ calls: [] as string[], children: [] as any[] }));
vi.mock('../src/main/log', () => ({ log: () => undefined }));
vi.mock('electron', () => ({
  screen: { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) },
  BrowserWindow: class {
    visible = false;
    webContents = { send: () => undefined, once: () => undefined, on: () => undefined, setWindowOpenHandler: () => undefined };
    on() {}
    setAlwaysOnTop() {}
    setVisibleOnAllWorkspaces() {}
    setResizable() {}
    setBounds() {}
    getSize() {
      return [372, 92];
    }
    isDestroyed() {
      return false;
    }
    isVisible() {
      return this.visible;
    }
    showInactive() {
      this.visible = true;
      fake.calls.push('show');
    }
    hide() {
      this.visible = false;
      fake.calls.push('hide');
    }
    destroy() {}
    moveTop() {}
  },
}));
vi.mock('node:child_process', async (real) => ({
  ...(await real<typeof import('node:child_process')>()),
  execFile: (_f: string, _a: string[], _o: unknown, cb: (e: null, out: string) => void) => cb(null, '"RocketLeague.exe"'),
  spawn: () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), killed: false, kill: () => void (child.killed = true) });
    fake.children.push(child);
    return child;
  },
}));

import { OverlayManager } from '../src/main/overlay';
import { focusScript, GameFocusWatcher, inGame, parseFocus } from '../src/main/gameFocus';

beforeEach(() => {
  vi.useFakeTimers();
  fake.calls.length = 0;
  fake.children.length = 0;
});
afterEach(() => vi.useRealTimers());

describe('the overlay between two routine items', () => {
  let timer: any;
  let focused: boolean;
  let overlay: OverlayManager;
  beforeEach(() => {
    timer = { id: '1' };
    focused = false;
    overlay = new OverlayManager({ preload: '', load: () => undefined, mainWindowFocused: () => focused, gameConnected: () => true, getTimer: () => timer, hint: () => '' });
    overlay.update();
  });
  afterEach(() => overlay.destroy());

  it('stays the same window, not hidden and shown again', () => {
    timer = null;
    overlay.update();
    vi.advanceTimersByTime(200);
    timer = { id: '2' };
    overlay.update();
    vi.advanceTimersByTime(10_000);
    expect(fake.calls).toEqual(['show']);
  });

  it('still goes away when no timer follows', () => {
    timer = null;
    overlay.update();
    overlay.update();
    vi.advanceTimersByTime(10_000);
    expect(fake.calls).toEqual(['show', 'hide']);
  });

  it('goes away at once in the app and when it is turned off', () => {
    focused = true;
    overlay.update();
    expect(fake.calls).toEqual(['show', 'hide']);
    focused = false;
    overlay.update();
    overlay.configure(false, 'top-center');
    expect(fake.calls).toEqual(['show', 'hide', 'show', 'hide']);
  });
});

describe('watching the game window', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  beforeEach(() => Object.defineProperty(process, 'platform', { ...platform, value: 'win32' }));
  afterEach(() => Object.defineProperty(process, 'platform', platform));

  it('goes on with the same watcher from one item to the next', () => {
    const seen: unknown[] = [];
    const w = new GameFocusWatcher((f, by) => seen.push(by ? [f, by] : f));
    w.set(true);
    fake.children[0].stdout.emit('data', 'front\r\n');
    w.set(false, true);
    vi.advanceTimersByTime(500);
    w.set(true);
    vi.advanceTimersByTime(60_000);
    expect(fake.children).toHaveLength(1);
    expect(fake.children[0].killed).toBe(false);
    fake.children[0].stdout.emit('data', 'away chrome\r\naway notepad\r\n');
    expect(seen).toEqual(['front', ['away', 'chrome']]);
    w.set(false, true);
    vi.advanceTimersByTime(60_000);
    expect(fake.children[0].killed).toBe(true);
    expect(w.current).toBeNull();
  });

  it('stops at once when auto-pause is turned off or the app closes', () => {
    const w = new GameFocusWatcher(() => undefined);
    w.set(true);
    w.set(false, true);
    w.set(false);
    expect(fake.children[0].killed).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(fake.children).toHaveLength(1);
  });

  it('reads the lines of the loop', () => {
    expect(parseFocus('front\r')).toEqual({ focus: 'front' });
    expect(parseFocus('away RL Journal')).toEqual({ focus: 'away', by: 'RL Journal' });
    expect(parseFocus('away ')).toEqual({ focus: 'away' });
    expect(parseFocus('hello')).toBeNull();
    expect(focusScript(1)).toContain("'away ' + (Get-Process -Id $p).Name");
  });

  it('knows when a pop-up would be over the game', () => {
    expect([inGame('front', true), inGame('away', true), inGame('closed', false), inGame(null, true), inGame(null, false)]).toEqual([true, false, false, true, false]);
  });
});
