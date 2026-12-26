// 1.43: the shared leaderboard: what is sent, that nothing gets lost or counted twice, and the page.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { leaderboardSummary, sortBoard } from '../src/renderer/lib/leaderboard';
import { changedDays, type LbDay, type LbRow } from '../src/shared/leaderboard';
import { browserSignIn, Leaderboard, type LbDeps, type LbFile } from '../src/main/leaderboard';
import worker, { cleanDays, type Env } from '../server/worker';
import { useStore } from '../src/renderer/store';
import { LeaderboardPage, LeaderboardTable } from '../src/renderer/pages/LeaderboardPage';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const day = (date: string, minutes: number, games = 0, wins = 0, losses = 0): LbDay => ({ date, minutes, games, wins, losses });
const row = (name: string, x: Partial<LbRow> = {}): LbRow => ({ name, level: 1, hours: 0, games: 0, wins: 0, losses: 0, me: false, ...x });

describe('what is sent', () => {
  it('counts timed training and tracked ranked games only', () => {
    const data = createDefaultData();
    const season = createSeason(data, 24, '2026-10-01', 10);
    const d = season.days[0];
    addToDay(d, { activityId: 'act-freeplay', measure: 'time', minutes: 40 }, true, { by: 'timer' });
    addToDay(season.days[1], { activityId: 'act-freeplay', measure: 'time', minutes: 90 }, true, { by: 'hand' });
    const log = (key: string, results: ('win' | 'loss' | 'unknown')[], typed = 0) => {
      const act = data.activities.find((a) => a.key === key)!;
      const e = newEntry({ activityId: act.id, measure: 'amount', amount: results.length + typed });
      e.note = 'secret note';
      results.forEach((result, i) =>
        data.matches.push({ id: `${e.id}-${i}`, at: `${d.date}T12:00:00.000Z`, date: d.date, seasonId: season.id, dayId: d.id, entryId: e.id, activityId: act.id, mode: act.name, result, source: 'game' }),
      );
      d.entries.push(e);
    };
    log('ranked-2s', ['win', 'win', 'loss', 'unknown'], 5);
    log('casual-2s', ['win']);
    const s = leaderboardSummary(data, season.days[1].date);
    expect(s).toEqual({ level: 1, days: [day('2026-10-01', 40, 4, 2, 1)] });
    expect(JSON.stringify(s)).not.toContain('secret');
  });

  it('only sends what changed, and never wipes scores from an empty journal', () => {
    const sent = { '2026-10-01': '40,4,2,1', '2026-10-02': '10,0,0,0' };
    expect(changedDays([day('2026-10-01', 40, 4, 2, 1), day('2026-10-02', 15)], sent)).toEqual([day('2026-10-02', 15)]);
    expect(changedDays([day('2026-10-01', 40, 4, 2, 1)], sent)).toEqual([day('2026-10-02', 0)]);
    expect(changedDays([], sent)).toEqual([]);
  });
});

const sqlite = process.getBuiltinModule('node:sqlite');

