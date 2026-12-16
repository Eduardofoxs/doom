/**
 * PHOBOS BREACH - Responsive Multi-Touch Mobile Controls
 * Supports simultaneous Left Virtual Joystick + Right Camera Drag + Ergonomic Action Buttons
 * in both Landscape and Portrait mobile orientations.
 */

export interface TouchOutput {
  moveForward: number;
  moveStrafe: number;
  lookDeltaPx: number;
  sprint: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  interactJustPressed: boolean;
  weaponCycleJustPressed: boolean;
}

export class TouchControlsOverlay {
  private readonly root: HTMLDivElement;
  private readonly joyZone: HTMLDivElement;
  private readonly joyBase: HTMLDivElement;
  private readonly joyStick: HTMLDivElement;
  private readonly lookZone: HTMLDivElement;
  private readonly fireBtn: HTMLButtonElement;
  private readonly useBtn: HTMLButtonElement;
  private readonly weaponBtn: HTMLButtonElement;
  private readonly sprintBtn: HTMLButtonElement;

  private visible = false;

  // Multi-touch identifier tracking
  private joyTouchId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyRadius = 56;

  private lookTouchId: number | null = null;
  private lastLookX = 0;

  private fireTouchId: number | null = null;
  private lastFireLookX = 0;

  // Analog & button states
  private moveForward = 0;
  private moveStrafe = 0;
  private autoSprintFromStick = false;
  private sprintToggled = false;
  private accumulatedLookPx = 0;

  private fireHeld = false;
  private fireQueued = false;
  private interactQueued = false;
  private weaponQueued = false;

  private readonly onFirstTouchCallback?: () => void;

  constructor(container: HTMLElement, onFirstTouch?: () => void) {
    this.onFirstTouchCallback = onFirstTouch;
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

    this.weaponBtn = document.createElement('button');
    this.weaponBtn.type = 'button';
    this.weaponBtn.className = 'pb-btn pb-btn-wpn';
    this.weaponBtn.innerHTML = '<span class="pb-btn-icon">⇄</span><span class="pb-btn-lbl">ARMA</span>';

    this.sprintBtn = document.createElement('button');
    this.sprintBtn.type = 'button';
    this.sprintBtn.className = 'pb-btn pb-btn-run';
    this.sprintBtn.innerHTML = '<span class="pb-btn-lbl">RUN</span>';

    btnCluster.append(this.useBtn, this.weaponBtn, this.sprintBtn, this.fireBtn);
    this.root.append(this.joyZone, this.lookZone, btnCluster);
    container.appendChild(this.root);

    this.bindEvents();
  }

  setVisible(show: boolean): void {
    if (this.visible === show) return;
    this.visible = show;
    this.root.classList.toggle('pb-hidden', !show);
    if (!show) {
      this.resetAllTouches();
    }
  }

  isVisible(): boolean {
    return this.visible;
  }

  consumeState(): TouchOutput {
    const out: TouchOutput = {
      moveForward: this.moveForward,
      moveStrafe: this.moveStrafe,
      lookDeltaPx: this.accumulatedLookPx,
      sprint: this.sprintToggled || this.autoSprintFromStick,
      fireHeld: this.fireHeld,
      fireJustPressed: this.fireQueued,
      interactJustPressed: this.interactQueued,
      weaponCycleJustPressed: this.weaponQueued
    };

    this.accumulatedLookPx = 0;
    this.fireQueued = false;
    this.interactQueued = false;
    this.weaponQueued = false;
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
  }

  private bindEvents(): void {
    // Global touch listener to auto-enable touch HUD immediately upon any finger contact
    window.addEventListener(
      'touchstart',
      () => {
        if (!this.visible) {
          this.setVisible(true);
          this.onFirstTouchCallback?.();
        }
      },
      { passive: true }
    );

    // Block context menu on long-press mobile buttons
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());

    // 1. Virtual Joystick handlers
    this.joyZone.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (this.joyTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;

        this.joyTouchId = t.identifier;
        const rect = this.joyZone.getBoundingClientRect();
        this.joyRadius = Math.max(44, Math.min(64, rect.width * 0.18));

        // Clamp floating joystick anchor comfortably inside zone bounds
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
        e.preventDefault();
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
          e.preventDefault();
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
        e.preventDefault();
        if (this.lookTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        this.lookTouchId = t.identifier;
        this.lastLookX = t.clientX;
      },
      { passive: false }
    );

