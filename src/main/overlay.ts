// Small always-on-top overlay shown over Rocket League: the running timer and, below it, a prompt (a map
// being loaded, a question like "track this Free Play?").
// Shown only when: the overlay is enabled, there is something to show, Rocket League is running and the
// RL Journal NewPath window itself is not the active window. It never takes focus away from the game.
import { BrowserWindow, screen } from 'electron';
import { execFile } from 'node:child_process';
import { clampOverlayScale, type OverlayPosition } from '../shared/model';
import type { OverlayPrompt } from '../shared/prompt';
import type { TimerState } from '../shared/timer';
import { log } from './log';

const WIDTH = 400;
const HEIGHT = 92;
/** How long the (then empty) overlay stays up without a timer: a routine's next item follows right away. */
const LINGER = 3000;
const PROMPT_HEIGHT = 84;

export interface OverlayHooks {
  preload: string;
  load: (win: BrowserWindow) => void;
  icon?: string;
  mainWindowFocused: () => boolean;
  /** True when the Stats API connection reports the game (cheap, no polling needed). */
  gameConnected: () => boolean;
  getTimer: () => TimerState | null;
  /** 1.48: the user closed the overlay, or it's back. */
  onClosed?: (closed: boolean) => void;
  /** The map picker covers the prompts (it says the same itself). */
  pickerOpen: () => boolean;
  /** e.g. "Ctrl + Alt + P to pause" */
  hint: () => string;
}

/** Is RocketLeague.exe running? (also under Proton / Wine on Linux) */
export function rocketLeagueRunning(): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile('tasklist', ['/FI', 'IMAGENAME eq RocketLeague.exe', '/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 4000 }, (err, out) =>
        resolve(!err && /RocketLeague\.exe/i.test(String(out))),
      );
    } else {
      execFile('ps', ['-eo', 'args'], { timeout: 4000 }, (err, out) => resolve(!err && /RocketLeague(\.exe)?\b/i.test(String(out))));
    }
  });
}

export class OverlayManager {
  private win: BrowserWindow | null = null;
  private enabled = true;
  private position: OverlayPosition = 'top-center';
  /** Size in % of the normal size. */
  private size = 100;
  private rlRunning = false;
  private poll: NodeJS.Timeout | null = null;
  private lastState = '';
  private hideSoon: NodeJS.Timeout | null = null;
  /** 1.48: closed by the user (x, shortcut or the app). The timer goes on; the next routine items stay hidden too. */
  private closed = false;
  private reopenSoon: NodeJS.Timeout | null = null;
  private prompt: OverlayPrompt | null = null;
  private skippable = false;
  private shape = '';

  constructor(private hooks: OverlayHooks) {}

  configure(enabled: boolean, position: OverlayPosition, scalePct = 100) {
    const size = clampOverlayScale(scalePct);
    const resized = size !== this.size;
    const moved = position !== this.position || resized;
    this.enabled = enabled;
    this.position = position;
    this.size = size;
    if (resized && size > 0) this.sendScale();
    if (moved && size > 0 && this.win && !this.win.isDestroyed()) this.place();
    this.update();
  }

  isClosed() {
    return this.closed;
  }

  /** Close the overlay (the timer keeps going) or bring it back. */
  setClosed(closed: boolean) {
    if (closed === this.closed || (closed && !this.hooks.getTimer())) return;
    this.closed = closed;
    this.hooks.onClosed?.(closed);
    this.update();
  }

  gameRunning() {
    return this.rlRunning || this.hooks.gameConnected();
  }

  setPrompt(prompt: OverlayPrompt | null) {
    this.prompt = prompt;
    this.update();
  }

  isSkippable() {
    return this.skippable;
  }

  /** Whether the timer's routine item can be skipped (the app works it out from the routine). */
  setSkippable(on: boolean) {
    if (this.skippable === on) return;
    this.skippable = on;
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('overlay:skippable', on);
  }

  getPrompt() {
    return this.prompt;
  }

  /** It asks something the user can see there (closed, it asks nothing: the app's top bar still does). */
  asks() {
    return !!this.prompt?.accept && !this.closed;
  }

