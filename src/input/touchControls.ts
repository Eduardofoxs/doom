/**
 * PHOBOS BREACH - Responsive Multi-Touch Mobile Controls
 * Supports simultaneous Left Virtual Joystick + Right Camera Drag + Ergonomic Action Buttons
 * (Fire hold + drag-aim, Prev/Next Weapon, Interact, Sprint) in Landscape and Portrait.
 * Strictly pointer-events: none on containers; hidden when using mouse on PC / hybrid laptops.
 */

export interface TouchOutput {
  moveForward: number;
  moveStrafe: number;
  lookDeltaPx: number;
  lookDeltaPy: number;
  sprint: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  interactJustPressed: boolean;
  weaponCycleDelta: number;
}

export class TouchControlsOverlay {
  private readonly root: HTMLDivElement;
  private readonly joyZone: HTMLDivElement;
  private readonly joyBase: HTMLDivElement;
  private readonly joyStick: HTMLDivElement;
  private readonly lookZone: HTMLDivElement;
  private readonly fireBtn: HTMLButtonElement;
  private readonly useBtn: HTMLButtonElement;
  private readonly prevWeaponBtn: HTMLButtonElement;
  private readonly nextWeaponBtn: HTMLButtonElement;
  private readonly sprintBtn: HTMLButtonElement;

  private visible = false;
  private gameplayAllowed = false;

  // Multi-touch identifier tracking
  private joyTouchId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyRadius = 56;

  private lookTouchId: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;

  private fireTouchId: number | null = null;
  private lastFireLookX = 0;
  private lastFireLookY = 0;

  // Analog & button states
  private moveForward = 0;
  private moveStrafe = 0;
  private autoSprintFromStick = false;
  private sprintToggled = false;
  private accumulatedLookPx = 0;
  private accumulatedLookPy = 0;

  private fireHeld = false;
  private fireQueued = false;
  private interactQueued = false;
  private weaponDeltaQueued = 0;

  private readonly onRealTouchCallback?: () => void;

  constructor(container: HTMLElement, onRealTouch?: () => void) {
    this.onRealTouchCallback = onRealTouch;
    this.injectStyles();

    this.root = document.createElement('div');
    this.root.className = 'pb-touch-root pb-hidden';

    // Left virtual joystick zone
    this.joyZone = document.createElement('div');
    this.joyZone.className = 'pb-joy-zone';

    this.joyBase = document.createElement('div');
    this.joyBase.className = 'pb-joy-base';

    this.joyStick = document.createElement('div');
    this.joyStick.className = 'pb-joy-stick';
    this.joyBase.appendChild(this.joyStick);
    this.joyZone.appendChild(this.joyBase);

    // Right smooth camera look touch zone
    this.lookZone = document.createElement('div');
    this.lookZone.className = 'pb-look-zone';

    // Ergonomic action cluster
    const btnCluster = document.createElement('div');
    btnCluster.className = 'pb-btn-cluster';

    this.fireBtn = document.createElement('button');
    this.fireBtn.type = 'button';
    this.fireBtn.className = 'pb-btn pb-btn-fire';
    this.fireBtn.innerHTML = '<span class="pb-btn-icon">⌖</span><span class="pb-btn-lbl">FUEGO</span>';

    this.useBtn = document.createElement('button');
    this.useBtn.type = 'button';
    this.useBtn.className = 'pb-btn pb-btn-use';
    this.useBtn.innerHTML = '<span class="pb-btn-icon">⚡</span><span class="pb-btn-lbl">USAR</span>';

    this.prevWeaponBtn = document.createElement('button');
    this.prevWeaponBtn.type = 'button';
    this.prevWeaponBtn.className = 'pb-btn pb-btn-wpn pb-btn-wpn-prev';
    this.prevWeaponBtn.innerHTML = '<span class="pb-btn-icon">◀</span><span class="pb-btn-lbl">ANT</span>';

    this.nextWeaponBtn = document.createElement('button');
    this.nextWeaponBtn.type = 'button';
    this.nextWeaponBtn.className = 'pb-btn pb-btn-wpn pb-btn-wpn-next';
    this.nextWeaponBtn.innerHTML = '<span class="pb-btn-icon">▶</span><span class="pb-btn-lbl">SIG</span>';

    this.sprintBtn = document.createElement('button');
    this.sprintBtn.type = 'button';
    this.sprintBtn.className = 'pb-btn pb-btn-run';
    this.sprintBtn.innerHTML = '<span class="pb-btn-lbl">RUN</span>';

    btnCluster.append(
      this.useBtn,
      this.prevWeaponBtn,
      this.nextWeaponBtn,
      this.sprintBtn,
      this.fireBtn
    );
    this.root.append(this.joyZone, this.lookZone, btnCluster);
    container.appendChild(this.root);

    this.bindEvents();
  }

