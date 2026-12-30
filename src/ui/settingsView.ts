import { ProceduralSoundEngine } from '../audio/soundEngine';
import { GameLoop } from '../engine/gameLoop';
import {
  InputManager,
  resolveGraphicsPresetFields
} from '../input/inputManager';
import {
  FlashlightShadowMode,
  GraphicsPreset,
  MaterialLightQuality,
  ParticleDensityMode,
  PixelRatioScaleMode
} from '../types';
import { CrtOverlay } from './crtOverlay';

export interface SettingsViewOptions {
  input: InputManager;
  sound: ProceduralSoundEngine;
  gameLoop: GameLoop;
  crtOverlay: CrtOverlay;
  closeButtonLabel: string;
  onClose: () => void;
}

/**
 * Reusable Tactical Settings View shared between the Main Menu and the Pause Menu.
 * Controls 3D WebGL Graphics (Profile, PixelRatio Scale, Flashlight Soft Shadows, PBR & Dynamic Lights,
 * Particle Density), Audio Volumes, Mouse/Touch Sensitivity, Touch UI Scale, Y-Axis, FPS Counter & CRT Filter.
 */
export function buildSettingsViewElement(opts: SettingsViewOptions): HTMLDivElement {
  injectSettingsViewStyles();

  const wrap = document.createElement('div');
  wrap.className = 'pb-settings-view pb-modal-card';
  wrap.addEventListener('mousedown', (e) => e.stopPropagation());
  wrap.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

  const s = opts.input.getSettings();

  wrap.innerHTML = `
    <div class="pb-sv-hdr">⚙ AJUSTES DEL SISTEMA UAC</div>

    <div class="pb-sv-sec">MOTOR GRÁFICO 3D (WEBGL)</div>
    <div class="pb-sv-grid">
      <label class="pb-sv-row">
        <span>PERFIL GRÁFICO 3D</span>
        <select id="pb-sv-preset">
          <option value="auto">AUTO (DETECTA PC / MÓVIL)</option>
          <option value="low">BAJO (MÁX. FLUIDEZ)</option>
          <option value="medium">MEDIO (EQUILIBRADO)</option>
          <option value="high">ALTO (HORROR MÁXIMO)</option>
        </select>
      </label>

      <label class="pb-sv-row">
        <span>ESCALA DE RESOLUCIÓN (PIXELRATIO)</span>
        <select id="pb-sv-dpr">
          <option value="auto">AUTO (ADAPTATIVO · MÓVIL ≤1.5x)</option>
          <option value="low">BAJA (~0.65x RENDIMIENTO)</option>
          <option value="medium">MEDIA (1.0x ESTÁNDAR)</option>
          <option value="high">ALTA (1.5x HD)</option>
          <option value="native">NATIVA (100% PANTALLA)</option>
        </select>
      </label>

      <label class="pb-sv-row">
        <span>SOMBRAS DE LINTERNA</span>
        <select id="pb-sv-shd">
          <option value="off">APAGADAS</option>
          <option value="medium">MEDIAS (1024 PCF SUAVE)</option>
          <option value="high">ALTAS (2048 PCF SUAVE)</option>
        </select>
      </label>

      <label class="pb-sv-row">
        <span>CALIDAD PBR Y LUCES DINÁMICAS</span>
        <select id="pb-sv-mat">
          <option value="basic">BÁSICA (LAMBERT RÁPIDO)</option>
          <option value="full">COMPLETA (PBR BUMP/ROUGH + LUCES)</option>
        </select>
      </label>

      <label class="pb-sv-row pb-sv-span-2">
        <span>DENSIDAD DE PARTÍCULAS</span>
        <select id="pb-sv-prt">
          <option value="low">BAJA</option>
          <option value="normal">NORMAL</option>
          <option value="high">ALTA</option>
        </select>
      </label>
    </div>

    <div class="pb-sv-sec">AUDIO Y CONTROLES TÁCTICOS</div>
    <div class="pb-sv-grid">
      <label class="pb-sv-row">
        <span>VOLUMEN MÚSICA: <b id="pb-sv-mus-val">${Math.round(s.musicVolume * 100)}%</b></span>
        <input id="pb-sv-mus" type="range" min="0" max="100" step="2" value="${Math.round(s.musicVolume * 100)}" />
      </label>

      <label class="pb-sv-row">
        <span>VOLUMEN EFECTOS (SFX): <b id="pb-sv-sfx-val">${Math.round(s.sfxVolume * 100)}%</b></span>
        <input id="pb-sv-sfx" type="range" min="0" max="100" step="2" value="${Math.round(s.sfxVolume * 100)}" />
      </label>

      <label class="pb-sv-row">
        <span>SENSIBILIDAD RATÓN (PC): <b id="pb-sv-ms-val">${s.mouseSensitivity.toFixed(1)}x</b></span>
        <input id="pb-sv-ms" type="range" min="0.2" max="2.6" step="0.1" value="${s.mouseSensitivity}" />
      </label>

      <label class="pb-sv-row">
        <span>SENSIBILIDAD TÁCTIL: <b id="pb-sv-ts-val">${s.touchSensitivity.toFixed(1)}x</b></span>
        <input id="pb-sv-ts" type="range" min="0.3" max="2.6" step="0.1" value="${s.touchSensitivity}" />
      </label>

      <label class="pb-sv-row pb-sv-span-2">
        <span>TAMAÑO CONTROLES TÁCTILES: <b id="pb-sv-tcs-val">${Math.round(s.touchControlsScale * 100)}%</b></span>
        <input id="pb-sv-tcs" type="range" min="75" max="130" step="5" value="${Math.round(s.touchControlsScale * 100)}" />
      </label>
    </div>

    <div class="pb-sv-toggle-row">
      <span>INVERTIR EJE Y (MIRA VERTICAL)</span>
      <button type="button" id="pb-sv-invy" class="pb-sv-crt-btn pb-ui-btn ${s.invertY ? 'pb-on' : ''}">
        ${s.invertY ? 'INVERTIDO' : 'NORMAL'}
      </button>
    </div>

    <div class="pb-sv-toggle-row">
      <span>MOSTRAR CONTADOR DE FPS</span>
      <button type="button" id="pb-sv-fps" class="pb-sv-crt-btn pb-ui-btn ${s.showFps ? 'pb-on' : ''}">
        ${s.showFps ? 'ACTIVADO' : 'OCULTO'}
      </button>
    </div>

    <div class="pb-sv-toggle-row">
      <span>FILTRO RETRO CRT / SCANLINES</span>
      <button type="button" id="pb-sv-crt" class="pb-sv-crt-btn pb-ui-btn ${s.crtFilter ? 'pb-on' : ''}">
        ${s.crtFilter ? 'ACTIVADO' : 'DESACTIVADO'}
      </button>
    </div>

    <button type="button" id="pb-sv-close" class="pb-sv-close-btn pb-ui-btn">${opts.closeButtonLabel}</button>
  `;

  const presetSelect = wrap.querySelector('#pb-sv-preset') as HTMLSelectElement;
  const dprSelect = wrap.querySelector('#pb-sv-dpr') as HTMLSelectElement;
  const shdSelect = wrap.querySelector('#pb-sv-shd') as HTMLSelectElement;
  const matSelect = wrap.querySelector('#pb-sv-mat') as HTMLSelectElement;
  const prtSelect = wrap.querySelector('#pb-sv-prt') as HTMLSelectElement;

  const musInput = wrap.querySelector('#pb-sv-mus') as HTMLInputElement;
  const musVal = wrap.querySelector('#pb-sv-mus-val') as HTMLElement;
  const sfxInput = wrap.querySelector('#pb-sv-sfx') as HTMLInputElement;
  const sfxVal = wrap.querySelector('#pb-sv-sfx-val') as HTMLElement;
  const msInput = wrap.querySelector('#pb-sv-ms') as HTMLInputElement;
  const msVal = wrap.querySelector('#pb-sv-ms-val') as HTMLElement;
  const tsInput = wrap.querySelector('#pb-sv-ts') as HTMLInputElement;
  const tsVal = wrap.querySelector('#pb-sv-ts-val') as HTMLElement;
  const tcsInput = wrap.querySelector('#pb-sv-tcs') as HTMLInputElement;
  const tcsVal = wrap.querySelector('#pb-sv-tcs-val') as HTMLElement;
  const invYBtn = wrap.querySelector('#pb-sv-invy') as HTMLButtonElement;
  const fpsBtn = wrap.querySelector('#pb-sv-fps') as HTMLButtonElement;
  const crtBtn = wrap.querySelector('#pb-sv-crt') as HTMLButtonElement;
  const closeBtn = wrap.querySelector('#pb-sv-close') as HTMLButtonElement;

  presetSelect.value = s.graphicsPreset;
  dprSelect.value = s.pixelRatioMode;
  shdSelect.value = s.flashlightShadows;
  matSelect.value = s.materialQuality;
  prtSelect.value = s.particleDensity;

  presetSelect.addEventListener('change', () => {
    opts.sound.playUiClick();
    const fields = resolveGraphicsPresetFields(presetSelect.value as GraphicsPreset);
    dprSelect.value = fields.pixelRatioMode;
    shdSelect.value = fields.flashlightShadows;
    matSelect.value = fields.materialQuality;
    prtSelect.value = fields.particleDensity;
    opts.gameLoop.applyGraphicsSettings(fields);
  });

  dprSelect.addEventListener('change', () => {
    opts.sound.playUiClick();
    opts.gameLoop.applyGraphicsSettings({
      pixelRatioMode: dprSelect.value as PixelRatioScaleMode
    });
  });

  shdSelect.addEventListener('change', () => {
    opts.sound.playUiClick();
    opts.gameLoop.applyGraphicsSettings({
      flashlightShadows: shdSelect.value as FlashlightShadowMode
    });
  });

  matSelect.addEventListener('change', () => {
    opts.sound.playUiClick();
    opts.gameLoop.applyGraphicsSettings({
      materialQuality: matSelect.value as MaterialLightQuality
    });
  });

  prtSelect.addEventListener('change', () => {
    opts.sound.playUiClick();
    opts.gameLoop.applyGraphicsSettings({
      particleDensity: prtSelect.value as ParticleDensityMode
    });
  });

  musInput.addEventListener('input', () => {
    const v = parseInt(musInput.value, 10) / 100;
    musVal.textContent = `${Math.round(v * 100)}%`;
    opts.input.updateSettings({ musicVolume: v });
    opts.sound.setVolumes(v, opts.input.getSettings().sfxVolume);
  });

  sfxInput.addEventListener('input', () => {
    const v = parseInt(sfxInput.value, 10) / 100;
    sfxVal.textContent = `${Math.round(v * 100)}%`;
    opts.input.updateSettings({ sfxVolume: v });
    opts.sound.setVolumes(opts.input.getSettings().musicVolume, v);
  });
  sfxInput.addEventListener('change', () => {
    opts.sound.playUiClick();
  });

  msInput.addEventListener('input', () => {
    const v = parseFloat(msInput.value);
    msVal.textContent = `${v.toFixed(1)}x`;
    opts.input.updateSettings({ mouseSensitivity: v });
  });

  tsInput.addEventListener('input', () => {
    const v = parseFloat(tsInput.value);
    tsVal.textContent = `${v.toFixed(1)}x`;
    opts.input.updateSettings({ touchSensitivity: v });
  });

  tcsInput.addEventListener('input', () => {
    const v = parseInt(tcsInput.value, 10) / 100;
    tcsVal.textContent = `${Math.round(v * 100)}%`;
    opts.input.updateSettings({ touchControlsScale: v });
  });

  const toggleInvertY = (): void => {
    const next = !opts.input.getSettings().invertY;
    opts.input.updateSettings({ invertY: next });
    invYBtn.classList.toggle('pb-on', next);
    invYBtn.textContent = next ? 'INVERTIDO' : 'NORMAL';
    opts.sound.playUiClick();
  };

  const toggleCrt = (): void => {
    const next = !opts.input.getSettings().crtFilter;
    opts.input.updateSettings({ crtFilter: next });
    opts.crtOverlay.setEnabled(next);
    crtBtn.classList.toggle('pb-on', next);
    crtBtn.textContent = next ? 'ACTIVADO' : 'DESACTIVADO';
    opts.sound.playUiClick();
  };

  const toggleFps = (): void => {
    const next = !opts.input.getSettings().showFps;
    opts.input.updateSettings({ showFps: next });
    fpsBtn.classList.toggle('pb-on', next);
    fpsBtn.textContent = next ? 'ACTIVADO' : 'OCULTO';
    opts.sound.playUiClick();
  };

  bindTapOrClick(invYBtn, toggleInvertY);
  bindTapOrClick(fpsBtn, toggleFps);
  bindTapOrClick(crtBtn, toggleCrt);
  bindTapOrClick(closeBtn, () => {
    opts.sound.playUiClick();
    opts.onClose();
  });

  return wrap;
}

