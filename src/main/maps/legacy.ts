// The separate RL Map Loader app: its settings are taken over once, and its saved original Underpass counts
// as a backup. Nothing of it is ever changed.
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LegacyLoaderSettings, MapSort } from '../../shared/maps';

export interface LegacyDirs {
  /** settings.json */
  config: string;
  /** Backup\Labs_Underpass_P.upk + loaded-map.txt */
  backup: string;
}

export function legacyDirs(): LegacyDirs {
  const home = os.homedir();
  const config = process.platform === 'win32' ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming') : process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  const local = process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local') : process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return { config: path.join(config, 'RLMapLoader'), backup: path.join(local, 'RLMapLoader', 'Backup') };
}

const KEYS: Record<string, string> = {
  Escape: 'Esc', Return: 'Enter', Back: 'Backspace', PageUp: 'PageUp', Prior: 'PageUp', PageDown: 'PageDown', Next: 'PageDown',
  Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', Space: 'Space', Tab: 'Tab', Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right',
  Oem3: '`', OemTilde: '`', OemMinus: '-', OemPlus: '=', Scroll: 'Scrolllock', Snapshot: 'PrintScreen',
};

/** The loader's shortcut (WPF key name + modifier flags) as an Electron one; F3 when it can't be told. */
export function legacyHotkey(name: unknown, modifiers: unknown): string {
  const k = typeof name === 'string' ? name : '';
  const key = /^F([1-9]|1\d|2[0-4])$/.test(k) || /^[A-Z]$/.test(k) ? k : /^D\d$/.test(k) ? k[1] : /^NumPad\d$/.test(k) ? `num${k[6]}` : KEYS[k];
  if (!key) return 'F3';
  const m = typeof modifiers === 'number' ? modifiers : 0;
  return [m & 2 && 'Control', m & 1 && 'Alt', m & 4 && 'Shift', m & 8 && 'Super', key].filter(Boolean).join('+');
}

/** The loader's settings, or null when it was never set up here. */
export function readLegacySettings(configDir: string): LegacyLoaderSettings | null {
  try {
    const s = JSON.parse(readFileSync(path.join(configDir, 'settings.json'), 'utf8').replace(/^\uFEFF/, ''));
    const dir = typeof s?.MapsPath === 'string' ? s.MapsPath : '';
    if (!dir || !existsSync(dir)) return null;
    const cooked = typeof s.CookedPath === 'string' ? s.CookedPath : '';
    const sorts: Record<string, MapSort> = { Name: 'name', Newest: 'recent', Date: 'recent', Size: 'size' };
    return {
      dir,
      installDir: cooked && existsSync(cooked) ? path.dirname(path.dirname(path.resolve(cooked))) : '',
      hotkey: legacyHotkey(s.HotkeyKey, s.HotkeyModifiers),
      restoreOnExit: s.RestoreOnExit !== false,
      sort: sorts[s.SortMode] ?? 'name',
      favorites: Array.isArray(s.Favorites) ? s.Favorites.filter((f: unknown) => typeof f === 'string') : [],
      images: s.CustomImages && typeof s.CustomImages === 'object' ? Object.fromEntries(Object.entries(s.CustomImages).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {},
    };
  } catch {
    return null;
  }
}
