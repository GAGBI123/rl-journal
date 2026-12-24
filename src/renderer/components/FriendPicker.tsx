// 1.32: "who did you play against?" for a private match (day page, a game's details, Friends page).
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Users } from 'lucide-react';
import { useStore } from '../store';
import { FRIEND_NAME_MAX, type MatchRecord } from '../../shared/model';
import { addFriend, friendForPlayer, isPrivateMatch, setMatchFriends, versusText } from '../lib/friends';
import { formatDate } from '../lib/dates';
import { Modal } from './ui';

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

function FriendModal({ match, onClose }: { match: MatchRecord; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const [picked, setPicked] = useState<string[]>(match.friendIds ?? []);
  const [name, setName] = useState('');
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
      setMatchFriends(d, match.id, typed ? [...picked, typed] : picked);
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
      {match.opponents?.length === 1 && (
        <div className="muted small" style={{ marginTop: 10 }}>
          The app remembers {match.opponents[0].name || 'this player'}, so your next private matches against them are filled in by themselves.
        </div>
      )}
    </Modal>
  );
}
