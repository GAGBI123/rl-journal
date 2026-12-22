// 1.15: Profile: a name, a picture and how many hours went into each training activity.
// 1.17: your rank (emblem, name and number) next to the name.
import { useMemo, useRef, useState } from 'react';
import { CalendarDays, Camera, Clock, Dumbbell, Trash2, Trophy, UserRound } from 'lucide-react';
import { useStore } from '../store';
import { currentDate, seasonLabel } from '../lib/journal';
import { fmtHours, trainingHours } from '../lib/profile';
import { TOP_LEVEL, fmtAvg, rankDef, rankNow } from '../lib/ranks';
import { todayISO } from '../lib/dates';
import { Segmented, confirmDialog } from '../components/ui';
import { RankEmblem } from '../components/RankEmblem';
import { PROFILE_NAME_MAX } from '../../shared/model';

const PICTURE_PX = 256;

/** The picture cut to a square (center) and made small, so the journal file stays small. */
function squarePicture(img: HTMLImageElement): string {
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_PX;
  canvas.height = PICTURE_PX;
  const ctx = canvas.getContext('2d')!;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.max(PICTURE_PX / w, PICTURE_PX / h);
  const dw = w * scale;
  const dh = h * scale;
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, PICTURE_PX, PICTURE_PX);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (PICTURE_PX - dw) / 2, (PICTURE_PX - dh) / 2, dw, dh);
  return canvas.toDataURL('image/jpeg', 0.9);
}

type SortBy = 'hours' | 'name';

