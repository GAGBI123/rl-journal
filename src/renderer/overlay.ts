// In-game timer overlay: shows the running timer and lets you pause / resume it. For an amount
// (routine amount item) it shows how many to do and a done button. A timer auto-next moved to shows
// as "ready" until it's started; a countdown that reached 0 flashes at 0:00 until done is pressed.
// Below the timer: a prompt (track this Free Play? · a training's map being loaded).
import type { OverlayPrompt } from '../shared/prompt';
import { displayMs, elapsedMs, fmtClock, fmtCount, isCount, isCountUp, isEnded, isReady, isRunning, isWaitingForGame, type TimerState } from '../shared/timer';

const $ = (id: string) => document.getElementById(id)!;
const PAUSE = '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';

const PLUS5 = '<span class="plus">+5</span>';

let timer: TimerState | null = null;
/** The app says the routine item of this timer can be skipped. */
let skippable = false;

function render() {
  const pill = $('pill');
  if (!timer) {
    pill.classList.add('hidden');
    return;
  }
  pill.classList.remove('hidden');
  const count = isCount(timer);
  const ended = isEnded(timer);
  $('skip').classList.toggle('hidden', !skippable || ended);
  const ready = isReady(timer);
  pill.classList.toggle('count', count);
  pill.classList.toggle('ended', ended);
  pill.classList.toggle('ready', ready);
  $('toggle').classList.toggle('hidden', count);
  if (count) {
    pill.classList.remove('paused');
    pill.style.setProperty('--c', timer.color ?? '#3b82f6');
    $('label').textContent = timer.label;
    $('time').textContent = fmtCount(timer.amount);
    const state = $('state');
    state.textContent = 'PRESS ✓ WHEN DONE';
    state.classList.add('sw');
    state.classList.remove('hidden');
    ($('bar') as HTMLDivElement).style.width = '0%';
    $('done').title = 'Done: tick it off (and start the next item)';
    $('done').setAttribute('aria-label', 'Done: tick it off');
    return;
  }
  if (ended) {
    pill.classList.remove('paused');
    pill.style.setProperty('--c', timer.color ?? '#3b82f6');
    $('label').textContent = timer.label;
    $('time').textContent = '0:00';
    const state = $('state');
    state.textContent = 'DONE · ✓ LOG · +5 MORE';
    state.classList.add('sw');
    state.classList.remove('hidden');
    ($('bar') as HTMLDivElement).style.width = '100%';
    ($('bar') as HTMLDivElement).style.opacity = '1';
    $('done').title = 'Log it';
    $('done').setAttribute('aria-label', 'Log the finished timer');
    // ▶ becomes "+5": five more minutes (the pause shortcut does the same).
    const add = $('toggle');
    if (add.innerHTML !== PLUS5) add.innerHTML = PLUS5;
    add.title = 'Add 5 more minutes';
    return;
  }
  const running = isRunning(timer);
  pill.classList.toggle('paused', !running && !ready);
  pill.style.setProperty('--c', timer.color ?? '#3b82f6');
  $('label').textContent = timer.label;
  const up = isCountUp(timer);
  $('time').textContent = fmtClock(displayMs(timer));
  // Paused shows PAUSED; a running stopwatch shows STOPWATCH so it's clear the time counts up.
  const state = $('state');
  state.textContent = ready ? 'READY · PRESS ▶' : running ? 'STOPWATCH' : isWaitingForGame(timer) ? 'WAITING FOR GAME' : timer.pausedBy === 'away' ? 'PAUSED · OUT OF GAME' : 'PAUSED';
  state.classList.toggle('sw', running);
  state.classList.toggle('rd', ready);
  state.classList.toggle('hidden', running && !up);
  const pct = up ? 100 : Math.min(100, (elapsedMs(timer) / Math.max(1, timer.durationMs)) * 100);
  ($('bar') as HTMLDivElement).style.width = `${pct}%`;
  ($('bar') as HTMLDivElement).style.opacity = up ? '0.35' : '1';
  $('done').title = up ? 'Stop and log the time' : 'Finish now and log the time so far';
  $('done').setAttribute('aria-label', 'Stop and log the time');
  const btn = $('toggle');
  const icon = running ? PAUSE : PLAY;
  if (btn.innerHTML !== icon) btn.innerHTML = icon;
  btn.title = ready ? 'Start' : running ? 'Pause' : 'Resume';
}

