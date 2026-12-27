// Finds the Rocket League install and enables the official Stats API in its ini file.
import { promises as fs, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { StatsApiSetupResult } from '../shared/model';
import { linuxRocketLeagueCandidates } from './rlInstallLinux';

const SECTION = '[TAGame.MatchStatsExporter_TA]';
/** The copy of the ini made before RL Journal NewPath changes it for the first time. */
const BACKUP_SUFFIX = '.rljournal.bak';
/** Epic's internal name for Rocket League. */
const EPIC_APP_NAME = 'Sugar';
const RL_NAME = /rocket\s*league/i;

/** True when `dir` is a Rocket League install folder (it has TAGame\Config). */
export function isRocketLeagueDir(dir: string | undefined | null): dir is string {
  return !!dir && existsSync(path.join(dir, 'TAGame', 'Config'));
}

const programData = () => process.env.ProgramData || process.env.PROGRAMDATA || 'C:\\ProgramData';
const readJson = async (file: string) => JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));

/** Rocket League install folders in Epic's list of installed apps (LauncherInstalled.dat). */
export function epicInstalledList(json: any): string[] {
  const list: any[] = Array.isArray(json?.InstallationList) ? json.InstallationList : [];
  return list
    .filter(
      (it) =>
        typeof it?.InstallLocation === 'string' &&
        it.InstallLocation &&
        (it.AppName === EPIC_APP_NAME || RL_NAME.test(path.win32.basename(it.InstallLocation))),
    )
    .map((it) => it.InstallLocation as string);
}

