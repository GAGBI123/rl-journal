// Running timer in the top bar: always visible while a timer exists, with pause / stop / cancel.
import { useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, ListChecks, Pause, Play, Plus, SkipForward, Square, Timer, Watch, X } from 'lucide-react';
import { useStore } from '../store';
import { ADD_TIME_MAX_MINUTES, displayMs, earlyMinutes, elapsedMs, fmtClock, fmtCount, fullMinutes, isCount, isCountUp, isEnded, isReady, isRunning, isWaitingForGame, MORE_MINUTES, parseAddMinutes, type TimerState } from '../../shared/timer';
import { fmtMinutes } from '../lib/format';
import { confirmDialog } from './ui';
import { moreOfPrevious, skippableTimer, skipRoutineItemNow } from '../lib/routineTimer';

/** While the next training of a routine waits: 5 more minutes of the one that was just done. */
function MoreButton({ timer, onDone }: { timer: TimerState; onDone?: () => void }) {
  if (!timer.after) return null;
  return (
    <button
      className="btn small"
      title={`Train ${timer.after.name} for ${MORE_MINUTES} more minutes first; ${timer.activityName} waits`}
      onClick={async () => (await moreOfPrevious()) && onDone?.()}
    >
      <Plus size={14} /> {MORE_MINUTES} min {timer.after.name}
    </button>
  );
}

/** Skip the routine item this timer is for (when something else in the routine is still to do). */
function SkipButton({ timer, onDone }: { timer: TimerState; onDone?: () => void }) {
  useStore((s) => s.data); // follows the routine
  const ref = skippableTimer(timer);
  if (!ref) return null;
  return (
    <button
      className="btn small ghost"
      title="Skip it for now: the routine goes on, and comes back to it at the end"
      onClick={async () => (await skipRoutineItemNow(ref)) && onDone?.()}
    >
      <SkipForward size={14} /> Skip
    </button>
  );
}

