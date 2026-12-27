// Pauses the timer while you're out of Rocket League (another window is in front) and starts it again
// when you're back. Only a switch away from the game pauses here. A timer started while the game is open in the
// background waits for it (TimerService.waitForGame); one resumed by hand while you're elsewhere, or started
// without the game, keeps running until you've been in the game and leave it.

export type Where = 'game' | 'away';

export interface AwayTimer {
  running: boolean;
  /** Has a clock (not an amount, not a finished countdown). */
  pausable: boolean;
  pausedByAway: boolean;
  startedAt: number | null;
}

export type AwayAction = { do: 'pause'; at: number } | { do: 'resume' } | null;

/** How long the game must be out of focus before the timer pauses (a notification or a quick look don't count). */
export const AWAY_GRACE_MS = 1500;

export class AwayPauser {
  private where: Where | null = null;
  private awaySince: number | null = null;

  reset() {
    this.where = null;
    this.awaySince = null;
  }

  /** `sample`: where the user is now (null = can't tell). The pause starts from when they left. */
  tick(sample: Where | null, t: AwayTimer | null, now: number): AwayAction {
    if (sample === null) return null;
    if (sample === 'game') {
      this.where = 'game';
      this.awaySince = null;
      return t?.pausedByAway && !t.running ? { do: 'resume' } : null;
    }
    if (this.where !== 'game') {
      this.where = 'away';
      return null;
    }
    if (this.awaySince === null) this.awaySince = now;
    if (now - this.awaySince < AWAY_GRACE_MS) return null;
    const left = this.awaySince;
    this.where = 'away';
    this.awaySince = null;
    if (!t?.running || !t.pausable) return null;
    return { do: 'pause', at: Math.max(left, t.startedAt ?? left) };
  }
}
