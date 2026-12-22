// 1.20: on the current day, a bar that shows how close you are to the next rank. Click it to open Ranks.
import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useStore } from '../store';
import { currentDate } from '../lib/journal';
import { todayISO } from '../lib/dates';
import { nextRankProgress, rankNow } from '../lib/ranks';
import { RankEmblem } from './RankEmblem';

export function NextRankBar({ seasonId }: { seasonId: string }) {
  const data = useStore((s) => s.data);
  const navigate = useStore((s) => s.navigate);
  const now = useMemo(() => rankNow(data, currentDate(data.settings, todayISO())), [data]);
  const p = nextRankProgress(now);
  if (!p || now.season?.id !== seasonId) return null;
  const { next } = p;
  const pct = Math.floor(p.share * 100);
  const avgText =
    p.avg !== undefined ? `${p.avgDays}-day average ${Math.floor(p.avg)} of ${next.avg} min a day` : `${p.avgDays}-day average (counts from day ${p.avgDays} of the season)`;
  const dayText = `${Math.floor(p.minutes)} of ${next.dayMinutes} min and ${p.games} of ${next.dayGames} ranked games today`;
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
        <div className="muted tiny next-rank-ways">
          {p.way === 'avg' ? `${avgText} · or one big day: ${dayText}` : `One big day: ${dayText} · or ${avgText}`}
        </div>
      </div>
      <ChevronRight size={16} className="muted" />
    </button>
  );
}
