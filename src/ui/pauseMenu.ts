import { ProceduralSoundEngine } from '../audio/soundEngine';
import { GameLoop } from '../engine/gameLoop';
import { InputManager } from '../input/inputManager';
import { CrtOverlay } from './crtOverlay';
import {
  isFullscreenActive,
  onFullscreenChange,
  toggleFullscreen
} from './fullscreen';
import { buildSettingsViewElement } from './settingsView';

export interface PauseMenuCallbacks {
  onResume: () => void;
  onRestartLevel: () => void;
  onReturnToMainMenu: () => void;
}

/**
 * Full In-Game Pause Menu ([ESC] on PC / [⏸ PAUSA] on Mobile & Top Bar).
 * Provides: Reanudar, Reiniciar Nivel, Ajustes, and Volver al Menú Principal.
 */
export class PauseMenu {
  private readonly root: HTMLDivElement;
  private readonly mainCard: HTMLDivElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly fullscreenBtnEl: HTMLButtonElement;
  private settingsWrap: HTMLDivElement | null = null;
  private open = false;

  constructor(
    container: HTMLElement,
    private readonly input: InputManager,
    private readonly sound: ProceduralSoundEngine,
    private readonly gameLoop: GameLoop,
    private readonly crtOverlay: CrtOverlay,
    private readonly callbacks: PauseMenuCallbacks
  ) {
    this.injectStyles();

    this.root = document.createElement('div');
    this.root.className = 'pb-pause-overlay pb-hidden-el';
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
    this.root.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    this.mainCard = document.createElement('div');
    this.mainCard.className = 'pb-pause-card pb-modal-card';
    this.mainCard.innerHTML = `
      <div class="pb-pause-tag">OPERACIÓN EN PAUSA // UAC-FOBOS</div>
      <div class="pb-pause-title">PAUSA TÁCTICA</div>
      <div id="pb-pause-sub" class="pb-pause-sub">SECTOR ACTIVO</div>

      <div class="pb-pause-actions">
        <button type="button" id="pb-p-resume" class="pb-p-btn pb-p-primary pb-ui-btn">▶ REANUDAR PARTIDA [ESC]</button>
        <button type="button" id="pb-p-fullscreen" class="pb-p-btn pb-p-fs pb-ui-btn">⛶ PANTALLA COMPLETA</button>
        <button type="button" id="pb-p-restart" class="pb-p-btn pb-ui-btn">↻ REINICIAR NIVEL</button>
        <button type="button" id="pb-p-settings" class="pb-p-btn pb-ui-btn">⚙ AJUSTES</button>
        <button type="button" id="pb-p-menu" class="pb-p-btn pb-p-danger pb-ui-btn">⌂ VOLVER AL MENÚ PRINCIPAL</button>
      </div>
    `;

    this.subtitleEl = this.mainCard.querySelector('#pb-pause-sub') as HTMLDivElement;
    this.fullscreenBtnEl = this.mainCard.querySelector('#pb-p-fullscreen') as HTMLButtonElement;
    this.syncFullscreenLabel();
    onFullscreenChange(() => this.syncFullscreenLabel());

    this.bindBtn(this.mainCard.querySelector('#pb-p-resume') as HTMLButtonElement, () => {
      this.sound.playUiConfirm();
      this.callbacks.onResume();
    });

    this.bindBtn(this.fullscreenBtnEl, () => {
      this.sound.playUiClick();
      void toggleFullscreen(container).then((res) => {
        this.syncFullscreenLabel();
        if (!res.supported) {
          this.fullscreenBtnEl.textContent = '⛶ INSTALA LA APP PARA PANTALLA COMPLETA';
        }
      });
    });

    this.bindBtn(this.mainCard.querySelector('#pb-p-restart') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.callbacks.onRestartLevel();
    });

