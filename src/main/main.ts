import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, net, Notification, protocol, safeStorage, shell, Tray } from 'electron';
import { promises as fs, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getDataFolder, loadData, saveData } from './storage';
import { LiveGameClient } from './liveGame';
import { ensureStatsApiOn, findSetUpInstall, findRocketLeagueInstall, getStatsApiStatus, resolveInstallDir, setupStatsApi } from './statsApiConfig';
import { Updater } from './updater';
import { integrateAppImage, onWayland, onX11, relaunchUnderXWayland, setLinuxAutostart } from './linux';
import { log } from './log';
import { scheduleRelaunchAfterWindowsUpdate } from './relaunch';
import type { LiveMatchResult, MainSettings } from '../shared/model';
import { isAddTime, isCount, isEnded, isReady, isRunning, type TimerAction, type TimerCompletion, type TimerSource } from '../shared/timer';
import { TimerService } from './timer';
import { createForegroundReader, inGame, type Foreground, type ForegroundReader } from './gameFocus';
import { AwayPauser, type Where } from '../shared/awayPause';
import { PadExtraReader } from './padExtra';
import { PAD_ACTIONS, type PadAction } from '../shared/pad';
import { OverlayManager, rocketLeagueRunning } from './overlay';
import { browserSignIn, Leaderboard, type LbFile } from './leaderboard';
import { LEADERBOARD, leaderboardOn } from '../shared/leaderboard';
import { playlistInfo } from '../shared/playlists';
import { validSeasons } from '../shared/rlSeasons';
import { MapService } from './maps/mapService';
import { legacyDirs, readLegacySettings } from './maps/legacy';
import { MapPicker } from './mapPicker';
import type { MapLoadSource, MapsConfig } from '../shared/maps';
import type { OverlayPrompt } from '../shared/prompt';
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

// Pictures of maps for the app's own pages (served by registerMapImages, only those in the maps list).
protocol.registerSchemesAsPrivileged([{ scheme: 'rljmap', privileges: { standard: true, secure: true } }]);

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

