import { useEffect, useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useStore } from '../store';
import { Field, Modal, NumberInput, Toggle } from './ui';
import {
  changeSeasonStart,
  closeSeason,
  createSeason,
  DEFAULT_SEASON_DAYS,
  findSeason,
  lastUsedDate,
  planSeasonStart,
  seasonEndDate,
  seasonLabel,
  setSeasonEnd,
} from '../lib/journal';
import { addDays, diffDays, formatDate, todayISO } from '../lib/dates';
import { missingSeasons, seasonCalendar, seasonSpan, validSeasons, type SeasonSpan } from '../../shared/rlSeasons';
import type { Season } from '../../shared/model';

export function NewSeasonModal({ onClose }: { onClose: () => void }) {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const navigate = useStore((s) => s.navigate);
  const today = todayISO();
  const calendar = useMemo(() => seasonCalendar(data.settings.rlSeasons), [data.settings.rlSeasons]);
  const have = data.seasons.map((s) => s.number);
  // Rocket League seasons the user doesn't have yet: the current one first, then older ones.
  const options = useMemo(() => missingSeasons(calendar, have, today), [calendar, have.join(','), today]);
  const first = options[0];
  const maxNumber = Math.max(0, ...have);

  const [rl, setRl] = useState<number | null>(first?.number ?? null);
  const [number, setNumber] = useState(first ? String(first.number) : maxNumber ? String(maxNumber + 1) : '');
  const [name, setName] = useState('');
  const [start, setStart] = useState(first?.start ?? today);
  const [days, setDays] = useState(String(first?.days ?? DEFAULT_SEASON_DAYS));
  // An end date being typed that doesn't make a season (yet): shown as it is until it does.
  const [endDraft, setEndDraft] = useState<string | null>(null);
  const active = data.seasons.filter((s) => s.status === 'active');
  const [closeOthers, setCloseOthers] = useState(true);

  const apply = (span: SeasonSpan | null | undefined) => {
    setRl(span?.number ?? null);
    if (!span) return;
    setNumber(String(span.number));
    setStart(span.start);
    setDays(String(span.days));
    setEndDraft(null);
  };

  // Newer season dates from GitHub (only when update checks are allowed). Saved for next time.
  useEffect(() => {
    if (!data.settings.updateChecks) return;
    let alive = true;
    window.rlj.fetchSeasons().then((list) => {
      const valid = validSeasons(list);
      if (!alive || !valid.length) return;
      if (JSON.stringify(valid) !== JSON.stringify(data.settings.rlSeasons ?? [])) {
        mutate((d) => {
          d.settings.rlSeasons = valid;
        });
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const num = Number(number);
  const dayCount = Math.floor(Number(days));
  const taken = data.seasons.some((s) => s.number === num);
  const valid = number !== '' && Number.isFinite(num) && num >= 0 && !taken && start && dayCount >= 1 && dayCount <= 400 && endDraft === null;
  const end = start && dayCount >= 1 ? addDays(start, dayCount) : '';
  const setEnd = (v: string) => {
    const n = start && /^\d{4}-\d{2}-\d{2}$/.test(v) ? diffDays(start, v) + 1 : 0;
    if (n >= 1 && n <= 400) {
      setDays(String(n));
      setEndDraft(null);
    } else setEndDraft(v);
    setRl(null);
  };
  // A season that is already over is added as completed and doesn't close the current one.
  const past = !!end && end <= today;
  const span = rl !== null ? seasonSpan(calendar, rl) : null;

  const submit = () => {
    if (!valid) return;
    let id = '';
    mutate((d) => {
      if (closeOthers && !past) {
        for (const s of d.seasons) {
          if (s.status === 'active') {
            s.status = 'closed';
            s.closedAt = new Date().toISOString();
          }
        }
      }
      const created = createSeason(d, num, start, dayCount, name);
      if (past) {
        created.status = 'closed';
        created.closedAt = new Date().toISOString();
      }
      id = created.id;
    });
    onClose();
    navigate({ name: 'season', seasonId: id });
  };

  const fmt = (iso: string) => formatDate(iso, { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <Modal
      title="New season"
      subtitle="Dates are filled in from the Rocket League season calendar. You can add or remove days later."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!valid} onClick={submit}>
            {past ? 'Add past season' : 'Create season'}
          </button>
        </>
      }
    >
      {options.length > 0 && (
        <Field label="Rocket League season">
          <select
            className="input"
            value={rl ?? ''}
            onChange={(e) => (e.target.value === '' ? setRl(null) : apply(seasonSpan(calendar, Number(e.target.value))))}
          >
            {options.map((o) => (
              <option key={o.number} value={o.number}>
                Season {o.number}
                {today >= o.start && today < o.end ? ' (current)' : ''} · {fmt(o.start)} – {fmt(addDays(o.end, -1))}
                {o.estimated ? ' (estimated)' : ''}
              </option>
            ))}
            <option value="">Custom dates</option>
          </select>
        </Field>
      )}
      {span && (
        <div className="callout info" style={{ padding: '8px 10px', marginBottom: 12 }}>
          <CalendarClock size={15} />
          <div className="small">
            {today >= span.start && today < span.end
              ? `Season ${span.number} is the current season: `
              : span.end <= today
                ? `Season ${span.number} (already over): `
                : `Season ${span.number}: `}
            {fmt(span.start)} to {fmt(addDays(span.end, -1))}, {span.days} days.
            {span.estimated ? ' The end date is an estimate (not announced yet); you can add or remove days later.' : ''}
          </div>
        </div>
      )}
      <div className="grid cols-2">
        <Field label="Season number" help={taken ? <span className="down">Season {num} already exists</span> : undefined}>
          <NumberInput
            value={number}
            onChange={(v) => {
              setNumber(v);
              // Typing a known season number fills in its dates.
              const n = Number(v);
              const known = v !== '' && Number.isInteger(n) ? seasonSpan(calendar, n) : null;
              if (known && known.start <= addDays(today, 120) && !data.seasons.some((s) => s.number === n)) apply(known);
              else setRl(null);
            }}
            placeholder="e.g. 21"
            big
            autoFocus
            onEnter={submit}
            invalid={taken}
          />
        </Field>
        <Field label="Number of days">
          <NumberInput
            value={days}
            onChange={(v) => {
              setDays(v);
              setEndDraft(null);
              setRl(null);
            }}
            big
            onEnter={submit}
          />
        </Field>
      </div>
      <div className="grid cols-2">
        <Field label="Start date (day 1)">
          <input
            className="input"
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setEndDraft(null);
              setRl(null);
            }}
          />
        </Field>
        <Field
          label="End date (last day)"
          help={
            endDraft !== null ? (
              <span className="down">{endDraft && endDraft < start ? 'Before the start date' : 'Pick a date up to 400 days after the start'}</span>
            ) : past ? (
              'Already over, so it’s added as completed'
            ) : undefined
          }
        >
          <input
            className={`input${endDraft !== null ? ' invalid' : ''}`}
            type="date"
            min={start || undefined}
            value={endDraft ?? (end ? addDays(end, -1) : '')}
            onChange={(e) => setEnd(e.target.value)}
          />
        </Field>
      </div>
      <Field label="Name (optional)">
        <input className="input" value={name} placeholder="e.g. Road to Champ" onChange={(e) => setName(e.target.value)} />
      </Field>
      {active.length > 0 && !past && (
        <Toggle
          title={`Close ${active.map(seasonLabel).join(', ')}`}
          desc="Mark the current active season as over."
          on={closeOthers}
          onChange={setCloseOthers}
        />
      )}
    </Modal>
  );
}

export function EditSeasonModal({ season, onClose }: { season: Season; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const [number, setNumber] = useState(String(season.number));
  const [name, setName] = useState(season.name ?? '');
  const [start, setStart] = useState(season.startDate);
  // The end date follows a new start (an active season keeps its length) until it's set by hand.
  const [endPicked, setEndPicked] = useState<string | null>(null);
  const num = Number(number);
  const taken = data.seasons.some((s) => s.number === num && s.id !== season.id);
  const startOk = /^\d{4}-\d{2}-\d{2}$/.test(start);
  const moving = startOk && start !== season.startDate;
  const plan = useMemo(() => (moving ? planSeasonStart(season, start) : null), [moving, season, start]);
  const oldEnd = seasonEndDate(season) ?? season.startDate;
  const end = endPicked ?? plan?.end ?? oldEnd;
  const used = useMemo(() => lastUsedDate(season, plan ?? undefined), [season, plan]);
  const endOk = /^\d{4}-\d{2}-\d{2}$/.test(end) && startOk && end >= start && diffDays(start, end) < 400;
  const cuts = endOk && !!used && end < used;
  const valid = number !== '' && Number.isFinite(num) && !taken && startOk && endOk && !cuts;
  const length = endOk ? diffDays(start, end) + 1 : 0;
  const endMoved = endOk && end !== (plan?.end ?? oldEnd);
  const submit = () => {
    if (!valid) return;
    mutate((d) => {
      const s = findSeason(d, season.id);
      if (!s) return;
      s.number = num;
      s.name = name.trim() || undefined;
      if (moving) changeSeasonStart(d, s.id, start);
      if (endPicked !== null) setSeasonEnd(d, s.id, end);
    });
    onClose();
  };
  return (
    <Modal
      title="Edit season"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!valid} onClick={submit}>
            Save
          </button>
        </>
      }
    >
      <Field label="Season number" help={taken ? <span className="down">Season {num} already exists</span> : undefined}>
        <NumberInput value={number} onChange={setNumber} big autoFocus onEnter={submit} invalid={taken} />
      </Field>
      <Field label="Name (optional)">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      </Field>
      <div className="grid cols-2">
        <Field label="Start date (day 1)">
          <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field
          label="End date (last day)"
          help={
            cuts ? (
              <span className="down">{shortDate(used!)} has something logged: end on it or later, or clear it first</span>
            ) : endOk ? (
              plan ? undefined : `${length} days${endMoved ? ` (now ${season.days.length})` : ''}`
            ) : end ? (
              <span className="down">{end < start ? 'Before the start date' : 'Up to 400 days'}</span>
            ) : undefined
          }
        >
          <input
            className={`input${!endOk || cuts ? ' invalid' : ''}`}
            type="date"
            min={startOk ? start : undefined}
            value={end}
            onChange={(e) => setEndPicked(e.target.value)}
          />
        </Field>
      </div>
      {plan && endOk && <StartPreview season={season} plan={{ ...plan, end }} />}
    </Modal>
  );
}

const shortDate = (iso: string) => formatDate(iso, { month: 'short', day: 'numeric' });

/** What saving a new start date will do, in a few lines. */
function StartPreview({ season, plan }: { season: Season; plan: ReturnType<typeof planSeasonStart> }) {
  const used = plan.moved.filter((m) => m.day.entries.length || m.day.note?.trim() || m.day.routines?.length);
  const firstMoved = used[0];
  const firstKept = plan.renumbered[0];
  const length = diffDays(plan.start, plan.end) + 1;
  const dayN = (iso: string) => diffDays(plan.start, iso) + 1;
  return (
    <div className="callout info start-preview">
      <CalendarClock size={16} />
      <div>
        <div>
          Day 1 is {shortDate(plan.start)}. The season has {length} days, until {formatDate(plan.end, { month: 'short', day: 'numeric', year: 'numeric' })}.
        </div>
        {firstKept && (
          <div>
            Days keep their dates, so {shortDate(firstKept.day.date)} goes from day {firstKept.from} to day {firstKept.to}
            {plan.renumbered.length > 1 && ` (${plan.renumbered.length} days with something logged)`}.
          </div>
        )}
        {used.length > 0 ? (
          <div>
            {used.length === 1 ? `${shortDate(firstMoved.day.date)} is` : `${used.length} days with something logged are`} before the new start, so{' '}
            {used.length === 1 ? 'it goes' : 'they go'} to the same day number: day {diffDays(season.startDate, firstMoved.day.date) + 1} becomes{' '}
            {shortDate(firstMoved.to)} (day {dayN(firstMoved.to)}){firstMoved.joins && (firstMoved.joins.entries.length || firstMoved.joins.note) ? ', together with what’s already there' : ''}
            {used.length > 1 && ', and so on'}.
          </div>
        ) : (
          plan.moved.length > 0 && (
            <div className="muted">
              Nothing is logged before {shortDate(plan.start)}, so those days just go.
            </div>
          )
        )}
      </div>
    </div>
  );
}

export function CloseSeasonModal({ season, onClose }: { season: Season; onClose: () => void }) {
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const today = todayISO();
  // Closing removes the days that haven't happened yet (unless something was logged on them).
  const remaining = season.days.filter((d) => d.date > today && d.entries.length === 0 && !d.note?.trim()).length;
  const submit = () => {
    let removed = 0;
    mutate((d) => {
      removed = closeSeason(d, season.id, today);
    });
    toast({
      kind: 'success',
      title: `${seasonLabel(season)} closed`,
      body: `It now shows as completed on your home screen.${removed ? ` ${removed} remaining day${removed === 1 ? ' was' : 's were'} removed.` : ''}`,
    });
    onClose();
  };
  return (
    <Modal
      title={`Close ${seasonLabel(season)}?`}
      subtitle="The season is marked as over and shown as completed. You can reopen it later."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn orange" onClick={submit}>
            Close season
          </button>
        </>
      }
    >
      <div className="muted small">
        {remaining > 0
          ? `The ${remaining} remaining day${remaining === 1 ? '' : 's'} after today will be removed. Everything you logged stays.`
          : `All ${season.days.length} days and everything you logged stay.`}
      </div>
    </Modal>
  );
}
