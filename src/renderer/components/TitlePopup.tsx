// 1.27 (owner's wish): the "New item" screen for a ranked reward title, laid out like the owner's picture of
// the one in Rocket League but in the title's own colours: NEW ITEM, "TITLE: SEASON 21 WARRIOR", a ribbon, your
// name over the title on a player banner, and Equip now / OK / OK to all. Waits while the rank-up screen
// is open. Escape = OK.
import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { TITLE_COLORS } from '../lib/titles';
import { TitlePlate } from './PlayerTitle';

export function TitlePopup() {
  const queue = useStore((s) => s.titleQueue);
  const rankUp = useStore((s) => s.rankUp);
  const close = useStore((s) => s.closeTitle);
  const mutate = useStore((s) => s.mutate);
  const name = useStore((s) => s.data.profile?.name);
  const ok = useRef<HTMLButtonElement>(null);
  const t = rankUp ? undefined : queue[0];
  useEffect(() => {
    if (!t) return;
    ok.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [t, close]);
  if (!t) return null;
  const equip = () => {
    mutate((d) => {
      d.profile = { ...(d.profile ?? {}), title: t.id };
    });
    close();
  };
  return (
    <div className="rankup-backdrop">
      <div
        key={t.id}
        className="title-pop"
        role="dialog"
        aria-modal="true"
        aria-label={`New item. Title: ${t.text}`}
        style={{ ['--tc' as any]: TITLE_COLORS[t.level] }}
      >
        <div className="title-pop-kicker">New item</div>
        <h2 className="title-pop-head">{`Title: ${t.text}`}</h2>
        <div className="title-pop-ribbon">Ranked reward title</div>
        <TitlePlate title={t} name={name?.trim() || 'Player'} big />
        <div className="title-pop-btns">
          <button className="rankup-btn" onClick={equip}>
            Equip now
          </button>
          <button ref={ok} className="rankup-btn primary" onClick={() => close()}>
            OK
          </button>
          <button className="rankup-btn" onClick={() => close(true)}>
            OK to all
          </button>
        </div>
      </div>
    </div>
  );
}
