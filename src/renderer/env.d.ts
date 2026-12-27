import type { LiveMatchResult, LiveStatus, LocalPlayer, MainSettings, RlSeasonInfo, StatsApiSetupResult, UpdateStatus } from '../shared/model';
import type { LegacyLoaderSettings, MapJob, MapLoadSource, MapsState, PickerKey } from '../shared/maps';
import type { OverlayPrompt } from '../shared/prompt';
import type { PadAction, PadExtraInfo, PadStyle } from '../shared/pad';
import type { LbBoard, LbFound, LbPlayer, LbStatus, LbSummary } from '../shared/leaderboard';
import type { TimerAction, TimerCompletion, TimerStart, TimerState } from '../shared/timer';

export interface StatsApiStatus {
  found: boolean;
  installDir?: string;
  file?: string | null;
  enabled?: boolean;
  webPort?: number;
  packetSendRate?: number;
}

declare global {
  interface Window {
    rlj: {
      loadData(): Promise<unknown | null>;
      saveData(data: unknown): Promise<void>;
      dataFolder(): Promise<string>;
      openDataFolder(): Promise<void>;
      exportData(json: string): Promise<boolean>;
      /** Seasons as text files: one file → save dialog, several → choose a folder. Null when cancelled. */
      exportTexts(files: { name: string; content: string }[]): Promise<{ dir: string; count: number } | null>;
      importData(): Promise<unknown | null>;
      liveConfigure(cfg: { enabled: boolean; port: number }): Promise<LiveStatus>;
      liveReady(): Promise<LiveStatus>;
      onLiveStatus(cb: (s: LiveStatus) => void): () => void;
      onLiveMatch(cb: (m: LiveMatchResult) => void): () => void;
      onLivePlayers(cb: (p: LocalPlayer[]) => void): () => void;
      statsApiStatus(dir?: string): Promise<StatsApiStatus>;
      statsApiSetup(dir?: string): Promise<StatsApiSetupResult & { webPort?: number }>;
      /** Null when cancelled; dir is null when the picked folder isn't (near) a Rocket League install. */
      statsApiChooseDir(): Promise<{ picked: string; dir: string | null } | null>;
      onStatsApiReenabled(cb: (p: { rlRunning: boolean }) => void): () => void;
      onStatsApiFound(cb: (p: { installDir: string; webPort?: number }) => void): () => void;
      statsApiReveal(file: string): Promise<void>;
      notify(n: { title: string; body: string; timer?: boolean }): Promise<void>;
      applySettings(s: MainSettings): Promise<void>;
      version(): Promise<string>;
      appInfo(): Promise<{ version: string; platform: string }>;
      platform: string;
      updateStatus(): Promise<UpdateStatus>;
      checkForUpdates(): Promise<UpdateStatus>;
      installUpdate(): Promise<void>;
      onUpdateStatus(cb: (s: UpdateStatus) => void): () => void;
      onBeforeUpdate(cb: () => void): () => void;
      openExternal(url: string): Promise<void>;
      timerGet(): Promise<TimerState | null>;
      timerStart(t: TimerStart): Promise<TimerState>;
      timerControl(action: TimerAction): Promise<TimerState | null>;
      timerAdd(minutes: number): Promise<TimerState | null>;
      onTimerState(cb: (t: TimerState | null) => void): () => void;
      onTimerComplete(cb: (c: TimerCompletion) => void): () => void;
      onOverlayHint(cb: (hint: string) => void): () => void;
      onOverlayScale(cb: (scale: number) => void): () => void;
      overlayPress(action: TimerAction | 'skip'): Promise<TimerState | null>;
      /** Close the overlay (true) or bring it back (false); returns whether it's closed now. */
      overlayClose(closed?: boolean): Promise<boolean>;
      onOverlayClosed(cb: (closed: boolean) => void): () => void;
      hotkeyCheck(accel: string): Promise<'ok' | 'taken' | 'invalid'>;
      hotkeySuspend(on: boolean): Promise<void>;
      padPress(action: PadAction): void;
      padSeen(info: { style: PadStyle; mapping: string; name: string }): void;
      /** Linux: read the buttons the window can't see (or stop); what's held comes through onPadExtra. */
      padExtra(on: boolean): void;
      onPadExtra(cb: (info: PadExtraInfo) => void): () => void;
      awaySupported(): Promise<boolean>;
      fetchSeasons(): Promise<RlSeasonInfo[] | null>;
      /** The custom app icon as a data URL, or null for the built-in icon. */
      iconGet(): Promise<string | null>;
      iconSet(dataUrl: string): Promise<string | null>;
      iconReset(): Promise<null>;
      setTitleBar(c: { color: string; symbolColor: string }): Promise<void>;
      /** The shared leaderboard (1.43); null while the app has none. */
      leaderboardGet(): Promise<LbStatus | null>;
      leaderboardJoin(name: string): Promise<LbStatus | null>;
      leaderboardCancel(): Promise<void>;
      leaderboardPlayer(name: string): Promise<LbPlayer | { error: string }>;
      leaderboardRecognize(accounts: string[]): Promise<LbFound[] | null>;
      leaderboardShare(on: boolean): Promise<LbStatus | null>;
      leaderboardUpdate(summary: LbSummary): Promise<void>;
      leaderboardBoard(scope: 'season' | 'all'): Promise<LbBoard>;
      leaderboardSignOut(): Promise<LbStatus | null>;
      leaderboardLeave(): Promise<LbStatus | null>;
      onLeaderboardStatus(cb: (s: LbStatus) => void): () => void;
      onOverlayFlash(cb: (action: TimerAction | 'skip') => void): () => void;
      onOverlaySkippable(cb: (on: boolean) => void): () => void;
      setOverlaySkippable(on: boolean): void;
      onRoutineSkip(cb: () => void): () => void;
      onRoutineMore(cb: () => void): () => void;
      /** What the overlay shows below the timer (null = nothing). */
      setOverlayPrompt(p: OverlayPrompt | null): Promise<void>;
      pressOverlayPrompt(yes: boolean): Promise<void>;
      onOverlayPrompt(cb: (p: OverlayPrompt | null) => void): () => void;
      onOverlayAnswer(cb: (a: { id: string; yes: boolean }) => void): () => void;
      mapsGet(): Promise<MapsState>;
      mapsRefresh(): Promise<MapsState>;
      mapsLoad(id: string, source: MapLoadSource): Promise<MapJob>;
      mapsCancel(source?: MapLoadSource): Promise<void>;
      mapsRestore(allowOutdated?: boolean): Promise<{ ok: boolean; code?: string; message?: string }>;
      mapsImport(files: string[], overwrite?: boolean): Promise<{ added: string[]; conflicts: { source: string; name: string }[]; skipped: string[] }>;
      mapsPickFiles(): Promise<string[]>;
      mapsChooseDir(): Promise<string | null>;
      mapsPickImage(id: string): Promise<{ map: string; image: string } | null>;
      mapsSetImage(id: string, file: string): Promise<{ map: string; image: string } | null>;
      mapsReveal(id: string): Promise<void>;
      mapsOpenDir(): Promise<void>;
      /** Settings of the separate RL Map Loader app, if it was used here. */
      mapsLegacy(): Promise<LegacyLoaderSettings | null>;
      onMapsState(cb: (s: MapsState) => void): () => void;
      pickerToggle(): Promise<void>;
      pickerHide(): Promise<void>;
      onPickerShown(cb: (info: { keepGameFocus: boolean } | null) => void): () => void;
      onPickerKey(cb: (key: PickerKey) => void): () => void;
      pickerDrag(phase: 'start' | 'move' | 'end'): void;
      pathForFile(f: File): string;
    };
  }
}

export {};
