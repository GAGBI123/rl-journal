// The leaderboard's real server code and database for tests, with a stand-in for Discord (not a test itself).
import { readFileSync } from 'node:fs';
import { expect, vi } from 'vitest';
import { Leaderboard, type LbDeps, type LbFile } from '../src/main/leaderboard';
import worker, { type Env } from '../server/worker';

const sqlite = process.getBuiltinModule('node:sqlite');

/** The real server code on a real (in-memory) database, with a stand-in for Discord. */
export function online(): { env: Env; db: InstanceType<typeof sqlite.DatabaseSync> } {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec(readFileSync('server/schema.sql', 'utf8'));
  db.exec(readFileSync('server/schema.sql', 'utf8'));
  const statement = (sql: string, args: any[] = []): any => ({
    bind: (...a: any[]) => statement(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args).map((r: any) => ({ ...r })) }),
    run: async () => db.prepare(sql).run(...args),
  });
  const batch = async (list: any[]) => {
    db.exec('BEGIN');
    try {
      for (const x of list) await x.run();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return { env: { DB: { prepare: (sql) => statement(sql), batch }, DISCORD_CLIENT_ID: 'cid', DISCORD_CLIENT_SECRET: 'shh' }, db };
}
export type Online = ReturnType<typeof online>;

export const URL_ = 'https://lb.test';
export const call = (o: Online, path: string, init?: RequestInit) => worker.fetch(new Request(URL_ + path, init), o.env);

/** What the browser does: our /login, Discord, our /callback, and back to the app. */
export async function browser(o: Online, url: string, discordId: string): Promise<URL> {
  const toDiscord = new URL((await worker.fetch(new Request(url), o.env)).headers.get('location')!);
  expect(toDiscord.origin + toDiscord.pathname).toBe('https://discord.com/oauth2/authorize');
  expect(toDiscord.searchParams.get('scope')).toBe('identify');
  expect(toDiscord.searchParams.get('redirect_uri')).toBe(`${URL_}/callback`);
  vi.stubGlobal('fetch', async (u: string, init: any) => {
    if (u.endsWith('/oauth2/token')) {
      expect(new URLSearchParams(init.body).get('client_secret')).toBe('shh');
      return new Response(JSON.stringify({ access_token: 'discord' }));
    }
    return new Response(JSON.stringify({ id: discordId, username: 'someone' }));
  });
  try {
    const res = await call(o, `/callback?code=dc&state=${encodeURIComponent(toDiscord.searchParams.get('state')!)}`);
    return new URL(res.headers.get('location')!);
  } finally {
    vi.unstubAllGlobals();
  }
}

/** The app on one PC, talking to `o`. */
export function pc(o: Online, discordId = '100001', file: LbFile | null = null) {
  const s = { file, online: true, calls: [] as string[], opened: 0 };
  const deps: LbDeps = {
    url: URL_,
    load: async () => structuredClone(s.file),
    save: async (f) => void (s.file = structuredClone(f)),
    signIn: async (url) => {
      s.opened++;
      return browser(o, url, discordId);
    },
    onStatus: () => undefined,
    fetch: async (url, init) => {
      if (!s.online) throw new Error('no internet');
      s.calls.push(new URL(url).pathname);
      return worker.fetch(new Request(url, init), o.env);
    },
  };
  return { s, deps, lb: new Leaderboard(deps) };
}
export const rows = async (lb: Leaderboard, scope: 'season' | 'all' = 'all') => {
  const b = await lb.board(scope);
  if ('error' in b) throw new Error(b.error);
  return b.rows;
};
