import { CombatManager } from '../combat/combatManager';
import { ALL_WEAPON_IDS, getAmmoCountForWeapon, WEAPON_SPECS } from '../combat/weapons';
import { EnemyManager } from '../entities/enemyManager';
import { InputManager } from '../input/inputManager';
import {
  DamageDirection,
  DeviceInputMode,
  PlayerState,
  RenderTelemetry,
  ResolutionMode,
  WeaponId
} from '../types';
import { GameLoop } from './gameLoop';

export class HudOverlay {
  private readonly zoneEl: HTMLDivElement;
  private readonly statsEl: HTMLDivElement;
  private readonly weaponBadgeEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly settingsPanel: HTMLDivElement;
  private readonly crosshairEl: HTMLDivElement;
  private readonly hitmarkerEl: HTMLDivElement;
  private readonly fxOverlayEl: HTMLDivElement;

  // Dramatic 0 HP Death Overlay
  private readonly deathOverlayEl: HTMLDivElement;
  private readonly deathSubEl: HTMLDivElement;

  // DOOM Status Bar elements
  private readonly healthValEl: HTMLElement;
  private readonly armorValEl: HTMLElement;
  private readonly activeAmmoValEl: HTMLElement;
  private readonly ammoPoolEl: HTMLElement;
  private readonly slotButtons: Map<WeaponId, HTMLButtonElement> = new Map();

  private toastTimeout = 0;
  private settingsOpen = false;

  // Dirty-checking cache
  private lastHealth = -1;
  private lastArmor = -1;
  private lastActiveAmmoStr = '';
  private lastPoolStr = '';
  private lastActiveWeapon: WeaponId | -1 = -1;
  private lastUnlockedMask = -1;
  private lastFxCss = '';
  private lastHitmarkerVisible = false;
  private lastDeathVisible = false;

