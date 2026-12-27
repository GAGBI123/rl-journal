// 1.45.3: the end of a routine timer doesn't open, close or start anything over the game.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ calls: [] as string[] }));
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
}));

import { OverlayManager } from '../src/main/overlay';
import { inGame } from '../src/main/gameFocus';

beforeEach(() => {
  vi.useFakeTimers();
  fake.calls.length = 0;
});
afterEach(() => vi.useRealTimers());

describe('the overlay between two routine items', () => {
  let timer: any;
  let focused: boolean;
  let overlay: OverlayManager;
  beforeEach(() => {
    timer = { id: '1' };
    focused = false;
    overlay = new OverlayManager({ preload: '', load: () => undefined, mainWindowFocused: () => focused, gameConnected: () => true, pickerOpen: () => false, getTimer: () => timer, hint: () => '' });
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

describe('pop-ups about timers', () => {
  it('knows when a pop-up would be over the game', () => {
    expect([inGame('game', true), inGame('away', true), inGame(null, true), inGame(null, false)]).toEqual([true, false, true, false]);
  });
});
