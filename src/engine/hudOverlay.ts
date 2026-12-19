import { CombatManager } from '../combat/combatManager';
import { ALL_WEAPON_IDS, getAmmoCountForWeapon, WEAPON_SPECS } from '../combat/weapons';
import { EnemyManager } from '../entities/enemyManager';
import { InputManager } from '../input/inputManager';
import {
  CampaignVictorySummary,
  formatTimeMMSS,
  SectorStatsSummary
} from '../levels/campaignManager';
import {
  DamageDirection,
  DevFlags,
  DeviceInputMode,
  InteractionFocus,
  KeyColor,
  PlayerState,
  RenderTelemetry,
  ResolutionMode,
  TerminalLog,
  WeaponId
} from '../types';
import { AutomapOverlay } from './automapRenderer';
import { GameLoop } from './gameLoop';

const KEY_LABEL_ES: Record<KeyColor, string> = {
  blue: 'Azul',
  yellow: 'Amarilla',
  red: 'Roja'
};

export class HudOverlay {
  private readonly topLeftEl: HTMLDivElement;
  private readonly zoneEl: HTMLDivElement;
  private readonly devBadgeEl: HTMLDivElement;
  private readonly statsEl: HTMLDivElement;
  private readonly weaponBadgeEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly settingsPanel: HTMLDivElement;
  private readonly crosshairEl: HTMLDivElement;
  private readonly hitmarkerEl: HTMLDivElement;
  private readonly fxOverlayEl: HTMLDivElement;

  // Contextual Interaction Prompt & Hazard Warning
  private readonly focusPromptEl: HTMLDivElement;
  private readonly hazardBadgeEl: HTMLDivElement;

  // Non-blocking Lore Terminal Readout Card
  private readonly terminalCardEl: HTMLDivElement;
  private readonly terminalTitleEl: HTMLDivElement;
  private readonly terminalBodyEl: HTMLDivElement;
  private terminalTimeout = 0;

  // Dedicated Final Boss Top Bar (OVERLORD MALAKOR)
  private readonly bossBarWrapEl: HTMLDivElement;
  private readonly bossPhaseEl: HTMLDivElement;
  private readonly bossFillEl: HTMLDivElement;
  private readonly bossHpTxtEl: HTMLDivElement;

  // Dramatic 0 HP Death Overlay
  private readonly deathOverlayEl: HTMLDivElement;
  private readonly deathSubEl: HTMLDivElement;

  // Intermission & Campaign Victory Modal Overlays
  private readonly intermissionEl: HTMLDivElement;
  private readonly victoryEl: HTMLDivElement;

  // DOOM Status Bar elements
  private readonly healthValEl: HTMLElement;
  private readonly armorValEl: HTMLElement;
  private readonly keyBlueEl: HTMLElement;
  private readonly keyYellowEl: HTMLElement;
  private readonly keyRedEl: HTMLElement;
  private readonly activeAmmoValEl: HTMLElement;
  private readonly ammoPoolEl: HTMLElement;
  private readonly slotButtons: Map<WeaponId, HTMLButtonElement> = new Map();

  private toastTimeout = 0;
  private settingsOpen = false;
  private devPanelOpen = false;
  private modalOpen = false;

  // Dirty-checking cache
  private lastHealth = -1;
  private lastArmor = -1;
  private lastKeysMask = -1;
  private lastActiveAmmoStr = '';
  private lastPoolStr = '';
  private lastActiveWeapon: WeaponId | -1 = -1;
  private lastUnlockedMask = -1;
  private lastFxCss = '';
  private lastHitmarkerVisible = false;
  private lastDeathVisible = false;
  private lastFocusHtml = '';
  private lastHazardStr = '';
  private lastBossVisible = false;

