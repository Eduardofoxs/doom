import { ProceduralSoundEngine } from '../audio/soundEngine';
import { GameLoop } from '../engine/gameLoop';
import { formatTimeMMSS } from '../levels/campaignManager';
import {
  CAMPAIGN_WORLDS,
  CampaignWorldDescriptor,
  isWorldPlayable,
  WEAPON_EVOLUTION_CHAIN
} from '../levels/worlds';
import { CAMPAIGN_INTRO_TEXT, LEVEL_NARRATIVES } from '../story/campaignStory';
import { InputManager } from '../input/inputManager';
import { DifficultyLevel } from '../types';
import { CrtOverlay } from './crtOverlay';
import {
  isFullscreenActive,
  onFullscreenChange,
  toggleFullscreen
} from './fullscreen';
import {
  DIFFICULTY_ORDER,
  DIFFICULTY_PROFILES,
  SavedCampaignState,
  SaveSystem
} from './saveSystem';
import { buildSettingsViewElement } from './settingsView';

/**
 * Modular descriptor for primary/extra game modes.
 * Ready to register "Supervivencia" and "Cooperativo LAN" in future phases via registerExtraMode().
 */
export interface MenuModeDescriptor {
  id: string;
  label: string;
  badge?: string;
  enabled: boolean;
  primary?: boolean;
  onSelect: () => void;
}

export interface MainMenuCallbacks {
  onStartNewCampaign: (difficulty: DifficultyLevel) => void;
  onContinueCampaign: (saved: SavedCampaignState) => void;
  onSelectLevel: (levelIndex: number, difficulty: DifficultyLevel) => void;
  onDifficultyChanged: (difficulty: DifficultyLevel) => void;
}

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  hue: number;
}

type ActiveSubView =
  | 'home'
  | 'worlds'
  | 'briefing'
  | 'levels'
  | 'settings'
  | 'scores'
  | 'controls';

export class MainMenu {
  private readonly root: HTMLDivElement;
  private readonly bgCanvas: HTMLCanvasElement;
  private readonly bgCtx: CanvasRenderingContext2D;
  private readonly contentSlot: HTMLDivElement;

  private readonly extraModes: MenuModeDescriptor[] = [];
  private readonly embers: EmberParticle[] = [];
  private readonly stars: { x: number; y: number; r: number; phase: number }[] = [];

  private selectedDifficulty: DifficultyLevel;
  private activeView: ActiveSubView = 'home';
  private visible = false;
  private rafId = 0;
  private lastTs = 0;
  private animSec = 0;
  private fullscreenBtnEl: HTMLButtonElement | null = null;