  /** Re-evaluate whether the overlay should be visible. Call on any relevant change. */
  update() {
    const timer = this.hooks.getTimer();
    const prompt = this.hooks.pickerOpen() ? null : this.prompt;
    // 0% size: nothing to show.
    const wanted = this.enabled && this.size > 0 && (!!timer || !!prompt);
    if (wanted && !this.poll) {
      void this.checkGame();
      this.poll = setInterval(() => void this.checkGame(), 4000);
    } else if (!wanted && this.poll) {
      clearInterval(this.poll);
      this.poll = null;
    }
    // Closed counts until there has been no timer for a moment, so not only for this item of a routine.
    if (timer && this.reopenSoon) {
      clearTimeout(this.reopenSoon);
      this.reopenSoon = null;
    } else if (!timer && this.closed) {
      this.reopenSoon ??= setTimeout(() => {
        this.reopenSoon = null;
        this.setClosed(false);
      }, LINGER);
    }
    const game = this.gameRunning();
    const focused = this.hooks.mainWindowFocused();
    const show = wanted && !this.closed && game && !focused;
    // One main.log line per change, to see why the overlay did or didn't show.
    const state = !wanted ? (!this.enabled ? 'turned off' : this.size <= 0 ? 'size 0%' : 'nothing to show') : this.closed ? 'closed by the user' : show ? 'shown' : !game ? 'waiting for Rocket League' : 'RL Journal NewPath is focused';
    if (state !== this.lastState) {
      if (this.lastState || state !== 'nothing to show') log('overlay', state);
      this.lastState = state;
    }
    const linger = !timer && !prompt && !this.closed && this.enabled && this.size > 0 && game && !focused;
    if (!linger && this.hideSoon) {
      clearTimeout(this.hideSoon);
      this.hideSoon = null;
    }
    if (show) {
      const w = this.ensure();
      w.webContents.send('timer:state', timer);
      w.webContents.send('overlay:prompt', prompt);
      const shape = `${!!timer}|${!!prompt}`;
      if (w.isVisible() && shape !== this.shape) this.place();
      this.shape = shape;
      if (!w.isVisible()) {
        this.place();
        w.showInactive();
        w.setAlwaysOnTop(true, 'screen-saver');
      }
    } else if (linger && this.win?.isVisible()) {
      // 1.45.3: hiding and showing a window over the game between two routine items could take the user out of it.
      this.hideSoon ??= setTimeout(() => {
        this.hideSoon = null;
        if (this.win && !this.win.isDestroyed()) this.win.hide();
      }, LINGER);
    } else if (this.win?.isVisible()) {
      this.win.hide();
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('timer:state', timer);
      this.win.webContents.send('overlay:prompt', prompt);
      this.win.webContents.send('overlay:hint', this.hooks.hint());
    }
  }

  /** Show on the overlay that a press (shortcut or click) was received. */
  flash(action: string) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('overlay:flash', action);
  }

  private async checkGame() {
    const running = await rocketLeagueRunning();
    if (running !== this.rlRunning) {
      this.rlRunning = running;
      this.update();
    }
    // X11: the overlay isn't managed by the window manager, so put it back on top if the game raised itself.
    if (process.platform === 'linux' && this.win && !this.win.isDestroyed() && this.win.isVisible()) this.win.moveTop();
  }

  private ensure() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: this.width(),
      height: this.height(),
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      hasShadow: false,
      title: 'RL Journal NewPath timer',
      icon: this.hooks.icon,
      backgroundColor: '#00000000',
      webPreferences: { preload: this.hooks.preload, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.once('did-finish-load', () => {
      win.webContents.send('timer:state', this.hooks.getTimer());
      win.webContents.send('overlay:prompt', this.hooks.pickerOpen() ? null : this.prompt);
      win.webContents.send('overlay:hint', this.hooks.hint());
      win.webContents.send('overlay:skippable', this.skippable);
      this.sendScale();
    });
    win.on('closed', () => {
      if (this.win === win) this.win = null;
    });
    this.hooks.load(win);
    this.win = win;
    return win;
  }

  private width() {
    return Math.round(WIDTH * (this.size / 100));
  }

  /** Only as tall as what it shows (timer, question or both): the window takes the clicks of everything it covers. */
  private height() {
    const prompt = this.prompt && !this.hooks.pickerOpen() ? PROMPT_HEIGHT : 0;
    const height = (this.hooks.getTimer() ? HEIGHT : 0) + prompt || HEIGHT;
    return Math.round(height * (this.size / 100));
  }

  /** The overlay page zooms itself to fill the (bigger or smaller) window. */
  private sendScale() {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('overlay:scale', this.size / 100);
  }

  private place() {
    if (!this.win || this.win.isDestroyed()) return;
    const w = this.width();
    const h = this.height();
    // Rocket League normally runs on the main display.
    const { bounds } = screen.getPrimaryDisplay();
    const x = this.position === 'top-left' ? bounds.x + 16 : this.position === 'top-right' ? bounds.x + bounds.width - w - 16 : bounds.x + Math.round((bounds.width - w) / 2);
    const [cw, ch] = this.win.getSize();
    // Some systems ignore a new size on a window that can't be resized, so allow it for a moment.
    const resize = cw !== w || ch !== h;
    if (resize) this.win.setResizable(true);
    this.win.setBounds({ x, y: bounds.y + 10, width: w, height: h });
    if (resize) this.win.setResizable(false);
  }

  destroy() {
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    if (this.hideSoon) clearTimeout(this.hideSoon);
    this.hideSoon = null;
    if (this.reopenSoon) clearTimeout(this.reopenSoon);
    this.reopenSoon = null;
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}