    this.lookZone.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        if (this.lookTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.lookTouchId) {
            const dx = t.clientX - this.lastLookX;
            this.lastLookX = t.clientX;
            this.accumulatedLookPx += dx;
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
          e.preventDefault();
          this.lookTouchId = null;
          break;
        }
      }
    };
    this.lookZone.addEventListener('touchend', endLook, { passive: false });
    this.lookZone.addEventListener('touchcancel', endLook, { passive: false });

    // 3. FIRE Button (supports drag-aiming while holding fire!)
    this.fireBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const t = e.changedTouches[0];
        if (!t) return;
        this.fireTouchId = t.identifier;
        this.lastFireLookX = t.clientX;
        this.fireHeld = true;
        this.fireQueued = true;
        this.fireBtn.classList.add('pb-pressed');
      },
      { passive: false }
    );

    this.fireBtn.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.fireTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.fireTouchId) {
            const dx = t.clientX - this.lastFireLookX;
            this.lastFireLookX = t.clientX;
            this.accumulatedLookPx += dx;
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
          e.preventDefault();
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

    // 5. WEAPON Switch Button
    this.bindTapButton(this.weaponBtn, () => {
      this.weaponQueued = true;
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
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('pb-pressed');
        onTrigger();
      },
      { passive: false }
    );
    const release = (e: TouchEvent): void => {
      e.preventDefault();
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

    // Push stick past 90% deflection for automatic sprint
    this.autoSprintFromStick = norm > 0.9;
    this.joyBase.classList.toggle('pb-sprint', this.autoSprintFromStick);
  }

  private injectStyles(): void {
    if (document.getElementById('pb-touch-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-touch-styles';
    style.textContent = `
      .pb-touch-root {
        position: absolute;
        inset: 0;
        z-index: 20;
        pointer-events: none;
        touch-action: none;
      }
      .pb-hidden {
        display: none !important;
      }
      .pb-joy-zone {
        position: absolute;
        left: 0;
        bottom: 0;
        top: 52px;
        width: 48%;
        pointer-events: auto;
        touch-action: none;
      }
      .pb-look-zone {
        position: absolute;
        right: 0;
        bottom: 0;
        top: 52px;
        width: 52%;
        pointer-events: auto;
        touch-action: none;
      }
      .pb-joy-base {
        position: absolute;
        left: calc(env(safe-area-inset-left, 0px) + 78px);
        bottom: calc(env(safe-area-inset-bottom, 0px) + 78px);
        width: 112px;
        height: 112px;
        transform: translate(-50%, -50%);
        border-radius: 50%;
        border: 2px solid rgba(225, 210, 195, 0.28);
        background: radial-gradient(circle, rgba(20, 18, 24, 0.42) 0%, rgba(12, 10, 15, 0.18) 100%);
        pointer-events: none;
        transition: border-color 0.12s ease;
      }
      .pb-joy-base.pb-active {
        transform: translate(-50%, -50%);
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
      }
      .pb-btn-cluster {
        position: absolute;
        right: calc(env(safe-area-inset-right, 0px) + 18px);
        bottom: calc(env(safe-area-inset-bottom, 0px) + 18px);
        width: 186px;
        height: 176px;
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
        color: rgba(245, 238, 228, 0.88);
        background: rgba(24, 20, 28, 0.48);
        border: 2px solid rgba(220, 205, 190, 0.34);
        backdrop-filter: blur(2px);
        -webkit-backdrop-filter: blur(2px);
        pointer-events: auto;
        touch-action: none;
        outline: none;
      }
      .pb-btn-icon {
        font-size: 18px;
        line-height: 1;
      }
      .pb-btn-lbl {
        font-size: 9px;
        letter-spacing: 0.6px;
        margin-top: 2px;
      }
      .pb-btn-fire {
        right: 6px;
        bottom: 8px;
        width: 82px;
        height: 82px;
        background: radial-gradient(circle, rgba(185, 42, 30, 0.54) 0%, rgba(75, 16, 14, 0.44) 100%);
        border-color: rgba(255, 110, 80, 0.62);
      }
      .pb-btn-fire .pb-btn-icon {
        font-size: 24px;
      }
      .pb-btn-use {
        right: 98px;
        bottom: 24px;
        width: 58px;
        height: 58px;
        border-color: rgba(110, 235, 150, 0.52);
        background: rgba(20, 48, 34, 0.45);
      }
      .pb-btn-wpn {
        right: 18px;
        bottom: 102px;
        width: 56px;
        height: 56px;
        border-color: rgba(245, 185, 75, 0.5);
        background: rgba(50, 36, 16, 0.45);
      }
      .pb-btn-run {
        right: 92px;
        bottom: 98px;
        width: 46px;
        height: 46px;
        font-size: 10px;
      }
      .pb-btn.pb-pressed {
        transform: scale(0.92);
        filter: brightness(1.35);
      }
      .pb-btn-run.pb-toggled {
        border-color: rgba(255, 120, 60, 0.88);
        background: rgba(165, 55, 25, 0.55);
        color: #fff;
      }

      /* Responsive adaptation for Portrait phones */
      @media (orientation: portrait) {
        .pb-joy-base {
          left: calc(env(safe-area-inset-left, 0px) + 66px);
          bottom: calc(env(safe-area-inset-bottom, 0px) + 52px);
          width: 98px;
          height: 98px;
        }
        .pb-joy-stick {
          width: 40px;
          height: 40px;
        }
        .pb-btn-cluster {
          right: calc(env(safe-area-inset-right, 0px) + 10px);
          bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
          width: 162px;
          height: 158px;
        }
        .pb-btn-fire {
          width: 72px;
          height: 72px;
        }
        .pb-btn-use {
          right: 86px;
          bottom: 18px;
          width: 52px;
          height: 52px;
        }
        .pb-btn-wpn {
          right: 12px;
          bottom: 92px;
          width: 50px;
          height: 50px;
        }
        .pb-btn-run {
          right: 78px;
          bottom: 88px;
          width: 42px;
          height: 42px;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
