// The map loader: workshop maps in Rocket League without Steam. A map is put in place of Underpass and played in
// Training → Free Play → Underpass.
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { EllipsisVertical, Folder, FolderOpen, Gamepad2, Image, ImageOff, LoaderCircle, Map as MapIcon, Plus, RefreshCw, RotateCcw, Search, Star, Target, TriangleAlert, X } from 'lucide-react';
import { useStore } from '../store';
import { fmtSize, OPEN_UNDERPASS, searchMaps, sortMaps, type MapItem, type MapSort, type MapsState } from '../../shared/maps';
import { DEFAULT_SETTINGS } from '../lib/journal';
import { trainingsOf } from '../lib/maps';
import { shortcutLabel } from '../lib/shortcut';
import { plural } from '../lib/format';
import { confirmDialog, EmptyState, Segmented, Toggle } from '../components/ui';
import { otherShortcuts, ShortcutInput } from '../components/ShortcutInput';
import { SortMenu } from '../components/SortMenu';
import { MapThumb, MapTrainingsModal } from '../components/TrainingPlace';

const SORTS: { value: MapSort; label: string; hint: string }[] = [
  { value: 'name', label: 'A–Z', hint: 'By name, favorites first' },
  { value: 'recent', label: 'Newest', hint: 'Latest files first' },
  { value: 'size', label: 'Largest', hint: 'Biggest files first' },
];
const MAP_FILE = /\.(upk|udk|zip)$/i;
const IMAGE_FILE = /\.(png|jpe?g|jfif|webp|bmp|gif)$/i;

const toast = (t: Parameters<ReturnType<typeof useStore.getState>['toast']>[0]) => useStore.getState().toast(t);
const setSettings = (fn: (s: ReturnType<typeof useStore.getState>['data']['settings']) => void) => useStore.getState().mutate((d) => fn(d.settings));

async function chooseMapsDir() {
  const dir = await window.rlj.mapsChooseDir();
  if (!dir) return false;
  setSettings((s) => void (s.mapsDir = dir));
  return true;
}

async function chooseGameDir() {
  const pick = await window.rlj.statsApiChooseDir();
  if (!pick) return;
  if (!pick.dir) {
    toast({ kind: 'error', title: 'No Rocket League install there', body: `Pick the folder named “rocketleague” (it has TAGame inside). You picked: ${pick.picked}` });
    return;
  }
  setSettings((s) => void (s.mapsInstallDir = pick.dir!));
}

async function restoreOriginal() {
  let res = await window.rlj.mapsRestore();
  if (res.code === 'outdated') {
    const ok = await confirmDialog({
      title: 'Put back an older original?',
      body: `${res.message} It’s safer to verify the game’s files in the Epic Games Launcher or Steam, which downloads the right one.`,
      confirmLabel: 'Put it back anyway',
      danger: true,
    });
    if (!ok) return;
    res = await window.rlj.mapsRestore(true);
  }
  if (res.ok) toast({ kind: 'success', title: 'The original Underpass is back' });
  else toast({ kind: 'error', title: 'Underpass wasn’t restored', body: res.message });
}

async function addFiles(files: string[]) {
  if (!files.length) return;
  const res = await window.rlj.mapsImport(files);
  if (res.conflicts.length) {
    const ok = await confirmDialog({
      title: `Replace ${plural(res.conflicts.length, 'map')}?`,
      body: `Already in your maps folder: ${res.conflicts.map((c) => c.name).join(', ')}.`,
      confirmLabel: 'Replace',
    });
    if (ok) {
      const more = await window.rlj.mapsImport(
        res.conflicts.map((c) => c.source),
        true,
      );
      res.added.push(...more.added);
    }
  }
  if (res.added.length) toast({ kind: 'success', title: `${plural(res.added.length, 'map')} added` });
  if (res.skipped.length) toast({ kind: 'info', title: 'Not a map', body: `Skipped: ${res.skipped.join(', ')}. Maps are .upk or .udk files (or a .zip with one inside).` });
}

