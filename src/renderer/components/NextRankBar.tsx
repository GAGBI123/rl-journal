// 1.20: on the current day, a bar that shows how close you are to the next rank. Click it to open Ranks.
// 1.23: only the average is shown (one big day is hidden). 1.24: and the ranked games average from Warrior up (1.28: from Passionate up).
// 1.26 (owner's wish): toward a secret rank (Possessed, Ascended, Kami!) no numbers, just GODS_TEXT.
// 1.35 / 1.37 (owner's wish): their bar and % appear once you're at 50 % (still without the averages).
// 1.39 (owner's wish): at Kami! there's no next rank: the bar shows what you need today to keep it.
import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useStore } from '../store';
import { currentDate } from '../lib/journal';
import { todayISO } from '../lib/dates';
import { GODS_TEXT, fmtGames, keepProgress, nextRankProgress, rankNow, secretBarPct } from '../lib/ranks';
import { RankEmblem } from './RankEmblem';

export function NextRankBar({ seasonId }: { seasonId: string }) {
  const data = useStore((s) => s.data);
  const navigate = useStore((s) => s.navigate);
  const now = useMemo(() => rankNow(data, currentDate(data.settings, todayISO())), [data]);
  const p = nextRankProgress(now);
  const keep = keepProgress(now);
  if (keep && now.season?.id === seasonId) {
    const pct = Math.floor(keep.share * 100 + 1e-9);
    return (
      <button className="card next-rank" style={{ ['--rk' as any]: keep.def.colors[0] }} onClick={() => navigate({ name: 'ranks' })} title="Open Ranks">
        <RankEmblem level={keep.def.level} size={46} />
        <div className="next-rank-body">
          <div className="next-rank-head">
            <span>
              Keep your rank: <b className="next-rank-name">{keep.def.name}</b>
            </span>
            <b className="next-rank-pct">{pct}%</b>
          </div>
          <div className="rank-bar">
            <div style={{ width: `${pct}%` }} />
          </div>
          <div className="muted tiny next-rank-ways">
            Timed training today: {Math.floor(keep.training.avg)} of {keep.training.min} min
          </div>
          {keep.games && (
            <div className="muted tiny">
              {keep.games.days}-day ranked games average: {fmtGames(keep.games.avg)} of {keep.games.min} a day
            </div>
          )}
        </div>
        <ChevronRight size={16} className="muted" />
      </button>
    );
  }
  if (!p || now.season?.id !== seasonId) return null;
  const { next } = p;
  if (next.secret) {
    const near = secretBarPct(p);
    return (
      <button className="card next-rank" style={{ ['--rk' as any]: next.colors[0] }} onClick={() => navigate({ name: 'ranks' })} title="Open Ranks">
        <RankEmblem level={next.level} size={46} />
        <div className="next-rank-body">
          <div className="next-rank-head">
            <span>
              Next rank: <b className="next-rank-name">{next.name}</b>
            </span>
            {near !== undefined && <b className="next-rank-pct">{near}%</b>}
          </div>
          {near !== undefined && (
            <div className="rank-bar">
              <div style={{ width: `${near}%` }} />
            </div>
          )}
          <div className="muted tiny next-rank-ways">{GODS_TEXT}</div>
        </div>
        <ChevronRight size={16} className="muted" />
      </button>
    );
  }
  const pct = Math.floor(p.share * 100);
  const avgText =
    p.avg !== undefined
      ? `${p.avgDays}-day timed training average: ${Math.floor(p.avg)} of ${next.avg} min a day`
      : `${p.avgDays}-day timed training average: ${next.avg} min a day (counts from day ${p.avgDays} of the season)`;
  // 1.24: Warrior and up also need an average of ranked games (1.28: Passionate too).
  const gamesText =
    next.avgGames === undefined
      ? undefined
      : p.games !== undefined
        ? `Ranked games average: ${fmtGames(p.games)} of ${next.avgGames} a day`
        : `Ranked games average: ${next.avgGames} a day`;
  return (
    <button className="card next-rank" style={{ ['--rk' as any]: next.colors[0] }} onClick={() => navigate({ name: 'ranks' })} title="Open Ranks">
      <RankEmblem level={next.level} size={46} />
      <div className="next-rank-body">
        <div className="next-rank-head">
          <span>
            Next rank: <b className="next-rank-name">{next.name}</b>
          </span>
          <b className="next-rank-pct">{pct}%</b>
        </div>
        <div className="rank-bar">
          <div style={{ width: `${pct}%` }} />
        </div>
        <div className="muted tiny next-rank-ways">{avgText}</div>
        {gamesText && <div className="muted tiny">{gamesText}</div>}
      </div>
      <ChevronRight size={16} className="muted" />
    </button>
  );
}
