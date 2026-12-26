// 1.43: the shared leaderboard's online part, a Cloudflare Worker with a D1 database.
// Discord only tells it who somebody is: it asks for the Discord id, keeps that, and throws the Discord keys away.
// A player can only change their own rows, and nobody can read another player's days: the board has whole-hour totals.
import { currentSeason, seasonCalendar } from '../src/shared/rlSeasons';
import { LB_ACCOUNTS, LB_ACTIVITIES, LB_ASK, LB_PICTURE_MAX, LB_PORT } from '../src/shared/leaderboard';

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
const MAX_BODY = 250_000;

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

export function cleanName(raw: unknown, max = NAME_MAX) {
  const name = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
    .trim();
  return Array.from(name).slice(0, max).join('').trim();
}
const nameKey = (name: string) => name.normalize('NFKC').toLowerCase();

async function join(id: string, body: any, env: Env) {
  const name = cleanName(body.name);
  if (!name) throw new Refuse('NAME_EMPTY');
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      'INSERT INTO players (id, name, name_key, joined_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (id) DO UPDATE SET name = excluded.name, name_key = excluded.name_key',
    )
      .bind(id, name, nameKey(name), now)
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

const DAY = 86_400_000;
/**
 * 1.45 (owner's wish): averages a day, over the last 7 days (today counts, like for the ranks) and over the season:
 * from the player's first day in it, but at least 7 days, so one big first day isn't an average.
 */
export function dayAverages(
  recent: { date: string; minutes: number; games: number }[],
  season: { minutes: number; games: number; first?: string | null; start?: string },
  utcToday: string,
) {
  // Where the player lives it can already be tomorrow.
  const today = recent.reduce((a, d) => (d.date > a ? d.date : a), utcToday);
  const between = (from: string) => Math.round((Date.parse(today) - Date.parse(from)) / DAY) + 1;
  const week = recent.filter((d) => between(d.date) <= 7);
  const sum = (k: 'minutes' | 'games') => week.reduce((n, d) => n + d[k], 0);
  const n = season.first && season.start ? Math.max(between(season.first), Math.min(7, between(season.start)), 1) : 1;
  const one = (x: number) => Math.round(x * 10) / 10;
  return { weekMinutes: Math.round(sum('minutes') / 7), weekGames: one(sum('games') / 7), seasonMinutes: Math.round(season.minutes / n), seasonGames: one(season.games / n) };
}

async function board(id: string, body: any, env: Env) {
  const all = body.scope === 'all';
  const s = all ? '' : 's_';
  const today = isoDay(Date.now());
  const now = currentSeason(seasonCalendar(), today);
  const season = now?.number ?? 0;
  const { results } = await env.DB.prepare(
    `SELECT id, name, level, season = ?3 AS current, s_minutes, s_games, (SELECT MIN(date) FROM days WHERE player_id = players.id AND date >= ?4) AS first, ${s}minutes / 60 AS hours, ${s}games AS games, ${s}wins AS wins, ${s}losses AS losses, id = ?1 AS me FROM players
     WHERE (hidden = 0 OR id = ?1) AND (?2 OR season = ?3) AND (${s}minutes > 0 OR ${s}games > 0 OR id = ?1)
     ORDER BY id = ?1 DESC, ${s}minutes DESC, name LIMIT 500`,
  )
    .bind(id, all ? 1 : 0, season, now?.start ?? '9999')
    .all();
  const { results: recent } = await env.DB.prepare(
    'SELECT d.player_id AS id, d.date, d.minutes, d.games FROM json_each(?1) j CROSS JOIN days d ON d.player_id = j.value AND d.date >= ?2',
  )
    .bind(JSON.stringify(results.map((r) => r.id)), isoDay(Date.now() - 6 * DAY))
    .all();
  const days = new Map<string, any[]>();
  for (const d of recent) days.set(d.id, [...(days.get(d.id) ?? []), d]);
  return {
    // Wins and losses are for apps older than 1.45.
    rows: results.map(({ id: player, current, s_minutes, s_games, first, ...r }) => ({
      ...r,
      me: !!r.me,
      ...dayAverages(days.get(player) ?? [], { minutes: current ? s_minutes : 0, games: current ? s_games : 0, first, start: now?.start }, today),
    })),
  };
}

/** A shared profile as it's stored: only a small real picture, a title that exists and short names. */
export function cleanProfile(raw: any) {
  const pic = raw?.picture;
  const picture = typeof pic === 'string' && pic.length <= LB_PICTURE_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(pic) ? pic : null;
  const { level, season } = raw?.title ?? {};
  const title = Number.isInteger(level) && level >= 7 && level <= 10 && Number.isInteger(season) && season >= 1 && season <= 999 ? { level, season } : null;
  const list: unknown[] = Array.isArray(raw?.activities) ? raw.activities : [];
  const activities = list
    .slice(0, LB_ACTIVITIES)
    .map((a: any) => ({ name: cleanName(a?.name, 60), minutes: whole(a?.minutes, 10_000_000) }))
    .filter((a) => a.name && a.minutes);
  return { picture, title, activities };
}