  constructor(
    container: HTMLElement,
    private readonly input: InputManager,
    private readonly sound: ProceduralSoundEngine,
    private readonly gameLoop: GameLoop,
    private readonly crtOverlay: CrtOverlay,
    private readonly callbacks: MainMenuCallbacks
  ) {
    this.selectedDifficulty = SaveSystem.getPreferredDifficulty();
    this.injectStyles();

    this.root = document.createElement('div');
    this.root.className = 'pb-main-menu pb-hidden-el';
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());

    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.className = 'pb-mm-bg';
    const ctx = this.bgCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('PHOBOS BREACH: Failed to initialize MainMenu 2D canvas');
    }
    this.bgCtx = ctx;

    this.contentSlot = document.createElement('div');
    this.contentSlot.className = 'pb-mm-stage';

    this.root.append(this.bgCanvas, this.contentSlot);
    container.appendChild(this.root);

    this.initBackdropParticles();
    window.addEventListener('resize', () => {
      if (this.visible) this.resizeBackdrop();
    });
    onFullscreenChange(() => {
      this.syncFullscreenButtonLabel();
    });

    // Allow [Enter / Space] to deploy immediately when on the Narrative Briefing screen,
    // and [Escape] to return from sub-modals back to the Main Menu home screen
    window.addEventListener('keydown', (e) => {
      if (!this.visible || e.repeat) return;

      if (
        this.activeView === 'briefing' &&
        (e.code === 'Enter' || e.code === 'Space')
      ) {
        e.preventDefault();
        this.deployNewCampaign();
        return;
      }

      if (e.code === 'Escape' && this.activeView !== 'home') {
        e.preventDefault();
        this.sound.playUiClick();
        if (this.activeView === 'briefing') {
          this.renderView('worlds');
        } else {
          this.renderView('home');
        }
      }
    });
  }

  /**
   * Extension hook for future phases (e.g., "Supervivencia", "Cooperativo LAN").
   */
  registerExtraMode(mode: MenuModeDescriptor): void {
    const existingIdx = this.extraModes.findIndex((m) => m.id === mode.id);
    if (existingIdx >= 0) {
      this.extraModes[existingIdx] = mode;
    } else {
      this.extraModes.push(mode);
    }
    if (this.visible && this.activeView === 'home') {
      this.renderView('home');
    }
  }

  getDifficulty(): DifficultyLevel {
    return this.selectedDifficulty;
  }

  isVisible(): boolean {
    return this.visible;
  }

  show(): void {
    this.selectedDifficulty = SaveSystem.getPreferredDifficulty();
    this.visible = true;
    this.root.classList.remove('pb-hidden-el');
    this.resizeBackdrop();
    this.renderView('home');

    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    this.sound.setMusicDucked(false);
    this.sound.setMusicTheme('menu');

    cancelAnimationFrame(this.rafId);
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this.tickBackdrop);
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.root.classList.add('pb-hidden-el');
  }

  // =========================================================================
  // VIEW ROUTER (HOME / BRIEFING / LEVEL SELECT / SETTINGS / SCORES / CREDITS)
  // =========================================================================

  private renderView(view: ActiveSubView): void {
    this.activeView = view;
    this.contentSlot.innerHTML = '';

    switch (view) {
      case 'home':
        this.contentSlot.appendChild(this.buildHomeView());
        break;
      case 'worlds':
        this.contentSlot.appendChild(this.buildWorldsCampaignView());
        break;
      case 'briefing':
        this.contentSlot.appendChild(this.buildBriefingView());
        break;
      case 'levels':
        this.contentSlot.appendChild(this.buildLevelSelectView());
        break;
      case 'settings':
        this.contentSlot.appendChild(
          buildSettingsViewElement({
            input: this.input,
            sound: this.sound,
            gameLoop: this.gameLoop,
            crtOverlay: this.crtOverlay,
            closeButtonLabel: '← VOLVER AL MENÚ PRINCIPAL',
            onClose: () => this.renderView('home')
          })
        );
        break;
      case 'scores':
        this.contentSlot.appendChild(this.buildHighScoresView());
        break;
      case 'controls':
        this.contentSlot.appendChild(this.buildControlsAndCreditsView());
        break;
    }
  }

  private buildHomeView(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'pb-mm-home';

    const saved = SaveSystem.loadSavedCampaign();
    const diffProfile = DIFFICULTY_PROFILES[this.selectedDifficulty];

    const savedBadge = saved
      ? `SECTOR 0${saved.levelIndex + 1} · ${DIFFICULTY_PROFILES[saved.difficulty].label}`
      : 'SIN PARTIDA GUARDADA';

    wrap.innerHTML = `
      <div class="pb-mm-brand">
        <div class="pb-mm-kicker">UAC ORBITAL DEFENSE // ESTACIÓN STICKNEY</div>
        <h1 class="pb-mm-logo">PHOBOS <span>BREACH</span></h1>
        <div class="pb-mm-ver">v1.0.0 • 2.5D TACTICAL RAYCASTING ENGINE • MUNDO 1 COMPLETO</div>
      </div>

      <div class="pb-mm-panel pb-modal-card">
        <div class="pb-mm-diff-box">
          <div class="pb-mm-diff-lbl">NIVEL DE DIFICULTAD</div>
          <div class="pb-mm-diff-tabs" id="pb-mm-diff-tabs"></div>
          <div class="pb-mm-diff-desc" id="pb-mm-diff-desc">${diffProfile.tagline}</div>
        </div>

        <div class="pb-mm-primary-stack" id="pb-mm-modes"></div>

        <div class="pb-mm-sec-grid">
          <button type="button" id="pb-mm-levels" class="pb-mm-btn pb-mm-sec pb-ui-btn">🗺 ELEGIR SECTOR (M1)</button>
          <button type="button" id="pb-mm-settings" class="pb-mm-btn pb-mm-sec pb-ui-btn">⚙ AJUSTES</button>
          <button type="button" id="pb-mm-scores" class="pb-mm-btn pb-mm-sec pb-ui-btn">🏆 PUNTUACIONES</button>
          <button type="button" id="pb-mm-controls" class="pb-mm-btn pb-mm-sec pb-ui-btn">🎮 CONTROLES / CRÉDITOS</button>
        </div>

        <button type="button" id="pb-mm-fullscreen" class="pb-mm-btn pb-mm-fs pb-ui-btn"></button>
      </div>
    `;

    // 1. Difficulty selector pills
    const diffTabs = wrap.querySelector('#pb-mm-diff-tabs') as HTMLElement;
    const diffDesc = wrap.querySelector('#pb-mm-diff-desc') as HTMLElement;

    for (const diffId of DIFFICULTY_ORDER) {
      const prof = DIFFICULTY_PROFILES[diffId];
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `pb-mm-diff-btn pb-ui-btn ${diffId === this.selectedDifficulty ? 'pb-active' : ''}`;
      tab.textContent = prof.label;

      this.bindBtn(tab, () => {
        this.sound.playUiClick();
        this.selectedDifficulty = diffId;
        SaveSystem.setPreferredDifficulty(diffId);
        this.callbacks.onDifficultyChanged(diffId);
        diffDesc.textContent = prof.tagline;
        diffTabs.querySelectorAll('.pb-mm-diff-btn').forEach((el) => el.classList.remove('pb-active'));
        tab.classList.add('pb-active');
      });
      diffTabs.appendChild(tab);
    }

    // 2. Modular Mode Stack (Nueva Campaña, Continuar + registered future modes like Supervivencia / Coop LAN)
    const modeDescriptors: MenuModeDescriptor[] = [
      {
        id: 'new_campaign',
        label: '▶ SELECCIÓN DE CAMPAÑA',
        badge: 'SAGA 6 MUNDOS',
        enabled: true,
        primary: true,
        onSelect: () => {
          this.sound.playUiConfirm();
          this.renderView('worlds');
        }
      },
      {
        id: 'continue_campaign',
        label: '⏯ CONTINUAR',
        badge: savedBadge,
        enabled: saved !== null,
        onSelect: () => {
          if (!saved) return;
          this.sound.playUiConfirm();
          this.callbacks.onContinueCampaign(saved);
        }
      },
      ...this.extraModes
    ];

    const modeContainer = wrap.querySelector('#pb-mm-modes') as HTMLElement;
    for (const item of modeDescriptors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = !item.enabled;
      btn.className = [
        'pb-mm-btn',
        'pb-ui-btn',
        item.primary ? 'pb-mm-cta' : 'pb-mm-mode',
        !item.enabled ? 'pb-disabled' : ''
      ]
        .filter(Boolean)
        .join(' ');

      btn.innerHTML = `
        <span class="pb-mm-btn-main">${item.label}</span>
        ${item.badge ? `<small class="pb-mm-btn-badge">${item.badge}</small>` : ''}
      `;

      if (item.enabled) {
        this.bindBtn(btn, item.onSelect);
      }
      modeContainer.appendChild(btn);
    }

    // 3. Secondary menu modals
    this.bindBtn(wrap.querySelector('#pb-mm-levels') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('levels');
    });
    this.bindBtn(wrap.querySelector('#pb-mm-settings') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('settings');
    });
    this.bindBtn(wrap.querySelector('#pb-mm-scores') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('scores');
    });
    this.bindBtn(wrap.querySelector('#pb-mm-controls') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('controls');
    });

    const fsBtn = wrap.querySelector('#pb-mm-fullscreen') as HTMLButtonElement;
    this.fullscreenBtnEl = fsBtn;
    this.syncFullscreenButtonLabel();
    this.bindBtn(fsBtn, () => {
      this.sound.playUiClick();
      void toggleFullscreen(this.root.parentElement ?? document.documentElement).then((res) => {
        this.syncFullscreenButtonLabel();
        if (!res.supported && this.fullscreenBtnEl) {
          this.fullscreenBtnEl.textContent = '⛶ INSTALA LA APP PARA PANTALLA COMPLETA';
        }
      });
    });

    return wrap;
  }

  private syncFullscreenButtonLabel(): void {
    if (!this.fullscreenBtnEl) return;
    const active = isFullscreenActive();
    this.fullscreenBtnEl.classList.toggle('pb-fs-on', active);
    this.fullscreenBtnEl.textContent = active
      ? '🗗 SALIR DE PANTALLA COMPLETA'
      : '⛶ PANTALLA COMPLETA';
  }

  private buildWorldsCampaignView(): HTMLElement {
    const prof = DIFFICULTY_PROFILES[this.selectedDifficulty];

    const card = document.createElement('div');
    card.className = 'pb-mm-subcard pb-mm-worlds-card pb-modal-card';

    const chainHtml = WEAPON_EVOLUTION_CHAIN.map(
      (step, idx) =>
        `<span class="pb-mm-wpn-step" style="border-color:${step.color};color:${step.color}">${step.label}</span>` +
        (idx < WEAPON_EVOLUTION_CHAIN.length - 1
          ? '<span class="pb-mm-wpn-arrow">➔</span>'
          : '')
    ).join('');

    card.innerHTML = `
      <div class="pb-mm-sub-tag">SELECCIÓN DE CAMPAÑA // DIFICULTAD: ${prof.label}</div>
      <div class="pb-mm-sub-title">SAGA DE 6 MUNDOS — PHOBOS BREACH</div>
      <div class="pb-mm-wpn-chain-box">
        <div class="pb-mm-wpn-chain-lbl">PROGRESIÓN DE ARSENAL EN LA SAGA</div>
        <div class="pb-mm-wpn-chain-row">${chainHtml}</div>
      </div>
      <div class="pb-mm-world-list" id="pb-mm-world-list"></div>
      <button type="button" id="pb-mm-worlds-back" class="pb-mm-back-btn pb-ui-btn">← VOLVER AL MENÚ PRINCIPAL</button>
    `;

    const listEl = card.querySelector('#pb-mm-world-list') as HTMLElement;
    for (const world of CAMPAIGN_WORLDS) {
      listEl.appendChild(this.buildWorldChapterCard(world));
    }

    this.bindBtn(card.querySelector('#pb-mm-worlds-back') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('home');
    });

    return card;
  }

  private buildWorldChapterCard(world: CampaignWorldDescriptor): HTMLElement {
    const playable = isWorldPlayable(world);
    const el = document.createElement('div');
    el.className = `pb-mm-world-item ${playable ? 'pb-world-playable' : 'pb-world-locked'}`;
    el.style.setProperty('--pb-w-accent', world.accentColor);

    const arsenalChips = world.arsenalPreview
      .map((w) => `<span class="pb-mm-arsenal-chip">${w}</span>`)
      .join('');

    el.innerHTML = `
      <div class="pb-mm-world-top">
        <div class="pb-mm-world-titles">
          <div class="pb-mm-world-code">${world.code} // ${world.title}</div>
          <div class="pb-mm-world-sub">${world.subtitle}</div>
        </div>
        <span class="pb-mm-world-badge ${playable ? 'pb-wb-live' : 'pb-wb-exp'}">
          ${playable ? `★ ${world.expansionStatusLabel}` : `🔒 ${world.expansionStatusLabel}`}
        </span>
      </div>
      <div class="pb-mm-world-meta">
        <span class="pb-mm-world-tier">⚡ ${world.weaponTierLabel}</span>
        <span class="pb-mm-world-sec">${world.sectorSummary}</span>
      </div>
      <p class="pb-mm-world-desc">${world.aestheticDesc}</p>
      <div class="pb-mm-arsenal-row">${arsenalChips}</div>
      ${
        playable
          ? `
        <div class="pb-mm-world-actions">
          <button type="button" class="pb-mm-btn pb-mm-cta pb-ui-btn pb-w-play-btn">
            <span class="pb-mm-btn-main">▶ INICIAR ${world.code}</span>
            <small class="pb-mm-btn-badge">CAMPAÑA COMPLETA</small>
          </button>
          <button type="button" class="pb-mm-btn pb-mm-sec pb-ui-btn pb-w-sec-btn">🗺 SECTORES (1–4)</button>
        </div>
      `
          : ''
      }
    `;

    if (playable) {
      const playBtn = el.querySelector('.pb-w-play-btn') as HTMLButtonElement;
      const secBtn = el.querySelector('.pb-w-sec-btn') as HTMLButtonElement;
      this.bindBtn(playBtn, () => {
        this.sound.playUiConfirm();
        this.renderView('briefing');
      });
      this.bindBtn(secBtn, () => {
        this.sound.playUiClick();
        this.renderView('levels');
      });
    }

    return el;
  }

  private buildBriefingView(): HTMLElement {
    const prof = DIFFICULTY_PROFILES[this.selectedDifficulty];
    const firstSector = LEVEL_NARRATIVES[0];

    const card = document.createElement('div');
    card.className = 'pb-mm-subcard pb-modal-card';
    card.innerHTML = `
      <div class="pb-mm-sub-tag">TRANSMISIÓN DE EMERGENCIA // PROTOCOLO CERO</div>
      <div class="pb-mm-sub-title">BRIEFING TÁCTICO: BRECHA EN FOBOS</div>
      <div class="pb-mm-brief-meta">
        <span>DESTINO: <b>${firstSector.code} — ${firstSector.title}</b></span>
        <span>DIFICULTAD: <b>${prof.label}</b></span>
      </div>
      <div class="pb-mm-brief-body">
        <p>${CAMPAIGN_INTRO_TEXT}</p>
        <p class="pb-mm-brief-obj">▣ ${firstSector.introBanner}</p>
      </div>
      <div class="pb-mm-sub-actions">
        <button type="button" id="pb-mm-deploy" class="pb-mm-btn pb-mm-cta pb-ui-btn">
          <span class="pb-mm-btn-main">▶ SALTAR / DESPLEGAR EN FOBOS</span>
          <small class="pb-mm-btn-badge">ENTER / ESPACIO</small>
        </button>
        <button type="button" id="pb-mm-brief-back" class="pb-mm-back-btn pb-ui-btn">← VOLVER A SELECCIÓN DE CAMPAÑA (6 MUNDOS)</button>
      </div>
    `;

    this.bindBtn(card.querySelector('#pb-mm-deploy') as HTMLButtonElement, () => {
      this.deployNewCampaign();
    });
    this.bindBtn(card.querySelector('#pb-mm-brief-back') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('worlds');
    });

    return card;
  }

  private deployNewCampaign(): void {
    this.sound.playUiConfirm();
    this.callbacks.onStartNewCampaign(this.selectedDifficulty);
  }

  private buildLevelSelectView(): HTMLElement {
    const unlockedMax = SaveSystem.getHighestUnlockedLevel();
    const prof = DIFFICULTY_PROFILES[this.selectedDifficulty];

    const card = document.createElement('div');
    card.className = 'pb-mm-subcard pb-modal-card';
    card.innerHTML = `
      <div class="pb-mm-sub-tag">MUNDO 01: ESTACIÓN FOBOS // DIFICULTAD: ${prof.label}</div>
      <div class="pb-mm-sub-title">SELECCIONAR SECTOR (1–4)</div>
      <div class="pb-mm-lvl-list" id="pb-mm-lvl-list"></div>
      <div class="pb-mm-sub-actions">
        <button type="button" id="pb-mm-lvl-worlds" class="pb-mm-back-btn pb-ui-btn" style="border-color:rgba(120,255,170,0.45);color:#b8ffd2">🌌 VER SAGA COMPLETA (6 MUNDOS)</button>
        <button type="button" id="pb-mm-lvl-back" class="pb-mm-back-btn pb-ui-btn">← VOLVER AL MENÚ PRINCIPAL</button>
      </div>
    `;

    const listEl = card.querySelector('#pb-mm-lvl-list') as HTMLElement;
    for (let i = 0; i < LEVEL_NARRATIVES.length; i++) {
      const lore = LEVEL_NARRATIVES[i];
      const unlocked = i <= unlockedMax;

      const row = document.createElement('button');
      row.type = 'button';
      row.disabled = !unlocked;
      row.className = `pb-mm-lvl-card pb-ui-btn ${unlocked ? 'pb-unlocked' : 'pb-locked'}`;
      row.innerHTML = `
        <div class="pb-mm-lvl-info">
          <strong>${lore.code} // ${lore.title}</strong>
          <span>${unlocked ? lore.subtitle : '🔒 BLOQUEADO — SUPERA EL SECTOR ANTERIOR'}</span>
        </div>
        <div class="pb-mm-lvl-go">${unlocked ? 'DESPLEGAR ▶' : '🔒'}</div>
      `;

      if (unlocked) {
        this.bindBtn(row, () => {
          this.sound.playUiConfirm();
          this.callbacks.onSelectLevel(i, this.selectedDifficulty);
        });
      }
      listEl.appendChild(row);
    }

    this.bindBtn(card.querySelector('#pb-mm-lvl-worlds') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('worlds');
    });
    this.bindBtn(card.querySelector('#pb-mm-lvl-back') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('home');
    });

    return card;
  }

  private buildHighScoresView(): HTMLElement {
    const scores = SaveSystem.loadHighScores();

    const card = document.createElement('div');
    card.className = 'pb-mm-subcard pb-modal-card';

    let rowsHtml = '';
    if (scores.length === 0) {
      rowsHtml = `
        <div class="pb-mm-empty-scores">
          AÚN NO HAY REGISTROS DE COMBATE LOCALES.<br/>
          Completa un sector o derrota a Overlord Malakor para registrar tu puntuación.
        </div>
      `;
    } else {
      rowsHtml = `
        <div class="pb-mm-score-table">
          <div class="pb-mm-score-hdr">
            <span>#</span>
            <span>PUNTOS</span>
            <span>DIF.</span>
            <span>ESTADO</span>
            <span>TIEMPO</span>
          </div>
          ${scores
            .map(
              (s, idx) => `
            <div class="pb-mm-score-row ${idx === 0 ? 'pb-top-rank' : ''}">
              <span>#${idx + 1}</span>
              <strong>${s.score.toLocaleString('es-ES')}</strong>
              <span>${DIFFICULTY_PROFILES[s.difficulty]?.label ?? 'VETERANO'}</span>
              <span>${s.outcomeLabel} (${s.killPct}%K)</span>
              <span>${formatTimeMMSS(s.totalTimeSec)}</span>
            </div>
          `
            )
            .join('')}
        </div>
      `;
    }

    card.innerHTML = `
      <div class="pb-mm-sub-tag">ARCHIVO TÁCTICO UAC // LOCALSTORAGE</div>
      <div class="pb-mm-sub-title">🏆 MEJORES PUNTUACIONES</div>
      ${rowsHtml}
      <div class="pb-mm-sub-actions">
        ${scores.length > 0 ? '<button type="button" id="pb-mm-clear-sc" class="pb-mm-clear-btn pb-ui-btn">BORRAR REGISTROS LOCALES</button>' : ''}
        <button type="button" id="pb-mm-sc-back" class="pb-mm-back-btn pb-ui-btn">← VOLVER AL MENÚ PRINCIPAL</button>
      </div>
    `;

    const clearBtn = card.querySelector('#pb-mm-clear-sc') as HTMLButtonElement | null;
    if (clearBtn) {
      this.bindBtn(clearBtn, () => {
        this.sound.playUiClick();
        SaveSystem.clearHighScores();
        this.renderView('scores');
      });
    }

    this.bindBtn(card.querySelector('#pb-mm-sc-back') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('home');
    });

    return card;
  }

  private buildControlsAndCreditsView(): HTMLElement {
    const card = document.createElement('div');
    card.className = 'pb-mm-subcard pb-modal-card';
    card.innerHTML = `
      <div class="pb-mm-sub-tag">MANUAL DE OPERACIONES // UAC-FOBOS</div>
      <div class="pb-mm-sub-title">CONTROLES Y CRÉDITOS</div>

      <div class="pb-mm-ctrl-cols">
        <div class="pb-mm-ctrl-box">
          <h4>🖥 ESCRITORIO (PC)</h4>
          <ul>
            <li><b>WASD / Flechas:</b> Movimiento</li>
            <li><b>Ratón:</b> Girar cámara (Pointer Lock o Clic Der.)</li>
            <li><b>Clic Izq / F:</b> Disparar arma</li>
            <li><b>E / Espacio:</b> Abrir puertas y terminales</li>
            <li><b>Shift:</b> Sprint táctico</li>
            <li><b>1–6 / Rueda:</b> Cambiar de arma</li>
            <li><b>Tab / M:</b> Automapa táctico</li>
            <li><b>ESC:</b> Menú de Pausa</li>
          </ul>
        </div>
        <div class="pb-mm-ctrl-box">
          <h4>📱 TELÉFONO / TABLET</h4>
          <ul>
            <li><b>Joystick Izq.:</b> Moverse (borde = Sprint)</li>
            <li><b>Zona Derecha:</b> Deslizar para girar cámara</li>
            <li><b>Botón Rojo:</b> Fuego (mantener para ráfaga)</li>
            <li><b>USAR:</b> Puertas, llaves, secretos y salida</li>
            <li><b>◀ ANT / SIG ▶:</b> Cambiar arma</li>
            <li><b>MAPA / PAUSA:</b> Automapa y Ajustes</li>
          </ul>
        </div>
      </div>

      <div class="pb-mm-credits">
        <strong>PHOBOS BREACH // EDICIÓN ESTUDIO 2.5D</strong>
        <span>Motor Raycasting DDA en TypeScript + HTML5 ImageData + Síntesis Procedural Pixel-Art & Web Audio Synth-Metal (0 archivos externos).</span>
        <span>Inspirado en el clásico DOOM (1993) de id Software.</span>
      </div>

      <button type="button" id="pb-mm-ctrl-back" class="pb-mm-back-btn pb-ui-btn">← VOLVER AL MENÚ PRINCIPAL</button>
    `;

    this.bindBtn(card.querySelector('#pb-mm-ctrl-back') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.renderView('home');
    });

    return card;
  }

  // =========================================================================
  // ANIMATED PHOBOS / DIMENSIONAL BREACH CINEMATIC BACKDROP
  // =========================================================================

  private initBackdropParticles(): void {
    this.stars.length = 0;
    for (let i = 0; i < 95; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random() * 0.72,
        r: Math.random() < 0.2 ? 1.8 : 1.0,
        phase: Math.random() * Math.PI * 2
      });
    }

    this.embers.length = 0;
    for (let i = 0; i < 56; i++) {
      this.embers.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.04,
        vy: -(0.04 + Math.random() * 0.11),
        size: 1.4 + Math.random() * 2.6,
        alpha: 0.25 + Math.random() * 0.65,
        hue: Math.random() < 0.35 ? 285 : 14 + Math.random() * 26
      });
    }
  }

  private resizeBackdrop(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, Math.floor(window.innerWidth * dpr * 0.75));
    const h = Math.max(240, Math.floor(window.innerHeight * dpr * 0.75));
    if (this.bgCanvas.width !== w || this.bgCanvas.height !== h) {
      this.bgCanvas.width = w;
      this.bgCanvas.height = h;
    }
  }

  private readonly tickBackdrop = (now: number): void => {
    if (!this.visible) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) * 0.001));
    this.lastTs = now;
    this.animSec += dt;

    this.drawBackdrop(dt);
    this.rafId = requestAnimationFrame(this.tickBackdrop);
  };

  private drawBackdrop(dt: number): void {
    const ctx = this.bgCtx;
    const w = this.bgCanvas.width;
    const h = this.bgCanvas.height;
    const t = this.animSec;

    // 1. Deep Martian Void Sky Gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, '#07050c');
    skyGrad.addColorStop(0.48, '#190914');
    skyGrad.addColorStop(0.82, '#361015');
    skyGrad.addColorStop(1, '#12070b');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. Starfield
    for (let i = 0; i < this.stars.length; i++) {
      const st = this.stars[i];
      const tw = 0.45 + 0.55 * Math.sin(t * 2.1 + st.phase);
      ctx.fillStyle = `rgba(245, 225, 210, ${(tw * 0.72).toFixed(2)})`;
      ctx.fillRect(st.x * w, st.y * h, st.r, st.r);
    }

    // 3. Red Planet Mars looming on upper-left orbital horizon
    const marsX = w * 0.16;
    const marsY = h * 0.24;
    const marsR = Math.min(w, h) * 0.17;
    const marsGrad = ctx.createRadialGradient(
      marsX - marsR * 0.3,
      marsY - marsR * 0.25,
      marsR * 0.1,
      marsX,
      marsY,
      marsR
    );
    marsGrad.addColorStop(0, 'rgba(215, 78, 42, 0.55)');
    marsGrad.addColorStop(0.65, 'rgba(120, 26, 18, 0.38)');
    marsGrad.addColorStop(1, 'rgba(20, 6, 10, 0)');
    ctx.fillStyle = marsGrad;
    ctx.beginPath();
    ctx.arc(marsX, marsY, marsR, 0, Math.PI * 2);
    ctx.fill();

    // 4. Dimensional Breach Portal Vortex (Center-Right Horizon)
    const riftX = w * 0.5;
    const riftY = h * 0.46;
    const baseR = Math.min(w, h) * 0.27;
    const pulse = 1 + Math.sin(t * 2.8) * 0.06;

    const aura = ctx.createRadialGradient(riftX, riftY, baseR * 0.05, riftX, riftY, baseR * 1.45 * pulse);
    aura.addColorStop(0, 'rgba(255, 220, 140, 0.42)');
    aura.addColorStop(0.24, 'rgba(235, 48, 56, 0.36)');
    aura.addColorStop(0.55, 'rgba(138, 28, 175, 0.22)');
    aura.addColorStop(1, 'rgba(10, 4, 14, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(riftX, riftY, baseR * 1.45 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Rotating dimensional energy rings
    ctx.save();
    ctx.translate(riftX, riftY);
    for (let ring = 0; ring < 3; ring++) {
      const rr = baseR * (0.34 + ring * 0.22) * pulse;
      const dir = ring % 2 === 0 ? 1 : -1;
      ctx.strokeStyle =
        ring === 0
          ? 'rgba(255, 196, 98, 0.45)'
          : ring === 1
            ? 'rgba(255, 68, 68, 0.35)'
            : 'rgba(175, 65, 235, 0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let seg = 0; seg < 5; seg++) {
        const a0 = t * (0.7 + ring * 0.25) * dir + seg * ((Math.PI * 2) / 5);
        ctx.arc(0, 0, rr, a0, a0 + 0.65);
        ctx.stroke();
        ctx.beginPath();
      }
    }

    // Crackling breach lightning tendrils
    for (let b = 0; b < 6; b++) {
      const baseAng = t * 0.55 + b * ((Math.PI * 2) / 6);
      ctx.strokeStyle = b % 2 === 0 ? 'rgba(255, 130, 80, 0.36)' : 'rgba(200, 110, 255, 0.32)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      let px = 0;
      let py = 0;
      for (let s = 1; s <= 4; s++) {
        const dist = (baseR * 0.95 * s) / 4;
        const jitter = Math.sin(t * 11 + b * 3.7 + s * 2.3) * 0.16;
        px = Math.cos(baseAng + jitter) * dist;
        py = Math.sin(baseAng + jitter) * dist;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 5. Rising Plasma / Magma Embers
    for (let i = 0; i < this.embers.length; i++) {
      const em = this.embers[i];
      em.x += em.vx * dt;
      em.y += em.vy * dt;
      if (em.y < -0.04) {
        em.y = 1.02;
        em.x = Math.random();
      }
      if (em.x < 0) em.x += 1;
      if (em.x > 1) em.x -= 1;

      ctx.fillStyle = `hsla(${em.hue}, 92%, 62%, ${em.alpha.toFixed(2)})`;
      ctx.fillRect(em.x * w, em.y * h, em.size, em.size);
    }

    // 6. Jagged Phobos Stickney Crater Ridge & UAC Outpost Silhouette
    ctx.fillStyle = '#0c080f';
    ctx.beginPath();
    ctx.moveTo(0, h);
    const ridgePts: readonly [number, number][] = [
      [0, 0.78],
      [0.09, 0.73],
      [0.17, 0.76],
      [0.25, 0.69],
      [0.34, 0.79],
      [0.43, 0.84],
      [0.57, 0.84],
      [0.66, 0.78],
      [0.75, 0.68],
      [0.84, 0.74],
      [0.93, 0.71],
      [1.0, 0.77]
    ];
    for (const [rx, ry] of ridgePts) {
      ctx.lineTo(rx * w, ry * h);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // UAC Hangar Tower silhouettes + blinking red hazard beacon
    const towerX = Math.floor(w * 0.22);
    const towerY = Math.floor(h * 0.63);
    ctx.fillStyle = '#09060c';
    ctx.fillRect(towerX, towerY, Math.max(14, w * 0.035), h * 0.2);
    ctx.fillRect(towerX + Math.max(18, w * 0.042), towerY + h * 0.04, Math.max(10, w * 0.02), h * 0.16);

    const blink = 0.35 + 0.65 * Math.max(0, Math.sin(t * 4.2));
    ctx.fillStyle = `rgba(255, 60, 48, ${blink.toFixed(2)})`;
    ctx.fillRect(towerX + 3, towerY - 3, 3, 3);
  }

  private bindBtn(btn: HTMLButtonElement, fn: () => void): void {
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

  private injectStyles(): void {
    if (document.getElementById('pb-main-menu-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-main-menu-styles';
    style.textContent = `
      .pb-main-menu {
        position: absolute;
        inset: 0;
        z-index: 55;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #08060c;
        pointer-events: auto;
        overflow: hidden;
      }
      .pb-mm-bg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        display: block;
        image-rendering: pixelated;
        pointer-events: none;
      }
      .pb-mm-stage {
        position: relative;
        z-index: 2;
        width: 100%;
        max-height: 100dvh;
        overflow-y: auto;
        padding: calc(env(safe-area-inset-top, 0px) + 12px) 14px calc(env(safe-area-inset-bottom, 0px) + 12px);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .pb-mm-home {
        width: min(460px, 94vw);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
      }
      .pb-mm-brand {
        text-align: center;
      }
      .pb-mm-kicker {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 1.8px;
        color: #f0b254;
        text-shadow: 0 2px 6px #000;
      }
      .pb-mm-logo {
        font-size: clamp(28px, 6.8vw, 44px);
        font-weight: 900;
        letter-spacing: 3px;
        color: #fff2df;
        text-shadow: 0 0 18px rgba(255, 72, 48, 0.68), 0 4px 10px #000;
        line-height: 1.05;
        margin: 3px 0;
      }
      .pb-mm-logo span {
        color: #ff4f3d;
      }
      .pb-mm-ver {
        font-size: 9.5px;
        letter-spacing: 1.1px;
        color: rgba(225, 212, 198, 0.78);
        text-shadow: 0 1px 4px #000;
      }
      .pb-mm-panel,
      .pb-mm-subcard {
        width: 100%;
        padding: 15px 16px;
        background: rgba(13, 10, 20, 0.88);
        backdrop-filter: blur(6px);
        -webkit-backdrop-filter: blur(6px);
        border: 1.5px solid rgba(240, 178, 84, 0.68);
        border-radius: 6px;
        box-shadow: 0 16px 46px rgba(0, 0, 0, 0.88);
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .pb-mm-subcard {
        width: min(520px, 94vw);
      }
      .pb-mm-worlds-card {
        width: min(610px, 95vw);
      }
      .pb-mm-wpn-chain-box {
        padding: 7px 10px;
        background: rgba(18, 15, 28, 0.85);
        border: 1px solid rgba(240, 178, 84, 0.28);
        border-radius: 4px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
      }
      .pb-mm-wpn-chain-lbl {
        font-size: 8.5px;
        font-weight: 800;
        letter-spacing: 1.1px;
        color: #bfb3a3;
      }
      .pb-mm-wpn-chain-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 4px;
      }
      .pb-mm-wpn-step {
        font-size: 8.8px;
        font-weight: 800;
        letter-spacing: 0.6px;
        padding: 2px 6px;
        border: 1px solid currentColor;
        border-radius: 3px;
        background: rgba(8, 8, 14, 0.72);
      }
      .pb-mm-wpn-arrow {
        font-size: 9px;
        color: rgba(240, 178, 84, 0.75);
      }
      .pb-mm-world-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-height: min(56dvh, 430px);
        overflow-y: auto;
        padding-right: 3px;
      }
      .pb-mm-world-item {
        padding: 10px 12px;
        background: rgba(22, 18, 32, 0.92);
        border: 1px solid rgba(215, 198, 175, 0.26);
        border-left: 4px solid var(--pb-w-accent, #f0b254);
        border-radius: 5px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .pb-mm-world-item.pb-world-playable {
        background: linear-gradient(145deg, rgba(16, 32, 26, 0.94), rgba(20, 18, 32, 0.95));
        border-color: rgba(120, 255, 170, 0.58);
        border-left: 4px solid #78ffaa;
        box-shadow: 0 4px 18px rgba(78, 242, 170, 0.14);
      }
      .pb-mm-world-item.pb-world-locked {
        opacity: 0.88;
      }
      .pb-mm-world-top {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: 6px;
      }
      .pb-mm-world-titles {
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .pb-mm-world-code {
        font-size: 12.5px;
        font-weight: 900;
        letter-spacing: 0.9px;
        color: #fff3df;
      }
      .pb-mm-world-item.pb-world-playable .pb-mm-world-code {
        color: #a8ffd0;
      }
      .pb-mm-world-sub {
        font-size: 9.5px;
        color: #c2b6a6;
      }
      .pb-mm-world-badge {
        font-size: 8.5px;
        font-weight: 800;
        letter-spacing: 0.6px;
        padding: 2px 7px;
        border-radius: 3px;
        white-space: nowrap;
      }
      .pb-wb-live {
        background: rgba(32, 118, 68, 0.9);
        border: 1px solid #78ffaa;
        color: #eafff2;
      }
      .pb-wb-exp {
        background: rgba(42, 26, 48, 0.88);
        border: 1px solid rgba(240, 178, 84, 0.48);
        color: #ffd685;
      }
      .pb-mm-world-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 9.5px;
      }
      .pb-mm-world-tier {
        font-weight: 800;
        color: var(--pb-w-accent, #ffd166);
        letter-spacing: 0.5px;
      }
      .pb-mm-world-sec {
        color: #cfc4b4;
        font-weight: 700;
      }
      .pb-mm-world-desc {
        margin: 0;
        font-size: 10px;
        line-height: 1.42;
        color: #ddd4c7;
      }
      .pb-mm-arsenal-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .pb-mm-arsenal-chip {
        font-size: 8.5px;
        font-weight: 700;
        padding: 2px 6px;
        background: rgba(10, 10, 18, 0.78);
        border: 1px solid rgba(220, 205, 185, 0.24);
        border-radius: 3px;
        color: #efe5d6;
      }
      .pb-mm-world-actions {
        display: grid;
        grid-template-columns: 1.5fr 1fr;
        gap: 6px;
        margin-top: 3px;
      }
      @media (max-width: 520px) {
        .pb-mm-world-actions {
          grid-template-columns: 1fr;
        }
      }
      .pb-mm-diff-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        padding-bottom: 8px;
        border-bottom: 1px solid rgba(240, 178, 84, 0.22);
      }
      .pb-mm-diff-lbl {
        font-size: 9.5px;
        font-weight: 800;
        letter-spacing: 1.2px;
        color: #c8bca8;
      }
      .pb-mm-diff-tabs {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
        width: 100%;
      }
      .pb-mm-diff-btn {
        font-family: inherit;
        font-size: 11px;
        font-weight: 800;
        padding: 6px 4px;
        color: #cbbfb0;
        background: rgba(28, 23, 38, 0.86);
        border: 1px solid rgba(205, 190, 170, 0.3);
        border-radius: 4px;
        cursor: pointer;
      }
      .pb-mm-diff-btn.pb-active {
        color: #161008;
        background: #f0b254;
        border-color: #ffe3a6;
        box-shadow: 0 0 12px rgba(240, 178, 84, 0.38);
      }
      .pb-mm-diff-desc {
        font-size: 10px;
        color: #dfd5c6;
        text-align: center;
        min-height: 14px;
      }
      .pb-mm-primary-stack {
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .pb-mm-btn {
        width: 100%;
        font-family: inherit;
        padding: 10px 12px;
        border-radius: 4px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        transition: filter 0.12s ease, border-color 0.12s ease;
        touch-action: manipulation;
      }
      .pb-mm-cta {
        background: linear-gradient(to right, #c92f22, #991a14);
        border: 1.5px solid #ff947d;
        color: #fff;
      }
      .pb-mm-mode {
        background: rgba(30, 25, 44, 0.92);
        border: 1.5px solid rgba(120, 255, 170, 0.52);
        color: #e8fced;
      }
      .pb-mm-btn.pb-disabled {
        opacity: 0.38;
        cursor: not-allowed;
        border-color: rgba(170, 160, 150, 0.25);
        filter: grayscale(0.6);
      }
      .pb-mm-btn:not(.pb-disabled):hover {
        filter: brightness(1.16);
      }
      .pb-mm-btn-main {
        font-size: 12.5px;
        font-weight: 800;
        letter-spacing: 1px;
      }
      .pb-mm-btn-badge {
        font-size: 9.5px;
        font-weight: 700;
        padding: 2px 6px;
        background: rgba(0, 0, 0, 0.36);
        border-radius: 3px;
        color: #ffd98e;
      }
      .pb-mm-sec-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 6px;
      }
      .pb-mm-sec {
        justify-content: center;
        padding: 8px 6px;
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.5px;
        color: #e5dccf;
        background: rgba(26, 22, 38, 0.88);
        border: 1px solid rgba(210, 195, 175, 0.32);
      }
      .pb-mm-sec:hover {
        border-color: #f0b254;
      }
      .pb-mm-fs {
        justify-content: center;
        padding: 8px 10px;
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.9px;
        color: #ffd98e;
        background: rgba(34, 25, 16, 0.88);
        border: 1px solid rgba(240, 178, 84, 0.52);
      }
      .pb-mm-fs:hover {
        border-color: #ffd166;
      }
      .pb-mm-fs.pb-fs-on {
        color: #78ffaa;
        background: rgba(16, 36, 26, 0.88);
        border-color: rgba(120, 255, 170, 0.6);
      }

      /* Sub-views (Briefing, Level Select, High Scores, Controls/Credits) */
      .pb-mm-sub-tag {
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 1.3px;
        color: #f0b254;
        text-align: center;
      }
      .pb-mm-sub-title {
        font-size: 18px;
        font-weight: 800;
        letter-spacing: 1.4px;
        color: #fff3df;
        text-align: center;
        border-bottom: 1px solid rgba(240, 178, 84, 0.25);
        padding-bottom: 7px;
      }
      .pb-mm-brief-meta {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 6px;
        font-size: 10px;
        color: #bfb3a2;
      }
      .pb-mm-brief-meta b {
        color: #78ffaa;
      }
      .pb-mm-brief-body {
        padding: 10px 12px;
        background: rgba(8, 16, 13, 0.82);
        border: 1px solid rgba(95, 240, 155, 0.4);
        border-left: 3px solid #5ef09a;
        border-radius: 4px;
        font-size: 11.5px;
        line-height: 1.5;
        color: #dcf7e6;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .pb-mm-brief-obj {
        color: #ffd166;
        font-weight: 700;
        font-size: 11px;
      }
      .pb-mm-sub-actions {
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .pb-mm-back-btn,
      .pb-mm-clear-btn {
        width: 100%;
        padding: 9px 12px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.8px;
        color: #dfd5c6;
        background: rgba(28, 24, 40, 0.92);
        border: 1px solid rgba(210, 195, 175, 0.36);
        border-radius: 4px;
        cursor: pointer;
      }
      .pb-mm-clear-btn {
        color: #ffa59c;
        border-color: rgba(255, 95, 80, 0.42);
        background: rgba(58, 16, 20, 0.72);
      }
      .pb-mm-lvl-list {
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .pb-mm-lvl-card {
        width: 100%;
        padding: 9px 11px;
        font-family: inherit;
        text-align: left;
        background: rgba(25, 20, 36, 0.9);
        border: 1px solid rgba(220, 200, 175, 0.32);
        border-radius: 4px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        color: #efe6d8;
        cursor: pointer;
      }
      .pb-mm-lvl-card.pb-unlocked:hover {
        border-color: #f0b254;
        background: rgba(38, 30, 52, 0.95);
      }
      .pb-mm-lvl-card.pb-locked {
        opacity: 0.44;
        cursor: not-allowed;
      }
      .pb-mm-lvl-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .pb-mm-lvl-info strong {
        font-size: 11.5px;
        color: #ffd88a;
      }
      .pb-mm-lvl-info span {
        font-size: 9.5px;
        color: #bfb3a3;
      }
      .pb-mm-lvl-go {
        font-size: 10.5px;
        font-weight: 800;
        color: #78ffaa;
        white-space: nowrap;
      }
      .pb-mm-empty-scores {
        padding: 18px 12px;
        text-align: center;
        font-size: 11px;
        line-height: 1.5;
        color: #c7bba9;
        background: rgba(20, 16, 28, 0.72);
        border-radius: 4px;
      }
      .pb-mm-score-table {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 10.5px;
      }
      .pb-mm-score-hdr,
      .pb-mm-score-row {
        display: grid;
        grid-template-columns: 30px 76px 76px 1fr 54px;
        align-items: center;
        gap: 6px;
        padding: 5px 8px;
      }
      .pb-mm-score-hdr {
        font-size: 9px;
        font-weight: 800;
        color: #a99d8d;
        border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      }
      .pb-mm-score-row {
        background: rgba(24, 20, 35, 0.82);
        border: 1px solid rgba(215, 198, 175, 0.18);
        border-radius: 3px;
        color: #e4dbce;
      }
      .pb-mm-score-row strong {
        color: #ffd166;
      }
      .pb-mm-score-row.pb-top-rank {
        border-color: rgba(120, 255, 170, 0.55);
        background: rgba(18, 38, 28, 0.75);
      }
      .pb-mm-ctrl-cols {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8px;
      }
      @media (max-width: 520px) {
        .pb-mm-ctrl-cols {
          grid-template-columns: 1fr;
        }
      }
      .pb-mm-ctrl-box {
        padding: 8px 10px;
        background: rgba(22, 18, 32, 0.82);
        border: 1px solid rgba(220, 200, 175, 0.22);
        border-radius: 4px;
      }
      .pb-mm-ctrl-box h4 {
        font-size: 10.5px;
        color: #f0b254;
        margin-bottom: 5px;
      }
      .pb-mm-ctrl-box ul {
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 10px;
        color: #ddd3c5;
      }
      .pb-mm-ctrl-box b {
        color: #78ffaa;
      }
      .pb-mm-credits {
        padding: 8px 10px;
        background: rgba(10, 8, 16, 0.72);
        border-left: 3px solid #ff5c4d;
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 10px;
        color: #cbc0b0;
      }
      .pb-mm-credits strong {
        color: #ffd166;
        font-size: 10.5px;
      }
    `;
    document.head.appendChild(style);
  }
}