/** The real server code on a real (in-memory) database, with a stand-in for Discord. */
function online(): { env: Env; db: InstanceType<typeof sqlite.DatabaseSync> } {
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
type Online = ReturnType<typeof online>;

const URL_ = 'https://lb.test';
const call = (o: Online, path: string, init?: RequestInit) => worker.fetch(new Request(URL_ + path, init), o.env);

/** What the browser does: our /login, Discord, our /callback, and back to the app. */
async function browser(o: Online, url: string, discordId: string): Promise<URL> {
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
function pc(o: Online, discordId = '100001', file: LbFile | null = null) {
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
const rows = async (lb: Leaderboard, scope: 'season' | 'all' = 'all') => {
  const b = await lb.board(scope);
  if ('error' in b) throw new Error(b.error);
  return b.rows;
};

describe('joining and sending', () => {
  it('sends nothing before joining, then everything, then only changes', async () => {
    const o = online();
    const { s, lb } = pc(o);
    await lb.update({ level: 5, days: [day('2026-10-01', 40)] });
    expect(s.calls).toEqual([]);
    expect(await lb.join('Me')).toMatchObject({ state: 'joined', name: 'Me' });
    const send = (minutes: number) => lb.update({ level: 5, days: [day('2026-10-01', minutes, 4, 2, 1)] });
    await send(130);
    expect(await rows(lb)).toEqual([row('Me', { level: 5, hours: 2, games: 4, wins: 2, losses: 1, me: true })]);
    const n = s.calls.filter((c) => c === '/send').length;
    await send(130);
    expect(s.calls.filter((c) => c === '/send')).toHaveLength(n);
    await send(200);
    expect((await rows(lb))[0]).toMatchObject({ hours: 3, games: 4 });
  });

  it('keeps what could not be sent, also after a restart', async () => {
    const o = online();
    const first = pc(o);
    await first.lb.join('Me');
    first.s.online = false;
    const summary = { level: 2, days: [day('2026-10-01', 40), day('2026-10-02', 20)] };
    await first.lb.update(summary);
    expect(first.lb.status()).toMatchObject({ state: 'joined', waiting: true });
    const again = pc(o, '100001', first.s.file);
    await again.lb.update(summary);
    expect((await rows(again.lb))[0].hours).toBe(1);
    expect(again.lb.status()).toMatchObject({ state: 'joined', waiting: undefined, error: undefined });
  });

  it('sends a long history in parts, and a fresh PC does not wipe it', async () => {
    const o = online();
    const { s, lb } = pc(o);
    await lb.join('Me');
    const days = Array.from({ length: 450 }, (_, i) => day(new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), 60));
    await lb.update({ level: 1, days });
    expect(s.calls.filter((c) => c === '/send')).toHaveLength(3);
    const other = pc(o);
    await other.lb.join('Me');
    await other.lb.update({ level: 1, days: [] });
    expect((await rows(other.lb))[0].hours).toBe(450);
  });

  it('asks to sign in again when the sign-in is no longer valid', async () => {
    const o = online();
    const { lb } = pc(o, '100001', { token: 'x'.repeat(43), joined: true, name: 'Me' });
    await lb.update({ level: 1, days: [day('2026-10-01', 60)] });
    expect(lb.status()).toMatchObject({ state: 'out', name: 'Me', error: expect.stringContaining('signed out') });
    await lb.join('Me');
    await lb.update({ level: 1, days: [day('2026-10-01', 60)] });
    expect((await rows(lb))[0].hours).toBe(1);
  });

  it('gives a name to one player only', async () => {
    const o = online();
    await pc(o).lb.join('Ascènd!');
    const { s, lb } = pc(o, '100002');
    expect(await lb.join(' ASCÈND!\u200b ')).toMatchObject({ state: 'needsName', error: expect.stringContaining('already taken') });
    expect(await lb.join('Free')).toMatchObject({ state: 'joined', name: 'Free', error: undefined });
    expect(s.opened).toBe(1);
    expect(await lb.rename('ascènd!')).toMatchObject({ name: 'Free', error: expect.stringContaining('already taken') });
  });

  it('shows this season apart, hides hidden players and players without scores', async () => {
    const o = online();
    const me = pc(o);
    const sam = pc(o, '100002');
    await me.lb.join('Me');
    await sam.lb.join('Sam');
    const today = new Date().toISOString().slice(0, 10);
    await sam.lb.update({ level: 7, days: [day('2020-01-01', 600), day(today, 120, 1, 1)] });
    expect((await rows(sam.lb)).map((r) => r.name)).toEqual(['Sam']);
    expect((await rows(me.lb)).map((r) => [r.name, r.me, r.hours])).toEqual([['Me', true, 0], ['Sam', false, 12]]);
    expect((await rows(me.lb, 'season')).find((r) => r.name === 'Sam')).toMatchObject({ hours: 2, games: 1, level: 7 });
    // A day that became empty is gone; nobody else's ids or days are ever given out.
    await sam.lb.update({ level: 7, days: [day('2020-01-01', 600)] });
    expect((await rows(sam.lb))[0]).toMatchObject({ hours: 10, games: 0 });
    expect(JSON.stringify(await rows(me.lb))).not.toMatch(/10000|2020/);
    o.db.exec("UPDATE players SET hidden = 1 WHERE name = 'Sam'");
    expect((await rows(me.lb)).map((r) => r.name)).toEqual(['Me']);
    expect((await rows(sam.lb)).map((r) => r.name)).toEqual(['Sam']);
  });

  it('leaves only when the server deleted everything', async () => {
    const o = online();
    const { s, lb } = pc(o);
    await lb.join('Me');
    await lb.update({ level: 1, days: [day('2026-10-01', 60)] });
    s.online = false;
    expect(await lb.leave()).toMatchObject({ state: 'joined', error: expect.stringContaining('nothing was deleted') });
    s.online = true;
    expect(await lb.leave()).toMatchObject({ state: 'out' });
    expect(s.file).toEqual({ name: 'Me' });
    for (const t of ['players', 'days', 'sessions', 'logins']) expect(o.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
  });

  it('can be cancelled while the browser is open', async () => {
    const { deps, s } = pc(online());
    deps.signIn = (_url, signal) => new Promise((r) => signal.addEventListener('abort', () => r(null)));
    const lb = new Leaderboard(deps);
    const joining = lb.join('Me');
    await vi.waitFor(() => expect(lb.status().state).toBe('signingIn'));
    lb.cancel();
    expect(await joining).toMatchObject({ state: 'out', error: undefined });
    expect(s.calls).toEqual([]);
  });

  it('catches the sign-in coming back to this PC', async () => {
    const port = 47911;
    const base = `http://127.0.0.1:${port}`;
    const back = browserSignIn(async () => {
      expect((await fetch(`${base}/favicon.ico`)).status).toBe(404);
      expect(await (await fetch(`${base}/callback?code=xyz`)).text()).toContain('All done');
    }, port)('https://x.test', new AbortController().signal);
    expect((await back)!.searchParams.get('code')).toBe('xyz');
  });
});

describe('the server on its own', () => {
  const post = (o: Online, path: string, body: unknown, key?: string) => call(o, path, { method: 'POST', body: JSON.stringify(body), headers: key ? { authorization: `Bearer ${key}` } : {} });

  it('refuses strangers, made-up sign-ins and nonsense', async () => {
    const o = online();
    for (const p of ['/join', '/send', '/board', '/leave', '/nothing']) expect((await post(o, p, {})).status).toBe(401);
    expect((await call(o, '/login?challenge=short')).status).toBe(400);
    expect((await call(o, '/callback?code=x&state=a.9999999999999.b')).headers.get('location')).toBe('http://127.0.0.1:47823/callback?error=expired');
    expect((await post(o, '/token', { code: 'x', verifier: 'y' })).status).toBe(400);
    expect((await call(o, '/join', { method: 'POST', body: '{nope' })).status).toBe(400);
    expect(await (await call(o, '/')).json()).toMatchObject({ ok: true });
  });

  it('gives the key only to the app that asked, once', async () => {
    const o = online();
    const verifier = 'v'.repeat(64);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const code = async () => (await browser(o, `${URL_}/login?challenge=${challenge}`, '100001')).searchParams.get('code');
    expect((await post(o, '/token', { code: await code(), verifier: 'stolen' })).status).toBe(400);
    const c = await code();
    const key = ((await (await post(o, '/token', { code: c, verifier })).json()) as any).token;
    expect((await post(o, '/token', { code: c, verifier })).status).toBe(400);
    expect(await (await post(o, '/send', { level: 1, days: [] }, key)).json()).toEqual({ error: 'NOT_JOINED' });
    // The database never holds the key itself.
    expect(JSON.stringify(o.db.prepare('SELECT * FROM sessions').all())).not.toContain(key);
    await post(o, '/signout', {}, key);
    expect((await post(o, '/board', {}, key)).status).toBe(401);
  });

  it('cuts impossible numbers down', () => {
    const now = Date.parse('2026-12-26T12:00:00Z');
    expect(cleanDays([{ date: '2026-12-26', minutes: 99999, games: 9999, wins: 9999, losses: 9 }, { date: '1999-01-01', minutes: 5 }, { date: '2027-01-05', minutes: 5 }, { date: "x'; DROP", minutes: 5 }, null, { date: '2026-12-25', minutes: 'a', games: -4 }], now)).toEqual([
      day('2026-12-26', 960, 150, 150, 0),
      day('2026-12-25', 0),
    ]);
    expect(() => cleanDays(Array(401).fill({}))).toThrow('BAD_DAYS');
  });
});

describe('the page', () => {
  it('orders the board', () => {
    const rows = [row('A', { hours: 5, games: 100, wins: 60, losses: 40, level: 3 }), row('B', { hours: 9, games: 1, wins: 1, level: 1 }), row('C', { hours: 1, games: 50, wins: 35, losses: 15, level: 8 })];
    const names = (by: Parameters<typeof sortBoard>[1]) => sortBoard(rows, by).map((r) => r.name).join('');
    expect([names('training'), names('rank'), names('games'), names('winrate')]).toEqual(['BAC', 'CAB', 'ACB', 'CAB']);
  });

  it('shows whole hours and no averages', () => {
    const html = renderToStaticMarkup(createElement(LeaderboardTable, { rows: [row('Sam', { hours: 120, games: 30, wins: 20, losses: 10, level: 8, me: true })], sort: 'training' }));
    for (const t of ['Sam', '(you)', 'Possessed', '120 h', '67%']) expect(html).toContain(t);
    expect(html).not.toMatch(/average|NaN|undefined/i);
  });

  it('says what is shared before joining', () => {
    const data = createDefaultData();
    data.profile = { name: 'Ascènd!' };
    (useStore.getInitialState() as any).data = data;
    const html = renderToStaticMarkup(createElement(LeaderboardPage));
    for (const t of ['Join with Discord', 'never your e-mail address', 'never leave this PC', 'value="Ascènd!"']) expect(html).toContain(t);
  });
});