  setVisible(show: boolean): void {
    this.visible = show;
    const effectiveShow = show && this.gameplayAllowed;
    this.root.classList.toggle('pb-hidden', !effectiveShow);
    if (!effectiveShow) {
      this.resetAllTouches();
    }
  }

  setGameplayAllowed(allowed: boolean): void {
    this.gameplayAllowed = allowed;
    const effectiveShow = this.visible && this.gameplayAllowed;
    this.root.classList.toggle('pb-hidden', !effectiveShow);
    if (!effectiveShow) {
      this.resetAllTouches();
    }
  }

  setScale(scale: number): void {
    const clamped = Math.max(0.7, Math.min(1.35, scale));
    this.root.style.setProperty('--pb-touch-scale', clamped.toFixed(2));
  }

  isVisible(): boolean {
    return this.visible;
  }

  consumeState(): TouchOutput {
    const out: TouchOutput = {
      moveForward: this.moveForward,
      moveStrafe: this.moveStrafe,
      lookDeltaPx: this.accumulatedLookPx,
      lookDeltaPy: this.accumulatedLookPy,
      sprint: this.sprintToggled || this.autoSprintFromStick,
      fireHeld: this.fireHeld,
      fireJustPressed: this.fireQueued,
      interactJustPressed: this.interactQueued,
      weaponCycleDelta: this.weaponDeltaQueued
    };

    this.accumulatedLookPx = 0;
    this.accumulatedLookPy = 0;
    this.fireQueued = false;
    this.interactQueued = false;
    this.weaponDeltaQueued = 0;
    return out;
  }

  private resetAllTouches(): void {
    this.joyTouchId = null;
    this.lookTouchId = null;
    this.fireTouchId = null;
    this.moveForward = 0;
    this.moveStrafe = 0;
    this.autoSprintFromStick = false;
    this.fireHeld = false;
    this.joyBase.classList.remove('pb-active', 'pb-sprint');
    this.joyBase.style.left = '';
    this.joyBase.style.top = '';
    this.joyBase.style.bottom = '';
    this.joyStick.style.transform = 'translate(-50%, -50%)';
    this.fireBtn.classList.remove('pb-pressed');
    this.useBtn.classList.remove('pb-pressed');
    this.prevWeaponBtn.classList.remove('pb-pressed');
    this.nextWeaponBtn.classList.remove('pb-pressed');
    this.sprintBtn.classList.remove('pb-pressed');
  }

