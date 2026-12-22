// Record a controller shortcut: click, hold the buttons on the controller, let go.
import { useEffect, useRef, useState } from 'react';
import { Gamepad2, X } from 'lucide-react';
import { comboTakenBy, PadRecorder, padComboLabel, type PadAction, type PadStyle } from '../../shared/pad';
import { currentCombos, readPads, suspendPad } from '../lib/padRuntime';
import { useStore } from '../store';

const NAMES: Record<PadAction, string> = { pause: 'pause', finish: 'done', skip: 'skip' };

export function PadInput(props: { action: PadAction; value: number[]; onChange: (combo: number[], style: PadStyle | null) => void }) {
  const savedStyle = useStore((s) => s.data.settings.padStyle) ?? 'xbox';
  const [recording, setRecording] = useState(false);
  const [live, setLive] = useState<{ held: number[]; style: PadStyle | null; count: number }>({ held: [], style: null, count: 0 });
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const stopRef = useRef<() => void>(() => undefined);
  const style = live.style ?? savedStyle;

  useEffect(() => {
    if (!recording) return;
    suspendPad(true);
    const rec = new PadRecorder();
    const started = Date.now();
    let liveStyle: PadStyle | null = null;
    const stop = () => {
      window.clearInterval(poll);
      window.removeEventListener('keydown', onKey, true);
      suspendPad(false);
      setRecording(false);
    };
    stopRef.current = stop;
    const poll = window.setInterval(() => {
      const snap = readPads();
      liveStyle = snap.style ?? liveStyle;
      setLive({ held: [...snap.held].sort((a, b) => a - b), style: liveStyle, count: snap.count });
      const combo = rec.frame(snap.held);
      if (combo) {
        stop();
        const taken = comboTakenBy(combo, currentCombos(), props.action);
        const label = padComboLabel(combo, liveStyle ?? savedStyle);
        if (taken) return setMsg({ kind: 'error', text: `${label} is already the ${NAMES[taken]} shortcut.` });
        props.onChange(combo, liveStyle);
        setMsg({ kind: 'ok', text: `Saved: ${label}.` });
        return;
      }
      if (Date.now() - started > 20_000) stop();
    }, 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      stop();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('keydown', onKey, true);
      suspendPad(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  const holding = recording && live.held.length > 0;
  return (
    <div className="shortcut-input">
      <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
        <button
          className={`btn shortcut-key ${recording ? 'recording' : ''}`}
          onClick={() => {
            setMsg(null);
            if (recording) stopRef.current();
            else setRecording(true);
          }}
          title={recording ? 'Hold the buttons, then let go (Esc cancels)' : 'Click, then hold the buttons on your controller'}
        >
          <Gamepad2 size={14} />
          {recording ? (holding ? padComboLabel(live.held, style) : 'Press buttons…') : props.value.length ? padComboLabel(props.value, style) : 'Off'}
        </button>
        {props.value.length > 0 && !recording && (
          <button
            className="icon-btn"
            title="Turn this controller shortcut off"
            aria-label="Turn this controller shortcut off"
            onClick={() => {
              props.onChange([], null);
              setMsg(null);
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {recording && (
        <div className="tiny muted" style={{ marginTop: 6, textAlign: 'right', maxWidth: 300 }}>
          {live.count === 0 ? 'No controller found yet: press any button on it.' : 'Hold the buttons together, then let go. Esc cancels.'}
        </div>
      )}
      {msg && !recording && (
        <div className={`tiny ${msg.kind === 'error' ? 'down' : 'up'}`} style={{ marginTop: 6, textAlign: 'right', maxWidth: 300 }}>
          {msg.text}
        </div>
      )}
    </div>
  );
}
