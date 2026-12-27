import { create } from 'zustand';
import type { AppData, LiveStatus, LocalPlayer, UpdateStatus } from '../shared/model';
import { EMPTY_MAPS, type MapsState } from '../shared/maps';
import type { OverlayPrompt } from '../shared/prompt';
import type { LbStatus } from '../shared/leaderboard';
import type { TimerState } from '../shared/timer';
import { createDefaultData, normalizeData } from './lib/journal';
import { setTimeFormat, uid } from './lib/format';
import { setRankStyle, wantedRankStyle } from './lib/rankStyle';
import type { PlayerTitle } from './lib/titles';

/** Tabs of the Settings page. */
export type SettingsTab = 'appearance' | 'sections' | 'games' | 'timer' | 'app' | 'data';

export type View =
  | { name: 'home' }
  | { name: 'season'; seasonId: string }
  | { name: 'day'; seasonId: string; dayId: string }
  | { name: 'stats'; seasonId?: string }
  | { name: 'routines' }
  | { name: 'maps' }
  | { name: 'profile' }
  | { name: 'ranks' }
  | { name: 'friends' }
  | { name: 'leaderboard' }
  | { name: 'player'; player: string }
  | { name: 'accounts' }
  | { name: 'settings'; tab?: SettingsTab }
  | { name: 'about' };

export interface Toast {
  id: string;
  title: string;
  body?: string;
  kind: 'success' | 'info' | 'error';
  view?: View;
}

interface State {
  loaded: boolean;
  data: AppData;
  view: View;
  history: View[];
  liveStatus: LiveStatus;
  livePlayers: LocalPlayer[];
  update: UpdateStatus;
  timer: TimerState | null;
  /** 1.48: the user closed the in-game overlay for now. */
  overlayClosed: boolean;
  /** The map loader (kept by the main process). */
  maps: MapsState;
  /** What the overlay (and the top bar) shows below the timer: a question, or a map being loaded. */
  prompt: OverlayPrompt | null;
  /** 1.43: the shared leaderboard's sign-in and sending. */
  leaderboard: LbStatus;
  toasts: Toast[];
  /** 1.19: the rank the "Congratulations!" screen shows, or null when it's closed. */
  rankUp: number | null;
  /** 1.23.1: that rank was won with one big day (the screen starts with "Hard work pays off!"). */
  rankUpBigDay: boolean;
  /** 1.27: new ranked reward titles waiting for their "New item" screen, first one showing. */
  titleQueue: PlayerTitle[];
  /** The custom app icon (data URL), or null for the built-in one. */
  appIcon: string | null;
  navigate: (v: View, opts?: { replace?: boolean }) => void;
  back: () => void;
  mutate: (fn: (draft: AppData) => void) => void;
  replaceData: (data: AppData) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
  showRankUp: (level: number, bigDay?: boolean) => void;
  closeRankUp: () => void;
  /** 1.27: show the "New item" screen for these titles (after any already waiting). */
  showTitles: (titles: PlayerTitle[]) => void;
  /** Close the screen for the title showing (`all`: for every title waiting). */
  closeTitle: (all?: boolean) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSave(data: AppData) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    window.rlj?.saveData(data);
  }, 250);
}

export function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    window.rlj?.saveData(useStore.getState().data);
  }
}

export const useStore = create<State>((set, get) => ({
  loaded: false,
  data: createDefaultData(),
  view: { name: 'home' },
  history: [],
  liveStatus: { state: 'disabled' },
  livePlayers: [],
  update: { state: 'idle' },
  timer: null,
  overlayClosed: false,
  maps: EMPTY_MAPS,
  prompt: null,
  leaderboard: { state: 'out' },
  toasts: [],
  rankUp: null,
  rankUpBigDay: false,
  titleQueue: [],
  appIcon: null,
  navigate: (v, opts) =>
    set((s) => ({
      view: v,
      history: opts?.replace ? s.history : [...s.history.slice(-30), s.view],
    })),
  back: () =>
    set((s) => {
      const prev = s.history[s.history.length - 1];
      return prev ? { view: prev, history: s.history.slice(0, -1) } : { view: { name: 'home' } };
    }),
  mutate: (fn) => {
    const draft = structuredClone(get().data);
    fn(draft);
    set({ data: draft });
    scheduleSave(draft);
  },
  replaceData: (data) => {
    set({ data, view: { name: 'home' }, history: [] });
    scheduleSave(data);
  },
  toast: (t) => {
    const id = uid();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    setTimeout(() => get().dismissToast(id), t.kind === 'error' ? 9000 : 6000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  showRankUp: (level, bigDay = false) => set({ rankUp: level, rankUpBigDay: bigDay }),
  closeRankUp: () => set({ rankUp: null, rankUpBigDay: false }),
  showTitles: (titles) => set((s) => ({ titleQueue: [...s.titleQueue, ...titles.filter((t) => !s.titleQueue.some((q) => q.id === t.id))] })),
  closeTitle: (all = false) => set((s) => ({ titleQueue: all ? [] : s.titleQueue.slice(1) })),
}));

// Durations everywhere follow Settings → Appearance → Times. Runs before React re-renders.
useStore.subscribe((s, prev) => {
  if (s.data.settings.timeFormat !== prev.data.settings.timeFormat) setTimeFormat(s.data.settings.timeFormat);
  // 1.40: the ranks' names, colours and emblems (the journal's own or Rocket League's).
  setRankStyle(wantedRankStyle(s.data));
});

export async function loadInitialData() {
  const raw = await window.rlj.loadData();
  const data = raw ? normalizeData(raw) : createDefaultData();
  useStore.setState({ data, loaded: true });
  window.rlj
    .iconGet?.()
    .then((appIcon) => useStore.setState({ appIcon }))
    .catch(() => undefined);
}

window.addEventListener('beforeunload', flushSave);
