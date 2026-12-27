// 1.49: the friend's version (RL Journal 1.46.0) merged in: what both changed works together.
import { readFileSync } from 'node:fs';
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
import { completeRoutineItem, createDefaultData, createRoutine, createSeason, nextRoutineItem, normalizeData, routineItemState, startRoutineOnDay } from '../src/renderer/lib/journal';
import { otherShortcuts } from '../src/renderer/components/ShortcutInput';
import pkg from '../package.json';

describe('questions on an overlay that can be closed', () => {
  let timer: any;
  let overlay: OverlayManager;
  const question: any = { id: 'q', tone: 'ask', title: 'Load the map?', accept: 'Load' };
  beforeEach(() => {
    vi.useFakeTimers();
    fake.calls.length = 0;
    timer = { id: '1' };
    overlay = new OverlayManager({ preload: '', load: () => undefined, mainWindowFocused: () => false, gameConnected: () => true, pickerOpen: () => false, getTimer: () => timer, hint: () => '' });
    overlay.update();
  });
  afterEach(() => {
    overlay.destroy();
    vi.useRealTimers();
  });

  it('closed, the shortcuts keep working the timer instead of answering a question nobody sees', () => {
    overlay.setPrompt(question);
    expect(overlay.asks()).toBe(true);
    overlay.setClosed(true);
    expect(overlay.asks()).toBe(false);
    expect(fake.calls).toEqual(['show', 'hide']);
  });

  it('a question right after a timer ended stays up', () => {
    timer = null;
    overlay.update();
    vi.advanceTimersByTime(1000);
    overlay.setPrompt(question);
    vi.advanceTimersByTime(20_000);
    expect(fake.calls).toEqual(['show']);
    overlay.setPrompt(null);
    vi.advanceTimersByTime(20_000);
    expect(fake.calls).toEqual(['show', 'hide']);
  });
});

describe('settings and routines', () => {
  it('a switched off pause stays off, and a changed close shortcut stays changed', () => {
    const d: any = createDefaultData();
    delete d.settings.timerPauseAway;
    d.settings.timerAutoPause = false;
    d.settings.overlayHotkey = 'F8';
    expect(normalizeData(d).settings).toMatchObject({ timerPauseAway: false, overlayHotkey: 'F8', timerSkipHotkey: '', mapHotkey: 'F3' });
  });

  it('no two shortcuts can be the same', () => {
    expect(otherShortcuts(createDefaultData().settings, 'mapHotkey').map((o) => o.name)).toEqual(['pause', 'done', 'skip', 'close overlay']);
  });

  it('a training ended early keeps its time and comes back at the end', () => {
    const data = createDefaultData();
    const season = createSeason(data, 30, '2026-12-01', 5);
    const day = season.days[0];
    const [a, b] = data.activities;
    const routine = createRoutine(data, 'Warm-up', [a, b].map((x, i) => ({ id: 'i' + i, activityId: x.id, minutes: 10 })) as any);
    const dr = startRoutineOnDay(day, routine)!;
    const [first, second] = dr.items;
    completeRoutineItem(day, dr.id, first.id, 4, undefined, 'timer');
    expect(routineItemState(day, first.id)).toMatchObject({ done: false, remaining: 6 });
    expect(nextRoutineItem(day, dr)?.id).toBe(second.id);
    completeRoutineItem(day, dr.id, second.id, 10, undefined, 'timer');
    expect(nextRoutineItem(day, dr)?.id).toBe(first.id);
  });

  it('the journal stays in its original folder, whatever the app is called', () => {
    const main = readFileSync('src/main/main.ts', 'utf8');
    expect(main).toContain("else app.setPath('userData', path.join(app.getPath('appData'), 'RL Journal'));");
  });

  it('updates still come from this project', () => {
    expect(pkg.build.publish[0].owner).toBe('ascneded');
    expect([pkg.productName, pkg.build.win.executableName]).toEqual(['RL Journal NewPath', 'RL Journal']);
  });
});
