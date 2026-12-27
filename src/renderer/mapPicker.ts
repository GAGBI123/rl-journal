// The in-game map picker (F3): search, pick with the arrows, Enter loads the map into Underpass.
import { EMPTY_MAPS, fmtSize, OPEN_UNDERPASS, searchMaps, sortMaps, type MapItem, type MapSort, type MapsState } from '../shared/maps';
import { hueOf } from './lib/maps';

const $ = (id: string) => document.getElementById(id)!;
const search = $('search') as HTMLInputElement;
const list = $('list');

let state: MapsState = EMPTY_MAPS;
let sort: MapSort = 'name';
let selected = '';
let shown: MapItem[] = [];
/** The load started here, to close the picker when it's done. */
let mine = '';
let closing: ReturnType<typeof setTimeout> | null = null;

function render() {
  shown = searchMaps(sortMaps(state.maps, sort), search.value);
  if (!shown.some((m) => m.id === selected)) selected = shown[0]?.id ?? '';
  $('count').textContent = state.maps.length ? String(state.maps.length) : '';
  list.replaceChildren(
    ...(shown.length
      ? shown.map(row)
      : [el('div', 'empty', state.maps.length ? 'No map with that name.' : state.dirOk ? 'No maps in your maps folder yet. Add some on the Maps page of RL Journal NewPath.' : 'Choose your maps folder on the Maps page of RL Journal NewPath first.')]),
  );
  renderStatus();
}

