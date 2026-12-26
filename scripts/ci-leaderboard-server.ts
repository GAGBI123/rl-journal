// The leaderboard's real server code (server/worker.ts) on this computer, with a database in memory, a few made-up
// players and a stand-in for Discord. For scripts/ci-leaderboard-check.sh and for trying the page by hand:
//   npx esbuild scripts/ci-leaderboard-server.ts --bundle --platform=node --format=esm --outfile=.tmp/lb-server.mjs
//   node .tmp/lb-server.mjs 8799 server/schema.sql
//   RLJ_USER_DATA=<test profile> RLJ_LEADERBOARD_URL=http://127.0.0.1:8799 npx electron .
// GET /test/calls lists what was asked so far, GET /test/db what the database has, and /test/session makes a sign-in.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import worker, { type Env } from '../server/worker';

const [port, schema] = process.argv.slice(2);
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(schema, 'utf8'));

const statement = (sql: string, args: any[] = []): any => ({
  bind: (...a: any[]) => statement(sql, a),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => db.prepare(sql).run(...args),
});
const env: Env = {
  DB: {
    prepare: (sql) => statement(sql),
    batch: async (list: any[]) => {
      for (const s of list) await s.run();
    },
  },
  DISCORD_CLIENT_ID: 'test',
  DISCORD_CLIENT_SECRET: 'test',
};

const ME = '100001';
globalThis.fetch = (async (url: string) => {
  if (url === 'https://discord.com/api/oauth2/token') return Response.json({ access_token: 'x' });
  if (url === 'https://discord.com/api/users/@me') return Response.json({ id: ME });
  throw new Error(`no internet here: ${url}`);
}) as typeof fetch;

const session = (id: string) => {
  const key = createHash('sha256').update(`key ${id}`).digest('base64url');
  const hash = createHash('sha256').update(key).digest('base64url');
  db.prepare('INSERT OR REPLACE INTO sessions (key_hash, discord_id, created_at) VALUES (?, ?, ?)').run(hash, id, new Date().toISOString());
  return key;
};
const origin = `http://127.0.0.1:${port}`;
const ask = (path: string, key: string, body: object) =>
  worker.fetch(new Request(origin + path, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body) }), env);

const PLAYERS: [name: string, level: number, days: number, minutes: number, games: number, wins: number][] = [
  ['Kestrel', 8, 60, 105, 9, 5],
  ['Orbit', 6, 45, 80, 6, 3],
  ['A very long leaderboard name, 40 letters!', 5, 40, 62, 3, 1],
  ['Pixel', 3, 20, 35, 2, 1],
  ['Juno', 2, 6, 25, 1, 1],
];
for (const [i, [name, level, n, minutes, games, wins]] of PLAYERS.entries()) {
  const key = session(String(200000 + i));
  await ask('/join', key, { name });
  const days = Array.from({ length: n }, (_, d) => ({ date: new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10), minutes, games, wins, losses: games - wins }));
  await ask('/send', key, { level, days });
  // Everyone but the last one shows their profile, with one Rocket League account (Steam|player-0|0, …).
  if (i < PLAYERS.length - 1) {
    const account = createHash('sha256').update(`rl:steam|player-${i}|0`).digest('base64url');
    await ask('/profile', key, { title: level >= 7 ? { level, season: 24 } : undefined, activities: [{ name: 'Free Play', minutes: n * minutes * 0.6 }, { name: 'Dribbles', minutes: n * minutes * 0.3 }], accounts: [account] });
  }
}

const calls: string[] = [];
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', origin);
  const reply = (body: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (url.pathname === '/test/calls') return reply(calls);
  if (url.pathname === '/test/session') return reply({ token: session(ME) });
  if (url.pathname === '/test/db') {
    const all = (sql: string) => db.prepare(sql).all(ME);
    return reply({ player: all('SELECT * FROM players WHERE id = ?'), days: all('SELECT * FROM days WHERE player_id = ?'), profile: all('SELECT * FROM profiles WHERE player_id = ?'), accounts: all('SELECT account FROM accounts WHERE player_id = ?'), sessions: all('SELECT discord_id FROM sessions WHERE discord_id = ?').length });
  }
  calls.push(`${req.method} ${url.pathname}`);
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  if (['/send', '/join', '/profile', '/recognize'].includes(url.pathname)) console.log(url.pathname, body.toString());
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  const out = await worker.fetch(new Request(url, { method: req.method, headers, body: req.method === 'POST' ? body : undefined }), env);
  res.writeHead(out.status, Object.fromEntries(out.headers)).end(await out.text());
}).listen(Number(port), '127.0.0.1', () => console.log('leaderboard server ready'));
