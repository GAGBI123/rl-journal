// 1.43: the shared leaderboard: what is sent, that nothing gets lost or counted twice, and the page.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addToDay, createDefaultData, createSeason, newEntry } from '../src/renderer/lib/journal';
import { leaderboardSummary, sortBoard } from '../src/renderer/lib/leaderboard';
import { changedDays, LEADERBOARD, type LbDay, type LbRow } from '../src/shared/leaderboard';
import { browserSignIn, Leaderboard, type LbDeps, type LbFile } from '../src/main/leaderboard';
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

/** A stand-in for the online service. */
function fake(file: LbFile | null = null) {
  const s = { file, online: true, expired: false, badRefresh: false, taken: ['Taken'], server: {} as Record<string, LbDay>, level: 0, sends: 0, calls: [] as string[], refreshes: 0, opened: '', saves: 0, token: 0 };
  const json = (status: number, body: unknown) => new Response(body === null ? '' : JSON.stringify(body), { status });
  const deps: LbDeps = {
    url: 'https://x.test',
    key: 'public',
    load: async () => structuredClone(s.file),
    save: async (f) => {
      s.saves++;
      s.file = structuredClone(f);
    },
    signIn: async (url) => {
      s.opened = url;
      return new URL('http://127.0.0.1:47823/callback?code=abc');
    },
    onStatus: () => undefined,
    fetch: async (url, init) => {
      if (!s.online) throw new Error('no internet');
      const path = url.replace('https://x.test', '');
      s.calls.push(path);
      const body = JSON.parse(String(init.body));
      if (path.startsWith('/auth/v1/token')) {
        if (path.includes('refresh_token')) {
          s.refreshes++;
          if (s.badRefresh) return json(400, { error_code: 'refresh_token_not_found' });
        }
        s.expired = false;
        return json(200, { access_token: `a${++s.token}`, refresh_token: `r${s.token}`, expires_in: 3600 });
      }
      if (s.expired) return json(401, { message: 'JWT expired' });
      expect((init.headers as any).authorization).toBe(`Bearer a${s.token}`);
      if (path.endsWith('lb_join')) return s.taken.includes(body.p_name) ? json(400, { message: 'NAME_TAKEN' }) : json(200, body.p_name.trim());
      if (path.endsWith('lb_send')) {
        s.sends++;
        s.level = body.p_level;
        for (const d of body.p_days) s.server[d.date] = d;
        return json(204, null);
      }
      if (path.endsWith('lb_board')) return json(200, [row('Me', { me: true })]);
      return json(204, null);
    },
  };
  return { s, lb: new Leaderboard(deps), deps };
}
// A 204 answer can't have a body, not even an empty one.
const RealResponse = Response;
(globalThis as any).Response = class extends RealResponse {
  constructor(body?: any, init?: ResponseInit) {
    super(init?.status === 204 ? null : body, init);
  }
};

