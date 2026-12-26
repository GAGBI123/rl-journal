// 1.44 (owner's wish): friends are added by their RL Journal name, and only when they connected a Rocket League account.
import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useStore } from '../store';
import { PROFILE_NAME_MAX } from '../../shared/model';
import { addPlayer, connectFriend, playedText } from '../lib/friends';
import { recognize } from '../lib/recognize';
import type { MatchRecord } from '../../shared/model';

/** `friendId`: connect that friend (from before 1.44) instead of adding a new one. */
export function AddPlayer({ friendId, onAdded }: { friendId?: string; onAdded?: (id: string) => void }) {
  const status = useStore((s) => s.leaderboard);
  const navigate = useStore((s) => s.navigate);
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  if (status.state !== 'joined' || !status.share) {
    return (
      <div className="muted small">
        To add friends, both of you need to be connected.{' '}
        <button type="button" className="crumb-btn" onClick={() => navigate({ name: 'leaderboard' })}>
          {status.state === 'joined' ? 'Press "Show my profile" on the Leaderboard page' : 'Join on the Leaderboard page'}
        </button>
      </div>
    );
  }
  const add = async () => {
    setBusy(true);
    const p = await window.rlj.leaderboardPlayer(name.trim());
    setBusy(false);
    const no = (body: string) => toast({ kind: 'info', title: 'Friend not added', body });
    if ('error' in p) return no(p.error);
    if (p.me) return no("That's you.");
    if (!p.tag) return no(`${p.name} hasn't connected a Rocket League account to RL Journal yet, so you can't add them.`);
    const player = { id: p.tag, name: p.name };
    let id: string | undefined;
    mutate((d) => {
      id = friendId ? (connectFriend(d, friendId, player) ? friendId : undefined) : addPlayer(d, player).id;
    });
    if (!id) return no(`${p.name} is already on your friends list.`);
    setName('');
    onAdded?.(id);
    void recognize();
  };
  return (
    <form
      className="row"
      style={{ gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <input className="input" style={{ width: 220 }} value={name} maxLength={PROFILE_NAME_MAX} placeholder="Their RL Journal name" aria-label="Their RL Journal name" onChange={(e) => setName(e.target.value)} />
      <button type="submit" className={friendId ? 'btn' : 'btn primary'} disabled={busy || !name.trim()}>
        <UserPlus size={15} /> {friendId ? 'Connect' : 'Add friend'}
      </button>
    </form>
  );
}

/** "with Sam" / "vs Alex" on a game, for friends and other RL Journal players. */
export function PlayedWith({ match }: { match: MatchRecord }) {
  const text = useStore((s) => playedText(s.data, match));
  return text ? (
    <span className="played-with" title="They use RL Journal, or are on your friends list">
      {text}
    </span>
  ) : null;
}
