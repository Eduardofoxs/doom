import { ProceduralSoundEngine } from '../audio/soundEngine';
import { CombatManager } from '../combat/combatManager';
import { ALL_WEAPON_IDS, getAmmoCountForWeapon, WEAPON_SPECS } from '../combat/weapons';
import { AutomapOverlay } from '../engine/automapRenderer';
import { GameLoop } from '../engine/gameLoop';
import { EnemyManager } from '../entities/enemyManager';
import { InputManager } from '../input/inputManager';
import {
  CampaignVictorySummary,
  formatTimeMMSS,
  SectorStatsSummary
} from '../levels/campaignManager';
import { RadioTransmission } from '../story/radioStory';
import {
  DamageDirection,
  DevFlags,
  DeviceInputMode,
  InteractionFocus,
  KeyColor,
  PlayerState,
  RenderTelemetry,
  TerminalLog,
  WeaponId
} from '../types';
import { renderEasterEggAttachment } from './easterEggRenderer';
import { MateoRadioPanel } from './mateoRadioPanel';
import { PortraitRenderer } from './portraitRenderer';

const KEY_LABEL_ES: Record<KeyColor, string> = {
  blue: 'Azul',
  yellow: 'Amarilla',
  red: 'Roja'
};

export interface HudActionCallbacks {
  onRequestPause: () => void;
  onReturnToMainMenu: () => void;
}

/**
 * Modernized Classic DOOM HUD (Responsive for PC Desktop, Hybrid Laptops & Mobile Phones).
 * Features a compact non-overlapping bottom status bar with Health, Armor, Illuminated Keycard
 * icons, Active Ammo, and an animated procedural pixel-art Protagonist Portrait.
 */
export class HudController {
  private readonly hudRootEl: HTMLDivElement;
  private readonly topLeftEl: HTMLDivElement;
  private readonly zoneEl: HTMLDivElement;
  private readonly devBadgeEl: HTMLDivElement;
  private readonly statsEl: HTMLDivElement;
  private readonly weaponBadgeEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly crosshairEl: HTMLDivElement;
  private readonly hitmarkerEl: HTMLDivElement;
  private readonly headshotTagEl: HTMLDivElement;
  private readonly vignetteEl: HTMLDivElement;
  private readonly veinsEl: HTMLDivElement;
  private readonly visorCanvas: HTMLCanvasElement;
  private readonly visorCtx: CanvasRenderingContext2D | null;
  private readonly fxOverlayEl: HTMLDivElement;

  private readonly focusPromptEl: HTMLDivElement;
  private readonly hazardBadgeEl: HTMLDivElement;

  private readonly terminalCardEl: HTMLDivElement;
  private readonly terminalTitleEl: HTMLDivElement;
  private readonly terminalArtWrapEl: HTMLDivElement;
  private readonly terminalArtCanvas: HTMLCanvasElement;
  private readonly terminalBodyEl: HTMLDivElement;
  private terminalTimeout = 0;

  private readonly radioPanel: MateoRadioPanel;

  private readonly bossBarWrapEl: HTMLDivElement;
  private readonly bossPhaseEl: HTMLDivElement;
  private readonly bossFillEl: HTMLDivElement;
  private readonly bossHpTxtEl: HTMLDivElement;

  private readonly deathOverlayEl: HTMLDivElement;
  private readonly deathSubEl: HTMLDivElement;

  private readonly intermissionEl: HTMLDivElement;
  private readonly victoryEl: HTMLDivElement;

  // Classic Modernized Bottom Status Bar Elements
  private readonly portrait: PortraitRenderer;
  private readonly healthValEl: HTMLElement;
  private readonly armorValEl: HTMLElement;
  private readonly keyBlueEl: HTMLElement;
  private readonly keyYellowEl: HTMLElement;
  private readonly keyRedEl: HTMLElement;
  private readonly activeAmmoValEl: HTMLElement;
  private readonly ammoPoolEl: HTMLElement;
  private readonly slotButtons: Map<WeaponId, HTMLButtonElement> = new Map();

  private toastTimeout = 0;
  private hudVisible = false;
  private pausedOpen = false;
  private devPanelOpen = false;
  private modalOpen = false;
  private cinematicActive = false;
  private showFps = true;
  private lastTelemetry: RenderTelemetry | null = null;
  private lastPortraitSyncMs = performance.now();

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
  private lastHitmarkerCrit = false;
  private lastHeadshotVisible = false;
  private lastDeathVisible = false;
  private lastFocusHtml = '';
  private lastHazardStr = '';
  private lastBossVisible = false;
  private lastVisorHadDrops = false;
  private lastVeinsOpacity = '';