export function useTick(active: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setN((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [active]);
}

/** "timer", "stopwatch" or, for an amount on the overlay, "to-do". */
export function timerNoun(t: TimerState) {
  return isCount(t) ? 'to-do' : isCountUp(t) ? 'stopwatch' : 'timer';
}

/** Confirm replacing the running timer (or the amount waiting on the overlay) with a new one. */
export function replaceTimerQuestion(t: TimerState) {
  return isCount(t)
    ? { title: `Take ${t.activityName} off the overlay?`, body: `${fmtCount(t.amount)} ${t.activityName} isn’t ticked off; it stays on the routine.` }
    : { title: `Replace the running ${timerNoun(t)}?`, body: `The ${timerNoun(t)} for ${t.activityName} stops without being logged.` };
}

/** Pause / stop / cancel for the running timer, with the same checks everywhere in the app. */
export function timerActions(timer: TimerState) {
  const up = isCountUp(timer);
  const count = isCount(timer);
  const ended = isEnded(timer);
  const toast = useStore.getState().toast;
  const toggle = () => window.rlj.timerControl('toggle');
  /** Stop now and log the time so far (an amount: tick it off; a finished timer: log it). Returns true if it was stopped. */
  const finish = async () => {
    if (count || ended) {
      await window.rlj.timerControl('finish');
      return true;
    }
    if (isReady(timer)) {
      toast({ kind: 'info', title: 'Not started yet', body: 'Start it when you begin, or cancel it.' });
      return false;
    }
    const doneSoFar = earlyMinutes(timer);
    if (!doneSoFar) {
      toast({ kind: 'info', title: 'Less than a minute so far', body: 'Keep going, or cancel it.' });
      return false;
    }
    // A stopwatch left running by accident: double-check very long sessions.
    if (up && doneSoFar > 360) {
      const ok = await confirmDialog({
        title: `Log ${fmtMinutes(doneSoFar)}?`,
        body: 'That’s a long session. Was the stopwatch left running? You can also edit the time on the day afterwards.',
        confirmLabel: `Log ${fmtMinutes(doneSoFar)}`,
      });
      if (!ok) return false;
    }
    await window.rlj.timerControl('finish');
    return true;
  };
  const cancel = async () => {
    const ok = await confirmDialog(
      count
        ? { title: `Take ${timer.activityName} off the overlay?`, body: 'Nothing is logged; it stays on the routine.', confirmLabel: 'Take it off' }
        : ended
        ? { title: 'Discard this finished timer?', body: `Its ${fmtMinutes(fullMinutes(timer))} of ${timer.activityName} isn’t logged.`, confirmLabel: 'Discard', danger: true }
        : {
            title: `Cancel this ${up ? 'stopwatch' : 'timer'}?`,
            body: 'Nothing is logged.',
            confirmLabel: `Cancel ${up ? 'stopwatch' : 'timer'}`,
            danger: true,
          },
    );
    if (ok) await window.rlj.timerControl('cancel');
    return ok;
  };
  return { toggle, finish, cancel };
}

export function TimerPill() {
  const timer = useStore((s) => s.timer);
  const navigate = useStore((s) => s.navigate);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useTick(!!timer);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  if (!timer) return null;
  if (isCount(timer)) return <CountPill timer={timer} open={open} setOpen={setOpen} pillRef={ref} />;

  const running = isRunning(timer);
  const up = isCountUp(timer);
  const ended = isEnded(timer);
  const ready = isReady(timer);
  const shown = displayMs(timer);
  const pct = up ? 100 : Math.min(100, (elapsedMs(timer) / Math.max(1, timer.durationMs)) * 100);
  const doneSoFar = earlyMinutes(timer);
  const actions = timerActions(timer);
  const stopLabel = up ? 'Stop & log' : 'Finish now';
  const look = ended ? 'ended' : ready ? 'ready' : running ? '' : 'paused';

  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <div className={`timer-pill ${look}`} style={{ ['--t-color' as any]: timer.color ?? 'var(--blue)' }}>
        <button className="tp-main" onClick={() => setOpen(!open)} title={timer.label}>
          {up ? <Watch size={14} /> : <Timer size={14} />}
          <span className="tp-time">{ended ? '0:00' : fmtClock(shown)}</span>
          <span className="tp-name">
            {ready && <span className="tp-tag">Ready</span>}
            {ended && <span className="tp-tag">Done</span>}
            {timer.activityName}
          </span>
        </button>
        {ended ? (
          <>
            <AddTimeButtons compact />
            <button className="tp-btn" onClick={actions.finish} title={`Log it (${fmtMinutes(fullMinutes(timer))})`} aria-label="Log the finished timer">
              <Check size={13} />
            </button>
          </>
        ) : (
          <>
            <button className="tp-btn" onClick={actions.toggle} title={ready ? 'Start' : running ? 'Pause' : 'Resume'} aria-label={ready ? 'Start timer' : running ? 'Pause timer' : 'Resume timer'}>
              {running ? <Pause size={13} /> : <Play size={13} />}
            </button>
            {!ready && (
              <button
                className="tp-btn"
                onClick={actions.finish}
                title={doneSoFar ? `${stopLabel} (${fmtMinutes(doneSoFar)})` : `${stopLabel}: less than a minute so far`}
                aria-label={stopLabel}
              >
                <Square size={11} fill="currentColor" />
              </button>
            )}
          </>
        )}
      </div>
      {open && (
        <div className="popover timer-pop">
          <div className="small muted">{timer.label}</div>
          <div className="tp-big">{ended ? '0:00' : fmtClock(shown)}</div>
          {!up && (
            <div className="tp-bar">
              <div style={{ width: `${pct}%` }} />
            </div>
          )}
          <div className="small muted" style={{ marginTop: 6 }}>
            {up ? 'Stopwatch, counting up' : `${fmtMinutes(timer.durationMs / 60000)} timer`} · {ended ? 'done, press Done to log it' : ready ? 'not started yet' : running ? 'running' : isWaitingForGame(timer) ? 'starts when you’re in Rocket League' : timer.pausedBy === 'away' ? 'paused until you’re back in Rocket League' : 'paused'} · logs to{' '}
            <button
              className="crumb-btn"
              onClick={() => {
                navigate({ name: 'day', seasonId: timer.seasonId, dayId: timer.dayId });
                setOpen(false);
              }}
            >
              its day
            </button>
          </div>
          <TimerButtons timer={timer} onDone={() => setOpen(false)} />
          <OverlaySwitch />
        </div>
      )}
    </div>
  );
}

