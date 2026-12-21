// What the in-game overlay shows below the timer: a question (track this Free Play? load this map?) or what's
// happening with a training's map. The app window decides what to show; the main process draws it.

export interface OverlayPrompt {
  id: string;
  kind: 'freeplay' | 'map-ask' | 'map' | 'go';
  title: string;
  body?: string;
  /** Icon and color: a question, working on it, waiting for the player, all good, a problem. */
  tone: 'ask' | 'busy' | 'wait' | 'ok' | 'error';
  /** 0–1: shows a progress bar. */
  progress?: number;
  /** Label of the yes button; without it the prompt is only a message. */
  accept?: string;
  /** Shown under a question: what the shortcuts do, e.g. "Ctrl + Alt + P: track it". */
  hint?: string;
}