  constructor(
    container: HTMLElement,
    private readonly input: InputManager,
    private readonly gameLoop: GameLoop,
    private readonly playerState: PlayerState,
    private readonly combat: CombatManager,
    private readonly enemies: EnemyManager,
    private readonly automap: AutomapOverlay,
    private readonly sound: ProceduralSoundEngine,
    private readonly callbacks: HudActionCallbacks
  ) {
    this.injectStyles();

    const hud = document.createElement('div');
    hud.className = 'pb-hud pb-hidden-el';
    this.hudRootEl = hud;

    this.fxOverlayEl = document.createElement('div');
    this.fxOverlayEl.className = 'pb-fx-layer';

    // Permanent oppressive horror vignette + low-health (<35%) pulsing blood veins + visor blood droplets
    this.vignetteEl = document.createElement('div');
    this.vignetteEl.className = 'pb-horror-vignette';

    this.veinsEl = document.createElement('div');
    this.veinsEl.className = 'pb-blood-veins';

    this.visorCanvas = document.createElement('canvas');
    this.visorCanvas.width = 960;
    this.visorCanvas.height = 540;
    this.visorCanvas.className = 'pb-visor-blood';
    this.visorCtx = this.visorCanvas.getContext('2d');
    this.syncVisorCanvasDpr();
    window.addEventListener('resize', () => this.syncVisorCanvasDpr());

    // Top telemetry, map & pause bar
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
    this.showFps = this.input.getSettings().showFps;
    this.renderStatsLine();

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

    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'pb-gear-btn pb-pause-top-btn pb-ui-btn';
    pauseBtn.title = 'Menú de Pausa y Ajustes [ESC]';
    pauseBtn.textContent = '⏸ PAUSA';

    rightControls.append(this.weaponBadgeEl, mapBtn, pauseBtn);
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

    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'pb-crosshair';

    this.hitmarkerEl = document.createElement('div');
    this.hitmarkerEl.className = 'pb-hitmarker';

    this.headshotTagEl = document.createElement('div');
    this.headshotTagEl.className = 'pb-headshot-tag';
    this.headshotTagEl.textContent = '☠ HEADSHOT';

    this.focusPromptEl = document.createElement('div');
    this.focusPromptEl.className = 'pb-focus-prompt pb-hidden-el';

    this.hazardBadgeEl = document.createElement('div');
    this.hazardBadgeEl.className = 'pb-hazard-pill pb-hidden-el';

    this.terminalCardEl = document.createElement('div');
    this.terminalCardEl.className = 'pb-term-card pb-hidden-el';
    this.terminalCardEl.innerHTML = `
      <div id="pb-term-title" class="pb-term-title"></div>
      <div id="pb-term-art" class="pb-term-art-wrap pb-hidden-el"></div>
      <div id="pb-term-body" class="pb-term-body"></div>
      <div class="pb-term-foot">TRANSMISIÓN UAC // SE CIERRA AUTOMÁTICAMENTE</div>
    `;
    this.terminalTitleEl = this.terminalCardEl.querySelector('#pb-term-title') as HTMLDivElement;
    this.terminalArtWrapEl = this.terminalCardEl.querySelector('#pb-term-art') as HTMLDivElement;
    this.terminalArtCanvas = document.createElement('canvas');
    this.terminalArtCanvas.className = 'pb-term-art-cv';
    this.terminalArtWrapEl.appendChild(this.terminalArtCanvas);
    this.terminalBodyEl = this.terminalCardEl.querySelector('#pb-term-body') as HTMLDivElement;

    this.radioPanel = new MateoRadioPanel(this.sound);

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'pb-toast';

    this.promptEl = document.createElement('div');
    this.promptEl.className = 'pb-prompt';
    this.promptEl.innerHTML =
      '<strong>Clic en el juego para capturar ratón · ESC para Pausa</strong>' +
      '<span>WASD Mover · Ratón Mirar 3D · Clic Izq / F Disparar · E / Espacio Interactuar · Tab Mapa · 1–6 Armas</span>';

    // Dramatic 0 HP Death Screen
    this.deathOverlayEl = document.createElement('div');
    this.deathOverlayEl.className = 'pb-death-screen pb-hidden-death';
    this.deathOverlayEl.innerHTML = `
      <div class="pb-death-card pb-modal-card">
        <div class="pb-death-title">SEÑAL VITAL PERDIDA</div>
        <div id="pb-death-sub" class="pb-death-sub">ABATIDO EN COMBATE</div>
        <div class="pb-death-btns">
          <button type="button" id="pb-retry-btn" class="pb-retry-btn pb-ui-btn">↻ REINTENTAR SECTOR [R]</button>
          <button type="button" id="pb-death-menu-btn" class="pb-sec-modal-btn pb-ui-btn">⌂ MENÚ PRINCIPAL</button>
        </div>
      </div>
    `;
    this.deathSubEl = this.deathOverlayEl.querySelector('#pb-death-sub') as HTMLDivElement;
    this.bindActionBtn(
      this.deathOverlayEl.querySelector('#pb-retry-btn') as HTMLButtonElement,
      () => {
        this.sound.playUiConfirm();
        this.gameLoop.restartMission();
      }
    );
    this.bindActionBtn(
      this.deathOverlayEl.querySelector('#pb-death-menu-btn') as HTMLButtonElement,
      () => {
        this.sound.playUiClick();
        this.callbacks.onReturnToMainMenu();
      }
    );

    this.intermissionEl = document.createElement('div');
    this.intermissionEl.className = 'pb-modal-overlay pb-hidden-el';

    this.victoryEl = document.createElement('div');
    this.victoryEl.className = 'pb-modal-overlay pb-hidden-el';

    // Modernized Classic DOOM Bottom Status Bar
    this.portrait = new PortraitRenderer();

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
      <div class="pb-portrait-bezel" id="pb-face-slot" title="Ingeniero Táctico UAC"></div>
      <div class="pb-stat-cell pb-ammo-cell">
        <span class="pb-stat-lbl">MUNICIÓN</span>
        <strong id="pb-am-val" class="pb-stat-num pb-am-num">60</strong>
        <small id="pb-pool-val" class="pb-pool-txt">BAL 60 · CRT 10 · CÉL 0</small>
      </div>
      <div class="pb-keys-cell" title="Tarjetas de Acceso UAC">
        <span id="pb-k-blue" class="pb-key-icon pb-k-b" title="Tarjeta Azul"><i></i></span>
        <span id="pb-k-yellow" class="pb-key-icon pb-k-y" title="Tarjeta Amarilla"><i></i></span>
        <span id="pb-k-red" class="pb-key-icon pb-k-r" title="Tarjeta Roja"><i></i></span>
      </div>
      <div class="pb-slots-cell" id="pb-slots-wrap"></div>
    `;

    const faceSlot = statusBar.querySelector('#pb-face-slot') as HTMLElement;
    faceSlot.appendChild(this.portrait.canvas);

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

    hud.append(
      this.vignetteEl,
      this.veinsEl,
      this.visorCanvas,
      this.fxOverlayEl,
      topBar,
      this.bossBarWrapEl,
      this.radioPanel.rootEl,
      this.crosshairEl,
      this.hitmarkerEl,
      this.headshotTagEl,
      this.focusPromptEl,
      this.hazardBadgeEl,
      this.terminalCardEl,
      this.toastEl,
      this.promptEl,
      statusBar
    );
    container.append(hud, this.deathOverlayEl, this.intermissionEl, this.victoryEl);

    this.bindActionBtn(mapBtn, () => {
      this.sound.playUiClick();
      this.automap.toggle();
    });

    this.bindActionBtn(pauseBtn, () => {
      this.sound.playUiClick();
      this.callbacks.onRequestPause();
    });

    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
    this.input.onModeChange((mode, locked) => this.syncModeBanner(mode, locked));
    this.input.onSettingsChange((settings) => {
      if (settings.showFps !== this.showFps) {
        this.showFps = settings.showFps;
        this.renderStatsLine();
      }
    });
  }

  /** Shows or hides the entire tactical HUD (hidden while on Main Menu / Briefing) */
  setVisible(visible: boolean): void {
    this.hudVisible = visible;
    this.hudRootEl.classList.toggle('pb-hidden-el', !visible);
    if (!visible) {
      this.hideTerminalLog();
      this.clearRadio();
      this.hideModals();
      this.deathOverlayEl.classList.add('pb-hidden-death');
      this.lastDeathVisible = false;
      this.toastEl.classList.remove('pb-visible');
      window.clearTimeout(this.toastTimeout);
    } else {
      this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
    }
  }

  setPausedState(paused: boolean): void {
    this.pausedOpen = paused;
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
  }

  /** Hides tactical HUD bars, crosshairs & radio popups during scripted cinematics while keeping visor blood drops */
  setCinematicActive(active: boolean): void {
    this.cinematicActive = active;
    this.hudRootEl.classList.toggle('pb-hud-cinematic', active);
    if (active) {
      this.hideTerminalLog();
      this.clearRadio();
      this.toastEl.classList.remove('pb-visible');
      window.clearTimeout(this.toastTimeout);
    }
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
  }

  enqueueRadioTransmission(tx: RadioTransmission): void {
    if (!this.hudVisible) return;
    this.radioPanel.enqueue(tx);
  }

  clearRadio(): void {
    this.radioPanel.clear();
  }

  showTerminalLog(log: TerminalLog): void {
    this.terminalTitleEl.textContent = `▣ ${log.title}`;
    this.terminalBodyEl.textContent = log.body;

    if (log.attachment) {
      renderEasterEggAttachment(this.terminalArtCanvas, log.attachment);
      this.terminalArtWrapEl.classList.remove('pb-hidden-el');
      this.terminalCardEl.classList.add('pb-term-easter');
    } else {
      this.terminalArtWrapEl.classList.add('pb-hidden-el');
      this.terminalCardEl.classList.remove('pb-term-easter');
    }

    this.terminalCardEl.classList.remove('pb-hidden-el');
    window.clearTimeout(this.terminalTimeout);
    const holdMs = log.attachment ? 12500 : 7800;
    this.terminalTimeout = window.setTimeout(() => {
      this.terminalCardEl.classList.add('pb-hidden-el');
    }, holdMs);
  }

  hideTerminalLog(): void {
    window.clearTimeout(this.terminalTimeout);
    this.terminalCardEl.classList.add('pb-hidden-el');
  }

  showIntermission(
    stats: SectorStatsSummary,
    nextBriefing: string,
    onContinue: () => void
  ): void {
    this.modalOpen = true;
    this.hideTerminalLog();
    this.clearRadio();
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
      this.sound.playUiConfirm();
      this.hideModals();
      onContinue();
    });
  }

  showVictory(
    summary: CampaignVictorySummary,
    finalScore: number,
    isNewRecord: boolean,
    onNewCampaign: () => void
  ): void {
    this.modalOpen = true;
    this.hideTerminalLog();
    this.clearRadio();
    this.automap.setOpen(false);
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    const recordBadge = isNewRecord
      ? '<div class="pb-record-pill">★ ¡NUEVO RÉCORD LOCAL REGISTRADO! ★</div>'
      : '';

    const cliffhangerBlock =
      summary.cliffhangerTitle && summary.cliffhangerText
        ? `
          <div class="pb-cliffhanger-box">
            <div class="pb-cliffhanger-hdr">${summary.cliffhangerTitle}</div>
            <div class="pb-cliffhanger-txt">${summary.cliffhangerText}</div>
          </div>
        `
        : '';

    this.victoryEl.innerHTML = `
      <div class="pb-inter-card pb-victory-card pb-modal-card">
        <div class="pb-inter-tag" style="color:#78ffaa">MUNDO 1 COMPLETADO // ESTACIÓN FOBOS SELLADA</div>
        <div class="pb-inter-title" style="color:#ffd166">¡VICTORIA EN ESTACIÓN FOBOS!</div>
        <div class="pb-score-banner">PUNTUACIÓN FINAL: <strong>${finalScore.toLocaleString('es-ES')} PTS</strong></div>
        ${recordBadge}
        <div class="pb-inter-grid">
          <div class="pb-inter-stat"><span>BAJAS DE CAMPAÑA</span><strong>${summary.killPct}% (${summary.totalKills}/${summary.totalEnemies})</strong></div>
          <div class="pb-inter-stat"><span>SUMINISTROS TOTALES</span><strong>${summary.itemPct}% (${summary.totalItems}/${summary.maxItems})</strong></div>
          <div class="pb-inter-stat"><span>SECRETOS TOTALES</span><strong>${summary.secretPct}% (${summary.totalSecrets}/${summary.maxSecrets})</strong></div>
          <div class="pb-inter-stat"><span>TIEMPO TOTAL</span><strong>${formatTimeMMSS(summary.totalTimeSec)}</strong></div>
        </div>
        <div class="pb-inter-lore">${summary.epilogueText}</div>
        ${cliffhangerBlock}
        <div class="pb-victory-btns">
          <button type="button" id="pb-new-camp-btn" class="pb-next-btn pb-ui-btn">↻ REJUGAR MUNDO 1</button>
          <button type="button" id="pb-vic-menu-btn" class="pb-sec-modal-btn pb-ui-btn">🌌 VER SAGA (6 MUNDOS) / MENÚ</button>
        </div>
      </div>
    `;
    this.victoryEl.classList.remove('pb-hidden-el');
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());

    this.bindActionBtn(
      this.victoryEl.querySelector('#pb-new-camp-btn') as HTMLButtonElement,
      () => {
        this.sound.playUiConfirm();
        this.hideModals();
        onNewCampaign();
      }
    );
    this.bindActionBtn(
      this.victoryEl.querySelector('#pb-vic-menu-btn') as HTMLButtonElement,
      () => {
        this.sound.playUiClick();
        this.hideModals();
        this.callbacks.onReturnToMainMenu();
      }
    );
  }

  hideModals(): void {
    this.modalOpen = false;
    this.intermissionEl.classList.add('pb-hidden-el');
    this.victoryEl.classList.add('pb-hidden-el');
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
  }

  getTopLeftElement(): HTMLElement {
    return this.topLeftEl;
  }

  setDevPanelOpen(open: boolean): void {
    this.devPanelOpen = open;
    this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
  }

  hasBlockingOverlayOpen(): boolean {
    return !this.hudVisible || this.modalOpen || this.pausedOpen || this.devPanelOpen;
  }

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
    if (!this.hudVisible) return;

    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastPortraitSyncMs) * 0.001));
    this.lastPortraitSyncMs = now;

    const p = this.playerState;
    const fx = this.combat.screenFx;
    const ws = this.combat.weaponState;
    const wpn = ws.activeWeapon;
    const bossInfo = this.combat.bossHudInfo;
    const devFlags = this.combat.getDevFlags();

    // 1. Update Animated Procedural Protagonist Portrait
    this.portrait.update({
      dt,
      health: p.health,
      isDead: p.isDead,
      godMode: devFlags.godMode,
      damageFlash: fx.damageFlash,
      damageDir: fx.damageDir,
      ouchTimer: fx.ouchTimer,
      weaponGrinTimer: fx.weaponGrinTimer,
      isFiring: ws.muzzleTimer > 0 || ws.sawCutting || ws.bfgCharging
    });

    // 1.5 Update Cabo Mateo Reyes Tactical Radio Panel (pauses cleanly when game is paused)
    if (p.isDead) {
      this.radioPanel.clear();
    } else if (!this.pausedOpen && !this.modalOpen) {
      this.radioPanel.setBossBarOffset(bossInfo.visible);
      this.radioPanel.update(dt);
    }

    // 2. Dramatic Death Screen Toggle
    const showDeath = p.isDead && p.deathTimer > 0.22 && !this.modalOpen && !this.pausedOpen;
    if (showDeath !== this.lastDeathVisible) {
      this.lastDeathVisible = showDeath;
      this.deathOverlayEl.classList.toggle('pb-hidden-death', !showDeath);
      this.crosshairEl.style.opacity = showDeath ? '0' : '1';
      if (showDeath) {
        this.automap.setOpen(false);
        this.hideTerminalLog();
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
        const killer = p.killedByText ? `ABATIDO POR ${p.killedByText}` : 'CAÍDO EN COMBATE';
        this.deathSubEl.textContent = `${killer} • BAJAS: ${this.enemies.getKilledCount()}/${this.enemies.getTotalCount()}`;
      }
      this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
    }

    // 3. Final Boss Top Health & Phase Bar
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

    // 4. Contextual Interaction Prompt
    const promptHtml =
      !p.isDead && !this.modalOpen && !this.pausedOpen
        ? this.buildFocusPromptHtml(focus)
        : '';
    if (promptHtml !== this.lastFocusHtml) {
      this.lastFocusHtml = promptHtml;
      if (promptHtml) {
        this.focusPromptEl.innerHTML = promptHtml;
        this.focusPromptEl.classList.remove('pb-hidden-el');
      } else {
        this.focusPromptEl.classList.add('pb-hidden-el');
      }
    }

    // 5. Environmental Hazard Warning Pill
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

    // 6. Hitmarker & Critical Headshot indicator visibility
    const showHit = fx.hitmarkerTimer > 0 && !p.isDead;
    const isCrit = showHit && fx.hitmarkerCrit;
    if (showHit !== this.lastHitmarkerVisible) {
      this.lastHitmarkerVisible = showHit;
      this.hitmarkerEl.classList.toggle('pb-hit-on', showHit);
    }
    if (isCrit !== this.lastHitmarkerCrit) {
      this.lastHitmarkerCrit = isCrit;
      this.hitmarkerEl.classList.toggle('pb-hit-crit', isCrit);
    }

    const showHeadshot = fx.headshotBannerTimer > 0 && !p.isDead;
    if (showHeadshot !== this.lastHeadshotVisible) {
      this.lastHeadshotVisible = showHeadshot;
      this.headshotTagEl.classList.toggle('pb-hs-on', showHeadshot);
    }

    // 7. Fullscreen VFX Tint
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

    // 7.5 Low-Health (<35%) Pulsing Blood Veins & Close-Range Visor Blood Splatter Droplets
    if (!p.isDead && p.health < 35 && !devFlags.godMode) {
      const severity = (35 - p.health) / 35;
      const pulse = 0.5 + 0.5 * Math.sin(now * (0.007 + severity * 0.008));
      const op = Math.min(0.95, 0.25 + severity * 0.52 + pulse * (0.15 + severity * 0.22)).toFixed(2);
      if (op !== this.lastVeinsOpacity) {
        this.lastVeinsOpacity = op;
        this.veinsEl.style.opacity = op;
      }
    } else if (this.lastVeinsOpacity !== '0') {
      this.lastVeinsOpacity = '0';
      this.veinsEl.style.opacity = '0';
    }

    if (this.visorCtx) {
      const drops = fx.visorDrops;
      if (drops.length > 0) {
        this.lastVisorHadDrops = true;
        const vc = this.visorCtx;
        const vw = this.visorCanvas.width;
        const vh = this.visorCanvas.height;
        const scaleRef = Math.max(1, vh / 540);
        vc.clearRect(0, 0, vw, vh);

        for (let i = 0; i < drops.length; i++) {
          const d = drops[i];
          const cx = d.xPct * 0.01 * vw;
          const cy = d.yPct * 0.01 * vh;
          const r = d.sizePx * 0.88 * scaleRef;
          const drip = d.dripPx * 1.15 * scaleRef;
          const seed = Math.round(d.xPct * 31 + d.yPct * 17 + i * 13);

          this.drawOrganicVisorSplat(vc, cx, cy, r, drip, d.alpha, seed);
        }
      } else if (this.lastVisorHadDrops) {
        this.lastVisorHadDrops = false;
        this.visorCtx.clearRect(0, 0, this.visorCanvas.width, this.visorCanvas.height);
      }
    }

    // 8. Health, Armor & Illuminated Keycard Icons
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

    // 9. Active ammo & ammo pool
    const devInfAmmo = devFlags.infiniteAmmo;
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

    // 10. Weapon slots [1..6]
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

  private syncVisorCanvasDpr(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const vw = Math.max(320, window.innerWidth || 960);
    const vh = Math.max(180, window.innerHeight || 540);
    let targetW = Math.round(vw * dpr);
    let targetH = Math.round(vh * dpr);
    if (targetW > 1600) {
      const s = 1600 / targetW;
      targetW = 1600;
      targetH = Math.max(360, Math.round(targetH * s));
    }
    if (this.visorCanvas.width !== targetW || this.visorCanvas.height !== targetH) {
      this.visorCanvas.width = targetW;
      this.visorCanvas.height = targetH;
      this.lastVisorHadDrops = true;
    }
  }

  private drawOrganicVisorSplat(
    vc: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    drip: number,
    alpha: number,
    seed: number
  ): void {
    // 1. Irregular multi-lobe coagulated arterial outer rim
    vc.fillStyle = `rgba(74, 3, 9, ${(alpha * 0.86).toFixed(3)})`;
    vc.beginPath();
    const lobes = 14;
    for (let k = 0; k <= lobes; k++) {
      const ang = (k / lobes) * Math.PI * 2;
      const wave =
        1 +
        0.24 * Math.sin(ang * 3 + seed) +
        0.16 * Math.cos(ang * 5 - seed * 0.7);
      const rad = r * wave;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad * 0.92;
      if (k === 0) vc.moveTo(px, py);
      else vc.lineTo(px, py);
    }
    vc.closePath();
    vc.fill();

    // 2. Translucent wet scarlet inner core
    const coreGrad = vc.createRadialGradient(
      cx - r * 0.15,
      cy - r * 0.15,
      r * 0.08,
      cx,
      cy,
      r * 0.95
    );
    coreGrad.addColorStop(0, `rgba(195, 16, 26, ${(alpha * 0.82).toFixed(3)})`);
    coreGrad.addColorStop(1, `rgba(92, 4, 10, ${(alpha * 0.4).toFixed(3)})`);
    vc.fillStyle = coreGrad;
    vc.fill();

    // 3. Tapered viscous gravity rivulet + pendant drop bead
    if (drip > 2) {
      const topW = Math.max(1.8, r * 0.34);
      const botW = Math.max(1.3, r * 0.18);
      const sway = Math.sin(seed * 1.9) * r * 0.16;
      vc.fillStyle = `rgba(112, 5, 12, ${(alpha * 0.86).toFixed(3)})`;
      vc.beginPath();
      vc.moveTo(cx - topW, cy + r * 0.35);
      vc.quadraticCurveTo(
        cx - botW + sway * 0.5,
        cy + drip * 0.55,
        cx - botW + sway,
        cy + drip
      );
      vc.arc(cx + sway, cy + drip, botW * 1.35, Math.PI, 0, true);
      vc.quadraticCurveTo(
        cx + botW + sway * 0.5,
        cy + drip * 0.55,
        cx + topW,
        cy + r * 0.35
      );
      vc.closePath();
      vc.fill();

      // Specular glint on pendant drop tip
      vc.fillStyle = `rgba(255, 140, 150, ${(alpha * 0.52).toFixed(3)})`;
      vc.beginPath();
      vc.arc(
        cx + sway - botW * 0.35,
        cy + drip + botW * 0.2,
        Math.max(0.9, botW * 0.45),
        0,
        Math.PI * 2
      );
      vc.fill();
    }

    // 4. Radial satellite micro-spatter droplets
    vc.fillStyle = `rgba(128, 7, 15, ${(alpha * 0.78).toFixed(3)})`;
    for (let s = 0; s < 4; s++) {
      const sang = seed * 0.9 + s * 1.62;
      const sdist = r * (1.35 + ((seed + s * 7) % 5) * 0.18);
      const sr = Math.max(1.1, r * (0.13 + (s % 2) * 0.06));
      vc.beginPath();
      vc.arc(
        cx + Math.cos(sang) * sdist,
        cy + Math.sin(sang) * sdist,
        sr,
        0,
        Math.PI * 2
      );
      vc.fill();
    }

    // 5. Wet arterial glass highlight crescent
    vc.fillStyle = `rgba(255, 120, 130, ${(alpha * 0.48).toFixed(3)})`;
    vc.beginPath();
    vc.ellipse(
      cx - r * 0.28,
      cy - r * 0.28,
      Math.max(1.2, r * 0.26),
      Math.max(0.9, r * 0.14),
      -0.6,
      0,
      Math.PI * 2
    );
    vc.fill();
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
    this.lastTelemetry = t;
    this.zoneEl.textContent = `PHOBOS BREACH // ${t.zoneName}`;
    this.renderStatsLine();
    this.crosshairEl.classList.toggle('pb-flash', this.playerState.muzzleFlash > 0.25);
  }

