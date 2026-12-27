import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, net, Notification, safeStorage, shell, Tray } from 'electron';
import { promises as fs, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getDataFolder, loadData, saveData } from './storage';
import { LiveGameClient } from './liveGame';
import { getStatsApiStatus, setupStatsApi } from './statsApiConfig';
import { Updater } from './updater';
import { integrateAppImage, onWayland, relaunchUnderXWayland, setLinuxAutostart } from './linux';
import { log } from './log';
import { scheduleRelaunchAfterWindowsUpdate } from './relaunch';
import type { LiveMatchResult, MainSettings } from '../shared/model';
import { isAddTime, isCount, isEnded, isReady, type TimerAction, type TimerCompletion, type TimerSource } from '../shared/timer';
import { TimerService } from './timer';
import { OverlayManager } from './overlay';
import { GameFocusWatcher, inGame } from './gameFocus';
import { browserSignIn, Leaderboard, type LbFile } from './leaderboard';
import { LEADERBOARD, leaderboardOn } from '../shared/leaderboard';
import { playlistInfo } from '../shared/playlists';
import { validSeasons } from '../shared/rlSeasons';
import { clearCustomIcon, customIconDataUrl, hasCustomIcon, iconImage, iconPath, setCustomIcon, syncShortcutIcons } from './appIcon';

const isDev = !!process.env.VITE_DEV_SERVER_URL;
const isWin = process.platform === 'win32';
const smokeTest = !!process.env.RLJ_SMOKE_TEST;
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let closeToTray = true;
let rendererReady = false;
const pendingMatches: LiveMatchResult[] = [];
const pendingTimerCompletions: TimerCompletion[] = [];
let lastQuiet: boolean | null = null;

// Lets tests and dev runs use a separate profile instead of the real journal.
if (process.env.RLJ_USER_DATA) app.setPath('userData', process.env.RLJ_USER_DATA);
// The app was renamed to RL Journal NewPath; keep the journal in the original 'RL Journal' folder.
else app.setPath('userData', path.join(app.getPath('appData'), 'RL Journal'));

if (isWin) app.setAppUserModelId('com.rljournal.app');
// Native Wayland (RLJ_WAYLAND=1): global shortcuts go through the desktop's shortcut portal. Under XWayland
// (the default on Wayland desktops, see relaunchUnderXWayland) they are X11 key grabs, which get the keys while
// the game (Proton = XWayland too) has focus.
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');

log('start', app.getVersion(), process.platform, process.argv.slice(1).join(' '));
// Linux: the overlay can't stay above the game on native Wayland, so run under XWayland (see linux.ts).
const xwaylandRelaunch = relaunchUnderXWayland();
if (process.platform === 'linux') {
  const ozone = app.commandLine.getSwitchValue('ozone-platform') || (onWayland() ? 'wayland' : 'x11');
  log('display', { session: process.env.XDG_SESSION_TYPE || '?', ozone, xwayland: !!process.env.DISPLAY, restarting: xwaylandRelaunch || undefined });
}
if (xwaylandRelaunch) {
  app.exit(0);
} else if (!app.requestSingleInstanceLock()) {
  log('another instance is running; handing over and quitting');
  app.quit();
}

/** Written right before an update restarts the app, so it comes back the way it was (hidden / in the background). */
const relaunchFlag = () => path.join(app.getPath('userData'), '.update-relaunch');
type StartMode = 'show' | 'hidden' | 'inactive' | 'minimized';
function takeRelaunchMode(): Exclude<StartMode, 'show'> | null {
  try {
    const mode = readFileSync(relaunchFlag(), 'utf8').trim();
    unlinkSync(relaunchFlag());
    return mode === 'hidden' || mode === 'inactive' || mode === 'minimized' ? mode : null;
  } catch {
    return null;
  }
}