let lastLive = '';
const live = new LiveGameClient({
  onStatus: (s) => {
    send('live:status', s);
    // One line per change, to see later what the game told the app (Free Play = playlist 9).
    const now = s.state === 'connected' ? (s.inMatch ? `playlist ${s.playlistId ?? '?'}` : 'in the menus') : s.state;
    if (now !== lastLive && now !== 'playlist ?') log('game connection:', now);
    if (now !== 'playlist ?') lastLive = now;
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

// Rocket League's updates put the Stats API ini back to "off" (a new season did), and then no game is
// logged. For the install the user set up (settings.rlInstallDir, while auto-logging is on), check it
// now and then and turn it back on.
let statsApiDir = '';
let statsApiState = '';
let statsApiChecking = false;
let statsApiFind = false;
let statsApiUsed = false;
/** No install is remembered (set up before 1.10.3): find it and have the app remember it, then it's kept on too. */
async function findStatsApi() {
  // Test profiles only look when they bring their own install.
  if (!statsApiFind || statsApiChecking || (process.env.RLJ_USER_DATA && !process.env.RLJ_RL_DIR && !process.env.RLJ_FIND_INSTALL)) return;
  statsApiChecking = true;
  try {
    const installDir = await findSetUpInstall(statsApiUsed).catch(() => null);
    const st = installDir ? await getStatsApiStatus(installDir).catch(() => null) : null;
    const state = installDir ? 'install found' : 'no install that was set up';
    if (state !== statsApiState) log('stats api', { state });
    statsApiState = state;
    if (!installDir) return;
    statsApiFind = false;
    send('statsapi:found', { installDir, webPort: st?.found ? st.webPort || undefined : undefined });
  } finally {
    statsApiChecking = false;
  }
}
async function keepStatsApiOn(reason: string) {
  if (!statsApiDir || statsApiChecking || live.getStatus().state === 'connected') return;
  statsApiChecking = true;
  try {
    const r = await ensureStatsApiOn(statsApiDir).catch((err: any) => ({ state: 'failed' as const, message: String(err?.message ?? err) }));
    if (r.state !== statsApiState) log('stats api', { state: r.state, reason, message: 'message' in r ? r.message : undefined });
    statsApiState = r.state === 'reenabled' ? 'on' : r.state;
    if (r.state === 'reenabled') send('statsapi:reenabled', { rlRunning: await rocketLeagueRunning() });
  } finally {
    statsApiChecking = false;
  }
}
setInterval(() => {
  void keepStatsApiOn('check');
  void findStatsApi();
}, 3 * 60_000).unref();

// Pause / resume hotkey: registered only while a timer exists, so it works in game (where the
// game captures the mouse and clicks can't reach the overlay) without blocking the keys otherwise.
let timerHotkey = 'Control+Alt+P';
let finishHotkey = 'Control+Alt+O';
/** 1.48: closes the overlay and brings it back ('' = off, or the overlay is turned off). */
let overlayHotkey = 'Control+Alt+H';
let skipHotkey = '';
let registeredHotkey = '';
let registeredFinish = '';
let registeredOverlay = '';
let overlayKeyAt = 0;
let registeredSkip = '';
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
  // While the overlay asks something, the pause shortcut answers yes and the done shortcut no.
  const asking = overlay.asks() && !hotkeysSuspended;
  const active = !!t && !hotkeysSuspended;
  // A count (amount on the overlay) can't be paused: only the done shortcut is taken (and the pause shortcut for 5
  // more minutes of the training before it). On a finished countdown the pause shortcut adds 5 minutes (unless it's
  // the same key as done).
  const pausable = active && (!isCount(t) || !!t.after) && (!isEnded(t) || finishHotkey !== timerHotkey);
  registeredHotkey = registerKey(pausable || asking ? timerHotkey : '', registeredHotkey, () => (overlay.asks() ? answerPrompt(true, 'hotkey') : timerCommand('toggle', 'hotkey')));
  const fin = (active || asking) && (finishHotkey !== timerHotkey || !(pausable || asking)) ? finishHotkey : '';
  registeredFinish = registerKey(fin, registeredFinish, () => (overlay.asks() ? answerPrompt(false, 'hotkey') : timerCommand('finish', 'hotkey')));
  // Skip: only while the timer's routine has something else to do.
  const skip = active && overlay.isSkippable() && skipHotkey !== timerHotkey && skipHotkey !== finishHotkey ? skipHotkey : '';
  registeredSkip = registerKey(skip, registeredSkip, () => skipCommand('hotkey'));
  const close = active && ![timerHotkey, finishHotkey, skipHotkey].includes(overlayHotkey) ? overlayHotkey : '';
  registeredOverlay = registerKey(close, registeredOverlay, () => {
    // Keys held down repeat: one press closes or opens it once.
    const now = Date.now();
    if (now - overlayKeyAt > 400) overlay.setClosed(!overlay.isClosed());
    overlayKeyAt = now;
  });
}

/** A controller shortcut (the app window reads the controllers and sends what was pressed). */
function padCommand(action: PadAction) {
  if (hotkeysSuspended) return;
  // While the overlay asks something, pause = yes and done = no (like the keyboard shortcuts).
  if (overlay.asks() && action !== 'skip') return answerPrompt(action === 'pause', 'controller');
  const t = timer.get();
  if (!t) return;
  if (action === 'skip') return void skipCommand('controller');
  if (action === 'pause') {
    if (isCount(t) && !t.after) return; // on a finished countdown it adds 5 minutes
    return void timerCommand('toggle', 'controller');
  }
  void timerCommand('finish', 'controller');
}

// Linux: buttons the app window can't see (GameSir Tarantula 8K), read while the window asks for them.
const padExtra = process.platform === 'linux' ? new PadExtraReader((info) => send('pad:extra', info), log) : null;

// Pause while Rocket League isn't the window in front (setting timerPauseAway), checked twice a second while
// a timer exists. Only the front window's program is looked at.
let foregroundReader: ForegroundReader | null | undefined;
/** Made the first time it's needed (on Linux it connects to the X server). */
function readForeground() {
  if (foregroundReader === undefined) {
    foregroundReader = createForegroundReader(log, app.getPath('userData'));
    log('game focus', { available: !!foregroundReader });
  }
  return foregroundReader;
}
const away = new AwayPauser();
let awayOn = true;
let awayPoll: NodeJS.Timeout | null = null;
let awayFailed = false;
function syncAwayWatch() {
  const want = awayOn && !!timer.get() && !!readForeground();
  if (want && !awayPoll) awayPoll = setInterval(awayTick, 500);
  if (!want && awayPoll) {
    clearInterval(awayPoll);
    awayPoll = null;
    away.reset();
    wasIn = null;
    foregroundReader?.rest?.();
  }
}
/** In the game or somewhere else (null = can't tell). The map picker is part of being in game. */
function whereNow(): Where | null {
  let fg: Foreground | null = null;
  try {
    fg = readForeground()?.() ?? null;
  } catch (err) {
    if (!awayFailed) log('game focus check failed', String(err));
    awayFailed = true;
  }
  return fg === null ? null : fg === 'game' || (fg === 'self' && picker.isOpen()) ? 'game' : 'away';
}
/** Rocket League is open, but another window is in front (and the pause for that is on). */
async function gameInBackground() {
  if (!awayOn || whereNow() !== 'away') return false;
  const open = live.getStatus().state === 'connected' || (await rocketLeagueRunning());
  return open && awayOn && whereNow() === 'away';
}
let wasIn: Where | null = null;
function awayTick() {
  const t = timer.get();
  const where = whereNow();
  // Something took the user out of the game just as a timer ended or started: note what, to be able to fix it.
  if (wasIn === 'game' && where === 'away' && Date.now() - timerChangedAt < 5000) log('left Rocket League right after a timer change, now in front:', foregroundReader?.program?.() || 'unknown');
  wasIn = where;
  const r = away.tick(
    where,
    t ? { running: isRunning(t), pausable: !isCount(t) && !isEnded(t), pausedByAway: t.pausedBy === 'away', startedAt: t.startedAt } : null,
    Date.now(),
  );
  if (r?.do === 'pause') timer.pauseAway(r.at);
  else if (r?.do === 'resume') timer.resumeAway();
}

/** The user answered the question on the overlay (the app window acts on it). */
function answerPrompt(yes: boolean, source: TimerSource) {
  const p = overlay.getPrompt();
  if (!p?.accept) return;
  log('overlay prompt', { kind: p.kind, answer: yes ? 'yes' : 'no', source });
  setPrompt(null);
  send('overlay:answer', { id: p.id, yes });
}

let lastPrompt = '';
function setPrompt(p: OverlayPrompt | null) {
  if (p && p.id !== lastPrompt) log('overlay prompt', { kind: p.kind, tone: p.tone });
  lastPrompt = p?.id ?? '';
  overlay.setPrompt(p);
  syncHotkey();
  overlay.update();
}

// The map loader's shortcut opens the picker over the game. Registered only while a maps folder is set, so
// the key stays free for everyone who doesn't use maps.
let mapHotkey = '';
let registeredMapHotkey = '';
function syncMapHotkey() {
  const want = !hotkeysSuspended && maps.getState().dirOk ? mapHotkey : '';
  registeredMapHotkey = registerKey(want, registeredMapHotkey, () => void picker.toggle());
  if (!hotkeysSuspended) maps.setHotkey(mapHotkey, !want || registeredMapHotkey === want);
}

/** Can this shortcut be used? Tries it for a moment (another app may already own it). */
function checkHotkey(accel: string): 'ok' | 'taken' | 'invalid' {
  if (!accel) return 'ok';
  if ([registeredHotkey, registeredFinish, registeredSkip, registeredOverlay, registeredMapHotkey].includes(accel)) return 'ok';
  try {
    if (!globalShortcut.register(accel, () => undefined)) return 'taken';
    globalShortcut.unregister(accel);
    return 'ok';
  } catch {
    return 'invalid';
  }
}

// A press can arrive twice (mouse down and click, or a click that also reached the window): ignore repeats.
const lastCommand = new Map<TimerAction | 'skip', number>();

/** 5 more minutes of the routine training before the one that's set up: the app window does it (it has the routine). */
function moreCommand(action: TimerAction, source: TimerSource) {
  log('routine more', { source });
  overlay.flash(action);
  send('routine:more', null);
  return timer.get();
}

/** Skip the routine item of the running timer: the app window does it (it has the routine). */
function skipCommand(source: TimerSource) {
  const now = Date.now();
  if (now - (lastCommand.get('skip') ?? 0) < 400) return timer.get();
  lastCommand.set('skip', now);
  log('routine skip', { source });
  overlay.flash('skip');
  send('routine:skip', null);
  return timer.get();
}
function timerCommand(action: TimerAction, source: TimerSource) {
  const now = Date.now();
  if ((action === 'toggle' || action === 'finish' || isAddTime(action)) && now - (lastCommand.get(action) ?? 0) < 400) return timer.get();
  lastCommand.set(action, now);
  const before = timer.get();
  // The next training of a routine is waiting: done on one that isn't started (pause on an amount, which has no
  // clock) = 5 more minutes of the one before it.
  if (before && ((isReady(before) && action === 'finish') || (isCount(before) && action === 'toggle'))) {
    return before.after ? moreCommand(action, source) : before;
  }
  const wasReady = isReady(before);
  const result = timer.control(action, source);
  if (wasReady) void timer.waitForGame(gameInBackground);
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
    syncAwayWatch();
    overlay.update();
  },
  onComplete: (c) => {
    if (rendererReady) send('timer:complete', c);
    else pendingTimerCompletions.push(c);
  },
});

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
  onClosed: (closed) => {
    send('overlay:closed', closed);
    // A question isn't answered with the shortcuts while the overlay that shows it is closed.
    syncHotkey();
  },
  pickerOpen: () => picker.isOpen(),
  hint: () => {
    // A question on the overlay uses the same shortcuts: say what they do there instead.
    if (overlay.asks()) return '';
    const t = timer.get();
    const ready = isReady(t);
    const more = !!t?.after;
    const pause = ready ? 'start' : isEnded(t) || (isCount(t) && more) ? '+5 min' : 'pause';
    const done = !ready ? 'done' : more ? '+5 min' : '';
    return [registeredHotkey && `${keyLabel(registeredHotkey)}: ${pause}`, registeredFinish && done && `${keyLabel(registeredFinish)}: ${done}`]
      .filter(Boolean)
      .join(' · ');
  },
});

