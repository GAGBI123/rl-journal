// 1.44 (owner's wish): another player's profile, opened from the leaderboard.
import { useEffect, useState } from 'react';
import { ArrowLeft, Dumbbell, Trophy, UserPlus, UserRound } from 'lucide-react';
import { useStore } from '../store';
import type { LbPlayer, LbTotals } from '../../shared/leaderboard';
import { winRate } from '../lib/leaderboard';
import { rankDef } from '../lib/ranks';
import { TITLE_COLORS, titleText } from '../lib/titles';
import { addPlayer } from '../lib/friends';
import { recognize } from '../lib/recognize';
import { formatLongDate } from '../lib/dates';
import { fmtNum, fmtPct } from '../lib/format';
import { RankEmblem } from '../components/RankEmblem';
import { TitleText } from '../components/PlayerTitle';
import { EmptyState } from '../components/ui';

export function PlayerPage({ name }: { name: string }) {
  const navigate = useStore((s) => s.navigate);
  const [player, setPlayer] = useState<LbPlayer | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let old = false;
    void window.rlj.leaderboardPlayer(name).then((p) => {
      if (old) return;
      if ('error' in p) setError(p.error);
      else setPlayer(p);
    });
    return () => {
      old = true;
    };
  }, [name]);
  if (player) return <PlayerProfile p={player} />;
  return (
    <div className="page">
      <EmptyState
        icon={<UserRound size={26} />}
        title={error || `Loading ${name}…`}
        action={
          error && (
            <button className="btn" onClick={() => navigate({ name: 'leaderboard' })}>
              <ArrowLeft size={14} /> Back to the leaderboard
            </button>
          )
        }
      />
    </div>
  );
}

export function PlayerProfile({ p }: { p: LbPlayer }) {
  const rank = rankDef(p.level);
  const friend = useStore((s) => !!p.tag && !!s.data.friends?.some((f) => f.playerId === p.tag));
  const mutate = useStore((s) => s.mutate);
  const most = Math.max(1, ...p.activities.map((a) => a.hours));
  return (
    <div className="page profile-page">
      <div className="card profile-hero">
        <div className="profile-pic still">{p.picture ? <img src={p.picture} alt={`${p.name}'s picture`} draggable={false} /> : <UserRound size={56} />}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="player-name">{p.name}</h1>
          {p.title && (
            <div className="profile-title" style={{ ['--tc' as any]: TITLE_COLORS[p.title.level] }}>
              <TitleText level={p.title.level} text={titleText(p.title.season, p.title.level)} />
            </div>
          )}
          <div className="muted small" style={{ marginTop: 6 }}>
            {p.me ? 'This is how other players see you' : `On the leaderboard since ${formatLongDate(p.joined)}`}
          </div>
          {!p.me &&
            (friend ? (
              <div className="small" style={{ marginTop: 8 }}>
                On your friends list
              </div>
            ) : p.tag ? (
              <button
                className="btn small"
                style={{ marginTop: 8 }}
                onClick={() => {
                  mutate((d) => void addPlayer(d, { id: p.tag!, name: p.name }));
                  void recognize();
                }}
              >
                <UserPlus size={13} /> Add friend
              </button>
            ) : (
              <div className="muted small" style={{ marginTop: 8 }}>
                No Rocket League account connected, so you can't add them as a friend yet.
              </div>
            ))}
        </div>
        <div className="profile-rank still" style={{ ['--rk' as any]: rank.colors[0] }}>
          <RankEmblem level={p.level} size={80} />
          <div>
            <div className="pr-num">Rank</div>
            <div className="pr-name">{rank.name}</div>
          </div>
        </div>
      </div>

      <Totals title="This season" t={p.season} />
      <Totals title="All time" t={p.all} />

      <div className="section-title">
        <h2>
          <Dumbbell size={14} /> Most trained
        </h2>
      </div>
      <div className="card">
        {p.activities.length ? (
          <div className="profile-hours">
            {p.activities.map((a) => (
              <div key={a.name} className="ph-row">
                <div className="ph-name" title={a.name}>
                  {a.name}
                </div>
                <div className="ph-bar">
                  <div style={{ width: `${(a.hours / most) * 100}%`, background: 'var(--blue)' }} />
                </div>
                <div className="ph-hours">{a.hours ? `${fmtNum(a.hours)} h` : 'under 1 h'}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="muted small">{p.shared ? 'No training logged yet.' : p.me ? "You don't show your full profile. You can turn it on on the Leaderboard page." : `${p.name} doesn't show this.`}</div>
        )}
      </div>
    </div>
  );
}

function Totals({ title, t }: { title: string; t: LbTotals }) {
  const rate = winRate(t);
  const tiles: [string, string][] = [
    [`${fmtNum(t.hours)} h`, 'Timed training'],
    [fmtNum(t.games), 'Ranked games'],
    [`${fmtNum(t.wins)} – ${fmtNum(t.losses)}`, 'Wins – losses'],
    [rate === undefined ? '—' : fmtPct(rate), 'Win rate'],
  ];
  return (
    <>
      <div className="section-title">
        <h2>
          <Trophy size={14} /> {title}
        </h2>
      </div>
      <div className="grid auto profile-tiles">
        {tiles.map(([value, label]) => (
          <div key={label} className="card profile-tile">
            <div className="pt-value">{value}</div>
            <div className="muted small">{label}</div>
          </div>
        ))}
      </div>
    </>
  );
}