describe('joining and sending', () => {
  it('sends nothing before joining, then everything, then only changes', async () => {
    const { s, lb } = fake();
    await lb.update({ level: 5, days: [day('2026-10-01', 40)] });
    expect(s.calls).toEqual([]);
    expect(await lb.join('Me')).toMatchObject({ state: 'joined', name: 'Me' });
    expect(s.opened).toContain('/auth/v1/authorize?provider=discord&redirect_to=http%3A%2F%2F127.0.0.1%3A47823%2Fcallback&code_challenge=');
    await lb.update({ level: 5, days: [day('2026-10-01', 40)] });
    expect(s.server).toEqual({ '2026-10-01': day('2026-10-01', 40) });
    expect(s.level).toBe(5);
    const n = s.sends;
    await lb.update({ level: 5, days: [day('2026-10-01', 40)] });
    expect(s.sends).toBe(n);
    await lb.update({ level: 5, days: [day('2026-10-01', 55)] });
    expect(s.server['2026-10-01'].minutes).toBe(55);
  });

  it('keeps what could not be sent, also after a restart', async () => {
    const { s, lb } = fake();
    await lb.join('Me');
    s.online = false;
    const summary = { level: 2, days: [day('2026-10-01', 40), day('2026-10-02', 20)] };
    await lb.update(summary);
    expect(lb.status()).toMatchObject({ state: 'joined', waiting: true });
    expect(s.server).toEqual({});
    const again = fake(s.file);
    await again.lb.update(summary);
    expect(Object.keys(again.s.server)).toEqual(['2026-10-01', '2026-10-02']);
    expect(again.lb.status()).toMatchObject({ state: 'joined', waiting: undefined, error: undefined });
  });

  it('sends a long history in parts', async () => {
    const { s, lb } = fake();
    await lb.join('Me');
    const days = Array.from({ length: 450 }, (_, i) => day(new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), 10));
    await lb.update({ level: 1, days });
    expect(s.sends).toBe(3);
    expect(Object.keys(s.server)).toHaveLength(450);
  });

  it('renews the sign-in once, even when two things need it', async () => {
    const { s, lb } = fake({ refresh: 'r0', joined: true, name: 'Me' });
    await Promise.all([lb.update({ level: 1, days: [day('2026-10-01', 40)] }), lb.board(null)]);
    expect(s.refreshes).toBe(1);
    s.expired = true;
    expect(await lb.board(null)).toMatchObject({ rows: [{ name: 'Me' }] });
    expect(s.refreshes).toBe(2);
    expect(s.file!.refresh).toBe('r2');
  });

  it('asks to sign in again when the sign-in is no longer valid', async () => {
    const { s, lb } = fake({ refresh: 'r0', joined: true, name: 'Me' });
    s.badRefresh = true;
    await lb.update({ level: 1, days: [day('2026-10-01', 40)] });
    expect(lb.status()).toMatchObject({ state: 'out', name: 'Me' });
    expect(lb.status().error).toContain('signed out');
    await lb.join('Me');
    await lb.update({ level: 1, days: [day('2026-10-01', 40)] });
    expect(s.server['2026-10-01'].minutes).toBe(40);
  });

  it('lets you pick another name when yours is taken', async () => {
    const { s, lb } = fake();
    expect(await lb.join('Taken')).toMatchObject({ state: 'needsName', error: expect.stringContaining('already taken') });
    s.opened = '';
    expect(await lb.join('Free')).toMatchObject({ state: 'joined', name: 'Free', error: undefined });
    expect(s.opened).toBe('');
  });

  it('leaves only when the server deleted the scores', async () => {
    const { s, lb } = fake();
    await lb.join('Me');
    s.online = false;
    expect(await lb.leave()).toMatchObject({ state: 'joined', error: expect.stringContaining('nothing was deleted') });
    s.online = true;
    expect(await lb.leave()).toMatchObject({ state: 'out' });
    expect(s.calls.at(-1)).toBe('/rest/v1/rpc/lb_leave');
    expect(s.file).toEqual({ name: 'Me' });
  });

  it('can be cancelled while the browser is open', async () => {
    const { deps, s } = fake();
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

describe('the page', () => {
  it('orders the board', () => {
    const rows = [row('A', { hours: 5, games: 100, wins: 60, losses: 40, level: 3 }), row('B', { hours: 9, games: 1, wins: 1, level: null }), row('C', { hours: 1, games: 50, wins: 35, losses: 15, level: 8 })];
    const names = (by: Parameters<typeof sortBoard>[1]) => sortBoard(rows, by).map((r) => r.name).join('');
    expect([names('training'), names('rank'), names('games'), names('winrate')]).toEqual(['BAC', 'CAB', 'ACB', 'CAB']);
  });

  it('shows whole hours and no averages', () => {
    const html = renderToStaticMarkup(createElement(LeaderboardTable, { rows: [row('Sam', { hours: 120, games: 30, wins: 20, losses: 10, level: 8, me: true })], sort: 'training' }));
    for (const t of ['Sam', '(you)', 'Possessed', '120 h', '67%']) expect(html).toContain(t);
    expect(html).not.toMatch(/average|NaN|undefined/i);
  });

  it('says what is shared before joining, and is off until the database is set up', () => {
    const data = createDefaultData();
    data.profile = { name: 'Ascènd!' };
    (useStore.getInitialState() as any).data = data;
    const html = renderToStaticMarkup(createElement(LeaderboardPage));
    for (const t of ['Join with Discord', 'e-mail address', 'never leave this PC', 'value="Ascènd!"']) expect(html).toContain(t);
    // A secret key would give everyone full access to the database.
    expect(LEADERBOARD.key).toMatch(/^(sb_publishable_\w+)?$/);
  });
});
