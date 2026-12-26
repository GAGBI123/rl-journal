// 1.43: the shared leaderboard's online part, a Cloudflare Worker with a D1 database.
// Discord only tells it who somebody is: it asks for the Discord id, keeps that, and throws the Discord keys away.
// A player can only change their own rows, and nobody can read another player's days: the board has whole-hour totals.
import { currentSeason, seasonCalendar } from '../src/shared/rlSeasons';
import { LB_PORT } from '../src/shared/leaderboard';

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = any>(): Promise<T | null>;
  all<T = any>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface Env {
  DB: { prepare(sql: string): Statement; batch(list: Statement[]): Promise<unknown> };
  DISCORD_CLIENT_ID: string;
  DISCORD_CLIENT_SECRET: string;
}

const APP = `http://127.0.0.1:${LB_PORT}/callback`;
const LOGIN_MS = 10 * 60_000;
const NAME_MAX = 40;
const MAX_DAYS = 400;
const MAX_BODY = 100_000;

class Refuse extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const redirect = (url: string) => new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
const base64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (s: string) => new TextEncoder().encode(s);
const sha256 = async (s: string) => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(s))));
const randomKey = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** Signs the sign-in's `state`, so only sign-ins that started here come back in. */
async function sign(env: Env, s: string) {
  const key = await crypto.subtle.importKey('raw', bytes(`state:${env.DISCORD_CLIENT_SECRET}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes(s))));
}

async function login(url: URL, env: Env) {
  const challenge = url.searchParams.get('challenge') ?? '';
  if (!/^[\w-]{43}$/.test(challenge)) throw new Refuse('BAD_LOGIN');
  const body = `${challenge}.${Date.now() + LOGIN_MS}`;
  const q = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: 'code', scope: 'identify', redirect_uri: `${url.origin}/callback`, state: `${body}.${await sign(env, body)}` });
  return redirect(`https://discord.com/oauth2/authorize?${q}`);
}

/** Discord sends the browser here; it goes on to the app on the player's own PC with a code that works once. */
async function callback(url: URL, env: Env) {
  const [challenge, until, mac] = (url.searchParams.get('state') ?? '').split('.');
  if (!mac || mac !== (await sign(env, `${challenge}.${until}`)) || Number(until) < Date.now()) return redirect(`${APP}?error=expired`);
  const code = url.searchParams.get('code');
  if (!code) return redirect(`${APP}?error=cancelled`);
  const agent = { 'user-agent': 'RL-Journal-Leaderboard (1.0)' };
  const res = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { ...agent, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: `${url.origin}/callback` }).toString(),
  });
  const token = res.ok ? ((await res.json()) as any).access_token : undefined;
  const who = token ? await fetch('https://discord.com/api/users/@me', { headers: { ...agent, authorization: `Bearer ${token}` } }) : undefined;
  const id = who?.ok ? ((await who.json()) as any).id : undefined;
  if (typeof id !== 'string' || !/^\d{5,25}$/.test(id)) {
    console.log('discord sign-in failed', res.status, who?.status);
    return redirect(`${APP}?error=discord`);
  }
  const once = randomKey();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM logins WHERE expires < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO logins (code_hash, discord_id, challenge, expires) VALUES (?, ?, ?, ?)').bind(await sha256(once), id, challenge, Date.now() + LOGIN_MS),
  ]);
  return redirect(`${APP}?code=${once}`);
}

/** The app that started the sign-in (only it knows the `verifier`) gets its key. */
async function token(body: any, env: Env) {
  const row = await env.DB.prepare('DELETE FROM logins WHERE code_hash = ? RETURNING discord_id, challenge, expires').bind(await sha256(String(body.code ?? ''))).first();
  if (!row || row.expires < Date.now() || row.challenge !== (await sha256(String(body.verifier ?? '')))) throw new Refuse('BAD_LOGIN');
  const key = randomKey();
  await env.DB.prepare('INSERT INTO sessions (key_hash, discord_id, created_at) VALUES (?, ?, ?)').bind(await sha256(key), row.discord_id, new Date().toISOString()).run();
  return { token: key };
}

export function cleanName(raw: unknown) {
  const name = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
    .trim();
  return Array.from(name).slice(0, NAME_MAX).join('').trim();
}

async function join(id: string, body: any, env: Env) {
  const name = cleanName(body.name);
  if (!name) throw new Refuse('NAME_EMPTY');
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      'INSERT INTO players (id, name, name_key, joined_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (id) DO UPDATE SET name = excluded.name, name_key = excluded.name_key',
    )
      .bind(id, name, name.normalize('NFKC').toLowerCase(), now)
      .run();
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) throw new Refuse('NAME_TAKEN');
    throw e;
  }
  return { name };
}

