// 1.17: Ranks: your rank this season, what the next rank needs, how to keep it, and every rank.
import { useMemo } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, Crown, Flame, Info, Lock, Medal, ShieldCheck, Swords, Target, TriangleAlert } from 'lucide-react';
import { useStore } from '../store';
import { currentDate, seasonLabel } from '../lib/journal';
import { addDays, diffDays, formatDate, todayISO } from '../lib/dates';
import { AVG_DAYS, RANKS, SAFE_DAYS, SEASON_RESET, TOP_LEVEL, fmtAvg, holdText, rankDef, rankNow, reachText, type RankDef, type RankEvent, type SeasonRank } from '../lib/ranks';
import { RankEmblem } from '../components/RankEmblem';
import { EmptyState } from '../components/ui';

const rkStyle = (r: RankDef) => ({ ['--rk' as any]: r.colors[0] });

function Bar(props: { value: number; max: number; mark?: number }) {
  const pct = Math.min(100, (Math.max(0, props.value) / Math.max(1, props.max)) * 100);
  return (
    <div className={`rank-bar ${props.value >= props.max ? 'done' : ''}`}>
      <div style={{ width: `${pct}%` }} />
      {props.mark !== undefined && <span className="rank-bar-mark" style={{ left: `${Math.min(100, (props.mark / Math.max(1, props.max)) * 100)}%` }} />}
    </div>
  );
}

/** The state of the rank you hold: can't be lost / safe for now / fine / in danger. */
function holdState(def: RankDef, rank: SeasonRank | undefined, today: string, live: boolean) {
  if (!rank || !live || def.hold.kind === 'locked') return { kind: 'locked' as const };
  const safeFrom = addDays(rank.since, SAFE_DAYS);
  if (today < safeFrom) return { kind: 'safe' as const, safeFrom };
  if (rank.avg !== undefined && rank.avg < def.hold.min) return { kind: 'warn' as const };
  return { kind: 'ok' as const };
}

function eventText(e: RankEvent) {
  const to = rankDef(e.to).name;
  if (e.how === 'drop') return { title: `Dropped to ${to}`, how: '7-day average too low' };
  return { title: `Ranked up to ${to}`, how: e.how === 'avg' ? '7-day average' : 'one big day' };
}

