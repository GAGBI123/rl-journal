// Runs the map loader and Free Play tracking from the app window: keeps the maps state in the store, loads the map
// of a training when it starts, offers to track Free Play, and decides what the overlay says about all of it.
import { padComboLabel } from '../shared/pad';
import type { LiveStatus } from '../shared/model';
import type { MapItem, MapsState } from '../shared/maps';
import type { OverlayPrompt } from '../shared/prompt';
import { isRunning } from '../shared/timer';
import { activityById, currentDate, ensureSyncDay, sectionById, sectionLabel } from './lib/journal';
import { notify } from './lib/sync';
import { ensureFreeplayActivity, freeplayActivity, FreeplayFollower, FreeplayWatch, inFreeplay, jobPrompt, prepare } from './lib/maps';
import { shortcutLabel } from './lib/shortcut';
import { useStore } from './store';

// ------------------------------------------------------------ the prompt on the overlay

let promptTimer: ReturnType<typeof setTimeout> | null = null;
let answers: { yes?: () => void; no?: () => void } = {};
let notified = '';

/** Show something below the timer on the overlay (and in the top bar); null takes it away. */
export function showPrompt(p: OverlayPrompt | null, opts: { ttl?: number; yes?: () => void; no?: () => void } = {}) {
  if (promptTimer) clearTimeout(promptTimer);
  promptTimer = null;
  answers = opts;
  const { data } = useStore.getState();
  const { timerHotkey, timerFinishHotkey, timerOverlay, systemNotifications, padPause, padFinish, padStyle } = data.settings;
  // The keyboard and controller shortcuts that answer ("Ctrl + Alt + P / PS: yes").
  const either = (key: string, pad: number[]) => [key && shortcutLabel(key), pad.length && padComboLabel(pad, padStyle ?? 'xbox')].filter(Boolean).join(' / ');
  const yes = either(timerHotkey, padPause);
  const no = either(timerFinishHotkey !== timerHotkey ? timerFinishHotkey : '', padFinish);
  const keys = [yes && `${yes}: yes`, no && `${no}: no`].filter(Boolean);
  const prompt = p?.accept ? { ...p, hint: keys.join(' · ') || undefined } : p;
  useStore.setState({ prompt });
  void window.rlj.setOverlayPrompt(prompt);
  if (!prompt) return;
  if (opts.ttl) promptTimer = setTimeout(() => showPrompt(null), opts.ttl);
  // Without the overlay, a desktop notification says it (once per prompt and state).
  const key = `${prompt.id}|${prompt.tone}`;
  if (!timerOverlay && systemNotifications && prompt.tone !== 'busy' && key !== notified && useStore.getState().liveStatus.state === 'connected') {
    notified = key;
    window.rlj.notify({ title: prompt.title, body: [prompt.body, prompt.hint].filter(Boolean).join(' ') });
  }
}

export function answerPrompt(yes: boolean) {
  const act = yes ? answers.yes : answers.no;
  showPrompt(null);
  act?.();
}

// ------------------------------------------------------------ maps for trainings

function loadForTraining(map: MapItem) {
  void window.rlj.mapsLoad(map.id, 'training');
}

/**
 * A training starts (by hand, or the routine moved on to it): load its map or say where to go. `now` = the user
 * asked for it, so it's loaded whatever the setting says.
 */
export function prepareTraining(activityId: string, now = false) {
  const { data, maps, liveStatus, toast, prompt } = useStore.getState();
  const p = prepare(data, activityById(data, activityId), maps, liveStatus, now);
  const job = maps.job;
  const loading = job && job.source === 'training' && (job.phase === 'copying' || job.phase === 'waiting') ? job : null;
  const same = p.do === 'load' && loading?.mapId === p.map.id;
  // The map of the training before this one isn't needed any more.
  if (loading && !same) void window.rlj.mapsCancel('training');
  if (p.do === 'go') showPrompt(p.prompt, { ttl: 30_000 });
  else if (p.do === 'ask') showPrompt(p.prompt, { ttl: 60_000, yes: () => loadForTraining(p.map) });
  else if (p.do === 'load') {
    if (!same) loadForTraining(p.map);
  } else {
    if (prompt && (prompt.kind === 'map-ask' || prompt.kind === 'go' || (loading && prompt.kind === 'map'))) showPrompt(null);
    if (p.do === 'missing') toast({ kind: 'error', title: `${p.name} isn’t in your maps folder`, body: 'Pick another map for this training, or add the map again on the Maps page.', view: { name: 'maps' } });
  }
}

/** The timer was cancelled or finished and nothing else started: its map isn't needed any more. */
function onTimerGone() {
  const { prompt, maps } = useStore.getState();
  setTimeout(() => {
    const now = useStore.getState();
    // Auto-next (or the user) started something else meanwhile: that decides.
    if (now.timer) return;
    if (prompt && now.prompt?.id === prompt.id && (prompt.kind === 'go' || prompt.kind === 'map-ask')) showPrompt(null);
    if (maps.job?.source === 'training' && maps.job.phase === 'waiting' && now.maps.job?.id === maps.job.id) void window.rlj.mapsCancel('training');
  }, 700);
}

function onMapsState(s: MapsState) {
  const { maps: old, prompt, toast } = useStore.getState();
  useStore.setState({ maps: s });
  const job = s.job;
  if (job) {
    const before = old.job;
    if (before?.id === job.id && before.phase === job.phase && before.progress === job.progress) return;
    showPrompt(jobPrompt(job), { ttl: job.phase === 'done' ? 30_000 : job.phase === 'error' ? 12_000 : undefined });
    if (job.phase === 'error' && job.source === 'training' && before?.phase !== 'error') toast({ kind: 'error', title: `${job.name} wasn’t loaded`, body: job.message, view: { name: 'maps' } });
  } else if (old.job && (old.job.phase === 'copying' || old.job.phase === 'waiting') && prompt?.id === `job-${old.job.id}`) {
    showPrompt(null); // cancelled
  }
}

