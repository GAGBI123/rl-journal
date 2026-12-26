// 1.43 (owner's wish): the shared leaderboard. Joining is a choice; until then nothing is sent or shown.
import { useCallback, useEffect, useState } from 'react';
import { Lock, LogOut, Pencil, RefreshCw, Trash2, Trophy } from 'lucide-react';
import { useStore } from '../store';
import { currentSeason, seasonCalendar } from '../../shared/rlSeasons';
import { PROFILE_NAME_MAX } from '../../shared/model';
import type { LbRow } from '../../shared/leaderboard';
import { sortBoard, winRate, WINRATE_GAMES, type LbSort } from '../lib/leaderboard';
import { rankDef } from '../lib/ranks';
import { relativeTime, todayISO } from '../lib/dates';
import { fmtNum, fmtPct } from '../lib/format';
import { RankEmblem } from '../components/RankEmblem';
import { confirmDialog, EmptyState } from '../components/ui';

const SORTS: [LbSort, string][] = [
  ['training', 'Training'],
  ['rank', 'Rank'],
  ['games', 'Ranked games'],
  ['winrate', 'Win rate'],
];

export function LeaderboardPage() {
  const status = useStore((s) => s.leaderboard);
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Leaderboard</h1>
          <div className="subtitle">
            <Trophy size={15} /> Everyone who joined, from the same training and ranked games your rank counts
          </div>
        </div>
      </div>
      {status.error && <div className="card small lb-error" role="alert">{status.error}</div>}
      {status.state === 'joined' ? <Joined /> : <Join />}
    </div>
  );
}

function Join() {
  const status = useStore((s) => s.leaderboard);
  const profileName = useStore((s) => s.data.profile?.name);
  const [name, setName] = useState(status.name ?? profileName ?? '');
  const busy = status.state === 'signingIn';
  return (
    <div className="card lb-join">
      <h2>Join the leaderboard</h2>
      <p>Everyone on it sees your name, your rank, your training hours, and your ranked games, wins and losses.</p>
      <p className="muted small">
        <Lock size={13} /> Your notes, routines, friends and Rocket League accounts never leave this PC. Discord is only used to know it's you: signing in gives the
        leaderboard's database your Discord name, picture and e-mail address, and other players never see those. You can leave and delete everything at any time.
      </p>
      <form
        className="row"
        style={{ gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          void window.rlj.leaderboardJoin(name);
        }}
      >
        <input className="input" style={{ width: 240 }} value={name} maxLength={PROFILE_NAME_MAX} disabled={busy} placeholder="Your name on the leaderboard" aria-label="Your name on the leaderboard" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn primary" disabled={busy || !name.trim()}>
          {status.state === 'needsName' ? 'Use this name' : 'Join with Discord'}
        </button>
        {busy && (
          <button type="button" className="btn ghost" onClick={() => void window.rlj.leaderboardCancel()}>
            Cancel
          </button>
        )}
      </form>
      {busy && <p className="muted small">Finish signing in on the page that opened in your browser.</p>}
    </div>
  );
}