export function ProfilePage() {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const navigate = useStore((s) => s.navigate);
  const profile = data.profile ?? {};
  const file = useRef<HTMLInputElement>(null);
  const [scopeId, setScopeId] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortBy>('hours');
  const [nameDraft, setNameDraft] = useState<string | null>(null);

  const seasons = [...data.seasons].sort((a, b) => b.number - a.number);
  const scope = scopeId === 'all' || !data.seasons.some((s) => s.id === scopeId) ? undefined : scopeId;
  const summary = useMemo(() => trainingHours(data, scope), [data, scope]);
  const rows = sortBy === 'name' ? [...summary.rows].sort((a, b) => a.name.localeCompare(b.name)) : summary.rows;
  const top = summary.rows[0];
  const maxMinutes = Math.max(1, ...summary.rows.map((r) => r.minutes));
  const today = currentDate(data.settings, todayISO());
  const rank = useMemo(() => rankNow(data, today), [data, today]);
  const rankInfo = rankDef(rank.level);

  const setProfile = (fn: (p: NonNullable<typeof data.profile>) => void) =>
    mutate((d) => {
      const p = { ...(d.profile ?? {}) };
      fn(p);
      if (!p.name) delete p.name;
      if (!p.picture) delete p.picture;
      if (p.name || p.picture) d.profile = p;
      else delete d.profile;
    });

  const choose = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 25_000_000) {
      toast({ kind: 'error', title: 'That picture is too big', body: 'Pick one under 25 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const url = squarePicture(img);
          setProfile((p) => (p.picture = url));
          toast({ kind: 'success', title: 'Profile picture changed' });
        } catch {
          toast({ kind: 'error', title: "That picture can't be used", body: 'Try a PNG or JPG file.' });
        }
      };
      img.onerror = () => toast({ kind: 'error', title: "That file isn't a picture the app can read", body: 'Try PNG, JPG, WebP or GIF.' });
      img.src = String(reader.result);
    };
    reader.readAsDataURL(f);
  };

  const removePicture = async () => {
    const ok = await confirmDialog({ title: 'Remove your profile picture?', body: 'You can pick a new one any time.', confirmLabel: 'Remove', danger: true });
    if (ok) setProfile((p) => delete p.picture);
  };

  const saveName = () => {
    if (nameDraft === null) return;
    const name = nameDraft.trim().slice(0, PROFILE_NAME_MAX);
    setProfile((p) => (p.name = name));
    setNameDraft(null);
  };

  return (
    <div className="page profile-page">
      <div className="card profile-hero">
        <button className="profile-pic" onClick={() => file.current?.click()} title="Change your profile picture">
          {profile.picture ? <img src={profile.picture} alt="Profile picture" draggable={false} /> : <UserRound size={56} />}
          <span className="profile-pic-edit">
            <Camera size={15} />
          </span>
        </button>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => (choose(e.target.files?.[0]), (e.target.value = ''))} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <input
            className="input profile-name"
            placeholder="Your name"
            maxLength={PROFILE_NAME_MAX}
            value={nameDraft ?? profile.name ?? ''}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            aria-label="Your name"
          />
          <div className="muted small" style={{ marginTop: 6 }}>
            {summary.totalMinutes > 0 ? `${fmtHours(summary.totalMinutes)} of training ${scope ? 'this season' : 'in total'}` : 'No training logged yet'}
          </div>
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button className="btn small" onClick={() => file.current?.click()}>
              <Camera size={14} /> {profile.picture ? 'Change picture' : 'Add a picture'}
            </button>
            {profile.picture && (
              <button className="btn small ghost" onClick={removePicture}>
                <Trash2 size={14} /> Remove picture
              </button>
            )}
          </div>
        </div>
        <button className="profile-rank" style={{ ['--rk' as any]: rankInfo.colors[0] }} onClick={() => navigate({ name: 'ranks' })} title="Open your ranks">
          <RankEmblem level={rank.level} size={80} />
          <div>
            <div className="pr-num">
              Rank {rank.level} of {TOP_LEVEL}
            </div>
            <div className="pr-name">{rankInfo.name}</div>
            <div className="muted tiny">{rank.rank?.avg !== undefined ? `7-day average ${fmtAvg(rank.rank.avg)}` : 'See how to climb'}</div>
          </div>
        </button>
      </div>

      <div className="section-title">
        <h2>
          <Dumbbell size={14} /> Training hours
        </h2>
        <div className="row" style={{ gap: 8 }}>
          <Segmented
            value={sortBy}
            onChange={setSortBy}
            options={[
              { value: 'hours', label: 'Most hours' },
              { value: 'name', label: 'A–Z' },
            ]}
          />
          <select className="input" style={{ width: 210 }} value={scope ?? 'all'} onChange={(e) => setScopeId(e.target.value)} aria-label="Which time to show">
            <option value="all">All time</option>
            {seasons.map((s) => (
              <option key={s.id} value={s.id}>
                {seasonLabel(s)}
                {s.status === 'closed' ? ' (completed)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid auto profile-tiles">
        <div className="card profile-tile">
          <Clock size={16} />
          <div className="pt-value">{fmtHours(summary.totalMinutes)}</div>
          <div className="muted small">Total training</div>
        </div>
        <div className="card profile-tile">
          <CalendarDays size={16} />
          <div className="pt-value">{summary.trainingDays}</div>
          <div className="muted small">Days trained</div>
        </div>
        <div className="card profile-tile">
          <Clock size={16} />
          <div className="pt-value">{summary.trainingDays ? fmtHours(summary.totalMinutes / summary.trainingDays) : '—'}</div>
          <div className="muted small">Per training day</div>
        </div>
        <div className="card profile-tile">
          <Trophy size={16} />
          <div className="pt-value" title={top?.name}>{top ? top.name : '—'}</div>
          <div className="muted small">Most trained</div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        {rows.length === 0 ? (
          <div className="muted small">Log time on activities in your Training section (Free play, Dribbling, …) and the hours show up here.</div>
        ) : (
          <div className="profile-hours">
            {rows.map((r) => (
              <div key={r.activityId} className="ph-row">
                <div className="ph-name" title={r.group ? `${r.group} · ${r.name}` : r.name}>
                  {r.name}
                  {r.group && <span className="muted tiny"> {r.group}</span>}
                </div>
                <div className="ph-bar">
                  <div style={{ width: `${(r.minutes / maxMinutes) * 100}%`, background: r.color }} />
                </div>
                <div className="ph-hours">{fmtHours(r.minutes)}</div>
                <div className="ph-share muted small">
                  {Math.round((r.minutes / Math.max(1, summary.totalMinutes)) * 100)}% · {r.days} {r.days === 1 ? 'day' : 'days'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