// ------------------------------------------------------------ Free Play

const watch = new FreeplayWatch();
const follower = new FreeplayFollower();
let inside = false;

function updateInside(s: LiveStatus) {
  // Between two maps the game doesn't say yet what it is: nothing changed until it does.
  if (s.state === 'connected' && s.inMatch && s.playlistId === undefined) return;
  const was = inside;
  inside = inFreeplay(s);
  const p = useStore.getState().prompt;
  // They're in: "open Free Play" is done.
  if (inside && !was && p && (p.kind === 'go' || (p.kind === 'map' && p.tone === 'ok'))) showPrompt(null);
}

/** Once a second: offer to track Free Play, and pause / log the stopwatch that follows it. */
export function freeplayTick(now = Date.now()) {
  const { data, timer, prompt, liveStatus, maps } = useStore.getState();
  const date = currentDate(data.settings);
  const loggable = data.seasons.some((s) => s.status === 'active' && s.startDate <= date);
  const offer = watch.tick({ inFreeplay: inside, busy: !!timer, enabled: data.settings.freeplayOffer && loggable }, now);
  if (offer && !prompt) {
    const act = freeplayActivity(data, liveStatus, maps);
    const mapped = act?.place?.kind === 'map';
    showPrompt(
      {
        id: `freeplay-${now}`,
        kind: 'freeplay',
        tone: 'ask',
        title: mapped ? `Track ${act!.name}?` : 'Track this Free Play?',
        body: 'Counts from when you started.',
        accept: 'Track it',
      },
      { yes: () => void trackFreeplay(), no: () => watch.answer() },
    );
  } else if (!offer && prompt?.kind === 'freeplay') showPrompt(null);

  // Paused while you're out of the game: the app starts it again itself, once you're back in front of it.
  const going = !!timer && (isRunning(timer) || timer.pausedBy === 'away');
  const what = follower.tick(timer?.follows === 'freeplay' ? { id: timer.id, running: going } : null, inside, now);
  if (what) void window.rlj.timerControl(what);
}

/** Start a stopwatch for the Free Play that's going on, counting from when it began. */
async function trackFreeplay() {
  const elapsedMs = watch.elapsed(Date.now());
  watch.answer();
  const { mutate, toast, liveStatus, maps, timer } = useStore.getState();
  if (timer) return;
  let ref = { activityId: '', seasonId: '', dayId: '', date: '' };
  mutate((d) => {
    const hit = ensureSyncDay(d, currentDate(d.settings));
    if (!hit) return;
    ref = { activityId: ensureFreeplayActivity(d, liveStatus, maps).id, seasonId: hit.season.id, dayId: hit.day.id, date: hit.day.date };
  });
  const data = useStore.getState().data;
  const act = activityById(data, ref.activityId);
  if (!act) {
    toast({ kind: 'error', title: 'No active season covers today', body: 'Add a season first, then Free Play can be logged.' });
    return;
  }
  await window.rlj.timerStart({
    ...ref,
    activityName: act.name,
    label: `${sectionLabel(data, act.sectionId)} · ${act.name}`,
    color: sectionById(data, act.sectionId)?.color,
    durationMs: 0,
    mode: 'up',
    elapsedMs,
    follows: 'freeplay',
  });
  toast({ kind: 'info', title: `Tracking ${act.name}`, body: 'It pauses when you leave Free Play and is logged if you don’t come back within a minute.', view: { name: 'day', seasonId: ref.seasonId, dayId: ref.dayId } });
}

// ------------------------------------------------------------ start

/** The separate RL Map Loader app was used on this computer: keep its folder, favorites and pictures (once). */
async function takeOverLoader() {
  const { data } = useStore.getState();
  if (data.settings.mapsImported) return;
  const old = data.settings.mapsDir ? null : await window.rlj.mapsLegacy().catch(() => null);
  useStore.getState().mutate((d) => {
    const s = d.settings;
    s.mapsImported = true;
    if (!old?.dir) return;
    s.mapsDir = old.dir;
    s.mapHotkey = old.hotkey;
    s.mapRestoreOnExit = old.restoreOnExit;
    s.mapSort = old.sort;
    s.mapFavorites = old.favorites;
    s.mapImages = old.images;
    if (!s.rlInstallDir && old.installDir) s.mapsInstallDir = old.installDir;
    notify(d, {
      kind: 'info',
      title: 'Your maps are in RL Journal NewPath now',
      body: 'The folder, favorites and pictures of RL Map Loader were taken over. Close that app: only one of them can use the shortcut.',
    });
  });
  if (old?.dir) useStore.getState().toast({ kind: 'success', title: 'Your maps are in RL Journal NewPath now', body: 'Taken over from RL Map Loader. You can close and uninstall that app.', view: { name: 'maps' } });
}

export function startMaps() {
  void window.rlj.mapsGet().then((s) => useStore.setState({ maps: s }));
  window.rlj.onMapsState(onMapsState);
  window.rlj.onOverlayAnswer(({ id, yes }) => {
    if (useStore.getState().prompt?.id === id) answerPrompt(yes);
  });
  updateInside(useStore.getState().liveStatus);
  useStore.subscribe((s, prev) => {
    if (s.liveStatus !== prev.liveStatus) updateInside(s.liveStatus);
    if (prev.timer && !s.timer) onTimerGone();
  });
  setInterval(() => freeplayTick(), 1000);
  void takeOverLoader();
}