// ---------------------------------------------------------------- the map loader

const testProfile = !!process.env.RLJ_USER_DATA;
/** The separate RL Map Loader app's folders (test profiles only use the ones they're given). */
const legacy = testProfile ? (process.env.RLJ_LEGACY_LOADER ? { config: process.env.RLJ_LEGACY_LOADER, backup: path.join(process.env.RLJ_LEGACY_LOADER, 'Backup') } : null) : legacyDirs();

let trayUnderpass = '';
const maps = new MapService({
  dataDir: app.getPath('userData'),
  legacyBackups: legacy ? [legacy.backup] : [],
  log: (...args) => log('maps:', ...args),
  imageUrl: (id, version) => `rljmap://img/${id}?v=${version}`,
  onState: (s) => {
    send('maps:state', s);
    picker.send('maps:state', s);
    if (s.underpass !== trayUnderpass) {
      trayUnderpass = s.underpass;
      updateTrayMenu();
    }
  },
});

const picker = new MapPicker({
  preload: path.join(__dirname, 'preload.js'),
  icon: iconPath(),
  load: (w) => {
    if (isDev) w.loadURL(new URL('maps.html', process.env.VITE_DEV_SERVER_URL!).toString());
    else w.loadFile(path.join(__dirname, '..', 'dist', 'maps.html'));
  },
  positionFile: path.join(app.getPath('userData'), 'map-picker.json'),
  keepGameFocus: onX11(),
  log,
  onToggle: (open) => {
    overlay.update();
    if (open) void maps.refreshStatus();
  },
});

