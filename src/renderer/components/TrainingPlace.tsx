// The map (or Free Play) a training is done in: pick it, see it, load it.
import { useState } from 'react';
import { Car, Map as MapIcon, MapPin, Search, X } from 'lucide-react';
import { useStore } from '../store';
import { searchMaps, sortMaps, type MapItem } from '../../shared/maps';
import type { Activity, AppData, TrainingPlace } from '../../shared/model';
import { activityById, sectionActivities, sectionLabel, sortedSections } from '../lib/journal';
import { canHavePlace, findMap, hueOf, placeName, placeOf } from '../lib/maps';
import { Modal } from './ui';

/** A map's picture, or its name on a color of its own. */
export function MapThumb({ map, name, className = '' }: { map?: MapItem; name: string; className?: string }) {
  const [broken, setBroken] = useState('');
  const image = map?.image && map.image !== broken ? map.image : undefined;
  return (
    <div className={`map-thumb ${className}`} style={{ ['--h' as any]: hueOf(name) }}>
      {image ? <img src={image} alt="" draggable={false} loading="lazy" onError={() => setBroken(image)} /> : <span>{name}</span>}
    </div>
  );
}

export function setPlace(d: AppData, activityId: string, place: TrainingPlace | undefined) {
  const a = activityById(d, activityId);
  if (!a) return;
  if (place) a.place = place;
  else delete a.place;
}

