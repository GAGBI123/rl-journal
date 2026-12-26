// 1.43: signs in to the leaderboard with Discord and sends the player's summary. What was sent is remembered in
// leaderboard.json (not in the journal, so the sign-in never ends up in a backup): anything that didn't arrive is
// simply still different, and goes out the next time.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { changedDays, dayKey, LB_ASK, LB_PORT, type LbBoard, type LbFound, type LbPlayer, type LbRow, type LbStatus, type LbSummary } from '../shared/leaderboard';

export interface LbFile {
  /** The key this PC got when signing in. */
  token?: string;
  name?: string;
  joined?: boolean;
  level?: number;
  lastSent?: string;
  sent?: Record<string, string>;
  /** 1.44: others may see the profile. Unset for players who joined before it existed, until they say yes. */
  share?: boolean;
  /** Hash of the profile as last sent. */
  profileKey?: string;
}

export interface LbDeps {
  url: string;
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
  NAME_TAKEN: 'Somebody on the leaderboard already has that name. Pick another one.',
  NO_PLAYER: "This player isn't on the leaderboard. Check the name.",
  NAME_EMPTY: 'Type a name first.',
  SIGNED_OUT: 'You were signed out. Join with Discord again to keep sending; your scores are still there.',
  OFFLINE: "Can't reach the leaderboard right now. Your scores are kept and sent later.",
};
class LbError extends Error {}
const text = (e: unknown) => (e instanceof LbError && MESSAGES[e.message]) || 'Something went wrong with the leaderboard. Try again later.';

/** Rocket League account ids only leave this PC as hashes. */
const hashAccount = (id: string) => createHash('sha256').update(`rl:${id.trim().toLowerCase()}`).digest('base64url');