let detectedInstall: Promise<string | null> | null = null;
let configuring: Promise<void> = Promise.resolve();
/** One after the other, so an older settings change never ends up on top of a newer one. */
function configureMaps(cfg: MapsConfig | undefined) {
  if (cfg) configuring = configuring.then(() => applyMapsConfig(cfg)).catch((err) => log('maps setup failed', String(err)));
}
async function applyMapsConfig(cfg: MapsConfig) {
  mapHotkey = typeof cfg.hotkey === 'string' ? cfg.hotkey : '';
  // The install the user set up, else the one found on this computer (looked for only when maps are used).
  let installDir = resolveInstallDir(cfg.installDir) ?? '';
  if (!installDir && cfg.dir) installDir = (await (detectedInstall ??= findRocketLeagueInstall().catch(() => null))) ?? '';
  await maps.configure({ ...cfg, installDir });
  syncMapHotkey();
}

function registerMapImages() {
  protocol.handle('rljmap', (req) => {
    const file = maps.imagePath(new URL(req.url).pathname.replace(/^\//, ''));
    return file ? net.fetch(pathToFileURL(file).toString()) : new Response(null, { status: 404 });
  });
}

function registerMapsIpc() {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  ipcMain.handle('maps:get', () => maps.getState());
  ipcMain.handle('maps:refresh', async () => {
    await maps.rescan();
    syncMapHotkey();
    return maps.getState();
  });
  ipcMain.handle('maps:load', (_e, id: string, source: MapLoadSource) => maps.load(str(id), source === 'picker' || source === 'training' ? source : 'app'));
  ipcMain.handle('maps:cancel', (_e, source?: MapLoadSource) => maps.cancel(source));
  ipcMain.handle('maps:restore', (_e, allowOutdated?: boolean) => maps.restore(allowOutdated === true));
  ipcMain.handle('maps:import', (_e, files: string[], overwrite?: boolean) => maps.import(strings(files), overwrite === true));
  ipcMain.handle('maps:pick-files', async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: 'Add maps to your maps folder',
      filters: [{ name: 'Rocket League maps', extensions: ['upk', 'udk', 'zip'] }],
      properties: ['openFile', 'multiSelections'],
    });
    return res.canceled ? [] : res.filePaths;
  });
  ipcMain.handle('maps:choose-dir', async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: 'Choose the folder you keep your maps in',
      defaultPath: maps.getState().dir || app.getPath('downloads'),
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });
  ipcMain.handle('maps:pick-image', async (_e, id: string) => {
    const res = await dialog.showOpenDialog(win!, {
      title: 'Choose a picture for this map',
      filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'jfif', 'webp', 'bmp', 'gif'] }],
      properties: ['openFile'],
    });
    return res.canceled || !res.filePaths[0] ? null : maps.saveImage(str(id), res.filePaths[0]);
  });
  ipcMain.handle('maps:set-image', (_e, id: string, file: string) => maps.saveImage(str(id), str(file)));
  ipcMain.handle('maps:reveal', (_e, id: string) => {
    const file = maps.mapPath(str(id));
    if (file) shell.showItemInFolder(file);
  });
  ipcMain.handle('maps:open-dir', () => {
    const { dir, dirOk } = maps.getState();
    if (dirOk) void shell.openPath(dir);
  });
  ipcMain.handle('maps:legacy', () => (legacy ? readLegacySettings(legacy.config) : null));
  ipcMain.handle('picker:toggle', () => picker.toggle());
  ipcMain.handle('picker:hide', () => picker.hide());
  ipcMain.on('picker:drag', (_e, phase: unknown) => {
    if (phase === 'start' || phase === 'move' || phase === 'end') picker.drag(phase);
  });
  ipcMain.handle('overlay:set-prompt', (_e, p: OverlayPrompt | null) => setPrompt(p && typeof p === 'object' && typeof p.id === 'string' ? p : null));
  ipcMain.handle('overlay:prompt-press', (_e, yes: boolean) => answerPrompt(yes === true, 'overlay'));
}

