// Workshop maps (the map loader): shared by the main process, the app window and the in-game map picker.

/**
 * What's in Rocket League's Underpass file. 'outdated' = an original from an older game version (the game can
 * crash opening it); 'no-game' = the game folder isn't known.
 */
export type UnderpassState = 'no-game' | 'original' | 'custom' | 'missing' | 'outdated';

export interface MapItem {
  /** Stable id made from the file's path. */
  id: string;
  path: string;
  /** File name, e.g. "AirDribble_Challenge.upk". */
  file: string;
  name: string;
  /** "UPK" / "UDK" */
  ext: string;
  size: number;
  modified: number;
  /** Address of its picture (served by the app), if it has one. */
  image?: string;
  /** The picture was chosen by the user. */
  imageIsCustom?: boolean;
  author?: string;
  desc?: string;
  favorite?: boolean;
}

/** Who asked for a map: the Maps page, the in-game picker, or a training that uses it. */
export type MapLoadSource = 'app' | 'picker' | 'training';

export interface MapJob {
  id: string;
  mapId: string;
  name: string;
  source: MapLoadSource;
  /** 'waiting' = Rocket League has Underpass open; it's swapped in as soon as the player leaves Free Play. */
  phase: 'copying' | 'waiting' | 'done' | 'error';
  /** 0–1 while copying. */
  progress: number;
  message?: string;
}

export interface MapsState {
  /** The maps folder ('' = not set up). */
  dir: string;
  dirOk: boolean;
  /** The Rocket League install the maps are loaded into. */
  installDir: string;
  underpass: UnderpassState;
  /** The map of the library that's in Underpass now. */
  loadedId?: string;
  /** Size of a loaded custom map that isn't in the library. */
  customSize?: number;
  maps: MapItem[];
  scanning: boolean;
  job: MapJob | null;
  restoring?: boolean;
  /** The in-game picker's shortcut and whether it could be registered. */
  hotkey: string;
  hotkeyOk: boolean;
  sort: MapSort;
}

export const EMPTY_MAPS: MapsState = {
  dir: '',
  dirOk: false,
  installDir: '',
  underpass: 'no-game',
  maps: [],
  scanning: false,
  job: null,
  hotkey: '',
  hotkeyOk: false,
  sort: 'name',
};

export type MapSort = 'name' | 'recent' | 'size';

/** Settings of the map loader the main process needs. */
export interface MapsConfig {
  dir: string;
  installDir: string;
  hotkey: string;
  restoreOnExit: boolean;
  sort: MapSort;
  favorites: string[];
  /** The user's own pictures, by map path. */
  images: Record<string, string>;
}

/** Settings found in the separate RL Map Loader app (they're taken over once). */
export interface LegacyLoaderSettings {
  dir: string;
  installDir: string;
  hotkey: string;
  restoreOnExit: boolean;
  sort: MapSort;
  favorites: string[];
  images: Record<string, string>;
}

/** Favorites first, then the chosen order. */
export function sortMaps(maps: MapItem[], sort: MapSort): MapItem[] {
  const byName = (a: MapItem, b: MapItem) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  return [...maps].sort(
    (a, b) =>
      Number(!!b.favorite) - Number(!!a.favorite) ||
      (sort === 'recent' ? b.modified - a.modified : sort === 'size' ? b.size - a.size : 0) ||
      byName(a, b),
  );
}

export function searchMaps(maps: MapItem[], query: string): MapItem[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return maps;
  return maps.filter((m) => {
    const text = `${m.name} ${m.file} ${m.author ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** 81 MB · 1.2 GB */
export function fmtSize(bytes: number) {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1000) return `${(mb / 1024).toFixed(1)} GB`;
  return mb >= 10 ? `${Math.round(mb)} MB` : `${Math.max(0.1, mb).toFixed(1)} MB`;
}

/** How to get into a loaded map. */
export const OPEN_UNDERPASS = 'Training → Free Play → Underpass';

/** A key the map picker got while it's open without the focus (Linux): a move, Enter, Backspace or a character. */
export type PickerKey = 'Up' | 'Down' | 'PageUp' | 'PageDown' | 'Home' | 'End' | 'Enter' | 'Backspace' | { text: string };