function Joined() {
  const status = useStore((s) => s.leaderboard);
  const extra = useStore((s) => s.data.settings.rlSeasons);
  const [season, setSeason] = useState(true);
  const [sort, setSort] = useState<LbSort>('training');
  const [rows, setRows] = useState<LbRow[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const now = currentSeason(seasonCalendar(extra), todayISO());
  const from = season && now ? now.start : null;

  const [turn, setTurn] = useState(0);
  const refresh = useCallback(() => setTurn((n) => n + 1), []);
  // Again when your own scores arrive, so you see them right away.
  useEffect(() => {
    let old = false;
    setLoading(true);
    void window.rlj.leaderboardBoard(from).then((b) => {
      if (old) return;
      setLoading(false);
      // Without a connection the last board stays.
      if ('error' in b) setError(b.error);
      else {
        setError('');
        setRows(b.rows);
      }
    });
    return () => {
      old = true;
    };
  }, [from, turn, status.lastSent, status.name]);

  const pick = (s: boolean) => {
    if (s !== season) setRows(null);
    setSeason(s);
  };
  const leave = async () => {
    const ok = await confirmDialog({
      title: 'Leave the leaderboard?',
      body: "Your name, scores and sign-in are deleted from it. This can't be undone, but you can join again: your journal stays as it is.",
      confirmLabel: 'Leave and delete',
      danger: true,
    });
    if (ok) await window.rlj.leaderboardLeave();
  };

  return (
    <>
      <div className="lb-bar">
        <div className="chips">
          <button className={`chip ${season ? 'on' : ''}`} aria-pressed={season} onClick={() => pick(true)}>
            {now ? `Season ${now.number}` : 'This season'}
          </button>
          <button className={`chip ${season ? '' : 'on'}`} aria-pressed={!season} onClick={() => pick(false)}>
            All time
          </button>
        </div>
        <div className="chips">
          {SORTS.map(([id, label]) => (
            <button key={id} className={`chip ${sort === id ? 'on' : ''}`} aria-pressed={sort === id} onClick={() => setSort(id)}>
              {label}
            </button>
          ))}
        </div>
        <button className="icon-btn" onClick={refresh} disabled={loading} title="Refresh" aria-label="Refresh">
          <RefreshCw size={15} />
        </button>
      </div>

      {error && error !== status.error && <div className="card small lb-error">{error}</div>}
      {rows ? <LeaderboardTable rows={rows} sort={sort} /> : !error && <EmptyState icon={<Trophy size={26} />} title="Loading the leaderboard…" />}
      {sort === 'winrate' && <div className="muted small lb-note">Players with fewer than {WINRATE_GAMES} ranked games come last.</div>}

      <div className="lb-foot">
        <span className="muted small">
          {status.waiting ? 'Your newest scores are waiting to be sent.' : status.lastSent ? `Your scores were sent ${relativeTime(status.lastSent)}.` : 'Your scores are on their way.'}
        </span>
        {draft === null ? (
          <span className="row" style={{ gap: 6 }}>
            <button className="btn small ghost" onClick={() => setDraft(status.name ?? '')}>
              <Pencil size={13} /> Change name
            </button>
            <button className="btn small ghost" onClick={() => void window.rlj.leaderboardSignOut()} title="Stop sending from this PC. Your scores stay on the leaderboard.">
              <LogOut size={13} /> Sign out
            </button>
            <button className="btn small ghost" onClick={() => void leave()}>
              <Trash2 size={13} /> Leave and delete my scores
            </button>
          </span>
        ) : (
          <form
            className="row"
            style={{ gap: 6 }}
            onSubmit={(e) => {
              e.preventDefault();
              void window.rlj.leaderboardRename(draft).then((s) => s && !s.error && setDraft(null));
            }}
          >
            <input className="input" style={{ width: 200 }} autoFocus value={draft} maxLength={PROFILE_NAME_MAX} aria-label="New name" onChange={(e) => setDraft(e.target.value)} />
            <button type="submit" className="btn small primary" disabled={!draft.trim()}>
              Save
            </button>
            <button type="button" className="btn small ghost" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </form>
        )}
      </div>
    </>
  );
}

export function LeaderboardTable({ rows, sort }: { rows: LbRow[]; sort: LbSort }) {
  const list = sortBoard(rows, sort);
  return (
    <div className="card lb-card">
      <table className="lb-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Player</th>
            <th>Rank</th>
            <th className="num">Training</th>
            <th className="num">Ranked games</th>
            <th className="num">Wins – losses</th>
            <th className="num">Win rate</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r, i) => {
            const rate = winRate(r);
            const def = r.level ? rankDef(r.level) : undefined;
            return (
              <tr key={r.name} className={r.me ? 'me' : ''}>
                <td className={`lb-place p${i + 1}`}>{i + 1}</td>
                <td className="lb-name">
                  {r.name}
                  {r.me && <span className="muted small"> (you)</span>}
                </td>
                <td>
                  {def ? (
                    <span className="lb-rank" style={{ color: def.colors[0] }}>
                      <RankEmblem level={def.level} size={26} title={def.name} /> {def.name}
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td className="num">{fmtNum(r.hours)} h</td>
                <td className="num">{fmtNum(r.games)}</td>
                <td className="num">
                  <span className="up">{fmtNum(r.wins)}</span> – <span className="down">{fmtNum(r.losses)}</span>
                </td>
                <td className="num">{rate === undefined ? '—' : fmtPct(rate)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