function send(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

const live = new LiveGameClient({
  onStatus: (s) => {
    send('live:status', s);
    overlay.update();
  },
  onPlayers: (p) => send('live:players', p),
  onMatch: (m) => {
    // What the game reported (no names), to see later why a game was or wasn't logged.
    log('match finished', {
      playlist: m.playlistId,
      online: !!m.guid,
      score: m.teams.map((t) => t.score).join('-'),
      winner: m.winnerTeamNum,
      leftEarly: m.leftEarly || undefined,
      overtime: m.overtime || undefined,
      notStarted: m.notStarted || undefined,
      spectated: m.spectated || undefined,
      players: m.players.length,
      local: !!m.localPlayer,
    });
    if (rendererReady) send('live:match', m);
    else pendingMatches.push(m);
  },
});

// Pause / resume hotkey: registered only while a timer exists, so it works in game (where the
// game captures the mouse and clicks can't reach the overlay) without blocking the keys otherwise.
let timerHotkey = 'Control+Alt+P';
let finishHotkey = 'Control+Alt+O';
/** 1.48: closes the overlay and brings it back ('' = off, or the overlay is turned off). */
let overlayHotkey = 'Control+Alt+H';
let registeredHotkey = '';
let registeredFinish = '';
let registeredOverlay = '';
let overlayKeyAt = 0;
/** True while the user records a new shortcut in Settings (so the old one doesn't swallow the keys). */
let hotkeysSuspended = false;
function registerKey(want: string, current: string, action: () => void): string {
  if (want === current) return current;
  if (current) globalShortcut.unregister(current);
  if (!want) return '';
  try {
    if (globalShortcut.register(want, action)) return want;
    log('timer hotkey is taken by another app', want);
  } catch (err) {
    log('timer hotkey invalid', want, String(err));
  }
  return '';
}
function syncHotkey() {
  const t = timer.get();
  const active = !!t && !hotkeysSuspended;
  // A count (amount on the overlay) can't be paused: only the done shortcut is taken. On a finished
  // countdown the pause shortcut adds 5 minutes (unless it's the same key as done).
  const pausable = active && !isCount(t) && (!isEnded(t) || finishHotkey !== timerHotkey);
  registeredHotkey = registerKey(pausable ? timerHotkey : '', registeredHotkey, () => timerCommand('toggle', 'hotkey'));
  const fin = active && (finishHotkey !== timerHotkey || !pausable) ? finishHotkey : '';
  registeredFinish = registerKey(fin, registeredFinish, () => timerCommand('finish', 'hotkey'));
  const close = active && overlayHotkey !== timerHotkey && overlayHotkey !== finishHotkey ? overlayHotkey : '';
  registeredOverlay = registerKey(close, registeredOverlay, () => {
    // Keys held down repeat: one press closes or opens it once.
    const now = Date.now();
    if (now - overlayKeyAt > 400) overlay.setClosed(!overlay.isClosed());
    overlayKeyAt = now;
  });
}

/** Can this shortcut be used? Tries it for a moment (another app may already own it). */
function checkHotkey(accel: string): 'ok' | 'taken' | 'invalid' {
  if (!accel) return 'ok';
  if (accel === registeredHotkey || accel === registeredFinish || accel === registeredOverlay) return 'ok';
  try {
    if (!globalShortcut.register(accel, () => undefined)) return 'taken';
    globalShortcut.unregister(accel);
    return 'ok';
  } catch {
    return 'invalid';
  }
}

// A press can arrive twice (mouse down and click, or a click that also reached the window): ignore repeats.
const lastCommand = new Map<TimerAction, number>();
function timerCommand(action: TimerAction, source: TimerSource) {
  const now = Date.now();
  if ((action === 'toggle' || action === 'finish' || isAddTime(action)) && now -(lastCommand.get(action) ?? 0) < 400) return timer.get();
  lastCommand.set(action, now);
  const result = timer.control(action, source);
  if (source !== 'app') overlay.flash(action);
  return result;
}
const keyLabel = (k: string) => k.replace('Control', 'Ctrl').split('+').join(' + ');

let timerChangedAt = 0;
const timer = new TimerService({
  onState: (t) => {
    timerChangedAt = Date.now();
    send('timer:state', t);
    syncHotkey();
    syncFocusWatch();
    overlay.update();
  },
  onComplete: (c) => {
    if (rendererReady) send('timer:complete', c);
    else pendingTimerCompletions.push(c);
  },
});

// Pause the timer while Rocket League isn't the window in front (Settings → Timer & overlay). Off until the
// app window has sent the settings.
let autoPause = false;
const gameFocus = new GameFocusWatcher((f, by) => {
  // Something took the user out of the game just as a timer ended or started: note what, to be able to fix it.
  if (f === 'away' && Date.now() - timerChangedAt < 5000) log('left Rocket League right after a timer change, now in front:', by ?? 'unknown');
  timer.setFocus(f);
});
function syncFocusWatch() {
  const t = timer.get();
  // In a routine it keeps watching from one item to the next, amounts too, so nothing new starts during a game.
  const on = autoPause && !quitting;
  gameFocus.set(on && !!t, on);
}

const overlay = new OverlayManager({
  preload: path.join(__dirname, 'preload.js'),
  icon: iconPath(),
  load: (w) => {
    if (isDev) w.loadURL(new URL('overlay.html', process.env.VITE_DEV_SERVER_URL!).toString());
    else w.loadFile(path.join(__dirname, '..', 'dist', 'overlay.html'));
  },
  mainWindowFocused: () => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused(),
  gameConnected: () => live.getStatus().state === 'connected',
  getTimer: () => timer.get(),
  onClosed: (closed) => send('overlay:closed', closed),
  hint: () =>
    [registeredHotkey && `${keyLabel(registeredHotkey)}: ${isReady(timer.get()) ? 'start' : isEnded(timer.get()) ? '+5 min' : 'pause'}`, registeredFinish && `${keyLabel(registeredFinish)}: done`].filter(Boolean).join(' · '),
});

// 1.43: the shared leaderboard (nothing is sent before the player joins it). Its sign-in is kept in its own file, locked
// with the system's key store, never in the journal or its backups.
const leaderboardFile = () => path.join(app.getPath('userData'), 'leaderboard.json');
let leaderboard: Leaderboard | null = null;
function startLeaderboard() {
  if (!leaderboardOn()) return;
  leaderboard = new Leaderboard({
    ...LEADERBOARD,
    fetch: (url, init) => net.fetch(url, init),
    load: async () => {
      const f = JSON.parse(await fs.readFile(leaderboardFile(), 'utf8')) as LbFile & { locked?: boolean };
      if (f.locked && f.token) {
        try {
          f.token = safeStorage.decryptString(Buffer.from(f.token, 'base64'));
        } catch {
          delete f.token; // Copied from another PC: sign in again.
        }
      }
      delete f.locked;
      return f;
    },
    save: async (f) => {
      const locked = !!f.token && safeStorage.isEncryptionAvailable();
      const out = locked ? { ...f, token: safeStorage.encryptString(f.token!).toString('base64'), locked } : f;
      const tmp = `${leaderboardFile()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(out), 'utf8');
      await fs.rename(tmp, leaderboardFile());
    },
    signIn: browserSignIn((url) => void shell.openExternal(url)),
    onStatus: (s) => send('leaderboard:status', s),
    log,
  });
}

const updater = new Updater({
  onStatus: (s) => {
    if (s.state !== 'downloading') log('update', s);
    send('update:status', s);
  },
  canRestartQuietly: () => {
    const s = live.getStatus();
    // Freeplay / training don't count: restarting then is harmless. Unknown playlist = assume a match.
    const inMatch = s.state === 'connected' && s.inMatch && (s.playlistId === undefined || playlistInfo(s.playlistId).kind !== 'practice');
    const away = !win || win.isDestroyed() || !win.isVisible() || win.isMinimized() || !win.isFocused();
    const quiet = !inMatch && away;
    if (quiet !== lastQuiet) log('update ready; good moment to restart:', quiet, { inMatch, away });
    lastQuiet = quiet;
    return quiet;
  },
  beforeInstall: () => {
    log('installing update now');
    quitting = true;
    // Note: Electron reports a minimized window as not visible, so check minimized first.
    const mode = !win || win.isDestroyed() ? 'hidden' : win.isMinimized() ? 'minimized' : !win.isVisible() ? 'hidden' : win.isFocused() ? '' : 'inactive';
    try {
      if (mode) writeFileSync(relaunchFlag(), mode);
    } catch {
      /* not critical */
    }
    send('app:before-update', null);
    scheduleRelaunchAfterWindowsUpdate();
  },
});

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow(startMode: StartMode = 'show') {
  const icon = iconPath();
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1020,
    minHeight: 680,
    show: false,
    backgroundColor: '#070b16',
    title: 'RL Journal NewPath',
    icon,
    // Windows gets the custom dark title bar; Linux keeps the desktop's own window frame.
    ...(isWin ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: '#070b16', symbolColor: '#9fb0d0', height: 40 } } : { autoHideMenuBar: true }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  if (!isWin) win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => {
    if (smokeTest || startMode === 'hidden') return;
    if (startMode === 'minimized') {
      win?.showInactive();
      win?.minimize();
    } else if (startMode === 'inactive') win?.showInactive();
    else win?.show();
  });
  win.on('close', (e) => {
    if (!quitting && closeToTray && tray) {
      e.preventDefault();
      win?.hide();
    }
  });
  win.on('closed', () => {
    win = null;
    rendererReady = false;
    // The overlay window would otherwise keep the app alive.
    if (!quitting && (!tray || !closeToTray)) app.quit();
  });
  for (const ev of ['focus', 'blur', 'show', 'hide', 'minimize', 'restore'] as const) win.on(ev as any, () => overlay.update());
  win.webContents.on('did-start-loading', () => {
    rendererReady = false;
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (isDev && url.startsWith(process.env.VITE_DEV_SERVER_URL!)) return;
    e.preventDefault();
  });
  if (isDev) win.loadURL(process.env.VITE_DEV_SERVER_URL!);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

const traySize = isWin ? 16 : 24;

function createTray() {
  tray = new Tray(iconImage(traySize));
  tray.setToolTip('RL Journal NewPath');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open RL Journal NewPath', click: showWindow },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
}

function registerIpc() {
  ipcMain.handle('data:load', () => loadData());
  ipcMain.handle('data:save', (_e, data: unknown) => saveData(data));
  ipcMain.handle('data:folder', () => getDataFolder());
  ipcMain.handle('data:open-folder', () => shell.openPath(getDataFolder()));

  ipcMain.handle('data:export', async (_e, json: string) => {
    const res = await dialog.showSaveDialog(win!, {
      title: 'Export RL Journal NewPath backup',
      defaultPath: `rl-journal-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    await fs.writeFile(res.filePath, json, 'utf8');
    return true;
  });

  // Seasons as text files (renderer builds them). One file: save dialog; several: pick a folder.
  ipcMain.handle('export:texts', async (_e, files: { name: string; content: string }[]) => {
    if (!Array.isArray(files) || !files.length) return null;
    const clean = (n: unknown) => {
      const base = String(n ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 120) || 'RL Journal NewPath';
      return /\.txt$/i.test(base) ? base : `${base}.txt`;
    };
    const docs = app.getPath('documents');
    if (files.length === 1) {
      const res = await dialog.showSaveDialog(win!, {
        title: 'Export season as a text file',
        defaultPath: path.join(docs, clean(files[0].name)),
        filters: [{ name: 'Text file', extensions: ['txt'] }],
      });
      if (res.canceled || !res.filePath) return null;
      await fs.writeFile(res.filePath, String(files[0].content ?? ''), 'utf8');
      shell.showItemInFolder(res.filePath);
      return { dir: path.dirname(res.filePath), count: 1 };
    }
    const res = await dialog.showOpenDialog(win!, {
      title: 'Choose a folder for the season text files',
      defaultPath: docs,
      properties: ['openDirectory', 'createDirectory'],
    });
    const dir = res.canceled ? undefined : res.filePaths[0];
    if (!dir) return null;
    for (const f of files) await fs.writeFile(path.join(dir, clean(f.name)), String(f.content ?? ''), 'utf8');
    void shell.openPath(dir);
    return { dir, count: files.length };
  });

  ipcMain.handle('data:import', async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: 'Import RL Journal NewPath backup',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return JSON.parse(await fs.readFile(res.filePaths[0], 'utf8'));
  });

  ipcMain.handle('live:configure', (_e, cfg: { enabled: boolean; port: number }) => {
    live.configure(cfg.enabled, cfg.port);
    return live.getStatus();
  });
  ipcMain.handle('live:ready', () => {
    rendererReady = true;
    const queued = pendingMatches.splice(0);
    for (const m of queued) send('live:match', m);
    for (const c of pendingTimerCompletions.splice(0)) send('timer:complete', c);
    if (smokeTest) {
      // CI check: the window loaded and the app started. Exit cleanly.
      console.log('RLJ_SMOKE_OK');
      // CI overlay check (scripts/ci-overlay-check.sh): run a timer so the overlay shows, then exit.
      const overlayCheck = !!process.env.RLJ_SMOKE_OVERLAY;
      if (overlayCheck) {
        timer.start({ activityId: 'smoke', label: 'Smoke test', activityName: 'Smoke test', seasonId: '', dayId: '', date: '', durationMs: 120000 });
      }
      setTimeout(
        () => {
          quitting = true;
          app.exit(0);
        },
        overlayCheck ? 30000 : 500,
      );
    }
    return live.getStatus();
  });

  ipcMain.handle('statsapi:status', (_e, dir?: string) => getStatsApiStatus(dir));
  ipcMain.handle('statsapi:setup', (_e, dir?: string) => setupStatsApi(dir));
  ipcMain.handle('statsapi:choose-dir', async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: 'Select your Rocket League install folder (the one containing "TAGame")',
      properties: ['openDirectory'],
    });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('statsapi:reveal', (_e, file: string) => {
    if (typeof file === 'string' && /StatsAPI\.ini$/i.test(file)) shell.showItemInFolder(file);
  });

  ipcMain.handle('notify', (_e, n: { title: string; body: string; timer?: boolean }) => {
    if (!Notification.isSupported()) return;
    // 1.45.3: no Windows pop-up about a timer over the game; the sound and the overlay already tell.
    if (n.timer && inGame(gameFocus.current, overlay.gameRunning())) return;
    const icon = iconPath();
    const notification = new Notification({ title: n.title, body: n.body, icon });
    notification.on('click', showWindow);
    notification.show();
  });

  ipcMain.handle('app:settings', (_e, s: MainSettings) => {
    closeToTray = !!s.closeToTray;
    updater.configure(s.autoUpdate !== false, s.updateChecks !== false);
    timerHotkey = typeof s.timerHotkey === 'string' ? s.timerHotkey : 'Control+Alt+P';
    finishHotkey = typeof s.timerFinishHotkey === 'string' ? s.timerFinishHotkey : 'Control+Alt+O';
    const overlayOn = s.timerOverlay !== false && (s.overlayScale ?? 100) > 0;
    overlayHotkey = !overlayOn ? '' : typeof s.overlayHotkey === 'string' ? s.overlayHotkey : 'Control+Alt+H';
    syncHotkey();
    autoPause = s.timerAutoPause !== false;
    syncFocusWatch();
    if (!autoPause) timer.forgetAutoPause();
    overlay.configure(s.timerOverlay !== false, s.overlayPosition ?? 'top-center', s.overlayScale ?? 100);
    if (!app.isPackaged) return;
    if (isWin) app.setLoginItemSettings({ openAtLogin: !!s.startWithWindows, args: ['--hidden'] });
    else void setLinuxAutostart(!!s.startWithWindows);
  });

  // The app icon: a picture the user picked (already a square PNG), or back to the built-in one.
  const applyIcon = () => {
    if (win && !win.isDestroyed()) win.setIcon(iconImage());
    tray?.setImage(iconImage(traySize));
    syncShortcutIcons();
    void integrateAppImage(iconPath());
  if (hasCustomIcon()) setTimeout(syncShortcutIcons, 3000);
  };
  ipcMain.handle('icon:get', () => customIconDataUrl());
  ipcMain.handle('icon:set', async (_e, dataUrl: string) => {
    if (!(await setCustomIcon(dataUrl))) return null;
    applyIcon();
    return customIconDataUrl();
  });
  ipcMain.handle('icon:reset', async () => {
    await clearCustomIcon();
    applyIcon();
    return null;
  });
  // Windows: the window buttons' area follows the app's colors.
  ipcMain.handle('app:titlebar', (_e, c: { color?: string; symbolColor?: string }) => {
    const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
    const color = hex(c?.color);
    const symbolColor = hex(c?.symbolColor);
    if (!isWin || !win || win.isDestroyed() || !color) return;
    try {
      win.setTitleBarOverlay({ color, symbolColor: symbolColor ?? '#9fb0d0', height: 40 });
      win.setBackgroundColor(color);
    } catch (err) {
      log('title bar colors failed', String(err));
    }
  });

  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }));
  ipcMain.handle('app:version', () => app.getVersion());

  ipcMain.handle('update:get', () => updater.getStatus());
  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:install', () => updater.installNow());

  ipcMain.handle('timer:get', () => timer.get());
  ipcMain.handle('timer:start', (_e, t) => timer.start(t));
  ipcMain.handle('timer:control', (_e, action: TimerAction) => timerCommand(action, 'app'));
  ipcMain.handle('timer:add', (_e, minutes: unknown) => timer.addMinutes(minutes, 'app'));
  ipcMain.handle('overlay:press', (_e, action: TimerAction) => timerCommand(action, 'overlay'));
  // Close the overlay or bring it back; without a choice it only tells whether it's closed.
  ipcMain.handle('overlay:close', (_e, closed?: unknown) => {
    if (typeof closed === 'boolean') overlay.setClosed(closed);
    return overlay.isClosed();
  });
  ipcMain.handle('hotkey:check', (_e, accel: string) => checkHotkey(typeof accel === 'string' ? accel : ''));
  ipcMain.handle('hotkey:suspend', (_e, on: boolean) => {
    hotkeysSuspended = !!on;
    syncHotkey();
  });

  ipcMain.handle('leaderboard:get', async () => {
    await leaderboard?.ready;
    return leaderboard?.status() ?? null;
  });
  ipcMain.handle('leaderboard:join', async (_e, name: unknown) => {
    const s = await leaderboard?.join(String(name ?? ''));
    showWindow(); // The browser is in front after signing in.
    return s ?? null;
  });
  ipcMain.handle('leaderboard:cancel', () => leaderboard?.cancel());
  ipcMain.handle('leaderboard:player', (_e, name: unknown) => leaderboard?.player(String(name ?? '')) ?? { error: 'The leaderboard is off.' });
  ipcMain.handle('leaderboard:recognize', (_e, ids: unknown) => leaderboard?.recognize(Array.isArray(ids) ? ids.map(String) : []) ?? null);
  ipcMain.handle('leaderboard:share', (_e, on: unknown) => leaderboard?.setShare(on === true) ?? null);
  ipcMain.handle('leaderboard:update', (_e, s) => leaderboard?.update(s));
  ipcMain.handle('leaderboard:board', (_e, scope: unknown) => leaderboard?.board(scope === 'all' ? 'all' : 'season') ?? { rows: [] });
  ipcMain.handle('leaderboard:sign-out', () => leaderboard?.signOut() ?? null);
  ipcMain.handle('leaderboard:leave', () => leaderboard?.leave() ?? null);

  // Newer Rocket League season dates from the project's GitHub (only when update checks are on).
  ipcMain.handle('seasons:fetch', async () => {
    try {
      const res = await net.fetch('https://raw.githubusercontent.com/ascneded/rl-journal/main/seasons.json', {
        signal: AbortSignal.timeout(8000),
        cache: 'no-cache',
      });
      if (!res.ok) return null;
      const json = await res.json();
      const list = validSeasons(json?.seasons);
      return list.length ? list : null;
    } catch (err) {
      log('season dates download failed', String(err));
      return null;
    }
  });

  ipcMain.handle('shell:open-external', (_e, url: string) => {
    if (/^https:\/\/(www\.)?(rocketleague\.com|github\.com)\//.test(url)) shell.openExternal(url);
  });
}

app.on('second-instance', (_e, argv) => {
  // A second start right after an update (installer + watcher both relaunch) must not pop the window up.
  if (argv.includes('--updated')) return;
  showWindow();
});

app.whenReady().then(() => {
  if (xwaylandRelaunch) return; // the XWayland instance takes over
  startLeaderboard();
  registerIpc();
  timer.restore();
  syncHotkey();
  const relaunch = takeRelaunchMode();
  log('ready', { relaunch, hidden: process.argv.includes('--hidden'), updated: process.argv.includes('--updated') });
  const startHidden = process.argv.includes('--hidden') || relaunch === 'hidden';
  createWindow(startHidden ? 'hidden' : relaunch ?? 'show');
  if (!smokeTest) createTray();
  void integrateAppImage(iconPath());
  if (smokeTest) {
    setTimeout(() => {
      console.error('RLJ_SMOKE_TIMEOUT');
      app.exit(1);
    }, 45000);
  }
});

app.on('before-quit', () => {
  log('before-quit');
  quitting = true;
  live.stop();
  gameFocus.set(false);
  overlay.destroy();
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (!tray || !closeToTray) app.quit();
});