function bindTapOrClick(btn: HTMLButtonElement, fn: () => void): void {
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

function injectSettingsViewStyles(): void {
  if (document.getElementById('pb-settings-view-styles')) return;
  const style = document.createElement('style');
  style.id = 'pb-settings-view-styles';
  style.textContent = `
    .pb-settings-view {
      width: min(510px, 94vw);
      max-height: calc(100dvh - 28px);
      overflow-y: auto;
      padding: 15px 18px;
      background: rgba(13, 10, 19, 0.96);
      border: 1.5px solid rgba(240, 178, 84, 0.72);
      border-radius: 6px;
      box-shadow: 0 16px 44px rgba(0, 0, 0, 0.9);
      display: flex;
      flex-direction: column;
      gap: 9px;
      color: #ede4d6;
      pointer-events: auto;
    }
    .pb-sv-hdr {
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 1.2px;
      color: #f0b254;
      border-bottom: 1px solid rgba(240, 178, 84, 0.28);
      padding-bottom: 6px;
      text-align: center;
    }
    .pb-sv-sec {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 1.1px;
      color: #f0b254;
      opacity: 0.9;
      margin-top: 2px;
      padding-left: 2px;
    }
    .pb-sv-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 9px 12px;
    }
    .pb-sv-span-2 {
      grid-column: span 2;
    }
    @media (max-width: 520px) {
      .pb-sv-grid {
        grid-template-columns: 1fr;
      }
      .pb-sv-span-2 {
        grid-column: span 1;
      }
    }
    .pb-sv-row {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 10.5px;
      color: #d6cbbd;
    }
    .pb-sv-row b {
      color: #78ffaa;
    }
    .pb-sv-row select,
    .pb-sv-row input[type='range'] {
      width: 100%;
      font-family: inherit;
      font-size: 11px;
      padding: 5px;
      background: #1b1626;
      color: #f5efe6;
      border: 1px solid rgba(220, 200, 175, 0.36);
      border-radius: 3px;
      accent-color: #f0b254;
      touch-action: pan-x;
    }
    .pb-sv-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 7px 10px;
      background: rgba(25, 20, 35, 0.8);
      border: 1px solid rgba(220, 200, 175, 0.22);
      border-radius: 4px;
      font-size: 10.5px;
      font-weight: 700;
    }
    .pb-sv-crt-btn {
      font-family: inherit;
      font-size: 10.5px;
      font-weight: 800;
      padding: 5px 11px;
      color: #cfc4b4;
      background: rgba(36, 30, 48, 0.9);
      border: 1px solid rgba(200, 185, 165, 0.38);
      border-radius: 3px;
      cursor: pointer;
    }
    .pb-sv-crt-btn.pb-on {
      color: #101812;
      background: #78ffaa;
      border-color: #b4ffd0;
    }
    .pb-sv-close-btn {
      margin-top: 2px;
      padding: 10px 14px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.9px;
      color: #18120c;
      background: linear-gradient(to bottom, #f5be62, #d89634);
      border: 1px solid #ffe2a4;
      border-radius: 4px;
      cursor: pointer;
    }
    .pb-sv-close-btn:hover {
      filter: brightness(1.1);
    }
  `;
  document.head.appendChild(style);
}