/** Pick what a training is done in. */
export function PlaceModal({ activityId, onClose }: { activityId: string; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const navigate = useStore((s) => s.navigate);
  const maps = useStore((s) => s.maps);
  const [query, setQuery] = useState('');
  const act = activityById(data, activityId);
  if (!act) return null;
  const current = act.place;
  const used = findMap(maps.maps, current);
  const list = searchMaps(sortMaps(maps.maps, data.settings.mapSort), query);
  const pick = (place: TrainingPlace | undefined) => {
    mutate((d) => setPlace(d, activityId, place));
    onClose();
  };
  return (
    <Modal
      title={`Where do you train ${act.name}?`}
      subtitle={
        data.settings.trainingMaps === 'off'
          ? 'Maps aren’t loaded when a training starts right now (you can change that on the Maps page).'
          : `When you start this training, or a routine moves on to it, its map is loaded${data.settings.trainingMaps === 'ask' ? ' after asking you' : ''}.`
      }
      onClose={onClose}
      wide
    >
      <div className="place-basic">
        <button className={`place-option ${!current ? 'on' : ''}`} onClick={() => pick(undefined)}>
          <X size={16} />
          <span>
            <b>Nothing</b>
            <small>Just the timer</small>
          </span>
        </button>
        <button className={`place-option ${current?.kind === 'freeplay' ? 'on' : ''}`} onClick={() => pick({ kind: 'freeplay' })}>
          <Car size={16} />
          <span>
            <b>Free Play</b>
            <small>The overlay reminds you to open it</small>
          </span>
        </button>
      </div>
      {current?.kind === 'map' && !used && (
        <div className="callout warn">
          <MapPin size={16} />
          <div>
            <b>{current.name}</b> isn’t in your maps folder ({current.file}). Pick another map, or add it again on the Maps page.
          </div>
        </div>
      )}
      {maps.maps.length ? (
        <>
          <label className="input-icon">
            <Search size={15} />
            <input className="input" autoFocus placeholder="Search your maps…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="place-maps">
            {list.map((m) => (
              <button key={m.id} className={`place-map ${used?.id === m.id ? 'on' : ''}`} onClick={() => pick(placeOf(m))} title={m.file}>
                <MapThumb map={m} name={m.name} />
                <span className="ellipsis">{m.name}</span>
              </button>
            ))}
            {!list.length && <div className="muted small">No map with that name.</div>}
          </div>
        </>
      ) : (
        <div className="muted small">
          To pick a workshop map, set up your maps first.{' '}
          <button
            className="crumb-btn"
            onClick={() => {
              onClose();
              navigate({ name: 'maps' });
            }}
          >
            Open Maps
          </button>
        </div>
      )}
    </Modal>
  );
}

const PlaceIcon = ({ place, size }: { place: TrainingPlace | undefined; size: number }) => (place?.kind === 'freeplay' ? <Car size={size} /> : <MapIcon size={size} />);

/** Icon button for lists of activities. Nothing for game modes. */
export function PlaceButton({ activity }: { activity: Activity }) {
  const data = useStore((s) => s.data);
  const maps = useStore((s) => s.maps.maps);
  const [open, setOpen] = useState(false);
  if (!canHavePlace(data, activity)) return null;
  const name = activity.place ? placeName(activity.place, maps) : '';
  const title = name ? `Trained in ${name}. Click to change` : 'Give this training a map (or Free Play)';
  return (
    <>
      <button className={`icon-btn ${name ? 'has-place' : ''}`} title={title} aria-label={`Map for ${activity.name}`} onClick={() => setOpen(true)}>
        <PlaceIcon place={activity.place} size={14} />
      </button>
      {open && <PlaceModal activityId={activity.id} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Under the picked activity when adding to a day: its map, or a way to set one. */
export function PlaceLine({ activityId }: { activityId: string }) {
  const data = useStore((s) => s.data);
  const maps = useStore((s) => s.maps.maps);
  const [open, setOpen] = useState(false);
  const act = activityById(data, activityId);
  if (!act || !canHavePlace(data, act)) return null;
  return (
    <div className="place-line">
      <PlaceIcon place={act.place} size={13} />
      {act.place ? (
        <>
          <span>
            Trained in <b>{placeName(act.place, maps)}</b>
          </span>
          <button className="crumb-btn" onClick={() => setOpen(true)}>
            Change
          </button>
        </>
      ) : (
        <button className="crumb-btn" onClick={() => setOpen(true)}>
          Give {act.name} a map
        </button>
      )}
      {open && <PlaceModal activityId={activityId} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** The map of a training in a routine. With `onLoad` it's a button that loads it now. */
export function PlaceChip({ activity, onLoad }: { activity: Activity; onLoad?: () => void }) {
  const maps = useStore((s) => s.maps);
  if (!activity.place) return null;
  const name = placeName(activity.place, maps.maps);
  const map = findMap(maps.maps, activity.place);
  const loaded = !!map && maps.loadedId === map.id;
  const inner = (
    <>
      <PlaceIcon place={activity.place} size={12} />
      <span className="ellipsis">{name}</span>
    </>
  );
  if (!onLoad) return <span className="place-chip" title={`Trained in ${name}`}>{inner}</span>;
  const title = activity.place.kind === 'freeplay' ? 'Trained in Free Play' : loaded ? `${name} is loaded` : `Load ${name} now`;
  return (
    <button className={`place-chip ${loaded ? 'loaded' : ''}`} title={title} onClick={onLoad}>
      {inner}
    </button>
  );
}

/** Maps page: tick the trainings that use a map. */
export function MapTrainingsModal({ map, onClose }: { map: MapItem; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const maps = useStore((s) => s.maps.maps);
  const uses = (a: Activity) => a.place?.kind === 'map' && findMap(maps, a.place)?.id === map.id;
  return (
    <Modal
      title={`Trainings on ${map.name}`}
      subtitle="Starting one of these, on its own or in a routine, loads this map."
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      }
    >
      {sortedSections(data)
        .filter((s) => s.kind !== 'games')
        .map((s) => {
          const acts = sectionActivities(data, s.id);
          if (!acts.length) return null;
          return (
            <div key={s.id} className="stack" style={{ gap: 8 }}>
              <div className="small muted">{sectionLabel(data, s.id)}</div>
              <div className="chips">
                {acts.map((a) => {
                  const on = uses(a);
                  const other = !on && a.place ? placeName(a.place, maps) : '';
                  return (
                    <button
                      key={a.id}
                      className={`chip ${on ? 'on' : ''}`}
                      style={{ ['--chip-color' as any]: s.color }}
                      aria-pressed={!!on}
                      title={other ? `Now trained in ${other}` : undefined}
                      onClick={() => mutate((d) => setPlace(d, a.id, on ? undefined : placeOf(map)))}
                    >
                      {a.name}
                      {other && <span className="muted tiny">{other}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
    </Modal>
  );
}