  /** Selects the touch from changedTouches/targetTouches that started inside `zone` and isn't already bound */
  private pickZoneTouch(e: TouchEvent, zone: HTMLElement): Touch | null {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (
        t.identifier === this.joyTouchId ||
        t.identifier === this.lookTouchId ||
        t.identifier === this.fireTouchId
      ) {
        continue;
      }
      if (t.target instanceof Node && zone.contains(t.target)) {
        return t;
      }
    }
    for (let i = 0; i < e.targetTouches.length; i++) {
      const t = e.targetTouches[i];
      if (
        t.identifier !== this.joyTouchId &&
        t.identifier !== this.lookTouchId &&
        t.identifier !== this.fireTouchId
      ) {
        return t;
      }
    }
    return null;
  }

  private bindEvents(): void {
    // Only show touch controls when an actual physical touchstart occurs
    window.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length > 0 && !this.visible) {
          this.setVisible(true);
          this.onRealTouchCallback?.();
        }
      },
      { passive: true }
    );

    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.resetAllTouches());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') {
        this.resetAllTouches();
      }
    });

    // 1. Virtual Joystick handlers
    this.joyZone.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
        if (this.joyTouchId !== null) return;
        const t = this.pickZoneTouch(e, this.joyZone);
        if (!t) return;

        this.joyTouchId = t.identifier;
        const rect = this.joyZone.getBoundingClientRect();
        this.joyRadius = Math.max(44, Math.min(64, rect.width * 0.18));

        const pad = this.joyRadius + 14;
        this.joyOriginX = Math.max(pad, Math.min(rect.width - pad, t.clientX - rect.left));
        this.joyOriginY = Math.max(pad, Math.min(rect.height - pad, t.clientY - rect.top));

        this.joyBase.style.left = `${this.joyOriginX}px`;
        this.joyBase.style.top = `${this.joyOriginY}px`;
        this.joyBase.style.bottom = 'auto';
        this.joyBase.classList.add('pb-active');
        this.updateJoystick(t.clientX - rect.left, t.clientY - rect.top);
      },
      { passive: false }
    );

    this.joyZone.addEventListener(
      'touchmove',
      (e) => {
        if (e.cancelable) e.preventDefault();
        if (this.joyTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.joyTouchId) {
            const rect = this.joyZone.getBoundingClientRect();
            this.updateJoystick(t.clientX - rect.left, t.clientY - rect.top);
            break;
          }
        }
      },
      { passive: false }
    );

    const endJoy = (e: TouchEvent): void => {
      if (this.joyTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.joyTouchId) {
          if (e.cancelable) e.preventDefault();
          this.joyTouchId = null;
          this.moveForward = 0;
          this.moveStrafe = 0;
          this.autoSprintFromStick = false;
          this.joyBase.classList.remove('pb-active', 'pb-sprint');
          this.joyBase.style.left = '';
          this.joyBase.style.top = '';
          this.joyBase.style.bottom = '';
          this.joyStick.style.transform = 'translate(-50%, -50%)';
          break;
        }
      }
    };
    this.joyZone.addEventListener('touchend', endJoy, { passive: false });
    this.joyZone.addEventListener('touchcancel', endJoy, { passive: false });

    // 2. Right Camera Look Area handlers
    this.lookZone.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
        if (this.lookTouchId !== null) return;
        const t = this.pickZoneTouch(e, this.lookZone);
        if (!t) return;
        this.lookTouchId = t.identifier;
        this.lastLookX = t.clientX;
        this.lastLookY = t.clientY;
      },
      { passive: false }
    );

    this.lookZone.addEventListener(
      'touchmove',
      (e) => {
        if (e.cancelable) e.preventDefault();
        if (this.lookTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.lookTouchId) {
            const dx = t.clientX - this.lastLookX;
            const dy = t.clientY - this.lastLookY;
            this.lastLookX = t.clientX;
            this.lastLookY = t.clientY;
            this.accumulatedLookPx += dx;
            this.accumulatedLookPy += dy;
            break;
          }
        }
      },
      { passive: false }
    );

    const endLook = (e: TouchEvent): void => {
      if (this.lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          if (e.cancelable) e.preventDefault();
          this.lookTouchId = null;
          break;
        }
      }
    };
    this.lookZone.addEventListener('touchend', endLook, { passive: false });
    this.lookZone.addEventListener('touchcancel', endLook, { passive: false });

    // 3. FIRE Button (supports continuous hold + drag-aiming while firing!)
    this.fireBtn.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        if (this.fireTouchId !== null) return;
        const t = this.pickZoneTouch(e, this.fireBtn);
        if (!t) return;
        this.fireTouchId = t.identifier;
        this.lastFireLookX = t.clientX;
        this.lastFireLookY = t.clientY;
        this.fireHeld = true;
        this.fireQueued = true;
        this.fireBtn.classList.add('pb-pressed');
      },
      { passive: false }
    );

    this.fireBtn.addEventListener(
      'touchmove',
      (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        if (this.fireTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.fireTouchId) {
            const dx = t.clientX - this.lastFireLookX;
            const dy = t.clientY - this.lastFireLookY;
            this.lastFireLookX = t.clientX;
            this.lastFireLookY = t.clientY;
            this.accumulatedLookPx += dx;
            this.accumulatedLookPy += dy;
            break;
          }
        }
      },
      { passive: false }
    );

    const endFire = (e: TouchEvent): void => {
      if (this.fireTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.fireTouchId) {
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
          this.fireTouchId = null;
          this.fireHeld = false;
          this.fireBtn.classList.remove('pb-pressed');
          break;
        }
      }
    };
    this.fireBtn.addEventListener('touchend', endFire, { passive: false });
    this.fireBtn.addEventListener('touchcancel', endFire, { passive: false });

    // 4. INTERACT / USE Button
    this.bindTapButton(this.useBtn, () => {
      this.interactQueued = true;
    });

    // 5. PREV / NEXT WEAPON Buttons
    this.bindTapButton(this.prevWeaponBtn, () => {
      this.weaponDeltaQueued -= 1;
    });
    this.bindTapButton(this.nextWeaponBtn, () => {
      this.weaponDeltaQueued += 1;
    });

    // 6. SPRINT Toggle Button
    this.bindTapButton(this.sprintBtn, () => {
      this.sprintToggled = !this.sprintToggled;
      this.sprintBtn.classList.toggle('pb-toggled', this.sprintToggled);
    });
  }

  private bindTapButton(btn: HTMLButtonElement, onTrigger: () => void): void {
    btn.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        btn.classList.add('pb-pressed');
        onTrigger();
      },
      { passive: false }
    );
    const release = (e: TouchEvent): void => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      btn.classList.remove('pb-pressed');
    };
    btn.addEventListener('touchend', release, { passive: false });
    btn.addEventListener('touchcancel', release, { passive: false });
  }

  private updateJoystick(localX: number, localY: number): void {
    const dx = localX - this.joyOriginX;
    const dy = localY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const maxR = this.joyRadius;

    const clampedDist = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * clampedDist;
    const ky = Math.sin(angle) * clampedDist;

    this.joyStick.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;

    const norm = clampedDist / maxR;
    const deadzone = 0.12;
    if (norm <= deadzone) {
      this.moveForward = 0;
      this.moveStrafe = 0;
      this.autoSprintFromStick = false;
      this.joyBase.classList.remove('pb-sprint');
      return;
    }

    const rescaled = (norm - deadzone) / (1 - deadzone);
    this.moveStrafe = Math.cos(angle) * rescaled;
    this.moveForward = -Math.sin(angle) * rescaled;

    this.autoSprintFromStick = norm > 0.9;
    this.joyBase.classList.toggle('pb-sprint', this.autoSprintFromStick);
  }

  private injectStyles(): void {
    if (document.getElementById('pb-touch-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-touch-styles';
    style.textContent = `
      .pb-touch-root {
        --pb-touch-scale: 1;
        position: absolute;
        inset: 0;
        z-index: 20;
        pointer-events: none;
        touch-action: none;
      }
      .pb-hidden {
        display: none !important;
        pointer-events: none !important;
      }
      .pb-joy-zone {
        position: absolute;
        left: 0;
        bottom: 0;
        top: 52px;
        width: 46%;
        pointer-events: auto;
        touch-action: none;
      }
      .pb-look-zone {
        position: absolute;
        right: 0;
        bottom: 0;
        top: 52px;
        width: 54%;
        pointer-events: auto;
        touch-action: none;
      }
      .pb-joy-base {
        position: absolute;
        left: calc(env(safe-area-inset-left, 0px) + 78px);
        bottom: calc(env(safe-area-inset-bottom, 0px) + 84px);
        width: 112px;
        height: 112px;
        transform: translate(-50%, -50%) scale(var(--pb-touch-scale, 1));
        border-radius: 50%;
        border: 2px solid rgba(225, 210, 195, 0.28);
        background: radial-gradient(circle, rgba(20, 18, 24, 0.42) 0%, rgba(12, 10, 15, 0.18) 100%);
        pointer-events: none;
        transition: border-color 0.12s ease;
      }
      .pb-joy-base.pb-active {
        transform: translate(-50%, -50%) scale(var(--pb-touch-scale, 1));
        border-color: rgba(240, 180, 75, 0.62);
      }
      .pb-joy-base.pb-sprint {
        border-color: rgba(255, 95, 55, 0.88);
        box-shadow: 0 0 14px rgba(255, 80, 40, 0.35);
      }
      .pb-joy-stick {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 46px;
        height: 46px;
        transform: translate(-50%, -50%);
        border-radius: 50%;
        background: radial-gradient(circle at 35% 35%, rgba(245, 232, 215, 0.65), rgba(145, 130, 118, 0.38));
        border: 1.5px solid rgba(255, 235, 210, 0.55);
        pointer-events: none;
      }
      .pb-btn-cluster {
        position: absolute;
        right: calc(env(safe-area-inset-right, 0px) + 16px);
        bottom: calc(env(safe-area-inset-bottom, 0px) + 24px);
        width: 204px;
        height: 184px;
        transform: scale(var(--pb-touch-scale, 1));
        transform-origin: bottom right;
        pointer-events: none;
      }
      .pb-btn {
        position: absolute;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        font-family: 'Courier New', Courier, monospace;
        font-weight: 700;
        color: rgba(245, 238, 228, 0.9);
        background: rgba(24, 20, 28, 0.5);
        border: 2px solid rgba(220, 205, 190, 0.34);
        backdrop-filter: blur(2px);
        -webkit-backdrop-filter: blur(2px);
        pointer-events: auto;
        touch-action: none;
        outline: none;
      }
      .pb-btn-icon {
        font-size: 15px;
        line-height: 1;
      }
      .pb-btn-lbl {
        font-size: 8.5px;
        letter-spacing: 0.5px;
        margin-top: 2px;
      }
      .pb-btn-fire {
        right: 6px;
        bottom: 10px;
        width: 84px;
        height: 84px;
        background: radial-gradient(circle, rgba(195, 44, 30, 0.58) 0%, rgba(75, 16, 14, 0.46) 100%);
        border-color: rgba(255, 110, 80, 0.66);
      }
      .pb-btn-fire .pb-btn-icon {
        font-size: 24px;
      }
      .pb-btn-use {
        right: 102px;
        bottom: 20px;
        width: 56px;
        height: 56px;
        border-color: rgba(110, 235, 150, 0.54);
        background: rgba(20, 48, 34, 0.48);
      }
      .pb-btn-wpn {
        width: 48px;
        height: 48px;
        border-color: rgba(245, 185, 75, 0.52);
        background: rgba(50, 36, 16, 0.48);
      }
      .pb-btn-wpn-prev {
        right: 62px;
        bottom: 106px;
      }
      .pb-btn-wpn-next {
        right: 6px;
        bottom: 106px;
      }
      .pb-btn-run {
        right: 120px;
        bottom: 92px;
        width: 44px;
        height: 44px;
        font-size: 9.5px;
      }
      .pb-btn.pb-pressed {
        transform: scale(0.92);
        filter: brightness(1.35);
      }
      .pb-btn-run.pb-toggled {
        border-color: rgba(255, 120, 60, 0.88);
        background: rgba(165, 55, 25, 0.58);
        color: #fff;
      }

      @media (orientation: portrait) {
        .pb-joy-base {
          left: calc(env(safe-area-inset-left, 0px) + 64px);
          bottom: calc(env(safe-area-inset-bottom, 0px) + 104px);
          width: 96px;
          height: 96px;
        }
        .pb-joy-stick {
          width: 40px;
          height: 40px;
        }
        .pb-btn-cluster {
          right: calc(env(safe-area-inset-right, 0px) + 10px);
          bottom: calc(env(safe-area-inset-bottom, 0px) + 56px);
          width: 176px;
          height: 164px;
        }
        .pb-btn-fire {
          width: 74px;
          height: 74px;
        }
        .pb-btn-use {
          right: 90px;
          bottom: 16px;
          width: 50px;
          height: 50px;
        }
        .pb-btn-wpn {
          width: 44px;
          height: 44px;
        }
        .pb-btn-wpn-prev {
          right: 54px;
          bottom: 98px;
        }
        .pb-btn-wpn-next {
          right: 4px;
          bottom: 98px;
        }
        .pb-btn-run {
          right: 106px;
          bottom: 82px;
          width: 40px;
          height: 40px;
        }
      }

      /* Compact Horizontal Phone Viewport: prevents overlap with Top Bar, Mateo Radio & Bottom Status Bar */
      @media (max-height: 460px) and (orientation: landscape) {
        .pb-joy-zone,
        .pb-look-zone {
          top: 40px;
        }
        .pb-joy-base {
          left: calc(env(safe-area-inset-left, 0px) + 64px);
          bottom: calc(env(safe-area-inset-bottom, 0px) + 64px);
          width: 96px;
          height: 96px;
        }
        .pb-joy-stick {
          width: 40px;
          height: 40px;
        }
        .pb-btn-cluster {
          right: calc(env(safe-area-inset-right, 0px) + 12px);
          bottom: calc(env(safe-area-inset-bottom, 0px) + 10px);
          width: 178px;
          height: 150px;
        }
        .pb-btn-fire {
          right: 4px;
          bottom: 6px;
          width: 74px;
          height: 74px;
        }
        .pb-btn-fire .pb-btn-icon {
          font-size: 21px;
        }
        .pb-btn-use {
          right: 88px;
          bottom: 14px;
          width: 48px;
          height: 48px;
        }
        .pb-btn-wpn {
          width: 42px;
          height: 42px;
        }
        .pb-btn-wpn-prev {
          right: 52px;
          bottom: 90px;
        }
        .pb-btn-wpn-next {
          right: 4px;
          bottom: 90px;
        }
        .pb-btn-run {
          right: 102px;
          bottom: 74px;
          width: 38px;
          height: 38px;
          font-size: 8.5px;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