async function saveImage(pick: Promise<{ map: string; image: string } | null>) {
  const res = await pick.catch(() => null);
  if (res) setSettings((s) => void (s.mapImages = { ...s.mapImages, [res.map]: res.image }));
}

export function MapsPage() {
  const maps = useStore((s) => s.maps);
  const settings = useStore((s) => s.data.settings);
  const [query, setQuery] = useState('');
  const [trainings, setTrainings] = useState<string | null>(null);
  const [drop, setDrop] = useState<'' | 'page' | string>('');
  const list = searchMaps(sortMaps(maps.maps, settings.mapSort), query);
  const forTrainings = maps.maps.find((m) => m.id === trainings);
  // Files changed while the page was closed (or the game updated).
  useEffect(() => void window.rlj.mapsRefresh(), []);

  const dropped = (e: DragEvent) => {
    e.preventDefault();
    const over = drop;
    setDrop('');
    const files = [...e.dataTransfer.files].map((f) => window.rlj.pathForFile(f)).filter(Boolean);
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-map]')?.dataset.map ?? over;
    const image = files.find((f) => IMAGE_FILE.test(f));
    if (image && files.length === 1 && card && card !== 'page') return void saveImage(window.rlj.mapsSetImage(card, image));
    if (!maps.dirOk) return;
    void addFiles(files.filter((f) => MAP_FILE.test(f)));
  };

  return (
    <div
      className="page maps-page"
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        const card = (e.target as HTMLElement).closest<HTMLElement>('[data-map]')?.dataset.map;
        setDrop(card ?? 'page');
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrop('')}
      onDrop={dropped}
    >
      <div className="page-header">
        <div>
          <h1>Maps</h1>
          <div className="subtitle">Play workshop maps in Free Play, and give each training its own map.</div>
        </div>
        {maps.dirOk && (
          <div className="actions">
            <button className="btn" onClick={() => void window.rlj.mapsOpenDir()} title={maps.dir}>
              <FolderOpen size={15} /> Maps folder
            </button>
            <button className="btn primary" onClick={async () => addFiles(await window.rlj.mapsPickFiles())}>
              <Plus size={16} /> Add maps
            </button>
          </div>
        )}
      </div>

      {!settings.mapsDir ? (
        <EmptyState
          icon={<MapIcon size={30} />}
          title="Set up your maps"
          body="Choose the folder you keep your workshop maps in (.upk or .udk files, or an empty folder to start with). RL Journal NewPath loads one in place of Underpass, and you play it in Training → Free Play → Underpass. Only you see it; online games aren’t affected."
          action={
            <button className="btn primary" onClick={() => void chooseMapsDir()}>
              <FolderOpen size={15} /> Choose a folder
            </button>
          }
        />
      ) : (
        <>
          <Hero maps={maps} />
          {!maps.dirOk && !maps.scanning ? (
            <div className="callout warn" style={{ marginTop: 14 }}>
              <TriangleAlert size={16} />
              <div>
                <b>Your maps folder isn’t there:</b> {settings.mapsDir}. Connect its drive, or{' '}
                <button className="crumb-btn" onClick={() => void chooseMapsDir()}>
                  choose another folder
                </button>
                .
              </div>
            </div>
          ) : (
            <>
              <div className="maps-tools">
                <label className="input-icon">
                  <Search size={15} />
                  <input className="input" placeholder="Search maps…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
                </label>
                <span className="muted small">{query ? `${list.length} of ${maps.maps.length}` : plural(maps.maps.length, 'map')}</span>
                <span className="spacer" />
                <SortMenu value={settings.mapSort} options={SORTS} onChange={(v) => setSettings((s) => void (s.mapSort = v))} title="Sort maps" />
                <button className="icon-btn" title="Look for new maps" aria-label="Refresh" onClick={() => void window.rlj.mapsRefresh()}>
                  <RefreshCw size={15} className={maps.scanning ? 'spin' : ''} />
                </button>
              </div>
              {list.length ? (
                <div className="maps-grid">
                  {list.map((m) => (
                    <MapCard key={m.id} map={m} maps={maps} dropping={drop === m.id} onTrainings={() => setTrainings(m.id)} />
                  ))}
                </div>
              ) : (
                !maps.scanning && (
                  <div className="card muted small" style={{ textAlign: 'center', padding: 30 }}>
                    {maps.maps.length ? 'No map with that name.' : 'No maps here yet. Drop .upk, .udk or .zip files on this page, or press Add maps.'}
                  </div>
                )
              )}
            </>
          )}
          <MapSettings maps={maps} />
        </>
      )}
      {drop === 'page' && maps.dirOk && (
        <div className="maps-drop">
          <Plus size={18} /> Drop to add to your maps
        </div>
      )}
      {forTrainings && <MapTrainingsModal map={forTrainings} onClose={() => setTrainings(null)} />}
    </div>
  );
}

