// 1.48: closing the in-game timer overlay (x, shortcut or the app) and bringing it back.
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
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';

describe('closing the overlay', () => {
  let timer: any;
  let overlay: OverlayManager;
  let told: boolean[];
  beforeEach(() => {
    vi.useFakeTimers();
    fake.calls.length = 0;
    told = [];
    timer = { id: '1' };
    overlay = new OverlayManager({ preload: '', load: () => undefined, mainWindowFocused: () => false, gameConnected: () => true, pickerOpen: () => false, getTimer: () => timer, hint: () => '', onClosed: (c) => told.push(c) });
    overlay.update();
  });
  afterEach(() => {
    overlay.destroy();
    vi.useRealTimers();
  });

  it('hides it and leaves the timer alone; it can come back', () => {
    overlay.setClosed(true);
    overlay.setClosed(true); // one press can arrive twice
    overlay.update();
    expect(fake.calls).toEqual(['show', 'hide']);
    expect(timer).toEqual({ id: '1' });
    overlay.setClosed(false);
    expect(fake.calls).toEqual(['show', 'hide', 'show']);
    expect(told).toEqual([true, false]);
  });

  it('stays closed for the next items of a routine', () => {
    overlay.setClosed(true);
    timer = null;
    overlay.update();
    vi.advanceTimersByTime(300);
    timer = { id: '2' };
    overlay.update();
    vi.advanceTimersByTime(60_000);
    expect(overlay.isClosed()).toBe(true);
    expect(fake.calls).toEqual(['show', 'hide']);
  });

  it('shows again for a timer started later', () => {
    overlay.setClosed(true);
    timer = null;
    overlay.update();
    vi.advanceTimersByTime(4000);
    expect(overlay.isClosed()).toBe(false);
    timer = { id: '2' };
    overlay.update();
    expect(fake.calls).toEqual(['show', 'hide', 'show']);
  });

  it('has nothing to close without a timer', () => {
    timer = null;
    overlay.setClosed(true);
    expect(overlay.isClosed()).toBe(false);
  });

  it('older journals get the shortcut; one turned off stays off', () => {
    const old: any = createDefaultData();
    delete old.settings.overlayHotkey;
    expect(normalizeData(old).settings.overlayHotkey).toBe('Control+Alt+H');
    old.settings.overlayHotkey = '';
    expect(normalizeData(old).settings.overlayHotkey).toBe('');
  });
});