    this.bindBtn(this.mainCard.querySelector('#pb-p-settings') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.showSettingsSubView();
    });

    this.bindBtn(this.mainCard.querySelector('#pb-p-menu') as HTMLButtonElement, () => {
      this.sound.playUiClick();
      this.callbacks.onReturnToMainMenu();
    });

    this.root.appendChild(this.mainCard);
    container.appendChild(this.root);
  }

  isOpen(): boolean {
    return this.open;
  }

  show(sectorName: string, difficultyLabel: string): void {
    this.open = true;
    this.subtitleEl.textContent = `${sectorName} • DIFICULTAD: ${difficultyLabel}`;
    this.syncFullscreenLabel();
    this.closeSettingsSubView();
    this.root.classList.remove('pb-hidden-el');
  }

  private syncFullscreenLabel(): void {
    const active = isFullscreenActive();
    this.fullscreenBtnEl.classList.toggle('pb-p-fs-on', active);
    this.fullscreenBtnEl.textContent = active
      ? '🗗 SALIR DE PANTALLA COMPLETA'
      : '⛶ PANTALLA COMPLETA';
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    this.closeSettingsSubView();
    this.root.classList.add('pb-hidden-el');
  }

  private showSettingsSubView(): void {
    this.closeSettingsSubView();
    this.mainCard.classList.add('pb-hidden-el');
    this.settingsWrap = buildSettingsViewElement({
      input: this.input,
      sound: this.sound,
      gameLoop: this.gameLoop,
      crtOverlay: this.crtOverlay,
      closeButtonLabel: '← VOLVER AL MENÚ DE PAUSA',
      onClose: () => {
        this.closeSettingsSubView();
      }
    });
    this.root.appendChild(this.settingsWrap);
  }

  private closeSettingsSubView(): void {
    if (this.settingsWrap) {
      this.settingsWrap.remove();
      this.settingsWrap = null;
    }
    this.mainCard.classList.remove('pb-hidden-el');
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
    if (document.getElementById('pb-pause-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-pause-styles';
    style.textContent = `
      .pb-pause-overlay {
        position: absolute;
        inset: 0;
        z-index: 48;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(6, 5, 11, 0.78);
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
        pointer-events: auto;
      }
      .pb-pause-card {
        width: min(360px, 90vw);
        max-height: calc(100dvh - 24px);
        overflow-y: auto;
        padding: 18px 20px;
        background: rgba(14, 11, 22, 0.96);
        border: 2px solid rgba(240, 178, 84, 0.76);
        border-radius: 6px;
        box-shadow: 0 16px 46px rgba(0, 0, 0, 0.92);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        text-align: center;
      }
      .pb-pause-tag {
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 1.3px;
        color: #f0b254;
      }
      .pb-pause-title {
        font-size: 22px;
        font-weight: 800;
        letter-spacing: 2.2px;
        color: #fff3df;
      }
      .pb-pause-sub {
        font-size: 10.5px;
        color: #bcae9b;
        margin-bottom: 6px;
      }
      .pb-pause-actions {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .pb-p-btn {
        width: 100%;
        padding: 10px 14px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.9px;
        color: #efe7da;
        background: rgba(30, 25, 42, 0.92);
        border: 1px solid rgba(220, 200, 175, 0.36);
        border-radius: 4px;
        cursor: pointer;
        transition: filter 0.12s ease, border-color 0.12s ease;
      }
      .pb-p-btn:hover {
        border-color: #f0b254;
        filter: brightness(1.14);
      }
      .pb-p-primary {
        color: #0e1a12;
        background: linear-gradient(to bottom, #72f5a5, #38b86b);
        border-color: #a9ffd0;
      }
      .pb-p-danger {
        color: #ffb8b0;
        background: rgba(68, 18, 22, 0.85);
        border-color: rgba(255, 100, 85, 0.5);
      }
      .pb-p-fs {
        color: #ffd98e;
        background: rgba(38, 28, 16, 0.9);
        border-color: rgba(240, 178, 84, 0.55);
      }
      .pb-p-fs.pb-p-fs-on {
        color: #78ffaa;
        background: rgba(16, 38, 28, 0.9);
        border-color: rgba(120, 255, 170, 0.58);
      }
    `;
    document.head.appendChild(style);
  }
}
