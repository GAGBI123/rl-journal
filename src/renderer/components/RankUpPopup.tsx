// 1.19: the "Congratulations! You have now reached:" screen when you climb to a new rank (also shown
// again by clicking your emblem on the Ranks page). Stays until Continue (or Escape / Enter).
// 1.23.1 (owner's wish): a rank won with one big day starts with "Hard work pays off! Keep showing up!",
// then "Congratulations! You have now reached:".
import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { rankDef } from '../lib/ranks';
import { RankEmblem } from './RankEmblem';

export function RankUpPopup() {
  const level = useStore((s) => s.rankUp);
  const bigDay = useStore((s) => s.rankUpBigDay);
  const close = useStore((s) => s.closeRankUp);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!level) return;
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [level, close]);
  if (!level) return null;
  const r = rankDef(level);
  return (
    <div className="rankup-backdrop">
      <div
        key={level}
        className={`rankup rk-${r.level}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${bigDay ? 'Hard work pays off! Keep showing up! ' : ''}Congratulations! You have now reached ${r.name}`}
        style={{ ['--rk' as any]: r.colors[0] }}
      >
        {bigDay ? (
          <>
            <h2 className="rankup-title">Hard work pays off!</h2>
            <div className="rankup-keep">Keep showing up!</div>
            <div className="rankup-sub">
              <b>Congratulations!</b> You have now reached:
            </div>
          </>
        ) : (
          <>
            <h2 className="rankup-title">Congratulations!</h2>
            <div className="rankup-sub">You have now reached:</div>
          </>
        )}
        <div className="rankup-main">
          <div className="rankup-emblem">
            <RankEmblem level={r.level} size={200} animated />
          </div>
          <div className="rankup-text">
            <div className="rankup-name">{r.name}</div>
            <div className="rankup-tagline">{r.tagline}</div>
          </div>
        </div>
        <button ref={button} className="rankup-btn" onClick={close}>
          Continue
        </button>
      </div>
    </div>
  );
}