// 1.43: the shared leaderboard (nothing is sent before the player joins it). Its sign-in is kept in its own file, locked
// with the system's key store, never in the journal or its backups.
const leaderboardFile = () => path.join(app.getPath('userData'), 'leaderboard.json');
let leaderboard: Leaderboard | null = null;
function startLeaderboard() {
  if (!leaderboardOn()) return;
  leaderboard = new Leaderboard({
    // Test profiles can use a server of their own (scripts/ci-leaderboard-server.ts).
    url: (testProfile && process.env.RLJ_LEADERBOARD_URL) || LEADERBOARD.url,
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
      // Without a key store (some Linux desktops) the sign-in is saved as it is: only this user may read it.
      await fs.writeFile(tmp, JSON.stringify(out), { encoding: 'utf8', mode: 0o600 });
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
    restarting = true;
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

/** With a workshop map loaded, the tray menu can put the original back. */
function updateTrayMenu() {
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open RL Journal NewPath', click: showWindow },
      ...(maps.getState().underpass === 'custom' ? [{ label: 'Restore original Underpass', click: () => void maps.restore() }] : []),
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
}

function createTray() {
  tray = new Tray(iconImage(traySize));
  tray.setToolTip('RL Journal NewPath');
  updateTrayMenu();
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
        // And the map picker, opened as by its shortcut (the check closes it with Esc).
        setTimeout(() => {
          log('map picker smoke', { keepGameFocus: onX11() });
          picker.toggle();
        }, 6000);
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
    const picked = res.canceled ? undefined : res.filePaths[0];
    return picked ? { picked, dir: resolveInstallDir(picked) } : null;
  });
  ipcMain.handle('statsapi:reveal', (_e, file: string) => {
    if (typeof file === 'string' && /StatsAPI\.ini$/i.test(file)) shell.showItemInFolder(file);
  });

  ipcMain.handle('notify', (_e, n: { title: string; body: string; timer?: boolean }) => {
    if (!Notification.isSupported()) return;
    // 1.45.3: no Windows pop-up about a timer over the game; the sound and the overlay already tell.
    // (Linux: the front window is only watched while a timer runs, so there it counts whenever the game runs.)
    if (n.timer && inGame(awayPoll || isWin ? whereNow() : null, overlay.gameRunning())) return;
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
    skipHotkey = typeof s.timerSkipHotkey === 'string' ? s.timerSkipHotkey : '';
    syncHotkey();
    awayOn = s.timerPauseAway !== false;
    syncAwayWatch();
    overlay.configure(s.timerOverlay !== false, s.overlayPosition ?? 'top-center', s.overlayScale ?? 100);
    configureMaps(s.maps);
    const dir = typeof s.statsApiDir === 'string' ? s.statsApiDir : '';
    if (dir !== statsApiDir) {
      statsApiDir = dir;
      statsApiState = '';
      void keepStatsApiOn('start');
    }
    const find = s.statsApiFind === true && !dir;
    const look = find && !statsApiFind;
    statsApiFind = find;
    statsApiUsed = s.statsApiUsed === true;
    if (look) void findStatsApi();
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
  ipcMain.handle('timer:start', (_e, t) => {
    const started = timer.start(t);
    void timer.waitForGame(gameInBackground);
    return started;
  });
  ipcMain.handle('timer:control', (_e, action: TimerAction) => timerCommand(action, 'app'));
  ipcMain.handle('timer:add', (_e, minutes: unknown) => timer.addMinutes(minutes, 'app'));
  // Close the overlay or bring it back; without a choice it only tells whether it's closed.
  ipcMain.handle('overlay:close', (_e, closed?: unknown) => {
    if (typeof closed === 'boolean') overlay.setClosed(closed);
    return overlay.isClosed();
  });
  ipcMain.handle('overlay:press', (_e, action: TimerAction | 'skip') => (action === 'skip' ? skipCommand('overlay') : timerCommand(action, 'overlay')));
  ipcMain.on('overlay:set-skippable', (_e, on: unknown) => {
    overlay.setSkippable(on === true);
    syncHotkey();
  });
  ipcMain.on('pad:press', (_e, action: unknown) => {
    if (PAD_ACTIONS.includes(action as PadAction)) padCommand(action as PadAction);
  });
  ipcMain.on('pad:extra', (_e, on: unknown) => (on === true ? padExtra?.start() : padExtra?.stop()));
  // A controller the app sees (once per controller and run), to tell from main.log what works.
  ipcMain.on('pad:seen', (_e, info: { style?: unknown; mapping?: unknown; name?: unknown }) =>
    log('controller seen', { style: String(info?.style ?? ''), mapping: String(info?.mapping ?? ''), name: String(info?.name ?? '').slice(0, 80) }),
  );
  ipcMain.handle('away:supported', () => !!readForeground());
  ipcMain.handle('hotkey:check', (_e, accel: string) => checkHotkey(typeof accel === 'string' ? accel : ''));
  ipcMain.handle('hotkey:suspend', (_e, on: boolean) => {
    hotkeysSuspended = !!on;
    syncHotkey();
    syncMapHotkey();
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
  registerMapsIpc();
  registerMapImages();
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

// Put the original Underpass back when the app quits (not when it only restarts for an update), and never
// leave a half-copied map in the game folder.
let mapsClosed: 'no' | 'closing' | 'yes' = 'no';
let restarting = false;
app.on('will-quit', () => {
  if (awayPoll) clearInterval(awayPoll);
  foregroundReader?.rest?.();
});

app.on('before-quit', (e) => {
  log('before-quit');
  quitting = true;
  live.stop();
  padExtra?.stop();
  timer.pauseForQuit();
  overlay.destroy();
  picker.destroy();
  globalShortcut.unregisterAll();
  if (mapsClosed === 'yes') return;
  if (mapsClosed === 'closing') return e.preventDefault(); // it quits when that's done
  const restore = !restarting && maps.needsRestore();
  const job = maps.getState().job;
  if (!restore && job?.phase !== 'copying' && job?.phase !== 'waiting') return;
  e.preventDefault();
  mapsClosed = 'closing';
  const done = (async () => {
    await maps.stop();
    if (restore) await maps.restore();
  })();
  void Promise.race([done, new Promise((r) => setTimeout(r, 10_000))]).finally(() => {
    mapsClosed = 'yes';
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (!tray || !closeToTray) app.quit();
});