function el(tag: string, cls: string, text = '') {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function row(m: MapItem) {
  const r = el('div', `row ${m.id === selected ? 'sel' : ''}`);
  r.dataset.id = m.id;
  r.setAttribute('role', 'option');
  r.setAttribute('aria-selected', String(m.id === selected));
  const thumb = el('div', 'thumb', m.name);
  thumb.style.setProperty('--h', String(hueOf(m.name)));
  if (m.image) {
    // In the row from the start: a lazy picture only loads once it's on the page (and near the view).
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onload = () => thumb.classList.add('pic');
    img.onerror = () => img.remove();
    img.src = m.image;
    thumb.append(img);
  }
  const text = el('div', 'text');
  const name = el('div', 'name');
  if (m.favorite) name.append(el('span', 'star', '★'));
  name.append(m.name);
  text.append(name, el('div', 'sub', [m.author && `by ${m.author}`, fmtSize(m.size)].filter(Boolean).join(' · ')));
  r.append(thumb, text);
  if (m.id === state.loadedId) r.append(el('span', 'on', 'LOADED'));
  r.addEventListener('click', () => select(m.id));
  r.addEventListener('dblclick', () => load());
  return r;
}

function select(id: string) {
  selected = id;
  for (const r of list.children) {
    const on = (r as HTMLElement).dataset.id === id;
    r.classList.toggle('sel', on);
    r.setAttribute('aria-selected', String(on));
    if (on) r.scrollIntoView({ block: 'nearest' });
  }
  renderStatus();
}

function renderStatus() {
  const box = $('status');
  const job = state.job;
  let tone = '';
  let text = '';
  if (job?.phase === 'copying') text = `Loading ${job.name}…`;
  else if (job?.phase === 'waiting') [tone, text] = ['wait', `Leave Free Play (back to the main menu): ${job.name} loads by itself then.`];
  else if (job?.phase === 'done') [tone, text] = ['ok', `✓ ${job.name} is loaded. ${OPEN_UNDERPASS}`];
  else if (job?.phase === 'error') [tone, text] = ['error', job.message ?? 'Loading the map failed.'];
  else if (state.underpass === 'no-game' && state.maps.length) [tone, text] = ['error', 'The Rocket League folder isn’t known yet. Choose it on the Maps page of RL Journal NewPath.'];
  box.className = `status ${tone} ${text ? '' : 'hidden'}`;
  $('status-text').textContent = text;
  $('bar').classList.toggle('hidden', job?.phase !== 'copying');
  ($('bar').firstElementChild as HTMLDivElement).style.width = `${Math.round((job?.progress ?? 0) * 100)}%`;
  const map = shown.find((m) => m.id === selected);
  const button = $('load') as HTMLButtonElement;
  button.disabled = !map || job?.phase === 'copying' || state.underpass === 'no-game';
  button.textContent = !map ? 'Load map' : map.id === state.loadedId ? `${map.name} is loaded` : `Load ${map.name}`;
}

async function load() {
  const map = shown.find((m) => m.id === selected);
  if (!map || state.underpass === 'no-game') return;
  mine = map.id;
  const job = await window.rlj.mapsLoad(map.id, 'picker');
  if (mine !== map.id) return;
  mine = '';
  // Show that it worked for a moment, then give the game back.
  if (job.phase === 'done') closing = setTimeout(() => void window.rlj.pickerHide(), 1100);
}

function move(by: number) {
  const i = shown.findIndex((m) => m.id === selected);
  const next = shown[Math.max(0, Math.min(shown.length - 1, i + by))];
  if (next) select(next.id);
}

document.addEventListener('keydown', (e) => {
  const step = (by: number) => {
    e.preventDefault();
    move(by);
  };
  if (e.key === 'ArrowDown') step(1);
  else if (e.key === 'ArrowUp') step(-1);
  else if (e.key === 'PageDown') step(6);
  else if (e.key === 'PageUp') step(-6);
  else if (e.key === 'Enter') {
    e.preventDefault();
    void load();
  } else if (e.key === 'Escape') void window.rlj.pickerHide();
  else if (document.activeElement !== search) search.focus();
});

// Open without the focus (Linux): the keys come from the app, and the header is dragged by hand.
let keepGameFocus = false;
window.rlj.onPickerKey((k) => {
  if (typeof k === 'object') {
    search.value += k.text;
    render();
  } else if (k === 'Backspace') {
    search.value = search.value.slice(0, -1);
    render();
  } else if (k === 'Enter') void load();
  else move({ Up: -1, Down: 1, PageUp: -6, PageDown: 6, Home: -1e6, End: 1e6 }[k]);
});

let dragging = false;
let dragFrame = 0;
document.querySelector('header')!.addEventListener('mousedown', (e) => {
  if (!keepGameFocus || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
  e.preventDefault();
  dragging = true;
  window.rlj.pickerDrag('start');
});
window.addEventListener('mousemove', () => {
  if (!dragging || dragFrame) return;
  dragFrame = requestAnimationFrame(() => {
    dragFrame = 0;
    if (dragging) window.rlj.pickerDrag('move');
  });
});
window.addEventListener('mouseup', () => {
  if (!dragging) return;
  dragging = false;
  window.rlj.pickerDrag('end');
});
search.addEventListener('input', render);
$('load').addEventListener('click', () => void load());
$('close').addEventListener('click', () => void window.rlj.pickerHide());

window.rlj.onMapsState((s) => {
  const { maps, loadedId, dirOk } = state;
  state = s;
  // Progress updates only change the status line; the list is rebuilt when it changed.
  if (maps !== s.maps && JSON.stringify(maps) !== JSON.stringify(s.maps)) render();
  else if (loadedId !== s.loadedId || dirOk !== s.dirOk) render();
  else renderStatus();
});

window.rlj.onPickerShown((info) => {
  if (closing) clearTimeout(closing);
  closing = null;
  keepGameFocus = !!info?.keepGameFocus;
  document.body.classList.toggle('keep-focus', keepGameFocus);
  search.readOnly = keepGameFocus;
  search.placeholder = keepGameFocus ? 'Type to search…' : 'Search maps…';
  search.value = '';
  void refresh(true);
  if (!keepGameFocus) search.focus();
});

async function refresh(jump: boolean) {
  state = await window.rlj.mapsGet();
  sort = state.sort;
  if (jump && state.loadedId) selected = state.loadedId;
  render();
  select(selected);
}
void refresh(true);