async function saveProfile(id: string, body: any, env: Env) {
  if (body.off) {
    await env.DB.batch(['profiles', 'accounts'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE player_id = ?`).bind(id)));
    return { ok: true };
  }
  if (!(await env.DB.prepare('SELECT 1 AS ok FROM players WHERE id = ?').bind(id).first())) throw new Refuse('NOT_JOINED');
  const p = cleanProfile(body);
  const accounts = cleanAccounts(body.accounts, LB_ACCOUNTS);
  const list = JSON.stringify(accounts);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO profiles (player_id, picture, title, activities) VALUES (?, ?, ?, ?) ON CONFLICT (player_id) DO UPDATE SET picture = excluded.picture, title = excluded.title, activities = excluded.activities').bind(
      id,
      p.picture,
      p.title && JSON.stringify(p.title),
      JSON.stringify(p.activities),
    ),
    env.DB.prepare('DELETE FROM accounts WHERE player_id = ?1 AND account NOT IN (SELECT value FROM json_each(?2))').bind(id, list),
    // An account belongs to one player: whoever connected it first keeps it until they take it off.
    env.DB.prepare('INSERT OR IGNORE INTO accounts (account, player_id) SELECT value, ?1 FROM json_each(?2) WHERE true').bind(id, list),
    env.DB.prepare('INSERT OR IGNORE INTO tags (player_id, tag) VALUES (?, ?)').bind(id, randomKey()),
  ]);
  const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts WHERE player_id = ?').bind(id).first();
  return { ok: true, taken: accounts.length - mine.n };
}

/** Hashed Rocket League account ids (SHA-256, base64url), without doubles. */
export const cleanAccounts = (raw: unknown, max: number): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((a): a is string => typeof a === 'string' && /^[\w-]{43}$/.test(a)))].slice(0, max) : [];

/** Which of these accounts belong to other players here. What was asked isn't kept. */
async function recognize(id: string, body: any, env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT a.account, t.tag AS id, p.name FROM json_each(?1) j CROSS JOIN accounts a ON a.account = j.value
     JOIN players p ON p.id = a.player_id JOIN tags t ON t.player_id = p.id WHERE p.hidden = 0 AND p.id <> ?2`,
  )
    .bind(JSON.stringify(cleanAccounts(body.accounts, LB_ASK)), id)
    .all();
  return { players: results };
}

/** A player's profile, found by the name on the board. Whole hours only, like the board. */
async function player(id: string, body: any, env: Env) {
  const r = await env.DB.prepare(
    'SELECT p.*, f.player_id AS shared, f.picture, f.title, f.activities, (SELECT tag FROM tags WHERE player_id = p.id AND EXISTS (SELECT 1 FROM accounts WHERE player_id = p.id)) AS tag FROM players p LEFT JOIN profiles f ON f.player_id = p.id WHERE p.name_key = ?1 AND (p.hidden = 0 OR p.id = ?2)',
  )
    .bind(nameKey(cleanName(body.name)), id)
    .first();
  if (!r) throw new Refuse('NO_PLAYER', 404);
  const now = (currentSeason(seasonCalendar(), isoDay(Date.now()))?.number ?? 0) === r.season;
  const hours = (m: number) => Math.floor(m / 60);
  return {
    name: r.name,
    level: r.level,
    me: r.id === id,
    joined: r.joined_at.slice(0, 10),
    season: now ? { hours: hours(r.s_minutes), games: r.s_games, wins: r.s_wins, losses: r.s_losses } : { hours: 0, games: 0, wins: 0, losses: 0 },
    all: { hours: hours(r.minutes), games: r.games, wins: r.wins, losses: r.losses },
    shared: !!r.shared,
    ...(r.tag ? { tag: r.tag } : {}),
    ...(r.picture ? { picture: r.picture } : {}),
    ...(r.title ? { title: JSON.parse(r.title) } : {}),
    activities: (JSON.parse(r.activities ?? '[]') as { name: string; minutes: number }[]).map((a) => ({ name: a.name, hours: hours(a.minutes) })),
  };
}

/** Deletes everything about the player. */
async function leave(id: string, env: Env) {
  await env.DB.batch(['days WHERE player_id', 'profiles WHERE player_id', 'accounts WHERE player_id', 'tags WHERE player_id', 'players WHERE id', 'sessions WHERE discord_id', 'logins WHERE discord_id'].map((t) => env.DB.prepare(`DELETE FROM ${t} = ?`).bind(id)));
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
    case '/player':
      return json(await player(id, body, env));
    case '/recognize':
      return json(await recognize(id, body, env));
    case '/profile':
      return json(await saveProfile(id, body, env));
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
