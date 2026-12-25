// 1.32: "who did you play against?" for a private match (day page, a game's details, Friends page).
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Users } from 'lucide-react';
import { useStore } from '../store';
import { FRIEND_NAME_MAX, type MatchRecord } from '../../shared/model';
import { addFriend, friendForPlayer, isPrivateMatch, restOfDay, sessionFriends, setDayFriends, setFriendSession, setMatchFriends, versusText } from '../lib/friends';
import { formatDate, todayISO } from '../lib/dates';
import { currentDate } from '../lib/journal';
import { Modal, Toggle } from './ui';

/** Choose once for all of a day's private matches without a friend. `match` = the newest of them. */
export function FriendDayButton({ match, count }: { match: MatchRecord; count: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn small" onClick={() => setOpen(true)}>
        <Users size={14} /> Choose for all {count}
      </button>
      {open && createPortal(<FriendModal match={match} wholeDay onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

export function FriendButton({ match }: { match: MatchRecord }) {
  const data = useStore((s) => s.data);
  const [open, setOpen] = useState(false);
  if (!isPrivateMatch(match)) return null;
  const vs = versusText(data, match.friendIds);
  return (
    <>
      <button className={`friend-btn ${vs ? 'set' : ''}`} title={vs ? 'Change who you played against' : 'Choose who you played against'} onClick={() => setOpen(true)}>
        <Users size={12} /> {vs || (match.friendIds ? 'No friend' : 'Who did you play?')}
      </button>
      {/* On the page itself: inside a table or a glass card the window would be squeezed into it. */}
      {open && createPortal(<FriendModal match={match} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function FriendModal({ match, wholeDay = false, onClose }: { match: MatchRecord; wholeDay?: boolean; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const [picked, setPicked] = useState<string[]>(match.friendIds ?? []);
  const [name, setName] = useState('');
  const rest = restOfDay(data, match).length;
  const [all, setAll] = useState(wholeDay);
  // Games still to come: only for a match of the current day.
  const today = currentDate(data.settings, todayISO());
  const [next, setNext] = useState(() => sessionFriends(data, today).length > 0);
  const [nextTouched, setNextTouched] = useState(false);
  const friends = [...(data.friends ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  // Players of the game that aren't on the list yet: one click adds them.
  const newPlayers = (match.opponents ?? []).filter(
    (p) => p.name && !friendForPlayer(data, p) && !friends.some((f) => f.name.toLowerCase() === p.name.toLowerCase()),
  );
  const toggle = (id: string) => setPicked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const add = (n: string) => {
    let id: string | undefined;
    mutate((d) => {
      id = addFriend(d, n)?.id;
    });
    if (id) setPicked((l) => (l.includes(id!) ? l : [...l, id!]));
  };
  const save = () => {
    // A name typed in but not added yet counts too.
    mutate((d) => {
      const typed = addFriend(d, name)?.id;
      const ids = typed ? [...picked, typed] : picked;
      if (all) setDayFriends(d, match.id, ids);
      else setMatchFriends(d, match.id, ids);
      // Changing one old game doesn't change who is being played now, unless the user touched the switch.
      if (nextTouched) setFriendSession(d, next ? ids : [], today);
    });
    onClose();
  };
  const score = match.teamScore !== undefined ? ` · ${match.teamScore}–${match.opponentScore ?? 0}` : '';
  return (
    <Modal
      title="Who did you play against?"
      subtitle={`${match.mode} · ${formatDate(match.date)} ${new Date(match.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${score}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            <Check size={15} /> Save
          </button>
        </>
      }
    >
      {newPlayers.length > 0 && (
        <>
          <div className="muted small" style={{ marginBottom: 6 }}>
            In this game
          </div>
          <div className="chips" style={{ marginBottom: 14 }}>
            {newPlayers.map((p, i) => (
              <button key={`${p.name}-${i}`} className="chip dashed" title="Add to your friends" onClick={() => add(p.name)}>
                <Plus size={14} /> {p.name}
              </button>
            ))}
          </div>
        </>
      )}
      {friends.length > 0 && (
        <>
          <div className="muted small" style={{ marginBottom: 6 }}>
            Your friends
          </div>
          <div className="chips" style={{ marginBottom: 14 }}>
            {friends.map((f) => (
              <button key={f.id} className={`chip ${picked.includes(f.id) ? 'on' : ''}`} aria-pressed={picked.includes(f.id)} onClick={() => toggle(f.id)}>
                {f.name}
              </button>
            ))}
          </div>
        </>
      )}
      <form
        className="row"
        style={{ gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          add(name);
          setName('');
        }}
      >
        <input className="input" value={name} maxLength={FRIEND_NAME_MAX} placeholder="Add a friend by name" aria-label="Friend's name" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn" disabled={!name.trim()}>
          <Plus size={15} /> Add
        </button>
      </form>
      {rest > 0 && (
        <Toggle
          title={`All private matches of this day (${rest} more)`}
          desc="Only the ones without a friend yet."
          on={all}
          onChange={setAll}
        />
      )}
      {match.date === today && (
        <Toggle
          title="My next private matches too"
          desc="Until you end the day, or stop it on the Friends page."
          on={next}
          onChange={(v) => {
            setNext(v);
            setNextTouched(true);
          }}
        />
      )}
      {match.opponents?.length === 1 && (
        <div className="muted small" style={{ marginTop: 10 }}>
          The app remembers {match.opponents[0].name || 'this player'}, so your next private matches against them are filled in by themselves.
        </div>
      )}
    </Modal>
  );
}
