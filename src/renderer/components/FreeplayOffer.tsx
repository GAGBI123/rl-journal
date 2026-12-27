// Settings → Timer & overlay: offer to track Free Play.
import { Car } from 'lucide-react';
import { useStore } from '../store';
import { sectionActivities, sectionLabel, sortedSections } from '../lib/journal';
import { freeplayActivity } from '../lib/maps';
import { EMPTY_MAPS } from '../../shared/maps';
import { Toggle } from './ui';

export function FreeplayOfferSettings() {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const { freeplayOffer, liveGameEnabled } = data.settings;
  // What it's logged as when nothing is picked.
  const chosen = freeplayActivity(data, { state: 'disabled' }, EMPTY_MAPS);
  return (
    <>
      <div className="section-title">
        <h2>
          <Car size={15} /> Free Play
        </h2>
      </div>
      <div className="card">
        <Toggle
          title="Offer to track Free Play"
          desc={
            liveGameEnabled
              ? 'After a minute in Free Play without a timer, the overlay asks if you want to track it. Say yes and a stopwatch counts from when you started. It pauses when you leave and is logged if you don’t come back within a minute.'
              : 'Needs automatic logging: turn it on in Accounts & Sync, so the app can tell that you’re in Free Play.'
          }
          on={freeplayOffer}
          onChange={(v) => mutate((d) => void (d.settings.freeplayOffer = v))}
        />
        {freeplayOffer && (
          <div className="row between" style={{ padding: '10px 0', gap: 16 }}>
            <div>
              <div style={{ fontWeight: 500 }}>Log it as</div>
              <div className="muted small">On a loaded map that one of your trainings uses, it’s logged as that training.</div>
            </div>
            <select
              className="input"
              style={{ width: 230, flexShrink: 0 }}
              aria-label="Log Free Play as"
              value={chosen?.id ?? ''}
              onChange={(e) => mutate((d) => void (d.settings.freeplayActivityId = e.target.value || undefined))}
            >
              {!chosen && <option value="">Freeplay (new)</option>}
              {sortedSections(data)
                .filter((s) => s.kind !== 'games')
                .map((s) => {
                  const acts = sectionActivities(data, s.id);
                  if (!acts.length) return null;
                  return (
                    <optgroup key={s.id} label={sectionLabel(data, s.id)}>
                      {acts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
            </select>
          </div>
        )}
      </div>
    </>
  );
}
