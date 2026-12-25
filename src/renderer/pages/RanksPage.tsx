// 1.17: Ranks: your rank this season, what the next rank needs, how to keep it, and every rank.
// 1.18: averages over 3 / 7 days to climb, 7 / 2 / 1 days to keep; no "rank X of 9" numbers.
// 1.19: click your emblem to see the rank-up screen again.
// 1.23 (owner's wish): one big day still works but is hidden: this page only shows the average rules.
// 1.24: from Warrior up the next rank also shows its ranked games average (1.28: from Passionate up).
// 1.25: Journeyman between Enthusiast and Passionate; the help text names its ranks from RANKS.
// 1.26 (owner's wish): Possessed, Ascended and Kami! are secret: no numbers for them anywhere on this page.
import { useMemo } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, Crown, Info, Lock, Medal, ShieldCheck, Target, TriangleAlert } from 'lucide-react';
import { useStore } from '../store';
import { currentDate, seasonLabel } from '../lib/journal';
import { addDays, diffDays, formatDate, todayISO } from '../lib/dates';
import {
  GODS_TEXT,
  RANKS,
  SEASON_RESET,
  TOP_LEVEL,
  climbShare,
  fmtAvg,
  fmtGames,
  holdText,
  nextRankProgress,
  rankAvg,
  rankCheck,
  rankDef,
  rankGamesAvg,
  rankGamesCheck,
  rankNow,
  reachText,
  safeDays,
  secretBarPct,
  wonWithBigDay,
  type RankDef,
  type RankEvent,
  type SeasonRank,
} from '../lib/ranks';
import { RankEmblem } from '../components/RankEmblem';
import { EmptyState } from '../components/ui';

const rkStyle = (r: RankDef) => ({ ['--rk' as any]: r.colors[0] });

/** "A", "A and B", "A, B and C". */
function names(list: RankDef[]) {
  const n = list.map((r) => r.name);
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : (n[0] ?? '');
}

// 1.25: the groups the help text talks about, worked out from RANKS so a new rank lands in the right place.
// 1.26: it only talks about the ranks that aren't secret (Possessed, Ascended and Kami! are).
const OPEN = RANKS.filter((r) => !r.secret);
const SECRET = RANKS.filter((r) => r.secret);
/** Casual … Enthusiast: can't be lost during a season. */
const LOCKED = OPEN.filter((r) => r.level > 1 && r.hold.kind === 'locked');
const LAST_LOCKED = LOCKED[LOCKED.length - 1];
const FIRST_DROP = OPEN.find((r) => r.hold.kind === 'below') ?? RANKS[RANKS.length - 1];
const THREE_DAY = OPEN.filter((r) => r.avgDays === 3);
const SEVEN_DAY = OPEN.filter((r) => r.avgDays === 7);
/** 1.26: the open ranks that can drop… */
const DROPPING = OPEN.filter((r) => r.hold.kind === 'below');
/** …by the days they're judged on, in rank order (Journeyman: 3; Passionate and Warrior: 7). */
const DROP_GROUPS: { days: number; ranks: RankDef[] }[] = [];
for (const r of DROPPING) {
  const days = r.hold.kind === 'below' ? r.hold.days : 0;
  const group = DROP_GROUPS.find((g) => g.days === days);
  if (group) group.ranks.push(r);
  else DROP_GROUPS.push({ days, ranks: [r] });
}
const lastDays = (days: number) => (days === 1 ? 'every single day' : `your last ${days} days`);

/** `from`: where the bar starts (1.34: what the rank you hold needs, so the next rank gets a new bar). */
function Bar(props: { value: number; max: number; mark?: number; from?: number }) {
  const pct = climbShare(props.value, props.from, Math.max(1, props.max)) * 100;
  return (
    <div className={`rank-bar ${props.value >= props.max ? 'done' : ''}`}>
      <div style={{ width: `${pct}%` }} />
      {props.mark !== undefined && <span className="rank-bar-mark" style={{ left: `${Math.min(100, (props.mark / Math.max(1, props.max)) * 100)}%` }} />}
    </div>
  );
}

/**
 * The state of the rank you hold: can't be lost / safe for now / fine / in danger, or (1.22) a first rank
 * won with one big day waiting for its check at the end of the next day.
 */
