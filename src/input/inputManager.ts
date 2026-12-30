import {
  ControlSettings,
  DeviceInputMode,
  FlashlightShadowMode,
  GraphicsPreset,
  InputSnapshot,
  MaterialLightQuality,
  ParticleDensityMode,
  PixelRatioScaleMode,
  ResolutionMode
} from '../types';
import { TouchControlsOverlay } from './touchControls';

const STORAGE_KEY = 'phobos_breach_settings_v1';

export function detectMobileHardware(): boolean {
  if (typeof window === 'undefined') return false;
  const coarseNoHover = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return coarseNoHover || mobileUa;
}

export function mapPixelRatioToLegacyResolutionMode(mode: PixelRatioScaleMode): ResolutionMode {
  switch (mode) {
    case 'low':
      return 'performance';
    case 'medium':
      return 'retro';
    case 'high':
    case 'native':
      return 'high';
    case 'auto':
    default:
      return 'auto';
  }
}

export function resolveGraphicsPresetFields(
  preset: GraphicsPreset,
  isMobile = detectMobileHardware()
): Pick<
  ControlSettings,
  | 'graphicsPreset'
  | 'pixelRatioMode'
  | 'flashlightShadows'
  | 'materialQuality'
  | 'particleDensity'
  | 'resolutionScaleMode'
> {
  switch (preset) {
    case 'low':
      return {
        graphicsPreset: 'low',
        pixelRatioMode: 'low',
        flashlightShadows: 'off',
        materialQuality: 'basic',
        particleDensity: 'low',
        resolutionScaleMode: 'performance'
      };
    case 'medium':
      return {
        graphicsPreset: 'medium',
        pixelRatioMode: 'medium',
        flashlightShadows: 'medium',
        materialQuality: 'full',
        particleDensity: 'normal',
        resolutionScaleMode: 'retro'
      };
    case 'high':
      return {
        graphicsPreset: 'high',
        pixelRatioMode: 'high',
        flashlightShadows: 'high',
        materialQuality: 'full',
        particleDensity: 'high',
        resolutionScaleMode: 'high'
      };
    case 'auto':
    default:
      return {
        graphicsPreset: 'auto',
        pixelRatioMode: 'auto',
        flashlightShadows: isMobile ? 'off' : 'medium',
        materialQuality: 'full',
        particleDensity: isMobile ? 'normal' : 'high',
        resolutionScaleMode: 'auto'
      };
  }
}

/**
 * Unified Dual Input Controller (PC Desktop/Hybrid Laptop + Mobile Touch).
 *
 * Key guarantees for PC & Hybrid Touchscreen Laptops:
 * 1. Never disables mouse/keyboard due to maxTouchPoints > 0 or 'ontouchstart' in window.
 * 2. Only starts with touch UI visible on pure coarse/no-hover devices: (hover: none) and (pointer: coarse).
 * 3. Automatically switches back to PC mode and hides touch overlays immediately if a real mouse click occurs.
 * 4. Robust Pointer Lock on <canvas> click + automatic Right-Click / Mouse-Drag fallback if unlocked or rejected.
 */