async function epicInstalls(): Promise<string[]> {
  const out: string[] = [];
  // Epic's list of installed apps. Newer launchers (installed per user) can leave the Manifests
  // folder below empty, but keep this list.
  try {
    out.push(...epicInstalledList(await readJson(path.join(programData(), 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat'))));
  } catch {
    /* no Epic */
  }
  // One manifest per installed game.
  const dir = path.join(programData(), 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  try {
    for (const f of await fs.readdir(dir)) {
      if (!f.endsWith('.item')) continue;
      try {
        const j = await readJson(path.join(dir, f));
        if ((j.AppName === EPIC_APP_NAME || RL_NAME.test(j.DisplayName ?? '')) && j.InstallLocation) out.push(j.InstallLocation);
      } catch {
        /* skip */
      }
    }
  } catch {
    /* no manifests */
  }
  return out;
}

async function steamInstalls(): Promise<string[]> {
  const roots = ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam'];
  const libs = new Set<string>(roots);
  for (const root of roots) {
    try {
      const vdf = await fs.readFile(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(m[1].replace(/\\\\/g, '\\'));
    } catch {
      /* no Steam here */
    }
  }
  return [...libs].map((l) => path.join(l, 'steamapps', 'common', 'rocketleague'));
}

/** Usual install folders, checked on every drive. */
const COMMON_FOLDERS = [
  'Program Files\\Epic Games\\rocketleague',
  'Epic Games\\rocketleague',
  'Games\\rocketleague',
  'Games\\Rocket League',
  'Games\\Epic Games\\rocketleague',
  'rocketleague',
  'Rocket League',
  'SteamLibrary\\steamapps\\common\\rocketleague',
  'Steam\\steamapps\\common\\rocketleague',
  'Games\\SteamLibrary\\steamapps\\common\\rocketleague',
  'Games\\Steam\\steamapps\\common\\rocketleague',
];

function commonInstalls(): string[] {
  const out: string[] = [];
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = `${letter}:\\`;
    if (!existsSync(root)) continue;
    for (const f of COMMON_FOLDERS) out.push(root + f);
  }
  return out;
}

export async function findRocketLeagueInstall(): Promise<string | null> {
  // Test profiles use a pretend install, never the real game.
  if (process.env.RLJ_RL_DIR) return isRocketLeagueDir(process.env.RLJ_RL_DIR) ? process.env.RLJ_RL_DIR : null;
  if (process.platform === 'linux') {
    return (await linuxRocketLeagueCandidates()).find((c) => isRocketLeagueDir(c)) ?? null;
  }
  const candidates = [...(await epicInstalls()), ...(await steamInstalls()), ...commonInstalls()];
  return candidates.find((c) => isRocketLeagueDir(c)) ?? null;
}

function subfolders(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

/**
 * The install folder for a folder the user picked: the folder itself, one it's inside (TAGame,
 * TAGame\Config, Binaries\Win64…) or one that holds it (E:\Games, …\Epic Games, a Steam library).
 * Null when there's no Rocket League install there.
 */
export function resolveInstallDir(picked: string | undefined | null): string | null {
  if (!picked) return null;
  const start = path.resolve(picked);
  let dir = start;
  for (let i = 0; i < 4; i++) {
    if (isRocketLeagueDir(dir)) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  const inside = ['rocketleague', 'Rocket League', path.join('Epic Games', 'rocketleague'), path.join('steamapps', 'common', 'rocketleague'), path.join('common', 'rocketleague')];
  for (const sub of inside) {
    const p = path.join(start, sub);
    if (isRocketLeagueDir(p)) return p;
  }
  const level1 = subfolders(start);
  const hit = level1.find((d) => isRocketLeagueDir(d));
  if (hit) return hit;
  for (const sub of level1) {
    const deeper = subfolders(sub).find((d) => RL_NAME.test(path.basename(d)) && isRocketLeagueDir(d));
    if (deeper) return deeper;
  }
  return null;
}

/** The install to use: the remembered or picked folder when it's (near) an install, else auto-detect. */
async function installFor(dir?: string): Promise<string | null> {
  return resolveInstallDir(dir) ?? (await findRocketLeagueInstall());
}

function configFile(installDir: string): string | null {
  const dir = path.join(installDir, 'TAGame', 'Config');
  for (const name of ['TAStatsAPI.ini', 'DefaultStatsAPI.ini']) {
    const p = path.join(dir, name);
    if (existsSync(p)) return p;
  }
  return null;
}

/** Set keys inside the Stats API section, keeping everything else intact. */
export function applyStatsApiSettings(ini: string, wanted: { PacketSendRate: number; Port: number; WebPort: number }) {
  const eol = ini.includes('\r\n') ? '\r\n' : '\n';
  const lines = ini.length ? ini.split(/\r?\n/) : [];
  let start = lines.findIndex((l) => l.trim().toLowerCase() === SECTION.toLowerCase());
  if (start === -1) {
    if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('');
    lines.push(SECTION);
    start = lines.length - 1;
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*\[.*\]\s*$/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const current: Record<string, string> = {};
  for (let i = start + 1; i < end; i++) {
    const m = lines[i].match(/^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/);
    if (m) current[m[1]] = m[2];
  }
  const rate = Number(current.PacketSendRate);
  const port = Number(current.Port);
  const webPort = Number(current.WebPort);
  const final = {
    PacketSendRate: rate > 0 ? rate : wanted.PacketSendRate,
    Port: port > 0 ? port : wanted.Port,
    WebPort: webPort > 0 ? webPort : wanted.WebPort,
  };
  if (final.Port === final.WebPort) final.Port = final.WebPort - 1;
  const section = lines.slice(start + 1, end).filter((l) => !/^\s*(PacketSendRate|Port|WebPort)\s*=/.test(l));
  while (section.length && section[section.length - 1].trim() === '') section.pop();
  const newSection = [
    ...section,
    `PacketSendRate=${final.PacketSendRate}`,
    `Port=${final.Port}`,
    `WebPort=${final.WebPort}`,
  ];
  const tail = lines.slice(end);
  const out = [...lines.slice(0, start + 1), ...newSection, ...(tail.length ? ['', ...tail] : [''])];
  return { text: out.join(eol), final, changed: rate <= 0 || !(webPort > 0) || !(port > 0) || isNaN(rate) };
}

export async function getStatsApiStatus(installDir?: string) {
  const dir = await installFor(installDir);
  if (!dir) return { found: false as const };
  const file = configFile(dir);
  if (!file) return { found: true as const, installDir: dir, file: null, enabled: false };
  const text = await fs.readFile(file, 'utf8').catch(() => '');
  const { final, changed } = applyStatsApiSettings(text, { PacketSendRate: 0, Port: 0, WebPort: 0 });
  return {
    found: true as const,
    installDir: dir,
    file,
    enabled: !changed && final.PacketSendRate > 0 && final.WebPort > 0,
    webPort: final.WebPort,
    packetSendRate: final.PacketSendRate,
  };
}

export async function setupStatsApi(installDir?: string): Promise<StatsApiSetupResult & { webPort?: number }> {
  const dir = await installFor(installDir);
  if (!dir) {
    return { ok: false, message: 'Rocket League install folder not found. Choose it manually (the folder that contains "TAGame").' };
  }
  const file = configFile(dir);
  if (!file) {
    return {
      ok: false,
      installDir: dir,
      path: path.join(dir, 'TAGame', 'Config'),
      message: 'No TAStatsAPI.ini or DefaultStatsAPI.ini found in TAGame\\Config. Update Rocket League, then try again.',
    };
  }
  const text = await fs.readFile(file, 'utf8');
  const { text: updated, final, changed } = applyStatsApiSettings(text, { PacketSendRate: 2, Port: 49123, WebPort: 49124 });
  if (!changed) {
    return { ok: true, installDir: dir, path: file, webPort: final.WebPort, message: `Stats API is already enabled (WebSocket port ${final.WebPort}).` };
  }
  try {
    const backup = file + BACKUP_SUFFIX;
    if (!existsSync(backup)) await fs.copyFile(file, backup);
    await fs.writeFile(file, updated, 'utf8');
  } catch (err: any) {
    const denied = err?.code === 'EPERM' || err?.code === 'EACCES';
    return {
      ok: false,
      installDir: dir,
      path: file,
      message: denied
        ? process.platform === 'win32'
          ? 'Windows blocked writing to the game folder. Run RL Journal NewPath as administrator once and try again, or edit the file manually.'
          : 'No permission to write to the game folder. Edit the file manually (see below).'
        : `Could not write the file: ${err?.message ?? err}`,
    };
  }
  return {
    ok: true,
    installDir: dir,
    path: file,
    webPort: final.WebPort,
    needsRestart: true,
    message: `Stats API enabled (WebSocket port ${final.WebPort}). Restart Rocket League for it to take effect.`,
  };
}

/**
 * The install to remember when none is yet (set up before 1.10.3, which began to remember it): one whose
 * Stats API is on, or off again but turned on by RL Journal NewPath before (its backup of the ini is still there, or
 * `usedBefore`: the journal knows a player the game reported). Null = nothing was ever set up here.
 */
export async function findSetUpInstall(usedBefore: boolean): Promise<string | null> {
  const dir = await findRocketLeagueInstall();
  const file = dir && configFile(dir);
  if (!dir || !file) return null;
  if (usedBefore || existsSync(file + BACKUP_SUFFIX)) return dir;
  const st = await getStatsApiStatus(dir);
  return st.found && st.enabled ? dir : null;
}

/**
 * Rocket League's updates put its Stats API ini back to "off" (a new season did, Dec 2026), and
 * then no game is logged. For an install the user set up in RL Journal NewPath, turn it back on.
 */
export async function ensureStatsApiOn(
  installDir: string,
): Promise<{ state: 'on' | 'reenabled' | 'missing' | 'failed'; message?: string; file?: string }> {
  // Only that install: never one found some other way.
  const dir = resolveInstallDir(installDir);
  const file = dir && configFile(dir);
  if (!dir || !file) return { state: 'missing' };
  const st = await getStatsApiStatus(dir);
  if (st.found && st.enabled) return { state: 'on', file };
  const r = await setupStatsApi(dir);
  return r.ok ? { state: 'reenabled', file } : { state: 'failed', message: r.message, file };
}
