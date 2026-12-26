// 1.32: your friends and your wins and losses against each of them in private matches.
import { useState } from 'react';
import { ChevronDown, Minus, Pencil, Plus, Swords, Trash2, UserPlus, Users } from 'lucide-react';
import { useStore } from '../store';
import { FRIEND_NAME_MAX, type MatchRecord } from '../../shared/model';
import { addPlayer, countByHand, deleteFriend, friendRecords, matchesWithoutFriend, matchOutcome, playersToAdd, renameFriend, sessionFriends, setFriendSession, versusText, type FriendRecord } from '../lib/friends';
import { formatDate, todayISO } from '../lib/dates';
import { currentDate } from '../lib/journal';
import { fmtNum, fmtPct, plural } from '../lib/format';
import { AddPlayer, PlayedWith } from '../components/AddPlayer';
import { FriendButton, FriendDayButton } from '../components/FriendPicker';
import { confirmDialog, EmptyState } from '../components/ui';

export function FriendsPage() {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const navigate = useStore((s) => s.navigate);
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const records = friendRecords(data);
  const others = playersToAdd(data);
  const waiting = matchesWithoutFriend(data);
  // By day, so a whole session can be chosen at once.
  const days = [...new Set(waiting.map((m) => m.dayId))].map((id) => waiting.filter((m) => m.dayId === id));
  const shown = showAll ? days : days.slice(0, 2);
  const today = currentDate(data.settings, todayISO());
  const now = sessionFriends(data, today);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Friends</h1>
          <div className="subtitle">
            <Swords size={15} /> Every game with your friends, on any of their accounts
          </div>
        </div>
        <div className="actions">
          <AddPlayer />
        </div>
      </div>

      {data.settings.ignorePrivateMatches && (
        <div className="card muted small" style={{ marginBottom: 14 }}>
          Private matches aren't logged right now, so new games won't show up here.{' '}
          <button className="crumb-btn" onClick={() => navigate({ name: 'settings', tab: 'games' })}>
            Change it in Settings
          </button>
        </div>
      )}

      {records.length > 0 && (
        <>
          <div className="section-title">
            <h2>Playing against now</h2>
            {now.length > 0 && (
              <button className="btn small ghost" onClick={() => mutate((d) => setFriendSession(d, [], today))}>
                Stop
              </button>
            )}
          </div>
          <div className="card">
            <div className="chips">
              {records.map(({ friend: f }) => (
                <button
                  key={f.id}
                  className={`chip ${now.includes(f.id) ? 'on' : ''}`}
                  aria-pressed={now.includes(f.id)}
                  onClick={() => mutate((d) => setFriendSession(d, now.includes(f.id) ? now.filter((x) => x !== f.id) : [...now, f.id], today))}
                >
                  {f.name}
                </button>
              ))}
            </div>
            <div className="muted small" style={{ marginTop: 10 }}>
              {now.length
                ? `Your next private matches count as ${versusText(data, now)}, until you end the day or press Stop.`
                : 'Pick who you are playing with before you start: your next private matches are filled in by themselves.'}
            </div>
          </div>
        </>
      )}

      {waiting.length > 0 && (
        <>
          <div className="section-title">
            <h2>Who did you play?</h2>
            <span className="muted small">{plural(waiting.length, 'private match', 'private matches')} without a friend</span>
          </div>
          <div className="card">
            {shown.map((list) => (
              <div key={list[0].dayId} className="friend-day">
                <div className="row between">
                  <b>{formatDate(list[0].date)}</b>
                  {list.length > 1 && <FriendDayButton match={list[0]} count={list.length} />}
                </div>
                {list.map((m) => (
                  <MatchLine key={m.id} m={m} />
                ))}
              </div>
            ))}
            {days.length > 2 && (
              <button className="btn ghost small" style={{ marginTop: 6 }} onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show fewer' : `Show all ${days.length} days`}
              </button>
            )}
          </div>
        </>
      )}

      {others.length > 0 && (
        <>
          <div className="section-title">
            <h2>RL Journal players in your games</h2>
          </div>
          <div className="card">
            {others.slice(0, 12).map((p) => (
              <div key={p.id} className="friend-match">
                <b>{p.name}</b>
                <span className="muted">{plural(p.games, 'game')} together</span>
                <button className="btn small" style={{ marginLeft: 'auto' }} onClick={() => mutate((d) => void addPlayer(d, p))}>
                  <UserPlus size={13} /> Add friend
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="section-title">
        <h2>Records</h2>
      </div>
      {records.length ? (
        <div className="friend-list">
          {records.map((r) => (
            <FriendCard key={r.friend.id} r={r} open={open === r.friend.id} onToggle={() => setOpen(open === r.friend.id ? null : r.friend.id)} />
          ))}
        </div>
      ) : (
        <EmptyState icon={<Users size={26} />} title="No friends yet" body="Add a friend by their RL Journal name. They need a Rocket League account connected, so your games together are found by themselves." />
      )}
    </div>
  );
}

function MatchLine({ m }: { m: MatchRecord }) {
  const result = matchOutcome(m);
  return (
    <div className="friend-match">
      <span className={result === 'win' ? 'up' : result === 'loss' ? 'down' : 'muted'}>{result === 'win' ? 'Win' : result === 'loss' ? 'Loss' : 'Unknown'}</span>
      <b>{m.teamScore !== undefined ? `${m.teamScore}–${m.opponentScore ?? 0}${m.overtime ? ' OT' : ''}` : '—'}</b>
      <span className="muted">
        {m.mode} · {formatDate(m.date)} · {new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
        {m.opponents?.length ? ` · ${m.opponents.map((p) => p.name).join(', ')}` : ''}
      </span>
      <PlayedWith match={m} />
      <FriendButton match={m} />
    </div>
  );
}

function FriendCard({ r, open, onToggle }: { r: FriendRecord; open: boolean; onToggle: () => void }) {
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const [draft, setDraft] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const { friend, matches, all, mates, online, wins, losses, streak } = r;
  const games = wins + losses;
  const lead = wins === losses ? (games ? 'All square' : all.length ? 'No private matches yet' : 'No games yet') : wins > losses ? `You lead by ${wins - losses}` : `${friend.name} leads by ${losses - wins}`;
  const rename = () => {
    if (draft === null) return;
    let ok = false;
    mutate((d) => {
      ok = renameFriend(d, friend.id, draft);
    });
    if (!ok) toast({ kind: 'info', title: 'Name not changed', body: 'It is empty, or another friend already has it.' });
    setDraft(null);
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: `Remove ${friend.name}?`,
      body: 'Your record with them is removed. The games stay in your journal.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (ok) mutate((d) => deleteFriend(d, friend.id));
  };
  return (
    <div className="card friend-card">
      <button className="friend-head" aria-expanded={open} onClick={onToggle}>
        <span className="friend-name">
          <b>{friend.name}</b>
          <span className="muted small">
            {lead}
            {streak && streak.count > 1 ? ` · ${streak.count} ${streak.result === 'win' ? 'wins' : 'losses'} in a row` : ''}
            {mates.games ? ` · ${plural(mates.games, 'game')} as teammates` : ''}
          </span>
        </span>
        <span className="friend-score" title="Private matches against each other">
          <span className="up">{fmtNum(wins)}</span>
          <span className="muted">–</span>
          <span className="down">{fmtNum(losses)}</span>
        </span>
        <span className="friend-rate muted small">{games ? `${fmtPct(wins / games)} won` : ''}</span>
        <ChevronDown size={16} className={`chev ${open ? 'open' : ''}`} />
      </button>
      {open && (
        <div className="friend-body">
          {!friend.playerId && (
            <div className="friend-connect">
              <span className="small">
                {friend.name} isn't connected to an RL Journal player yet. Connect them to find your games together on all their accounts.
              </span>
              <AddPlayer friendId={friend.id} />
            </div>
          )}
          {all.length > 0 && (
            <div className="friend-sums">
              {(
                [
                  ['Games together', fmtNum(all.length)],
                  ['As teammates', `${fmtNum(mates.wins)} – ${fmtNum(mates.losses)}`],
                  ['Against, private', `${fmtNum(wins)} – ${fmtNum(losses)}`],
                  ['Against, online', `${fmtNum(online.wins)} – ${fmtNum(online.losses)}`],
                ] as const
              ).map(([label, value]) => (
                <span key={label}>
                  <b>{value}</b>
                  <span className="muted small">{label}</span>
                </span>
              ))}
            </div>
          )}
          {matches.length > 0 && (
            <div className="muted small" style={{ marginBottom: 8 }}>
              Goals in private matches: {fmtNum(r.goalsFor)} for you, {fmtNum(r.goalsAgainst)} for {friend.name}
            </div>
          )}
          {(more ? all : all.slice(0, 20)).map(({ match: m }) => (
            <MatchLine key={m.id} m={m} />
          ))}
          {all.length > 20 && (
            <button className="btn small ghost" onClick={() => setMore(!more)}>
              {more ? 'Show fewer' : `Show all ${all.length} games`}
            </button>
          )}
          <div className="friend-hand">
            <span className="muted small">Games the app didn't log:</span>
            {(['win', 'loss'] as const).map((what) => (
              <span key={what} className="row" style={{ gap: 6 }}>
                <span className="small">{what === 'win' ? 'Wins' : 'Losses'}</span>
                <button className="icon-btn" aria-label={`One ${what} less`} onClick={() => mutate((d) => countByHand(d, friend.id, what, -1))}>
                  <Minus size={14} />
                </button>
                <b>{(what === 'win' ? friend.extraWins : friend.extraLosses) ?? 0}</b>
                <button className="icon-btn" aria-label={`One ${what} more`} onClick={() => mutate((d) => countByHand(d, friend.id, what, 1))}>
                  <Plus size={14} />
                </button>
              </span>
            ))}
          </div>
          {draft === null ? (
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button className="btn small ghost" onClick={() => setDraft(friend.name)}>
                <Pencil size={13} /> Rename
              </button>
              <button className="btn small ghost" onClick={remove}>
                <Trash2 size={13} /> Remove
              </button>
            </div>
          ) : (
            <form
              className="row"
              style={{ gap: 8, marginTop: 10 }}
              onSubmit={(e) => {
                e.preventDefault();
                rename();
              }}
            >
              <input className="input" style={{ width: 200 }} autoFocus value={draft} maxLength={FRIEND_NAME_MAX} aria-label="New name" onChange={(e) => setDraft(e.target.value)} />
              <button type="submit" className="btn small primary">
                Save
              </button>
              <button type="button" className="btn small ghost" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
