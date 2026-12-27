import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Download,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Gamepad2,
  GripVertical,
  Hash,
  Layers,
  MonitorCog,
  Plus,
  RefreshCw,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  type LucideIcon,
  Medal,
} from 'lucide-react';
import { useStore, type SettingsTab } from '../store';
import { confirmDialog, Field, Modal, Segmented, Toggle } from '../components/ui';
import {
  activityToSection,
  childSections,
  DEFAULT_SETTINGS,
  createSection,
  deleteSectionTree,
  descendantSectionIds,
  dropActivitiesFromRoutines,
  moveActivity,
  moveSection,
  nextActivityOrder,
  normalizeData,
  SECTION_COLORS,
  sectionActivities,
  sectionLabel,
  sortedSections,
} from '../lib/journal';
import { relativeTime, todayISO } from '../lib/dates';
import { otherShortcuts, ShortcutInput } from '../components/ShortcutInput';
import { PadInput } from '../components/PadInput';
import { canUseRlRanks } from '../lib/rankStyle';
import { AppearanceSettings } from '../components/Appearance';
import { FreeplayOfferSettings } from '../components/FreeplayOffer';
import { PlaceButton } from '../components/TrainingPlace';
import { fmtMinutes, uid } from '../lib/format';
import { allSeasonTexts } from '../lib/textExport';
import { clampOverlayScale, OVERLAY_SCALE_MAX, OVERLAY_SCALE_MIN, type Measure, type Section } from '../../shared/model';

function countEntries(data: ReturnType<typeof useStore.getState>['data'], pred: (activityId: string) => boolean) {
  let n = 0;
  for (const s of data.seasons) for (const d of s.days) for (const e of d.entries) if (pred(e.activityId)) n++;
  return n;
}