  constructor(
    container: HTMLElement,
    private readonly input: InputManager,
    private readonly gameLoop: GameLoop,
    private readonly playerState: PlayerState,
    private readonly combat: CombatManager,
    private readonly enemies: EnemyManager,
    private readonly automap: AutomapOverlay
  ) {
    this.injectStyles();

    const hud = document.createElement('div');
    hud.className = 'pb-hud';

    this.fxOverlayEl = document.createElement('div');
    this.fxOverlayEl.className = 'pb-fx-layer';

    // Top telemetry & sector header
    const topBar = document.createElement('div');
    topBar.className = 'pb-topbar';

    const leftInfo = document.createElement('div');
    leftInfo.className = 'pb-top-left';
    this.topLeftEl = leftInfo;

    const zoneRow = document.createElement('div');
    zoneRow.className = 'pb-zone-row';

    this.zoneEl = document.createElement('div');
    this.zoneEl.className = 'pb-zone';
    this.zoneEl.textContent = 'PHOBOS BREACH // SECTOR 01';

    this.devBadgeEl = document.createElement('div');
    this.devBadgeEl.className = 'pb-dev-badges pb-hidden-el';

    zoneRow.append(this.zoneEl, this.devBadgeEl);

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'pb-stats';
    this.statsEl.textContent = '60 FPS • MOTOR 2.5D ACTIVO';

    leftInfo.append(zoneRow, this.statsEl);

    const rightControls = document.createElement('div');
    rightControls.className = 'pb-top-right';

    this.weaponBadgeEl = document.createElement('div');
    this.weaponBadgeEl.className = 'pb-wpn-badge';
    this.weaponBadgeEl.textContent = '[2] PISTOLA';

    const mapBtn = document.createElement('button');
    mapBtn.type = 'button';
    mapBtn.className = 'pb-gear-btn pb-ui-btn';
    mapBtn.title = 'Abrir Automapa Táctico [Tab]';
    mapBtn.textContent = '🗺 MAPA';

    const gearBtn = document.createElement('button');
    gearBtn.type = 'button';
    gearBtn.className = 'pb-gear-btn pb-ui-btn';
    gearBtn.title = 'Configuración de Motor y Sensibilidad';
    gearBtn.textContent = '⚙ OPCIONES';

    rightControls.append(this.weaponBadgeEl, mapBtn, gearBtn);
    topBar.append(leftInfo, rightControls);

    // Colossal Final Boss Health & Phase Bar
    this.bossBarWrapEl = document.createElement('div');
    this.bossBarWrapEl.className = 'pb-boss-wrap pb-hidden-el';
    this.bossBarWrapEl.innerHTML = `
      <div class="pb-boss-hdr">
        <span class="pb-boss-name">☠ OVERLORD MALAKOR</span>
        <span id="pb-boss-phase" class="pb-boss-phase">FASE I</span>
      </div>
      <div class="pb-boss-track">
        <div id="pb-boss-fill" class="pb-boss-fill"></div>
        <span id="pb-boss-hp" class="pb-boss-hp">2200 / 2200</span>
      </div>
    `;
    this.bossPhaseEl = this.bossBarWrapEl.querySelector('#pb-boss-phase') as HTMLDivElement;
    this.bossFillEl = this.bossBarWrapEl.querySelector('#pb-boss-fill') as HTMLDivElement;
    this.bossHpTxtEl = this.bossBarWrapEl.querySelector('#pb-boss-hp') as HTMLDivElement;

    // Crosshair, Hitmarker & Contextual Focus Prompt
    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'pb-crosshair';

    this.hitmarkerEl = document.createElement('div');
    this.hitmarkerEl.className = 'pb-hitmarker';

    this.focusPromptEl = document.createElement('div');
    this.focusPromptEl.className = 'pb-focus-prompt pb-hidden-el';

    this.hazardBadgeEl = document.createElement('div');
    this.hazardBadgeEl.className = 'pb-hazard-pill pb-hidden-el';

    // Non-blocking CRT Terminal Story Card (pointer-events: none so mouse lock is never lost!)
    this.terminalCardEl = document.createElement('div');
    this.terminalCardEl.className = 'pb-term-card pb-hidden-el';
    this.terminalCardEl.innerHTML = `
      <div id="pb-term-title" class="pb-term-title"></div>
      <div id="pb-term-body" class="pb-term-body"></div>
      <div class="pb-term-foot">TRANSMISIÓN UAC // SE CIERRA AUTOMÁTICAMENTE</div>
    `;
    this.terminalTitleEl = this.terminalCardEl.querySelector('#pb-term-title') as HTMLDivElement;
    this.terminalBodyEl = this.terminalCardEl.querySelector('#pb-term-body') as HTMLDivElement;

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'pb-toast';

    this.promptEl = document.createElement('div');
    this.promptEl.className = 'pb-prompt';
    this.promptEl.innerHTML =
      '<strong>Clic en el juego para capturar ratón · ESC para soltar</strong>' +
      '<span>WASD Mover · Clic Izq / F Disparar · E / Espacio Interactuar · Tab Automapa · 1–6 Armas</span>';

    // Dramatic 0 HP Death Screen
    this.deathOverlayEl = document.createElement('div');
    this.deathOverlayEl.className = 'pb-death-screen pb-hidden-death';
    this.deathOverlayEl.innerHTML = `
      <div class="pb-death-card pb-modal-card">
        <div class="pb-death-title">SEÑAL VITAL PERDIDA</div>
        <div id="pb-death-sub" class="pb-death-sub">ABATIDO EN COMBATE</div>
        <button type="button" id="pb-retry-btn" class="pb-retry-btn pb-ui-btn">↻ REINTENTAR SECTOR [R]</button>
      </div>
    `;
    this.deathSubEl = this.deathOverlayEl.querySelector('#pb-death-sub') as HTMLDivElement;
    const retryBtn = this.deathOverlayEl.querySelector('#pb-retry-btn') as HTMLButtonElement;
    this.bindActionBtn(retryBtn, () => this.gameLoop.restartMission());

    // Intermission Screen (Sector Completion Transition)
    this.intermissionEl = document.createElement('div');
    this.intermissionEl.className = 'pb-modal-overlay pb-hidden-el';

    // Campaign Final Victory Screen
    this.victoryEl = document.createElement('div');
    this.victoryEl.className = 'pb-modal-overlay pb-hidden-el';

    // Bottom Tactical Combat Status Bar (now with B/Y/R Keycard indicators!)
    const statusBar = document.createElement('div');
    statusBar.className = 'pb-statusbar';
    statusBar.innerHTML = `
      <div class="pb-stat-cell">
        <span class="pb-stat-lbl">SALUD</span>
        <strong id="pb-hp-val" class="pb-stat-num pb-hp-ok">100%</strong>
      </div>
      <div class="pb-stat-cell">
        <span class="pb-stat-lbl">ARMADURA</span>
        <strong id="pb-ar-val" class="pb-stat-num pb-ar-num">25%</strong>
      </div>
      <div class="pb-keys-cell" title="Tarjetas de Acceso">
        <span id="pb-k-blue" class="pb-key-chip pb-k-b">A</span>
        <span id="pb-k-yellow" class="pb-key-chip pb-k-y">M</span>
        <span id="pb-k-red" class="pb-key-chip pb-k-r">R</span>
      </div>
      <div class="pb-stat-cell pb-ammo-cell">
        <span class="pb-stat-lbl">MUNICIÓN</span>
        <strong id="pb-am-val" class="pb-stat-num pb-am-num">60</strong>
        <small id="pb-pool-val" class="pb-pool-txt">BAL 60 · CRT 10 · CÉL 0</small>
      </div>
      <div class="pb-slots-cell" id="pb-slots-wrap"></div>
    `;

    this.healthValEl = statusBar.querySelector('#pb-hp-val') as HTMLElement;
    this.armorValEl = statusBar.querySelector('#pb-ar-val') as HTMLElement;
    this.keyBlueEl = statusBar.querySelector('#pb-k-blue') as HTMLElement;
    this.keyYellowEl = statusBar.querySelector('#pb-k-yellow') as HTMLElement;
    this.keyRedEl = statusBar.querySelector('#pb-k-red') as HTMLElement;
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
      this.bossBarWrapEl,
      this.crosshairEl,
      this.hitmarkerEl,
      this.focusPromptEl,
      this.hazardBadgeEl,
      this.terminalCardEl,
      this.toastEl,
      this.promptEl,
      statusBar
    );
    container.append(
      hud,
      this.deathOverlayEl,
      this.intermissionEl,
      this.victoryEl,
      this.settingsPanel
    );

