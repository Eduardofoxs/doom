import { ControlSettings, DeviceInputMode, InputSnapshot, ResolutionMode } from '../types';
import { TouchControlsOverlay } from './touchControls';

const STORAGE_KEY = 'phobos_breach_settings_v1';

export class InputManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly touchOverlay: TouchControlsOverlay;

  private readonly keysDown = new Set<string>();
  private mode: DeviceInputMode;
  private pointerLocked = false;

  // Mouse & keyboard transient accumulators
  private mouseDeltaX = 0;
  private mouseFireHeld = false;
  private fireQueued = false;
  private interactQueued = false;
  private weaponCycleDelta = 0;
  private weaponSlotSelect: number | null = null;

  // Exponential smoothing for silky-smooth mobile camera touch rotation
  private smoothedTouchLookRad = 0;

  private settings: ControlSettings;
  private readonly modeListeners: ((mode: DeviceInputMode, locked: boolean) => void)[] = [];

  constructor(canvas: HTMLCanvasElement, uiContainer: HTMLElement) {
    this.canvas = canvas;
    this.settings = this.loadSettings();

    const isLikelyTouch =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches;

    this.mode = isLikelyTouch ? 'touch' : 'pc';

    this.touchOverlay = new TouchControlsOverlay(uiContainer, () => {
      this.setMode('touch');
    });
    this.touchOverlay.setVisible(this.mode === 'touch');

    this.bindDesktopEvents();
  }

  getMode(): DeviceInputMode {
    return this.mode;
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  getSettings(): ControlSettings {
    return { ...this.settings };
  }

  updateSettings(partial: Partial<ControlSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.saveSettings();
  }

  onModeChange(cb: (mode: DeviceInputMode, locked: boolean) => void): void {
    this.modeListeners.push(cb);
  }

  requestPointerLock(): void {
    if (this.mode === 'touch') return;
    if (document.pointerLockElement !== this.canvas) {
      this.canvas.requestPointerLock?.();
    }
  }

  /** Polls and resets per-frame deltas into an immutable InputSnapshot */
  poll(dt: number): InputSnapshot {
    // 1. Keyboard movement vector
    let kbForward = 0;
    let kbStrafe = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) kbForward += 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) kbForward -= 1;
    if (this.keysDown.has('KeyD')) kbStrafe += 1;
    if (this.keysDown.has('KeyA')) kbStrafe -= 1;

    // Normalize keyboard diagonal vector so diagonal movement isn't faster
    const kbMag = Math.hypot(kbForward, kbStrafe);
    if (kbMag > 1) {
      kbForward /= kbMag;
      kbStrafe /= kbMag;
    }

    // Keyboard arrow-key backup yaw rotation
    let kbTurnRad = 0;
    const arrowTurnSpeed = 2.45; // rad/s
    if (this.keysDown.has('ArrowRight')) kbTurnRad += arrowTurnSpeed * dt;
    if (this.keysDown.has('ArrowLeft')) kbTurnRad -= arrowTurnSpeed * dt;

    // 2. Mouse yaw rotation (Pointer Lock)
    const mouseRadPerPx = 0.0024 * this.settings.mouseSensitivity;
    const mouseTurnRad = this.mouseDeltaX * mouseRadPerPx;
    this.mouseDeltaX = 0;

    // 3. Touch controls snapshot
    const touch = this.touchOverlay.consumeState();
    const touchRadPerPx = 0.0052 * this.settings.touchSensitivity;
    const targetTouchRad = touch.lookDeltaPx * touchRadPerPx;

    // Frame-rate independent low-latency smoothing for touch camera drag
    const blend = Math.min(1, dt * 42);
    this.smoothedTouchLookRad += (targetTouchRad - this.smoothedTouchLookRad) * blend;
    if (Math.abs(this.smoothedTouchLookRad) < 0.00001) {
      this.smoothedTouchLookRad = 0;
    }

    // Combine movement vectors (clamped to unit circle)
    let moveForward = kbForward + touch.moveForward;
    let moveStrafe = kbStrafe + touch.moveStrafe;
    const totalMag = Math.hypot(moveForward, moveStrafe);
    if (totalMag > 1) {
      moveForward /= totalMag;
      moveStrafe /= totalMag;
    }

    const kbSprint = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');

    const snapshot: InputSnapshot = {
      moveForward,
      moveStrafe,
      lookDeltaX: mouseTurnRad + kbTurnRad + this.smoothedTouchLookRad,
      sprint: kbSprint || touch.sprint,
      fireHeld: this.mouseFireHeld || touch.fireHeld,
      fireJustPressed: this.fireQueued || touch.fireJustPressed,
      interactJustPressed: this.interactQueued || touch.interactJustPressed,
      weaponCycleDelta: this.weaponCycleDelta + (touch.weaponCycleJustPressed ? 1 : 0),
      weaponSlotSelect: this.weaponSlotSelect
    };

    // Clear edge-triggered flags
    this.fireQueued = false;
    this.interactQueued = false;
    this.weaponCycleDelta = 0;
    this.weaponSlotSelect = null;

    return snapshot;
  }

  private setMode(newMode: DeviceInputMode): void {
    if (this.mode === newMode) return;
    this.mode = newMode;
    this.touchOverlay.setVisible(newMode === 'touch');
    this.notifyListeners();
  }

  private notifyListeners(): void {
    for (const cb of this.modeListeners) {
      cb(this.mode, this.pointerLocked);
    }
  }

  private bindDesktopEvents(): void {
    // Clicking the canvas on PC locks pointer
    this.canvas.addEventListener('mousedown', (e) => {
      if (this.mode === 'touch') return;
      if (!this.pointerLocked) {
        this.requestPointerLock();
        return;
      }
      if (e.button === 0) {
        this.mouseFireHeld = true;
        this.fireQueued = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.mouseFireHeld = false;
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.pointerLocked && this.mode === 'touch') {
        // Hybrid touchscreen laptop switched to mouse/keyboard pointer lock
        this.setMode('pc');
      }
      if (!this.pointerLocked) {
        this.mouseFireHeld = false;
      }
      this.notifyListeners();
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      // Guard against rare browser pointer-lock spike anomalies
      if (Math.abs(e.movementX) < 350) {
        this.mouseDeltaX += e.movementX;
      }
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.pointerLocked) return;
        e.preventDefault();
        if (e.deltaY > 0) this.weaponCycleDelta += 1;
        else if (e.deltaY < 0) this.weaponCycleDelta -= 1;
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      // Prevent browser scrolling on Space / Arrows
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }

      if (!e.repeat) {
        if (e.code === 'KeyE' || e.code === 'Space') {
          this.interactQueued = true;
        } else if (e.code === 'KeyQ') {
          this.weaponCycleDelta += 1;
        } else if (e.code === 'Digit1') {
          this.weaponSlotSelect = 1;
        } else if (e.code === 'Digit2') {
          this.weaponSlotSelect = 2;
        } else if (e.code === 'Digit3') {
          this.weaponSlotSelect = 3;
        } else if (e.code === 'Digit4') {
          this.weaponSlotSelect = 4;
        }
      }

      this.keysDown.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.mouseFireHeld = false;
    });
  }

  private loadSettings(): ControlSettings {
    const defaults: ControlSettings = {
      mouseSensitivity: 1.0,
      touchSensitivity: 1.0,
      resolutionScaleMode: 'auto'
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<ControlSettings>;
      const validModes: ResolutionMode[] = ['auto', 'high', 'retro', 'performance'];
      return {
        mouseSensitivity:
          typeof parsed.mouseSensitivity === 'number'
            ? Math.max(0.2, Math.min(3.0, parsed.mouseSensitivity))
            : defaults.mouseSensitivity,
        touchSensitivity:
          typeof parsed.touchSensitivity === 'number'
            ? Math.max(0.2, Math.min(3.0, parsed.touchSensitivity))
            : defaults.touchSensitivity,
        resolutionScaleMode:
          parsed.resolutionScaleMode && validModes.includes(parsed.resolutionScaleMode)
            ? parsed.resolutionScaleMode
            : defaults.resolutionScaleMode
      };
    } catch {
      return defaults;
    }
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }
}