export class Leaderboard {
  private file: LbFile = {};
  private latest: LbSummary | null = null;
  private sending: Promise<void> | null = null;
  private signingIn: AbortController | null = null;
  private error?: string;
  private waiting = false;
  /** The profile name last tried (once per start, so a name that became free is found again). */
  private triedName?: string;
  private nameTaken?: string;
  /** Hash of the profile sent since the start: one with an account of somebody else is tried again next time. */
  private sentProfile?: string;
  private accountTaken = false;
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
    const { token, joined, name, lastSent, share } = this.file;
    const state = this.signingIn ? 'signingIn' : !token ? 'out' : joined ? 'joined' : 'needsName';
    return { state, name, lastSent, waiting: this.waiting || undefined, error: this.error, share: !!share, nameTaken: this.nameTaken, accountTaken: this.accountTaken || undefined };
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
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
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
    this.deps.log?.('leaderboard', path, res.status, json?.error ?? '');
    if (res.status >= 500 || res.status === 429) throw new LbError('OFFLINE');
    throw new LbError(typeof json?.error === 'string' ? json.error : `HTTP_${res.status}`);
  }

  /** A question only the signed-in player can ask. */
  private async ask(path: string, body: object): Promise<any> {
    const { token } = this.file;
    if (!token) throw new LbError('SIGNED_OUT');
    try {
      return await this.request(path, body, token);
    } catch (e) {
      if (e instanceof LbError && e.message === 'SIGNED_OUT' && this.file.token === token) {
        // The sign-in is no longer valid. What was sent stays remembered for the next one.
        delete this.file.token;
        await this.deps.save(this.file);
      }
      throw e;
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
    if (!this.file.token && !(await this.signInWithDiscord())) return this.tell();
    return this.enter(name);
  }

  /** Whether you're signed in now (false: cancelled, or it failed and `error` says so). */
  private async signInWithDiscord(): Promise<boolean> {
    const abort = (this.signingIn = new AbortController());
    this.tell();
    try {
      const verifier = randomBytes(48).toString('base64url');
      const back = await this.deps.signIn(`${this.deps.url}/login?challenge=${createHash('sha256').update(verifier).digest('base64url')}`, abort.signal);
      if (!back) return false;
      const code = back.searchParams.get('code');
      if (!code) throw new LbError('NO_CODE');
      const { token } = await this.request('/token', { code, verifier });
      if (typeof token !== 'string' || !token) throw new LbError('NO_TOKEN');
      this.file.token = token;
      // Maybe another Discord account than last time: enter() puts it on the board and sends everything.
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

  /** Puts you on the board. */
  private async enter(name: string): Promise<LbStatus> {
    try {
      this.file.name = String((await this.ask('/join', { name })).name);
      this.triedName = name;
      this.nameTaken = undefined;
      // Just joined: everything goes out (again). The join page says the profile is shared; hiding it is remembered.
      this.file.joined = true;
      this.file.sent = {};
      this.file.share ??= true;
      this.sentProfile = undefined;
      delete this.file.profileKey;
      delete this.file.lastSent;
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

  /** The journal's profile name is the leaderboard name. If somebody else has it, the old one stays. */
  private async sendName(name: string | undefined) {
    if (!name || name === this.file.name || name === this.triedName) {
      if (name && name === this.file.name) this.nameTaken = undefined;
      return;
    }
    try {
      this.file.name = String((await this.ask('/join', { name })).name);
      this.nameTaken = undefined;
      await this.deps.save(this.file);
    } catch (e) {
      if (!(e instanceof LbError) || e.message !== 'NAME_TAKEN') throw e;
      this.nameTaken = name;
    }
    this.triedName = name;
  }

  private async sendProfile(profile: LbSummary['profile']) {
    if (!this.file.share || !profile) return;
    const body = { ...profile, accounts: (profile.accounts ?? []).map(hashAccount) };
    const key = createHash('sha256').update(JSON.stringify(body)).digest('base64url');
    if (key === this.file.profileKey || key === this.sentProfile) return;
    const { taken } = await this.ask('/profile', body);
    this.sentProfile = key;
    this.accountTaken = taken > 0;
    if (this.accountTaken) delete this.file.profileKey;
    else this.file.profileKey = key;
    await this.deps.save(this.file);
  }

  private async sendAll() {
    const session = this.session;
    if (!this.latest || !this.file.joined || !this.file.token) return;
    try {
      await this.sendName(this.latest.name);
      if (session !== this.session) return;
      await this.sendProfile(this.latest.profile);
      while (this.latest && session === this.session) {
        const { level, days } = this.latest;
        const todo = changedDays(days, this.file.sent ?? {}).slice(0, BATCH);
        const recent = Date.now() - Date.parse(this.file.lastSent ?? '') < HEARTBEAT;
        if (!todo.length && level === this.file.level && recent) break;
        this.waiting = true;
        await this.ask('/send', { level, days: todo });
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

  async board(scope: 'season' | 'all'): Promise<LbBoard> {
    await this.ready;
    try {
      const { rows } = await this.ask('/board', { scope });
      return { rows: Array.isArray(rows) ? (rows as LbRow[]) : [] };
    } catch (e) {
      const error = text(e);
      if (!this.file.token) {
        this.error = error;
        this.tell();
      }
      return { error };
    }
  }

  async player(name: string): Promise<LbPlayer | { error: string }> {
    await this.ready;
    try {
      return await this.ask('/player', { name });
    } catch (e) {
      return { error: text(e) };
    }
  }

  /** Which of these Rocket League accounts belong to RL Journal players. null: couldn't ask (or you aren't connected yourself). */
  async recognize(accounts: string[]): Promise<LbFound[] | null> {
    await this.ready;
    if (!this.file.joined || !this.file.share) return null;
    const ids = new Map(accounts.map((a) => [hashAccount(a), a]));
    const hashes = [...ids.keys()];
    const out: LbFound[] = [];
    try {
      for (let i = 0; i < hashes.length; i += LB_ASK) {
        const { players } = await this.ask('/recognize', { accounts: hashes.slice(i, i + LB_ASK) });
        for (const p of players as LbFound[]) {
          const account = ids.get(p.account);
          if (account) out.push({ account, id: String(p.id), name: String(p.name) });
        }
      }
      return out;
    } catch {
      return null;
    }
  }

  /** Show your profile to other players, or take it off the leaderboard. */
  async setShare(on: boolean): Promise<LbStatus> {
    await this.ready;
    // Not while a send is still on its way: it could put the profile back.
    await this.sending;
    this.error = undefined;
    try {
      if (!on) await this.ask('/profile', { off: true });
      this.file.share = on;
      this.sentProfile = undefined;
      this.accountTaken = false;
      delete this.file.profileKey;
      await this.deps.save(this.file);
      if (on) await this.flush();
    } catch (e) {
      this.error = e instanceof LbError && e.message === 'OFFLINE' ? "Can't reach the leaderboard, so your profile still shows. Try again later." : text(e);
    }
    return this.tell();
  }

  /** Stop on this PC; the scores stay on the board. */
  async signOut(gone = false): Promise<LbStatus> {
    await this.ready;
    this.session++;
    // If the leaderboard can't be reached the key just stays unused.
    if (this.file.token && !gone) void this.request('/signout', {}, this.file.token).catch(() => undefined);
    this.waiting = false;
    this.error = undefined;
    this.triedName = this.nameTaken = this.sentProfile = undefined;
    this.accountTaken = false;
    this.file = { name: this.file.name, ...(this.file.share === false ? { share: false } : {}) };
    await this.deps.save(this.file);
    return this.tell();
  }

  /** Delete the scores and the sign-in on the server, then sign out here. */
  async leave(): Promise<LbStatus> {
    await this.ready;
    try {
      await this.ask('/leave', {});
    } catch (e) {
      this.error = e instanceof LbError && e.message === 'OFFLINE' ? "Can't reach the leaderboard, so nothing was deleted yet. Try again later." : text(e);
      return this.tell();
    }
    return this.signOut(true);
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