  constructor(
    container: HTMLElement,
    private readonly input: InputManager,
    private readonly gameLoop: GameLoop,
    private readonly playerState: PlayerState,
    private readonly combat: CombatManager,
    private readonly enemies: EnemyManager
  ) {
    this.injectStyles();

    const hud = document.createElement('div');
    hud.className = 'pb-hud';

    // Fullscreen non-blocking VFX flash layer (directional red damage / gold pickup / emerald BFG)
    this.fxOverlayEl = document.createElement('div');
    this.fxOverlayEl.className = 'pb-fx-layer';

    // Top telemetry & sector header
    const topBar = document.createElement('div');
    topBar.className = 'pb-topbar';

    const leftInfo = document.createElement('div');
    leftInfo.className = 'pb-top-left';

    this.zoneEl = document.createElement('div');
    this.zoneEl.className = 'pb-zone';
    this.zoneEl.textContent = 'PHOBOS BREACH // CENTRO DE MANDO UAC';

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'pb-stats';
    this.statsEl.textContent = '60 FPS • MOTOR 2.5D ACTIVO';

    leftInfo.append(this.zoneEl, this.statsEl);

    const rightControls = document.createElement('div');
    rightControls.className = 'pb-top-right';

    this.weaponBadgeEl = document.createElement('div');
    this.weaponBadgeEl.className = 'pb-wpn-badge';
    this.weaponBadgeEl.textContent = 'PISTOLA TÁCTICA';

    const gearBtn = document.createElement('button');
    gearBtn.type = 'button';
    gearBtn.className = 'pb-gear-btn';
    gearBtn.title = 'Configuración de Motor y Sensibilidad';
    gearBtn.textContent = '⚙ OPCIONES';

    rightControls.append(this.weaponBadgeEl, gearBtn);
    topBar.append(leftInfo, rightControls);

    // Crisp retro crosshair + hitmarker X
    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'pb-crosshair';

    this.hitmarkerEl = document.createElement('div');
    this.hitmarkerEl.className = 'pb-hitmarker';

    // Toast notification banner
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'pb-toast';

    // Clear PC Pointer-Lock instruction notice
    this.promptEl = document.createElement('div');
    this.promptEl.className = 'pb-prompt';
    this.promptEl.innerHTML =
      '<strong>Clic en el juego para capturar ratón · ESC para soltar</strong>' +
      '<span>WASD Mover · Clic Izq / F / Espacio Disparar · E Usar · 1–6 / Rueda Armas · Respaldo: Arrastra con Clic Derecho</span>';

    // Dramatic 0 HP Death Screen Overlay (pointer-events: none on backdrop, auto on retry button!)
    this.deathOverlayEl = document.createElement('div');
    this.deathOverlayEl.className = 'pb-death-screen pb-hidden-death';
    this.deathOverlayEl.innerHTML = `
      <div class="pb-death-card">
        <div class="pb-death-title">SEÑAL VITAL PERDIDA</div>
        <div id="pb-death-sub" class="pb-death-sub">ABATIDO EN COMBATE</div>
        <button type="button" id="pb-retry-btn" class="pb-retry-btn">↻ REINTENTAR AL INSTANTE [R]</button>
      </div>
    `;
    this.deathSubEl = this.deathOverlayEl.querySelector('#pb-death-sub') as HTMLDivElement;
    const retryBtn = this.deathOverlayEl.querySelector('#pb-retry-btn') as HTMLButtonElement;
    retryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.gameLoop.restartMission();
    });
    retryBtn.addEventListener(
      'touchend',
      (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        this.gameLoop.restartMission();
      },
      { passive: false }
    );

    // Classic DOOM Tactical Combat Status Bar
    const statusBar = document.createElement('div');
    statusBar.className = 'pb-statusbar';

    statusBar.innerHTML = `
      <div class="pb-stat-cell">
        <span class="pb-stat-lbl">SALUD</span>
        <strong id="pb-hp-val" class="pb-stat-num pb-hp-ok">100%</strong>
      </div>
      <div class="pb-stat-cell">
        <span class="pb-stat-lbl">ARMADURA</span>
        <strong id="pb-ar-val" class="pb-stat-num pb-ar-num">50%</strong>
      </div>
      <div class="pb-stat-cell pb-ammo-cell">
        <span class="pb-stat-lbl">MUNICIÓN</span>
        <strong id="pb-am-val" class="pb-stat-num pb-am-num">75</strong>
        <small id="pb-pool-val" class="pb-pool-txt">BAL 75 · CRT 14 · CÉL 50</small>
      </div>
      <div class="pb-slots-cell" id="pb-slots-wrap"></div>
    `;

    this.healthValEl = statusBar.querySelector('#pb-hp-val') as HTMLElement;
    this.armorValEl = statusBar.querySelector('#pb-ar-val') as HTMLElement;
    this.activeAmmoValEl = statusBar.querySelector('#pb-am-val') as HTMLElement;
    this.ammoPoolEl = statusBar.querySelector('#pb-pool-val') as HTMLElement;

    const slotsWrap = statusBar.querySelector('#pb-slots-wrap') as HTMLElement;
    for (const wid of ALL_WEAPON_IDS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pb-slot-btn';
      btn.textContent = String(wid);
      btn.title = `[${wid}] ${WEAPON_SPECS[wid].name}`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.input.selectWeaponSlot(wid);
      });
      btn.addEventListener(
        'touchstart',
        (e) => {
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
          this.input.selectWeaponSlot(wid);
        },
        { passive: false }
      );
      this.slotButtons.set(wid, btn);
      slotsWrap.appendChild(btn);
    }

    this.settingsPanel = this.buildSettingsPanel();

    hud.append(
      this.fxOverlayEl,
      topBar,
      this.crosshairEl,
      this.hitmarkerEl,
      this.toastEl,
      this.promptEl,
      statusBar
    );
    container.append(hud, this.deathOverlayEl, this.settingsPanel);

    const toggleSettings = (e: Event): void => {
      e.stopPropagation();
      this.settingsOpen = !this.settingsOpen;
      this.settingsPanel.classList.toggle('pb-open', this.settingsOpen);
      if (this.settingsOpen && document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
    };
    gearBtn.addEventListener('click', toggleSettings);
    gearBtn.addEventListener(
      'touchend',
      (e) => {
        if (e.cancelable) e.preventDefault();
        toggleSettings(e);
      },
      { passive: false }
    );

    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
    this.input.onModeChange((mode, locked) => this.syncModeBanner(mode, locked));
    this.syncFrameHud();
  }

  syncFrameHud(): void {
    const p = this.playerState;
    const fx = this.combat.screenFx;
    const wpn = this.combat.weaponState.activeWeapon;

    // 1. Dramatic Death Screen Toggle
    const showDeath = p.isDead && p.deathTimer > 0.22;
    if (showDeath !== this.lastDeathVisible) {
      this.lastDeathVisible = showDeath;
      this.deathOverlayEl.classList.toggle('pb-hidden-death', !showDeath);
      this.crosshairEl.style.opacity = showDeath ? '0' : '1';
      if (showDeath) {
        const killer = p.killedByText ? `ABATIDO POR ${p.killedByText}` : 'CAÍDO EN COMBATE';
        this.deathSubEl.textContent = `${killer} • BAJAS: ${this.enemies.getKilledCount()}/${this.enemies.getTotalCount()}`;
      }
      this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
    }

    // 2. Hitmarker visibility
    const showHit = fx.hitmarkerTimer > 0 && !p.isDead;
    if (showHit !== this.lastHitmarkerVisible) {
      this.lastHitmarkerVisible = showHit;
      this.hitmarkerEl.classList.toggle('pb-hit-on', showHit);
    }

    // 3. Directional Crimson Damage Flash / Death Tint / BFG Flash / Pickup Gold Flash
    let bgCss = '';
    if (p.isDead) {
      const a = Math.min(0.68, 0.35 + p.deathTimer * 0.28).toFixed(3);
      bgCss = `radial-gradient(circle, rgba(165, 8, 8, ${(Number(a) * 0.55).toFixed(3)}) 20%, rgba(95, 4, 6, ${a}) 100%)`;
    } else if (fx.damageFlash > 0.01) {
      bgCss = this.buildDirectionalDamageCss(fx.damageFlash, fx.damageDir);
    } else if (fx.bfgFlash > 0.01) {
      const a = Math.min(0.55, fx.bfgFlash * 0.55).toFixed(3);
      bgCss = `rgba(65, 255, 110, ${a})`;
    } else if (fx.pickupFlash > 0.01) {
      const a = Math.min(0.4, fx.pickupFlash * 0.42).toFixed(3);
      bgCss = `rgba(255, 210, 75, ${a})`;
    }
    if (bgCss !== this.lastFxCss) {
      this.lastFxCss = bgCss;
      this.fxOverlayEl.style.background = bgCss || 'transparent';
    }

    // 4. Health & Armor counters
    if (p.health !== this.lastHealth) {
      this.lastHealth = p.health;
      this.healthValEl.textContent = `${p.health}%`;
      this.healthValEl.className =
        p.health <= 30
          ? 'pb-stat-num pb-hp-low'
          : p.health <= 65
            ? 'pb-stat-num pb-hp-mid'
            : 'pb-stat-num pb-hp-ok';
    }

    if (p.armor !== this.lastArmor) {
      this.lastArmor = p.armor;
      this.armorValEl.textContent = `${p.armor}%`;
    }

    // 5. Active ammo & ammo pool
    const activeCount = getAmmoCountForWeapon(wpn, p.ammo);
    const activeStr = activeCount === null ? '∞' : String(activeCount);
    if (activeStr !== this.lastActiveAmmoStr) {
      this.lastActiveAmmoStr = activeStr;
      this.activeAmmoValEl.textContent = activeStr;
    }

    const poolStr = `BAL ${p.ammo.bullets} · CRT ${p.ammo.shells} · CÉL ${p.ammo.cells}`;
    if (poolStr !== this.lastPoolStr) {
      this.lastPoolStr = poolStr;
      this.ammoPoolEl.textContent = poolStr;
    }

    // 6. Weapon slots [1..6] & top weapon badge
    let mask = 0;
    for (const wid of ALL_WEAPON_IDS) {
      if (p.unlockedWeapons[wid]) mask |= 1 << wid;
    }
    if (wpn !== this.lastActiveWeapon || mask !== this.lastUnlockedMask) {
      this.lastActiveWeapon = wpn;
      this.lastUnlockedMask = mask;
      this.weaponBadgeEl.textContent = `[${wpn}] ${WEAPON_SPECS[wpn].shortName}`;

      for (const wid of ALL_WEAPON_IDS) {
        const btn = this.slotButtons.get(wid);
        if (!btn) continue;
        const unlocked = p.unlockedWeapons[wid];
        btn.classList.toggle('pb-slot-unlocked', unlocked);
        btn.classList.toggle('pb-slot-active', wid === wpn);
      }
    }
  }

  private buildDirectionalDamageCss(intensity: number, dir: DamageDirection): string {
    const edgeA = Math.min(0.76, intensity * 0.72).toFixed(3);
    const coreA = (Number(edgeA) * 0.25).toFixed(3);

    switch (dir) {
      case 'left':
        return `linear-gradient(to right, rgba(225, 16, 16, ${edgeA}) 0%, rgba(180, 12, 12, ${coreA}) 42%, transparent 75%)`;
      case 'right':
        return `linear-gradient(to left, rgba(225, 16, 16, ${edgeA}) 0%, rgba(180, 12, 12, ${coreA}) 42%, transparent 75%)`;
      case 'back':
        return `linear-gradient(to top, rgba(230, 14, 14, ${edgeA}) 0%, rgba(180, 12, 12, ${coreA}) 48%, transparent 80%)`;
      case 'front':
      case 'none':
      default:
        return `radial-gradient(circle, rgba(220, 20, 15, ${coreA}) 25%, rgba(195, 10, 10, ${edgeA}) 100%)`;
    }
  }

  updateTelemetry(t: RenderTelemetry): void {
    this.zoneEl.textContent = `PHOBOS BREACH // ${t.zoneName}`;
    const modeTag = t.resolutionMode.toUpperCase();
    this.statsEl.textContent = `${t.fps} FPS • ${t.internalWidth}×${t.internalHeight} [${modeTag}] • BAJAS ${t.enemiesKilled}/${t.enemiesTotal}`;
    this.crosshairEl.classList.toggle('pb-flash', this.playerState.muzzleFlash > 0.25);
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('pb-visible');
    window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.remove('pb-visible');
    }, 2400);
  }

  private syncModeBanner(mode: DeviceInputMode, locked: boolean): void {
    const showPcPrompt =
      mode === 'pc' && !locked && !this.settingsOpen && !this.playerState.isDead;
    this.promptEl.classList.toggle('pb-hidden-prompt', !showPcPrompt);
  }

  private buildSettingsPanel(): HTMLDivElement {
    const panel = document.createElement('div');
    panel.className = 'pb-settings';
    panel.addEventListener('mousedown', (e) => e.stopPropagation());
    panel.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    const settings = this.input.getSettings();

    panel.innerHTML = `
      <div class="pb-set-title">SISTEMA UAC // CONFIGURACIÓN</div>
      <label class="pb-set-row">
        <span>ESCALADO DE RESOLUCIÓN</span>
        <select id="pb-res-select">
          <option value="auto">AUTO (60+ FPS DINÁMICO)</option>
          <option value="retro">RETRO (270p PIXEL-ART)</option>
          <option value="high">ALTA (380p NÍTIDO)</option>
          <option value="performance">RENDIMIENTO (196p MÓVIL)</option>
        </select>
      </label>
      <label class="pb-set-row">
        <span>SENSIBILIDAD RATÓN: <b id="pb-ms-val">${settings.mouseSensitivity.toFixed(1)}x</b></span>
        <input id="pb-ms-range" type="range" min="0.2" max="2.6" step="0.1" value="${settings.mouseSensitivity}" />
      </label>
      <label class="pb-set-row">
        <span>SENSIBILIDAD TÁCTIL: <b id="pb-ts-val">${settings.touchSensitivity.toFixed(1)}x</b></span>
        <input id="pb-ts-range" type="range" min="0.3" max="2.6" step="0.1" value="${settings.touchSensitivity}" />
      </label>
      <button type="button" id="pb-close-set" class="pb-close-btn">VOLVER AL COMBATE</button>
    `;

    const resSelect = panel.querySelector('#pb-res-select') as HTMLSelectElement;
    resSelect.value = settings.resolutionScaleMode;
    resSelect.addEventListener('change', () => {
      this.gameLoop.setResolutionMode(resSelect.value as ResolutionMode);
    });

    const msRange = panel.querySelector('#pb-ms-range') as HTMLInputElement;
    const msVal = panel.querySelector('#pb-ms-val') as HTMLElement;
    msRange.addEventListener('input', () => {
      const v = parseFloat(msRange.value);
      msVal.textContent = `${v.toFixed(1)}x`;
      this.input.updateSettings({ mouseSensitivity: v });
    });

    const tsRange = panel.querySelector('#pb-ts-range') as HTMLInputElement;
    const tsVal = panel.querySelector('#pb-ts-val') as HTMLElement;
    tsRange.addEventListener('input', () => {
      const v = parseFloat(tsRange.value);
      tsVal.textContent = `${v.toFixed(1)}x`;
      this.input.updateSettings({ touchSensitivity: v });
    });

    const closeBtn = panel.querySelector('#pb-close-set') as HTMLButtonElement;
    closeBtn.addEventListener('click', () => {
      this.settingsOpen = false;
      panel.classList.remove('pb-open');
      this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
      if (this.input.getMode() === 'pc' && !this.playerState.isDead) {
        this.input.requestPointerLock();
      }
    });

    return panel;
  }

  private injectStyles(): void {
    if (document.getElementById('pb-hud-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-hud-styles';
    style.textContent = `
      .pb-hud {
        position: absolute;
        inset: 0;
        z-index: 15;
        pointer-events: none;
      }
      .pb-fx-layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
        transition: background 0.05s linear;
      }
      .pb-topbar {
        position: relative;
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        padding: calc(env(safe-area-inset-top, 0px) + 8px)
                 calc(env(safe-area-inset-right, 0px) + 12px)
                 6px
                 calc(env(safe-area-inset-left, 0px) + 12px);
        background: linear-gradient(to bottom, rgba(8, 6, 10, 0.8), rgba(8, 6, 10, 0));
        pointer-events: none;
      }
      .pb-zone {
        font-size: 12px;
        font-weight: 700;
        color: #f0b254;
        letter-spacing: 1px;
        text-shadow: 0 1px 3px #000;
      }
      .pb-stats {
        font-size: 11px;
        color: rgba(215, 225, 218, 0.84);
        margin-top: 2px;
        text-shadow: 0 1px 2px #000;
      }
      .pb-top-right {
        display: flex;
        align-items: center;
        gap: 8px;
        pointer-events: none;
      }
      .pb-wpn-badge {
        font-size: 11px;
        font-weight: 700;
        padding: 4px 8px;
        border: 1px solid rgba(240, 178, 84, 0.45);
        background: rgba(20, 16, 22, 0.7);
        color: #f4d6a0;
        border-radius: 3px;
        pointer-events: none;
      }
      .pb-gear-btn {
        font-family: inherit;
        font-size: 11px;
        font-weight: 700;
        padding: 5px 9px;
        color: #e8e2d9;
        background: rgba(28, 24, 34, 0.82);
        border: 1px solid rgba(220, 205, 190, 0.42);
        border-radius: 3px;
        cursor: pointer;
        pointer-events: auto;
      }
      .pb-gear-btn:hover {
        border-color: #f0b254;
        color: #fff;
      }
      .pb-crosshair {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 12px;
        height: 12px;
        transform: translate(-50%, -50%);
        pointer-events: none;
        transition: opacity 0.15s ease;
      }
      .pb-crosshair::before,
      .pb-crosshair::after {
        content: '';
        position: absolute;
        background: rgba(120, 255, 150, 0.84);
        box-shadow: 0 0 3px rgba(0, 0, 0, 0.9);
      }
      .pb-crosshair::before {
        left: 5px;
        top: 1px;
        width: 2px;
        height: 10px;
      }
      .pb-crosshair::after {
        left: 1px;
        top: 5px;
        width: 10px;
        height: 2px;
      }
      .pb-crosshair.pb-flash::before,
      .pb-crosshair.pb-flash::after {
        background: #ffb84d;
      }

      .pb-hitmarker {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 20px;
        height: 20px;
        transform: translate(-50%, -50%) rotate(45deg) scale(0.8);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.04s ease, transform 0.06s ease;
      }
      .pb-hitmarker::before,
      .pb-hitmarker::after {
        content: '';
        position: absolute;
        background: #ff5238;
        box-shadow: 0 0 4px #ffaa44;
      }
      .pb-hitmarker::before {
        left: 9px;
        top: 0;
        width: 2px;
        height: 20px;
      }
      .pb-hitmarker::after {
        left: 0;
        top: 9px;
        width: 20px;
        height: 2px;
      }
      .pb-hitmarker.pb-hit-on {
        opacity: 1;
        transform: translate(-50%, -50%) rotate(45deg) scale(1.05);
      }

      .pb-toast {
        position: absolute;
        left: 50%;
        top: calc(env(safe-area-inset-top, 0px) + 52px);
        transform: translateX(-50%);
        padding: 5px 12px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.7px;
        color: #95ffb2;
        background: rgba(12, 24, 18, 0.85);
        border: 1px solid rgba(110, 235, 150, 0.55);
        border-radius: 3px;
        text-align: center;
        max-width: 92%;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.16s ease;
      }
      .pb-toast.pb-visible {
        opacity: 1;
      }

      .pb-prompt {
        position: absolute;
        left: 50%;
        top: 22%;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        padding: 10px 18px;
        max-width: 92%;
        background: rgba(12, 10, 16, 0.88);
        border: 1px solid rgba(240, 178, 84, 0.65);
        border-radius: 4px;
        text-align: center;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.72);
        pointer-events: none;
      }
      .pb-prompt strong {
        color: #ff824d;
        font-size: 13px;
        letter-spacing: 0.8px;
      }
      .pb-prompt span {
        font-size: 10.5px;
        color: #dfd7cc;
      }
      .pb-hidden-prompt {
        display: none !important;
      }

      /* Dramatic 0 HP Death Screen (mounted at root above touch zones when dead) */
      .pb-death-screen {
        position: absolute;
        inset: 0;
        z-index: 35;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
      }
      .pb-hidden-death {
        display: none !important;
      }
      .pb-death-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 20px 28px;
        max-width: 90%;
        background: rgba(14, 5, 7, 0.88);
        border: 2px solid rgba(255, 68, 56, 0.78);
        border-radius: 6px;
        box-shadow: 0 12px 38px rgba(0, 0, 0, 0.9);
        text-align: center;
      }
      .pb-death-title {
        font-size: 22px;
        font-weight: 700;
        letter-spacing: 2.5px;
        color: #ff4a3d;
        text-shadow: 0 0 12px rgba(255, 45, 30, 0.65);
      }
      .pb-death-sub {
        font-size: 11.5px;
        font-weight: 700;
        color: #ebd5d0;
        letter-spacing: 0.8px;
      }
      .pb-retry-btn {
        margin-top: 6px;
        padding: 11px 22px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 1px;
        color: #fff;
        background: linear-gradient(to bottom, #c92f22, #851811);
        border: 1.5px solid #ff8c75;
        border-radius: 4px;
        cursor: pointer;
        pointer-events: auto;
        touch-action: manipulation;
        box-shadow: 0 4px 16px rgba(210, 35, 25, 0.5);
      }
      .pb-retry-btn:hover,
      .pb-retry-btn:active {
        filter: brightness(1.2);
        transform: scale(0.98);
      }

      /* Bottom Tactical Combat Status Bar */
      .pb-statusbar {
        position: absolute;
        left: 50%;
        bottom: calc(env(safe-area-inset-bottom, 0px) + 8px);
        transform: translateX(-50%);
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 6px 12px;
        background: rgba(14, 12, 18, 0.84);
        border: 1px solid rgba(190, 175, 160, 0.34);
        border-top: 2px solid rgba(240, 178, 84, 0.55);
        border-radius: 4px;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.65);
        pointer-events: none;
      }
      .pb-stat-cell {
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 58px;
      }
      .pb-ammo-cell {
        min-width: 118px;
        border-left: 1px solid rgba(255, 255, 255, 0.12);
        border-right: 1px solid rgba(255, 255, 255, 0.12);
        padding: 0 10px;
      }
      .pb-stat-lbl {
        font-size: 8.5px;
        letter-spacing: 0.8px;
        color: #b5aba0;
      }
      .pb-stat-num {
        font-size: 17px;
        line-height: 1.1;
        text-shadow: 0 1px 2px #000;
      }
      .pb-hp-ok {
        color: #6eff9b;
      }
      .pb-hp-mid {
        color: #f5b942;
      }
      .pb-hp-low {
        color: #ff4d42;
      }
      .pb-ar-num {
        color: #5cd6ff;
      }
      .pb-am-num {
        color: #ffd166;
      }
      .pb-pool-txt {
        font-size: 8.5px;
        color: #cbc2b8;
        white-space: nowrap;
      }
      .pb-slots-cell {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 3px;
        pointer-events: none;
      }
      .pb-slot-btn {
        width: 22px;
        height: 24px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 700;
        color: rgba(160, 150, 140, 0.42);
        background: rgba(24, 20, 28, 0.7);
        border: 1px solid rgba(150, 140, 130, 0.22);
        border-radius: 2px;
        cursor: pointer;
        pointer-events: auto;
      }
      .pb-slot-btn.pb-slot-unlocked {
        color: #e6ddd0;
        border-color: rgba(220, 200, 175, 0.45);
      }
      .pb-slot-btn.pb-slot-active {
        color: #141016;
        background: #f0b254;
        border-color: #ffe29e;
      }

      .pb-settings {
        position: absolute;
        top: calc(env(safe-area-inset-top, 0px) + 46px);
        right: calc(env(safe-area-inset-right, 0px) + 12px);
        width: min(300px, calc(100vw - 24px));
        padding: 14px;
        background: rgba(15, 12, 20, 0.94);
        border: 1px solid rgba(240, 178, 84, 0.6);
        border-radius: 5px;
        display: none;
        flex-direction: column;
        gap: 12px;
        pointer-events: auto;
        z-index: 36;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.8);
      }
      .pb-settings.pb-open {
        display: flex;
      }
      .pb-set-title {
        font-size: 12px;
        font-weight: 700;
        color: #f0b254;
        border-bottom: 1px solid rgba(240, 178, 84, 0.25);
        padding-bottom: 6px;
      }
      .pb-set-row {
        display: flex;
        flex-direction: column;
        gap: 5px;
        font-size: 11px;
        color: #ddd4c8;
      }
      .pb-set-row select,
      .pb-set-row input[type='range'] {
        width: 100%;
        font-family: inherit;
        font-size: 11px;
        padding: 4px;
        background: #1b1724;
        color: #f2ece4;
        border: 1px solid rgba(220, 200, 180, 0.35);
        accent-color: #f0b254;
      }
      .pb-close-btn {
        font-family: inherit;
        font-size: 11px;
        font-weight: 700;
        padding: 8px;
        background: #9e3122;
        color: #fff;
        border: 1px solid #ff7c5c;
        border-radius: 3px;
        cursor: pointer;
      }

      @media (max-width: 760px) {
        .pb-statusbar {
          gap: 6px;
          padding: 4px 8px;
          bottom: calc(env(safe-area-inset-bottom, 0px) + 4px);
        }
        .pb-stat-cell {
          min-width: 44px;
        }
        .pb-ammo-cell {
          min-width: 74px;
          padding: 0 6px;
        }
        .pb-stat-num {
          font-size: 13.5px;
        }
        .pb-pool-txt {
          display: none;
        }
        .pb-slot-btn {
          width: 19px;
          height: 21px;
          font-size: 10px;
        }
        .pb-death-title {
          font-size: 18px;
        }
      }

      @media (orientation: portrait) and (max-width: 560px) {
        .pb-statusbar {
          top: calc(env(safe-area-inset-top, 0px) + 42px);
          bottom: auto;
        }
        .pb-toast {
          top: calc(env(safe-area-inset-top, 0px) + 88px);
        }
        .pb-zone {
          font-size: 10px;
        }
        .pb-stats {
          font-size: 9px;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
