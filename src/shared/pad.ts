// Controller shortcuts. A shortcut is a set of buttons held together, by their index in the browser's
// standard gamepad layout (0 = A / Cross, 1 = B / Circle, ... 12-15 = D-pad, 16 = Xbox / PS). The app
// window reads the controllers (also in the background) and tells the main process what was pressed.

export type PadAction = 'pause' | 'finish' | 'skip';
export type PadStyle = 'playstation' | 'xbox' | 'other';
export const PAD_ACTIONS: PadAction[] = ['pause', 'finish', 'skip'];

const PLAYSTATION = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'PS', 'Touchpad'];
const XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Xbox', 'Share'];

/**
 * Buttons that Linux doesn't pass on as gamepad buttons, read from the controller itself (main/padExtra.ts):
 * the GameSir Tarantula 8K's own. Numbered from 40, above any button the browser reports.
 */
export const PAD_EXTRA = { L4: 40, R4: 41, C1: 42, C2: 43, C3: 44, C4: 45, T1: 46, T2: 47, T3: 48, M: 49, Share: 50 } as const;
const EXTRA_NAMES = new Map<number, string>(Object.entries(PAD_EXTRA).map(([name, index]) => [index, name]));
export const isExtraButton = (index: number) => EXTRA_NAMES.has(index);

/**
 * off: not being read · none: no such controller · open: being read · denied: found, but this user may not read it ·
 * other-mode: found, but it only reports these buttons in PC mode
 */
export type PadExtraState = 'off' | 'none' | 'open' | 'denied' | 'other-mode';
export interface PadExtraInfo {
  state: PadExtraState;
  held: number[];
}
/** Lets the person at the computer read GameSir controllers (Linux). Works in bash, zsh and fish. */
export const PAD_RULE_COMMAND =
  `echo 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="3537", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-rl-journal-gamesir.rules && sudo udevadm control --reload-rules && sudo udevadm trigger`;

/** Which button names a controller uses, from its name ("DualSense Wireless Controller (... Vendor: 054c ...)"). */
export function padStyle(id: string, mapping?: string): PadStyle {
  if (/054c|dualsense|dualshock|playstation|wireless controller/i.test(id)) return 'playstation';
  if (mapping === 'standard' || /xbox|xinput|x-box|045e/i.test(id)) return 'xbox';
  return 'other';
}

export function buttonLabel(index: number, style: PadStyle) {
  const names = style === 'playstation' ? PLAYSTATION : style === 'xbox' ? XBOX : [];
  return EXTRA_NAMES.get(index) ?? names[index] ?? `Button ${index + 1}`;
}

/** "PS + D-pad up" */
export function padComboLabel(buttons: readonly number[], style: PadStyle) {
  return buttons.map((b) => buttonLabel(b, style)).join(' + ');
}

/** A saved combo, cleaned up: whole button numbers, each once, in order, at most 4. */
export function cleanCombo(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out = [...new Set(v.filter((b): b is number => Number.isInteger(b) && b >= 0 && b < 64))].sort((a, b) => a - b);
  return out.length <= 4 ? out : [];
}

const sameCombo = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const inside = (small: readonly number[], big: readonly number[]) => small.length < big.length && small.every((b) => big.includes(b));

export type PadCombos = Partial<Record<PadAction, readonly number[]>>;

/**
 * Turns the buttons held on each frame into shortcut presses: a shortcut fires once when all its buttons
 * are down (held longer, it doesn't repeat). A shortcut whose buttons are part of a bigger one (PS, and
 * PS + Cross) fires when it's let go instead, unless the bigger one was pressed meanwhile.
 */
export class PadChords {
  private combos: PadCombos = {};
  private key = '';
  private down = new Set<PadAction>();
  /** Small shortcuts waiting for their release (cancelled when a bigger one fires). */
  private waiting = new Set<PadAction>();

  setCombos(combos: PadCombos) {
    const key = JSON.stringify(PAD_ACTIONS.map((a) => combos[a] ?? []));
    if (key === this.key) return;
    this.key = key;
    this.combos = combos;
    this.reset();
  }

  reset() {
    this.down.clear();
    this.waiting.clear();
  }

  frame(pressed: ReadonlySet<number>): PadAction[] {
    const fired: PadAction[] = [];
    const complete = new Set(PAD_ACTIONS.filter((a) => (this.combos[a]?.length ?? 0) > 0 && this.combos[a]!.every((b) => pressed.has(b))));
    for (const a of PAD_ACTIONS) {
      const was = this.down.has(a);
      const is = complete.has(a);
      if (is && !was) {
        if (this.hasBigger(a)) this.waiting.add(a);
        else {
          fired.push(a);
          // A bigger shortcut fired: the smaller ones inside it don't.
          for (const w of [...this.waiting]) if (inside(this.combos[w]!, this.combos[a]!)) this.waiting.delete(w);
        }
      }
      if (!is && was && this.waiting.delete(a)) fired.push(a);
    }
    this.down = complete;
    return fired;
  }

  private hasBigger(a: PadAction) {
    const c = this.combos[a]!;
    return PAD_ACTIONS.some((o) => o !== a && (this.combos[o]?.length ?? 0) > 0 && inside(c, this.combos[o]!));
  }
}

/** Which other shortcut already uses exactly these buttons. */
export function comboTakenBy(combo: readonly number[], combos: PadCombos, self: PadAction): PadAction | null {
  if (!combo.length) return null;
  return PAD_ACTIONS.find((a) => a !== self && combos[a]?.length && sameCombo(combos[a]!, combo)) ?? null;
}

/**
 * Records a shortcut: everything held together until all buttons are let go. Buttons already held when
 * recording starts are ignored until they're released.
 */
export class PadRecorder {
  private phase: 'release' | 'idle' | 'collect' = 'idle';
  private got = new Set<number>();
  private started = false;

  frame(pressed: ReadonlySet<number>): number[] | null {
    if (!this.started) {
      this.started = true;
      if (pressed.size) this.phase = 'release';
    }
    if (this.phase === 'release') {
      if (!pressed.size) this.phase = 'idle';
      return null;
    }
    if (pressed.size) {
      this.phase = 'collect';
      for (const b of pressed) this.got.add(b);
      return null;
    }
    if (this.phase !== 'collect') return null;
    const combo = [...this.got].sort((a, b) => a - b).slice(0, 4);
    this.got.clear();
    this.phase = 'idle';
    return combo;
  }
}

/** The buttons held right now on any controller (triggers count from halfway down). */
export function heldButtons(pads: ReadonlyArray<{ buttons: ReadonlyArray<{ pressed: boolean; value: number }> } | null>): Set<number> {
  const held = new Set<number>();
  for (const p of pads) {
    if (!p) continue;
    p.buttons.forEach((b, i) => {
      if (i === 6 || i === 7 ? b.value > 0.5 : b.pressed) held.add(i);
    });
  }
  return held;
}