/** What's in Underpass now, and what's being loaded. */
function Hero({ maps }: { maps: MapsState }) {
  const job = maps.job;
  const loaded = maps.maps.find((m) => m.id === maps.loadedId);
  const active = job && (job.phase === 'copying' || job.phase === 'waiting') ? maps.maps.find((m) => m.id === job.mapId) : undefined;
  const shown = active ?? loaded;
  const game = (
    <button className="btn small" onClick={() => void chooseGameDir()}>
      <Gamepad2 size={14} /> Choose the Rocket League folder
    </button>
  );
  let tone = '';
  let title: ReactNode = 'Original Underpass';
  let text: ReactNode = `Load a map, then open ${OPEN_UNDERPASS} in the game.`;
  let action: ReactNode = null;
  if (job?.phase === 'copying') [title, text] = [`Loading ${job.name}…`, `${Math.round(job.progress * 100)}%`];
  else if (job?.phase === 'waiting') [tone, title, text] = ['wait', `${job.name} is waiting`, 'Rocket League has Underpass open. Leave Free Play (back to the main menu) and it’s loaded by itself.'];
  else if (job?.phase === 'error') [tone, title, text] = ['error', `${job.name} wasn’t loaded`, job.message];
  else if (maps.underpass === 'no-game') [tone, title, text, action] = ['error', 'Rocket League not found', 'Maps are loaded into the game’s folder.', game];
  else if (maps.underpass === 'custom')
    [tone, title, text] = [
      'ok',
      loaded?.name ?? `Another map${maps.customSize ? ` (${fmtSize(maps.customSize)})` : ''}`,
      loaded ? `Loaded. Open it in the game: ${OPEN_UNDERPASS}.` : 'It’s in place of Underpass, but it isn’t in your maps folder.',
    ];
  else if (maps.underpass === 'missing')
    [tone, title, text] = ['error', 'Underpass is missing', 'Verify the game’s files in the Epic Games Launcher or Steam. Loading a map works too, as long as the original was saved.'];
  else if (maps.underpass === 'outdated')
    [tone, title, text] = ['wait', 'Underpass is from an older game version', 'The game can crash opening it. Verify the game’s files in the Epic Games Launcher or Steam. Your maps still load.'];
  const busy = job?.phase === 'copying' || job?.phase === 'waiting';
  return (
    <div className={`card maps-hero ${tone}`}>
      <MapThumb map={shown} name={shown?.name ?? 'Underpass'} className="hero" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="mh-label">In Underpass now</div>
        <div className="mh-title">{title}</div>
        <div className="text-2 small">{text}</div>
        {job?.phase === 'copying' && (
          <div className="progress" style={{ marginTop: 10, maxWidth: 420 }}>
            <div style={{ width: `${job.progress * 100}%` }} />
          </div>
        )}
        {action && <div style={{ marginTop: 10 }}>{action}</div>}
      </div>
      {busy ? (
        <button className="btn small ghost" onClick={() => void window.rlj.mapsCancel()}>
          <X size={14} /> Cancel
        </button>
      ) : (
        maps.underpass === 'custom' && (
          <button className="btn small" disabled={maps.restoring} onClick={() => void restoreOriginal()}>
            <RotateCcw size={14} className={maps.restoring ? 'spin' : ''} /> Restore the original
          </button>
        )
      )}
    </div>
  );
}