    this.bindActionBtn(mapBtn, () => {
      this.automap.toggle();
    });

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
  }

  /** Displays non-blocking story log card without pausing or releasing Pointer Lock */
  showTerminalLog(log: TerminalLog): void {
    this.terminalTitleEl.textContent = `▣ ${log.title}`;
    this.terminalBodyEl.textContent = log.body;
    this.terminalCardEl.classList.remove('pb-hidden-el');
    window.clearTimeout(this.terminalTimeout);
    this.terminalTimeout = window.setTimeout(() => {
      this.terminalCardEl.classList.add('pb-hidden-el');
    }, 7800);
  }

  hideTerminalLog(): void {
    window.clearTimeout(this.terminalTimeout);
    this.terminalCardEl.classList.add('pb-hidden-el');
  }

  /** Opens Sector Completion Intermission Screen */
  showIntermission(
    stats: SectorStatsSummary,
    nextBriefing: string,
    onContinue: () => void
  ): void {
    this.modalOpen = true;
    this.hideTerminalLog();
    this.automap.setOpen(false);
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    this.intermissionEl.innerHTML = `
      <div class="pb-inter-card pb-modal-card">
        <div class="pb-inter-tag">TRANSMISIÓN UAC // SECTOR ASEGURADO</div>
        <div class="pb-inter-title">${stats.levelTitle}</div>
        <div class="pb-inter-grid">
          <div class="pb-inter-stat"><span>HOSTILES ELIMINADOS</span><strong>${stats.killPct}% (${stats.kills}/${stats.totalEnemies})</strong></div>
          <div class="pb-inter-stat"><span>SUMINISTROS RECOGIDOS</span><strong>${stats.itemPct}% (${stats.items}/${stats.totalItems})</strong></div>
          <div class="pb-inter-stat"><span>SECRETOS DESCUBIERTOS</span><strong>${stats.secretPct}% (${stats.secrets}/${stats.totalSecrets})</strong></div>
          <div class="pb-inter-stat"><span>TIEMPO DE OPERACIÓN</span><strong>${formatTimeMMSS(stats.timeSec)}</strong></div>
        </div>
        <div class="pb-inter-lore">${nextBriefing}</div>
        <button type="button" id="pb-next-lvl-btn" class="pb-next-btn pb-ui-btn">▶ DESPLEGAR EN SIGUIENTE SECTOR [ENTER / ESPACIO]</button>
      </div>
    `;
    this.intermissionEl.classList.remove('pb-hidden-el');
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());

    const nextBtn = this.intermissionEl.querySelector('#pb-next-lvl-btn') as HTMLButtonElement;
    this.bindActionBtn(nextBtn, () => {
      this.hideModals();
      onContinue();
    });
  }

  /** Opens Final Campaign Victory Screen after destroying Overlord Malakor */
  showVictory(summary: CampaignVictorySummary, onNewCampaign: () => void): void {
    this.modalOpen = true;
    this.hideTerminalLog();
    this.automap.setOpen(false);
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    this.victoryEl.innerHTML = `
      <div class="pb-inter-card pb-victory-card pb-modal-card">
        <div class="pb-inter-tag" style="color:#78ffaa">OPERACIÓN COMPLETADA // BRECHA DE FOBOS CERRADA</div>
        <div class="pb-inter-title" style="color:#ffd166">¡VICTORIA EN PHOBOS BREACH!</div>
        <div class="pb-inter-grid">
          <div class="pb-inter-stat"><span>BAJAS DE CAMPAÑA</span><strong>${summary.killPct}% (${summary.totalKills}/${summary.totalEnemies})</strong></div>
          <div class="pb-inter-stat"><span>SUMINISTROS TOTALES</span><strong>${summary.itemPct}% (${summary.totalItems}/${summary.maxItems})</strong></div>
          <div class="pb-inter-stat"><span>SECRETOS TOTALES</span><strong>${summary.secretPct}% (${summary.totalSecrets}/${summary.maxSecrets})</strong></div>
          <div class="pb-inter-stat"><span>TIEMPO TOTAL</span><strong>${formatTimeMMSS(summary.totalTimeSec)}</strong></div>
        </div>
        <div class="pb-inter-lore">${summary.epilogueText}</div>
        <button type="button" id="pb-new-camp-btn" class="pb-next-btn pb-ui-btn">↻ INICIAR NUEVA CAMPAÑA</button>
      </div>
    `;
    this.victoryEl.classList.remove('pb-hidden-el');
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());

    const btn = this.victoryEl.querySelector('#pb-new-camp-btn') as HTMLButtonElement;
    this.bindActionBtn(btn, () => {
      this.hideModals();
      onNewCampaign();
    });
  }

  hideModals(): void {
    this.modalOpen = false;
    this.intermissionEl.classList.add('pb-hidden-el');
    this.victoryEl.classList.add('pb-hidden-el');
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
  }

  /** Exposes top-left HUD corner for the hidden 5-rapid-tap mobile/PC developer gesture */
  getTopLeftElement(): HTMLElement {
    return this.topLeftEl;
  }

  /** Hides PC pointer-lock prompt cleanly while Developer Panel is open */
  setDevPanelOpen(open: boolean): void {
    this.devPanelOpen = open;
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
  }

  /** Reports whether any modal or settings overlay currently needs a visible mouse cursor */
  hasBlockingOverlayOpen(): boolean {
    return this.modalOpen || this.settingsOpen;
  }

  /** Displays discreet golden [DEV: GOD] (and AMMO/NOCLIP) HUD badges only when active */
  updateDevFlags(flags: DevFlags): void {
    const tags: string[] = [];
    if (flags.godMode) tags.push('[DEV: GOD]');
    if (flags.infiniteAmmo) tags.push('[DEV: AMMO]');
    if (flags.noclip) tags.push('[DEV: NOCLIP]');

    if (tags.length === 0) {
      this.devBadgeEl.textContent = '';
      this.devBadgeEl.classList.add('pb-hidden-el');
    } else {
      this.devBadgeEl.textContent = tags.join(' ');
      this.devBadgeEl.classList.remove('pb-hidden-el');
    }
  }

  syncFrameHud(focus: InteractionFocus | null = null): void {
    const p = this.playerState;
    const fx = this.combat.screenFx;
    const wpn = this.combat.weaponState.activeWeapon;
    const bossInfo = this.combat.bossHudInfo;

    // 1. Dramatic Death Screen Toggle
    const showDeath = p.isDead && p.deathTimer > 0.22 && !this.modalOpen;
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

    // 2. Final Boss Top Health & Phase Bar
    const showBoss = bossInfo.visible && !this.modalOpen;
    if (showBoss !== this.lastBossVisible) {
      this.lastBossVisible = showBoss;
      this.bossBarWrapEl.classList.toggle('pb-hidden-el', !showBoss);
    }
    if (showBoss) {
      this.bossPhaseEl.textContent = bossInfo.phaseLabel;
      const pct = Math.max(0, Math.min(100, (bossInfo.hp / bossInfo.maxHp) * 100));
      this.bossFillEl.style.width = `${pct.toFixed(1)}%`;
      this.bossHpTxtEl.textContent = `${Math.ceil(bossInfo.hp)} / ${bossInfo.maxHp}`;
    }

    // 3. Contextual Interaction Prompt
    const promptHtml = !p.isDead && !this.modalOpen ? this.buildFocusPromptHtml(focus) : '';
    if (promptHtml !== this.lastFocusHtml) {
      this.lastFocusHtml = promptHtml;
      if (promptHtml) {
        this.focusPromptEl.innerHTML = promptHtml;
        this.focusPromptEl.classList.remove('pb-hidden-el');
      } else {
        this.focusPromptEl.classList.add('pb-hidden-el');
      }
    }

    // 4. Environmental Hazard Warning Pill
    const haz = !p.isDead && !this.modalOpen ? this.combat.activeFloorHazard : null;
    const hazStr =
      haz === 'lava'
        ? '⚠ MAGMA VOLCÁNICO // DAÑO TÉRMICO'
        : haz === 'acid'
          ? '⚠ SUELO TÓXICO // DAÑO RADIACTIVO'
          : '';
    if (hazStr !== this.lastHazardStr) {
      this.lastHazardStr = hazStr;
      this.hazardBadgeEl.textContent = hazStr;
      this.hazardBadgeEl.classList.toggle('pb-hidden-el', !hazStr);
    }

    // 5. Hitmarker visibility
    const showHit = fx.hitmarkerTimer > 0 && !p.isDead;
    if (showHit !== this.lastHitmarkerVisible) {
      this.lastHitmarkerVisible = showHit;
      this.hitmarkerEl.classList.toggle('pb-hit-on', showHit);
    }

    // 6. Fullscreen VFX Tint (Death / Directional Red / BFG / Pickup / Boss Phase 3 Fury Pulse!)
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
    } else if (bossInfo.furyPulse > 0.01) {
      const a = bossInfo.furyPulse.toFixed(3);
      bgCss = `radial-gradient(circle, transparent 45%, rgba(195, 12, 22, ${a}) 100%)`;
    }
    if (bgCss !== this.lastFxCss) {
      this.lastFxCss = bgCss;
      this.fxOverlayEl.style.background = bgCss || 'transparent';
    }

    // 7. Health, Armor & Keycards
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

    const keysMask =
      (p.keys.blue ? 1 : 0) | (p.keys.yellow ? 2 : 0) | (p.keys.red ? 4 : 0);
    if (keysMask !== this.lastKeysMask) {
      this.lastKeysMask = keysMask;
      this.keyBlueEl.classList.toggle('pb-key-on', p.keys.blue);
      this.keyYellowEl.classList.toggle('pb-key-on', p.keys.yellow);
      this.keyRedEl.classList.toggle('pb-key-on', p.keys.red);
    }

    // 8. Active ammo & ammo pool
    const devInfAmmo = this.combat.getDevFlags().infiniteAmmo;
    const activeCount = getAmmoCountForWeapon(wpn, p.ammo);
    const activeStr = activeCount === null || devInfAmmo ? '∞' : String(activeCount);
    if (activeStr !== this.lastActiveAmmoStr) {
      this.lastActiveAmmoStr = activeStr;
      this.activeAmmoValEl.textContent = activeStr;
    }

    const poolStr = `BAL ${p.ammo.bullets} · CRT ${p.ammo.shells} · CÉL ${p.ammo.cells}`;
    if (poolStr !== this.lastPoolStr) {
      this.lastPoolStr = poolStr;
      this.ammoPoolEl.textContent = poolStr;
    }

    // 9. Weapon slots [1..6]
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
        btn.classList.toggle('pb-slot-unlocked', p.unlockedWeapons[wid]);
        btn.classList.toggle('pb-slot-active', wid === wpn);
      }
    }
  }

  private buildFocusPromptHtml(focus: InteractionFocus | null): string {
    if (!focus) return '';
    const keyVerb = this.input.getMode() === 'touch' ? '[USAR]' : '[E]';

    switch (focus.kind) {
      case 'door':
        return `<span class="pb-fp-ok">${keyVerb} Abrir puerta</span>`;
      case 'key_door': {
        const label = focus.keyColor ? KEY_LABEL_ES[focus.keyColor] : '';
        return `<span class="pb-fp-ok">${keyVerb} Abrir puerta ${label}</span>`;
      }
      case 'locked_door': {
        const c = focus.keyColor ?? 'blue';
        const col =
          c === 'blue' ? '#58a8ff' : c === 'yellow' ? '#ffd43b' : '#ff524f';
        return `<span style="color:${col}">🔒 Requiere Tarjeta ${KEY_LABEL_ES[c]}</span>`;
      }
      case 'terminal':
        return `<span class="pb-fp-term">${keyVerb} Leer terminal</span>`;
      case 'exit':
        return `<span class="pb-fp-exit">${keyVerb} Activar esclusa de salida</span>`;
      case 'secret':
        // Keep secret walls subtle unless inspecting nose-to-wall!
        return focus.dist <= 1.12
          ? `<span class="pb-fp-sec">${keyVerb} Examinar muro</span>`
          : '';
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
    }, 2600);
  }

  private bindActionBtn(btn: HTMLButtonElement, fn: () => void): void {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    btn.addEventListener(
      'touchend',
      (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        fn();
      },
      { passive: false }
    );
  }

  private syncModeBanner(mode: DeviceInputMode, locked: boolean): void {
    const showPcPrompt =
      mode === 'pc' &&
      !locked &&
      !this.settingsOpen &&
      !this.devPanelOpen &&
      !this.modalOpen &&
      !this.playerState.isDead;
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
      <button type="button" id="pb-close-set" class="pb-close-btn pb-ui-btn">VOLVER AL COMBATE</button>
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
      if (this.input.getMode() === 'pc' && !this.playerState.isDead && !this.modalOpen) {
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
      .pb-hidden-el {
        display: none !important;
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
        background: linear-gradient(to bottom, rgba(8, 6, 10, 0.82), rgba(8, 6, 10, 0));
        pointer-events: none;
      }
      .pb-top-left {
        pointer-events: auto;
        user-select: none;
        -webkit-user-select: none;
        -webkit-tap-highlight-color: transparent;
        touch-action: manipulation;
        cursor: default;
      }
      .pb-zone-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
      .pb-zone {
        font-size: 12px;
        font-weight: 700;
        color: #f0b254;
        letter-spacing: 1px;
        text-shadow: 0 1px 3px #000;
      }
      .pb-dev-badges {
        font-size: 10px;
        font-weight: 800;
        color: #ffd166;
        background: rgba(52, 38, 10, 0.78);
        border: 1px solid rgba(255, 209, 102, 0.72);
        border-radius: 3px;
        padding: 1px 5px;
        letter-spacing: 0.7px;
        text-shadow: 0 1px 2px #000;
        box-shadow: 0 0 8px rgba(255, 209, 102, 0.28);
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
        gap: 6px;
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
        padding: 5px 8px;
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

      /* Dedicated Top Boss Health & Phase Bar */
      .pb-boss-wrap {
        position: absolute;
        left: 50%;
        top: calc(env(safe-area-inset-top, 0px) + 46px);
        transform: translateX(-50%);
        width: min(440px, 88vw);
        padding: 6px 10px;
        background: rgba(16, 6, 10, 0.88);
        border: 1.5px solid rgba(255, 72, 62, 0.72);
        border-radius: 4px;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.8);
        pointer-events: none;
      }
      .pb-boss-hdr {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 11px;
        font-weight: 700;
        margin-bottom: 4px;
      }
      .pb-boss-name {
        color: #ff5c4d;
        letter-spacing: 1.2px;
      }
      .pb-boss-phase {
        color: #ffd166;
        font-size: 9.5px;
      }
      .pb-boss-track {
        position: relative;
        height: 13px;
        background: #1c0b10;
        border: 1px solid rgba(255, 120, 100, 0.35);
        border-radius: 2px;
        overflow: hidden;
      }
      .pb-boss-fill {
        height: 100%;
        width: 100%;
        background: linear-gradient(to right, #9e1915, #ff3d2e, #ffb03b);
        transition: width 0.08s linear;
      }
      .pb-boss-hp {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 9.5px;
        font-weight: 700;
        color: #fff;
        text-shadow: 0 1px 2px #000;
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

      /* Contextual Look-At Prompt below Crosshair */
      .pb-focus-prompt {
        position: absolute;
        left: 50%;
        top: calc(50% + 22px);
        transform: translateX(-50%);
        padding: 4px 10px;
        font-size: 11.5px;
        font-weight: 700;
        letter-spacing: 0.5px;
        background: rgba(10, 12, 16, 0.82);
        border: 1px solid rgba(220, 210, 195, 0.38);
        border-radius: 3px;
        white-space: nowrap;
        text-shadow: 0 1px 2px #000;
        pointer-events: none;
      }
      .pb-fp-ok {
        color: #f4e8d8;
      }
      .pb-fp-term {
        color: #6effb8;
      }
      .pb-fp-exit {
        color: #ffd166;
      }
      .pb-fp-sec {
        color: #d8c8a8;
      }

      /* Environmental Floor Hazard Badge */
      .pb-hazard-pill {
        position: absolute;
        left: 50%;
        bottom: calc(env(safe-area-inset-bottom, 0px) + 66px);
        transform: translateX(-50%);
        padding: 3px 10px;
        font-size: 10.5px;
        font-weight: 700;
        color: #fff2a6;
        background: rgba(165, 32, 16, 0.84);
        border: 1px solid #ff8c52;
        border-radius: 3px;
        pointer-events: none;
      }

      /* Non-Blocking CRT Terminal Story Card */
      .pb-term-card {
        position: absolute;
        left: calc(env(safe-area-inset-left, 0px) + 14px);
        top: calc(env(safe-area-inset-top, 0px) + 56px);
        width: min(330px, 84vw);
        padding: 10px 12px;
        background: rgba(8, 22, 16, 0.9);
        border: 1.5px solid rgba(85, 240, 150, 0.65);
        border-left: 4px solid #55f096;
        border-radius: 4px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.8);
        pointer-events: none;
      }
      .pb-term-title {
        font-size: 11px;
        font-weight: 700;
        color: #7dffb3;
        margin-bottom: 5px;
        letter-spacing: 0.6px;
      }
      .pb-term-body {
        font-size: 11px;
        line-height: 1.42;
        color: #d6f7e2;
      }
      .pb-term-foot {
        margin-top: 6px;
        font-size: 8.5px;
        color: rgba(130, 220, 165, 0.7);
      }

      .pb-toast {
        position: absolute;
        left: 50%;
        top: calc(env(safe-area-inset-top, 0px) + 92px);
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

      /* Death, Intermission & Victory Modals */
      .pb-death-screen,
      .pb-modal-overlay {
        position: absolute;
        inset: 0;
        z-index: 35;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
      }
      .pb-modal-overlay {
        background: rgba(6, 5, 10, 0.76);
        pointer-events: auto;
      }
      .pb-hidden-death {
        display: none !important;
      }
      .pb-death-card,
      .pb-inter-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 20px 26px;
        width: min(490px, 92vw);
        background: rgba(14, 10, 18, 0.95);
        border: 2px solid rgba(240, 178, 84, 0.75);
        border-radius: 6px;
        box-shadow: 0 14px 42px rgba(0, 0, 0, 0.92);
        text-align: center;
        pointer-events: auto;
      }
      .pb-death-card {
        width: auto;
        background: rgba(14, 5, 7, 0.9);
        border-color: rgba(255, 68, 56, 0.78);
      }
      .pb-victory-card {
        border-color: rgba(110, 255, 160, 0.82);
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
      .pb-inter-tag {
        font-size: 10.5px;
        font-weight: 700;
        color: #f0b254;
        letter-spacing: 1.2px;
      }
      .pb-inter-title {
        font-size: 19px;
        font-weight: 700;
        color: #fff3df;
        letter-spacing: 1.4px;
      }
      .pb-inter-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8px;
        width: 100%;
        margin: 4px 0;
      }
      .pb-inter-stat {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 7px 8px;
        background: rgba(26, 22, 34, 0.85);
        border: 1px solid rgba(220, 200, 175, 0.22);
        border-radius: 4px;
      }
      .pb-inter-stat span {
        font-size: 9px;
        color: #b8afa4;
      }
      .pb-inter-stat strong {
        font-size: 13.5px;
        color: #78ffaa;
      }
      .pb-inter-lore {
        font-size: 11.5px;
        line-height: 1.48;
        color: #dfd7cc;
        padding: 8px 10px;
        background: rgba(8, 7, 12, 0.65);
        border-left: 3px solid #f0b254;
        text-align: left;
        width: 100%;
      }
      .pb-retry-btn,
      .pb-next-btn {
        margin-top: 6px;
        padding: 11px 20px;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: 0.9px;
        color: #fff;
        background: linear-gradient(to bottom, #c92f22, #851811);
        border: 1.5px solid #ff8c75;
        border-radius: 4px;
        cursor: pointer;
        pointer-events: auto;
        touch-action: manipulation;
      }
      .pb-next-btn {
        width: 100%;
        background: linear-gradient(to bottom, #248f4e, #155c31);
        border-color: #78ffaa;
      }
      .pb-retry-btn:hover,
      .pb-next-btn:hover {
        filter: brightness(1.18);
      }

      /* Bottom Tactical Combat Status Bar */
      .pb-statusbar {
        position: absolute;
        left: 50%;
        bottom: calc(env(safe-area-inset-bottom, 0px) + 8px);
        transform: translateX(-50%);
        display: flex;
        align-items: center;
        gap: 9px;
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
        min-width: 54px;
      }
      .pb-keys-cell {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 0 4px;
      }
      .pb-key-chip {
        width: 15px;
        height: 11px;
        font-size: 8px;
        line-height: 11px;
        text-align: center;
        font-weight: 700;
        border-radius: 2px;
        opacity: 0.2;
        border: 1px solid rgba(255, 255, 255, 0.25);
      }
      .pb-k-b {
        background: #2b82ff;
        color: #fff;
      }
      .pb-k-y {
        background: #f5c422;
        color: #111;
      }
      .pb-k-r {
        background: #f0322e;
        color: #fff;
      }
      .pb-key-chip.pb-key-on {
        opacity: 1;
        box-shadow: 0 0 6px currentColor;
      }
      .pb-ammo-cell {
        min-width: 112px;
        border-left: 1px solid rgba(255, 255, 255, 0.12);
        border-right: 1px solid rgba(255, 255, 255, 0.12);
        padding: 0 9px;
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
          gap: 5px;
          padding: 4px 7px;
          bottom: calc(env(safe-area-inset-bottom, 0px) + 4px);
        }
        .pb-stat-cell {
          min-width: 40px;
        }
        .pb-ammo-cell {
          min-width: 64px;
          padding: 0 5px;
        }
        .pb-stat-num {
          font-size: 13px;
        }
        .pb-pool-txt {
          display: none;
        }
        .pb-slot-btn {
          width: 18px;
          height: 20px;
          font-size: 9.5px;
        }
        .pb-inter-title {
          font-size: 15px;
        }
      }

      @media (orientation: portrait) and (max-width: 560px) {
        .pb-statusbar {
          top: calc(env(safe-area-inset-top, 0px) + 42px);
          bottom: auto;
        }
        .pb-boss-wrap {
          top: calc(env(safe-area-inset-top, 0px) + 84px);
        }
        .pb-toast {
          top: calc(env(safe-area-inset-top, 0px) + 128px);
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
