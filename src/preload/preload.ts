import { contextBridge, ipcRenderer, webUtils } from 'electron';

const on = (channel: string) => (cb: (payload: any) => void) => {
  const listener = (_e: unknown, payload: any) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
};

const api = {
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (data: unknown) => ipcRenderer.invoke('data:save', data),
  dataFolder: () => ipcRenderer.invoke('data:folder'),
  openDataFolder: () => ipcRenderer.invoke('data:open-folder'),
  exportData: (json: string) => ipcRenderer.invoke('data:export', json),
  importData: () => ipcRenderer.invoke('data:import'),
  exportTexts: (files: { name: string; content: string }[]) =>
    ipcRenderer.invoke('export:texts', files) as Promise<{ dir: string; count: number } | null>,
  liveConfigure: (cfg: unknown) => ipcRenderer.invoke('live:configure', cfg),
  liveReady: () => ipcRenderer.invoke('live:ready'),
  onLiveStatus: on('live:status'),
  onLiveMatch: on('live:match'),
  onLivePlayers: on('live:players'),
  statsApiStatus: (dir?: string) => ipcRenderer.invoke('statsapi:status', dir),
  statsApiSetup: (dir?: string) => ipcRenderer.invoke('statsapi:setup', dir),
  statsApiChooseDir: () => ipcRenderer.invoke('statsapi:choose-dir'),
  statsApiReveal: (file: string) => ipcRenderer.invoke('statsapi:reveal', file),
  onStatsApiReenabled: on('statsapi:reenabled'),
  onStatsApiFound: on('statsapi:found'),
  notify: (n: { title: string; body: string }) => ipcRenderer.invoke('notify', n),
  applySettings: (s: unknown) => ipcRenderer.invoke('app:settings', s),
  version: () => ipcRenderer.invoke('app:version'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  platform: process.platform,
  updateStatus: () => ipcRenderer.invoke('update:get'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: on('update:status'),
  onBeforeUpdate: on('app:before-update'),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  timerGet: () => ipcRenderer.invoke('timer:get'),
  timerStart: (t: unknown) => ipcRenderer.invoke('timer:start', t),
  timerControl: (action: string) => ipcRenderer.invoke('timer:control', action),
  timerAdd: (minutes: number) => ipcRenderer.invoke('timer:add', minutes),
  overlayPress: (action: string) => ipcRenderer.invoke('overlay:press', action),
  hotkeyCheck: (accel: string) => ipcRenderer.invoke('hotkey:check', accel) as Promise<'ok' | 'taken' | 'invalid'>,
  hotkeySuspend: (on: boolean) => ipcRenderer.invoke('hotkey:suspend', on),
  padPress: (action: string) => ipcRenderer.send('pad:press', action),
  padSeen: (info: unknown) => ipcRenderer.send('pad:seen', info),
  awaySupported: () => ipcRenderer.invoke('away:supported') as Promise<boolean>,
  fetchSeasons: () => ipcRenderer.invoke('seasons:fetch'),
  iconGet: () => ipcRenderer.invoke('icon:get'),
  iconSet: (dataUrl: string) => ipcRenderer.invoke('icon:set', dataUrl),
  iconReset: () => ipcRenderer.invoke('icon:reset'),
  setTitleBar: (c: { color: string; symbolColor: string }) => ipcRenderer.invoke('app:titlebar', c),
  onOverlayFlash: on('overlay:flash'),
  onOverlaySkippable: on('overlay:skippable'),
  setOverlaySkippable: (on: boolean) => ipcRenderer.send('overlay:set-skippable', on),
  onRoutineSkip: on('routine:skip'),
  onTimerState: on('timer:state'),
  onTimerComplete: on('timer:complete'),
  onOverlayHint: on('overlay:hint'),
  setOverlayPrompt: (p: unknown) => ipcRenderer.invoke('overlay:set-prompt', p),
  pressOverlayPrompt: (yes: boolean) => ipcRenderer.invoke('overlay:prompt-press', yes),
  onOverlayPrompt: on('overlay:prompt'),
  onOverlayAnswer: on('overlay:answer'),
  mapsGet: () => ipcRenderer.invoke('maps:get'),
  mapsRefresh: () => ipcRenderer.invoke('maps:refresh'),
  mapsLoad: (id: string, source: string) => ipcRenderer.invoke('maps:load', id, source),
  mapsCancel: (source?: string) => ipcRenderer.invoke('maps:cancel', source),
  mapsRestore: (allowOutdated?: boolean) => ipcRenderer.invoke('maps:restore', allowOutdated),
  mapsImport: (files: string[], overwrite?: boolean) => ipcRenderer.invoke('maps:import', files, overwrite),
  mapsPickFiles: () => ipcRenderer.invoke('maps:pick-files'),
  mapsChooseDir: () => ipcRenderer.invoke('maps:choose-dir'),
  mapsPickImage: (id: string) => ipcRenderer.invoke('maps:pick-image', id),
  mapsSetImage: (id: string, file: string) => ipcRenderer.invoke('maps:set-image', id, file),
  mapsReveal: (id: string) => ipcRenderer.invoke('maps:reveal', id),
  mapsOpenDir: () => ipcRenderer.invoke('maps:open-dir'),
  mapsLegacy: () => ipcRenderer.invoke('maps:legacy'),
  onMapsState: on('maps:state'),
  pickerToggle: () => ipcRenderer.invoke('picker:toggle'),
  pickerHide: () => ipcRenderer.invoke('picker:hide'),
  onPickerShown: on('picker:shown'),
  onPickerKey: on('picker:key'),
  pickerDrag: (phase: 'start' | 'move' | 'end') => ipcRenderer.send('picker:drag', phase),
  /** Where a file dropped on the window is on disk. */
  pathForFile: (f: File) => webUtils.getPathForFile(f),
  onOverlayScale: on('overlay:scale'),
};

contextBridge.exposeInMainWorld('rlj', api);

export type RljApi = typeof api;
