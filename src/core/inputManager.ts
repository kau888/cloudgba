import { GBA_BUTTONS, type GbaButton, type KeyBindings } from '../types';

export interface InputCallbacks {
  onButtonChange: (button: GbaButton, pressed: boolean) => void;
  onFastForwardHold?: (active: boolean) => void;
  onGamepadChange?: (names: string[]) => void;
}

const STANDARD_GAMEPAD_BUTTON_MAP: Array<[number, GbaButton]> = [
  [0, 'B'], // Bottom face button (Xbox A / Switch B -> GBA B ergonomically or configurable)
  [1, 'A'], // Right face button
  [2, 'B'], // Left face button
  [3, 'A'], // Top face button
  [4, 'L'],
  [5, 'R'],
  [8, 'Select'],
  [9, 'Start'],
  [12, 'Up'],
  [13, 'Down'],
  [14, 'Left'],
  [15, 'Right'],
];

const AXIS_DEADZONE = 0.35;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

/**
 * Unified keyboard + Web Gamepad API input manager.
 * Ignores key presses when the user is typing in modals/inputs.
 */
export class InputManager {
  private bindings: KeyBindings;
  private callbacks: InputCallbacks;
  private enabled = false;
  private keyboardState = new Set<GbaButton>();
  private gamepadState = new Set<GbaButton>();
  private touchState = new Set<GbaButton>();
  private combinedState = new Set<GbaButton>();
  private ffHeld = false;
  private rafId: number | null = null;
  private lastGamepadSummary = '';

  constructor(bindings: KeyBindings, callbacks: InputCallbacks) {
    this.bindings = { ...bindings };
    this.callbacks = callbacks;
  }

  setBindings(bindings: KeyBindings): void {
    this.bindings = { ...bindings };
  }

  start(): void {
    if (this.enabled) return;
    this.enabled = true;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('gamepadconnected', this.refreshGamepadList);
    window.addEventListener('gamepaddisconnected', this.refreshGamepadList);
    this.refreshGamepadList();
    this.pollGamepads();
  }

  stop(): void {
    if (!this.enabled) return;
    this.enabled = false;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('gamepadconnected', this.refreshGamepadList);
    window.removeEventListener('gamepaddisconnected', this.refreshGamepadList);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearAll();
  }

  setTouchButton(button: GbaButton, pressed: boolean): void {
    if (pressed) {
      this.touchState.add(button);
    } else {
      this.touchState.delete(button);
    }
    this.syncCombinedState();
  }

  setTouchDpad(directions: GbaButton[]): void {
    const dpadDirs: GbaButton[] = ['Up', 'Down', 'Left', 'Right'];
    for (const dir of dpadDirs) {
      this.touchState.delete(dir);
    }
    for (const dir of directions) {
      if (dpadDirs.includes(dir)) {
        this.touchState.add(dir);
      }
    }
    this.syncCombinedState();
  }

  clearAll(): void {
    this.keyboardState.clear();
    this.gamepadState.clear();
    this.touchState.clear();
    if (this.ffHeld) {
      this.ffHeld = false;
      this.callbacks.onFastForwardHold?.(false);
    }
    this.syncCombinedState();
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target)) return;
    if (e.code === this.bindings.FastForward) {
      e.preventDefault();
      if (!this.ffHeld) {
        this.ffHeld = true;
        this.callbacks.onFastForwardHold?.(true);
      }
      return;
    }

    for (const btn of GBA_BUTTONS) {
      if (this.bindings[btn] === e.code) {
        e.preventDefault();
        if (!this.keyboardState.has(btn)) {
          this.keyboardState.add(btn);
          this.syncCombinedState();
        }
        return;
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === this.bindings.FastForward) {
      if (this.ffHeld) {
        this.ffHeld = false;
        this.callbacks.onFastForwardHold?.(false);
      }
      return;
    }

    for (const btn of GBA_BUTTONS) {
      if (this.bindings[btn] === e.code) {
        if (this.keyboardState.has(btn)) {
          this.keyboardState.delete(btn);
          this.syncCombinedState();
        }
        return;
      }
    }
  };

  private handleBlur = (): void => {
    this.keyboardState.clear();
    if (this.ffHeld) {
      this.ffHeld = false;
      this.callbacks.onFastForwardHold?.(false);
    }
    this.syncCombinedState();
  };

  private refreshGamepadList = (): void => {
    if (!navigator.getGamepads) return;
    const pads = Array.from(navigator.getGamepads()).filter((p): p is Gamepad => p !== null);
    const names = pads.map((p) => p.id);
    const summary = names.join('|');
    if (summary !== this.lastGamepadSummary) {
      this.lastGamepadSummary = summary;
      this.callbacks.onGamepadChange?.(names);
    }
  };

  private pollGamepads = (): void => {
    if (!this.enabled) return;

    if (navigator.getGamepads) {
      const nextPad = new Set<GbaButton>();
      const pads = navigator.getGamepads();
      const connectedNames: string[] = [];

      for (const pad of pads) {
        if (!pad) continue;
        connectedNames.push(pad.id);

        for (const [idx, gbaBtn] of STANDARD_GAMEPAD_BUTTON_MAP) {
          if (pad.buttons[idx]?.pressed) {
            nextPad.add(gbaBtn);
          }
        }

        const ax = pad.axes[0] ?? 0;
        const ay = pad.axes[1] ?? 0;
        if (ax < -AXIS_DEADZONE) nextPad.add('Left');
        if (ax > AXIS_DEADZONE) nextPad.add('Right');
        if (ay < -AXIS_DEADZONE) nextPad.add('Up');
        if (ay > AXIS_DEADZONE) nextPad.add('Down');
      }

      const summary = connectedNames.join('|');
      if (summary !== this.lastGamepadSummary) {
        this.lastGamepadSummary = summary;
        this.callbacks.onGamepadChange?.(connectedNames);
      }

      this.gamepadState = nextPad;
      this.syncCombinedState();
    }

    this.rafId = requestAnimationFrame(this.pollGamepads);
  };

  private syncCombinedState(): void {
    for (const btn of GBA_BUTTONS) {
      const active =
        this.keyboardState.has(btn) ||
        this.gamepadState.has(btn) ||
        this.touchState.has(btn);
      const wasActive = this.combinedState.has(btn);
      if (active !== wasActive) {
        if (active) {
          this.combinedState.add(btn);
        } else {
          this.combinedState.delete(btn);
        }
        this.callbacks.onButtonChange(btn, active);
      }
    }
  }
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return code.slice(5) + ' Arrow';
  if (code === 'ShiftRight') return 'Right Shift';
  if (code === 'ShiftLeft') return 'Left Shift';
  if (code === 'Space') return 'Space';
  return code;
}
