import { InputManager } from '../input/inputManager';
import { DeviceInputMode, PlayerState, RenderTelemetry, ResolutionMode } from '../types';
import { GameLoop } from './gameLoop';

export class HudOverlay {
  private readonly zoneEl: HTMLDivElement;
  private readonly statsEl: HTMLDivElement;
  private readonly weaponEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly settingsPanel: HTMLDivElement;
  private readonly crosshairEl: HTMLDivElement;

  private toastTimeout = 0;
  private settingsOpen = false;

  constructor(
    container: HTMLElement,
    private readonly input: InputManager,
    private readonly gameLoop: GameLoop,
    private readonly playerState: PlayerState
  ) {
    this.injectStyles();

    const hud = document.createElement('div');
    hud.className = 'pb-hud';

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
    this.statsEl.textContent = '60 FPS • INICIANDO MOTOR 2.5D';

    leftInfo.append(this.zoneEl, this.statsEl);

    const rightControls = document.createElement('div');
    rightControls.className = 'pb-top-right';

    this.weaponEl = document.createElement('div');
    this.weaponEl.className = 'pb-wpn-badge';
    this.weaponEl.textContent = 'ARMA [1]';

    const gearBtn = document.createElement('button');
    gearBtn.type = 'button';
    gearBtn.className = 'pb-gear-btn';
    gearBtn.title = 'Configuración de Motor y Sensibilidad';
    gearBtn.textContent = '⚙ OPCIONES';

    rightControls.append(this.weaponEl, gearBtn);
    topBar.append(leftInfo, rightControls);

    // Crisp retro crosshair
    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'pb-crosshair';

    // Toast notification banner for doors / terminals
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'pb-toast';

    // PC Pointer-Lock instruction banner
    this.promptEl = document.createElement('div');
    this.promptEl.className = 'pb-prompt';
    this.promptEl.innerHTML =
      '<strong>PHOBOS BREACH</strong><span>CLIC EN PANTALLA PARA CAPTURAR RATÓN • WASD MOVER • SHIFT SPRINT • E/ESPACIO USAR</span>';

    // Settings drawer (Resolution Scaling + Mouse/Touch Sensitivity)
    this.settingsPanel = this.buildSettingsPanel();

    hud.append(topBar, this.crosshairEl, this.toastEl, this.promptEl, this.settingsPanel);
    container.appendChild(hud);

    // Wire settings button (works via both click and touch)
    const toggleSettings = (e: Event): void => {
      e.stopPropagation();
      this.settingsOpen = !this.settingsOpen;
      this.settingsPanel.classList.toggle('pb-open', this.settingsOpen);
      if (this.settingsOpen && document.pointerLockElement) {
        document.exitPointerLock?.();
      }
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

  updateTelemetry(t: RenderTelemetry): void {
    this.zoneEl.textContent = `PHOBOS BREACH // ${t.zoneName}`;
    const modeTag = t.resolutionMode.toUpperCase();
    this.statsEl.textContent = `${t.fps} FPS • ${t.internalWidth}×${t.internalHeight} [${modeTag}]`;
    this.weaponEl.textContent = `ARMA [${this.playerState.activeWeaponSlot}]`;
    this.crosshairEl.classList.toggle('pb-flash', this.playerState.muzzleFlash > 0.25);
  }

  showToast(message: string): void {
    this.weaponEl.textContent = `ARMA [${this.playerState.activeWeaponSlot}]`;
    this.toastEl.textContent = message;
    this.toastEl.classList.add('pb-visible');
    window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.remove('pb-visible');
    }, 2400);
  }

  private syncModeBanner(mode: DeviceInputMode, locked: boolean): void {
    const showPcPrompt = mode === 'pc' && !locked && !this.settingsOpen;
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
    const closeHandler = (): void => {
      this.settingsOpen = false;
      panel.classList.remove('pb-open');
      this.syncModeBanner(this.input.getMode(), this.input.isPointerLocked());
      if (this.input.getMode() === 'pc') {
        this.input.requestPointerLock();
      }
    };
    closeBtn.addEventListener('click', closeHandler);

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
      .pb-topbar {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        padding: calc(env(safe-area-inset-top, 0px) + 8px)
                 calc(env(safe-area-inset-right, 0px) + 12px)
                 6px
                 calc(env(safe-area-inset-left, 0px) + 12px);
        background: linear-gradient(to bottom, rgba(8, 6, 10, 0.78), rgba(8, 6, 10, 0));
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
        color: rgba(215, 225, 218, 0.82);
        margin-top: 2px;
        text-shadow: 0 1px 2px #000;
      }
      .pb-top-right {
        display: flex;
        align-items: center;
        gap: 8px;
        pointer-events: auto;
      }
      .pb-wpn-badge {
        font-size: 11px;
        font-weight: 700;
        padding: 4px 8px;
        border: 1px solid rgba(240, 178, 84, 0.45);
        background: rgba(20, 16, 22, 0.65);
        color: #f4d6a0;
        border-radius: 3px;
      }
      .pb-gear-btn {
        font-family: inherit;
        font-size: 11px;
        font-weight: 700;
        padding: 5px 9px;
        color: #e8e2d9;
        background: rgba(28, 24, 34, 0.78);
        border: 1px solid rgba(220, 205, 190, 0.4);
        border-radius: 3px;
        cursor: pointer;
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
      }
      .pb-crosshair::before,
      .pb-crosshair::after {
        content: '';
        position: absolute;
        background: rgba(120, 255, 150, 0.82);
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
        transform: scale(1.25);
      }
      .pb-toast {
        position: absolute;
        left: 50%;
        top: calc(env(safe-area-inset-top, 0px) + 54px);
        transform: translateX(-50%);
        padding: 5px 12px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.7px;
        color: #88ffaa;
        background: rgba(12, 24, 18, 0.82);
        border: 1px solid rgba(110, 235, 150, 0.5);
        border-radius: 3px;
        text-align: center;
        max-width: 90%;
        opacity: 0;
        transition: opacity 0.18s ease;
      }
      .pb-toast.pb-visible {
        opacity: 1;
      }
      .pb-prompt {
        position: absolute;
        left: 50%;
        bottom: 26px;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        padding: 10px 18px;
        background: rgba(12, 10, 16, 0.84);
        border: 1px solid rgba(240, 178, 84, 0.55);
        border-radius: 4px;
        text-align: center;
        box-shadow: 0 6px 22px rgba(0, 0, 0, 0.65);
      }
      .pb-prompt strong {
        color: #ff7847;
        font-size: 14px;
        letter-spacing: 2px;
      }
      .pb-prompt span {
        font-size: 11px;
        color: #dfd7cc;
      }
      .pb-hidden-prompt {
        display: none !important;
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
        z-index: 30;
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
      @media (max-width: 520px) {
        .pb-zone {
          font-size: 10px;
        }
        .pb-stats {
          font-size: 9.5px;
        }
        .pb-wpn-badge,
        .pb-gear-btn {
          font-size: 10px;
          padding: 4px 6px;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
