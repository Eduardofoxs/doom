import { CombatManager } from '../combat/combatManager';
import { ALL_WEAPON_IDS } from '../combat/weapons';
import { GameLoop } from '../engine/gameLoop';
import { InputManager } from '../input/inputManager';
import { DevFlags, PlayerState, WeaponId } from '../types';

export interface DevModeContext {
  container: HTMLElement;
  cornerTapTarget: HTMLElement;
  playerState: PlayerState;
  combat: CombatManager;
  gameLoop: GameLoop;
  input: InputManager;
  onToast: (message: string) => void;
  onPanelOpenChange?: (open: boolean) => void;
  onDevFlagsChange?: (flags: DevFlags) => void;
  onSyncHud?: () => void;
  canLockPointer?: () => boolean;
}

const RING_CAPACITY = 16;
const RING_IDLE_RESET_MS = 4000;
const CORNER_TAP_REQUIRED = 5;
const CORNER_TAP_WINDOW_MS = 900;

/**
 * Classic DOOM-inspired Developer Mode & Secret Cheats controller.
 * - Zero overhead / zero visual footprint when unused by normal players.
 * - PC keyboard circular buffer detects IDDQD, IDKFA, IDAMMO, IDCLIP, IDBOSS, IDLV1-4, IDKILL
 *   passively without ever intercepting WASD or opening an input field.
 * - Hidden semi-transparent Dev Panel opens via [F9] (PC) or 5 rapid taps on top-left HUD (Mobile/PC).
 */
export class DevModeController {
  readonly flags: DevFlags = {
    godMode: false,
    infiniteAmmo: false,
    noclip: false
  };

  private readonly ctx: DevModeContext;
  private readonly panelEl: HTMLDivElement;

  // Toggle status pills inside the Dev Panel
  private readonly godBtn: HTMLButtonElement;
  private readonly ammoBtn: HTMLButtonElement;
  private readonly noclipBtn: HTMLButtonElement;

  // True fixed-size circular keystroke ring buffer (zero allocations per keystroke)
  private readonly ring: string[] = new Array<string>(RING_CAPACITY).fill('');
  private ringHead = 0;
  private ringCount = 0;
  private lastKeyMs = 0;

  // Hidden mobile/PC 5-tap corner trigger state
  private cornerTapCount = 0;
  private lastCornerTapMs = 0;

  private panelOpen = false;
  private enabled = false;

  private readonly cheatHandlers: ReadonlyArray<{ code: string; run: () => void }>;

  constructor(ctx: DevModeContext) {
    this.ctx = ctx;

    // Share live DevFlags reference with CombatManager
    this.ctx.combat.setDevFlags(this.flags);

    this.cheatHandlers = [
      { code: 'IDDQD', run: () => this.toggleGodMode() },
      { code: 'IDKFA', run: () => this.grantAll() },
      { code: 'IDAMMO', run: () => this.toggleInfiniteAmmo() },
      { code: 'IDCLIP', run: () => this.toggleNoclip() },
      { code: 'IDBOSS', run: () => this.warpToBoss() },
      { code: 'IDCINE', run: () => this.playBossCinematic() },
      { code: 'IDLV1', run: () => this.warpToLevel(0) },
      { code: 'IDLV2', run: () => this.warpToLevel(1) },
      { code: 'IDLV3', run: () => this.warpToLevel(2) },
      { code: 'IDLV4', run: () => this.warpToLevel(3) },
      { code: 'IDKILL', run: () => this.killNonBossEnemies() }
    ];

    this.injectStyles();

    const built = this.buildDevPanel();
    this.panelEl = built.panel;
    this.godBtn = built.godBtn;
    this.ammoBtn = built.ammoBtn;
    this.noclipBtn = built.noclipBtn;

    this.ctx.container.appendChild(this.panelEl);

    this.bindKeyboardEvents();
    this.bindCornerTapTrigger();
    this.syncPanelButtons();
  }

  isPanelOpen(): boolean {
    return this.panelOpen;
  }

