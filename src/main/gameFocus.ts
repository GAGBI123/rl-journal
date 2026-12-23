// Tells whether Rocket League is the window in front, so the timer can pause while the user is in another
// window (1.29). Windows only: a small hidden PowerShell loop asks Windows which window is active (it never
// touches the game itself) and prints a line whenever the answer changes. It only runs while a timer exists.
import { spawn, type ChildProcess } from 'node:child_process';
import type { GameFocus } from '../shared/timer';
import { log } from './log';

/** The loop: checks twice a second; looks for the game (and for this app, to stop with it) every 4 seconds. */
export function focusScript(appPid: number, game = 'RocketLeague') {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `Add-Type -Namespace Rlj -Name Fg -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);'`,
    "if (-not ('Rlj.Fg' -as [type])) { exit 1 }",
    "$last = ''; $n = 0; $none = 0; $ids = @()",
    [
      'while ($true) {',
      `if ($n % 8 -eq 0) { if (-not (Get-Process -Id ${appPid})) { exit 0 }; $ids = @(Get-Process -Name '${game}' | ForEach-Object { $_.Id }) }`,
      '$n++; $p = [uint32]0; $h = [Rlj.Fg]::GetForegroundWindow()',
      // No active window: normal for a moment while switching; longer means the PC is locked.
      '; if ($h -eq [IntPtr]::Zero) { $none++ } else { $none = 0; [void][Rlj.Fg]::GetWindowThreadProcessId($h, [ref]$p) }',
      "; if ($none -eq 0 -or $none -ge 4) { $s = if ($ids.Count -eq 0) { 'closed' } elseif ($ids -contains [int]$p) { 'front' } else { 'away' }",
      '; if ($s -ne $last) { $last = $s; [Console]::Out.WriteLine($s); [Console]::Out.Flush() } }',
      '; Start-Sleep -Milliseconds 500 }',
    ].join(' '),
  ].join('; ');
}

export class GameFocusWatcher {
  private child: ChildProcess | null = null;
  private wanted = false;
  private retry: NodeJS.Timeout | null = null;
  private failures = 0;

  /** null = not known (not watching). */
  constructor(private onFocus: (f: GameFocus | null) => void) {}

  /** Start or stop watching. Safe to call on every change. */
  set(wanted: boolean) {
    if (process.platform !== 'win32' || wanted === this.wanted) return;
    this.wanted = wanted;
    if (wanted) {
      this.failures = 0;
      this.start();
    } else this.stop();
  }

  private start() {
    let child: ChildProcess;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', focusScript(process.pid)], {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch (err) {
      log('game focus watcher failed', String(err));
      return;
    }
    this.child = child;
    let buf = '';
    child.stdout?.on('data', (d) => {
      if (this.child !== child) return;
      const lines = (buf + String(d)).split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const l of lines) {
        const f = l.trim();
        if (f === 'front' || f === 'away' || f === 'closed') {
          log('Rocket League window', f);
          this.onFocus(f);
        }
      }
    });
    const gone = (why: unknown) => {
      if (this.child !== child) return;
      this.child = null;
      log('game focus watcher stopped', String(why));
      this.onFocus(null);
      // Try again a few times; without it the timer simply doesn't pause by itself.
      if (this.wanted && ++this.failures <= 3) this.retry = setTimeout(() => this.start(), 10_000);
    };
    child.on('error', gone);
    child.on('exit', gone);
  }

  private stop() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const child = this.child;
    this.child = null;
    child?.kill();
    this.onFocus(null);
  }
}
