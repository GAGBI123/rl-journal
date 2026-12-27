import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureStatsApiOn, epicInstalledList, getStatsApiStatus, resolveInstallDir } from '../src/main/statsApiConfig';

// What Rocket League's update writes: the Stats API turned off.
const RESET_INI = [
  '[TAGame.MatchStatsExporter_TA]',
  '',
  '; Port the client will listen for tcp connections on (must be different than WebPort, set to 0 to disable)',
  'Port=49123',
  '',
  '; Port the client will listen for web connections on (must be different than Port, set to 0 to disable)',
  'WebPort=49124',
  '',
  '; How many times per second the game sends the update state (capped at 120, 0 disables this feature)',
  'PacketSendRate=0',
].join('\r\n');

let tmp = '';
const at = (...p: string[]) => path.join(tmp, ...p);
function makeInstall(dir: string, ini: string | null = RESET_INI) {
  mkdirSync(path.join(dir, 'TAGame', 'Config'), { recursive: true });
  mkdirSync(path.join(dir, 'Binaries', 'Win64'), { recursive: true });
  if (ini !== null) writeFileSync(path.join(dir, 'TAGame', 'Config', 'DefaultStatsAPI.ini'), ini);
}

beforeAll(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'rlj-1103-'));
  makeInstall(at('games', 'rocketleague'));
  makeInstall(at('drive', 'Epic Games', 'rocketleague'));
  makeInstall(at('noini', 'rocketleague'), null);
  mkdirSync(at('empty', 'stuff'), { recursive: true });
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('finding the Rocket League install (1.10.3)', () => {
  it("reads Epic's list of installed apps (the Manifests folder can be empty)", () => {
    const dat = {
      InstallationList: [
        { InstallLocation: 'F:\\Games\\rocketleague', AppName: 'Sugar', AppVersion: '++Prime+Update60.1' },
        { InstallLocation: 'C:\\Program Files\\Epic Games\\Fortnite', AppName: 'Fortnite' },
        { InstallLocation: 'E:\\Games\\RocketLeague', AppName: 'Other' },
        { AppName: 'Sugar' },
      ],
    };
    expect(epicInstalledList(dat)).toEqual(['F:\\Games\\rocketleague', 'E:\\Games\\RocketLeague']);
    expect(epicInstalledList(null)).toEqual([]);
    expect(epicInstalledList({ InstallationList: 'x' })).toEqual([]);
  });

  it('accepts the install folder, a folder inside it, or a folder that holds it', () => {
    const rl = at('games', 'rocketleague');
    expect(resolveInstallDir(rl)).toBe(rl);
    expect(resolveInstallDir(at('games', 'rocketleague', 'TAGame'))).toBe(rl);
    expect(resolveInstallDir(at('games', 'rocketleague', 'TAGame', 'Config'))).toBe(rl);
    expect(resolveInstallDir(at('games', 'rocketleague', 'Binaries', 'Win64'))).toBe(rl);
    expect(resolveInstallDir(at('games'))).toBe(rl);
    // two levels down, by name: <drive>\Epic Games\rocketleague
    expect(resolveInstallDir(at('drive'))).toBe(at('drive', 'Epic Games', 'rocketleague'));
  });

  it("says when there's no install in the picked folder", () => {
    expect(resolveInstallDir(at('empty'))).toBeNull();
    expect(resolveInstallDir(at('empty', 'stuff'))).toBeNull();
    expect(resolveInstallDir(at('does-not-exist'))).toBeNull();
    expect(resolveInstallDir('')).toBeNull();
    expect(resolveInstallDir(undefined)).toBeNull();
  });

  it('reports the status of a remembered (or picked) folder', async () => {
    const st = await getStatsApiStatus(at('games', 'rocketleague', 'TAGame'));
    expect(st.found).toBe(true);
    if (!st.found) return;
    expect(st.installDir).toBe(at('games', 'rocketleague'));
    expect(st.enabled).toBe(false);
  });
});

describe('keeping the Stats API on after a game update (1.10.3)', () => {
  it('turns it back on after an update reset it, once', async () => {
    const rl = at('games', 'rocketleague');
    const file = path.join(rl, 'TAGame', 'Config', 'DefaultStatsAPI.ini');
    const first = await ensureStatsApiOn(rl);
    expect(first.state).toBe('reenabled');
    const text = readFileSync(file, 'utf8');
    expect(text).toMatch(/PacketSendRate=2/);
    expect(text).toMatch(/WebPort=49124/);
    expect(text).toMatch(/Port=49123/);
    expect(text).toContain('\r\n');
    expect(existsSync(file + '.rljournal.bak')).toBe(true);
    expect((await getStatsApiStatus(rl)).enabled).toBe(true);
    expect((await ensureStatsApiOn(rl)).state).toBe('on');

    // the next update resets it again
    writeFileSync(file, RESET_INI);
    expect((await ensureStatsApiOn(rl)).state).toBe('reenabled');
    expect(readFileSync(file, 'utf8')).toMatch(/PacketSendRate=2/);
  });

  it('keeps a port the user changed', async () => {
    const rl = at('drive', 'Epic Games', 'rocketleague');
    const file = path.join(rl, 'TAGame', 'Config', 'DefaultStatsAPI.ini');
    writeFileSync(file, RESET_INI.replace('WebPort=49124', 'WebPort=50000'));
    expect((await ensureStatsApiOn(rl)).state).toBe('reenabled');
    expect(readFileSync(file, 'utf8')).toMatch(/WebPort=50000/);
  });

  it('only touches the remembered install', async () => {
    expect((await ensureStatsApiOn(at('empty'))).state).toBe('missing');
    expect((await ensureStatsApiOn(at('noini', 'rocketleague'))).state).toBe('missing');
    expect((await ensureStatsApiOn('')).state).toBe('missing');
  });
});