  /** Enables cheat detection & panel toggle during gameplay; disables & closes when returning to Main Menu */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.clearRingBuffer();
    this.cornerTapCount = 0;
    if (!enabled && this.panelOpen) {
      this.closePanel(false);
    }
  }

  openPanel(): void {
    if (!this.enabled || this.panelOpen) return;
    this.panelOpen = true;
    this.panelEl.classList.add('pb-dev-open');
    this.syncPanelButtons();

    // Notify HUD/GameLoop BEFORE releasing Pointer Lock so ESC-pause detection ignores F9 unlocks
    this.ctx.onPanelOpenChange?.(true);
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  closePanel(requestLockIfPc = false): void {
    if (!this.panelOpen) return;
    this.panelOpen = false;
    this.panelEl.classList.remove('pb-dev-open');
    this.ctx.onPanelOpenChange?.(false);

    if (
      requestLockIfPc &&
      this.ctx.input.getMode() === 'pc' &&
      !this.ctx.playerState.isDead &&
      (this.ctx.canLockPointer ? this.ctx.canLockPointer() : true)
    ) {
      this.ctx.input.requestPointerLock();
    }
  }

  togglePanel(): void {
    if (this.panelOpen) {
      this.closePanel(false);
    } else {
      this.openPanel();
    }
  }

  // =========================================================================
  // CHEAT ACTIONS
  // =========================================================================

  toggleGodMode(): void {
    this.flags.godMode = !this.flags.godMode;
    if (this.flags.godMode) {
      this.revivePlayerIfDead();
      this.ctx.playerState.health = Math.max(100, this.ctx.playerState.health);
      this.ctx.combat.screenFx.pickupFlash = Math.max(
        this.ctx.combat.screenFx.pickupFlash,
        0.48
      );
      this.ctx.onToast('⚡ DEV [IDDQD]: MODO DIOS ACTIVADO');
    } else {
      this.ctx.onToast('⚡ DEV [IDDQD]: MODO DIOS DESACTIVADO');
    }
    this.notifyFlagsChanged();
  }

  toggleInfiniteAmmo(): void {
    this.flags.infiniteAmmo = !this.flags.infiniteAmmo;
    this.ctx.onToast(
      this.flags.infiniteAmmo
        ? '⚡ DEV [IDAMMO]: MUNICIÓN INFINITA ACTIVADA'
        : '⚡ DEV [IDAMMO]: MUNICIÓN INFINITA DESACTIVADA'
    );
    this.notifyFlagsChanged();
  }

  toggleNoclip(): void {
    this.flags.noclip = !this.flags.noclip;
    this.ctx.onToast(
      this.flags.noclip
        ? '⚡ DEV [IDCLIP]: NOCLIP ACTIVADO (ATRAVESAR MUROS)'
        : '⚡ DEV [IDCLIP]: NOCLIP DESACTIVADO'
    );
    this.notifyFlagsChanged();
  }

  grantAll(): void {
    const p = this.ctx.playerState;
    this.revivePlayerIfDead();

    for (const wid of ALL_WEAPON_IDS) {
      p.unlockedWeapons[wid] = true;
    }
    p.ammo.bullets = p.ammo.maxBullets;
    p.ammo.shells = p.ammo.maxShells;
    p.ammo.cells = p.ammo.maxCells;
    p.health = Math.max(100, p.health);
    p.armor = Math.max(100, p.armor);
    p.keys.blue = true;
    p.keys.yellow = true;
    p.keys.red = true;

    this.ctx.combat.screenFx.pickupFlash = Math.max(
      this.ctx.combat.screenFx.pickupFlash,
      0.65
    );
    this.ctx.combat.screenFx.weaponGrinTimer = 1.65;
    this.ctx.onToast('⚡ DEV [IDKFA]: 6 ARMAS, MUNICIÓN MÁX, SALUD/ARMADURA 100% Y 3 LLAVES');
    this.ctx.onSyncHud?.();
  }

  warpToLevel(levelIndex: number): void {
    const map = this.ctx.gameLoop.jumpToLevel(levelIndex);
    this.ctx.onToast(`⚡ DEV [IDLV${levelIndex + 1}]: TELETRANSPORTE A ${map.name}`);
    this.ctx.onSyncHud?.();
  }

  warpToBoss(): void {
    this.ctx.gameLoop.jumpToLevel(3, {
      toBossArena: true,
      grantFullLoadout: true
    });
    this.ctx.combat.screenFx.pickupFlash = 0.55;
    this.ctx.onToast('⚡ DEV [IDBOSS]: FRENTE A OVERLORD MALAKOR (ARSENAL AL MÁXIMO)');
    this.ctx.onSyncHud?.();
  }

  playBossCinematic(): void {
    this.revivePlayerIfDead();
    this.closePanel(true);
    this.ctx.gameLoop.launchBossCinematicPreview();
    this.ctx.onSyncHud?.();
  }

  killNonBossEnemies(): void {
    const res = this.ctx.combat.killAllNonBossEnemies();
    if (res.killed > 0) {
      const suffix = res.bossAlive ? ' (JEFE INTACTO)' : '';
      this.ctx.onToast(`⚡ DEV [IDKILL]: ${res.killed} HOSTILES ELIMINADOS${suffix}`);
    } else if (res.bossAlive) {
      this.ctx.onToast('⚡ DEV [IDKILL]: SOLO QUEDA MALAKOR (USA "-25% JEFE" EN EL PANEL)');
    } else {
      this.ctx.onToast('⚡ DEV [IDKILL]: NO QUEDAN ENEMIGOS COMUNES VIVOS');
    }
    this.ctx.onSyncHud?.();
  }

  damageBossQuarter(): void {
    const res = this.ctx.combat.damageBossByFraction(0.25);
    if (res.status === 'no_boss') {
      this.ctx.onToast('⚡ DEV: NO HAY JEFE EN ESTE SECTOR (USA "JEFE / IDBOSS")');
      return;
    }
    if (res.status === 'already_dead') {
      this.ctx.onToast('⚡ DEV: OVERLORD MALAKOR YA ESTÁ EN SECUENCIA DE MUERTE');
      return;
    }
    if (res.killed) {
      this.ctx.onToast('⚡ DEV: GOLPE LETAL A OVERLORD MALAKOR (0 HP)');
    } else {
      this.ctx.onToast(`⚡ DEV: -25% VIDA A MALAKOR (${res.hp} / ${res.maxHp} HP)`);
    }
    this.ctx.onSyncHud?.();
  }

  private revivePlayerIfDead(): void {
    const p = this.ctx.playerState;
    if (!p.isDead) return;
    p.isDead = false;
    p.deathTimer = 0;
    p.deathTiltRad = 0;
    p.killerX = null;
    p.killerY = null;
    p.killedByText = '';
    p.health = Math.max(100, p.health);
    this.ctx.combat.weaponState.switchOffset = 0;
    if (!p.unlockedWeapons[p.activeWeaponSlot]) {
      p.activeWeaponSlot = WeaponId.PISTOL;
    }
  }

  private notifyFlagsChanged(): void {
    this.syncPanelButtons();
    this.ctx.onDevFlagsChange?.({ ...this.flags });
    this.ctx.onSyncHud?.();
  }

  // =========================================================================
  // CIRCULAR BUFFER CHEAT DETECTOR & F9 SHORTCUT (PC)
  // =========================================================================

  private bindKeyboardEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (e.code === 'F9' && !e.repeat) {
        e.preventDefault();
        this.togglePanel();
        return;
      }

      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;

      // Never intercept typing inside form controls (e.g. Settings dropdown/slider)
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT')
      ) {
        return;
      }

      const ch = this.extractCheatChar(e);
      if (!ch) return;

      const now = performance.now();
      if (now - this.lastKeyMs > RING_IDLE_RESET_MS) {
        this.clearRingBuffer();
      }
      this.lastKeyMs = now;

      this.pushRingChar(ch);
      this.checkRingForCheats();
    });
  }

  private extractCheatChar(e: KeyboardEvent): string {
    if (e.key.length === 1 && /^[a-zA-Z0-9]$/.test(e.key)) {
      return e.key.toUpperCase();
    }
    // Support Shift + Digit (while sprinting!) and Numpad keys for IDLV1..IDLV4
    if (/^Digit[0-9]$/.test(e.code)) {
      return e.code.slice(5);
    }
    if (/^Numpad[0-9]$/.test(e.code)) {
      return e.code.slice(6);
    }
    return '';
  }

  private pushRingChar(ch: string): void {
    this.ring[this.ringHead] = ch;
    this.ringHead = (this.ringHead + 1) % RING_CAPACITY;
    if (this.ringCount < RING_CAPACITY) {
      this.ringCount++;
    }
  }

  private clearRingBuffer(): void {
    this.ringHead = 0;
    this.ringCount = 0;
  }

  private ringEndsWith(code: string): boolean {
    const len = code.length;
    if (this.ringCount < len) return false;

    for (let i = 0; i < len; i++) {
      const idx = (this.ringHead - len + i + RING_CAPACITY) % RING_CAPACITY;
      if (this.ring[idx] !== code[i]) {
        return false;
      }
    }
    return true;
  }

  private checkRingForCheats(): void {
    for (let i = 0; i < this.cheatHandlers.length; i++) {
      const entry = this.cheatHandlers[i];
      if (this.ringEndsWith(entry.code)) {
        this.clearRingBuffer();
        entry.run();
        return;
      }
    }
  }

  // =========================================================================
  // HIDDEN 5-RAPID-TAP CORNER TRIGGER (MOBILE + PC)
  // =========================================================================

  private bindCornerTapTrigger(): void {
    const target = this.ctx.cornerTapTarget;

    target.addEventListener('pointerup', (e) => {
      if (!this.enabled || !e.isPrimary) return;
      const now = performance.now();
      if (now - this.lastCornerTapMs > CORNER_TAP_WINDOW_MS) {
        this.cornerTapCount = 0;
      }
      this.cornerTapCount++;
      this.lastCornerTapMs = now;

      if (this.cornerTapCount >= CORNER_TAP_REQUIRED) {
        this.cornerTapCount = 0;
        e.stopPropagation();
        this.togglePanel();
      }
    });
  }

  // =========================================================================
  // HIDDEN SEMI-TRANSPARENT DEVELOPER PANEL UI
  // =========================================================================

  private buildDevPanel(): {
    panel: HTMLDivElement;
    godBtn: HTMLButtonElement;
    ammoBtn: HTMLButtonElement;
    noclipBtn: HTMLButtonElement;
  } {
    const panel = document.createElement('div');
    panel.className = 'pb-dev-panel pb-modal-card';
    panel.addEventListener('mousedown', (e) => e.stopPropagation());
    panel.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    panel.innerHTML = `
      <div class="pb-dev-hdr">
        <span class="pb-dev-title">⚡ DEV CONSOLE // PHOBOS</span>
        <span class="pb-dev-sub">F9 · 5× ESQUINA</span>
      </div>

      <div class="pb-dev-sec-lbl">MODIFICADORES</div>
      <div class="pb-dev-grid-3">
        <button type="button" id="pb-dev-god" class="pb-dev-btn pb-ui-btn">GOD MODE<span>OFF</span></button>
        <button type="button" id="pb-dev-ammo" class="pb-dev-btn pb-ui-btn">MUN. ∞<span>OFF</span></button>
        <button type="button" id="pb-dev-noclip" class="pb-dev-btn pb-ui-btn">NOCLIP<span>OFF</span></button>
      </div>

      <button type="button" id="pb-dev-idkfa" class="pb-dev-btn pb-dev-wide pb-dev-gold pb-ui-btn">
        ★ DAR TODO: 6 ARMAS + MUNICIÓN + 3 LLAVES (IDKFA)
      </button>

      <div class="pb-dev-sec-lbl">SALTAR A SECTOR / JEFE</div>
      <div class="pb-dev-grid-4">
        <button type="button" id="pb-dev-lv1" class="pb-dev-btn pb-ui-btn">NIVEL 1</button>
        <button type="button" id="pb-dev-lv2" class="pb-dev-btn pb-ui-btn">NIVEL 2</button>
        <button type="button" id="pb-dev-lv3" class="pb-dev-btn pb-ui-btn">NIVEL 3</button>
        <button type="button" id="pb-dev-boss" class="pb-dev-btn pb-dev-danger pb-ui-btn">☠ JEFE</button>
      </div>

      <button type="button" id="pb-dev-cine" class="pb-dev-btn pb-dev-wide pb-dev-danger pb-ui-btn">
        🎬 Ver Cinemática Jefe
      </button>

      <div class="pb-dev-sec-lbl">PRUEBAS DE COMBATE</div>
      <div class="pb-dev-grid-2">
        <button type="button" id="pb-dev-kill" class="pb-dev-btn pb-ui-btn">☠ MATAR HOSTILES</button>
        <button type="button" id="pb-dev-boss25" class="pb-dev-btn pb-dev-danger pb-ui-btn">⚡ -25% VIDA JEFE</button>
      </div>

      <button type="button" id="pb-dev-close" class="pb-dev-close pb-ui-btn">CERRAR PANEL [F9]</button>
    `;

    const godBtn = panel.querySelector('#pb-dev-god') as HTMLButtonElement;
    const ammoBtn = panel.querySelector('#pb-dev-ammo') as HTMLButtonElement;
    const noclipBtn = panel.querySelector('#pb-dev-noclip') as HTMLButtonElement;
    const idkfaBtn = panel.querySelector('#pb-dev-idkfa') as HTMLButtonElement;
    const lv1Btn = panel.querySelector('#pb-dev-lv1') as HTMLButtonElement;
    const lv2Btn = panel.querySelector('#pb-dev-lv2') as HTMLButtonElement;
    const lv3Btn = panel.querySelector('#pb-dev-lv3') as HTMLButtonElement;
    const bossBtn = panel.querySelector('#pb-dev-boss') as HTMLButtonElement;
    const cineBtn = panel.querySelector('#pb-dev-cine') as HTMLButtonElement;
    const killBtn = panel.querySelector('#pb-dev-kill') as HTMLButtonElement;
    const boss25Btn = panel.querySelector('#pb-dev-boss25') as HTMLButtonElement;
    const closeBtn = panel.querySelector('#pb-dev-close') as HTMLButtonElement;

    this.bindPanelBtn(godBtn, () => this.toggleGodMode());
    this.bindPanelBtn(ammoBtn, () => this.toggleInfiniteAmmo());
    this.bindPanelBtn(noclipBtn, () => this.toggleNoclip());
    this.bindPanelBtn(idkfaBtn, () => this.grantAll());
    this.bindPanelBtn(lv1Btn, () => this.warpToLevel(0));
    this.bindPanelBtn(lv2Btn, () => this.warpToLevel(1));
    this.bindPanelBtn(lv3Btn, () => this.warpToLevel(2));
    this.bindPanelBtn(bossBtn, () => this.warpToBoss());
    this.bindPanelBtn(cineBtn, () => this.playBossCinematic());
    this.bindPanelBtn(killBtn, () => this.killNonBossEnemies());
    this.bindPanelBtn(boss25Btn, () => this.damageBossQuarter());
    this.bindPanelBtn(closeBtn, () => this.closePanel(true));

    return { panel, godBtn, ammoBtn, noclipBtn };
  }

  private bindPanelBtn(btn: HTMLButtonElement, action: () => void): void {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      action();
    });
    btn.addEventListener(
      'touchend',
      (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        action();
      },
      { passive: false }
    );
  }

  private syncPanelButtons(): void {
    this.setToggleVisual(this.godBtn, 'GOD MODE', this.flags.godMode);
    this.setToggleVisual(this.ammoBtn, 'MUN. ∞', this.flags.infiniteAmmo);
    this.setToggleVisual(this.noclipBtn, 'NOCLIP', this.flags.noclip);
  }

  private setToggleVisual(btn: HTMLButtonElement, label: string, active: boolean): void {
    btn.classList.toggle('pb-dev-on', active);
    btn.innerHTML = `${label}<span>${active ? 'ON' : 'OFF'}</span>`;
  }

  private injectStyles(): void {
    if (document.getElementById('pb-dev-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-dev-styles';
    style.textContent = `
      .pb-dev-panel {
        position: absolute;
        top: calc(env(safe-area-inset-top, 0px) + 50px);
        left: calc(env(safe-area-inset-left, 0px) + 12px);
        z-index: 42;
        width: min(312px, calc(100vw - 24px));
        max-height: calc(100dvh - 64px);
        overflow-y: auto;
        padding: 10px 11px;
        background: rgba(12, 10, 18, 0.86);
        backdrop-filter: blur(5px);
        border: 1.5px solid rgba(255, 209, 102, 0.65);
        border-radius: 5px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.78);
        display: none;
        flex-direction: column;
        gap: 6px;
        pointer-events: auto;
        color: #f0e6d2;
        font-family: 'Courier New', Courier, monospace;
      }
      .pb-dev-panel.pb-dev-open {
        display: flex;
      }
      .pb-dev-hdr {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        border-bottom: 1px solid rgba(255, 209, 102, 0.28);
        padding-bottom: 5px;
      }
      .pb-dev-title {
        font-size: 11px;
        font-weight: 800;
        color: #ffd166;
        letter-spacing: 0.9px;
      }
      .pb-dev-sub {
        font-size: 9px;
        color: #a99b82;
        letter-spacing: 0.5px;
      }
      .pb-dev-sec-lbl {
        font-size: 9px;
        font-weight: 700;
        color: #b7aa92;
        letter-spacing: 0.9px;
        margin-top: 2px;
      }
      .pb-dev-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 5px;
      }
      .pb-dev-grid-3 {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 5px;
      }
      .pb-dev-grid-4 {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 4px;
      }
      .pb-dev-btn {
        font-family: inherit;
        font-size: 10px;
        font-weight: 700;
        padding: 6px 5px;
        color: #e6dfd0;
        background: rgba(30, 26, 40, 0.85);
        border: 1px solid rgba(205, 190, 165, 0.32);
        border-radius: 3px;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        line-height: 1.15;
        text-align: center;
        transition: background 0.1s ease, border-color 0.1s ease;
      }
      .pb-dev-btn span {
        font-size: 9px;
        opacity: 0.72;
      }
      .pb-dev-btn:hover {
        background: rgba(48, 42, 62, 0.94);
        border-color: rgba(255, 209, 102, 0.65);
      }
      .pb-dev-btn.pb-dev-on {
        background: rgba(255, 198, 64, 0.22);
        border-color: #ffd166;
        color: #ffe8a3;
        box-shadow: 0 0 10px rgba(255, 209, 102, 0.25);
      }
      .pb-dev-btn.pb-dev-on span {
        color: #78ffaa;
        opacity: 1;
      }
      .pb-dev-btn.pb-dev-wide {
        flex-direction: row;
        padding: 7px 6px;
      }
      .pb-dev-btn.pb-dev-gold {
        border-color: rgba(255, 209, 102, 0.58);
        color: #ffd87a;
        background: rgba(58, 44, 18, 0.62);
      }
      .pb-dev-btn.pb-dev-gold:hover {
        background: rgba(88, 66, 22, 0.82);
      }
      .pb-dev-btn.pb-dev-danger {
        border-color: rgba(255, 92, 77, 0.55);
        color: #ff9c92;
        background: rgba(64, 18, 22, 0.66);
      }
      .pb-dev-btn.pb-dev-danger:hover {
        background: rgba(98, 24, 30, 0.85);
        border-color: #ff5c4d;
      }
      .pb-dev-close {
        margin-top: 2px;
        padding: 6px;
        font-family: inherit;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 0.9px;
        color: #16100a;
        background: #ffd166;
        border: none;
        border-radius: 3px;
        cursor: pointer;
      }
      .pb-dev-close:hover {
        background: #ffe08c;
      }
    `;
    document.head.appendChild(style);
  }
}
