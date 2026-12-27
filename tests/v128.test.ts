// 1.28: the friend's version (RL Journal NewPath 1.27.1) merged in, and Linux fixes: an install set up before 1.10.3 is
// found and kept on, Heroic's installs and game window are recognised.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureStatsApiOn, findSetUpInstall, getStatsApiStatus, setupStatsApi } from '../src/main/statsApiConfig';
import { linuxRocketLeagueCandidates } from '../src/main/rlInstallLinux';
import { isGameWindow } from '../src/main/gameFocus';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';

const RESET_INI = ['[TAGame.MatchStatsExporter_TA]', 'Port=49123', 'WebPort=49124', 'PacketSendRate=0'].join('\r\n');
let tmp = '';
const at = (...p: string[]) => path.join(tmp, ...p);
const iniOf = (dir: string) => path.join(dir, 'TAGame', 'Config', 'DefaultStatsAPI.ini');
function makeInstall(dir: string) {
  mkdirSync(path.join(dir, 'TAGame', 'Config'), { recursive: true });
  writeFileSync(iniOf(dir), RESET_INI);
  return dir;
}
beforeAll(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'rlj-128-'));
});
afterAll(() => {
  delete process.env.RLJ_RL_DIR; // never looks at the real game
  rmSync(tmp, { recursive: true, force: true });
});

describe('an install set up before the app remembered it (1.28)', () => {
  it('is only found when RL Journal NewPath set it up before', async () => {
    const dir = makeInstall(at('never'));
    process.env.RLJ_RL_DIR = dir;
    expect(await findSetUpInstall(false)).toBeNull();
    expect(readFileSync(iniOf(dir), 'utf8')).toBe(RESET_INI);
    // The journal knows a player the game reported: it was on before.
    expect(await findSetUpInstall(true)).toBe(dir);
  });

  it('is found by its ini backup after a game update turned the Stats API off, and turned back on', async () => {
    const dir = makeInstall(at('before'));
    process.env.RLJ_RL_DIR = dir;
    expect((await setupStatsApi(dir)).ok).toBe(true);
    expect(await findSetUpInstall(false)).toBe(dir);
    writeFileSync(iniOf(dir), RESET_INI); // the season update
    expect(existsSync(`${iniOf(dir)}.rljournal.bak`)).toBe(true);
    const found = await findSetUpInstall(false);
    expect(found).toBe(dir);
    expect((await ensureStatsApiOn(found!)).state).toBe('reenabled');
    expect(await getStatsApiStatus(dir)).toMatchObject({ found: true, enabled: true, webPort: 49124 });
  });

  it('finds nothing without an install', async () => {
    process.env.RLJ_RL_DIR = at('nothing-here');
    expect(await findSetUpInstall(true)).toBeNull();
  });
});

describe('Rocket League through Heroic on Linux (1.28)', () => {
  it("is found in Heroic's list, also under Epic's own name and as a Flatpak", async () => {
    const home = at('home');
    const normal = path.join(home, '.config/heroic/legendaryConfig/legendary');
    const flatpak = path.join(home, '.var/app/com.heroicgameslauncher.hgl/config/heroic/legendaryConfig/legendary');
    for (const d of [normal, flatpak]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(normal, 'installed.json'), JSON.stringify({ Sugar: { title: 'RL', install_path: '/mnt/games/rocketleague' }, Fortnite: { title: 'Fortnite', install_path: '/f' } }));
    writeFileSync(path.join(flatpak, 'installed.json'), JSON.stringify({ Sugar: { title: 'Rocket League®', install_path: '/mnt/flat/rocketleague' } }));
    const found = await linuxRocketLeagueCandidates(home);
    expect(found.slice(0, 2)).toEqual(['/mnt/games/rocketleague', '/mnt/flat/rocketleague']);
    expect(found).not.toContain('/f');
  });

  it("recognises the game's window by its class, or by its title when Proton doesn't name the game", () => {
    const title = () => 'Rocket League (64-bit, DX11, Cooked)';
    expect(isGameWindow('rocketleague.exe\0rocketleague.exe\0', () => '')).toBe(true);
    expect(isGameWindow('steam_app_252950\0steam_app_252950\0', () => '')).toBe(true);
    expect(isGameWindow('steam_app_default\0steam_app_default\0', title)).toBe(true);
    expect(isGameWindow('steam_app_0\0steam_app_0\0', title)).toBe(true);
    // Another game, or a page about the game in a browser.
    expect(isGameWindow('steam_app_default\0steam_app_default\0', () => 'Fall Guys')).toBeNull();
    expect(isGameWindow('Navigator\0firefox\0', () => 'Rocket League - YouTube')).toBeNull();
  });
});

describe('both versions of a save file (1.28)', () => {
  it("keeps the friend's profile and rank data and our own settings", () => {
    const base = createDefaultData();
    const data = normalizeData({
      ...base,
      profile: { name: 'Demo', title: 'grinder-1' },
      settings: { ...base.settings, overlayScale: 140, titlesSeen: ['a'], rankNotify: { level: 6, avgStep: 0, dayStep: 0 }, padPause: [4, 5], timerSkipHotkey: 'F8', rlInstallDir: '/games/rocketleague', freeplayOffer: true },
    });
    expect(data.profile?.name).toBe('Demo');
    expect(data.settings).toMatchObject({ overlayScale: 140, titlesSeen: ['a'], padPause: [4, 5], timerSkipHotkey: 'F8', rlInstallDir: '/games/rocketleague', freeplayOffer: true });
    expect(data.settings.rankNotify?.level).toBe(6);
    expect(normalizeData(structuredClone(data))).toEqual(data);
  });
});
