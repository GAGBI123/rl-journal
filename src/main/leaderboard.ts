// 1.43: signs in to the leaderboard with Discord and sends the player's summary. What was sent is remembered in
// leaderboard.json (not in the journal, so the sign-in never ends up in a backup): anything that didn't arrive is
// simply still different, and goes out the next time.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { changedDays, dayKey, LB_PORT, type LbBoard, type LbRow, type LbStatus, type LbSummary } from '../shared/leaderboard';

export interface LbFile {
  refresh?: string;
  name?: string;
  joined?: boolean;
  level?: number;
  lastSent?: string;
  sent?: Record<string, string>;
}

export interface LbDeps {
  url: string;
  key: string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  load: () => Promise<LbFile | null>;
  save: (f: LbFile) => Promise<void>;
  /** Opens the sign-in page and gives back the address it returned to (null = cancelled). */
  signIn: (url: string, signal: AbortSignal) => Promise<URL | null>;
  onStatus: (s: LbStatus) => void;
  log?: (...args: unknown[]) => void;
}

const BATCH = 200;
/** Without changes, say "still here" twice a day, so the rank stays current. */
const HEARTBEAT = 12 * 3600_000;
const TIMEOUT = 15_000;

const MESSAGES: Record<string, string> = {
  NAME_TAKEN: 'That name is already taken. Pick another one.',
  NAME_EMPTY: 'Type a name first.',
  SIGNED_OUT: 'You were signed out. Join with Discord again to keep sending; your scores are still there.',
  OFFLINE: "Can't reach the leaderboard right now. Your scores are kept and sent later.",
};
class LbError extends Error {}
const text = (e: unknown) => (e instanceof LbError && MESSAGES[e.message]) || 'Something went wrong with the leaderboard. Try again later.';

export class Leaderboard {
  private file: LbFile = {};
  private access: { token: string; until: number } | null = null;
  private refreshing: Promise<string> | null = null;
  private latest: LbSummary | null = null;
  private sending: Promise<void> | null = null;
  private signingIn: AbortController | null = null;
  private error?: string;
  private waiting = false;
  /** Goes up on sign-out / leave, so an answer that was still on its way is ignored. */
  private session = 0;
  readonly ready: Promise<void>;

  constructor(private deps: LbDeps) {
    this.ready = deps
      .load()
      .then((f) => void (this.file = f && typeof f === 'object' ? f : {}))
      .catch(() => undefined);
  }

  status(): LbStatus {
    const { refresh, joined, name, lastSent } = this.file;
    const state = this.signingIn ? 'signingIn' : !refresh ? 'out' : joined ? 'joined' : 'needsName';
    return { state, name, lastSent, waiting: this.waiting || undefined, error: this.error };
  }
  private tell() {
    this.deps.onStatus(this.status());
    return this.status();
  }