function MapCard({ map, maps, dropping, onTrainings }: { map: MapItem; maps: MapsState; dropping: boolean; onTrainings: () => void }) {
  const data = useStore((s) => s.data);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [menu]);
  const loaded = maps.loadedId === map.id;
  const job = maps.job?.mapId === map.id && (maps.job.phase === 'copying' || maps.job.phase === 'waiting') ? maps.job : null;
  const uses = trainingsOf(data, map, maps.maps);
  const favorite = () =>
    setSettings((s) => {
      const key = map.path.toLowerCase();
      s.mapFavorites = map.favorite ? s.mapFavorites.filter((f) => f.toLowerCase() !== key) : [...s.mapFavorites, map.path];
    });
  const load = () => void window.rlj.mapsLoad(map.id, 'app');
  const item = (icon: ReactNode, label: string, act: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setMenu(false);
        act();
      }}
    >
      {icon} {label}
    </button>
  );
  return (
    <div
      className={`map-card ${loaded ? 'loaded' : ''} ${dropping ? 'dropping' : ''}`}
      data-map={map.id}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu(true);
      }}
    >
      <div className="mc-pic" onDoubleClick={load}>
        <MapThumb map={map} name={map.name} />
        {loaded && <span className="mc-loaded">Loaded</span>}
        <button className={`mc-star ${map.favorite ? 'on' : ''}`} onClick={favorite} title={map.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-label={map.favorite ? 'Remove from favorites' : 'Add to favorites'}>
          <Star size={15} fill={map.favorite ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="mc-body">
        <div className="mc-name ellipsis" title={`${map.name}\n${map.file}${map.desc ? `\n\n${map.desc}` : ''}`}>
          {map.name}
        </div>
        <div className="tiny muted ellipsis">
          {[map.author && `by ${map.author}`, fmtSize(map.size)].filter(Boolean).join(' · ')}
        </div>
        <button className="mc-uses" onClick={onTrainings} title="Choose the trainings that use this map">
          <Target size={12} />
          <span className="ellipsis">{uses.length ? uses.map((a) => a.name).join(', ') : 'Use for a training'}</span>
        </button>
        <div className="row" style={{ gap: 6 }}>
          <button className={`btn small ${loaded ? '' : 'primary'}`} style={{ flex: 1 }} disabled={loaded || !!job || maps.underpass === 'no-game'} onClick={load}>
            {job ? <LoaderCircle size={14} className="spin" /> : null}
            {job ? (job.phase === 'waiting' ? 'Waiting…' : 'Loading…') : loaded ? 'Loaded' : 'Load map'}
          </button>
          <div className="mc-menu" ref={ref}>
            <button className="icon-btn" title="More" aria-label={`More for ${map.name}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
              <EllipsisVertical size={15} />
            </button>
            {menu && (
              <div className="sort-pop map-pop" role="menu">
                {item(<Star size={14} />, map.favorite ? 'Remove from favorites' : 'Add to favorites', favorite)}
                {item(<Target size={14} />, 'Use for a training…', onTrainings)}
                {item(<Image size={14} />, 'Choose a picture…', () => void saveImage(window.rlj.mapsPickImage(map.id)))}
                {map.imageIsCustom &&
                  item(<ImageOff size={14} />, 'Reset the picture', () =>
                    setSettings((s) => {
                      s.mapImages = Object.fromEntries(Object.entries(s.mapImages).filter(([k]) => k.toLowerCase() !== map.path.toLowerCase()));
                    }),
                  )}
                {item(<Folder size={14} />, 'Show in its folder', () => void window.rlj.mapsReveal(map.id))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function MapSettings({ maps }: { maps: MapsState }) {
  const settings = useStore((s) => s.data.settings);
  const own = !!settings.mapsInstallDir;
  const linux = window.rlj.platform === 'linux';
  return (
    <>
      <div className="section-title">
        <h2>
          <MapIcon size={15} /> Map settings
        </h2>
      </div>
      <div className="card">
        <div className="row between setting-row">
          <div>
            <div style={{ fontWeight: 500 }}>When a training with a map starts</div>
            <div className="muted small">
              {settings.trainingMaps === 'load'
                ? 'Its map is loaded right away, also when a routine moves on to it. The overlay tells you when to open it.'
                : settings.trainingMaps === 'ask'
                  ? 'The overlay asks before loading its map, also when a routine moves on to it.'
                  : 'Nothing happens by itself. You can still load its map from the routine.'}{' '}
              Rocket League doesn’t let apps start Free Play, so you open it yourself.
            </div>
          </div>
          <div style={{ flexShrink: 0 }}>
            <Segmented
              value={settings.trainingMaps}
              onChange={(v) => setSettings((s) => void (s.trainingMaps = v))}
              options={[
                { value: 'load', label: 'Load it' },
                { value: 'ask', label: 'Ask me' },
                { value: 'off', label: 'Nothing' },
              ]}
            />
          </div>
        </div>
        <div className="row between setting-row">
          <div>
            <div style={{ fontWeight: 500 }}>In-game map picker</div>
            <div className="muted small">
              Opens your maps over the game. Works in {linux ? 'Borderless and Fullscreen' : 'Borderless or Windowed mode'}.{' '}
              <button className="crumb-btn" onClick={() => void window.rlj.pickerToggle()}>
                Open it now
              </button>
            </div>
            {maps.dirOk && !maps.hotkeyOk && maps.hotkey && (
              <div className="tiny down" style={{ marginTop: 4 }}>
                {shortcutLabel(maps.hotkey)} is used by another app. If that’s RL Map Loader, close it; otherwise pick another key.
              </div>
            )}
          </div>
          <ShortcutInput value={settings.mapHotkey} defaultValue={DEFAULT_SETTINGS.mapHotkey} onChange={(v) => setSettings((s) => void (s.mapHotkey = v))} other={otherShortcuts(settings, 'mapHotkey')} />
        </div>
        <Toggle
          title="Put the original Underpass back when RL Journal NewPath quits"
          desc="Closing the window to the tray doesn’t count as quitting. The original is always kept, so you can also restore it above."
          on={settings.mapRestoreOnExit}
          onChange={(v) => setSettings((s) => void (s.mapRestoreOnExit = v))}
        />
        <div className="row between setting-row">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 500 }}>Maps folder</div>
            <div className="muted small ellipsis" title={settings.mapsDir}>
              {settings.mapsDir}
            </div>
          </div>
          <button className="btn small" onClick={() => void chooseMapsDir()}>
            Change
          </button>
        </div>
        <div className="row between setting-row">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 500 }}>Rocket League folder</div>
            <div className="muted small ellipsis" title={maps.installDir}>
              {maps.installDir || 'Not found'}
            </div>
          </div>
          <div className="row" style={{ gap: 4 }}>
            {own && (
              <button className="icon-btn" title="Find it automatically again" aria-label="Find it automatically again" onClick={() => setSettings((s) => void delete s.mapsInstallDir)}>
                <RotateCcw size={14} />
              </button>
            )}
            <button className="btn small" onClick={() => void chooseGameDir()}>
              Change
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