/** An amount waiting on the overlay (routine amount item): how many, and a done button. */
function CountPill(props: { timer: TimerState; open: boolean; setOpen: (v: boolean) => void; pillRef: React.RefObject<HTMLDivElement | null> }) {
  const { timer, open, setOpen } = props;
  const navigate = useStore((s) => s.navigate);
  const actions = timerActions(timer);
  return (
    <div style={{ position: 'relative' }} ref={props.pillRef}>
      <div className="timer-pill" style={{ ['--t-color' as any]: timer.color ?? 'var(--blue)' }}>
        <button className="tp-main" onClick={() => setOpen(!open)} title={timer.label}>
          <ListChecks size={14} />
          <span className="tp-time">{fmtCount(timer.amount)}</span>
          <span className="tp-name">{timer.activityName}</span>
        </button>
        <button className="tp-btn" onClick={actions.finish} title="Done: tick it off" aria-label="Done: tick it off">
          <Check size={13} />
        </button>
      </div>
      {open && (
        <div className="popover timer-pop">
          <div className="small muted">{timer.label}</div>
          <div className="tp-big">{fmtCount(timer.amount)}</div>
          <div className="small muted" style={{ marginTop: 6 }}>
            On the overlay until you press done · logs to{' '}
            <button
              className="crumb-btn"
              onClick={() => {
                navigate({ name: 'day', seasonId: timer.seasonId, dayId: timer.dayId });
                setOpen(false);
              }}
            >
              its day
            </button>
          </div>
          <TimerButtons timer={timer} onDone={() => setOpen(false)} />
          <OverlaySwitch />
        </div>
      )}
    </div>
  );
}

/** 1.48: close the in-game overlay for now (the timer keeps going), or bring it back. */
export function OverlaySwitch() {
  const closed = useStore((s) => s.overlayClosed);
  const on = useStore((s) => s.data.settings.timerOverlay && s.data.settings.overlayScale > 0);
  if (!on) return null;
  return (
    <button className="btn small ghost" style={{ marginTop: 8 }} onClick={() => void window.rlj.overlayClose(!closed)}>
      {closed ? <Eye size={14} /> : <EyeOff size={14} />} {closed ? 'Show the overlay in game' : 'Close the overlay in game'}
    </button>
  );
}

/** Pause / stop & log / cancel buttons. */
export function TimerButtons({ timer, onDone }: { timer: TimerState; onDone?: () => void }) {
  if (isCount(timer)) return <CountButtons timer={timer} onDone={onDone} />;
  return <ClockButtons timer={timer} onDone={onDone} />;
}

/** Done / take off the overlay, for an amount on the overlay. */
function CountButtons({ timer, onDone }: { timer: TimerState; onDone?: () => void }) {
  const actions = timerActions(timer);
  return (
    <div className="row wrap" style={{ marginTop: 12, gap: 8 }}>
      <button className="btn small primary" onClick={async () => (await actions.finish()) && onDone?.()}>
        <Check size={14} /> Done: {fmtCount(timer.amount)}
      </button>
      <MoreButton timer={timer} onDone={onDone} />
      <button className="btn small ghost" onClick={async () => (await actions.cancel()) && onDone?.()}>
        <X size={14} /> Take off the overlay
      </button>
      <SkipButton timer={timer} onDone={onDone} />
    </div>
  );
}

function ClockButtons({ timer, onDone }: { timer: TimerState; onDone?: () => void }) {
  const running = isRunning(timer);
  const up = isCountUp(timer);
  const doneSoFar = earlyMinutes(timer);
  const actions = timerActions(timer);
  if (isEnded(timer)) {
    return (
      <div className="row wrap" style={{ marginTop: 12, gap: 8 }}>
        <button className="btn small primary" onClick={async () => (await actions.finish()) && onDone?.()}>
          <Check size={14} /> Done: log {fmtMinutes(fullMinutes(timer))}
        </button>
        <AddTimeButtons />
        <button className="btn small ghost" onClick={async () => (await actions.cancel()) && onDone?.()}>
          <X size={14} /> Discard
        </button>
      </div>
    );
  }
  if (isReady(timer)) {
    return (
      <div className="row wrap" style={{ marginTop: 12, gap: 8 }}>
        <button className="btn small primary" onClick={actions.toggle}>
          <Play size={14} /> Start
        </button>
        <MoreButton timer={timer} onDone={onDone} />
        <button className="btn small ghost" onClick={async () => (await actions.cancel()) && onDone?.()}>
          <X size={14} /> Cancel
        </button>
        <SkipButton timer={timer} onDone={onDone} />
      </div>
    );
  }
  return (
    <div className="row wrap" style={{ marginTop: 12, gap: 8 }}>
      <button className="btn small" onClick={actions.toggle}>
        {running ? <Pause size={14} /> : <Play size={14} />} {running ? 'Pause' : 'Resume'}
      </button>
      <button
        className={`btn small ${up ? 'primary' : ''}`}
        onClick={async () => (await actions.finish()) && onDone?.()}
        title={!doneSoFar ? 'Less than a minute so far' : timer.routine && !timer.extra && !up ? 'Logs the time so far. The rest stays to do: the routine comes back to it at the end' : undefined}
      >
        <Check size={14} /> {up ? 'Stop & log' : 'Finish now'}
        {doneSoFar ? ` (${fmtMinutes(doneSoFar)})` : ''}
      </button>
      {!up && (
        <button className="btn small ghost" onClick={() => window.rlj.timerControl('add5')} title="Give this training 5 more minutes">
          <Plus size={14} /> 5 min
        </button>
      )}
      <button className="btn small ghost" onClick={async () => (await actions.cancel()) && onDone?.()}>
        <X size={14} /> Cancel
      </button>
      <SkipButton timer={timer} onDone={onDone} />
    </div>
  );
}

