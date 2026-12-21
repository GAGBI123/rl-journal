// The in-game map picker: a small window over the game with the maps, opened with a shortcut (F3). Unlike the timer
// overlay it takes the keyboard, so maps can be searched and picked; closing it gives the game its focus back.
import { app, BrowserWindow, screen } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { log } from './log';

const WIDTH = 420;
const HEIGHT = 600;

export interface PickerHooks {
  preload: string;
  load: (win: BrowserWindow) => void;
  icon?: string;
  /** Remembers where the user moved it. */
  positionFile: string;
  onToggle: (open: boolean) => void;
}

export class MapPicker {
  private win: BrowserWindow | null = null;
  private open = false;
  private ready = false;
  private offset: { x: number; y: number } | null = null;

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
    const reveal = () => {
      if (!this.open || win.isDestroyed()) return;
      win.setAlwaysOnTop(true, 'screen-saver');
      win.show();
      win.focus();
      win.moveTop();
      this.send('picker:shown', null);
    };
    if (this.ready) reveal();
    else win.webContents.once('did-finish-load', reveal);
    log('map picker opened');
    this.hooks.onToggle(true);
  }

  hide() {
    if (!this.open) return;
    this.open = false;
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
      alwaysOnTop: true,
      hasShadow: false,
      title: 'RL Journal maps',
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
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}