export function RanksPage() {
  const data = useStore((s) => s.data);
  const navigate = useStore((s) => s.navigate);
  const today = currentDate(data.settings, todayISO());
  const now = useMemo(() => rankNow(data, today), [data, today]);
  const def = rankDef(now.level);
  const next = now.level < TOP_LEVEL ? rankDef(now.level + 1) : undefined;
  const rank = now.rank;
  const season = now.season;
  const hold = holdState(def, rank, today, now.live);
  const seasonsById = new Map(data.seasons.map((s) => [s.id, s]));
  const past = [...now.all].reverse();

  return (
    <div className="page ranks-page">
      <div className="card rank-hero" style={rkStyle(def)}>
        <RankEmblem level={now.level} size={136} animated />
        <div style={{ flex: 1, minWidth: 240 }}>
          <div className="rank-kicker">
            Rank {now.level} of {TOP_LEVEL}
          </div>
          <div className="rank-hero-name">{def.name}</div>
          <div className="muted">{def.tagline}</div>
          <div className="small" style={{ marginTop: 8, color: 'var(--text-2)' }}>
            {!season
              ? 'Start a season and every minute of training counts toward your next rank.'
              : now.live
                ? `${seasonLabel(season)} · you started this season as ${rankDef(rank?.start ?? 1).name}`
                : `${seasonLabel(season)} is over. Your next season starts as ${rankDef(now.nextStart).name}.`}
          </div>
          <div className="rank-chips">
            {hold.kind === 'locked' && now.live && now.level > 1 && (
              <span className="rank-chip good">
                <Lock size={13} /> Can't be lost this season
              </span>
            )}
            {hold.kind === 'safe' && (
              <span className="rank-chip good">
                <ShieldCheck size={13} /> Safe until {formatDate(hold.safeFrom)}
              </span>
            )}
            {hold.kind === 'ok' && (
              <span className="rank-chip good">
                <ShieldCheck size={13} /> Holding strong
              </span>
            )}
            {hold.kind === 'warn' && (
              <span className="rank-chip warn">
                <TriangleAlert size={13} /> Your rank is in danger
              </span>
            )}
            {rank?.avg !== undefined && (
              <span className="rank-chip">
                <CalendarDays size={13} /> 7-day average {fmtAvg(rank.avg)}
              </span>
            )}
            {rank && rank.peak > rank.level && (
              <span className="rank-chip">
                <Crown size={13} /> Season best {rankDef(rank.peak).name}
              </span>
            )}
          </div>
        </div>
      </div>

      {!season ? (
        <div style={{ marginTop: 14 }}>
          <EmptyState
            icon={<Medal size={22} />}
            title="No season yet"
            body="Ranks are earned inside a season. Start one and log your training and games."
            action={
              <button className="btn primary" onClick={() => navigate({ name: 'home' })}>
                Go to Seasons
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid cols-2 rank-cards" style={{ marginTop: 14 }}>
          <div className="card">
            <div className="rank-card-head">
              <Target size={15} /> {next ? 'Next rank' : 'The very top'}
            </div>
            {!now.live ? (
              <div className="muted small" style={{ marginTop: 8 }}>
                This season is over. Start a new season to climb again: you'll start as {rankDef(now.nextStart).name}.
              </div>
            ) : next ? (
              <>
                <div className="row" style={{ gap: 12, marginTop: 10 }} title={reachText(next)}>
                  <RankEmblem level={next.level} size={46} />
                  <div>
                    <div className="rank-next-name" style={rkStyle(next)}>
                      {next.name}
                    </div>
                    <div className="muted small">Reach either one of these (timed training and games the app logged):</div>
                  </div>
                </div>
                <div className="rank-progress" style={rkStyle(next)}>
                  <div className="rank-progress-head">
                    <span>7-day timed training average</span>
                    <b>{rank?.avg !== undefined ? `${Math.floor(rank.avg)} / ${next.avg} min a day` : `${next.avg} min a day`}</b>
                  </div>
                  {rank?.avg !== undefined ? (
                    <Bar value={Math.floor(rank.avg)} max={next.avg ?? 1} />
                  ) : (
                    <div className="muted small">Starts counting on day {AVG_DAYS} of the season ({formatDate(rank?.avgFrom ?? today)}).</div>
                  )}
                </div>
                <div className="rank-or">or one big day (today)</div>
                <div className="rank-progress" style={rkStyle(next)}>
                  <div className="rank-progress-head">
                    <span>
                      <Flame size={13} /> Timed training today
                    </span>
                    <b>
                      {Math.floor(rank?.today.minutes ?? 0)} / {next.dayMinutes} min
                    </b>
                  </div>
                  <Bar value={Math.floor(rank?.today.minutes ?? 0)} max={next.dayMinutes ?? 1} />
                </div>
                <div className="rank-progress" style={rkStyle(next)}>
                  <div className="rank-progress-head">
                    <span>
                      <Swords size={13} /> Ranked games today
                    </span>
                    <b>
                      {rank?.today.games ?? 0} / {next.dayGames}
                    </b>
                  </div>
                  <Bar value={rank?.today.games ?? 0} max={next.dayGames ?? 1} />
                </div>
              </>
            ) : (
              <div className="muted small" style={{ marginTop: 8 }}>
                You're {def.name}, the highest rank there is. Now hold on to it.
              </div>
            )}
          </div>

          <div className="card">
            <div className="rank-card-head">
              <ShieldCheck size={15} /> Keep your rank
            </div>
            <div className="small" style={{ marginTop: 8 }}>
              {holdText(def)}
            </div>
            {def.hold.kind !== 'locked' && now.live && (
              <>
                <div className="rank-progress" style={rkStyle(def)}>
                  <div className="rank-progress-head">
                    <span>7-day training average</span>
                    <b>{rank?.avg !== undefined ? `${Math.floor(rank.avg)} min (needs ${def.hold.min})` : `needs ${def.hold.min} min`}</b>
                  </div>
                  <Bar value={Math.floor(rank?.avg ?? 0)} max={def.avg ?? def.hold.min} mark={def.hold.min} />
                </div>
                {def.hold.kind === 'streak' && (
                  <div className="muted small" style={{ marginTop: 8 }}>
                    Days under {def.hold.min} min in a row: <b>{rank?.lowDays ?? 0}</b> (more than {def.hold.days - 1} and you drop)
                  </div>
                )}
                <div className="muted small" style={{ marginTop: 8 }}>
                  {hold.kind === 'safe'
                    ? `A new rank is safe for its first ${SAFE_DAYS} days: this one can't drop before ${formatDate(hold.safeFrom)}.`
                    : hold.kind === 'warn'
                      ? 'Your average is under the line. Train more today to stay where you are (today only counts against you once it is over).'
                      : 'Your average is above the line. Keep it up!'}
                </div>
              </>
            )}
            {def.hold.kind === 'locked' && now.live && now.level < 4 && (
              <div className="muted small" style={{ marginTop: 8 }}>
                Ranks 1 to 4 stay with you until the season ends. From {rankDef(5).name} up, a rank can drop if your training slows down.
              </div>
            )}
            {season && rank && (
              <div className="rank-mini-stats">
                <div>
                  <span className="muted tiny">Started as</span>
                  <b>{rankDef(rank.start).name}</b>
                </div>
                <div>
                  <span className="muted tiny">Season best</span>
                  <b>{rankDef(rank.peak).name}</b>
                </div>
                <div>
                  <span className="muted tiny">At this rank for</span>
                  <b>
                    {Math.max(0, diffDays(rank.since, rank.lastDate ?? rank.since)) + (rank.lastDate ? 1 : 0)} days
                  </b>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="section-title">
        <h2>
          <Medal size={14} /> All ranks
        </h2>
      </div>
      <div className="card rank-ladder">
        {[...RANKS].reverse().map((r) => {
          const here = r.level === now.level;
          return (
            <div key={r.level} className={`rank-row ${here ? 'current' : ''}`} style={rkStyle(r)}>
              <RankEmblem level={r.level} size={50} dim={r.level > now.level} />
              <div style={{ minWidth: 0 }}>
                <div className="rank-row-name">
                  {r.name}
                  <small>Rank {r.level}</small>
                </div>
                <div className="small rank-row-text">{reachText(r)}</div>
                <div className="muted tiny">{holdText(r)}</div>
              </div>
              <div className="rank-row-tags">
                {here && <span className="rank-tag">You're here</span>}
                {rank && !here && r.level === rank.peak && rank.peak > now.level && <span className="rank-tag">Season best</span>}
              </div>
            </div>
          );
        })}
      </div>

      {rank && season && (
        <>
          <div className="section-title">
            <h2>
              <CalendarDays size={14} /> This season
            </h2>
          </div>
          <div className="card rank-events">
            {[...rank.events].reverse().map((e, i) => {
              const t = eventText(e);
              return (
                <div key={i} className="rank-event">
                  <span className={`rank-event-icon ${e.how === 'drop' ? 'down' : 'up'}`}>{e.how === 'drop' ? <ArrowDown size={15} /> : <ArrowUp size={15} />}</span>
                  <RankEmblem level={e.to} size={30} />
                  <div style={{ flex: 1 }}>
                    <b>{t.title}</b>
                    <div className="muted tiny">{t.how}</div>
                  </div>
                  <span className="muted small">{formatDate(e.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                </div>
              );
            })}
            <div className="rank-event">
              <span className="rank-event-icon">
                <Medal size={15} />
              </span>
              <RankEmblem level={rank.start} size={30} />
              <div style={{ flex: 1 }}>
                <b>Started the season as {rankDef(rank.start).name}</b>
                <div className="muted tiny">{seasonLabel(season)}</div>
              </div>
              <span className="muted small">{formatDate(season.startDate, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
            </div>
          </div>
        </>
      )}

      {past.length > 1 && (
        <>
          <div className="section-title">
            <h2>
              <Crown size={14} /> Your seasons
            </h2>
          </div>
          <div className="card rank-seasons">
            {past.map((r) => {
              const s = seasonsById.get(r.seasonId);
              if (!s) return null;
              return (
                <div key={r.seasonId} className="rank-season-row">
                  <div style={{ minWidth: 0 }}>
                    <b>{seasonLabel(s)}</b>
                    <div className="muted tiny">{r.over ? 'Completed' : r.lastDate ? 'Going on now' : 'Not started yet'}</div>
                  </div>
                  <div className="rank-season-path">
                    <RankEmblem level={r.start} size={28} title={`Started as ${rankDef(r.start).name}`} />
                    <span className="muted">→</span>
                    <RankEmblem level={r.level} size={34} title={`${r.over ? 'Finished as' : 'Now'} ${rankDef(r.level).name}`} />
                    <div className="rank-season-name">
                      {rankDef(r.level).name}
                      <div className="muted tiny">best: {rankDef(r.peak).name}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <div className="section-title">
        <h2>
          <Info size={14} /> How ranks work
        </h2>
      </div>
      <div className="card small rank-help">
        <ul>
          <li>
            <b>Training</b> is time in your Training section (free play, training packs, workshop maps…) that you timed with the <b>timer or stopwatch</b>, including routine items you
            run with their timer. <b>Ranked games</b> are Ranked 1s, 2s, 3s and the other ranked modes that the app <b>logged by itself</b> from Rocket League.
          </li>
          <li>Time you type in or tick off by hand, and games you add by hand, stay in your journal but don't count toward your rank.</li>
          <li>
            Climb with your <b>7-day average</b> (the last 7 days in a row; a day with nothing logged counts as 0) or with <b>one big day</b> of training plus ranked games. Reach a higher rank's
            numbers and you jump straight to it.
          </li>
          <li>
            Ranks 1 to 4 can't be lost during a season. From {rankDef(5).name} up, you drop one rank if your 7-day average falls more than 5 min a day under what the rank needs
            ({rankDef(8).name} and {rankDef(9).name} have their own rules, shown above). You never drop below {rankDef(4).name}.
          </li>
          <li>Every new rank is safe for its first {SAFE_DAYS} days, and the day you're on only counts against you once it's over.</li>
          <li>When a new season starts you go {SEASON_RESET} ranks down from where you finished, and climb from there.</li>
          <li>Your rank comes straight from your journal, so adding, editing or moving entries updates it.</li>
        </ul>
      </div>
    </div>
  );
}