function InlineName({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    const t = v.trim();
    if (t && t !== value) onSave(t);
    else setV(value);
  };
  return (
    <input
      className="input"
      style={{ height: 32, maxWidth: 260 }}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function NewSectionModal({ parentId, onClose }: { parentId?: string; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const [name, setName] = useState('');
  const [parent, setParent] = useState<string>(parentId ?? '');
  const parentSection = parent ? data.sections.find((s) => s.id === parent) : undefined;
  const [color, setColor] = useState(parentSection?.color ?? SECTION_COLORS[data.sections.length % SECTION_COLORS.length]);
  const siblings = childSections(data, parent || undefined);
  const taken = siblings.some((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  // An activity with the same name in the parent becomes the new section (its history moves to "Overall").
  const twin = parent ? sectionActivities(data, parent).find((a) => a.name.trim().toLowerCase() === name.trim().toLowerCase()) : undefined;
  const valid = !!name.trim() && !taken;
  const save = () => {
    if (!valid) return;
    let label = '';
    mutate((d) => {
      const created = twin ? activityToSection(d, twin.id) : createSection(d, name, color, parent || undefined);
      if (created && !twin) created.color = color;
      if (created) label = sectionLabel(d, created.id);
    });
    toast({ kind: 'success', title: `Section ${label} added`, body: twin ? `What you logged as “${twin.name}” is now under ${twin.name} › Overall.` : undefined });
    onClose();
  };
  return (
    <Modal
      title="New section"
      subtitle="Sections group the things you do. Put a section inside another one to split it up, e.g. Freeplay inside Training."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!valid} onClick={save}>
            Add section
          </button>
        </>
      }
    >
      <Field label="Name" help={taken ? <span className="down">There is already a section with that name here</span> : 'e.g. Freeplay, Replay review, Coaching'}>
        <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      </Field>
      <Field label="Inside" help={twin ? `“${twin.name}” is already an activity there. It becomes this section, and its logged time moves to ${twin.name} › Overall.` : undefined}>
        <select
          className="input"
          value={parent}
          onChange={(e) => {
            setParent(e.target.value);
            const p = data.sections.find((s) => s.id === e.target.value);
            if (p) setColor(p.color);
          }}
        >
          <option value="">Nothing (top level)</option>
          {sortedSections(data).map((s) => (
            <option key={s.id} value={s.id}>
              {sectionLabel(data, s.id)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Color">
        <div className="color-pick">
          {SECTION_COLORS.map((c) => (
            <button key={c} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Color ${c}`} />
          ))}
        </div>
      </Field>
    </Modal>
  );
}

function SectionsManager() {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const [adding, setAdding] = useState<{ parentId?: string } | null>(null);
  const [newAct, setNewAct] = useState<Record<string, string>>({});
  // Drag-to-reorder state: which activity is dragged and where it would land.
  const [drag, setDrag] = useState<{ id: string; sectionId: string } | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);

  const move = (activityId: string, index: number) =>
    mutate((d) => {
      moveActivity(d, activityId, index);
    });

  const finishDrag = () => {
    if (drag && drop && drop.id !== drag.id) {
      const list = sectionActivities(data, drag.sectionId).filter((a) => a.id !== drag.id);
      const at = list.findIndex((a) => a.id === drop.id);
      if (at >= 0) move(drag.id, at + (drop.after ? 1 : 0));
    }
    setDrag(null);
    setDrop(null);
  };

  const deleteActivity = async (id: string, name: string) => {
    const n = countEntries(data, (a) => a === id);
    const ok = await confirmDialog({
      title: `Delete “${name}”?`,
      body: n ? `${n} logged entr${n === 1 ? 'y uses' : 'ies use'} it and will be deleted too. This can't be undone.` : 'It is not used anywhere yet.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    mutate((d) => {
      d.activities = d.activities.filter((a) => a.id !== id);
      for (const s of d.seasons) for (const day of s.days) day.entries = day.entries.filter((e) => e.activityId !== id);
      d.matches = d.matches.filter((m) => m.activityId !== id);
      dropActivitiesFromRoutines(d, new Set([id]));
    });
  };

  const deleteSection = async (sec: Section) => {
    const tree = descendantSectionIds(data, sec.id);
    const ids = new Set(data.activities.filter((a) => tree.has(a.sectionId)).map((a) => a.id));
    const n = countEntries(data, (a) => ids.has(a));
    const subs = tree.size - 1;
    const ok = await confirmDialog({
      title: `Delete section “${sectionLabel(data, sec.id)}”?`,
      body: `${subs ? `Its ${subs} section${subs === 1 ? '' : 's'} inside, ` : 'Its '}${ids.size} activit${ids.size === 1 ? 'y' : 'ies'}${
        n ? ` and ${n} logged entries` : ''
      } will be deleted. This can't be undone.`,
      confirmLabel: 'Delete section',
      danger: true,
    });
    if (!ok) return;
    mutate((d) => {
      deleteSectionTree(d, sec.id);
    });
  };

  const turnIntoSection = async (activityId: string, name: string, sectionName: string) => {
    const n = countEntries(data, (a) => a === activityId);
    const ok = await confirmDialog({
      title: `Turn “${name}” into a section?`,
      body: `“${name}” becomes a section inside ${sectionName}, so you can add things inside it (e.g. ${name} › Flicks). ${
        n ? `Your ${n} logged entr${n === 1 ? 'y moves' : 'ies move'} to ${name} › Overall, ` : ''
      }and its statistics include everything inside it.`,
      confirmLabel: 'Turn into section',
    });
    if (!ok) return;
    mutate((d) => {
      activityToSection(d, activityId);
    });
    toast({ kind: 'success', title: `${name} is now a section`, body: 'Add the things you do in it below.' });
  };

  const addActivity = (sectionId: string, kind: Section['kind']) => {
    const name = (newAct[sectionId] ?? '').trim();
    if (!name) return;
    if (data.activities.some((a) => a.sectionId === sectionId && a.name.toLowerCase() === name.toLowerCase())) return;
    mutate((d) => {
      d.activities.push({
        id: uid(),
        sectionId,
        name,
        defaultMeasure: kind === 'games' ? 'amount' : 'time',
        order: nextActivityOrder(d, sectionId),
        createdAt: new Date().toISOString(),
      });
    });
    setNewAct({ ...newAct, [sectionId]: '' });
  };

  const renderSection = (sec: Section, depth: number): ReactNode => {
    const acts = sectionActivities(data, sec.id);
    const subs = childSections(data, sec.id);
    const siblings = childSections(data, sec.parentId);
    const pos = siblings.findIndex((s) => s.id === sec.id);
    return (
      <div className={depth ? 'sub-section' : ''} key={sec.id} style={depth ? { ['--sub-color' as any]: sec.color } : undefined}>
        <div className="row between" style={{ marginBottom: 8 }}>
          <div className="row" style={{ minWidth: 0 }}>
            {depth > 0 && (
              <div className="order-ctl">
                <div className="arrows">
                  <button aria-label={`Move ${sec.name} up`} title="Move up" disabled={pos <= 0} onClick={() => mutate((d) => moveSection(d, sec.id, pos - 1))}>
                    <ChevronUp size={13} />
                  </button>
                  <button
                    aria-label={`Move ${sec.name} down`}
                    title="Move down"
                    disabled={pos === siblings.length - 1}
                    onClick={() => mutate((d) => moveSection(d, sec.id, pos + 1))}
                  >
                    <ChevronDown size={13} />
                  </button>
                </div>
              </div>
            )}
            {depth > 0 ? <Folder size={15} color={sec.color} /> : <span className="color-dot" style={{ background: sec.color }} />}
            <InlineName
              value={sec.name}
              onSave={(v) =>
                mutate((d) => {
                  const s = d.sections.find((x) => x.id === sec.id);
                  if (s) s.name = v;
                })
              }
            />
            {sec.builtIn && <span className="badge">Built-in</span>}
          </div>
          <div className="row" style={{ gap: 2 }}>
            <button className="icon-btn" title={`Add a section inside ${sec.name}`} aria-label={`Add a section inside ${sec.name}`} onClick={() => setAdding({ parentId: sec.id })}>
              <FolderPlus size={15} />
            </button>
            {!sec.builtIn && (
              <button className="icon-btn" title="Delete section" aria-label={`Delete section ${sec.name}`} onClick={() => deleteSection(sec)}>
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
        {acts.map((a, i) => (
          <div
            className={`act-row ${drag?.id === a.id ? 'dragging' : ''} ${drop?.id === a.id && drag?.id !== a.id ? (drop.after ? 'drop-after' : 'drop-before') : ''}`}
            key={a.id}
            draggable={drag?.id === a.id}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', a.id);
            }}
            onDragOver={(e) => {
              if (!drag || drag.sectionId !== sec.id) return;
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              const after = e.clientY > r.top + r.height / 2;
              if (drop?.id !== a.id || drop.after !== after) setDrop({ id: a.id, after });
            }}
            onDrop={(e) => {
              e.preventDefault();
              finishDrag();
            }}
            onDragEnd={finishDrag}
          >
            <div className="order-ctl">
              <span className="grip" title="Drag to move" onMouseDown={() => setDrag({ id: a.id, sectionId: sec.id })} onMouseUp={() => !drop && setDrag(null)}>
                <GripVertical size={15} />
              </span>
              <div className="arrows">
                <button aria-label={`Move ${a.name} up`} title="Move up" disabled={i === 0} onClick={() => move(a.id, i - 1)}>
                  <ChevronUp size={13} />
                </button>
                <button aria-label={`Move ${a.name} down`} title="Move down" disabled={i === acts.length - 1} onClick={() => move(a.id, i + 1)}>
                  <ChevronDown size={13} />
                </button>
              </div>
              <span className="order-num">{i + 1}</span>
            </div>
            <InlineName
              value={a.name}
              onSave={(v) =>
                mutate((d) => {
                  const x = d.activities.find((y) => y.id === a.id);
                  if (x) x.name = v;
                })
              }
            />
            <div style={{ marginLeft: 'auto' }} title="Default measure when adding">
              <Segmented
                value={a.defaultMeasure}
                onChange={(m: Measure) =>
                  mutate((d) => {
                    const x = d.activities.find((y) => y.id === a.id);
                    if (x) x.defaultMeasure = m;
                  })
                }
                options={[
                  { value: 'time', label: <Clock size={13} /> },
                  { value: 'amount', label: <Hash size={13} /> },
                ]}
              />
            </div>
            <PlaceButton activity={a} />
            {!a.key && (
              <button
                className="icon-btn"
                title="Turn into a section (to add things inside it)"
                aria-label={`Turn ${a.name} into a section`}
                onClick={() => turnIntoSection(a.id, a.name, sec.name)}
              >
                <FolderInput size={14} />
              </button>
            )}
            <button className="icon-btn" title="Delete" aria-label={`Delete ${a.name}`} onClick={() => deleteActivity(a.id, a.name)}>
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        <div className="row" style={{ marginTop: 10 }}>
          <input
            className="input"
            style={{ height: 32 }}
            placeholder={`Add to ${sec.name}…`}
            value={newAct[sec.id] ?? ''}
            onChange={(e) => setNewAct({ ...newAct, [sec.id]: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && addActivity(sec.id, sec.kind)}
          />
          <button className="btn small" onClick={() => addActivity(sec.id, sec.kind)} aria-label={`Add to ${sec.name}`}>
            <Plus size={14} />
          </button>
        </div>
        {subs.map((s) => renderSection(s, depth + 1))}
      </div>
    );
  };

  return (
    <>
      <div className="section-title">
        <h2>Sections & activities</h2>
        <button className="btn small" onClick={() => setAdding({})}>
          <Plus size={14} /> New section
        </button>
      </div>
      <div className="grid auto-lg">
        {childSections(data, undefined).map((sec) => (
          <div className="card settings-list" key={sec.id}>
            {renderSection(sec, 0)}
          </div>
        ))}
      </div>
      {adding && <NewSectionModal parentId={adding.parentId} onClose={() => setAdding(null)} />}
    </>
  );
}

function UpdatesCard({ version }: { version: string }) {
  const update = useStore((s) => s.update);
  const auto = useStore((s) => s.data.settings.autoUpdate);
  const checks = useStore((s) => s.data.settings.updateChecks);
  const mutate = useStore((s) => s.mutate);
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    try {
      await window.rlj.checkForUpdates();
    } finally {
      setBusy(false);
    }
  };
  let status: ReactNode = null;
  let action: ReactNode = (
    <button className="btn" disabled={busy || update.state === 'checking'} onClick={check}>
      <RefreshCw size={15} className={update.state === 'checking' ? 'spin' : ''} /> Check for updates
    </button>
  );
  switch (update.state) {
    case 'unsupported':
      status = update.reason;
      action = null;
      break;
    case 'idle':
      status = checks ? 'Checks for new versions every few hours.' : 'Automatic checks are off.';
      break;
    case 'checking':
      status = 'Checking…';
      break;
    case 'none':
      status = <>You have the latest version. Checked {relativeTime(update.lastCheck)}.</>;
      break;
    case 'available':
      status = (
        <>
          Version <b>{update.version}</b> is available.
        </>
      );
      action = (
        <button className="btn primary" onClick={() => window.rlj.installUpdate()}>
          <Download size={15} /> Install update
        </button>
      );
      break;
    case 'downloading':
      status = (
        <>
          Downloading version {update.version}… {update.percent}%
        </>
      );
      action = null;
      break;
    case 'downloaded':
      status = auto ? (
        <>
          Version <b>{update.version}</b> is ready. It installs by itself when you aren't using the app, or now:
        </>
      ) : (
        <>
          Version <b>{update.version}</b> is ready to install.
        </>
      );
      action = (
        <button className="btn primary" onClick={() => window.rlj.installUpdate()}>
          <RefreshCw size={15} /> Restart and update
        </button>
      );
      break;
    case 'installing':
      status = <>Installing version {update.version}. The app restarts in a moment…</>;
      action = null;
      break;
    case 'error':
      status = <span className="down">{update.message}</span>;
      break;
  }
  return (
    <div className="card">
      <div className="update-row">
        <div>
          <div style={{ fontWeight: 600 }}>RL Journal NewPath {version}</div>
          <div className="muted small" style={{ marginTop: 2 }}>
            {status}
          </div>
        </div>
        {action}
      </div>
      {update.state !== 'unsupported' && (
        <div style={{ marginTop: 8 }}>
          <Toggle
            title="Check for updates"
            desc="Every few hours the app asks GitHub if there's a new version. Nothing about you or your journal is sent. Off: only when you click Check for updates."
            on={checks}
            onChange={(v) =>
              mutate((d) => {
                d.settings.updateChecks = v;
              })
            }
          />
          {checks && (
            <Toggle
              title="Install updates automatically"
              desc="Downloads new versions by itself and installs them when you aren't in a match or using the app, then tells you. Off: you get a notification and install with one click."
              on={auto}
              onChange={(v) =>
                mutate((d) => {
                  d.settings.autoUpdate = v;
                })
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

const TABS: { id: SettingsTab; label: string; icon: LucideIcon; desc: string }[] = [
  { id: 'appearance', label: 'Appearance', icon: Sparkles, desc: 'The look, your colors, the app icon and how times are shown.' },
  { id: 'sections', label: 'Sections & activities', icon: Layers, desc: 'What you train and play, in the order you want it.' },
  { id: 'games', label: 'Games & logging', icon: Gamepad2, desc: 'How your games are logged: days, wins and losses, private matches and accounts.' },
  { id: 'timer', label: 'Timer & overlay', icon: Timer, desc: 'The training timer, the overlay over the game and its shortcuts.' },
  { id: 'app', label: 'App & updates', icon: MonitorCog, desc: 'Notifications, starting with your computer and updates.' },
  { id: 'data', label: 'Your data', icon: Database, desc: 'Backups, seasons as text files and where your journal is kept.' },
];

/** The tab last open, so Settings opens where you left it (like a game's settings menu). */
let lastTab: SettingsTab = 'appearance';

function TimeFormatSetting() {
  const format = useStore((s) => s.data.settings.timeFormat);
  const mutate = useStore((s) => s.mutate);
  const minutesOnly = useStore((s) => s.data.settings.dayMinutesOnly);
  const sample = 1700; // 1d 4h 20m
  return (
    <>
      <div className="section-title">
        <h2>
          <Clock size={15} /> Times
        </h2>
      </div>
      <div className="card">
        <div className="row between" style={{ alignItems: 'flex-start', gap: 16 }}>
          <div>
            <div style={{ fontWeight: 500 }}>Show long times in days</div>
            <div className="muted small">
              {format === 'hours'
                ? `Times stay in hours and minutes, however long: ${fmtMinutes(sample, false)}.`
                : `A day or more of training is shown in days, hours and minutes: ${fmtMinutes(sample, true)}.`}{' '}
              Everywhere in the app and in exported text files.
            </div>
          </div>
          <div style={{ flexShrink: 0 }}>
            <Segmented
              value={format}
              onChange={(v) => mutate((d) => void (d.settings.timeFormat = v))}
              options={[
                { value: 'days', label: 'Days, hours, minutes' },
                { value: 'hours', label: 'Hours and minutes' },
              ]}
            />
          </div>
        </div>
        <Toggle
          title="Day page: training time in minutes only"
          desc="The Training box at the top of a day shows 96 min instead of 1h 36m. You can also click the time there to switch."
          on={minutesOnly}
          onChange={(v) => mutate((d) => void (d.settings.dayMinutesOnly = v))}
        />
      </div>
    </>
  );
}

/** 1.40 (owner's wish): the journal's own ranks or Rocket League's. Only the owner's profile name sees it for now. */
export function RankStyleSetting() {
  const allowed = useStore((s) => canUseRlRanks(s.data.profile?.name));
  const style = useStore((s) => s.data.settings.rankStyle ?? 'journal');
  const mutate = useStore((s) => s.mutate);
  if (!allowed) return null;
  return (
    <>
      <div className="section-title">
        <h2>
          <Medal size={15} /> Ranks
        </h2>
      </div>
      <div className="card">
        <div className="row between" style={{ alignItems: 'flex-start', gap: 16 }}>
          <div>
            <div style={{ fontWeight: 500 }}>Rank names and logos</div>
            <div className="muted small">
              {style === 'rl' ? 'Wood, Bronze, Silver … up to Supersonic Legend.' : "The journal's own ranks, from Not Invested up to Kami!."} What each rank needs stays the same.
            </div>
          </div>
          <div style={{ flex: 'none' }}>
            <Segmented
              value={style}
              onChange={(v) => mutate((d) => void (d.settings.rankStyle = v))}
              options={[
                { value: 'journal', label: 'Journal' },
                { value: 'rl', label: 'Rocket League' },
              ]}
            />
          </div>
        </div>
      </div>
    </>
  );
}

export function SettingsPage() {
  const data = useStore((s) => s.data);
  const settings = data.settings;
  const mutate = useStore((s) => s.mutate);
  const replaceData = useStore((s) => s.replaceData);
  const toast = useStore((s) => s.toast);
  const view = useStore((s) => s.view);
  const askedTab = view.name === 'settings' ? view.tab : undefined;
  const [tab, setTabState] = useState<SettingsTab>(askedTab ?? lastTab);
  const setTab = (t: SettingsTab) => {
    lastTab = t;
    setTabState(t);
  };
  useEffect(() => {
    if (askedTab) setTab(askedTab);
  }, [askedTab]);
  const [version, setVersion] = useState('');
  const isLinux = window.rlj.platform === 'linux';
  const [folder, setFolder] = useState('');
  const [awaySupported, setAwaySupported] = useState<boolean | null>(null);
  useEffect(() => {
    window.rlj.version().then(setVersion);
    window.rlj.dataFolder().then(setFolder);
    window.rlj.awaySupported().then(setAwaySupported);
  }, []);
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  // Arrow keys move between tabs, like a game menu.
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    setTab(next.id);
    document.getElementById(`settings-tab-${next.id}`)?.focus();
  };

  const set = <K extends keyof typeof settings>(k: K, v: (typeof settings)[K]) =>
    mutate((d) => {
      d.settings[k] = v;
    });

  const exportTexts = async () => {
    const files = allSeasonTexts(data);
    if (!files.length) {
      toast({ kind: 'info', title: 'No seasons to export yet' });
      return;
    }
    const res = await window.rlj.exportTexts(files);
    if (res) toast({ kind: 'success', title: `${res.count} season${res.count === 1 ? '' : 's'} exported`, body: `One text file per season in ${res.dir}` });
  };

  const exportData = async () => {
    const ok = await window.rlj.exportData(JSON.stringify(data, null, 2));
    if (ok) toast({ kind: 'success', title: 'Backup exported' });
  };

  const importData = async () => {
    const raw = await window.rlj.importData().catch(() => null);
    if (!raw) return;
    const parsed = normalizeData(raw);
    if (!Array.isArray((raw as any).seasons)) {
      toast({ kind: 'error', title: 'Not an RL Journal NewPath backup' });
      return;
    }
    const ok = await confirmDialog({
      title: 'Replace your journal with this backup?',
      body: `The backup has ${parsed.seasons.length} season(s). Your current data will be replaced. Export a backup first if you want to keep it.`,
      confirmLabel: 'Import and replace',
      danger: true,
    });
    if (!ok) return;
    replaceData(parsed);
    toast({ kind: 'success', title: 'Backup imported' });
  };

  return (
    <div className="page settings-page">
      <div className="page-header">
        <div>
          <h1>Settings</h1>
          <div className="subtitle">{current.desc}</div>
        </div>
      </div>

      <div className="settings-tabs" role="tablist" aria-label="Settings" onKeyDown={onTabKey}>
        {TABS.map((t) => {
          const Icon = t.icon;
          const on = t.id === tab;
          return (
            <button
              key={t.id}
              id={`settings-tab-${t.id}`}
              role="tab"
              aria-selected={on}
              aria-controls="settings-panel"
              tabIndex={on ? 0 : -1}
              className={`settings-tab ${on ? 'on' : ''}`}
              onClick={() => setTab(t.id)}
            >
              <Icon size={16} /> {t.label}
            </button>
          );
        })}
      </div>

      <div className="settings-panel" id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} key={tab}>
        {tab === 'appearance' && (
          <>
            <AppearanceSettings />
            <TimeFormatSetting />
            <RankStyleSetting />
          </>
        )}

        {tab === 'sections' && <SectionsManager />}

        {tab === 'games' && (
          <>
            <div className="section-title">
              <h2>
                <Gamepad2 size={15} /> Games & logging
              </h2>
            </div>
            <div className="card">
              <Toggle
                title="End days yourself"
                desc={
                  settings.endDayManually
                    ? 'Games are logged to the current day until you press End day (in the sidebar or on the day), so a session that goes past midnight stays on the day it started. A day left open for a whole extra day ends by itself.'
                    : 'Off: a new day starts at midnight.'
                }
                on={settings.endDayManually}
                onChange={(v) =>
                  mutate((d) => {
                    d.settings.endDayManually = v;
                    // Start from today when it's switched on.
                    if (v) d.settings.openDay = todayISO();
                    delete d.settings.endedDay;
                  })
                }
              />
              <Toggle
                title="Track wins and losses for auto-logged games"
                desc="Ranked, casual and all other modes. Off: only the number of games is logged."
                on={settings.trackResultsGames}
                onChange={(v) => set('trackResultsGames', v)}
              />
              <Toggle
                title="Track wins and losses for auto-logged honor duels"
                desc="Off: honor duels are only counted."
                on={settings.trackResultsHonorDuel}
                onChange={(v) => set('trackResultsHonorDuel', v)}
              />
              <div className="row between" style={{ padding: '10px 0', alignItems: 'flex-start', gap: 16 }}>
                <div>
                  <div style={{ fontWeight: 500 }}>Private matches</div>
                  <div className="muted small">
                    {settings.ignorePrivateMatches
                      ? "Private and third-party matches aren't logged at all."
                      : settings.privateInRecord
                        ? 'Logged like other games, wins and losses included.'
                        : 'Logged as games, but left out of your wins, losses and win rates (also the ones already logged).'}{' '}
                    Freeplay, training, workshop and offline games are never logged.
                  </div>
                </div>
                <div style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                  <Segmented
                    value={settings.ignorePrivateMatches ? 'skip' : settings.privateInRecord ? 'record' : 'games'}
                    onChange={(v) =>
                      mutate((d) => {
                        d.settings.ignorePrivateMatches = v === 'skip';
                        d.settings.privateInRecord = v !== 'games';
                      })
                    }
                    options={[
                      { value: 'record', label: 'In record' },
                      { value: 'games', label: 'Not in record' },
                      { value: 'skip', label: "Don't log" },
                    ]}
                  />
                </div>
              </div>
              <Toggle
                title="Keep each account's games apart"
                desc={
                  settings.splitAccounts
                    ? "Games you play on different accounts get their own entry on the day (e.g. Ranked 2s · Main and Ranked 2s · Alt). Merge them on the day page to see them together; you can still open them to see each account's games."
                    : "Off: games of the same mode go into one entry, whatever account they're on. Open it on the day page to see each account's games."
                }
                on={settings.splitAccounts}
                onChange={(v) => set('splitAccounts', v)}
              />
            </div>
          </>
        )}

        {tab === 'timer' && (
          <>
            <div className="section-title">
              <h2>
                <Timer size={15} /> Timer & in-game overlay
              </h2>
            </div>
            <div className="card">
              <div className="muted small" style={{ marginBottom: 6 }}>
                <Timer size={13} style={{ verticalAlign: -2 }} /> On any day, pick what you're doing, then click <b>Timer</b> (counts down the time you enter and logs it when it ends) or <b>Stopwatch</b> (counts up until you stop it, then logs the time).
              </div>
              <Toggle
                title="Show the timer on top of Rocket League"
                desc={
                  isLinux
                    ? 'A small timer at the top of the screen while the game runs, with a pause button. Works with the game in Borderless and Fullscreen.'
                    : 'A small timer at the top of the screen while the game runs, with a pause button. Works with the game in Borderless or Windowed mode. In Fullscreen, Windows draws the game over everything else, so use Borderless.'
                }
                on={settings.timerOverlay}
                onChange={(v) => set('timerOverlay', v)}
              />
              {settings.timerOverlay && (
                <div className="row between" style={{ padding: '10px 0' }}>
                  <div>
                    <div style={{ fontWeight: 500 }}>Overlay position</div>
                    <div className="muted small">Top of the screen the game is on.</div>
                  </div>
                  <Segmented
                    value={settings.overlayPosition}
                    onChange={(v) => set('overlayPosition', v)}
                    options={[
                      { value: 'top-left', label: 'Left' },
                      { value: 'top-center', label: 'Center' },
                      { value: 'top-right', label: 'Right' },
                    ]}
                  />
                </div>
              )}
              {settings.timerOverlay && (
                <div className="row between" style={{ padding: '10px 0' }}>
                  <div>
                    <div style={{ fontWeight: 500 }}>Overlay size</div>
                    <div className="muted small">How big the timer is on top of the game, in % of its normal size (0% hides it).</div>
                  </div>
                  <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                    <input
                      type="range"
                      className="overlay-scale"
                      min={OVERLAY_SCALE_MIN}
                      max={OVERLAY_SCALE_MAX}
                      step={5}
                      value={settings.overlayScale}
                      onChange={(e) => set('overlayScale', clampOverlayScale(Number(e.target.value)))}
                      aria-label="Overlay size in percent"
                    />
                    <span style={{ fontWeight: 600, minWidth: 44, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{settings.overlayScale}%</span>
                    <button className="btn small ghost" disabled={settings.overlayScale === 100} onClick={() => set('overlayScale', 100)} title="Back to the normal size">
                      Reset
                    </button>
                  </div>
                </div>
              )}
              <div className="row between" style={{ padding: '10px 0', alignItems: 'flex-start' }}>
                <div style={{ paddingRight: 16 }}>
                  <div style={{ fontWeight: 500 }}>Pause / resume shortcut</div>
                  <div className="muted small">
                    The way to pause in game: the game keeps the mouse to itself, so clicks often don't reach the overlay. Only active while a timer runs.
                    Click the button and press any key or combination.
                  </div>
                </div>
                <ShortcutInput
                  value={settings.timerHotkey}
                  defaultValue={DEFAULT_SETTINGS.timerHotkey}
                  onChange={(v) => set('timerHotkey', v)}
                  other={otherShortcuts(settings, 'timerHotkey')}
                />
              </div>
              <div className="row between" style={{ padding: '10px 0', alignItems: 'flex-start' }}>
                <div style={{ paddingRight: 16 }}>
                  <div style={{ fontWeight: 500 }}>Done shortcut</div>
                  <div className="muted small">Stops the stopwatch (or ends a timer early) and logs the time so far. Also works in game.</div>
                </div>
                <ShortcutInput
                  value={settings.timerFinishHotkey}
                  defaultValue={DEFAULT_SETTINGS.timerFinishHotkey}
                  onChange={(v) => set('timerFinishHotkey', v)}
                  other={otherShortcuts(settings, 'timerFinishHotkey')}
                />
              </div>
              {settings.timerOverlay && (
                <div className="row between" style={{ padding: '10px 0', alignItems: 'flex-start' }}>
                  <div style={{ paddingRight: 16 }}>
                    <div style={{ fontWeight: 500 }}>Close overlay shortcut</div>
                    <div className="muted small">Closes the timer on top of the game, like its ✕. The timer keeps going. Press it again to bring the overlay back.</div>
                  </div>
                  <ShortcutInput
                    value={settings.overlayHotkey}
                    defaultValue={DEFAULT_SETTINGS.overlayHotkey}
                    onChange={(v) => set('overlayHotkey', v)}
                    other={otherShortcuts(settings, 'overlayHotkey')}
                  />
                </div>
              )}
              <div className="row between" style={{ padding: '10px 0', alignItems: 'flex-start' }}>
                <div style={{ paddingRight: 16 }}>
                  <div style={{ fontWeight: 500 }}>Skip shortcut</div>
                  <div className="muted small">Skips the routine item you're on for now: the routine comes back to it at the end. Off by default.</div>
                </div>
                <ShortcutInput
                  value={settings.timerSkipHotkey}
                  defaultValue={DEFAULT_SETTINGS.timerSkipHotkey}
                  onChange={(v) => set('timerSkipHotkey', v)}
                  other={otherShortcuts(settings, 'timerSkipHotkey')}
                />
              </div>
              <Toggle
                title="Pause while you're out of Rocket League"
                desc={
                  awaySupported === false
                    ? 'Not available here: RL Journal NewPath can’t see which window is in front on this desktop.'
                    : 'A running timer or stopwatch pauses when you switch from Rocket League to another window, and goes on when you’re back in the game. Started here while the game is open, it waits until you’re in the game. Press Resume to run one outside the game.'
                }
                on={settings.timerPauseAway && awaySupported !== false}
                onChange={(v) => set('timerPauseAway', v)}
              />
              <Toggle title="Play a sound when a timer ends" on={settings.timerSound} onChange={(v) => set('timerSound', v)} />
            </div>
            <div className="section-title">
              <h2>
                <Gamepad2 size={15} /> Controller
              </h2>
            </div>
            <div className="card">
              <div className="muted small" style={{ marginBottom: 4 }}>
                Pause, finish and skip with your controller, also in game. Click a button below, then hold the buttons you want together and let go.
                Rocket League gets the same presses, so pick buttons you don't use in game, or a combo (e.g. the PS / touchpad button, or two stick clicks).
                {isLinux && ' The extra buttons of a GameSir Tarantula 8K (C1–C4, T1–T3, L4, R4, Share) work too.'}
              </div>
              {(
                [
                  ['pause', 'padPause', 'Pause / resume', 'Also answers yes when the overlay asks something.'],
                  ['finish', 'padFinish', 'Done', 'Stops the timer and logs the time so far. Also answers no on the overlay.'],
                  ['skip', 'padSkip', 'Skip', 'Skips the routine item you’re on for now.'],
                ] as const
              ).map(([action, key, title, desc]) => (
                <div key={action} className="row between" style={{ padding: '10px 0', alignItems: 'flex-start' }}>
                  <div style={{ paddingRight: 16 }}>
                    <div style={{ fontWeight: 500 }}>{title}</div>
                    <div className="muted small">{desc}</div>
                  </div>
                  <PadInput
                    action={action}
                    value={settings[key]}
                    onChange={(combo, style) => {
                      set(key, combo);
                      if (style) set('padStyle', style);
                    }}
                  />
                </div>
              ))}
            </div>
            <FreeplayOfferSettings />
          </>
        )}

        {tab === 'app' && (
          <>
            <div className="section-title">
              <h2>
                <MonitorCog size={15} /> Notifications & startup
              </h2>
            </div>
            <div className="card">
              <Toggle title="Desktop notifications" desc="Show a notification when a game is logged automatically." on={settings.systemNotifications} onChange={(v) => set('systemNotifications', v)} />
              <Toggle title="Keep running in the tray when closed" desc="Needed for automatic logging while the window is closed." on={settings.closeToTray} onChange={(v) => set('closeToTray', v)} />
              <Toggle
                title={isLinux ? 'Start when I log in' : 'Start with Windows'}
                desc="Starts minimized to the tray so games keep being logged."
                on={settings.startWithWindows}
                onChange={(v) => set('startWithWindows', v)}
              />
            </div>

            <div className="section-title">
              <h2>
                <RefreshCw size={15} /> Updates
              </h2>
            </div>
            <UpdatesCard version={version} />
          </>
        )}

        {tab === 'data' && (
          <>
            <div className="section-title">
              <h2>
                <Database size={15} /> Your data
              </h2>
            </div>
            <div className="card">
              <div className="muted small" style={{ marginBottom: 12 }}>
                Everything is stored locally on this computer{folder ? <> in <code>{folder}</code></> : null}. A daily backup is kept for 14 days.
                Installing an update or running the installer again never replaces your journal.
              </div>
              <div className="row wrap">
                <button className="btn" onClick={exportData}>
                  <Download size={15} /> Export backup
                </button>
                <button className="btn" onClick={importData}>
                  <Upload size={15} /> Import backup
                </button>
                <button className="btn" onClick={exportTexts} title="One text file per season (opens in Notepad): every day, then the season's totals">
                  <FileText size={15} /> Export seasons as text
                </button>
                <button className="btn ghost" onClick={() => window.rlj.openDataFolder()}>
                  <FolderOpen size={15} /> Open data folder
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="muted tiny" style={{ marginTop: 24, textAlign: 'center' }}>
        RL Journal NewPath {version} · Not affiliated with Psyonix or Epic Games.
      </div>
    </div>
  );
}