const whole = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Days as they're stored: impossible numbers cut down, days that can't exist left out. */
export function cleanDays(raw: unknown, now = Date.now()) {
  if (!Array.isArray(raw) || raw.length > MAX_DAYS) throw new Refuse('BAD_DAYS');
  const last = isoDay(now + 86_400_000);
  const out = new Map<string, { date: string; minutes: number; games: number; wins: number; losses: number }>();
  for (const d of raw) {
    const date = d?.date;
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) || date < '2015-07-07' || date > last || Number.isNaN(Date.parse(date))) continue;
    const games = whole(d.games, 150);
    const wins = whole(d.wins, games);
    out.set(date, { date, minutes: whole(d.minutes, 960), games, wins, losses: whole(d.losses, games - wins) });
  }
  return [...out.values()];
}

/** The rank and some days' totals. A day sent again replaces what it had, so nothing counts twice. */
async function send(id: string, body: any, env: Env) {
  if (!(await env.DB.prepare('SELECT 1 AS ok FROM players WHERE id = ?').bind(id).first())) throw new Refuse('NOT_JOINED');
  const days = cleanDays(body.days);
  const season = currentSeason(seasonCalendar(), isoDay(Date.now()));
  const sum = (col: string, from = '') => `(SELECT COALESCE(SUM(${col}), 0) FROM days WHERE player_id = ?1${from})`;
  const cols = ['minutes', 'games', 'wins', 'losses'];
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO days (player_id, date, minutes, games, wins, losses)
       SELECT ?1, value ->> 'date', value ->> 'minutes', value ->> 'games', value ->> 'wins', value ->> 'losses' FROM json_each(?2) WHERE true
       ON CONFLICT (player_id, date) DO UPDATE SET minutes = excluded.minutes, games = excluded.games, wins = excluded.wins, losses = excluded.losses`,
    ).bind(id, JSON.stringify(days)),
    env.DB.prepare('DELETE FROM days WHERE player_id = ? AND minutes = 0 AND games = 0').bind(id),
    env.DB.prepare(
      `UPDATE players SET level = ?2, updated_at = ?3, season = ?4, ${cols.map((c) => `${c} = ${sum(c)}, s_${c} = ${sum(c, ' AND date >= ?5')}`).join(', ')} WHERE id = ?1`,
    ).bind(id, Math.max(1, whole(body.level, 10)), new Date().toISOString(), season?.number ?? 0, season?.start ?? '9999'),
  ]);
  return { ok: true };
}

async function board(id: string, body: any, env: Env) {
  const all = body.scope === 'all';
  const s = all ? '' : 's_';
  const season = currentSeason(seasonCalendar(), isoDay(Date.now()))?.number ?? 0;
  const { results } = await env.DB.prepare(
    `SELECT name, level, ${s}minutes / 60 AS hours, ${s}games AS games, ${s}wins AS wins, ${s}losses AS losses, id = ?1 AS me FROM players
     WHERE (hidden = 0 OR id = ?1) AND (?2 OR season = ?3) AND (${s}minutes > 0 OR ${s}games > 0 OR id = ?1)
     ORDER BY id = ?1 DESC, ${s}minutes DESC, name LIMIT 500`,
  )
    .bind(id, all ? 1 : 0, season)
    .all();
  return { rows: results.map((r) => ({ ...r, me: !!r.me })) };
}

/** Deletes everything about the player. */
async function leave(id: string, env: Env) {
  await env.DB.batch(['days WHERE player_id', 'players WHERE id', 'sessions WHERE discord_id', 'logins WHERE discord_id'].map((t) => env.DB.prepare(`DELETE FROM ${t} = ?`).bind(id)));
  return { ok: true };
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    if (url.pathname === '/login') return login(url, env);
    if (url.pathname === '/callback') return callback(url, env);
    if (url.pathname === '/') return json({ ok: true, app: 'RL Journal NewPath leaderboard' });
  }
  if (req.method !== 'POST') throw new Refuse('NOT_FOUND', 404);
  const raw = await req.text();
  if (raw.length > MAX_BODY) throw new Refuse('TOO_BIG', 413);
  let body: any;
  try {
    body = JSON.parse(raw || '{}');
  } catch {
    body = null;
  }
  if (!body || typeof body !== 'object') throw new Refuse('BAD_BODY');
  if (url.pathname === '/token') return json(await token(body, env));

  const key = /^Bearer ([\w-]{43})$/.exec(req.headers.get('authorization') ?? '')?.[1];
  const keyHash = key && (await sha256(key));
  const who = keyHash ? await env.DB.prepare('SELECT discord_id FROM sessions WHERE key_hash = ?').bind(keyHash).first() : null;
  if (!who) throw new Refuse('SIGNED_OUT', 401);
  const id: string = who.discord_id;
  switch (url.pathname) {
    case '/join':
      return json(await join(id, body, env));
    case '/send':
      return json(await send(id, body, env));
    case '/board':
      return json(await board(id, body, env));
    case '/leave':
      return json(await leave(id, env));
    case '/signout':
      await env.DB.prepare('DELETE FROM sessions WHERE key_hash = ?').bind(keyHash).run();
      return json({ ok: true });
  }
  throw new Refuse('NOT_FOUND', 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env);
    } catch (e) {
      if (e instanceof Refuse) return json({ error: e.message }, e.status);
      console.error(String(e));
      return json({ error: 'SERVER' }, 500);
    }
  },
};