  private async request(path: string, body: unknown, token?: string): Promise<any> {
    let res: Response;
    try {
      res = await this.deps.fetch(this.deps.url + path, {
        method: 'POST',
        headers: { apikey: this.deps.key, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch {
      throw new LbError('OFFLINE');
    }
    const raw = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      /* not JSON */
    }
    if (res.ok) return json;
    this.deps.log?.('leaderboard', path.split('?')[0], res.status, json?.code ?? json?.error_code ?? '', json?.message ?? json?.msg ?? '');
    if (res.status >= 500 || res.status === 429) throw new LbError('OFFLINE');
    if (res.status === 401) throw new LbError('UNAUTHORIZED');
    throw new LbError(typeof json?.message === 'string' ? json.message : `HTTP_${res.status}`);
  }

  private async keepSession(json: any) {
    if (typeof json?.access_token !== 'string' || typeof json?.refresh_token !== 'string') throw new LbError('BAD_SESSION');
    this.access = { token: json.access_token, until: Date.now() + (Number(json.expires_in) || 3600) * 1000 - 60_000 };
    this.file.refresh = json.refresh_token;
    // Saved right away: the old one stops working once it's used.
    await this.deps.save(this.file);
    return this.access.token;
  }

  private token(): Promise<string> {
    if (this.access && Date.now() < this.access.until) return Promise.resolve(this.access.token);
    this.refreshing ??= (async () => {
      const session = this.session;
      if (!this.file.refresh) throw new LbError('SIGNED_OUT');
      try {
        const json = await this.request('/auth/v1/token?grant_type=refresh_token', { refresh_token: this.file.refresh });
        if (session !== this.session) throw new LbError('SIGNED_OUT');
        return await this.keepSession(json);
      } catch (e) {
        if (e instanceof LbError && e.message !== 'OFFLINE' && session === this.session) {
          // The sign-in is no longer valid. What was sent stays remembered for the next one.
          this.access = null;
          delete this.file.refresh;
          await this.deps.save(this.file);
          throw new LbError('SIGNED_OUT');
        }
        throw e;
      }
    })().finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  private async rpc(name: string, body: object): Promise<any> {
    try {
      return await this.request(`/rest/v1/rpc/${name}`, body, await this.token());
    } catch (e) {
      if (!(e instanceof LbError) || e.message !== 'UNAUTHORIZED') throw e;
      this.access = null;
      return this.request(`/rest/v1/rpc/${name}`, body, await this.token());
    }
  }

  async join(name: string): Promise<LbStatus> {
    await this.ready;
    if (this.signingIn) return this.status();
    this.error = undefined;
    if (!name.trim()) {
      this.error = MESSAGES.NAME_EMPTY;
      return this.tell();
    }
    if (!this.file.refresh && !(await this.signInWithDiscord())) return this.tell();
    return this.rename(name);
  }

  /** Whether you're signed in now (false: cancelled, or it failed and `error` says so). */
  private async signInWithDiscord(): Promise<boolean> {
    const abort = (this.signingIn = new AbortController());
    this.tell();
    try {
      const verifier = randomBytes(48).toString('base64url');
      const q = new URLSearchParams({
        provider: 'discord',
        redirect_to: `http://127.0.0.1:${LB_PORT}/callback`,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 's256',
      });
      const back = await this.deps.signIn(`${this.deps.url}/auth/v1/authorize?${q}`, abort.signal);
      if (!back) return false;
      const code = back.searchParams.get('code');
      if (!code) throw new LbError('NO_CODE');
      await this.keepSession(await this.request('/auth/v1/token?grant_type=pkce', { auth_code: code, code_verifier: verifier }));
      // Maybe another Discord account than last time: rename() puts it on the board and sends everything.
      this.file.joined = false;
      return true;
    } catch (e) {
      this.deps.log?.('leaderboard sign-in failed', String(e));
      this.error = e instanceof LbError && e.message === 'OFFLINE' ? MESSAGES.OFFLINE : "Discord sign-in didn't work. Please try again.";
      return false;
    } finally {
      this.signingIn = null;
    }
  }

  cancel() {
    this.signingIn?.abort();
  }

  /** Puts you on the board, or changes your name on it. */
  async rename(name: string): Promise<LbStatus> {
    await this.ready;
    this.error = undefined;
    try {
      this.file.name = String(await this.rpc('lb_join', { p_name: name }));
      if (!this.file.joined) {
        // Just joined: everything goes out (again).
        this.file.joined = true;
        this.file.sent = {};
        delete this.file.lastSent;
      }
      await this.deps.save(this.file);
      void this.flush();
    } catch (e) {
      this.error = text(e);
    }
    return this.tell();
  }

  /** The journal changed (or half an hour went by): send what's different. */
  async update(s: LbSummary): Promise<void> {
    await this.ready;
    this.latest = s;
    return this.flush();
  }

  private flush(): Promise<void> {
    this.sending ??= this.sendAll().finally(() => (this.sending = null));
    return this.sending;
  }

  private async sendAll() {
    const session = this.session;
    if (!this.latest || !this.file.joined || !this.file.refresh) return;
    try {
      while (this.latest && session === this.session) {
        const { level, days } = this.latest;
        const todo = changedDays(days, this.file.sent ?? {}).slice(0, BATCH);
        const recent = Date.now() - Date.parse(this.file.lastSent ?? '') < HEARTBEAT;
        if (!todo.length && level === this.file.level && recent) break;
        this.waiting = true;
        await this.rpc('lb_send', { p_level: level, p_days: todo });
        if (session !== this.session) return;
        // Only what the server took counts as sent.
        this.file.sent = { ...this.file.sent, ...Object.fromEntries(todo.map((d) => [d.date, dayKey(d)])) };
        this.file.level = level;
        this.file.lastSent = new Date().toISOString();
        await this.deps.save(this.file);
      }
      this.waiting = false;
      this.error = undefined;
    } catch (e) {
      if (session !== this.session) return;
      if (e instanceof LbError && e.message === 'NOT_JOINED') {
        // Removed from the board on the server: joining again sends everything.
        this.file.joined = false;
        await this.deps.save(this.file);
      }
      this.error = text(e);
    }
    this.tell();
  }

  async board(from: string | null): Promise<LbBoard> {
    await this.ready;
    try {
      const rows = await this.rpc('lb_board', { p_from: from });
      return { rows: Array.isArray(rows) ? (rows as LbRow[]) : [] };
    } catch (e) {
      const error = text(e);
      if (!this.file.refresh) {
        this.error = error;
        this.tell();
      }
      return { error };
    }
  }

  /** Stop on this PC; the scores stay on the board. */
  async signOut(): Promise<LbStatus> {
    await this.ready;
    this.session++;
    this.access = null;
    this.waiting = false;
    this.error = undefined;
    this.file = { name: this.file.name };
    await this.deps.save(this.file);
    return this.tell();
  }

  /** Delete the scores and the sign-in on the server, then sign out here. */
  async leave(): Promise<LbStatus> {
    await this.ready;
    try {
      await this.rpc('lb_leave', {});
    } catch (e) {
      this.error = e instanceof LbError && e.message === 'OFFLINE' ? "Can't reach the leaderboard, so nothing was deleted yet. Try again later." : text(e);
      return this.tell();
    }
    return this.signOut();
  }
}

/** Opens the browser and waits (5 minutes at most) for the sign-in to come back to this PC. */
export function browserSignIn(open: (url: string) => void, port = LB_PORT) {
  return (url: string, signal: AbortSignal): Promise<URL | null> =>
    new Promise((resolve, reject) => {
      const server = createServer((req, res) => {
        const back = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
        if (back.pathname !== '/callback' || !(back.searchParams.has('code') || back.searchParams.has('error'))) {
          res.writeHead(404).end();
          return;
        }
        const ok = back.searchParams.has('code');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
        res.end(
          `<!doctype html><title>RL Journal NewPath</title><body style="background:#070b16;color:#e6edf9;font:18px system-ui;display:grid;place-items:center;height:90vh"><p>${ok ? 'All done! You can close this page and go back to RL Journal NewPath.' : "The sign-in didn't work. Go back to RL Journal NewPath and try again."}</p>`,
        );
        done(() => resolve(back));
      });
      const done = (end: () => void) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        server.close();
        end();
      };
      const cancel = () => done(() => resolve(null));
      const timer = setTimeout(cancel, 5 * 60_000);
      signal.addEventListener('abort', cancel);
      server.on('error', (e) => done(() => reject(e)));
      server.listen(port, '127.0.0.1', () => open(url));
    });
}