function holdState(def: RankDef, rank: SeasonRank | undefined, today: string, live: boolean) {
  // 1.26: nothing is said about keeping a secret rank (when it's safe or in danger would give its rules away).
  if (def.secret) return { kind: 'secret' as const };
  if (!rank || !live) return { kind: 'locked' as const };
  if (def.hold.kind === 'locked') return rank.oneDay && rank.level > 1 ? { kind: 'check' as const, on: addDays(rank.since, 1) } : { kind: 'locked' as const };
  // 1.22: a rank won with one big day is only safe for 1 day.
  const safeFrom = addDays(rank.since, rank.oneDay ? 1 : safeDays(def));
  if (today < safeFrom) return { kind: 'safe' as const, safeFrom };
  const check = rankCheck(rank);
  if (check?.avg !== undefined && check.avg < check.min) return { kind: 'warn' as const, by: 'training' as const };
  // 1.38: or too few ranked games.
  const games = rankGamesCheck(rank);
  if (games?.avg !== undefined && games.avg < games.min) return { kind: 'warn' as const, by: 'games' as const };
  return { kind: 'ok' as const };
}

/** "Timed training today", "Average of yesterday and today", "7-day timed training average". */
const avgLabel = (days: number) => (days === 1 ? 'Timed training today' : days === 2 ? 'Average of yesterday and today' : `${days}-day timed training average`);

function eventText(e: RankEvent) {
  const to = rankDef(e.to).name;
  if (e.how === 'drop') return { title: `Dropped to ${to}`, how: e.by === 'games' ? 'ranked games fell under the line' : 'training fell under the line' };
  // 1.23: one big day is hidden, so a rank won that way just says "timed training".
  // 1.26: nor how a secret rank was reached.
  return { title: `Ranked up to ${to}`, how: e.how === 'avg' && !rankDef(e.to).secret ? `${rankDef(e.to).avgDays}-day average` : 'timed training' };
}