  private renderStatsLine(): void {
    const t = this.lastTelemetry;
    if (!t) {
      this.statsEl.textContent = this.showFps
        ? '60 FPS • MOTOR 2.5D ACTIVO'
        : `BAJAS ${this.enemies.getKilledCount()}/${this.enemies.getTotalCount()}`;
      return;
    }
    if (this.showFps) {
      const modeTag = t.resolutionMode.toUpperCase();
      this.statsEl.textContent = `${t.fps} FPS • ${t.internalWidth}×${t.internalHeight} [${modeTag}] • BAJAS ${t.enemiesKilled}/${t.enemiesTotal}`;
    } else {
      this.statsEl.textContent = `BAJAS ${t.enemiesKilled}/${t.enemiesTotal}`;
    }
  }

  showToast(message: string): void {
    if (!this.hudVisible) return;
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
      this.hudVisible &&
      mode === 'pc' &&
      !locked &&
      !this.pausedOpen &&
      !this.devPanelOpen &&
      !this.modalOpen &&
      !this.cinematicActive &&
      !this.playerState.isDead;
    this.promptEl.classList.toggle('pb-hidden-prompt', !showPcPrompt);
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
      .pb-hud .pb-topbar,
      .pb-hud .pb-boss-wrap,
      .pb-hud .pb-crosshair,
      .pb-hud .pb-statusbar {
        transition: opacity 0.32s ease;
      }
      .pb-hud.pb-hud-cinematic .pb-topbar,
      .pb-hud.pb-hud-cinematic .pb-boss-wrap,
      .pb-hud.pb-hud-cinematic .pb-radio-panel,
      .pb-hud.pb-hud-cinematic .pb-crosshair,
      .pb-hud.pb-hud-cinematic .pb-hitmarker,
      .pb-hud.pb-hud-cinematic .pb-headshot-tag,
      .pb-hud.pb-hud-cinematic .pb-focus-prompt,
      .pb-hud.pb-hud-cinematic .pb-hazard-pill,
      .pb-hud.pb-hud-cinematic .pb-term-card,
      .pb-hud.pb-hud-cinematic .pb-toast,
      .pb-hud.pb-hud-cinematic .pb-prompt,
      .pb-hud.pb-hud-cinematic .pb-statusbar {
        opacity: 0 !important;
        pointer-events: none !important;
      }
      .pb-hud.pb-hud-cinematic .pb-top-left {
        pointer-events: auto !important;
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
      .pb-horror-vignette {
        position: absolute;
        inset: 0;
        pointer-events: none;
        background: radial-gradient(
          circle at 50% 50%,
          rgba(0, 0, 0, 0) 44%,
          rgba(3, 1, 5, 0.52) 78%,
          rgba(1, 0, 3, 0.88) 100%
        );
      }
      .pb-blood-veins {
        position: absolute;
        inset: 0;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.08s linear;
        background:
          radial-gradient(
            circle at 50% 50%,
            transparent 40%,
            rgba(135, 6, 10, 0.38) 76%,
            rgba(90, 2, 6, 0.86) 100%
          ),
          repeating-conic-gradient(
            from 0deg at 50% 50%,
            rgba(175, 10, 14, 0.16) 0deg 3deg,
            transparent 3deg 17deg,
            rgba(110, 4, 8, 0.2) 17deg 19deg,
            transparent 19deg 31deg
          );
        mask-image: radial-gradient(circle at 50% 50%, transparent 48%, black 86%);
        -webkit-mask-image: radial-gradient(circle at 50% 50%, transparent 48%, black 86%);
      }
      .pb-visor-blood {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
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
        background: linear-gradient(to bottom, rgba(8, 6, 10, 0.84), rgba(8, 6, 10, 0));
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
        font-size: 10.5px;
        color: rgba(215, 225, 218, 0.82);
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
      @media (max-width: 560px) {
        .pb-wpn-badge {
          display: none;
        }
      }
      .pb-gear-btn {
        font-family: inherit;
        font-size: 11px;
        font-weight: 700;
        padding: 5px 9px;
        color: #e8e2d9;
        background: rgba(28, 24, 34, 0.86);
        border: 1px solid rgba(220, 205, 190, 0.44);
        border-radius: 3px;
        cursor: pointer;
        pointer-events: auto;
        touch-action: manipulation;
      }
      .pb-pause-top-btn {
        border-color: rgba(240, 178, 84, 0.66);
        color: #ffd996;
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
      .pb-hitmarker.pb-hit-crit::before,
      .pb-hitmarker.pb-hit-crit::after {
        background: linear-gradient(to bottom, #ffd954, #ff1e26, #ffd954);
        box-shadow: 0 0 8px #ffd166, 0 0 14px rgba(255, 22, 34, 0.95);
      }
      .pb-hitmarker.pb-hit-on.pb-hit-crit {
        transform: translate(-50%, -50%) rotate(45deg) scale(1.36);
      }

      .pb-headshot-tag {
        position: absolute;
        left: 50%;
        top: calc(50% - 30px);
        transform: translateX(-50%) scale(0.86);
        padding: 1px 7px;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 1.4px;
        color: #ffd86b;
        background: rgba(58, 6, 10, 0.82);
        border: 1px solid rgba(255, 190, 75, 0.78);
        border-radius: 3px;
        text-shadow: 0 0 6px rgba(255, 40, 30, 0.95), 0 1px 2px #000;
        box-shadow: 0 0 10px rgba(255, 32, 32, 0.45);
        opacity: 0;
        pointer-events: none;
        white-space: nowrap;
        transition: opacity 0.08s ease, transform 0.08s ease;
      }
      .pb-headshot-tag.pb-hs-on {
        opacity: 1;
        transform: translateX(-50%) scale(1);
      }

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
      .pb-fp-ok { color: #f4e8d8; }
      .pb-fp-term { color: #6effb8; }
      .pb-fp-exit { color: #ffd166; }
      .pb-fp-sec { color: #d8c8a8; }

      .pb-hazard-pill {
        position: absolute;
        left: 50%;
        bottom: calc(env(safe-area-inset-bottom, 0px) + 64px);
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
      .pb-term-card.pb-term-easter {
        width: min(352px, 86vw);
        border-color: rgba(240, 178, 84, 0.82);
        border-left-color: #f0b254;
        background: rgba(14, 15, 22, 0.94);
      }
      .pb-term-card.pb-term-easter .pb-term-title {
        color: #ffd884;
      }
      .pb-term-art-wrap {
        margin: 6px 0 7px;
        padding: 3px;
        background: #070a0d;
        border: 1px solid rgba(240, 178, 84, 0.42);
        border-radius: 3px;
        display: flex;
        justify-content: center;
      }
      .pb-term-art-cv {
        width: 100%;
        max-width: 256px;
        height: auto;
        aspect-ratio: 128 / 72;
        image-rendering: pixelated;
        image-rendering: crisp-edges;
        display: block;
      }
      .pb-cliffhanger-box {
        width: 100%;
        padding: 9px 11px;
        background: linear-gradient(135deg, rgba(48, 12, 16, 0.92), rgba(24, 8, 18, 0.94));
        border: 1.5px solid rgba(255, 94, 72, 0.78);
        border-left: 4px solid #ff5238;
        border-radius: 4px;
        text-align: left;
        box-shadow: 0 0 16px rgba(255, 64, 48, 0.22);
      }
      .pb-cliffhanger-hdr {
        font-size: 9.5px;
        font-weight: 800;
        letter-spacing: 0.9px;
        color: #ff9c7d;
        margin-bottom: 4px;
      }
      .pb-cliffhanger-txt {
        font-size: 10.8px;
        line-height: 1.44;
        color: #ffe7df;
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
        background: rgba(6, 5, 10, 0.78);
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
        gap: 9px;
        padding: 20px 24px;
        width: min(490px, 92vw);
        max-height: calc(100dvh - 28px);
        overflow-y: auto;
        background: rgba(14, 10, 18, 0.96);
        border: 2px solid rgba(240, 178, 84, 0.75);
        border-radius: 6px;
        box-shadow: 0 14px 42px rgba(0, 0, 0, 0.92);
        text-align: center;
        pointer-events: auto;
      }
      .pb-death-card {
        width: min(370px, 90vw);
        background: rgba(14, 5, 7, 0.92);
        border-color: rgba(255, 68, 56, 0.78);
      }
      .pb-victory-card {
        border-color: rgba(110, 255, 160, 0.82);
      }
      .pb-death-title {
        font-size: 21px;
        font-weight: 800;
        letter-spacing: 2.2px;
        color: #ff4a3d;
        text-shadow: 0 0 12px rgba(255, 45, 30, 0.65);
      }
      .pb-death-sub {
        font-size: 11px;
        font-weight: 700;
        color: #ebd5d0;
        letter-spacing: 0.7px;
      }
      .pb-death-btns,
      .pb-victory-btns {
        display: flex;
        flex-direction: column;
        gap: 7px;
        width: 100%;
        margin-top: 4px;
      }
      .pb-score-banner {
        font-size: 13px;
        color: #e8dfd2;
        letter-spacing: 1px;
      }
      .pb-score-banner strong {
        color: #ffd166;
        font-size: 16px;
      }
      .pb-record-pill {
        font-size: 10.5px;
        font-weight: 800;
        color: #0e1a12;
        background: #78ffaa;
        padding: 3px 10px;
        border-radius: 3px;
        letter-spacing: 0.8px;
      }
      .pb-inter-tag {
        font-size: 10px;
        font-weight: 700;
        color: #f0b254;
        letter-spacing: 1.2px;
      }
      .pb-inter-title {
        font-size: 18px;
        font-weight: 800;
        color: #fff3df;
        letter-spacing: 1.3px;
      }
      .pb-inter-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 7px;
        width: 100%;
        margin: 2px 0;
      }
      .pb-inter-stat {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 6px 8px;
        background: rgba(26, 22, 34, 0.85);
        border: 1px solid rgba(220, 200, 175, 0.22);
        border-radius: 4px;
      }
      .pb-inter-stat span {
        font-size: 8.5px;
        color: #b8afa4;
      }
      .pb-inter-stat strong {
        font-size: 13px;
        color: #78ffaa;
      }
      .pb-inter-lore {
        font-size: 11px;
        line-height: 1.45;
        color: #dfd7cc;
        padding: 8px 10px;
        background: rgba(8, 7, 12, 0.65);
        border-left: 3px solid #f0b254;
        text-align: left;
        width: 100%;
      }
      .pb-retry-btn,
      .pb-next-btn,
      .pb-sec-modal-btn {
        width: 100%;
        padding: 10px 16px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 800;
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
        background: linear-gradient(to bottom, #248f4e, #155c31);
        border-color: #78ffaa;
      }
      .pb-sec-modal-btn {
        background: rgba(32, 26, 44, 0.92);
        border-color: rgba(210, 195, 175, 0.4);
        color: #dfd5c6;
      }
      .pb-retry-btn:hover,
      .pb-next-btn:hover,
      .pb-sec-modal-btn:hover {
        filter: brightness(1.16);
      }

      /* Modernized Classic DOOM Bottom Status Bar (Compact & Mobile-Safe) */
      .pb-statusbar {
        position: absolute;
        left: 50%;
        bottom: calc(env(safe-area-inset-bottom, 0px) + 6px);
        transform: translateX(-50%);
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 10px;
        background: linear-gradient(to bottom, rgba(24, 21, 30, 0.9), rgba(11, 9, 15, 0.92));
        border: 1px solid rgba(195, 178, 156, 0.38);
        border-top: 2px solid rgba(240, 178, 84, 0.65);
        border-radius: 5px;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.72);
        pointer-events: none;
      }
      .pb-stat-cell {
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 50px;
      }
      .pb-portrait-bezel {
        width: 36px;
        height: 40px;
        padding: 1px;
        background: #0d1016;
        border: 1.5px solid rgba(210, 185, 145, 0.55);
        border-radius: 3px;
        box-shadow: inset 0 0 6px rgba(0, 0, 0, 0.9);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .pb-portrait-canvas {
        width: 32px;
        height: 36px;
        image-rendering: pixelated;
        image-rendering: crisp-edges;
        display: block;
      }
      .pb-keys-cell {
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: 0 2px;
      }
      .pb-key-icon {
        position: relative;
        width: 17px;
        height: 10px;
        border-radius: 2px;
        opacity: 0.18;
        border: 1px solid rgba(255, 255, 255, 0.35);
        display: flex;
        align-items: center;
        justify-content: flex-end;
        padding-right: 2px;
        transition: opacity 0.15s ease, box-shadow 0.15s ease;
      }
      .pb-key-icon i {
        width: 5px;
        height: 4px;
        background: rgba(255, 255, 255, 0.85);
        border-radius: 1px;
        display: block;
      }
      .pb-k-b { background: #267dff; color: #4da0ff; }
      .pb-k-y { background: #f2bf1d; color: #ffe066; }
      .pb-k-r { background: #eb2d2a; color: #ff6663; }
      .pb-key-icon.pb-key-on {
        opacity: 1;
        border-color: #fff;
        box-shadow: 0 0 8px currentColor;
      }
      .pb-ammo-cell {
        min-width: 98px;
        border-left: 1px solid rgba(255, 255, 255, 0.12);
        border-right: 1px solid rgba(255, 255, 255, 0.12);
        padding: 0 8px;
      }
      .pb-stat-lbl {
        font-size: 8px;
        font-weight: 700;
        letter-spacing: 0.8px;
        color: #b8aea2;
      }
      .pb-stat-num {
        font-size: 16.5px;
        line-height: 1.08;
        text-shadow: 0 1px 2px #000;
      }
      .pb-hp-ok { color: #6eff9b; }
      .pb-hp-mid { color: #f5b942; }
      .pb-hp-low { color: #ff4d42; }
      .pb-ar-num { color: #5cd6ff; }
      .pb-am-num { color: #ffd166; }
      .pb-pool-txt {
        font-size: 8px;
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
        width: 21px;
        height: 23px;
        font-family: inherit;
        font-size: 10.5px;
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

      /* Mobile / Compact Touch Viewport Adaptation: never overlaps Virtual Joystick or Action Cluster */
      @media (max-width: 760px), ((hover: none) and (pointer: coarse)) {
        .pb-statusbar {
          gap: 6px;
          padding: 3px 8px;
          bottom: calc(env(safe-area-inset-bottom, 0px) + 4px);
        }
        .pb-slots-cell,
        .pb-pool-txt {
          display: none;
        }
        .pb-stat-cell {
          min-width: 44px;
        }
        .pb-ammo-cell {
          min-width: 52px;
          padding: 0 6px;
        }
        .pb-stat-num {
          font-size: 15px;
        }
        .pb-portrait-bezel {
          width: 32px;
          height: 36px;
        }
        .pb-portrait-canvas {
          width: 28px;
          height: 32px;
        }
      }

      /* Compact Small Landscape Phones: keep Top Bar, Boss Bar, Radio, Prompts & Status Bar strictly non-overlapping */
      @media (max-height: 460px) and (orientation: landscape) {
        .pb-topbar {
          padding-top: calc(env(safe-area-inset-top, 0px) + 4px);
          padding-bottom: 4px;
        }
        .pb-zone {
          font-size: 10.5px;
        }
        .pb-stats {
          font-size: 9.5px;
          margin-top: 1px;
        }
        .pb-wpn-badge {
          display: none;
        }
        .pb-gear-btn {
          font-size: 10px;
          padding: 4px 8px;
        }
        .pb-boss-wrap {
          top: calc(env(safe-area-inset-top, 0px) + 38px);
          left: 42%;
          width: min(248px, 34vw);
          padding: 4px 7px;
        }
        .pb-boss-hdr {
          font-size: 9.5px;
          margin-bottom: 2px;
        }
        .pb-boss-track {
          height: 11px;
        }
        .pb-term-card,
        .pb-term-card.pb-term-easter {
          top: calc(env(safe-area-inset-top, 0px) + 40px);
          width: min(270px, 42vw);
          max-height: calc(100dvh - 110px);
          overflow-y: auto;
          padding: 6px 9px;
        }
        .pb-term-art-cv {
          max-width: 168px;
        }
        .pb-toast {
          top: calc(env(safe-area-inset-top, 0px) + 42px);
          font-size: 10px;
          padding: 3px 9px;
        }
        .pb-focus-prompt {
          top: calc(50% + 17px);
          font-size: 10px;
          padding: 3px 8px;
        }
        .pb-hazard-pill {
          bottom: calc(env(safe-area-inset-bottom, 0px) + 48px);
          font-size: 9.5px;
          padding: 2px 8px;
        }
        .pb-statusbar {
          gap: 5px;
          padding: 2px 7px;
          bottom: calc(env(safe-area-inset-bottom, 0px) + 3px);
        }
        .pb-slots-cell,
        .pb-pool-txt {
          display: none;
        }
        .pb-stat-cell {
          min-width: 38px;
        }
        .pb-ammo-cell {
          min-width: 44px;
          padding: 0 5px;
        }
        .pb-stat-lbl {
          font-size: 7px;
        }
        .pb-stat-num {
          font-size: 13.5px;
        }
        .pb-portrait-bezel {
          width: 28px;
          height: 32px;
        }
        .pb-portrait-canvas {
          width: 24px;
          height: 28px;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