/** The running timer as a card (day page), so it can be stopped without opening the top bar. */
export function RunningTimerCard() {
  const timer = useStore((s) => s.timer);
  const navigate = useStore((s) => s.navigate);
  const view = useStore((s) => s.view);
  useTick(!!timer);
  if (!timer) return null;
  const count = isCount(timer);
  const ended = isEnded(timer);
  const ready = isReady(timer);
  const running = isRunning(timer) || count;
  const up = isCountUp(timer);
  const elsewhere = !(view.name === 'day' && view.dayId === timer.dayId);
  const look = ended ? 'ended' : ready ? 'ready' : running ? '' : 'paused';
  return (
    <div className={`card running-timer ${look}`} style={{ ['--t-color' as any]: timer.color ?? 'var(--blue)' }}>
      <div className="row between" style={{ gap: 12, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div className="small muted row" style={{ gap: 6 }}>
            {count ? <ListChecks size={13} /> : up ? <Watch size={13} /> : <Timer size={13} />}
            {count
              ? 'On the overlay until you press done'
              : ended
                ? 'Time’s up: press Done to log it'
                : ready
                  ? `Ready: press Start when you begin`
                  : isWaitingForGame(timer)
                    ? `${up ? 'Stopwatch' : 'Timer'} starts when you’re in Rocket League (press Resume to start it now)`
                  : !running && timer.pausedBy === 'away'
                    ? `${up ? 'Stopwatch' : 'Timer'} paused while you’re out of Rocket League: it goes on when you’re back`
                    : `${up ? 'Stopwatch' : 'Timer'} ${running ? 'running' : 'paused'}`}
            {elsewhere && (
              <>
                {' · '}
                <button className="crumb-btn" onClick={() => navigate({ name: 'day', seasonId: timer.seasonId, dayId: timer.dayId })}>
                  logs to another day
                </button>
              </>
            )}
          </div>
          <div className="rt-name">{timer.label}</div>
        </div>
        <div className="rt-time">{count ? fmtCount(timer.amount) : ended ? '0:00' : fmtClock(displayMs(timer))}</div>
      </div>
      <TimerButtons timer={timer} />
    </div>
  );
}

/** The last number typed in for "add time" (the next box starts with it). */
let lastAddText = '5';

/**
 * More time for a countdown: type how many minutes. On a finished one it starts again for the extra
 * minutes. `compact` = a small box and a + button (top bar, routine list).
 */
export function AddTimeButtons({ compact = false }: { compact?: boolean }) {
  const [text, setText] = useState(lastAddText);
  const minutes = parseAddMinutes(text);
  const add = () => {
    if (minutes === null) {
      useStore.getState().toast({ kind: 'info', title: 'Type the minutes to add', body: `A number above 0, up to ${ADD_TIME_MAX_MINUTES} (for example 3, 2.5 or 1:30).` });
      return;
    }
    lastAddText = text.trim();
    void window.rlj.timerAdd(minutes);
  };
  const label = minutes === null ? 'Type the minutes to add' : `Add ${+minutes.toFixed(2)} more min`;
  return (
    <form
      className={`row add-time ${compact ? 'compact' : ''}`}
      style={{ gap: compact ? 3 : 6, alignItems: 'center' }}
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        className="input small"
        style={{ width: compact ? 40 : 64 }}
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        aria-label="Minutes to add"
        title="Minutes to add (for example 3, 2.5 or 1:30), then press Enter"
      />
      {compact ? (
        <button type="submit" className="add-time-plus" disabled={minutes === null} title={label} aria-label={label}>
          <Plus size={13} />
        </button>
      ) : (
        <>
          <span className="small muted">min</span>
          <button type="submit" className="btn small" disabled={minutes === null} title={label}>
            <Plus size={14} /> Add time
          </button>
        </>
      )}
    </form>
  );
}