export class InputManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly touchOverlay: TouchControlsOverlay;

  private readonly keysDown = new Set<string>();
  private mode: DeviceInputMode;
  private pointerLocked = false;
  private pointerLockRejected = false;

  // Mouse rotation & fallback drag tracking (horizontal yaw + vertical pitch)
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private lastClientX = 0;
  private lastClientY = 0;
  private isRightMouseDragging = false;
  private isLeftMouseDown = false;
  private leftDragAccumPx = 0;

  // Weapon & action triggers
  private mouseFireHeld = false;
  private fireQueued = false;
  private spaceQueued = false;
  private interactQueued = false;
  private weaponCycleDelta = 0;
  private weaponSlotSelect: number | null = null;

  // Smooth exponential touch look filter (yaw & pitch)
  private smoothedTouchLookRad = 0;
  private smoothedTouchPitchDelta = 0;

  private settings: ControlSettings;
  private gameplayActive = false;
  private cinematicSuspended = false;
  private readonly modeListeners: ((mode: DeviceInputMode, locked: boolean) => void)[] = [];
  private readonly settingsListeners: ((settings: ControlSettings) => void)[] = [];
  private readonly unexpectedUnlockListeners: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement, uiContainer: HTMLElement) {
    this.canvas = canvas;
    this.container = uiContainer;
    this.settings = this.loadSettings();

    // True mobile/tablet check ONLY: Windows touchscreen laptops still have (hover: hover) & (pointer: fine)!
    const isPureMobileTouch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    this.mode = isPureMobileTouch ? 'touch' : 'pc';

    this.touchOverlay = new TouchControlsOverlay(uiContainer, () => {
      this.setMode('touch');
    });
    this.touchOverlay.setScale(this.settings.touchControlsScale);
    this.touchOverlay.setVisible(this.mode === 'touch');

    this.bindDesktopAndHybridEvents();
  }

  getMode(): DeviceInputMode {
    return this.mode;
  }

  isPointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  getSettings(): ControlSettings {
    return { ...this.settings };
  }

  updateSettings(partial: Partial<ControlSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.touchOverlay.setScale(this.settings.touchControlsScale);
    this.saveSettings();
    const copy = this.getSettings();
    for (const cb of this.settingsListeners) {
      cb(copy);
    }
  }

  onSettingsChange(cb: (settings: ControlSettings) => void): void {
    this.settingsListeners.push(cb);
  }

  /** Notified when ESC exits Pointer Lock during active gameplay so Pause Menu can open cleanly */
  onUnexpectedPointerUnlock(cb: () => void): void {
    this.unexpectedUnlockListeners.push(cb);
  }

  /** Enables or suspends active 3D gameplay input (suspended in Main Menu, Pause, Briefing, Intermission) */
  setGameplayActive(active: boolean): void {
    this.gameplayActive = active;
    this.touchOverlay.setGameplayAllowed(active && !this.cinematicSuspended);
    if (!active) {
      this.clearTransientInputs();
    }
  }

  /** Locks player controls & hides touch UI during scripted cinematics while preserving PC Pointer Lock */
  setCinematicSuspended(suspended: boolean): void {
    this.cinematicSuspended = suspended;
    this.touchOverlay.setGameplayAllowed(this.gameplayActive && !suspended);
    this.clearTransientInputs();
  }

  isCinematicSuspended(): boolean {
    return this.cinematicSuspended;
  }

  isGameplayActive(): boolean {
    return this.gameplayActive;
  }

  clearTransientInputs(): void {
    this.keysDown.clear();
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.smoothedTouchLookRad = 0;
    this.smoothedTouchPitchDelta = 0;
    this.mouseFireHeld = false;
    this.isLeftMouseDown = false;
    this.isRightMouseDragging = false;
    this.fireQueued = false;
    this.spaceQueued = false;
    this.interactQueued = false;
    this.weaponCycleDelta = 0;
    this.weaponSlotSelect = null;
  }

  /** Safely requests Pointer Lock on <canvas>, handling promise rejections silently */
  requestPointerLock(): void {
    if (!this.gameplayActive) return;
    if (document.pointerLockElement === this.canvas) return;
    try {
      const maybePromise = this.canvas.requestPointerLock?.() as unknown as
        | Promise<void>
        | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          this.pointerLockRejected = true;
        });
      }
    } catch {
      this.pointerLockRejected = true;
    }
  }

  onModeChange(cb: (mode: DeviceInputMode, locked: boolean) => void): void {
    this.modeListeners.push(cb);
  }

  /** Polls and resets per-frame deltas into an immutable InputSnapshot */
  poll(dt: number): InputSnapshot {
    this.pointerLocked = document.pointerLockElement === this.canvas;

    // 1. Keyboard movement vector (WASD + Up/Down Arrows)
    let kbForward = 0;
    let kbStrafe = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) kbForward += 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) kbForward -= 1;
    if (this.keysDown.has('KeyD')) kbStrafe += 1;
    if (this.keysDown.has('KeyA')) kbStrafe -= 1;

    const kbMag = Math.hypot(kbForward, kbStrafe);
    if (kbMag > 1) {
      kbForward /= kbMag;
      kbStrafe /= kbMag;
    }

    // Keyboard arrow-key backup yaw & PageUp/PageDown backup pitch
    let kbTurnRad = 0;
    const arrowTurnSpeed = 2.5; // rad/s
    if (this.keysDown.has('ArrowRight')) kbTurnRad += arrowTurnSpeed * dt;
    if (this.keysDown.has('ArrowLeft')) kbTurnRad -= arrowTurnSpeed * dt;

    let kbPitchDelta = 0;
    const kbPitchSpeed = 0.85;
    if (this.keysDown.has('PageUp')) kbPitchDelta += kbPitchSpeed * dt;
    if (this.keysDown.has('PageDown')) kbPitchDelta -= kbPitchSpeed * dt;

    const ySign = this.settings.invertY ? 1 : -1;

    // 2. Mouse yaw & vertical pitch (Pointer Lock OR Right-Click/Drag Fallback)
    const mouseRadPerPx = 0.0025 * this.settings.mouseSensitivity;
    const mouseTurnRad = this.mouseDeltaX * mouseRadPerPx;
    const mousePitchPerPx = 0.00175 * this.settings.mouseSensitivity;
    const mousePitchDelta = this.mouseDeltaY * mousePitchPerPx * ySign;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;

    // 3. Touch controls snapshot (yaw + smoothed vertical pitch)
    const touch = this.touchOverlay.consumeState();
    const touchRadPerPx = 0.0052 * this.settings.touchSensitivity;
    const targetTouchRad = touch.lookDeltaPx * touchRadPerPx;
    const touchPitchPerPx = 0.0032 * this.settings.touchSensitivity;
    const targetTouchPitch = touch.lookDeltaPy * touchPitchPerPx * ySign;

    const blend = Math.min(1, dt * 42);
    this.smoothedTouchLookRad += (targetTouchRad - this.smoothedTouchLookRad) * blend;
    if (Math.abs(this.smoothedTouchLookRad) < 0.00001) {
      this.smoothedTouchLookRad = 0;
    }

    const pitchBlend = Math.min(1, dt * 36);
    this.smoothedTouchPitchDelta += (targetTouchPitch - this.smoothedTouchPitchDelta) * pitchBlend;
    if (Math.abs(this.smoothedTouchPitchDelta) < 0.00001) {
      this.smoothedTouchPitchDelta = 0;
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
    const kbFireHeld = this.keysDown.has('KeyF');
    const spaceHeld = this.keysDown.has('Space');

    const snapshot: InputSnapshot = {
      moveForward,
      moveStrafe,
      lookDeltaX: mouseTurnRad + kbTurnRad + this.smoothedTouchLookRad,
      lookDeltaY: mousePitchDelta + kbPitchDelta + this.smoothedTouchPitchDelta,
      sprint: kbSprint || touch.sprint,
      fireHeld: this.mouseFireHeld || kbFireHeld || touch.fireHeld,
      fireJustPressed: this.fireQueued || touch.fireJustPressed,
      interactJustPressed: this.interactQueued || touch.interactJustPressed,
      weaponCycleDelta: this.weaponCycleDelta + touch.weaponCycleDelta,
      weaponSlotSelect: this.weaponSlotSelect,
      spaceHeld,
      spaceJustPressed: this.spaceQueued
    };

    // Clear edge-triggered flags
    this.fireQueued = false;
    this.spaceQueued = false;
    this.interactQueued = false;
    this.weaponCycleDelta = 0;
    this.weaponSlotSelect = null;

    return snapshot;
  }

  /** Programmatically selects a weapon slot (e.g. clicking HUD weapon bar) */
  selectWeaponSlot(slot: number): void {
    if (slot >= 1 && slot <= 6) {
      this.weaponSlotSelect = slot;
    }
  }

  private setMode(newMode: DeviceInputMode): void {
    if (this.mode === newMode) return;
    this.mode = newMode;
    this.touchOverlay.setVisible(newMode === 'touch');
    this.notifyListeners();
  }

  private notifyListeners(): void {
    const locked = document.pointerLockElement === this.canvas;
    for (const cb of this.modeListeners) {
      cb(this.mode, locked);
    }
  }

  private isUiInteractiveElement(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(
      target.closest('.pb-settings') ||
        target.closest('.pb-gear-btn') ||
        target.closest('.pb-slot-btn') ||
        target.closest('.pb-ui-btn') ||
        target.closest('.pb-modal-card') ||
        target.closest('.pb-dev-panel') ||
        target.closest('.pb-main-menu') ||
        target.closest('.pb-pause-overlay') ||
        target.closest('.pb-settings-modal')
    );
  }

  private bindDesktopAndHybridEvents(): void {
    // Prevent right-click context menu on canvas/container so Right-Click fallback rotation is seamless
    this.container.addEventListener('contextmenu', (e) => {
      if (!this.isUiInteractiveElement(e.target)) {
        e.preventDefault();
      }
    });

    // Hybrid laptop support: any real mouse pointerdown hides touch controls & restores PC mode immediately
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'mouse' && this.mode === 'touch') {
          this.setMode('pc');
          if (this.gameplayActive && !this.isUiInteractiveElement(e.target)) {
            this.requestPointerLock();
          }
        }
      },
      { capture: true }
    );

    // Primary Canvas Mouse Handling (Pointer Lock + Fire + Drag Fallback)
    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.gameplayActive) return;
      // Ensure PC mode whenever mouse clicks canvas
      if (this.mode !== 'pc') {
        this.setMode('pc');
      }

      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      const locked = document.pointerLockElement === this.canvas;

      if (e.button === 2) {
        // Right mouse button: always enables smooth drag-to-turn fallback when unlocked
        this.isRightMouseDragging = true;
        return;
      }

      if (e.button === 0) {
        this.isLeftMouseDown = true;
        this.leftDragAccumPx = 0;

        if (!locked) {
          // First left click on canvas captures mouse pointer lock
          this.requestPointerLock();
          // If pointer lock was previously rejected by browser/iframe, allow immediate firing in fallback mode
          if (this.pointerLockRejected) {
            this.mouseFireHeld = true;
            this.fireQueued = true;
          }
          return;
        }

        // Pointer Lock is active -> Left Click fires (single & continuous hold)!
        this.mouseFireHeld = true;
        this.fireQueued = true;
      }
    });

    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.isLeftMouseDown = false;
        this.mouseFireHeld = false;
      } else if (e.button === 2) {
        this.isRightMouseDragging = false;
      }
    });

    // Listen on document (not just canvas) for pointer-locked movementX AND unlocked drag fallback
    document.addEventListener('mousemove', (e) => {
      const locked = document.pointerLockElement === this.canvas;

      if (locked) {
        if (Math.abs(e.movementX) < 600) {
          this.mouseDeltaX += e.movementX;
        }
        if (Math.abs(e.movementY) < 600) {
          this.mouseDeltaY += e.movementY;
        }
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        return;
      }

      // Automatic Fallback when Pointer Lock is inactive or rejected:
      // Rotate camera (yaw + pitch) while holding Right-Click OR dragging Left-Click
      const rightHeld = this.isRightMouseDragging || (e.buttons & 2) !== 0;
      const leftHeld = this.isLeftMouseDown && (e.buttons & 1) !== 0;

      if (rightHeld || leftHeld) {
        const rawDx =
          typeof e.movementX === 'number' && e.movementX !== 0
            ? e.movementX
            : e.clientX - this.lastClientX;
        const rawDy =
          typeof e.movementY === 'number' && e.movementY !== 0
            ? e.movementY
            : e.clientY - this.lastClientY;

        if (leftHeld) {
          this.leftDragAccumPx += Math.abs(rawDx) + Math.abs(rawDy);
        }

        if (rightHeld || this.leftDragAccumPx > 3) {
          if (Math.abs(rawDx) < 600) {
            this.mouseDeltaX += rawDx;
          }
          if (Math.abs(rawDy) < 600) {
            this.mouseDeltaY += rawDy;
          }
        }
      }

      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
    });

    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.pointerLocked;
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.pointerLocked) {
        this.pointerLockRejected = false;
        if (this.mode !== 'pc') {
          this.setMode('pc');
        }
      } else {
        this.mouseFireHeld = false;
        if (wasLocked && this.gameplayActive) {
          for (const cb of this.unexpectedUnlockListeners) {
            cb();
          }
        }
      }
      this.notifyListeners();
    });

    document.addEventListener('pointerlockerror', () => {
      this.pointerLockRejected = true;
      this.pointerLocked = false;
      this.notifyListeners();
    });

    // Mouse wheel switches weapons on PC (works both locked and unlocked over game view)
    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.gameplayActive || this.isUiInteractiveElement(e.target)) return;
        e.preventDefault();
        if (e.deltaY > 0) this.weaponCycleDelta += 1;
        else if (e.deltaY < 0) this.weaponCycleDelta -= 1;
      },
      { passive: false }
    );

    // Keyboard controls
    window.addEventListener('keydown', (e) => {
      if (!this.gameplayActive) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }

      if (!e.repeat) {
        switch (e.code) {
          case 'KeyE':
            this.interactQueued = true;
            break;
          case 'KeyF':
            this.fireQueued = true;
            break;
          case 'Space':
            this.spaceQueued = true;
            break;
          case 'KeyQ':
            this.weaponCycleDelta += 1;
            break;
          case 'Digit1':
            this.weaponSlotSelect = 1;
            break;
          case 'Digit2':
            this.weaponSlotSelect = 2;
            break;
          case 'Digit3':
            this.weaponSlotSelect = 3;
            break;
          case 'Digit4':
            this.weaponSlotSelect = 4;
            break;
          case 'Digit5':
            this.weaponSlotSelect = 5;
            break;
          case 'Digit6':
            this.weaponSlotSelect = 6;
            break;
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
      this.isLeftMouseDown = false;
      this.isRightMouseDragging = false;
    });
  }

  private loadSettings(): ControlSettings {
    const autoGfx = resolveGraphicsPresetFields('auto');
    const defaults: ControlSettings = {
      mouseSensitivity: 1.0,
      touchSensitivity: 1.0,
      ...autoGfx,
      musicVolume: 0.55,
      sfxVolume: 0.8,
      touchControlsScale: 1.0,
      crtFilter: false,
      invertY: false,
      showFps: true
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<ControlSettings>;
      const validModes: ResolutionMode[] = ['auto', 'high', 'retro', 'performance'];
      const validPresets: GraphicsPreset[] = ['auto', 'low', 'medium', 'high'];
      const validPixelRatios: PixelRatioScaleMode[] = ['auto', 'low', 'medium', 'high', 'native'];
      const validShadows: FlashlightShadowMode[] = ['off', 'medium', 'high'];
      const validMaterials: MaterialLightQuality[] = ['basic', 'full'];
      const validParticles: ParticleDensityMode[] = ['low', 'normal', 'high'];

      const graphicsPreset =
        parsed.graphicsPreset && validPresets.includes(parsed.graphicsPreset)
          ? parsed.graphicsPreset
          : defaults.graphicsPreset;
      const presetFallback = resolveGraphicsPresetFields(graphicsPreset);

      // Migrate legacy resolutionScaleMode cleanly if pixelRatioMode wasn't saved yet
      let migratedPixelRatio: PixelRatioScaleMode = presetFallback.pixelRatioMode;
      if (!parsed.pixelRatioMode && parsed.resolutionScaleMode) {
        if (parsed.resolutionScaleMode === 'performance') migratedPixelRatio = 'low';
        else if (parsed.resolutionScaleMode === 'retro') migratedPixelRatio = 'medium';
        else if (parsed.resolutionScaleMode === 'high') migratedPixelRatio = 'high';
        else migratedPixelRatio = 'auto';
      }

      const pixelRatioMode =
        parsed.pixelRatioMode && validPixelRatios.includes(parsed.pixelRatioMode)
          ? parsed.pixelRatioMode
          : migratedPixelRatio;

      const resolutionScaleMode =
        parsed.resolutionScaleMode && validModes.includes(parsed.resolutionScaleMode)
          ? parsed.resolutionScaleMode
          : mapPixelRatioToLegacyResolutionMode(pixelRatioMode);

      return {
        mouseSensitivity:
          typeof parsed.mouseSensitivity === 'number'
            ? Math.max(0.2, Math.min(3.0, parsed.mouseSensitivity))
            : defaults.mouseSensitivity,
        touchSensitivity:
          typeof parsed.touchSensitivity === 'number'
            ? Math.max(0.2, Math.min(3.0, parsed.touchSensitivity))
            : defaults.touchSensitivity,
        resolutionScaleMode,
        graphicsPreset,
        pixelRatioMode,
        flashlightShadows:
          parsed.flashlightShadows && validShadows.includes(parsed.flashlightShadows)
            ? parsed.flashlightShadows
            : presetFallback.flashlightShadows,
        materialQuality:
          parsed.materialQuality && validMaterials.includes(parsed.materialQuality)
            ? parsed.materialQuality
            : presetFallback.materialQuality,
        particleDensity:
          parsed.particleDensity && validParticles.includes(parsed.particleDensity)
            ? parsed.particleDensity
            : presetFallback.particleDensity,
        musicVolume:
          typeof parsed.musicVolume === 'number'
            ? Math.max(0, Math.min(1, parsed.musicVolume))
            : defaults.musicVolume,
        sfxVolume:
          typeof parsed.sfxVolume === 'number'
            ? Math.max(0, Math.min(1, parsed.sfxVolume))
            : defaults.sfxVolume,
        touchControlsScale:
          typeof parsed.touchControlsScale === 'number'
            ? Math.max(0.75, Math.min(1.3, parsed.touchControlsScale))
            : defaults.touchControlsScale,
        crtFilter:
          typeof parsed.crtFilter === 'boolean' ? parsed.crtFilter : defaults.crtFilter,
        invertY:
          typeof parsed.invertY === 'boolean' ? parsed.invertY : defaults.invertY,
        showFps:
          typeof parsed.showFps === 'boolean' ? parsed.showFps : defaults.showFps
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
