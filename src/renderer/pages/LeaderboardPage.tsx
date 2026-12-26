// 1.43 (owner's wish): the shared leaderboard. Joining is a choice; until then nothing is sent or shown.
import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, LogOut, RefreshCw, Trash2, Trophy } from 'lucide-react';
import { useStore } from '../store';
import { currentSeason, seasonCalendar } from '../../shared/rlSeasons';
import { PROFILE_NAME_MAX } from '../../shared/model';
import type { LbRow } from '../../shared/leaderboard';
import { sortBoard, type LbSort } from '../lib/leaderboard';
import { rankDef } from '../lib/ranks';
import { relativeTime, todayISO } from '../lib/dates';
import { fmtMinutes, fmtNum } from '../lib/format';
import { RankEmblem } from '../components/RankEmblem';
import { confirmDialog, EmptyState } from '../components/ui';

const SORTS: [LbSort, string][] = [
  ['training', 'Training'],
  ['rank', 'Rank'],
  ['games', 'Ranked games'],
  ['trainingDay', 'Training a day'],
  ['gamesDay', 'Games a day'],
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
  const profileName = useStore((s) => s.data.profile?.name) ?? '';
  const mutate = useStore((s) => s.mutate);
  const [draft, setDraft] = useState(profileName);
  const busy = status.state === 'signingIn';
  // Your journal name is used. Only without one, or when somebody else has it, you type one here (it's your profile's name too).
  const ask = !profileName || status.state === 'needsName';
  const name = (ask ? draft : profileName).trim();
  return (
    <div className="card lb-join">
      <h2>Join the leaderboard</h2>
      <p>
        Everyone on it sees your name, your rank, your training hours, your ranked games and your averages a day. They can also open your profile, with your wins and losses, your picture, your title
        and the activities you trained most, and add you as a friend. You can hide your profile after joining.
      </p>
      <p className="muted small">
        <Lock size={13} /> Your notes, routines and friends list never leave this PC. Your Rocket League accounts are connected as scrambled codes: when another connected
        player has a game with one of them, their app shows your RL Journal name. The accounts in your games are checked the same way and aren't kept. Discord is only used to know it's you: the
        leaderboard keeps your Discord ID (never your e-mail address), and other players don't see it. You can leave and delete everything at any time.
        The leaderboard is shared with RL Journal NewPath, and its maker, ascneded, runs it at Cloudflare.
      </p>
      <form
        className="row"
        style={{ gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (name !== profileName) mutate((d) => void (d.profile = { ...(d.profile ?? {}), name }));
          void window.rlj.leaderboardJoin(name);
        }}
      >
        {ask ? (
          <input className="input" style={{ width: 240 }} value={draft} maxLength={PROFILE_NAME_MAX} disabled={busy} placeholder="Your name" aria-label="Your name" onChange={(e) => setDraft(e.target.value)} />
        ) : (
          <span>
            You join as <b>{profileName}</b>
          </span>
        )}
        <button type="submit" className="btn primary" disabled={busy || !name}>
          {status.state === 'needsName' ? 'Use this name' : 'Join with Discord'}
        </button>
        {busy && (
          <button type="button" className="btn ghost" onClick={() => void window.rlj.leaderboardCancel()}>
            Cancel
          </button>
        )}
      </form>
      {busy ? (
        <p className="muted small">Finish signing in on the page that opened in your browser.</p>
      ) : (
        <p className="muted small">{ask ? 'This is also the name on your Profile page.' : 'The name comes from your Profile page. Change it there and it changes here too.'}</p>
      )}
    </div>
  );
}