const ICONS: Record<OverlayPrompt['tone'], string> = {
  ask: '<path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.6-3 4.2"/><path d="M12 17.8v.01"/>',
  busy: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',
  wait: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ok: '<path d="M20 6.5 9.5 17 4 11.5"/>',
  error: '<path d="M12 7v6"/><path d="M12 17v.01"/><circle cx="12" cy="12" r="9.5"/>',
};

function renderPrompt(p: OverlayPrompt | null) {
  const el = $('prompt');
  el.classList.toggle('hidden', !p);
  if (!p) return;
  if (el.dataset.id !== p.id) {
    // A new prompt slides in again.
    el.dataset.id = p.id;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }
  el.className = `prompt ${p.tone} ${p.accept ? 'asks' : ''}`;
  const icon = `<svg viewBox="0 0 24 24">${ICONS[p.tone]}</svg>`;
  if (el.dataset.tone !== p.tone) {
    el.dataset.tone = p.tone;
    $('p-icon').innerHTML = icon;
  }
  $('p-title').textContent = p.title;
  $('p-body').textContent = p.body ?? '';
  $('p-body').classList.toggle('hidden', !p.body);
  $('p-hint').textContent = p.hint ?? '';
  $('p-hint').classList.toggle('hidden', !p.hint);
  $('p-bar').classList.toggle('hidden', p.progress === undefined);
  ($('p-bar').firstElementChild as HTMLDivElement).style.width = `${Math.round((p.progress ?? 0) * 100)}%`;
  $('p-yes').classList.toggle('hidden', !p.accept);
  $('p-no').classList.toggle('hidden', !p.accept);
  $('p-yes').title = p.accept ?? '';
}

// React on press, not click: while the game has focus it can swallow the mouse release. Every event
// that can carry the press is handled; the main process ignores the repeats (one press = one action).
function onPress(id: string, act: () => void) {
  const press = (e: Event) => {
    e.preventDefault();
    act();
  };
  for (const ev of ['pointerdown', 'mousedown', 'click'] as const) $(id).addEventListener(ev, press);
}
onPress('toggle', () => void window.rlj.overlayPress('toggle'));
onPress('done', () => void window.rlj.overlayPress('finish'));
onPress('skip', () => void window.rlj.overlayPress('skip'));
window.rlj.onOverlaySkippable((on) => {
  skippable = !!on;
  render();
});
onPress('p-yes', () => void window.rlj.pressOverlayPrompt(true));
onPress('p-no', () => void window.rlj.pressOverlayPrompt(false));

// Flash the button when a press arrives (also from the shortcut), so it's clear it was received.
window.rlj.onOverlayFlash((action) => {
  const el = $(action === 'finish' ? 'done' : action === 'skip' ? 'skip' : 'toggle');
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
});

window.rlj.onOverlayHint((hint) => {
  $('hint').textContent = hint;
  $('hint').classList.toggle('hidden', !hint);
});

window.rlj.onOverlayPrompt(renderPrompt);
// Bigger or smaller overlay (Settings → Timer): the window is resized and the page zooms to match.
window.rlj.onOverlayScale((scale) => {
  if (typeof scale === 'number' && scale > 0) document.documentElement.style.setProperty('zoom', String(scale));
});

window.rlj.onTimerState((t) => {
  timer = t;
  render();
});
void window.rlj.timerGet().then((t) => {
  timer = t;
  render();
});
setInterval(render, 250);
