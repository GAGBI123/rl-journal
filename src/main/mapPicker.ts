// The in-game map picker: a small window over the game with the maps, opened with a shortcut (F3). Unlike the timer
// overlay it takes the keyboard, so maps can be searched and picked; closing it gives the game its focus back.
//
// On Linux (X11 / XWayland) it never takes the focus: a fullscreen game that loses it leaves the screen. There it's
// an override-redirect window (drawn above fullscreen, ignored by the window manager) and, while it's open, the
// keys it needs are grabbed as shortcuts, so the game keeps the focus. Like the Linux RL Map Loader did.
import { app, BrowserWindow, globalShortcut, screen } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { log } from './log';
import type { PickerKey } from '../shared/maps';

const WIDTH = 420;
const HEIGHT = 600;

/** The keys the picker takes while it's open without the focus (Linux). */
const GRAB_KEYS = [
  'Escape', 'Up', 'Down', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', 'Backspace', 'Space',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split(''),
];


export interface PickerHooks {
  preload: string;
  load: (win: BrowserWindow) => void;
  icon?: string;
  /** Remembers where the user moved it. */
  positionFile: string;
  onToggle: (open: boolean) => void;
  /** Open without taking the focus, with the keys grabbed (Linux on X11). */
  keepGameFocus?: boolean;
  log?: (...args: unknown[]) => void;
}

export class MapPicker {
  private win: BrowserWindow | null = null;
  private open = false;
  private ready = false;
  private offset: { x: number; y: number } | null = null;
  private grabbed: string[] = [];
  private dragFrom: { cursor: { x: number; y: number }; win: number[] } | null = null;

  constructor(private hooks: PickerHooks) {
    try {
      const p = JSON.parse(readFileSync(hooks.positionFile, 'utf8'));
      if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) this.offset = { x: p.x, y: p.y };
    } catch {
      /* never moved */
    }
  }

  isOpen() {
    return this.open;
  }

  send(channel: string, payload: unknown) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  toggle() {
    if (this.open) this.hide();
    else this.show();
  }

  private show() {
    const win = this.ensure();
    this.open = true;
    this.place(win);
    const keep = !!this.hooks.keepGameFocus;
    const reveal = () => {
      if (!this.open || win.isDestroyed()) return;
      win.setAlwaysOnTop(true, 'screen-saver');
      if (keep) {
        win.showInactive();
        this.grabKeys();
      } else {
        win.show();
        win.focus();
      }
      win.moveTop();
      this.send('picker:shown', { keepGameFocus: keep });
    };
    if (this.ready) reveal();
    else win.webContents.once('did-finish-load', reveal);
    log('map picker opened');
    this.hooks.onToggle(true);
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.releaseKeys();
    this.dragFrom = null;
    log('map picker closed');
    if (this.win && !this.win.isDestroyed()) {
      this.remember(this.win);
      // Hiding the active window hands the focus to the one below it: the game.
      this.win.hide();
    }
    this.hooks.onToggle(false);
  }

  private ensure() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.ready = false;
    const win = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // Override-redirect on X11: never focused, never moved or stacked by the window manager.
      focusable: !this.hooks.keepGameFocus,
      alwaysOnTop: true,
      hasShadow: false,
      title: 'RL Journal NewPath maps',
      icon: this.hooks.icon,
      backgroundColor: '#00000000',
      webPreferences: { preload: this.hooks.preload, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.once('did-finish-load', () => (this.ready = true));
    // Clicking back into the game closes it, like the picker of the separate map loader.
    win.on('blur', () => this.hide());
    win.on('closed', () => {
      if (this.win !== win) return;
      this.win = null;
      if (this.open) {
        this.open = false;
        this.hooks.onToggle(false);
      }
    });
    this.hooks.load(win);
    this.win = win;
    return win;
  }

  private grabKeys() {
    for (const key of GRAB_KEYS) {
      if (this.grabbed.includes(key) || globalShortcut.isRegistered(key)) continue;
      try {
        if (globalShortcut.register(key, () => this.key(key))) this.grabbed.push(key);
      } catch {
        /* not a key this system knows */
      }
    }
    if (this.grabbed.length < GRAB_KEYS.length) this.hooks.log?.('map picker: some keys are taken', GRAB_KEYS.length - this.grabbed.length);
  }

  private releaseKeys() {
    for (const key of this.grabbed) globalShortcut.unregister(key);
    this.grabbed = [];
  }

  private key(key: string) {
    if (!this.open) return;
    if (key === 'Escape') return this.hide();
    const k: PickerKey =
      key === 'Space' ? { text: ' ' } : key.length === 1 ? { text: key.toLowerCase() } : (key as Exclude<PickerKey, { text: string }>);
    this.send('picker:key', k);
  }

  /** Moving it by its header, by hand: window managers don't move override-redirect windows. */
  drag(phase: 'start' | 'move' | 'end') {
    const win = this.win;
    if (!win || win.isDestroyed() || !this.open) return;
    if (phase === 'start') this.dragFrom = { cursor: screen.getCursorScreenPoint(), win: win.getPosition() };
    else if (phase === 'move' && this.dragFrom) {
      const c = screen.getCursorScreenPoint();
      const [x, y] = this.dragFrom.win;
      win.setPosition(x + c.x - this.dragFrom.cursor.x, y + c.y - this.dragFrom.cursor.y);
    } else if (phase === 'end' && this.dragFrom) {
      this.dragFrom = null;
      this.remember(win);
    }
  }

  /** On the screen the mouse is on: while playing, that's the game's. */
  private place(win: BrowserWindow) {
    const { bounds } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const o = this.offset ?? { x: 40, y: Math.round((bounds.height - HEIGHT) / 2) };
    win.setBounds({
      x: bounds.x + Math.max(0, Math.min(bounds.width - WIDTH, o.x)),
      y: bounds.y + Math.max(0, Math.min(bounds.height - HEIGHT, o.y)),
      width: WIDTH,
      height: HEIGHT,
    });
  }

  private remember(win: BrowserWindow) {
    const b = win.getBounds();
    const { bounds } = screen.getDisplayMatching(b);
    const next = { x: b.x - bounds.x, y: b.y - bounds.y };
    if (this.offset && next.x === this.offset.x && next.y === this.offset.y) return;
    this.offset = next;
    try {
      if (app.isReady()) writeFileSync(this.hooks.positionFile, JSON.stringify(next));
    } catch {
      /* not important */
    }
  }

  destroy() {
    this.open = false;
    this.releaseKeys();
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}