function Joined() {
  const status = useStore((s) => s.leaderboard);
  const navigate = useStore((s) => s.navigate);
  const extra = useStore((s) => s.data.settings.rlSeasons);
  const [season, setSeason] = useState(true);
  const [sort, setSort] = useState<LbSort>('training');
  const [rows, setRows] = useState<LbRow[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const now = currentSeason(seasonCalendar(extra), todayISO());

  const [turn, setTurn] = useState(0);
  const refresh = useCallback(() => setTurn((n) => n + 1), []);
  // Again when your own scores arrive, so you see them right away.
  useEffect(() => {
    let old = false;
    setLoading(true);
    void window.rlj.leaderboardBoard(season ? 'season' : 'all').then((b) => {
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
  }, [season, turn, status.lastSent, status.name]);

  const pick = (s: boolean) => {
    if (s !== season) setRows(null);
    setSeason(s);
  };
  const leave = async () => {
    const ok = await confirmDialog({
      title: 'Leave the leaderboard?',
      body: "Your name, scores, profile, connected accounts and sign-in are deleted from it. This can't be undone, but you can join again: your journal stays as it is.",
      confirmLabel: 'Leave and delete',
      danger: true,
    });
    if (ok) await window.rlj.leaderboardLeave();
  };

  return (
    <>
      {status.nameTaken && (
        <div className="card small lb-error" role="alert">
          Somebody on the leaderboard already has the name {status.nameTaken}, so you still show as {status.name}. Pick another name on your{' '}
          <button className="crumb-btn" onClick={() => navigate({ name: 'profile' })}>
            Profile page
          </button>
          .
        </div>
      )}
      {status.accountTaken && (
        <div className="card small lb-error" role="alert">
          One of your Rocket League accounts is already connected to another player, so it doesn't count as yours. If it isn't yours, remove it on the Accounts page.
        </div>
      )}
      {!status.share && (
        <div className="card small lb-share">
          <span>Other players can't open your full profile or add you as a friend. Show them your picture, title and most trained activities, and let connected players see your RL Journal name when one of your Rocket League accounts is in their game?</span>
          <button className="btn small" onClick={() => void window.rlj.leaderboardShare(true)}>
            <Eye size={13} /> Show my profile
          </button>
        </div>
      )}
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
      {rows ? <LeaderboardTable rows={rows} sort={sort} onOpen={(player) => navigate({ name: 'player', player })} /> : !error && <EmptyState icon={<Trophy size={26} />} title="Loading the leaderboard…" />}
      <div className="muted small lb-note">
        Averages a day: over the last 7 days, and over all days of this season so far. Today counts too.
        {(sort === 'trainingDay' || sort === 'gamesDay') && ' Sorted by the last 7 days.'}
      </div>

      <div className="lb-foot">
        <span className="muted small">
          {status.waiting ? 'Your newest scores are waiting to be sent.' : status.lastSent ? `Your scores were sent ${relativeTime(status.lastSent)}.` : 'Your scores are on their way.'}
        </span>
        <span className="row" style={{ gap: 6 }}>
          {status.share && (
            <button className="btn small ghost" onClick={() => void window.rlj.leaderboardShare(false)} title="Others then only see what's on the leaderboard itself, not your picture, title and activities. They can't add you or recognize you in games either.">
              <EyeOff size={13} /> Hide my profile
            </button>
          )}
          <button className="btn small ghost" onClick={() => void window.rlj.leaderboardSignOut()} title="Stop sending from this PC. Your scores stay on the leaderboard.">
            <LogOut size={13} /> Sign out
          </button>
          <button className="btn small ghost" onClick={() => void leave()}>
            <Trash2 size={13} /> Leave and delete my scores
          </button>
        </span>
      </div>
    </>
  );
}

export function LeaderboardTable({ rows, sort, onOpen }: { rows: LbRow[]; sort: LbSort; onOpen: (name: string) => void }) {
  const list = sortBoard(rows, sort);
  return (
    <div className="card lb-card">
      <table className="lb-table">
        <thead>
          <tr>
            <th rowSpan={2}>#</th>
            <th rowSpan={2}>Player</th>
            <th rowSpan={2}>Rank</th>
            <th rowSpan={2} className="num">
              Training
            </th>
            <th rowSpan={2} className="num">
              Ranked games
            </th>
            <th colSpan={2} className="lb-group">
              Training a day
            </th>
            <th colSpan={2} className="lb-group">
              Ranked games a day
            </th>
          </tr>
          <tr className="lb-sub">
            <th className="num">7 days avg</th>
            <th className="num">Season avg</th>
            <th className="num">7 days avg</th>
            <th className="num">Season avg</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r, i) => {
            const def = rankDef(r.level);
            return (
              <tr key={r.name} className={r.me ? 'me' : ''}>
                <td className={`lb-place p${i + 1}`}>{i + 1}</td>
                <td className="lb-name">
                  <button className="lb-open" onClick={() => onOpen(r.name)} title={`Open ${r.name}'s profile`}>
                    {r.name}
                  </button>
                  {r.me && <span className="muted small"> (you)</span>}
                </td>
                <td>
                  <span className="lb-rank" style={{ color: def.colors[0] }}>
                    <RankEmblem level={def.level} size={26} title={def.name} /> {def.name}
                  </span>
                </td>
                <td className="num">{fmtNum(r.hours)} h</td>
                <td className="num">{fmtNum(r.games)}</td>
                <td className="num">{fmtMinutes(r.weekMinutes)}</td>
                <td className="num">{fmtMinutes(r.seasonMinutes)}</td>
                <td className="num">{fmtNum(r.weekGames, 1)}</td>
                <td className="num">{fmtNum(r.seasonGames, 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