export function RanksPage() {
  const data = useStore((s) => s.data);
  const navigate = useStore((s) => s.navigate);
  const showRankUp = useStore((s) => s.showRankUp);
  const today = currentDate(data.settings, todayISO());
  const now = useMemo(() => rankNow(data, today), [data, today]);
  const def = rankDef(now.level);
  const next = now.level < TOP_LEVEL ? rankDef(now.level + 1) : undefined;
  const rank = now.rank;
  const season = now.season;
  const hold = holdState(def, rank, today, now.live);
  const seasonsById = new Map(data.seasons.map((s) => [s.id, s]));
  const past = [...now.all].reverse();
  const avg7 = rank ? rankAvg(rank, 7) : undefined;
  const nextDays = next?.avgDays ?? 7;
  // 1.37: a secret rank's bar, from 50 % on.
  const near = secretBarPct(nextRankProgress(now));
  const nextAvg = rank ? rankAvg(rank, nextDays) : undefined;
  // 1.24: Warrior and up also need an average of ranked games (1.28: Passionate too).
  const nextGames = rank && next?.avgGames !== undefined ? rankGamesAvg(rank, nextDays) : undefined;
  const gamesRanks = OPEN.filter((r) => r.avgGames !== undefined);
  // What your rank is judged on (1.22: with one big day early in a season, the days it has so far).
  const check = rank ? rankCheck(rank) : undefined;
  const holdAvg = check?.avg;
  // 1.38: from Passionate up, ranked games too.
  const gamesCheck = rank ? rankGamesCheck(rank) : undefined;
  const holdLabel = avgLabel(check?.days ?? (def.hold.kind === 'below' ? def.hold.days : 7));

  return (
    <div className="page ranks-page">
      <div className="card rank-hero" style={rkStyle(def)}>
        {now.level > 1 ? (
          // 1.19: click your emblem to see the "Congratulations!" screen again.
          <button className="rank-replay" onClick={() => showRankUp(now.level, wonWithBigDay(now, now.level))}>
            <RankEmblem level={now.level} size={136} animated title={`${def.name}: click to see your rank-up screen again`} />
          </button>
        ) : (
          <RankEmblem level={now.level} size={136} animated />
        )}
        <div style={{ flex: 1, minWidth: 240 }}>
          <div className="rank-kicker">Your rank</div>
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
                <ShieldCheck size={13} /> Can't drop before {formatDate(hold.safeFrom)}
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
            {hold.kind === 'check' && (
              <span className={`rank-chip ${holdAvg !== undefined && check && holdAvg < check.min ? 'warn' : 'good'}`}>
                <TriangleAlert size={13} /> Not locked in yet: checked at the end of {formatDate(hold.on)}
              </span>
            )}
            {avg7 !== undefined && (
              <span className="rank-chip">
                <CalendarDays size={13} /> 7-day average {fmtAvg(avg7)}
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
            ) : next?.secret ? (
              // 1.26: a secret rank's averages aren't shown.
              <>
                <div className="row" style={{ gap: 12, marginTop: 10 }}>
                  <RankEmblem level={next.level} size={46} />
                  <div>
                    <div className="rank-next-name" style={rkStyle(next)}>
                      {next.name}
                    </div>
                    <div className="muted small">{GODS_TEXT}</div>
                  </div>
                </div>
                {near !== undefined && (
                  <div className="rank-progress" style={rkStyle(next)}>
                    <div className="rank-progress-head">
                      <span>Your progress</span>
                      <b>{near}%</b>
                    </div>
                    <Bar value={near} max={100} />
                  </div>
                )}
              </>
            ) : next ? (
              <>
                <div className="row" style={{ gap: 12, marginTop: 10 }} title={reachText(next)}>
                  <RankEmblem level={next.level} size={46} />
                  <div>
                    <div className="rank-next-name" style={rkStyle(next)}>
                      {next.name}
                    </div>
                    <div className="muted small">
                      {next.avgGames !== undefined
                        ? 'Reach both averages (training you timed with the timer or stopwatch, and ranked games the app logged from Rocket League):'
                        : 'Reach this average (training you timed with the timer or stopwatch):'}
                    </div>
                  </div>
                </div>
                <div className="rank-progress" style={rkStyle(next)}>
                  <div className="rank-progress-head">
                    <span>{nextDays}-day timed training average</span>
                    <b>{nextAvg !== undefined ? `${Math.floor(nextAvg)} / ${next.avg} min a day` : `${next.avg} min a day`}</b>
                  </div>
                  {nextAvg !== undefined ? (
                    <Bar value={Math.floor(nextAvg)} max={next.avg ?? 1} from={def.avg} />
                  ) : (
                    <div className="muted small">
                      Starts counting on day {nextDays} of the season ({formatDate(addDays(season.startDate, nextDays - 1))}).
                    </div>
                  )}
                </div>
                {next.avgGames !== undefined && (
                  <div className="rank-progress" style={rkStyle(next)}>
                    <div className="rank-progress-head">
                      <span>{nextDays}-day ranked games average</span>
                      <b>{nextGames !== undefined ? `${fmtGames(nextGames)} / ${next.avgGames} games a day` : `${next.avgGames} games a day`}</b>
                    </div>
                    {nextGames !== undefined ? (
                      <Bar value={Number(fmtGames(nextGames))} max={next.avgGames} from={def.avgGames} />
                    ) : (
                      <div className="muted small">
                        Starts counting on day {nextDays} of the season ({formatDate(addDays(season.startDate, nextDays - 1))}).
                      </div>
                    )}
                  </div>
                )}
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
            {def.hold.kind !== 'locked' && (!def.secret || def.showHold) && now.live && (
              <>
                <div className="rank-progress" style={rkStyle(def)}>
                  <div className="rank-progress-head">
                    <span>{holdLabel}</span>
                    <b>{holdAvg !== undefined ? `${Math.floor(holdAvg)} min (needs ${def.hold.min})` : `needs ${def.hold.min} min`}</b>
                  </div>
                  <Bar value={Math.floor(holdAvg ?? 0)} max={def.showHold ? def.hold.min : (def.avg ?? def.hold.min)} mark={def.showHold ? undefined : def.hold.min} />
                </div>
                {gamesCheck && (
                  <div className="rank-progress" style={rkStyle(def)}>
                    <div className="rank-progress-head">
                      <span>Ranked games a day ({gamesCheck.days}-day average)</span>
                      <b>{gamesCheck.avg !== undefined ? `${fmtGames(gamesCheck.avg)} (needs ${gamesCheck.min})` : `needs ${gamesCheck.min}`}</b>
                    </div>
                    <Bar value={Number(fmtGames(gamesCheck.avg ?? 0))} max={def.showHold ? gamesCheck.min : (def.avgGames ?? gamesCheck.min)} mark={def.showHold ? undefined : gamesCheck.min} />
                  </div>
                )}
                <div className="muted small" style={{ marginTop: 8 }}>
                  {def.showHold // 1.39: Kami! is judged on every single day
                    ? 'Fill both bars before the day is over to keep your rank.'
                    : hold.kind === 'safe'
                    ? rank?.oneDay
                      ? `${def.name} can't drop before ${formatDate(hold.safeFrom)}. From the end of that day it drops to ${rankDef(def.level - 1).name} if your average is under ${def.hold.min} min a day.`
                      : `${def.name} is safe for ${safeDays(def) === 1 ? 'the first day' : `the first ${safeDays(def)} days`} after you reach it: it can't drop before ${formatDate(hold.safeFrom)}.`
                    : hold.kind === 'warn'
                      ? hold.by === 'games'
                        ? 'Your ranked games average is under the line. Play more ranked games today to stay where you are (today only counts against you once it is over).'
                        : 'Your average is under the line. Train more today to stay where you are (today only counts against you once it is over).'
                      : gamesCheck
                        ? 'You are above the line. Keep it up!'
                        : 'Your average is above the line. Keep it up!'}
                </div>
              </>
            )}
            {hold.kind === 'check' && check && (
              // 1.22: a first rank won with one big day gets one check at the end of the next day.
              <>
                <div className="rank-progress" style={rkStyle(def)}>
                  <div className="rank-progress-head">
                    <span>{holdLabel}</span>
                    <b>{holdAvg !== undefined ? `${Math.floor(holdAvg)} min (needs ${check.min})` : `needs ${check.min} min`}</b>
                  </div>
                  <Bar value={Math.floor(holdAvg ?? 0)} max={check.min} />
                </div>
                <div className="muted small" style={{ marginTop: 8 }}>
                  {def.name} isn't locked in yet. At the end of {formatDate(hold.on)}, if this average is under {check.min} min a day, you drop to{' '}
                  {rankDef(def.level - 1).name}. Reach it and {def.name} is yours for the rest of the season.
                </div>
              </>
            )}
            {def.hold.kind === 'locked' && now.live && now.level < LAST_LOCKED.level && hold.kind !== 'check' && (
              <div className="muted small" style={{ marginTop: 8 }}>
                {names(LOCKED)} stay with you until the season ends. From {FIRST_DROP.name} up, a rank can drop if your training slows down.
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
                <div className="rank-row-name">{r.name}</div>
                <div className="small rank-row-text">{reachText(r)}</div>
                {!r.secret && <div className="muted tiny">{holdText(r)}</div>}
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
            run with their timer.
          </li>
          <li>Time you type in or tick off by hand stays in your journal but doesn't count toward your rank.</li>
          <li>
            Climb with your <b>average</b> training time over the last days in a row ({names(THREE_DAY)}: the last <b>3 days</b>; {names(SEVEN_DAY)}: the last <b>7 days</b>; a
            day with nothing logged counts as 0). Reach a higher rank's average and you jump straight to it.
          </li>
          {gamesRanks.length > 0 && (
            <li>
              {names(gamesRanks)} also {gamesRanks.length > 1 ? 'need' : 'needs'} an <b>average of ranked games</b> a day over the same 7 days (
              {gamesRanks.map((r) => `${r.name}: ${r.avgGames} a day`).join(', ')}). Only ranked games the app logged from Rocket League count, not games you type in.
              To keep {gamesRanks.length > 1 ? 'them' : 'it'}, that average can't fall more than 2 games a day under what the rank needs.
            </li>
          )}
          <li>
            Ranks up to {LAST_LOCKED.name} can't be lost during a season. {names(DROPPING)} drop one rank if your training average falls more than 5 min a day under what they need (
            {DROP_GROUPS.map((g) => `${names(g.ranks)}: ${lastDays(g.days)}`).join('; ')}; the exact numbers are in the list above). Once you're down to {LAST_LOCKED.name} you
            stay there.
          </li>
          <li>
            {names(DROPPING)} are safe for the first {safeDays(FIRST_DROP)} days after you reach them. The day you're on only counts against you once it's over.
          </li>
          {SECRET.length > 0 && (
            <li>
              <b>{names(SECRET)}</b> are different. {GODS_TEXT}
            </li>
          )}
          <li>When a new season starts you go {SEASON_RESET} ranks down from where you finished, and climb from there.</li>
          <li>Your rank comes straight from your journal, so adding, editing or moving entries updates it.</li>
        </ul>
      </div>
    </div>
  );
}
