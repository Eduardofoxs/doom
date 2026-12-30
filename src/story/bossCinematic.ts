import { ProceduralSoundEngine } from '../audio/soundEngine';
import { DeviceInputMode, PlayerState, VisorBloodDrop } from '../types';
import {
  MateoPortraitMood,
  renderRealisticMateoPortrait,
  renderTacticalVhfWaveform
} from '../ui/mateoRadioPanel';

export const BOSS_CINEMATIC_DURATION_SEC = 13.0;
const FIRST_RUN_SKIP_UNLOCK_SEC = 3.0;

const ACT1_END_SEC = 3.5;
const ACT2_END_SEC = 6.5;
const ACT3_END_SEC = 10.5;
const SLICE_IMPACT_SEC = 7.86;
const FLATLINE_START_SEC = 9.18;

// Virtual HD stage coordinate height (aspect-adaptive width = VIRTUAL_H * aspect)
const VIRTUAL_H = 720;

const MATEO_HOPE_LINE =
  '«¡Lo logramos! ¡Abre la compuerta de extracción y salimos de este infierno—!»';

interface SparkParticle {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  hot: boolean;
}

interface SteamParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  growRate: number;
  life: number;
  maxLife: number;
  crimsonTint: number;
}

interface BladeEnergyDrip {
  x: number;
  y: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

interface GoreJetParticle {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  /** Forward velocity toward player's camera visor (0 = lateral spray, >0 = approaches lens) */
  vz: number;
  zDepth: number;
  size: number;
  color: string;
  brightCore: boolean;
  life: number;
  maxLife: number;
  splattedVisor: boolean;
}

interface HighResVisorSplat {
  nx: number;
  ny: number;
  radiusNorm: number;
  dripNorm: number;
  maxDripNorm: number;
  dripSpeedNorm: number;
  alpha: number;
  bornAt: number;
  seed: number;
  fineMist: boolean;
}

export interface BossCinematicStartOptions {
  /** Whether the player has already seen this cinematic (or launched from Dev Mode), unlocking instant skip */
  allowInstantSkip: boolean;
  /** Player pose right before triggering so camera smoothly aligns into the cathedral doorway */
  playerState: PlayerState;
  /** Target floor height at doorway threshold (16.0, 6.15) */
  thresholdFloorZ: number;
  /** Active input mode ('pc' | 'touch') for context-accurate skip label */
  inputMode: DeviceInputMode;
}

export interface BossCinematicCallbacks {
  /** Injects persistent arterial blood droplets directly onto the player's HUD visor */
  onInjectVisorBlood: (drops: VisorBloodDrop[]) => void;
  /** Stages Mateo's 3D remains & wakes Overlord Malakor at the start of Act 4 (or upon skipping) */
  onStageArenaAftermath: () => void;
  /** Invoked when the cinematic finishes naturally (13.0s) or is skipped by the player */
  onComplete: (wasSkipped: boolean) => void;
  /** Requests Pointer Lock if user clicked the skip button with an unlocked mouse on PC */
  onRequestPointerLock?: () => void;
}

/**
 * Scripted 13-Second Visceral Sci-Fi Horror Boss Intro Cinematic for Level 4 ("El Trono de la Brecha").
 *
 * Art & UI Architecture (Signalis / DOOM 64 / Dead Space Direction):
 *  1. High-Definition Cinematic Stage Canvas (720p virtual vector/chiaroscuro space at native DPR):
 *     - Corporal Mateo Reyes rendered with realistic human proportions, battle-damaged & bloodied
 *       UAC armor plates, curved reflective combat visor revealing his expressive eyes/face inside,
 *       agitated breathing & breath condensation, dramatic turn in Act 1, and genuine terror in Act 2.
 *     - Overlord Malakor rendered as a towering grotesque biomechanical abomination with asymmetric
 *       obsidian/iron horns, exposed metallic ribs over an incandescent furnace core, abyssal glowing
 *       eyes, pressurized steam/smoke plumes, and a serrated Hell-Blade dripping crimson energy.
 *  2. Native-DPR High-Resolution Visor Blood Layer (`visorFxCanvas`):
 *     - Forward-erupting arterial blood jets in Act 3 burst directly onto the player's visor glass
 *       at native screen DPR with organic multi-lobe blotches, micro-aerosol mist, and viscous drips.
 *  3. 100% Native HTML/DOM Tactical VHF Radio Panel & Subtitles Layer (`uiOverlayEl`):
 *     - Zero canvas text blur or clipping; full automatic CSS word-wrap, safe PC & mobile landscape
 *       margins, high-contrast horror military typography, and arterial blood/interference border FX.
 */
export class BossCinematicDirector {
  private readonly rootEl: HTMLDivElement;
  private readonly stageCanvas: HTMLCanvasElement;
  private readonly stageCtx: CanvasRenderingContext2D;
  private readonly visorFxCanvas: HTMLCanvasElement;
  private readonly visorFxCtx: CanvasRenderingContext2D;

  private readonly topBarEl: HTMLDivElement;
  private readonly bottomBarEl: HTMLDivElement;
  private readonly skipBtnEl: HTMLButtonElement;

  // Native-Resolution HTML/DOM Tactical UI Elements (100% crisp, zero clipping)
  private readonly uiOverlayEl: HTMLDivElement;
  private readonly radioPanelEl: HTMLDivElement;
  private readonly radioBloodCanvas: HTMLCanvasElement;
  private readonly radioBloodCtx: CanvasRenderingContext2D;
  private readonly radioLedEl: HTMLSpanElement;
  private readonly radioTitleEl: HTMLSpanElement;
  private readonly radioBadgeEl: HTMLSpanElement;
  private readonly radioFaceCanvas: HTMLCanvasElement;
  private readonly radioFaceCtx: CanvasRenderingContext2D;
  private readonly radioWaveCanvas: HTMLCanvasElement;
  private readonly radioWaveCtx: CanvasRenderingContext2D;
  private readonly radioTelemetryEl: HTMLDivElement;

  private readonly subWrapEl: HTMLDivElement;
  private readonly subCardEl: HTMLDivElement;
  private readonly subSpeakerEl: HTMLDivElement;
  private readonly subVisSpanEl: HTMLSpanElement;
  private readonly subGhostSpanEl: HTMLSpanElement;

  // Cached DOM state to avoid redundant mutations per frame
  private lastRadioTitle = '';
  private lastRadioBadge = '';
  private lastRadioTelemetry = '';
  private lastRadioStateClass = '';
  private lastSubSpeaker = '';
  private lastSubVis = '';
  private lastSubGhost = '';
  private lastSubVisible = false;
  private lastSubDanger = false;

  private virtualW = 1280;
  private active = false;
  private elapsed = 0;
  private allowInstantSkip = false;
  private skipVisible = false;
  private aftermathStaged = false;
  private visorSplattered = false;
  private inputMode: DeviceInputMode = 'pc';

  // Camera interpolation state from player's doorway trigger pose
  private startX = 16.0;
  private startY = 4.6;
  private startZ = 0;
  private startAngle = Math.PI * 0.5;
  private startPitch = 0;
  private targetFloorZ = 0;
  private boundPlayerState: PlayerState | null = null;

  // Dynamic raycaster lighting & weapon lowering outputs read by GameLoop
  private currentAmbientBias = 0;
  private currentFlashlightPower = 1.0;
  private currentWeaponOffset = 1.0;

  // Procedural particle pools
  private readonly sparks: SparkParticle[] = [];
  private readonly steam: SteamParticle[] = [];
  private readonly bladeDrips: BladeEnergyDrip[] = [];
  private readonly goreJets: GoreJetParticle[] = [];
  private readonly visorSplats: HighResVisorSplat[] = [];
  private steamSpawnAccum = 0;
  private dripSpawnAccum = 0;
  private rngState = 0x6d2b79f5;

  // Scripted audio milestone flags & active continuous flatline oscillator handle
  private readonly firedCues = new Set<string>();
  private flatlineNodes: {
    osc: OscillatorNode;
    osc2: OscillatorNode;
    gain: GainNode;
    ctx: AudioContext;
  } | null = null;
  private speechBlipAccum = 0;
  private strobeCycleIdx = -1;

  constructor(
    container: HTMLElement,
    private readonly sound: ProceduralSoundEngine,
    private readonly callbacks: BossCinematicCallbacks
  ) {
    this.injectStyles();

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'pb-bc-root pb-bc-hidden';

    // 1. High-Definition Cinematic Stage Canvas
    this.stageCanvas = document.createElement('canvas');
    this.stageCanvas.className = 'pb-bc-stage';
    const sCtx = this.stageCanvas.getContext('2d');
    if (!sCtx) {
      throw new Error('PHOBOS BREACH: Unable to initialize BossCinematicDirector stage context.');
    }
    this.stageCtx = sCtx;

    // 2. Native-DPR Player Visor Arterial Blood Splatter Layer
    this.visorFxCanvas = document.createElement('canvas');
    this.visorFxCanvas.className = 'pb-bc-visor-fx';
    const vCtx = this.visorFxCanvas.getContext('2d');
    if (!vCtx) {
      throw new Error('PHOBOS BREACH: Unable to initialize BossCinematicDirector visor context.');
    }
    this.visorFxCtx = vCtx;

    // 3. Letterbox Widescreen Bars + Crisp Native Skip Button
    this.topBarEl = document.createElement('div');
    this.topBarEl.className = 'pb-bc-bar pb-bc-bar-top';

    this.bottomBarEl = document.createElement('div');
    this.bottomBarEl.className = 'pb-bc-bar pb-bc-bar-bot';

    this.skipBtnEl = document.createElement('button');
    this.skipBtnEl.type = 'button';
    this.skipBtnEl.className = 'pb-bc-skip pb-bc-skip-hidden';
    this.skipBtnEl.textContent = 'SALTAR [ESPACIO] ⏭';
    this.bottomBarEl.appendChild(this.skipBtnEl);

    // 4. Native-Resolution HTML/DOM Tactical VHF Radio Panel & Subtitles Layer
    this.uiOverlayEl = document.createElement('div');
    this.uiOverlayEl.className = 'pb-bc-ui-layer';

    // 4A. Native DOM VHF Radio Monitor
    this.radioPanelEl = document.createElement('div');
    this.radioPanelEl.className = 'pb-bc-radio pb-bc-ui-hidden';

    this.radioBloodCanvas = document.createElement('canvas');
    this.radioBloodCanvas.width = 420;
    this.radioBloodCanvas.height = 170;
    this.radioBloodCanvas.className = 'pb-bc-radio-blood';
    const rbCtx = this.radioBloodCanvas.getContext('2d');
    if (!rbCtx) {
      throw new Error('PHOBOS BREACH: Unable to initialize cinematic radio blood context.');
    }
    this.radioBloodCtx = rbCtx;

    const radioHdr = document.createElement('div');
    radioHdr.className = 'pb-bc-radio-hdr';

    const radioHdrLeft = document.createElement('div');
    radioHdrLeft.className = 'pb-bc-radio-hdr-left';

    this.radioLedEl = document.createElement('span');
    this.radioLedEl.className = 'pb-bc-radio-led';

    this.radioTitleEl = document.createElement('span');
    this.radioTitleEl.className = 'pb-bc-radio-title';

    radioHdrLeft.append(this.radioLedEl, this.radioTitleEl);

    this.radioBadgeEl = document.createElement('span');
    this.radioBadgeEl.className = 'pb-bc-radio-badge';

    radioHdr.append(radioHdrLeft, this.radioBadgeEl);

    const radioBody = document.createElement('div');
    radioBody.className = 'pb-bc-radio-body';

    const faceBezel = document.createElement('div');
    faceBezel.className = 'pb-bc-radio-bezel';

    this.radioFaceCanvas = document.createElement('canvas');
    this.radioFaceCanvas.width = 160;
    this.radioFaceCanvas.height = 180;
    this.radioFaceCanvas.className = 'pb-bc-radio-face-cv';
    const rfCtx = this.radioFaceCanvas.getContext('2d');
    if (!rfCtx) {
      throw new Error('PHOBOS BREACH: Unable to initialize cinematic radio portrait context.');
    }
    this.radioFaceCtx = rfCtx;
    faceBezel.appendChild(this.radioFaceCanvas);

    const radioRight = document.createElement('div');
    radioRight.className = 'pb-bc-radio-right';

    this.radioWaveCanvas = document.createElement('canvas');
    this.radioWaveCanvas.width = 280;
    this.radioWaveCanvas.height = 38;
    this.radioWaveCanvas.className = 'pb-bc-radio-wave-cv';
    const rwCtx = this.radioWaveCanvas.getContext('2d');
    if (!rwCtx) {
      throw new Error('PHOBOS BREACH: Unable to initialize cinematic radio wave context.');
    }
    this.radioWaveCtx = rwCtx;

    this.radioTelemetryEl = document.createElement('div');
    this.radioTelemetryEl.className = 'pb-bc-radio-telem';

    radioRight.append(this.radioWaveCanvas, this.radioTelemetryEl);
    radioBody.append(faceBezel, radioRight);
    this.radioPanelEl.append(radioHdr, radioBody, this.radioBloodCanvas);

    // 4B. Native DOM Cinematic Subtitle Banner (Auto Word-Wrap, Safe Margins, Zero Clipping)
    this.subWrapEl = document.createElement('div');
    this.subWrapEl.className = 'pb-bc-sub-wrap pb-bc-ui-hidden';

    this.subCardEl = document.createElement('div');
    this.subCardEl.className = 'pb-bc-sub-card';

    this.subSpeakerEl = document.createElement('div');
    this.subSpeakerEl.className = 'pb-bc-sub-speaker';

    const subTextLine = document.createElement('div');
    subTextLine.className = 'pb-bc-sub-text';

    this.subVisSpanEl = document.createElement('span');
    this.subVisSpanEl.className = 'pb-bc-sub-vis';

    this.subGhostSpanEl = document.createElement('span');
    this.subGhostSpanEl.className = 'pb-bc-sub-ghost';

    subTextLine.append(this.subVisSpanEl, this.subGhostSpanEl);
    this.subCardEl.append(this.subSpeakerEl, subTextLine);
    this.subWrapEl.appendChild(this.subCardEl);

    this.uiOverlayEl.append(this.radioPanelEl, this.subWrapEl);
    this.rootEl.append(
      this.stageCanvas,
      this.visorFxCanvas,
      this.topBarEl,
      this.bottomBarEl,
      this.uiOverlayEl
    );
    container.appendChild(this.rootEl);

    this.bindInputs();
    this.syncCanvasResolutions();
    window.addEventListener('resize', () => {
      if (this.active) this.syncCanvasResolutions();
    });
    window.addEventListener('orientationchange', () => {
      setTimeout(() => {
        if (this.active) this.syncCanvasResolutions();
      }, 70);
    });
  }

  isActive(): boolean {
    return this.active;
  }

  getElapsedSeconds(): number {
    return this.elapsed;
  }

  /** Whether 3D enemy billboards should be hidden behind the HD stage (Acts 1–3) */
  shouldHide3dBossAndEnemies(): boolean {
    return this.active && this.elapsed < ACT3_END_SEC;
  }

  getAmbientBias(): number {
    return this.currentAmbientBias;
  }

  getFlashlightPower(): number {
    return this.currentFlashlightPower;
  }

  getWeaponSwitchOffset(): number {
    return this.currentWeaponOffset;
  }

  setPaused(paused: boolean): void {
    if (!this.active) return;
    if (paused) {
      this.stopFlatlineTone();
    } else if (
      this.elapsed >= FLATLINE_START_SEC &&
      this.elapsed < ACT3_END_SEC &&
      this.firedCues.has('act3_flatline')
    ) {
      this.startFlatlineTone();
    }
  }

  /** Immediately cancels cinematic cleanly (e.g. when returning to Main Menu or restarting level) */
  abortCleanly(): void {
    this.stopFlatlineTone();
    if (!this.active) return;
    this.active = false;
    this.skipVisible = false;
    if (this.boundPlayerState) {
      this.boundPlayerState.pitch = 0;
      this.boundPlayerState.shakeAngleOffset = 0;
      this.boundPlayerState.shakeZOffset = 0;
      this.boundPlayerState = null;
    }
    this.resetDomAndPools();
  }

  start(opts: BossCinematicStartOptions): void {
    this.stopFlatlineTone();
    this.active = true;
    this.elapsed = 0;
    this.allowInstantSkip = opts.allowInstantSkip;
    this.skipVisible = false;
    this.aftermathStaged = false;
    this.visorSplattered = false;
    this.inputMode = opts.inputMode;

    this.startX = opts.playerState.x;
    this.startY = opts.playerState.y;
    this.startZ = opts.playerState.z;
    this.startAngle = opts.playerState.angle;
    this.startPitch = opts.playerState.pitch;
    this.targetFloorZ = opts.thresholdFloorZ;
    this.boundPlayerState = opts.playerState;

    this.currentAmbientBias = 2;
    this.currentFlashlightPower = 1.0;
    this.currentWeaponOffset = 1.0;

    this.clearPoolsAndDomCache();
    this.speechBlipAccum = 0;
    this.steamSpawnAccum = 0;
    this.dripSpawnAccum = 0;
    this.strobeCycleIdx = -1;
    this.rngState = 0x51f2a9c3;

    this.syncCanvasResolutions();
    this.visorFxCtx.clearRect(0, 0, this.visorFxCanvas.width, this.visorFxCanvas.height);
    this.radioBloodCtx.clearRect(0, 0, this.radioBloodCanvas.width, this.radioBloodCanvas.height);

    this.updateSkipLabel();
    this.skipBtnEl.classList.add('pb-bc-skip-hidden');
    this.stageCanvas.style.opacity = '1';
    this.visorFxCanvas.style.opacity = '1';
    this.topBarEl.style.transform = 'translateY(-100%)';
    this.bottomBarEl.style.transform = 'translateY(100%)';
    this.radioPanelEl.classList.add('pb-bc-ui-hidden');
    this.subWrapEl.classList.add('pb-bc-ui-hidden');
    this.rootEl.classList.remove('pb-bc-hidden');

    this.sound.ensureUnlocked();
    this.sound.setMusicDucked(true);
    this.synthBlastDoorAndHopeOpen();
  }

  skip(): void {
    if (!this.active) return;
    const canSkipNow = this.allowInstantSkip || this.elapsed >= FIRST_RUN_SKIP_UNLOCK_SEC;
    if (!canSkipNow) return;

    this.stopFlatlineTone();
    if (!this.visorSplattered) {
      this.visorSplattered = true;
      this.injectPersistentVisorBlood();
    }
    if (!this.aftermathStaged) {
      this.aftermathStaged = true;
      this.callbacks.onStageArenaAftermath();
    }

    if (this.boundPlayerState) {
      const p = this.boundPlayerState;
      p.x = 16.0;
      p.y = 6.25;
      p.z = this.targetFloorZ;
      p.eyeZ = this.targetFloorZ + 0.5;
      p.vz = 0;
      p.velX = 0;
      p.velY = 0;
      p.viewZOffset = 0;
      p.angle = Math.PI * 0.5;
      p.pitch = 0;
      p.shakeAngleOffset = 0;
      p.shakeZOffset = 0;
    }

    this.sound.setMusicDucked(false);
    this.sound.setMusicTheme('boss');
    this.sound.playBossRoar(1);

    this.finishInternal(true);
  }

  update(dt: number, player: PlayerState, currentInputMode: DeviceInputMode): void {
    if (!this.active) return;

    if (currentInputMode !== this.inputMode) {
      this.inputMode = currentInputMode;
      this.updateSkipLabel();
    }

    this.elapsed += dt;
    const t = this.elapsed;

    // 1. Discreet Skip Pill visibility
    const shouldShowSkip =
      (this.allowInstantSkip && t >= 0.12) || t >= FIRST_RUN_SKIP_UNLOCK_SEC;
    if (shouldShowSkip !== this.skipVisible) {
      this.skipVisible = shouldShowSkip;
      this.skipBtnEl.classList.toggle('pb-bc-skip-hidden', !shouldShowSkip);
    }
    if (t >= 11.75 && this.skipVisible) {
      this.skipBtnEl.classList.add('pb-bc-skip-hidden');
    }

    // 2. Letterbox Black Bars slide-in (0..0.42s) & smooth retraction in Act 4 (11.55..13.0s)
    let barProgress = 1.0;
    if (t < 0.42) {
      barProgress = this.easeOutCubic(t / 0.42);
    } else if (t > 11.55) {
      barProgress = 1.0 - this.easeInOutCubic(Math.min(1, (t - 11.55) / 1.45));
    }
    const topShift = (-100 * (1 - barProgress)).toFixed(2);
    const botShift = (100 * (1 - barProgress)).toFixed(2);
    this.topBarEl.style.transform = `translateY(${topShift}%)`;
    this.bottomBarEl.style.transform = `translateY(${botShift}%)`;

    // 3. Stage & Visor FX Opacity (crossfades smoothly into live 3D arena + persistent HUD visor blood in Act 4)
    if (t <= 11.45) {
      this.stageCanvas.style.opacity = '1';
      this.visorFxCanvas.style.opacity = '1';
    } else {
      const fade = Math.max(0, 1 - this.easeInOutCubic(Math.min(1, (t - 11.45) / 1.35)));
      const fadeStr = fade.toFixed(3);
      this.stageCanvas.style.opacity = fadeStr;
      this.visorFxCanvas.style.opacity = fadeStr;
    }

    // 4. Update Camera Pose, Pitch Sweep, Screen Shake & Raycaster Lighting
    this.updateCameraAndLighting(dt, t, player);

    // 5. Trigger Scripted Horror Audio Milestones & Particle Bursts
    this.processTimelineMilestones(dt, t);

    // 6. Advance Sparks, Biomechanical Steam, Hell-Blade Energy Drips & Arterial Gore Physics
    this.updateParticles(dt, t);

    // 7. Render High-Definition Signalis / DOOM 64 / Dead Space Stage + Native-DPR Visor Blood
    this.renderStage(t);
    this.renderHighResVisorBlood(t);

    // 8. Update Crisp Native-Resolution DOM VHF Radio Panel & Auto-Wrapping Subtitles
    this.updateNativeDomCommsAndSubtitles(t);

    // 9. Complete Cinematic at 13.0s -> Cleanly enter Boss Fight
    if (t >= BOSS_CINEMATIC_DURATION_SEC) {
      this.stopFlatlineTone();
      player.x = 16.0;
      player.y = 6.25;
      player.z = this.targetFloorZ;
      player.eyeZ = this.targetFloorZ + 0.5;
      player.angle = Math.PI * 0.5;
      player.pitch = 0;
      player.shakeAngleOffset = 0;
      player.shakeZOffset = 0;
      this.sound.setMusicDucked(false);
      this.sound.setMusicTheme('boss');
      this.finishInternal(false);
    }
  }

  private clearPoolsAndDomCache(): void {
    this.sparks.length = 0;
    this.steam.length = 0;
    this.bladeDrips.length = 0;
    this.goreJets.length = 0;
    this.visorSplats.length = 0;
    this.firedCues.clear();

    this.lastRadioTitle = '';
    this.lastRadioBadge = '';
    this.lastRadioTelemetry = '';
    this.lastRadioStateClass = '';
    this.lastSubSpeaker = '';
    this.lastSubVis = '';
    this.lastSubGhost = '';
    this.lastSubVisible = false;
    this.lastSubDanger = false;
  }

  private resetDomAndPools(): void {
    this.rootEl.classList.add('pb-bc-hidden');
    this.skipBtnEl.classList.add('pb-bc-skip-hidden');
    this.radioPanelEl.className = 'pb-bc-radio pb-bc-ui-hidden';
    this.subWrapEl.classList.add('pb-bc-ui-hidden');
    this.topBarEl.style.transform = 'translateY(-102%)';
    this.bottomBarEl.style.transform = 'translateY(102%)';
    this.stageCanvas.style.opacity = '1';
    this.visorFxCanvas.style.opacity = '1';
    this.visorFxCtx.clearRect(0, 0, this.visorFxCanvas.width, this.visorFxCanvas.height);
    this.radioBloodCtx.clearRect(0, 0, this.radioBloodCanvas.width, this.radioBloodCanvas.height);
    this.clearPoolsAndDomCache();
  }

  private finishInternal(wasSkipped: boolean): void {
    this.active = false;
    this.skipVisible = false;
    this.boundPlayerState = null;
    this.resetDomAndPools();
    this.callbacks.onComplete(wasSkipped);
  }

  // ===========================================================================
  // CAMERA POSE, PITCH SWEEP, SCREEN SHAKE & RAYCASTER LIGHTING CHOREOGRAPHY
  // ===========================================================================

  private updateCameraAndLighting(_dt: number, t: number, p: PlayerState): void {
    const alignT = this.easeOutCubic(Math.min(1, t / 0.65));
    const targetX = 16.0;
    const targetY = 6.25;
    const targetAngle = Math.PI * 0.5;

    p.x = this.startX + (targetX - this.startX) * alignT;
    p.y = this.startY + (targetY - this.startY) * alignT;
    p.z = this.startZ + (this.targetFloorZ - this.startZ) * alignT;
    p.vz = 0;
    p.velX = 0;
    p.velY = 0;
    p.viewZOffset = 0;
    p.bobAmplitude = 0;
    p.eyeZ = p.z + 0.5;

    const dAng = this.shortestAngleDiff(this.startAngle, targetAngle);
    p.angle = this.startAngle + dAng * alignT;

    if (t < 0.3) {
      this.currentWeaponOffset = this.easeOutCubic(t / 0.3);
    } else if (t < 11.75) {
      this.currentWeaponOffset = 1.0;
    } else {
      this.currentWeaponOffset = 1.0 - this.easeOutCubic(Math.min(1, (t - 11.75) / 1.15));
    }

    let pitch = 0;
    if (t < 0.65) {
      pitch = this.startPitch * (1 - alignT);
    } else if (t < 4.45) {
      pitch = 0;
    } else if (t < 5.75) {
      const upT = this.easeInOutCubic((t - 4.45) / 1.3);
      pitch = 0.27 * upT;
    } else if (t < ACT2_END_SEC) {
      const descendFollow = this.easeInOutCubic((t - 5.75) / 0.75);
      pitch = 0.27 - 0.14 * descendFollow;
    } else if (t < ACT3_END_SEC) {
      pitch = 0.08;
    } else if (t < 11.45) {
      pitch = 0.11;
    } else {
      const restoreT = this.easeInOutCubic(Math.min(1, (t - 11.45) / 1.45));
      pitch = 0.11 * (1 - restoreT);
    }
    p.pitch = pitch;

    let shakeAmp = 0;
    if (t >= 4.55 && t < 6.22) {
      shakeAmp = 0.16;
    } else if (t >= 6.22 && t < 6.55) {
      shakeAmp = 0.62 * (1 - (t - 6.22) / 0.33);
    } else if (t >= 6.55 && t < 6.92) {
      shakeAmp = 0.42 * (1 - (t - 6.55) / 0.37);
    } else if (t >= SLICE_IMPACT_SEC && t < 8.95) {
      const decay = 1 - (t - SLICE_IMPACT_SEC) / (8.95 - SLICE_IMPACT_SEC);
      shakeAmp = 1.24 * decay;
    } else if (t >= 9.08 && t < 9.68) {
      shakeAmp = 0.38 * (1 - (t - 9.08) / 0.6);
    } else if (t >= ACT3_END_SEC && t < 11.85) {
      const roarEnv = Math.sin(Math.min(1, (t - ACT3_END_SEC) / 1.35) * Math.PI);
      shakeAmp = 0.72 * roarEnv;
    }

    if (shakeAmp > 0.005) {
      p.shakeAngleOffset = Math.sin(t * 59.0) * 0.022 * shakeAmp;
      p.shakeZOffset = Math.cos(t * 73.0) * 0.042 * shakeAmp;
    } else {
      p.shakeAngleOffset = 0;
      p.shakeZOffset = 0;
    }

    if (t < ACT1_END_SEC) {
      this.currentAmbientBias = 3;
      this.currentFlashlightPower = 1.0;
    } else if (t < ACT2_END_SEC) {
      const strobe = this.computeStrobeIntensity(t);
      this.currentAmbientBias = Math.round(-22 + strobe * 16);
      this.currentFlashlightPower = t < 3.65 ? 0.0 : 0.07 + strobe * 0.14;
    } else if (t < ACT3_END_SEC) {
      const strobe3 = this.computeAct3StrobeIntensity(t);
      this.currentAmbientBias = Math.round(-18 + strobe3 * 13);
      this.currentFlashlightPower = 0.18 + strobe3 * 0.12;
    } else {
      const restore = Math.min(1, Math.max(0, (t - 11.4) / 1.55));
      this.currentAmbientBias = Math.round(-6 * (1 - restore) + 2 * Math.sin(t * 9));
      this.currentFlashlightPower = 0.35 + 0.65 * restore;
    }
  }

  private computeStrobeIntensity(t: number): number {
    if (t < 3.92) return 0;
    const phase = ((t - 3.92) * 2.15) % 1.0;
    if (phase < 0.18) {
      return Math.sin((phase / 0.18) * Math.PI);
    }
    if (phase >= 0.22 && phase < 0.34) {
      return 0.68 * Math.sin(((phase - 0.22) / 0.12) * Math.PI);
    }
    return 0;
  }

  private computeAct3StrobeIntensity(t: number): number {
    if (t < ACT2_END_SEC) return 0;
    if (t >= SLICE_IMPACT_SEC && t < 8.15) return 1.0;
    // Rapid panicked red emergency strobe before the slice; slow dying red pulse during flatline
    const freq = t < SLICE_IMPACT_SEC ? 3.4 : t < FLATLINE_START_SEC ? 2.4 : 1.15;
    const phase = ((t - ACT2_END_SEC) * freq) % 1.0;
    if (phase < 0.24) {
      return Math.sin((phase / 0.24) * Math.PI) * (t >= FLATLINE_START_SEC ? 0.55 : 0.95);
    }
    if (t < FLATLINE_START_SEC && phase >= 0.3 && phase < 0.44) {
      return 0.62 * Math.sin(((phase - 0.3) / 0.14) * Math.PI);
    }
    return 0.06;
  }

  // ===========================================================================
  // TIMELINE MILESTONES, GORE SPAWNING & 100% PROCEDURAL HORROR AUDIO
  // ===========================================================================

  private processTimelineMilestones(dt: number, t: number): void {
    if (t >= 0.52 && !this.firedCues.has('act1_ptt')) {
      this.firedCues.add('act1_ptt');
      this.sound.playRadioOpen(0.18);
    }

    if (t >= 0.62 && t < 3.42) {
      this.speechBlipAccum += dt;
      if (this.speechBlipAccum >= 0.072) {
        this.speechBlipAccum = 0;
        const charIdx = Math.floor(((t - 0.62) / 2.75) * MATEO_HOPE_LINE.length);
        const ch = MATEO_HOPE_LINE.charCodeAt(
          Math.max(0, Math.min(MATEO_HOPE_LINE.length - 1, charIdx))
        );
        if (ch !== 32 && ch !== 171 && ch !== 187) {
          this.synthMateoVoiceSyllable(0.55 + ((charIdx * 17) % 11) * 0.045, false);
        }
      }
    }

    // Act 2 (3.50s): HARD POWER CUT + ELECTRIC SPARKS SHOWER
    if (t >= ACT1_END_SEC && !this.firedCues.has('act2_blackout')) {
      this.firedCues.add('act2_blackout');
      this.sound.setMusicTheme('none');
      this.synthPowerBlackoutSlam();
      this.spawnSparkBurst(this.virtualW * 0.27, 86, 32);
      this.spawnSparkBurst(this.virtualW * 0.74, 78, 34);
    }

    if (t >= 3.82 && !this.firedCues.has('act2_sparks2')) {
      this.firedCues.add('act2_sparks2');
      this.synthElectricArcSparks();
      this.spawnSparkBurst(this.virtualW * 0.51, 68, 26);
    }

    // Act 2 & early Act 3 strobe klaxon pulses
    if (t >= 3.92 && t < SLICE_IMPACT_SEC) {
      const idx = Math.floor((t - 3.92) * 2.15);
      if (idx !== this.strobeCycleIdx) {
        this.strobeCycleIdx = idx;
        this.synthEmergencyStrobeKlaxon();
        if (t < ACT2_END_SEC && idx % 2 === 1) {
          this.spawnSparkBurst(this.virtualW * (0.22 + this.rand() * 0.56), 72, 14);
        }
      }
    }

    if (t >= 4.5 && !this.firedCues.has('act2_ceiling_roar')) {
      this.firedCues.add('act2_ceiling_roar');
      this.synthAbyssalCeilingRoar();
    }

    if (t >= 6.22 && !this.firedCues.has('act2_landing')) {
      this.firedCues.add('act2_landing');
      this.synthColossalLandingThud();
    }

    // Act 3 (6.50s): Malakor's Shadow Engulfs Mateo + Claw Crushes Armor
    if (t >= ACT2_END_SEC && !this.firedCues.has('act3_grab')) {
      this.firedCues.add('act3_grab');
      this.synthClawGrabAndPanicGasp();
      this.spawnSparkBurst(this.virtualW * 0.45, 330, 18);
    }

    if (t >= 7.18 && !this.firedCues.has('act3_blade_ignite')) {
      this.firedCues.add('act3_blade_ignite');
      this.synthHellBladeIgnition();
    }

    if (t >= 7.56 && !this.firedCues.has('act3_final_cry')) {
      this.firedCues.add('act3_final_cry');
      this.synthMateoVoiceSyllable(1.38, true);
    }

    // Act 3 (7.86s): THE DIAGONAL/HORIZONTAL BISECTION — Slow-Mo Crimson Flash & Pressurized Arterial Jets
    if (t >= SLICE_IMPACT_SEC && !this.firedCues.has('act3_slice_impact')) {
      this.firedCues.add('act3_slice_impact');
      this.synthVisceralBisectionImpact();
      this.spawnArterialExplosion(t, 128, true);
      this.spawnSparkBurst(this.virtualW * 0.5, 375, 26); // Sheared titanium armor sparks
      this.seedInitialVisorBloodWave(t, 0);
    }

    if (t >= 8.22 && !this.firedCues.has('act3_arterial_burst_2')) {
      this.firedCues.add('act3_arterial_burst_2');
      this.synthArterialGushAndVisorSplash();
      this.spawnArterialExplosion(t, 110, true);
      this.seedInitialVisorBloodWave(t, 1);

      if (!this.visorSplattered) {
        this.visorSplattered = true;
        this.injectPersistentVisorBlood();
      }
    }

    // Heavy wet floor impact of Upper Half (9.12s) and Lower Half (9.42s)
    if (t >= 9.12 && !this.firedCues.has('act3_body_thud_1')) {
      this.firedCues.add('act3_body_thud_1');
      this.synthHeavyWetBodyCollapse(1.0);
      this.spawnFloorImpactSplash(this.virtualW * 0.5 - 125, 592, 24);
    }
    if (t >= 9.42 && !this.firedCues.has('act3_body_thud_2')) {
      this.firedCues.add('act3_body_thud_2');
      this.synthHeavyWetBodyCollapse(0.86);
      this.spawnFloorImpactSplash(this.virtualW * 0.5 + 98, 596, 20);
    }

    // Act 3 (9.18s): Abrupt cut to broken VHF radio flatline ("SEÑAL PERDIDA — M. REYES")
    if (t >= FLATLINE_START_SEC && t < ACT3_END_SEC && !this.firedCues.has('act3_flatline')) {
      this.firedCues.add('act3_flatline');
      this.sound.playRadioStaticBurst(0.95);
      this.startFlatlineTone();
    }

    // Act 4 (10.50s): Flatline cuts -> Malakor Battle Roar & Boss Music
    if (t >= ACT3_END_SEC && !this.firedCues.has('act4_battle_roar')) {
      this.firedCues.add('act4_battle_roar');
      this.stopFlatlineTone();
      this.sound.playRadioClose(0.95);
      this.synthMalakorBattleRoar();
      this.sound.setMusicDucked(false);
      this.sound.setMusicTheme('boss');

      if (!this.aftermathStaged) {
        this.aftermathStaged = true;
        this.callbacks.onStageArenaAftermath();
      }
    }
  }

  private injectPersistentVisorBlood(): void {
    const presets: readonly [number, number, number, number, number][] = [
      [14, 18, 28, 46, 0.94],
      [27, 34, 22, 58, 0.9],
      [44, 22, 34, 68, 0.95],
      [58, 28, 30, 62, 0.92],
      [74, 19, 26, 52, 0.9],
      [86, 36, 24, 48, 0.88],
      [19, 58, 20, 38, 0.85],
      [36, 52, 25, 54, 0.89],
      [64, 54, 27, 56, 0.91],
      [81, 62, 21, 42, 0.86],
      [49, 44, 19, 44, 0.84],
      [10, 42, 17, 36, 0.8],
      [91, 22, 18, 40, 0.82],
      [53, 14, 22, 50, 0.88]
    ];

    const drops: VisorBloodDrop[] = [];
    for (let i = 0; i < presets.length; i++) {
      const [xPct, yPct, sizePx, dripPx, alpha] = presets[i];
      drops.push({
        xPct,
        yPct,
        sizePx,
        dripPx,
        alpha,
        decay: 0.09 + (i % 4) * 0.022
      });
    }
    this.callbacks.onInjectVisorBlood(drops);
  }

  // ===========================================================================
  // PARTICLE SIMULATION (SPARKS, BIOMECHANICAL STEAM, BLADE DRIPS & ARTERIAL JETS)
  // ===========================================================================

  private spawnSparkBurst(originX: number, originY: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (this.rand() - 0.5) * Math.PI * 1.45 + Math.PI * 0.5;
      const speed = 130 + this.rand() * 420;
      const sx = originX + (this.rand() - 0.5) * 44;
      const sy = originY + (this.rand() - 0.5) * 18;
      this.sparks.push({
        x: sx,
        y: sy,
        px: sx,
        py: sy,
        vx: Math.cos(angle) * speed * 0.8,
        vy: Math.sin(angle) * speed * 0.58 - 65,
        life: 0,
        maxLife: 0.42 + this.rand() * 0.72,
        hot: this.rand() > 0.36
      });
    }
  }

  private spawnSteamPlume(
    x: number,
    y: number,
    vxBase: number,
    vyBase: number,
    radius: number,
    crimsonTint: number
  ): void {
    if (this.steam.length >= 96) return;
    this.steam.push({
      x: x + (this.rand() - 0.5) * 18,
      y: y + (this.rand() - 0.5) * 12,
      vx: vxBase + (this.rand() - 0.5) * 34,
      vy: vyBase - this.rand() * 28,
      radius,
      growRate: 24 + this.rand() * 32,
      life: 0,
      maxLife: 0.85 + this.rand() * 0.95,
      crimsonTint
    });
  }

  private spawnBladeDrip(x: number, y: number): void {
    if (this.bladeDrips.length >= 42) return;
    this.bladeDrips.push({
      x: x + (this.rand() - 0.5) * 8,
      y,
      vy: 35 + this.rand() * 55,
      len: 8 + this.rand() * 14,
      life: 0,
      maxLife: 0.65 + this.rand() * 0.55
    });
  }

  private spawnArterialExplosion(t: number, count: number, towardVisor: boolean): void {
    const cx = this.virtualW * 0.5;
    const cy = 382;
    const palette = ['#2e0105', '#590309', '#8c0711', '#bf0d1b', '#eb1e2e', '#ff4d5a'];

    for (let i = 0; i < count; i++) {
      // Concentrated along the diagonal slash plane (~ -16 deg & +164 deg) plus arterial upward gush
      const jetCluster = i % 3;
      let angle: number;
      if (jetCluster === 0) {
        angle = -0.28 + (this.rand() - 0.5) * 0.62;
      } else if (jetCluster === 1) {
        angle = Math.PI - 0.28 + (this.rand() - 0.5) * 0.68;
      } else {
        angle = -Math.PI * 0.5 + (this.rand() - 0.5) * 1.65;
      }

      const speed = 150 + this.rand() * 680;
      const sx = cx + (this.rand() - 0.5) * 96;
      const sy = cy + (this.rand() - 0.5) * 42;
      const hitsLens = towardVisor && i % 5 === 0 && speed > 360;

      this.goreJets.push({
        x: sx,
        y: sy,
        px: sx,
        py: sy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 130,
        vz: hitsLens ? 1.45 + this.rand() * 1.35 : 0,
        zDepth: 1.0,
        size: 3.2 + this.rand() * 6.5,
        color: palette[Math.floor(this.rand() * palette.length)],
        brightCore: this.rand() > 0.62,
        life: 0,
        maxLife: 0.9 + this.rand() * 1.3,
        splattedVisor: false
      });
    }

    // Fine arterial mist burst
    if (towardVisor) {
      for (let m = 0; m < 10; m++) {
        this.visorSplats.push({
          nx: 0.12 + this.rand() * 0.76,
          ny: 0.14 + this.rand() * 0.72,
          radiusNorm: 0.004 + this.rand() * 0.009,
          dripNorm: 0,
          maxDripNorm: 0.015 + this.rand() * 0.03,
          dripSpeedNorm: 0.008 + this.rand() * 0.012,
          alpha: 0.65 + this.rand() * 0.25,
          bornAt: t,
          seed: Math.floor(this.rand() * 997),
          fineMist: true
        });
      }
    }
  }

  private spawnFloorImpactSplash(originX: number, floorY: number, count: number): void {
    const palette = ['#3d0207', '#73050e', '#ab0b17', '#db1827'];
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * (0.12 + this.rand() * 0.76);
      const spd = 90 + this.rand() * 260;
      this.goreJets.push({
        x: originX + (this.rand() - 0.5) * 60,
        y: floorY,
        px: originX,
        py: floorY,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 0,
        zDepth: 1.0,
        size: 2.8 + this.rand() * 4.6,
        color: palette[i % palette.length],
        brightCore: false,
        life: 0,
        maxLife: 0.45 + this.rand() * 0.45,
        splattedVisor: false
      });
    }
  }

  private seedInitialVisorBloodWave(bornAt: number, waveIdx: number): void {
    const wave0: readonly [number, number, number, number][] = [
      [0.44, 0.22, 0.036, 0.135],
      [0.58, 0.28, 0.032, 0.125],
      [0.27, 0.34, 0.025, 0.115],
      [0.74, 0.19, 0.028, 0.105],
      [0.36, 0.52, 0.027, 0.11],
      [0.64, 0.54, 0.029, 0.115]
    ];
    const wave1: readonly [number, number, number, number][] = [
      [0.14, 0.18, 0.03, 0.095],
      [0.86, 0.36, 0.026, 0.095],
      [0.19, 0.58, 0.022, 0.08],
      [0.81, 0.62, 0.023, 0.085],
      [0.49, 0.44, 0.021, 0.09],
      [0.53, 0.14, 0.024, 0.1],
      [0.1, 0.42, 0.019, 0.075],
      [0.91, 0.22, 0.02, 0.08]
    ];
    const src = waveIdx === 0 ? wave0 : wave1;
    for (let i = 0; i < src.length; i++) {
      const [nx, ny, radiusNorm, maxDripNorm] = src[i];
      this.visorSplats.push({
        nx,
        ny,
        radiusNorm,
        dripNorm: 0.005,
        maxDripNorm,
        dripSpeedNorm: 0.024 + (i % 4) * 0.009,
        alpha: 0.94,
        bornAt,
        seed: waveIdx * 131 + i * 29 + 11,
        fineMist: false
      });
    }
  }

  private updateParticles(dt: number, t: number): void {
    // Dramatic slow-motion dilation right during the bisection (7.86s .. 8.46s)
    const timeScale =
      t >= SLICE_IMPACT_SEC && t < 8.42 ? 0.28 : t >= 8.42 && t < 8.75 ? 0.7 : 1.0;
    const effDt = dt * timeScale;
    const floorY = 610;
    const cx = this.virtualW * 0.5;

    // Spawn continuous biomechanical steam/smoke from Malakor (from 4.65s onward)
    if (t >= 4.65) {
      this.steamSpawnAccum += dt;
      if (this.steamSpawnAccum >= 0.045) {
        this.steamSpawnAccum = 0;
        if (t < ACT2_END_SEC) {
          const descP = Math.min(1, (t - 4.52) / 1.72);
          const malTopY = -95 + descP * 245;
          this.spawnSteamPlume(cx - 145, malTopY + 120, -45, -55, 16, 0.35);
          this.spawnSteamPlume(cx + 145, malTopY + 120, 45, -55, 16, 0.35);
          this.spawnSteamPlume(cx, malTopY + 185, 0, -35, 22, 0.65);
        } else {
          // Close-up shoulder chimneys & furnace ribcage steam
          this.spawnSteamPlume(cx - 210, 125, -68, -75, 26, 0.45);
          this.spawnSteamPlume(cx + 210, 125, 68, -75, 26, 0.45);
          this.spawnSteamPlume(cx + (this.rand() - 0.5) * 90, 235, 0, -48, 22, 0.85);
        }
      }
    }

    // Spawn incandescent crimson energy droplets dripping off Malakor's serrated Hell-Blade
    if (t >= 5.0) {
      this.dripSpawnAccum += dt;
      if (this.dripSpawnAccum >= 0.06) {
        this.dripSpawnAccum = 0;
        if (t < ACT2_END_SEC) {
          const descP = Math.min(1, (t - 4.52) / 1.72);
          const malTopY = -95 + descP * 245;
          this.spawnBladeDrip(cx + 188, malTopY + 280 + this.rand() * 110);
        } else if (t < 7.18) {
          this.spawnBladeDrip(cx + 250, 285 + this.rand() * 145);
        } else if (t < SLICE_IMPACT_SEC) {
          // Raised overhead Hell-Blade dripping crimson energy straight down!
          this.spawnBladeDrip(cx + 145 + this.rand() * 65, 95 + this.rand() * 135);
        } else {
          // Cleaved blood-and-energy-drenched Hell-Blade on left
          this.spawnBladeDrip(cx - 280 + this.rand() * 170, 355 + this.rand() * 28);
        }
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.px = s.x;
      s.py = s.y;
      s.vy += 880 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y >= floorY) {
        s.y = floorY;
        s.vy = -Math.abs(s.vy) * 0.44;
        s.vx *= 0.72;
      }
    }

    for (let i = this.steam.length - 1; i >= 0; i--) {
      const st = this.steam[i];
      st.life += dt;
      if (st.life >= st.maxLife) {
        this.steam.splice(i, 1);
        continue;
      }
      st.x += st.vx * dt;
      st.y += st.vy * dt;
      st.vx *= 0.98;
      st.radius += st.growRate * dt;
    }

    for (let i = this.bladeDrips.length - 1; i >= 0; i--) {
      const d = this.bladeDrips[i];
      d.life += effDt;
      if (d.life >= d.maxLife || d.y > floorY) {
        this.bladeDrips.splice(i, 1);
        continue;
      }
      d.vy += 640 * effDt;
      d.y += d.vy * effDt;
    }

    for (let i = this.goreJets.length - 1; i >= 0; i--) {
      const g = this.goreJets[i];
      g.life += effDt;
      if (g.life >= g.maxLife) {
        this.goreJets.splice(i, 1);
        continue;
      }
      g.px = g.x;
      g.py = g.y;
      g.vy += 790 * effDt;
      g.x += g.vx * effDt;
      g.y += g.vy * effDt;

      if (g.vz > 0 && !g.splattedVisor) {
        g.zDepth -= g.vz * effDt;
        if (g.zDepth <= 0.18) {
          g.splattedVisor = true;
          if (this.visorSplats.length < 44) {
            const nx = Math.max(0.06, Math.min(0.94, g.x / this.virtualW));
            const ny = Math.max(0.1, Math.min(0.88, g.y / VIRTUAL_H));
            this.visorSplats.push({
              nx,
              ny,
              radiusNorm: 0.014 + this.rand() * 0.022,
              dripNorm: 0.004,
              maxDripNorm: 0.055 + this.rand() * 0.085,
              dripSpeedNorm: 0.022 + this.rand() * 0.018,
              alpha: 0.9,
              bornAt: t,
              seed: Math.floor(this.rand() * 1024),
              fineMist: false
            });
          }
          this.goreJets.splice(i, 1);
          continue;
        }
      }

      if (g.y >= floorY + 12) {
        g.y = floorY + 12;
        g.vy = 0;
        g.vx *= 0.25;
      }
    }

    for (let i = 0; i < this.visorSplats.length; i++) {
      const sp = this.visorSplats[i];
      if (sp.dripNorm < sp.maxDripNorm) {
        // Viscous surface-tension creep slows down as rivulet lengthens
        const resist = 1 - (sp.dripNorm / Math.max(0.01, sp.maxDripNorm)) * 0.65;
        sp.dripNorm = Math.min(sp.maxDripNorm, sp.dripNorm + sp.dripSpeedNorm * resist * dt);
      }
    }
  }

  // ===========================================================================
  // 100% NATIVE-RESOLUTION DOM RADIO PANEL & AUTO-WRAPPING SUBTITLES
  // ===========================================================================

  private updateNativeDomCommsAndSubtitles(t: number): void {
    // --- A. Native DOM VHF Tactical Radio Monitor (0.48s .. 10.95s) ---
    const showRadio = t >= 0.48 && t < ACT3_END_SEC + 0.45;
    if (!showRadio) {
      if (this.lastRadioStateClass !== 'hidden') {
        this.lastRadioStateClass = 'hidden';
        this.radioPanelEl.className = 'pb-bc-radio pb-bc-ui-hidden';
      }
    } else {
      const fadeOut = t > ACT3_END_SEC ? Math.max(0, 1 - (t - ACT3_END_SEC) / 0.45) : 1;
      this.radioPanelEl.style.opacity = fadeOut.toFixed(3);

      const isDead = t >= FLATLINE_START_SEC;
      const isSliced = t >= SLICE_IMPACT_SEC;
      const isDanger = t >= ACT1_END_SEC;

      let stateClass = 'pb-bc-radio';
      if (isDead) {
        const blinkOn = Math.floor(t * 7.5) % 2 === 0;
        stateClass = blinkOn
          ? 'pb-bc-radio pb-bc-radio-danger pb-bc-radio-sliced pb-bc-radio-dead pb-bc-radio-blink'
          : 'pb-bc-radio pb-bc-radio-danger pb-bc-radio-sliced pb-bc-radio-dead';
      } else if (isSliced) {
        stateClass = 'pb-bc-radio pb-bc-radio-danger pb-bc-radio-sliced';
      } else if (isDanger) {
        stateClass = 'pb-bc-radio pb-bc-radio-danger';
      }

      if (stateClass !== this.lastRadioStateClass) {
        this.lastRadioStateClass = stateClass;
        this.radioPanelEl.className = stateClass;
      }

      const titleTxt = isDead
        ? 'SEÑAL PERDIDA — M. REYES'
        : isSliced
          ? 'CABO M. REYES // ALERTA CRÍTICA'
          : 'CABO MATEO REYES // 114.8 MHz';
      if (titleTxt !== this.lastRadioTitle) {
        this.lastRadioTitle = titleTxt;
        this.radioTitleEl.textContent = titleTxt;
      }

      const badgeTxt = isDead
        ? '0% // KIA'
        : isSliced
          ? 'ERR BIO'
          : isDanger
            ? '⚠ FALLO'
            : 'VHF 88%';
      if (badgeTxt !== this.lastRadioBadge) {
        this.lastRadioBadge = badgeTxt;
        this.radioBadgeEl.textContent = badgeTxt;
      }

      const telemTxt = isDead
        ? 'CONSTANTES: 0 BPM // TRANSMISIÓN CORTADA'
        : isSliced
          ? '—KZZZZT— RUPTURA DE INTEGRIDAD VITAL'
          : t >= ACT2_END_SEC
            ? '⚠ PULSO 194 BPM · AMENAZA MASIVA'
            : isDanger
              ? '⚠ INTERFERENCIA CRÍTICA EN BÓVEDA'
              : 'PORTADORA ESTABLE · EXTRACCIÓN ACTIVA';
      if (telemTxt !== this.lastRadioTelemetry) {
        this.lastRadioTelemetry = telemTxt;
        this.radioTelemetryEl.textContent = telemTxt;
      }

      // Render high-DPR Mateo portrait inside the native DOM radio panel
      let pMood: MateoPortraitMood = 'hope_cine';
      let voiceEnv = 0;
      let staticLvl = 0.08;
      let sweat: 0 | 1 | 2 | 3 = 0;
      let lookX = 0;
      let lookY = 0;
      let strobe = 0;
      let bladeGlow = 0;
      let bloodTrauma = 0;

      if (isDead) {
        pMood = 'kia_static';
        staticLvl = 1.0;
        bloodTrauma = 1.0;
      } else if (isSliced) {
        pMood = 'blade_panic';
        staticLvl = 0.86;
        sweat = 3;
        bladeGlow = 1.0;
        bloodTrauma = Math.min(1, 0.45 + (t - SLICE_IMPACT_SEC) * 0.55);
      } else if (t >= ACT2_END_SEC) {
        pMood = 'blade_panic';
        sweat = 3;
        staticLvl = 0.42;
        strobe = this.computeAct3StrobeIntensity(t);
        bladeGlow = t >= 7.18 ? Math.min(1, (t - 7.18) / 0.55) : 0.25;
        voiceEnv = t >= 6.6 && t < 7.84 ? 0.65 + 0.35 * Math.abs(Math.sin(t * 32)) : 0.35;
        lookX = t >= 7.18 ? 0.75 : 0;
        lookY = -0.5;
      } else if (isDanger) {
        pMood = 'blackout_terror';
        sweat = t >= 4.55 ? 3 : 2;
        strobe = this.computeStrobeIntensity(t);
        staticLvl = 0.34 + strobe * 0.22;
        lookY = t >= 4.52 ? -1.0 : 0;
        lookX = t < 4.52 ? Math.sin(t * 4.5) * 0.7 : 0;
        voiceEnv = t >= 3.55 && t < 4.45 ? 0.35 * Math.abs(Math.sin(t * 20)) : 0.22;
      } else {
        pMood = 'hope_cine';
        sweat = 1;
        staticLvl = 0.08;
        voiceEnv =
          t >= 0.6 && t < 3.42
            ? 0.38 + 0.52 * Math.abs(Math.sin(t * 24) * Math.cos(t * 15))
            : 0.08;
      }

      const isBlinking = !isDanger && (t % 2.6 > 2.49);

      renderRealisticMateoPortrait(
        this.radioFaceCtx,
        this.radioFaceCanvas.width,
        this.radioFaceCanvas.height,
        {
          mood: pMood,
          voiceEnvelope: voiceEnv,
          staticLevel: staticLvl,
          sweatLevel: sweat,
          isBlinking,
          eyeLookX: lookX,
          eyeLookY: lookY,
          animClock: t,
          strobeIntensity: strobe,
          bladeGlow,
          bloodTrauma
        }
      );

      renderTacticalVhfWaveform(
        this.radioWaveCtx,
        this.radioWaveCanvas.width,
        this.radioWaveCanvas.height,
        {
          voiceEnv,
          staticLevel: staticLvl,
          isDanger,
          isDeadFlatline: isDead,
          isSaturatingSpike: isSliced && !isDead,
          animClock: t
        }
      );

      // Render subtle arterial blood border splatter & drips on the radio panel when Mateo dies
      if (isSliced) {
        this.renderRadioPanelBorderBlood(t);
      }
    }

    // --- B. Native DOM Auto-Wrapping Subtitles & Biometric Alert Banner ---
    let speaker = '';
    let fullLine = '';
    let typedChars = 0;
    let dangerStyle = t >= ACT1_END_SEC;

    if (t >= 0.58 && t < ACT1_END_SEC) {
      speaker = 'CABO MATEO REYES // VHF 114.8 MHz';
      fullLine = MATEO_HOPE_LINE;
      typedChars = Math.min(fullLine.length, Math.max(1, Math.floor((t - 0.58) * 34)));
      dangerStyle = false;
    } else if (t >= 3.55 && t < 4.72) {
      speaker = 'CABO MATEO REYES';
      fullLine = '«...¿Qué...? Se cortó toda la energía...»';
      typedChars = fullLine.length;
    } else if (t >= 4.82 && t < 6.42) {
      speaker = 'CABO MATEO REYES';
      fullLine = '«¿Escuchaste eso en la bóveda...? ¡Hay algo enorme detrás de mí—!»';
      typedChars = Math.min(fullLine.length, Math.max(1, Math.floor((t - 4.82) * 52)));
    } else if (t >= 6.58 && t < 7.42) {
      speaker = 'CABO MATEO REYES';
      fullLine = '«¡AAARGH! ¡ME TIENE— NO PUEDO SOLTARME!»';
      typedChars = fullLine.length;
    } else if (t >= 7.42 && t < SLICE_IMPACT_SEC) {
      speaker = 'CABO MATEO REYES';
      fullLine = '«¡NO— CORRE, HERMANO—!»';
      typedChars = fullLine.length;
    } else if (t >= FLATLINE_START_SEC && t < ACT3_END_SEC) {
      speaker = 'SISTEMA BIOMÉTRICO UAC // FREC. 114.8 MHz';
      fullLine = '[ SEÑAL PERDIDA — M. REYES // CONSTANTES VITALES: 0 BPM ]';
      typedChars = fullLine.length;
    }

    const hasSub = fullLine.length > 0;
    if (hasSub !== this.lastSubVisible) {
      this.lastSubVisible = hasSub;
      this.subWrapEl.classList.toggle('pb-bc-ui-hidden', !hasSub);
    }

    if (hasSub) {
      if (dangerStyle !== this.lastSubDanger) {
        this.lastSubDanger = dangerStyle;
        this.subCardEl.classList.toggle('pb-bc-sub-danger', dangerStyle);
      }
      if (speaker !== this.lastSubSpeaker) {
        this.lastSubSpeaker = speaker;
        this.subSpeakerEl.textContent = speaker;
      }
      const visPart = fullLine.slice(0, typedChars);
      const ghostPart = fullLine.slice(typedChars);
      if (visPart !== this.lastSubVis) {
        this.lastSubVis = visPart;
        this.subVisSpanEl.textContent = visPart;
      }
      if (ghostPart !== this.lastSubGhost) {
        this.lastSubGhost = ghostPart;
        this.subGhostSpanEl.textContent = ghostPart;
      }
    }
  }

  /**
   * Paints crisp arterial blood droplets & slow border rivulets along the edges of the VHF Radio Panel
   * from SLICE_IMPACT_SEC (7.86s) onward.
   */
  private renderRadioPanelBorderBlood(t: number): void {
    const ctx = this.radioBloodCtx;
    const w = this.radioBloodCanvas.width;
    const h = this.radioBloodCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const dtSlice = Math.max(0, t - SLICE_IMPACT_SEC);
    const dripGrow = Math.min(1, dtSlice / 1.85);

    // Subtle crimson coagulated vignette around panel border edges
    ctx.strokeStyle = 'rgba(138, 6, 16, 0.72)';
    ctx.lineWidth = 4;
    ctx.strokeRect(7, 7, w - 14, h - 14);

    const borderSpots: readonly [number, number, number, number, number][] = [
      [26, 12, 13, 44, 11],
      [68, 9, 9, 28, 23],
      [152, 10, 11, 34, 37],
      [w - 42, 14, 14, 52, 53],
      [w - 14, 58, 10, 38, 71],
      [14, 74, 11, 42, 89],
      [104, h - 12, 12, 10, 103]
    ];

    for (let i = 0; i < borderSpots.length; i++) {
      const [bx, by, rad, maxDrip, seed] = borderSpots[i];
      const curDrip = maxDrip * dripGrow;
      this.drawOrganicBloodSplat(ctx, bx, by, rad, curDrip, 0.88, seed, false);
    }
  }

  // ===========================================================================
  // NATIVE-DPR VISOR BLOOD OVERLAY RENDERER
  // ===========================================================================

  private renderHighResVisorBlood(t: number): void {
    const ctx = this.visorFxCtx;
    const w = this.visorFxCanvas.width;
    const h = this.visorFxCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (this.visorSplats.length === 0 && t < SLICE_IMPACT_SEC) return;

    // Pressurized crimson aerosol mist vignette right as arterial jets hit the player's visor
    if (t >= 7.9 && t < 9.85) {
      const mistEnv =
        t < 8.32
          ? (t - 7.9) / 0.42
          : Math.max(0, 1 - (t - 8.32) / 1.53);
      const vig = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        Math.min(w, h) * 0.22,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.65
      );
      vig.addColorStop(0, 'rgba(120, 4, 10, 0)');
      vig.addColorStop(0.7, `rgba(125, 5, 14, ${(mistEnv * 0.22).toFixed(3)})`);
      vig.addColorStop(1, `rgba(90, 2, 8, ${(mistEnv * 0.48).toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    const minDim = Math.min(w, h);
    for (let i = 0; i < this.visorSplats.length; i++) {
      const s = this.visorSplats[i];
      const cx = s.nx * w;
      const cy = s.ny * h;
      const r = Math.max(2, s.radiusNorm * minDim);
      const drip = s.dripNorm * h;
      this.drawOrganicBloodSplat(ctx, cx, cy, r, drip, s.alpha, s.seed, s.fineMist);
    }
  }

  private drawOrganicBloodSplat(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    drip: number,
    alpha: number,
    seed: number,
    fineMist: boolean
  ): void {
    if (fineMist) {
      ctx.fillStyle = `rgba(135, 8, 16, ${(alpha * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // 1. Irregular multi-lobe coagulated arterial impact rim
    ctx.fillStyle = `rgba(68, 2, 8, ${(alpha * 0.88).toFixed(3)})`;
    ctx.beginPath();
    const lobes = 16;
    for (let k = 0; k <= lobes; k++) {
      const ang = (k / lobes) * Math.PI * 2;
      const lobeMod =
        1 +
        0.26 * Math.sin(ang * 3 + seed) +
        0.17 * Math.cos(ang * 5 - seed * 0.8) +
        0.1 * Math.sin(ang * 7 + seed * 1.7);
      const rad = r * lobeMod;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad * 0.93;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // 2. Wet translucent scarlet arterial center gradient
    const innerG = ctx.createRadialGradient(
      cx - r * 0.16,
      cy - r * 0.16,
      r * 0.06,
      cx,
      cy,
      r * 0.96
    );
    innerG.addColorStop(0, `rgba(212, 18, 30, ${(alpha * 0.84).toFixed(3)})`);
    innerG.addColorStop(0.65, `rgba(135, 7, 15, ${(alpha * 0.74).toFixed(3)})`);
    innerG.addColorStop(1, `rgba(74, 3, 8, ${(alpha * 0.32).toFixed(3)})`);
    ctx.fillStyle = innerG;
    ctx.fill();

    // 3. Viscous gravity rivulet creeping down the visor glass
    if (drip > 2.5) {
      const topW = Math.max(1.8, r * 0.32);
      const botW = Math.max(1.3, r * 0.16);
      const sway = Math.sin(seed * 1.7) * r * 0.18;
      ctx.fillStyle = `rgba(110, 5, 12, ${(alpha * 0.88).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(cx - topW, cy + r * 0.32);
      ctx.quadraticCurveTo(
        cx - botW + sway * 0.5,
        cy + drip * 0.56,
        cx - botW + sway,
        cy + drip
      );
      ctx.arc(cx + sway, cy + drip, botW * 1.4, Math.PI, 0, true);
      ctx.quadraticCurveTo(
        cx + botW + sway * 0.5,
        cy + drip * 0.56,
        cx + topW,
        cy + r * 0.32
      );
      ctx.closePath();
      ctx.fill();

      // Pendant bead highlight
      ctx.fillStyle = `rgba(255, 155, 165, ${(alpha * 0.54).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(
        cx + sway - botW * 0.35,
        cy + drip + botW * 0.2,
        Math.max(1, botW * 0.48),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // 4. Radial impact spatter rays & satellite micro-droplets
    ctx.fillStyle = `rgba(125, 6, 14, ${(alpha * 0.8).toFixed(3)})`;
    for (let s = 0; s < 5; s++) {
      const sang = seed * 1.1 + s * 1.28;
      const dist = r * (1.3 + ((seed + s * 11) % 6) * 0.18);
      const sr = Math.max(1.1, r * (0.11 + (s % 2) * 0.06));
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(sang) * dist,
        cy + Math.sin(sang) * dist,
        sr * 1.4,
        sr * 0.85,
        sang,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // 5. Crisp wet glass specular crescent
    ctx.fillStyle = `rgba(255, 140, 150, ${(alpha * 0.5).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(
      cx - r * 0.28,
      cy - r * 0.28,
      Math.max(1.4, r * 0.25),
      Math.max(0.9, r * 0.12),
      -0.65,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // ===========================================================================
  // HIGH-DEFINITION SIGNALIS / DOOM 64 / DEAD SPACE STAGE RENDERER (720P SPACE)
  // ===========================================================================

  private renderStage(t: number): void {
    const ctx = this.stageCtx;
    const physW = this.stageCanvas.width;
    const physH = this.stageCanvas.height;
    ctx.clearRect(0, 0, physW, physH);

    const vw = this.virtualW;
    const vh = VIRTUAL_H;

    // Camera impact shake in 720p virtual coordinates
    let sx = 0;
    let sy = 0;
    if (t >= 6.22 && t < 6.52) {
      const m = (1 - (t - 6.22) / 0.3) * 18;
      sx = Math.sin(t * 78) * m;
      sy = Math.cos(t * 92) * m;
    } else if (t >= SLICE_IMPACT_SEC && t < 8.95) {
      const m = (1 - (t - SLICE_IMPACT_SEC) / (8.95 - SLICE_IMPACT_SEC)) * 32;
      sx = Math.sin(t * 88) * m;
      sy = Math.cos(t * 104) * m;
    } else if (t >= 9.1 && t < 9.65) {
      const m = (1 - (t - 9.1) / 0.55) * 14;
      sy = Math.abs(Math.sin(t * 42)) * m;
    } else if (t >= ACT3_END_SEC && t < 11.9) {
      const m = Math.sin(Math.min(1, (t - ACT3_END_SEC) / 1.4) * Math.PI) * 19;
      sx = Math.sin(t * 74) * m;
      sy = Math.cos(t * 86) * m;
    }

    ctx.save();
    ctx.scale(physW / vw, physH / vh);
    ctx.translate(sx, sy);

    if (t < ACT2_END_SEC) {
      this.renderActs1And2WideCathedralHD(ctx, vw, vh, t);
    } else if (t < ACT3_END_SEC) {
      this.renderAct3CloseUpBisectionHD(ctx, vw, vh, t);
    } else {
      this.renderAct4BattleRoarHD(ctx, vw, vh, t);
    }

    this.drawSparksHD(ctx);
    this.drawGoreJetsHD(ctx);

    ctx.restore();
  }

  /**
   * ACTS 1 & 2 (0.0s – 6.5s) WIDE CATHEDRAL COMPOSITE:
   * Overlaid onto the live 2.5D raycasted Level 4 Obsidian Cathedral.
   */
  private renderActs1And2WideCathedralHD(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    const cx = w * 0.5;
    const isAct2 = t >= ACT1_END_SEC;
    const strobe = isAct2 ? this.computeStrobeIntensity(t) : 0;

    // 1. Atmospheric Chiaroscuro Lighting Veil over 3D Raycasted Cathedral
    if (!isAct2) {
      // Volumetric extraction threshold floodlight cone illuminating Mateo
      const cone = ctx.createRadialGradient(cx, 390, 28, cx, 420, 480);
      cone.addColorStop(0, 'rgba(215, 245, 235, 0.2)');
      cone.addColorStop(0.45, 'rgba(72, 210, 195, 0.08)');
      cone.addColorStop(1, 'rgba(3, 4, 8, 0.36)');
      ctx.fillStyle = cone;
      ctx.fillRect(-40, -40, w + 80, h + 80);
    } else {
      // Sudden icy blackout at 3.50s + oppressive DOOM 64 / Signalis red emergency strobe
      const darkAlpha = t < 3.92 ? 0.84 : 0.76 - strobe * 0.24;
      ctx.fillStyle = `rgba(2, 2, 6, ${darkAlpha.toFixed(3)})`;
      ctx.fillRect(-40, -40, w + 80, h + 80);

      if (strobe > 0.02) {
        const sCone = ctx.createRadialGradient(cx, 95, 20, cx, 320, 620);
        sCone.addColorStop(0, `rgba(255, 24, 46, ${(strobe * 0.46).toFixed(3)})`);
        sCone.addColorStop(0.55, `rgba(145, 6, 22, ${(strobe * 0.26).toFixed(3)})`);
        sCone.addColorStop(1, 'rgba(10, 0, 4, 0)');
        ctx.fillStyle = sCone;
        ctx.fillRect(-40, -40, w + 80, h + 80);

        // Twin emergency strobe housings high on cathedral pillars
        for (const side of [-1, 1] as const) {
          const bx = cx + side * 390;
          ctx.fillStyle = '#1d080d';
          ctx.fillRect(bx - 16, 108, 32, 14);
          const flare = ctx.createRadialGradient(bx, 115, 2, bx, 115, 58);
          flare.addColorStop(0, `rgba(255, 210, 215, ${(strobe * 0.95).toFixed(2)})`);
          flare.addColorStop(0.35, `rgba(255, 28, 52, ${(strobe * 0.65).toFixed(2)})`);
          flare.addColorStop(1, 'rgba(255, 20, 40, 0)');
          ctx.fillStyle = flare;
          ctx.beginPath();
          ctx.arc(bx, 115, 58, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Vertical pitch shift synced with 3D raycaster pitch
    let pitchShiftPx = 0;
    if (t >= 4.45) {
      const upFrac =
        t < 5.75
          ? this.easeInOutCubic((t - 4.45) / 1.3)
          : 1 - 0.52 * this.easeInOutCubic((t - 5.75) / 0.75);
      pitchShiftPx = upFrac * 86;
    }

    const floorBaseY = 582 + pitchShiftPx;

    // 2. Act 2 (4.52s–6.5s): Towering Grotesque Biomechanical Overlord Malakor descending behind Mateo
    if (t >= 4.52) {
      const descendRaw = Math.min(1, (t - 4.52) / 1.72);
      const descendEased =
        descendRaw < 0.86
          ? descendRaw * 0.88
          : 0.757 + this.easeInCubic((descendRaw - 0.86) / 0.14) * 0.243;
      const malakorFeetY = -90 + descendEased * (floorBaseY - 18 + 90);

      this.drawSteamParticlesHD(ctx, t);
      this.drawMalakorWideDescentHD(ctx, cx, malakorFeetY, t, strobe, descendRaw >= 0.98);
      this.drawBladeEnergyDripsHD(ctx);
    }

    // 3. Realistic Battle-Damaged Corporal Mateo Reyes in Foreground
    this.drawMateoFullBodyWideHD(ctx, cx, floorBaseY, t, isAct2, strobe);

    // 4. Heavy Armored Blast Door Jaws Retracting at 0.0s..0.64s
    if (t < 0.64) {
      const openFrac = this.easeOutCubic(t / 0.64);
      const jawW = (1 - openFrac) * (w * 0.53);
      if (jawW > 2) {
        this.drawRetractingBlastDoorJaws(ctx, w, h, jawW);
      }
    }
  }

  private drawRetractingBlastDoorJaws(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    jawW: number
  ): void {
    for (const isRight of [false, true]) {
      const x0 = isRight ? w - jawW : 0;
      const edgeX = isRight ? x0 : jawW;
      const dir = isRight ? 1 : -1;

      const doorGrad = ctx.createLinearGradient(edgeX - dir * 160, 0, edgeX, 0);
      doorGrad.addColorStop(0, '#0e1217');
      doorGrad.addColorStop(0.75, '#1d2530');
      doorGrad.addColorStop(1, '#313d4d');
      ctx.fillStyle = doorGrad;
      ctx.fillRect(x0, -10, jawW, h + 20);

      // Hazard warning bevel strip along inner blast seal edge
      ctx.fillStyle = '#c98a24';
      ctx.fillRect(isRight ? edgeX : edgeX - 10, -10, 10, h + 20);
      ctx.fillStyle = '#14171c';
      for (let hy = -10; hy < h + 20; hy += 36) {
        ctx.beginPath();
        ctx.moveTo(isRight ? edgeX : edgeX - 10, hy);
        ctx.lineTo(isRight ? edgeX + 10 : edgeX, hy + 14);
        ctx.lineTo(isRight ? edgeX + 10 : edgeX, hy + 26);
        ctx.lineTo(isRight ? edgeX : edgeX - 10, hy + 12);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  /**
   * Draws Overlord Malakor's massive biomechanical silhouette descending in Act 2:
   * Asymmetric horns, exposed metallic ribs over incandescent furnace core, abyssal glowing eyes,
   * dorsal steam spires, and serrated Hell-Blade dripping crimson energy.
   */
  private drawMalakorWideDescentHD(
    ctx: CanvasRenderingContext2D,
    cx: number,
    feetY: number,
    t: number,
    strobe: number,
    landed: boolean
  ): void {
    const topY = feetY - 505;
    const rimAlpha = 0.25 + strobe * 0.68;

    // Abyssal void aura swallowing background light behind Mateo
    const aura = ctx.createRadialGradient(cx, topY + 235, 35, cx, topY + 255, 330);
    aura.addColorStop(0, 'rgba(5, 1, 9, 0.96)');
    aura.addColorStop(0.62, 'rgba(14, 3, 14, 0.64)');
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(cx - 350, topY - 110, 700, 660);

    // Massive digitigrade biomechanical legs & piston greaves
    ctx.fillStyle = '#08050c';
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 42, feetY - 195);
      ctx.lineTo(cx + side * 118, feetY - 185);
      ctx.lineTo(cx + side * 134, feetY - 95);
      ctx.lineTo(cx + side * 108, feetY);
      ctx.lineTo(cx + side * 44, feetY);
      ctx.lineTo(cx + side * 56, feetY - 95);
      ctx.closePath();
      ctx.fill();
    }

    // V-tapered colossal hunched biomechanical torso & dorsal exhaust spires
    const torsoGrad = ctx.createLinearGradient(cx, topY + 75, cx, topY + 340);
    torsoGrad.addColorStop(0, '#130b1c');
    torsoGrad.addColorStop(0.5, '#09050e');
    torsoGrad.addColorStop(1, '#050308');
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 195, topY + 108);
    ctx.quadraticCurveTo(cx, topY + 62, cx + 195, topY + 108);
    ctx.lineTo(cx + 158, topY + 245);
    ctx.lineTo(cx + 98, topY + 335);
    ctx.lineTo(cx - 98, topY + 335);
    ctx.lineTo(cx - 158, topY + 245);
    ctx.closePath();
    ctx.fill();

    // Jagged asymmetric dorsal shoulder chimneys / spines
    ctx.fillStyle = '#0c0712';
    const spires: readonly [number, number, number, number][] = [
      [-182, 110, -214, 24],
      [-146, 95, -162, 34],
      [148, 95, 172, 18],
      [184, 112, 224, 42]
    ];
    for (const [x0, y0, xTip, yTip] of spires) {
      ctx.beginPath();
      ctx.moveTo(cx + x0 - 16, topY + y0);
      ctx.lineTo(cx + xTip, topY + yTip);
      ctx.lineTo(cx + x0 + 16, topY + y0 + 8);
      ctx.closePath();
      ctx.fill();
    }

    // Strobe crimson rim highlight on biomechanical shoulder plates
    ctx.strokeStyle = `rgba(235, 32, 62, ${rimAlpha.toFixed(2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 196, topY + 112);
    ctx.quadraticCurveTo(cx - 130, topY + 82, cx - 72, topY + 92);
    ctx.moveTo(cx + 72, topY + 92);
    ctx.quadraticCurveTo(cx + 130, topY + 82, cx + 196, topY + 112);
    ctx.stroke();

    // Exposed Metallic Ribs arching over incandescent abyssal furnace core
    const corePulse = t >= 4.95 ? Math.min(1, (t - 4.95) / 0.7) * (0.78 + 0.22 * Math.sin(t * 14)) : 0;
    if (corePulse > 0.04) {
      const furnace = ctx.createRadialGradient(cx, topY + 198, 8, cx, topY + 198, 92);
      furnace.addColorStop(0, `rgba(255, 215, 155, ${(0.9 * corePulse).toFixed(2)})`);
      furnace.addColorStop(0.35, `rgba(255, 38, 56, ${(0.75 * corePulse).toFixed(2)})`);
      furnace.addColorStop(1, 'rgba(90, 6, 18, 0)');
      ctx.fillStyle = furnace;
      ctx.beginPath();
      ctx.ellipse(cx, topY + 198, 85, 96, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Curved tarnished-chrome metallic ribs
    for (let r = 0; r < 5; r++) {
      const ry = topY + 148 + r * 24;
      const rw = 88 - r * 7;
      for (const side of [-1, 1] as const) {
        ctx.strokeStyle = '#241c2c';
        ctx.lineWidth = 7.5;
        ctx.beginPath();
        ctx.moveTo(cx + side * 12, ry + 5);
        ctx.quadraticCurveTo(cx + side * (rw * 0.65), ry - 7, cx + side * rw, ry + 8);
        ctx.stroke();

        // Metallic specular edge catching red furnace & strobe
        ctx.strokeStyle = `rgba(255, 110, 120, ${(0.28 + strobe * 0.45).toFixed(2)})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(cx + side * 14, ry + 3);
        ctx.quadraticCurveTo(cx + side * (rw * 0.65), ry - 9, cx + side * rw, ry + 6);
        ctx.stroke();
      }
    }

    // Abyssal Skull & Grotesque ASYMMETRIC Horns
    ctx.fillStyle = '#0a0610';
    ctx.beginPath();
    ctx.moveTo(cx - 56, topY + 42);
    ctx.lineTo(cx + 56, topY + 42);
    ctx.lineTo(cx + 46, topY + 128);
    ctx.lineTo(cx, topY + 144);
    ctx.lineTo(cx - 46, topY + 128);
    ctx.closePath();
    ctx.fill();

    // Left Horn: Colossal sweeping curved obsidian great-horn
    ctx.fillStyle = '#0b0711';
    ctx.beginPath();
    ctx.moveTo(cx - 46, topY + 58);
    ctx.bezierCurveTo(cx - 128, topY + 44, cx - 182, topY - 12, cx - 164, topY - 82);
    ctx.bezierCurveTo(cx - 152, topY - 26, cx - 106, topY + 18, cx - 38, topY + 38);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 48, 72, ${rimAlpha.toFixed(2)})`;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Right Horn: Grotesque asymmetric fractured horn + wicked secondary inward iron spur
    ctx.fillStyle = '#0b0711';
    ctx.beginPath();
    ctx.moveTo(cx + 44, topY + 56);
    ctx.bezierCurveTo(cx + 116, topY + 52, cx + 168, topY + 18, cx + 194, topY - 26);
    ctx.lineTo(cx + 174, topY - 34);
    ctx.bezierCurveTo(cx + 142, topY + 4, cx + 102, topY + 24, cx + 38, topY + 38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Secondary right horn jagged spur
    ctx.beginPath();
    ctx.moveTo(cx + 106, topY + 34);
    ctx.lineTo(cx + 124, topY - 46);
    ctx.lineTo(cx + 88, topY + 28);
    ctx.closePath();
    ctx.fill();

    // Incandescent Abyssal Eyes piercing the darkness
    const eyePower = Math.min(1, Math.max(0, (t - 4.72) / 0.55));
    if (eyePower > 0.03) {
      this.drawAbyssalGlowingEyes(ctx, cx, topY + 86, 1.0, eyePower);
    }

    // Massive Clawed Arms & Serrated Biomechanical Hell-Blade at Right Side
    ctx.fillStyle = '#09050e';
    ctx.beginPath();
    ctx.moveTo(cx - 188, topY + 122);
    ctx.lineTo(cx - 228, topY + 245);
    ctx.lineTo(cx - 208, topY + 345);
    ctx.lineTo(cx - 172, topY + 335);
    ctx.lineTo(cx - 154, topY + 165);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx + 188, topY + 122);
    ctx.lineTo(cx + 226, topY + 242);
    ctx.lineTo(cx + 204, topY + 332);
    ctx.lineTo(cx + 168, topY + 324);
    ctx.lineTo(cx + 154, topY + 165);
    ctx.closePath();
    ctx.fill();

    // Serrated Hell-Blade glowing & dripping crimson energy in right hand
    this.drawSerratedHellBladeHD(
      ctx,
      cx + 194,
      topY + 250,
      0.14,
      0.78,
      0.55 + strobe * 0.45,
      false,
      t
    );

    // Tectonic landing shockwave dust ring at 6.22s
    if (landed) {
      const lt = Math.min(1, (t - 6.22) / 0.3);
      const radX = 140 + lt * 240;
      const shockGrad = ctx.createRadialGradient(cx, feetY, 20, cx, feetY, radX);
      shockGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      shockGrad.addColorStop(0.75, `rgba(215, 165, 165, ${(0.38 * (1 - lt)).toFixed(2)})`);
      shockGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = shockGrad;
      ctx.beginPath();
      ctx.ellipse(cx, feetY - 4, radX, 18 + lt * 14, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawAbyssalGlowingEyes(
    ctx: CanvasRenderingContext2D,
    cx: number,
    ey: number,
    scale: number,
    intensity: number
  ): void {
    // Anamorphic Signalis / DOOM 64 crimson horizontal dread flare
    const flareGrad = ctx.createLinearGradient(cx - 110 * scale, ey, cx + 110 * scale, ey);
    flareGrad.addColorStop(0, 'rgba(255, 16, 40, 0)');
    flareGrad.addColorStop(0.5, `rgba(255, 28, 54, ${(0.45 * intensity).toFixed(2)})`);
    flareGrad.addColorStop(1, 'rgba(255, 16, 40, 0)');
    ctx.fillStyle = flareGrad;
    ctx.fillRect(cx - 110 * scale, ey - 5 * scale, 220 * scale, 10 * scale);

    for (const side of [-1, 1] as const) {
      const ex = cx + side * 24 * scale;
      const halo = ctx.createRadialGradient(ex, ey, 1, ex, ey, 24 * scale);
      halo.addColorStop(0, `rgba(255, 245, 200, ${intensity.toFixed(2)})`);
      halo.addColorStop(0.28, `rgba(255, 42, 62, ${(0.92 * intensity).toFixed(2)})`);
      halo.addColorStop(1, 'rgba(180, 0, 22, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(ex, ey, 24 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Jagged incandescent primary eye slit
      ctx.fillStyle = '#fff5d6';
      ctx.beginPath();
      ctx.moveTo(ex - side * 10 * scale, ey + 2 * scale);
      ctx.quadraticCurveTo(ex, ey - 5 * scale, ex + side * 11 * scale, ey - 2 * scale);
      ctx.quadraticCurveTo(ex + side * 2 * scale, ey + 4 * scale, ex - side * 10 * scale, ey + 2 * scale);
      ctx.closePath();
      ctx.fill();

      // Upper auxiliary abyssal slit eye
      const ax = cx + side * 36 * scale;
      const ay = ey - 13 * scale;
      ctx.fillStyle = `rgba(255, 68, 88, ${(0.9 * intensity).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(ax, ay, 6 * scale, 2.2 * scale, side * -0.28, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Draws Overlord Malakor's colossal Serrated Biomechanical Hell-Blade dripping crimson energy.
   */
  private drawSerratedHellBladeHD(
    ctx: CanvasRenderingContext2D,
    pivX: number,
    pivY: number,
    angleRad: number,
    scale: number,
    runeGlow: number,
    bloodDrenched: boolean,
    t: number
  ): void {
    ctx.save();
    ctx.translate(pivX, pivY);
    ctx.rotate(angleRad);
    ctx.scale(scale, scale);

    // Biomechanical bone-iron hilt & spine
    const bladeGrad = ctx.createLinearGradient(-28, 0, 36, 0);
    bladeGrad.addColorStop(0, '#3a1222');
    bladeGrad.addColorStop(0.45, '#1e1726');
    bladeGrad.addColorStop(1, '#0c0812');
    ctx.fillStyle = bladeGrad;

    ctx.beginPath();
    ctx.moveTo(-12, -18);
    ctx.lineTo(22, -18);
    ctx.lineTo(30, 215);
    ctx.lineTo(-8, 258); // Brutal hooked cleaver point
    ctx.lineTo(-26, 224);
    ctx.lineTo(-20, 8);
    ctx.closePath();
    ctx.fill();

    // Incandescent crimson plasma aura along serrated cutting edge (x < 0 side)
    if (runeGlow > 0.05) {
      const aura = ctx.createLinearGradient(-52, 120, 12, 120);
      aura.addColorStop(0, 'rgba(255, 16, 40, 0)');
      aura.addColorStop(0.58, `rgba(255, 28, 56, ${(0.48 * runeGlow).toFixed(2)})`);
      aura.addColorStop(0.85, `rgba(255, 220, 180, ${(0.72 * runeGlow).toFixed(2)})`);
      aura.addColorStop(1, 'rgba(255, 28, 56, 0)');
      ctx.fillStyle = aura;
      ctx.fillRect(-52, 0, 64, 262);
    }

    // 7 Wicked Hooked Serrated Teeth along cutting edge
    for (let k = 0; k < 7; k++) {
      const ty = 18 + k * 31;
      ctx.fillStyle = runeGlow > 0.6 ? '#ffd8b8' : '#ff2e4c';
      ctx.beginPath();
      ctx.moveTo(-19, ty);
      ctx.lineTo(-36, ty + 14);
      ctx.lineTo(-20, ty + 25);
      ctx.closePath();
      ctx.fill();

      // Viscous crimson energy / arterial blood hanging off each tooth
      const pulseLen = 8 + Math.sin(t * 9 + k * 1.7) * 5 + (bloodDrenched ? 14 : 0);
      ctx.fillStyle = bloodDrenched ? '#a80814' : 'rgba(255, 38, 64, 0.88)';
      ctx.beginPath();
      ctx.moveTo(-35, ty + 13);
      ctx.lineTo(-31, ty + 14);
      ctx.lineTo(-33, ty + 14 + pulseLen);
      ctx.closePath();
      ctx.fill();
    }

    // Glowing arterial rune channel carved down the blade flat
    ctx.strokeStyle =
      runeGlow > 0.65 ? 'rgba(255, 225, 175, 0.92)' : 'rgba(255, 48, 72, 0.78)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(4, 16);
    ctx.lineTo(7, 212);
    ctx.stroke();

    // Fresh arterial gore coating blade flat after Act 3 bisection
    if (bloodDrenched) {
      ctx.fillStyle = 'rgba(128, 6, 15, 0.84)';
      ctx.beginPath();
      ctx.moveTo(-24, 38);
      ctx.quadraticCurveTo(18, 86, 14, 198);
      ctx.lineTo(-26, 225);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Draws Corporal Mateo Reyes in realistic 7.5-head human proportions (~256px tall in 720p wide shot):
   * - 0.00s..0.38s: Dramatic 3/4 rear stance at extraction threshold, heavy exhausted breathing
   * - 0.38s..0.84s: Fluid torso & over-the-shoulder head turn toward player as blast doors open
   * - 0.84s..3.50s: Heroic 3/4 front stance, damaged/bloodied armor, reflective visor, beckoning arm
   * - 3.50s..4.52s: Sudden blackout freeze, defensive crouch, misting breath vapor in cold air
   * - 4.52s..6.50s: Recoiling in genuine terror, head tilted sharply upward, red strobe flashing off visor
   */
  private drawMateoFullBodyWideHD(
    ctx: CanvasRenderingContext2D,
    cx: number,
    feetY: number,
    t: number,
    isAct2: boolean,
    strobe: number
  ): void {
    const breathFreq = isAct2 ? 10.5 : 5.4;
    const breathAmp = isAct2 ? 3.2 : 2.4;
    const breath = Math.sin(t * breathFreq) * breathAmp;
    const tremble = isAct2 && t >= 4.52 ? Math.sin(t * 54) * 2.2 : 0;
    const recoilCrouch = isAct2 && t >= 4.52 ? Math.min(10, (t - 4.52) * 14) : 0;

    const mx = cx + tremble;
    const hipY = feetY - 122 + recoilCrouch + breath * 0.35;
    const shoulderY = hipY - 78 + breath * 0.65;

    // Ground contact shadow
    const shd = ctx.createRadialGradient(mx, feetY, 6, mx, feetY, 62);
    shd.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    shd.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shd;
    ctx.beginPath();
    ctx.ellipse(mx, feetY, 60, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Lighting palette (Act 1 cyan-amber threshold light vs Act 2 blackout + red strobe)
    const dark = isAct2 && strobe < 0.2;
    const armorBase = dark ? '#111820' : '#22313f';
    const armorHi = isAct2
      ? strobe > 0.25
        ? '#73192b'
        : '#1c2834'
      : '#3b5368';
    const armorDark = '#0b1016';
    const suitCol = dark ? '#0c1015' : '#161e26';

    // --- 1. ANATOMICAL LEGS, ARTICULATED KNEE GUARDS & HEAVY COMBAT BOOTS ---
    for (const side of [-1, 1] as const) {
      const stanceX = mx + side * 22;
      const kneeX = mx + side * 25;
      const kneeY = feetY - 62 + recoilCrouch * 0.5;
      const footX = mx + side * 27;

      // Thigh ballistic undersuit + thigh armor plate
      ctx.strokeStyle = suitCol;
      ctx.lineWidth = 22;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(stanceX, hipY + 6);
      ctx.lineTo(kneeX, kneeY);
      ctx.stroke();

      ctx.strokeStyle = side === 1 ? armorHi : armorBase;
      ctx.lineWidth = 17;
      ctx.beginPath();
      ctx.moveTo(stanceX, hipY + 12);
      ctx.lineTo(kneeX - side * 1, kneeY - 8);
      ctx.stroke();

      // Shin greave
      ctx.strokeStyle = armorBase;
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.moveTo(kneeX, kneeY);
      ctx.lineTo(footX, feetY - 14);
      ctx.stroke();

      // Beveled knee guard
      ctx.fillStyle = armorDark;
      ctx.beginPath();
      ctx.moveTo(kneeX - 10, kneeY - 9);
      ctx.lineTo(kneeX + 10, kneeY - 9);
      ctx.lineTo(kneeX + 8, kneeY + 9);
      ctx.lineTo(kneeX - 8, kneeY + 9);
      ctx.closePath();
      ctx.fill();

      // Heavy treaded combat boot
      ctx.fillStyle = '#0c0f13';
      ctx.beginPath();
      ctx.moveTo(footX - 11, feetY - 18);
      ctx.lineTo(footX + 11, feetY - 18);
      ctx.lineTo(footX + 14 + side * 4, feetY);
      ctx.lineTo(footX - 12, feetY);
      ctx.closePath();
      ctx.fill();
    }

    // --- POSE 0 (0.00s..0.38s): DRAMATIC 3/4 REAR STANCE TURNING TOWARD PLAYER ---
    if (t < 0.38) {
      // Ribbed waist & tactical belt from behind
      ctx.fillStyle = suitCol;
      ctx.fillRect(mx - 24, shoulderY + 42, 48, 38);

      // Armored dorsal carapace & VHF Tactical Field Radio Backpack
      ctx.fillStyle = armorBase;
      ctx.beginPath();
      ctx.moveTo(mx - 40, shoulderY + 4);
      ctx.lineTo(mx + 40, shoulderY + 4);
      ctx.lineTo(mx + 30, shoulderY + 56);
      ctx.lineTo(mx - 30, shoulderY + 56);
      ctx.closePath();
      ctx.fill();

      // Dorsal radio pack + glowing status LED + swaying whip antenna
      ctx.fillStyle = '#151d24';
      ctx.fillRect(mx - 20, shoulderY + 10, 40, 38);
      ctx.strokeStyle = '#384c5c';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(mx - 20, shoulderY + 10, 40, 38);
      ctx.fillStyle = '#4ef2c2';
      ctx.beginPath();
      ctx.arc(mx + 12, shoulderY + 18, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#607585';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mx + 15, shoulderY + 10);
      ctx.quadraticCurveTo(mx + 20, shoulderY - 22, mx + 24, shoulderY - 46);
      ctx.stroke();

      // Braced arms from behind
      ctx.strokeStyle = armorBase;
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(mx - 38, shoulderY + 10);
      ctx.lineTo(mx - 46, shoulderY + 44);
      ctx.lineTo(mx - 30, shoulderY + 62);
      ctx.moveTo(mx + 38, shoulderY + 10);
      ctx.lineTo(mx + 48, shoulderY + 38);
      ctx.stroke();

      // Rear-3/4 of combat helmet beginning to turn right toward player
      const headTurn = t / 0.38;
      const hx = mx + headTurn * 4;
      const hy = shoulderY - 22;
      ctx.fillStyle = armorBase;
      ctx.beginPath();
      ctx.arc(hx, hy, 22, 0, Math.PI * 2);
      ctx.fill();
      // Glint of reflective visor edge appearing as he turns his head!
      ctx.fillStyle = 'rgba(110, 245, 215, 0.55)';
      ctx.beginPath();
      ctx.moveTo(hx + 12, hy - 8);
      ctx.quadraticCurveTo(hx + 24, hy, hx + 14, hy + 10);
      ctx.closePath();
      ctx.fill();
      return;
    }

    // Smooth torso turn factor (0.38s..0.82s: sweeps from 3/4 profile to full dramatic front)
    const turnP = this.easeOutCubic(Math.min(1, (t - 0.38) / 0.44));
    const turnSkew = (1 - turnP) * 9;

    // --- 2. RIBBED DEAD SPACE UNDERSUIT ABDOMEN & TACTICAL BELT ---
    ctx.fillStyle = suitCol;
    ctx.beginPath();
    ctx.moveTo(mx - 25 + turnSkew * 0.3, shoulderY + 42);
    ctx.lineTo(mx + 25 + turnSkew * 0.3, shoulderY + 42);
    ctx.lineTo(mx + 28, hipY + 8);
    ctx.lineTo(mx - 28, hipY + 8);
    ctx.closePath();
    ctx.fill();

    // Ribbed abdomen segments
    ctx.strokeStyle = '#070a0e';
    ctx.lineWidth = 2;
    for (let ry = shoulderY + 50; ry < hipY; ry += 7) {
      ctx.beginPath();
      ctx.moveTo(mx - 22, ry);
      ctx.lineTo(mx + 22, ry);
      ctx.stroke();
    }

    // Tactical utility belt, ammo pouches & buckle
    ctx.fillStyle = '#12161b';
    ctx.fillRect(mx - 30, hipY - 4, 60, 11);
    ctx.fillStyle = dark ? '#735422' : '#d99b38';
    ctx.fillRect(mx - 6 + turnSkew * 0.4, hipY - 3, 12, 8);

    // --- 3. DAMAGED & BLOODIED SEGMENTED CHEST CUIRASS & PAULDRONS ---
    const chestGrad = ctx.createLinearGradient(mx - 38, shoulderY, mx + 40, shoulderY + 52);
    chestGrad.addColorStop(0, armorBase);
    chestGrad.addColorStop(0.55, armorHi);
    chestGrad.addColorStop(1, armorDark);
    ctx.fillStyle = chestGrad;

    ctx.beginPath();
    ctx.moveTo(mx - 38 + turnSkew * 0.4, shoulderY + 2);
    ctx.lineTo(mx + 38 + turnSkew * 0.2, shoulderY + 2);
    ctx.lineTo(mx + 31 + turnSkew * 0.3, shoulderY + 48);
    ctx.lineTo(mx, shoulderY + 53);
    ctx.lineTo(mx - 31 + turnSkew * 0.3, shoulderY + 48);
    ctx.closePath();
    ctx.fill();

    // Beveled pectoral plate seams & metallic rim highlight
    ctx.strokeStyle =
      isAct2 && strobe > 0.25
        ? `rgba(255, 72, 96, ${(0.45 + strobe * 0.5).toFixed(2)})`
        : 'rgba(145, 198, 222, 0.38)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(mx - 34 + turnSkew * 0.3, shoulderY + 5);
    ctx.lineTo(mx + 34 + turnSkew * 0.2, shoulderY + 5);
    ctx.moveTo(mx + turnSkew * 0.3, shoulderY + 6);
    ctx.lineTo(mx + turnSkew * 0.3, shoulderY + 51);
    ctx.stroke();

    // Battle damage: diagonal claw gouges & visceral bloodstain on Mateo's chest/ribs!
    ctx.fillStyle = 'rgba(112, 8, 16, 0.85)';
    ctx.beginPath();
    ctx.ellipse(mx + 13 + turnSkew * 0.3, shoulderY + 31, 14, 10, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(175, 200, 215, 0.5)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(mx + 4, shoulderY + 20);
    ctx.lineTo(mx + 22, shoulderY + 38);
    ctx.moveTo(mx + 9, shoulderY + 18);
    ctx.lineTo(mx + 25, shoulderY + 34);
    ctx.stroke();

    // Chest VHF PTT beacon LED
    ctx.fillStyle = isAct2 ? '#ff2a46' : '#4ef2c2';
    ctx.beginPath();
    ctx.arc(mx - 14 + turnSkew * 0.3, shoulderY + 18, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Whip antenna rising behind right shoulder
    ctx.strokeStyle = '#566b7a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(mx + 22, shoulderY + 2);
    ctx.lineTo(mx + 30, shoulderY - 46);
    ctx.stroke();

    // --- 4. ARTICULATED ARMS (ACT 1 HOPEFUL BECKONING vs ACT 2 DEFENSIVE DREAD) ---
    // Left Arm: pressing ear comms pod in Act 1; raised defensively in Act 2 terror
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (!isAct2) {
      ctx.strokeStyle = armorBase;
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(mx - 38 + turnSkew * 0.3, shoulderY + 8);
      ctx.lineTo(mx - 54, shoulderY - 2);
      ctx.lineTo(mx - 28, shoulderY - 20);
      ctx.stroke();
    } else {
      const dreadLift = t >= 4.52 ? 16 : 0;
      ctx.strokeStyle = armorBase;
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(mx - 38, shoulderY + 8);
      ctx.lineTo(mx - 50, shoulderY + 34 - dreadLift * 0.6);
      ctx.lineTo(mx - 34, shoulderY + 46 - dreadLift * 1.4);
      ctx.stroke();
    }

    // Right Arm: Dramatic overhead wave/beckon in Act 1; tense recoil in Act 2
    if (!isAct2) {
      const wave = Math.sin(t * 10.5) * 11 * turnP;
      ctx.strokeStyle = armorHi;
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(mx + 38, shoulderY + 8);
      ctx.lineTo(mx + 56, shoulderY - 18);
      ctx.lineTo(mx + 52 + wave, shoulderY - 54);
      ctx.stroke();

      // Gloved beckoning hand
      ctx.fillStyle = '#1b242c';
      ctx.beginPath();
      ctx.arc(mx + 52 + wave, shoulderY - 58, 7.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const dreadLift = t >= 4.52 ? 18 : 0;
      ctx.strokeStyle = armorHi;
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(mx + 38, shoulderY + 8);
      ctx.lineTo(mx + 52, shoulderY + 32 - dreadLift * 0.6);
      ctx.lineTo(mx + 36, shoulderY + 44 - dreadLift * 1.35);
      ctx.stroke();
    }

    // Sculpted Shoulder Pauldrons with Corporal Gold Stripes
    for (const side of [-1, 1] as const) {
      const px = mx + side * 40 + turnSkew * 0.2;
      ctx.fillStyle = side === 1 ? armorHi : armorBase;
      ctx.beginPath();
      ctx.ellipse(px, shoulderY + 6, 14, 11, side * 0.35, 0, Math.PI * 2);
      ctx.fill();
      if (side === -1) {
        ctx.fillStyle = dark ? '#735422' : '#dfa03b';
        ctx.fillRect(px - 7, shoulderY + 3, 10, 2.5);
        ctx.fillRect(px - 7, shoulderY + 7, 10, 2.5);
      }
    }

    // --- 5. TACTICAL HELMET, REFLECTIVE VISOR & EXPRESSIVE FACE ---
    const lookingUp = isAct2 && t >= 4.52;
    const headX = mx + turnSkew * 0.55;
    const headY = shoulderY - 22 - (lookingUp ? 4 : 0);

    this.drawMateoHelmetedHeadHD(ctx, headX, headY, 0.44, {
      isAct2,
      lookingUp,
      strobe,
      bladeGlow: 0,
      talking: !isAct2 && t >= 0.62 && t < 3.42 && Math.sin(t * 26) > -0.25,
      screaming: false,
      crackedDead: false,
      t
    });

    // Agitated cold breath condensation vapor venting from helmet respirator
    const breathExhale = Math.sin(t * breathFreq + 1.1);
    if (breathExhale > 0.25) {
      const mistA = (breathExhale - 0.25) * (isAct2 ? 0.42 : 0.2);
      const mistGrad = ctx.createRadialGradient(
        headX + 14,
        headY + 12,
        2,
        headX + 28,
        headY + 6,
        24
      );
      mistGrad.addColorStop(0, `rgba(210, 240, 255, ${mistA.toFixed(3)})`);
      mistGrad.addColorStop(1, 'rgba(210, 240, 255, 0)');
      ctx.fillStyle = mistGrad;
      ctx.beginPath();
      ctx.ellipse(headX + 24, headY + 9, 22, 11, -0.25, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Reusable High-Detail Mateo Helmet + Reflective Visor + Realistic Human Face Painter
   * (Scales cleanly from Wide Shot 0.44x up to Act 3 Close-Up 1.0x!).
   */
  private drawMateoHelmetedHeadHD(
    ctx: CanvasRenderingContext2D,
    hx: number,
    hy: number,
    scale: number,
    opts: {
      isAct2: boolean;
      lookingUp: boolean;
      strobe: number;
      bladeGlow: number;
      talking: boolean;
      screaming: boolean;
      crackedDead: boolean;
      t: number;
    }
  ): void {
    const {
      isAct2,
      lookingUp,
      strobe,
      bladeGlow,
      talking,
      screaming,
      crackedDead,
      t
    } = opts;

    ctx.save();
    ctx.translate(hx, hy);
    ctx.scale(scale, scale);
    if (lookingUp) {
      ctx.rotate(-0.16);
    }

    const redLight = Math.min(1, strobe * 0.9 + bladeGlow * 1.1);
    const dark = isAct2 && redLight < 0.2;

    // Armored neck seal
    ctx.fillStyle = '#10161d';
    ctx.fillRect(-17, 34, 34, 22);

    // Helmet rear shell
    ctx.fillStyle = '#0a0e13';
    ctx.beginPath();
    ctx.arc(0, -4, 48, 0, Math.PI * 2);
    ctx.fill();

    // Realistic Human Face inside helmet
    const faceGrad = ctx.createRadialGradient(-3, 2, 6, 0, 6, 44);
    if (crackedDead) {
      faceGrad.addColorStop(0, '#a88b82');
      faceGrad.addColorStop(0.65, '#735a55');
      faceGrad.addColorStop(1, '#2b1e1e');
    } else if (dark) {
      faceGrad.addColorStop(0, '#6e5a54');
      faceGrad.addColorStop(0.65, '#473634');
      faceGrad.addColorStop(1, '#1d1416');
    } else {
      faceGrad.addColorStop(0, isAct2 ? '#c9a492' : '#d69d78');
      faceGrad.addColorStop(0.65, isAct2 ? '#946e5f' : '#a16848');
      faceGrad.addColorStop(1, '#3d2219');
    }
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.moveTo(-34, -22);
    ctx.bezierCurveTo(-36, 4, -32, 24, -20, 36);
    ctx.quadraticCurveTo(0, 48, 20, 36);
    ctx.bezierCurveTo(32, 24, 36, 4, 34, -22);
    ctx.closePath();
    ctx.fill();

    // Jaw stubble shadow
    ctx.fillStyle = 'rgba(28, 17, 14, 0.42)';
    ctx.beginPath();
    ctx.moveTo(-29, 14);
    ctx.quadraticCurveTo(0, 26, 29, 14);
    ctx.quadraticCurveTo(22, 40, 0, 44);
    ctx.quadraticCurveTo(-22, 40, -29, 14);
    ctx.closePath();
    ctx.fill();

    // Crimson Hell-Blade / Strobe rim-light on right side of face
    if (redLight > 0.12) {
      const rRim = ctx.createLinearGradient(4, 0, 35, 0);
      rRim.addColorStop(0, 'rgba(255, 28, 52, 0)');
      rRim.addColorStop(1, `rgba(255, 72, 92, ${(0.65 * redLight).toFixed(2)})`);
      ctx.fillStyle = rRim;
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(34, -22);
      ctx.bezierCurveTo(36, 10, 28, 36, 0, 44);
      ctx.closePath();
      ctx.fill();
    }

    // Realistic Almond Eyes (never square blocks!)
    const wideTerror = isAct2 || screaming;
    const eyeY = lookingUp ? -7 : -3;
    for (const side of [-1, 1] as const) {
      const ex = side * 15;
      // Orbital socket shadow
      ctx.fillStyle = 'rgba(28, 12, 10, 0.56)';
      ctx.beginPath();
      ctx.ellipse(ex, eyeY + 1, 11.5, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      const openTop = crackedDead ? 2.2 : wideTerror ? 5.8 : 4.0;
      const openBot = crackedDead ? 2.0 : wideTerror ? 4.8 : 3.4;

      // Almond sclera
      ctx.fillStyle = crackedDead ? '#b8b0a8' : '#e8e0d5';
      ctx.beginPath();
      ctx.moveTo(ex - 8.8, eyeY + 0.5);
      ctx.quadraticCurveTo(ex, eyeY - openTop, ex + 8.8, eyeY + 0.2);
      ctx.quadraticCurveTo(ex, eyeY + openBot, ex - 8.8, eyeY + 0.5);
      ctx.closePath();
      ctx.fill();

      // Iris & Pupil
      const pyOff = lookingUp ? -2.2 : 0;
      const pxOff = bladeGlow > 0.4 && !crackedDead ? 2.0 : 0;
      ctx.fillStyle = '#3d2517';
      ctx.beginPath();
      ctx.arc(ex + pxOff, eyeY + pyOff, crackedDead ? 2.8 : 3.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#07090c';
      ctx.beginPath();
      ctx.arc(ex + pxOff, eyeY + pyOff, wideTerror ? 1.45 : 1.9, 0, Math.PI * 2);
      ctx.fill();

      if (!crackedDead) {
        ctx.fillStyle = redLight > 0.3 ? '#ff9ea8' : '#d8fff4';
        ctx.beginPath();
        ctx.arc(ex + pxOff - 1.1, eyeY + pyOff - 1.1, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      // Eyelid contour
      ctx.strokeStyle = '#1a0e0b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(ex - 9, eyeY + 0.6);
      ctx.quadraticCurveTo(ex, eyeY - openTop, ex + 9, eyeY + 0.2);
      ctx.stroke();

      // Anguished knitted eyebrows in terror
      ctx.fillStyle = '#1a110e';
      ctx.beginPath();
      if (wideTerror) {
        ctx.moveTo(ex - side * 9, eyeY - 10.5);
        ctx.quadraticCurveTo(ex, eyeY - 8.5, ex + side * 9.5, eyeY - 5.5);
        ctx.lineTo(ex + side * 9.5, eyeY - 3.5);
        ctx.quadraticCurveTo(ex, eyeY - 6.2, ex - side * 9, eyeY - 7.8);
      } else {
        ctx.moveTo(ex - 9, eyeY - 6.5);
        ctx.quadraticCurveTo(ex, eyeY - 8.5, ex + 9, eyeY - 6.2);
        ctx.lineTo(ex + 9, eyeY - 4.2);
        ctx.lineTo(ex - 9, eyeY - 4.4);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Nose shadow
    ctx.fillStyle = 'rgba(42, 18, 14, 0.42)';
    ctx.beginPath();
    ctx.moveTo(-2, -2);
    ctx.lineTo(-5, 13);
    ctx.quadraticCurveTo(0, 17, 5, 13);
    ctx.closePath();
    ctx.fill();

    // Mouth (Talking, Screaming in Terror, or Bleeding after Cut)
    const my = 25;
    if (screaming) {
      ctx.fillStyle = '#1c0508';
      ctx.beginPath();
      ctx.ellipse(0, my + 2, 12, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e5dcd0';
      ctx.fillRect(-8, my - 5, 16, 2.5);
      ctx.fillStyle = '#8c1d28';
      ctx.beginPath();
      ctx.ellipse(0, my + 6, 7, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (crackedDead) {
      ctx.fillStyle = '#260508';
      ctx.beginPath();
      ctx.ellipse(0, my + 1, 9, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Arterial blood coughing down chin
      ctx.fillStyle = '#a80915';
      ctx.beginPath();
      ctx.moveTo(-3, my + 3);
      ctx.lineTo(5, my + 3);
      ctx.lineTo(3, my + 21);
      ctx.lineTo(-1, my + 19);
      ctx.closePath();
      ctx.fill();
    } else if (talking || (isAct2 && lookingUp)) {
      ctx.fillStyle = '#1f070a';
      ctx.beginPath();
      ctx.ellipse(0, my + 1, 9.5, lookingUp ? 5.2 : 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e6ddd2';
      ctx.fillRect(-6.5, my - 2.5, 13, 2);
    } else {
      ctx.strokeStyle = '#4f2820';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-9, my);
      ctx.quadraticCurveTo(0, my + 1.8, 9, my - 0.5);
      ctx.stroke();
    }

    // Sweat droplets in terror
    if (isAct2 && !crackedDead) {
      ctx.fillStyle = 'rgba(175, 245, 255, 0.85)';
      ctx.beginPath();
      ctx.ellipse(22, 2 + ((t * 14) % 10), 1.8, 3.2, 0, 0, Math.PI * 2);
      ctx.ellipse(-23, 8 + ((t * 11) % 9), 1.6, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Helmet Jaw Guards & Boom Mic
    ctx.fillStyle = dark ? '#131b24' : '#233240';
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(side * 44, -18);
      ctx.lineTo(side * 33, -14);
      ctx.lineTo(side * 30, 22);
      ctx.lineTo(side * 22, 36);
      ctx.lineTo(side * 34, 38);
      ctx.lineTo(side * 45, 18);
      ctx.closePath();
      ctx.fill();
    }

    // Boom microphone across left jaw
    ctx.strokeStyle = '#1e2730';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-38, 16);
    ctx.quadraticCurveTo(-24, 30, -9, 29);
    ctx.stroke();

    // --- CURVED BALLISTIC REFLECTIVE VISOR SHIELD ---
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-38, -22);
    ctx.lineTo(38, -22);
    ctx.bezierCurveTo(40, 2, 36, 18, 28, 24);
    ctx.quadraticCurveTo(14, 28, 5, 20);
    ctx.quadraticCurveTo(0, 16, -5, 20);
    ctx.quadraticCurveTo(-14, 28, -28, 24);
    ctx.bezierCurveTo(-36, 18, -40, 2, -38, -22);
    ctx.closePath();

    const visorGlass = ctx.createLinearGradient(-38, -22, 38, 26);
    if (crackedDead) {
      visorGlass.addColorStop(0, 'rgba(30, 12, 18, 0.34)');
      visorGlass.addColorStop(1, 'rgba(95, 8, 16, 0.42)');
    } else if (redLight > 0.22) {
      visorGlass.addColorStop(0, `rgba(255, 36, 62, ${(0.22 * redLight).toFixed(2)})`);
      visorGlass.addColorStop(0.5, 'rgba(16, 8, 16, 0.12)');
      visorGlass.addColorStop(1, `rgba(255, 86, 104, ${(0.34 * redLight).toFixed(2)})`);
    } else {
      visorGlass.addColorStop(0, 'rgba(78, 242, 198, 0.15)');
      visorGlass.addColorStop(0.5, 'rgba(10, 24, 30, 0.08)');
      visorGlass.addColorStop(1, 'rgba(90, 220, 245, 0.18)');
    }
    ctx.fillStyle = visorGlass;
    ctx.fill();

    ctx.clip();

    // Specular curved visor glass glare bands
    ctx.fillStyle =
      redLight > 0.22
        ? `rgba(255, 145, 158, ${(0.2 + redLight * 0.34).toFixed(2)})`
        : 'rgba(210, 255, 246, 0.26)';
    ctx.beginPath();
    ctx.moveTo(-32, -24);
    ctx.lineTo(-14, -24);
    ctx.lineTo(-28, 26);
    ctx.lineTo(-42, 26);
    ctx.closePath();
    ctx.fill();

    // Reflection of emergency red strobe / Malakor's fiery eyes & Hell-Blade on Mateo's visor!
    if (redLight > 0.2 && !crackedDead) {
      const refl = ctx.createRadialGradient(18, -2, 2, 18, -2, 26);
      refl.addColorStop(0, `rgba(255, 235, 210, ${(0.62 * redLight).toFixed(2)})`);
      refl.addColorStop(0.45, `rgba(255, 36, 62, ${(0.44 * redLight).toFixed(2)})`);
      refl.addColorStop(1, 'rgba(255, 20, 44, 0)');
      ctx.fillStyle = refl;
      ctx.fillRect(-10, -24, 52, 52);
    }

    // Shattered spiderweb cracks & blood splatter inside cracked visor after Act 3 slice!
    if (crackedDead) {
      ctx.strokeStyle = 'rgba(235, 242, 248, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-16, -4);
      ctx.lineTo(-34, -16);
      ctx.moveTo(-16, -4);
      ctx.lineTo(-28, 18);
      ctx.moveTo(-16, -4);
      ctx.lineTo(4, -18);
      ctx.moveTo(-16, -4);
      ctx.lineTo(12, 12);
      ctx.stroke();

      ctx.fillStyle = 'rgba(135, 8, 16, 0.68)';
      ctx.beginPath();
      ctx.arc(16, 10, 13, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore(); // end visor clip

    // Visor outer frame rim
    ctx.strokeStyle =
      redLight > 0.25 ? 'rgba(255, 92, 112, 0.65)' : 'rgba(120, 232, 214, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-38, -22);
    ctx.lineTo(38, -22);
    ctx.bezierCurveTo(40, 2, 36, 18, 28, 24);
    ctx.quadraticCurveTo(14, 28, 5, 20);
    ctx.quadraticCurveTo(0, 16, -5, 20);
    ctx.quadraticCurveTo(-14, 28, -28, 24);
    ctx.bezierCurveTo(-36, 18, -40, 2, -38, -22);
    ctx.stroke();

    // Heavy Armored Combat Helmet Crown Dome
    const domeGrad = ctx.createLinearGradient(-44, -54, 44, -14);
    domeGrad.addColorStop(0, dark ? '#111820' : '#1c2834');
    domeGrad.addColorStop(0.5, dark ? '#1d2a38' : '#354b5e');
    domeGrad.addColorStop(1, redLight > 0.25 ? '#5e1626' : '#121a22');
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.moveTo(-45, -16);
    ctx.bezierCurveTo(-46, -44, -24, -56, 0, -56);
    ctx.bezierCurveTo(24, -56, 46, -44, 45, -16);
    ctx.quadraticCurveTo(0, -26, -45, -16);
    ctx.closePath();
    ctx.fill();

    // Gold Corporal stripe & battle gouge on helmet brow
    ctx.fillStyle = dark ? '#755522' : '#dfa03b';
    ctx.fillRect(-7, -42, 14, 4.5);

    ctx.restore();
  }

  // ===========================================================================
  // ACT 3 (6.50s – 10.50s) — "EL CORTE EN DOS" (SIGNALIS / DEAD SPACE HORROR)
  // ===========================================================================

  private renderAct3CloseUpBisectionHD(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    const cx = w * 0.5;
    const strobe3 = this.computeAct3StrobeIntensity(t);

    // 7.86s .. 8.08s: HIGH-CONTRAST SLOW-MOTION CRIMSON IMPACT FLASH!
    if (t >= SLICE_IMPACT_SEC && t < 8.08) {
      this.renderSlowMoImpactFlashFrame(ctx, w, h, t);
      return;
    }

    // 1. Gothic-Industrial Obsidian Cathedral Close-Up Backdrop with Red Strobe Chiaroscuro
    this.drawCloseUpCathedralBackdropHD(ctx, w, h, t, strobe3);

    // 2. Steam/Smoke Plumes Behind & Around Malakor
    this.drawSteamParticlesHD(ctx, t);

    // Determine exact choreography phase
    const isPreSlice = t < SLICE_IMPACT_SEC;
    const bladeState: 'low' | 'raising' | 'apex' | 'cleaved' =
      t < 7.18 ? 'low' : t < 7.56 ? 'raising' : t < SLICE_IMPACT_SEC ? 'apex' : 'cleaved';
    const clawReleasing = t >= 8.95;

    // 3. Overlord Malakor Towering in Close-Up Behind Mateo
    this.drawMalakorCloseUpTorsoHD(ctx, cx, t, strobe3, bladeState, clawReleasing, !isPreSlice);
    this.drawBladeEnergyDripsHD(ctx);

    // 4. Mateo Reyes: Engulfed by Shadow & Hoisted (6.50..7.86s) OR Cleanly Bisected (8.08..10.50s)
    if (isPreSlice) {
      this.drawMateoCloseUpEngulfedHD(ctx, cx, t, strobe3);
    } else {
      this.drawMateoCloseUpBisectedHD(ctx, cx, t, strobe3);
    }

    // 5. Lingering Diagonal/Horizontal Incandescent Crimson Slash Arc (8.08s .. 8.72s)
    if (t >= 8.08 && t < 8.72) {
      const trailA = 1 - (t - 8.08) / 0.64;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 36, 64, ${(trailA * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, 22 * trailA);
      ctx.beginPath();
      ctx.moveTo(cx + 390, 295);
      ctx.quadraticCurveTo(cx, 382, cx - 410, 448);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 240, 220, ${(trailA * 0.92).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, 6 * trailA);
      ctx.beginPath();
      ctx.moveTo(cx + 370, 300);
      ctx.quadraticCurveTo(cx, 382, cx - 390, 444);
      ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * Stark Signalis / DOOM 64 Slow-Motion Crimson Impact Frames (7.86s .. 8.08s).
   */
  private renderSlowMoImpactFlashFrame(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    const cx = w * 0.5;
    const sub = (t - SLICE_IMPACT_SEC) / (8.08 - SLICE_IMPACT_SEC);
    const invertFrame = sub < 0.28;

    // Blinding white-rose negative flash -> deep arterial crimson void
    if (invertFrame) {
      ctx.fillStyle = '#fff2f4';
      ctx.fillRect(-50, -50, w + 100, h + 100);
    } else {
      const bg = ctx.createRadialGradient(cx, 380, 40, cx, 380, w * 0.65);
      bg.addColorStop(0, '#9e0818');
      bg.addColorStop(0.55, '#4a020a');
      bg.addColorStop(1, '#120003');
      ctx.fillStyle = bg;
      ctx.fillRect(-50, -50, w + 100, h + 100);
    }

    const silCol = invertFrame ? '#120104' : '#050103';

    // Razor high-contrast silhouette of Malakor & Asymmetric Horns
    ctx.fillStyle = silCol;
    ctx.beginPath();
    ctx.moveTo(cx - 260, 720);
    ctx.lineTo(cx - 280, 120);
    ctx.lineTo(cx - 95, 58);
    ctx.lineTo(cx + 95, 58);
    ctx.lineTo(cx + 280, 120);
    ctx.lineTo(cx + 260, 720);
    ctx.closePath();
    ctx.fill();

    // Asymmetric horn silhouettes
    ctx.beginPath();
    ctx.moveTo(cx - 75, 78);
    ctx.quadraticCurveTo(cx - 230, 35, cx - 250, -40);
    ctx.quadraticCurveTo(cx - 175, 22, cx - 55, 55);
    ctx.moveTo(cx + 75, 78);
    ctx.quadraticCurveTo(cx + 215, 65, cx + 275, -10);
    ctx.quadraticCurveTo(cx + 180, 42, cx + 55, 55);
    ctx.fill();

    // Mateo's silhouette already sheared horizontally/diagonally at the waist!
    ctx.fillStyle = invertFrame ? '#290208' : '#000000';
    ctx.beginPath();
    ctx.arc(cx - 6, 238, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - 66, 276, 124, 96);
    ctx.fillRect(cx - 54, 396, 116, 190);

    // Searing Diagonal-Horizontal (~16 deg) Hell-Blade Cleave Beam across the entire screen!
    ctx.save();
    ctx.strokeStyle = invertFrame ? '#ff0a26' : '#ffffff';
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.moveTo(w + 40, 248);
    ctx.lineTo(-40, 496);
    ctx.stroke();

    ctx.strokeStyle = invertFrame ? '#450008' : '#ff2442';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(w + 40, 236);
    ctx.lineTo(-40, 510);
    ctx.stroke();
    ctx.restore();
  }

  private drawCloseUpCathedralBackdropHD(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number,
    strobe: number
  ): void {
    const cx = w * 0.5;
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, strobe > 0.4 ? '#1f050b' : '#06030a');
    bg.addColorStop(0.58, strobe > 0.4 ? '#2b0711' : '#120611');
    bg.addColorStop(1, '#070408');
    ctx.fillStyle = bg;
    ctx.fillRect(-40, -40, w + 80, h + 80);

    // Gothic-industrial fluted obsidian pillars catching red strobe rim light
    for (const pxOff of [-490, -355, 340, 475]) {
      ctx.fillStyle = '#0c0912';
      ctx.fillRect(cx + pxOff, -20, 56, 625);
      ctx.fillStyle = `rgba(220, 28, 54, ${(0.14 + strobe * 0.48).toFixed(2)})`;
      ctx.fillRect(cx + pxOff + (pxOff < 0 ? 50 : 0), -20, 6, 625);
    }

    // Pulsing crimson breach rift & red emergency strobe radial wash
    const riftAlpha = 0.2 + 0.08 * Math.sin(t * 6.5) + strobe * 0.34;
    const rift = ctx.createRadialGradient(cx, 285, 24, cx, 300, 440);
    rift.addColorStop(0, `rgba(215, 18, 44, ${riftAlpha.toFixed(3)})`);
    rift.addColorStop(0.6, `rgba(74, 6, 24, ${(riftAlpha * 0.55).toFixed(3)})`);
    rift.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rift;
    ctx.fillRect(-40, -40, w + 80, h + 80);

    // Carved obsidian cathedral floor tiles (y >= 596)
    const floorGrad = ctx.createLinearGradient(0, 596, 0, h + 30);
    floorGrad.addColorStop(0, '#16101d');
    floorGrad.addColorStop(1, '#08050b');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(-40, 596, w + 80, h - 560);

    ctx.fillStyle = `rgba(215, 42, 68, ${(0.22 + strobe * 0.35).toFixed(2)})`;
    ctx.fillRect(-40, 596, w + 80, 3);
  }

  /**
   * Draws Overlord Malakor's grotesque biomechanical upper body in close-up (Acts 3 & 4).
   */
  private drawMalakorCloseUpTorsoHD(
    ctx: CanvasRenderingContext2D,
    cx: number,
    t: number,
    strobe: number,
    bladeState: 'low' | 'raising' | 'apex' | 'cleaved',
    clawOpen: boolean,
    bloodied: boolean
  ): void {
    const rimA = 0.32 + strobe * 0.65;

    // Massive biomechanical carapace & shoulder pauldrons
    const bodyG = ctx.createLinearGradient(cx, 45, cx, 596);
    bodyG.addColorStop(0, '#191024');
    bodyG.addColorStop(0.5, '#0d0814');
    bodyG.addColorStop(1, '#06030a');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.moveTo(cx - 295, 118);
    ctx.quadraticCurveTo(cx, 44, cx + 295, 118);
    ctx.lineTo(cx + 235, 596);
    ctx.lineTo(cx - 235, 596);
    ctx.closePath();
    ctx.fill();

    // Jagged dorsal spires & strobe crimson rim
    ctx.fillStyle = '#0f0917';
    for (const [sx0, sy0, tipX, tipY] of [
      [-265, 115, -305, 8],
      [-205, 92, -228, 22],
      [205, 92, 238, 12],
      [265, 115, 316, 26]
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(cx + sx0 - 22, sy0);
      ctx.lineTo(cx + tipX, tipY);
      ctx.lineTo(cx + sx0 + 22, sy0 + 12);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = `rgba(245, 42, 72, ${rimA.toFixed(2)})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx - 295, 120);
    ctx.quadraticCurveTo(cx - 180, 76, cx - 95, 84);
    ctx.moveTo(cx + 95, 84);
    ctx.quadraticCurveTo(cx + 180, 76, cx + 295, 120);
    ctx.stroke();

    // Incandescent biomechanical chest furnace & pulsing visceral cables
    const furnacePulse = 0.8 + 0.2 * Math.sin(t * 16);
    const coreG = ctx.createRadialGradient(cx, 255, 14, cx, 255, 155);
    coreG.addColorStop(0, `rgba(255, 225, 170, ${(0.95 * furnacePulse).toFixed(2)})`);
    coreG.addColorStop(0.35, `rgba(235, 24, 48, ${(0.85 * furnacePulse).toFixed(2)})`);
    coreG.addColorStop(0.75, 'rgba(78, 6, 18, 0.55)');
    coreG.addColorStop(1, 'rgba(20, 2, 8, 0)');
    ctx.fillStyle = coreG;
    ctx.fillRect(cx - 165, 120, 330, 280);

    // 5 Pairs of Exposed Curved Tarnished-Chrome Metallic Ribs
    for (let r = 0; r < 5; r++) {
      const ry = 176 + r * 38;
      const rw = 152 - r * 11;
      for (const side of [-1, 1] as const) {
        // Dark iron rib underside
        ctx.strokeStyle = '#181220';
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx + side * 22, ry + 8);
        ctx.quadraticCurveTo(cx + side * (rw * 0.62), ry - 14, cx + side * rw, ry + 12);
        ctx.stroke();

        // Tarnished chrome top highlight & crimson furnace reflection
        ctx.strokeStyle = '#6c5a6e';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(cx + side * 24, ry + 4);
        ctx.quadraticCurveTo(cx + side * (rw * 0.62), ry - 18, cx + side * rw, ry + 8);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 88, 104, ${(0.5 + strobe * 0.45).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx + side * 24, ry + 11);
        ctx.quadraticCurveTo(cx + side * (rw * 0.62), ry - 10, cx + side * rw, ry + 14);
        ctx.stroke();
      }
    }

    // Central biomechanical sternum spine
    ctx.fillStyle = '#1a1222';
    ctx.fillRect(cx - 16, 156, 32, 195);

    // Abyssal Horned Skull Crown & Asymmetric Horns looming at top of frame
    ctx.fillStyle = '#0e0816';
    ctx.beginPath();
    ctx.moveTo(cx - 84, 14);
    ctx.lineTo(cx + 84, 14);
    ctx.lineTo(cx + 72, 142);
    ctx.lineTo(cx, 166);
    ctx.lineTo(cx - 72, 142);
    ctx.closePath();
    ctx.fill();

    // Left Sweeping Obsidian Great-Horn with glowing crimson magma fissures
    ctx.fillStyle = '#0d0814';
    ctx.beginPath();
    ctx.moveTo(cx - 74, 48);
    ctx.bezierCurveTo(cx - 195, 34, cx - 275, -18, cx - 256, -88);
    ctx.bezierCurveTo(cx - 228, -22, cx - 164, 12, cx - 64, 22);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ff2e4c';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Right Asymmetric Battle-Broken Horn + Grafted Iron Barb
    ctx.fillStyle = '#0d0814';
    ctx.beginPath();
    ctx.moveTo(cx + 74, 46);
    ctx.bezierCurveTo(cx + 184, 44, cx + 258, 12, cx + 302, -32);
    ctx.lineTo(cx + 275, -46);
    ctx.bezierCurveTo(cx + 215, 2, cx + 154, 18, cx + 64, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + 162, 26);
    ctx.lineTo(cx + 194, -68);
    ctx.lineTo(cx + 136, 20);
    ctx.closePath();
    ctx.fill();

    // Snarling Fanged Maw & 4 Incandescent Abyssal Eyes
    ctx.fillStyle = '#1f040a';
    ctx.beginPath();
    ctx.moveTo(cx - 46, 114);
    ctx.quadraticCurveTo(cx, 102, cx + 46, 114);
    ctx.quadraticCurveTo(cx, 148, cx - 46, 114);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#dfd0c0';
    for (let fx = -36; fx <= 36; fx += 14) {
      ctx.beginPath();
      ctx.moveTo(cx + fx - 4, 112);
      ctx.lineTo(cx + fx, 126);
      ctx.lineTo(cx + fx + 4, 112);
      ctx.closePath();
      ctx.fill();
    }

    this.drawAbyssalGlowingEyes(ctx, cx, 78, 1.55, 1.0);

    // Left Taloned Arm (clamping Mateo, then releasing drenched in arterial blood)
    if (!clawOpen) {
      ctx.strokeStyle = '#160e20';
      ctx.lineWidth = 56;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 260, 185);
      ctx.lineTo(cx - 155, 265);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#160e20';
      ctx.lineWidth = 52;
      ctx.beginPath();
      ctx.moveTo(cx - 260, 185);
      ctx.lineTo(cx - 315, 288);
      ctx.stroke();

      // Blood-dripping open iron talons
      for (let c = 0; c < 4; c++) {
        const tx = cx - 342 + c * 21;
        ctx.fillStyle = '#120b1a';
        ctx.beginPath();
        ctx.moveTo(tx, 296);
        ctx.lineTo(tx + 12, 296);
        ctx.lineTo(tx + 4, 348);
        ctx.closePath();
        ctx.fill();
        if (bloodied) {
          ctx.fillStyle = '#b80a16';
          ctx.beginPath();
          ctx.moveTo(tx + 1, 318);
          ctx.lineTo(tx + 10, 318);
          ctx.lineTo(tx + 4, 354);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Right Biomechanical Arm & Serrated Hell-Blade Choreography
    if (bladeState === 'low') {
      ctx.strokeStyle = '#191024';
      ctx.lineWidth = 54;
      ctx.beginPath();
      ctx.moveTo(cx + 255, 180);
      ctx.lineTo(cx + 275, 310);
      ctx.stroke();
      this.drawSerratedHellBladeHD(ctx, cx + 266, 280, 0.1, 1.15, 0.45, false, t);
    } else if (bladeState === 'raising') {
      const p = this.easeInOutCubic(Math.min(1, (t - 7.18) / 0.38));
      const pivX = cx + 266 - p * 46;
      const pivY = 280 - p * 185;
      const ang = 0.1 - p * 2.45;
      ctx.strokeStyle = '#191024';
      ctx.lineWidth = 54;
      ctx.beginPath();
      ctx.moveTo(cx + 255, 180);
      ctx.lineTo(pivX, pivY);
      ctx.stroke();
      this.drawSerratedHellBladeHD(ctx, pivX, pivY, ang, 1.22, 0.45 + p * 0.55, false, t);
    } else if (bladeState === 'apex') {
      const quiver = Math.sin(t * 62) * 4;
      const pivX = cx + 216 + quiver;
      const pivY = 92;
      ctx.strokeStyle = '#191024';
      ctx.lineWidth = 56;
      ctx.beginPath();
      ctx.moveTo(cx + 255, 180);
      ctx.lineTo(pivX, pivY);
      ctx.stroke();
      this.drawSerratedHellBladeHD(ctx, pivX, pivY, -2.42, 1.28, 1.0, false, t);
    } else {
      // 'cleaved': Swept diagonally/horizontally across to the left, dripping crimson gore & energy!
      ctx.strokeStyle = '#191024';
      ctx.lineWidth = 52;
      ctx.beginPath();
      ctx.moveTo(cx + 235, 195);
      ctx.lineTo(cx - 115, 330);
      ctx.stroke();
      this.drawSerratedHellBladeHD(ctx, cx - 115, 330, 1.38, 1.24, 0.88, true, t);
    }
  }

  /**
   * Act 3 Pre-Slice Close-Up (6.50s .. 7.86s):
   * Malakor's colossal shadow sweeps over Mateo as giant biomechanical talons crush his chestplate
   * and hoist him helplessly while the igniting Hell-Blade reflects in his terrified visor!
   */
  private drawMateoCloseUpEngulfedHD(
    ctx: CanvasRenderingContext2D,
    cx: number,
    t: number,
    strobe: number
  ): void {
    const dt3 = t - ACT2_END_SEC;
    const liftPx = Math.min(54, this.easeOutCubic(Math.min(1, dt3 / 0.42)) * 54);
    const struggleX = Math.sin(t * 48) * 3.5;
    const mx = cx + struggleX;
    const shoulderY = 338 - liftPx;
    const hipY = shoulderY + 132;
    const bladeGlow = t >= 7.15 ? Math.min(1, (t - 7.15) / 0.55) : 0.15;

    // Legs kicking helplessly off the floor
    const kick = Math.sin(t * 25) * 14;
    for (const side of [-1, 1] as const) {
      const lx = mx + side * 34;
      const ky = hipY + 88 + side * kick;
      ctx.strokeStyle = '#172028';
      ctx.lineWidth = 36;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lx, hipY);
      ctx.lineTo(lx + side * 5, ky);
      ctx.lineTo(lx + side * 2, ky + 78);
      ctx.stroke();
    }

    // Ribbed Dead Space undersuit waist & tactical belt (right where the cut will happen!)
    ctx.fillStyle = '#121920';
    ctx.fillRect(mx - 46, shoulderY + 78, 92, 58);
    ctx.strokeStyle = '#070a0e';
    ctx.lineWidth = 3;
    for (let ry = shoulderY + 88; ry < hipY - 4; ry += 11) {
      ctx.beginPath();
      ctx.moveTo(mx - 42, ry);
      ctx.lineTo(mx + 42, ry);
      ctx.stroke();
    }
    ctx.fillStyle = '#0e1217';
    ctx.fillRect(mx - 50, hipY - 8, 100, 18);
    ctx.fillStyle = '#d99b38';
    ctx.fillRect(mx - 10, hipY - 5, 20, 12);

    // Battle-damaged & bloodied UAC Chest Cuirass
    const chestG = ctx.createLinearGradient(mx - 68, shoulderY, mx + 72, shoulderY + 86);
    chestG.addColorStop(0, '#1d2b38');
    chestG.addColorStop(0.6, '#2f4457');
    chestG.addColorStop(1, bladeGlow > 0.35 ? '#7a172a' : '#121a22');
    ctx.fillStyle = chestG;
    ctx.beginPath();
    ctx.moveTo(mx - 68, shoulderY);
    ctx.lineTo(mx + 68, shoulderY);
    ctx.lineTo(mx + 54, shoulderY + 84);
    ctx.lineTo(mx, shoulderY + 92);
    ctx.lineTo(mx - 54, shoulderY + 84);
    ctx.closePath();
    ctx.fill();

    // Hot crimson Hell-Blade rim glare burning along Mateo's right armor & pauldron
    if (bladeGlow > 0.2) {
      ctx.strokeStyle = `rgba(255, 58, 82, ${(0.85 * bladeGlow).toFixed(2)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(mx + 68, shoulderY + 2);
      ctx.lineTo(mx + 54, shoulderY + 84);
      ctx.stroke();
    }

    // Colossal Shadow of Malakor sweeping across & engulfing Mateo (6.50s .. 7.10s)!
    const engulfProgress = this.easeOutCubic(Math.min(1, dt3 / 0.48));
    const shadowGrad = ctx.createLinearGradient(
      mx,
      shoulderY - 90,
      mx,
      hipY + 110
    );
    shadowGrad.addColorStop(0, `rgba(4, 1, 8, ${(0.38 * engulfProgress).toFixed(2)})`);
    shadowGrad.addColorStop(0.55, `rgba(3, 1, 6, ${(0.68 * engulfProgress).toFixed(2)})`);
    shadowGrad.addColorStop(1, `rgba(2, 0, 5, ${(0.86 * engulfProgress).toFixed(2)})`);
    ctx.fillStyle = shadowGrad;
    ctx.fillRect(mx - 90, shoulderY - 15, 180, 275);

    // Malakor's 4 Massive Biomechanical Iron Talons clamped tightly across Mateo's chestplate!
    for (let c = 0; c < 4; c++) {
      const ty = shoulderY + 12 + c * 22;
      ctx.fillStyle = '#0c0713';
      ctx.beginPath();
      ctx.moveTo(mx - 108, ty - 4);
      ctx.quadraticCurveTo(mx - 42, ty - 10, mx + 8, ty + 3);
      ctx.lineTo(mx - 6, ty + 14);
      ctx.quadraticCurveTo(mx - 48, ty + 8, mx - 108, ty + 12);
      ctx.closePath();
      ctx.fill();

      // Metallic crimson-strobe rim on talon + gouge dent into Mateo's armor
      ctx.strokeStyle = `rgba(225, 42, 68, ${(0.35 + strobe * 0.5).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Mateo's arms & gloved hands clawing desperately at Malakor's crushing talons
    ctx.strokeStyle = '#253747';
    ctx.lineWidth = 26;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mx - 66, shoulderY + 14);
    ctx.lineTo(mx - 94, shoulderY + 58);
    ctx.lineTo(mx - 44, shoulderY + 42);
    ctx.moveTo(mx + 66, shoulderY + 14);
    ctx.lineTo(mx + 84, shoulderY + 56);
    ctx.lineTo(mx + 18, shoulderY + 44);
    ctx.stroke();

    // Mateo's Close-Up Head, Reflective Visor & Raw Human Terror Inside!
    this.drawMateoHelmetedHeadHD(ctx, mx, shoulderY - 42, 0.96, {
      isAct2: true,
      lookingUp: false,
      strobe,
      bladeGlow,
      talking: false,
      screaming: true,
      crackedDead: false,
      t
    });
  }

  /**
   * Act 3 Post-Slice Slow-Mo Separation & Heavy Collapse (8.08s .. 10.50s):
   * Both halves separate cleanly along the ~16° diagonal slash plane with anatomical gore,
   * pressurized arterial ribbons, shattered helmet visor, heavy floor impacts, and glossy blood pool.
   */
  private drawMateoCloseUpBisectedHD(
    ctx: CanvasRenderingContext2D,
    cx: number,
    t: number,
    strobe: number
  ): void {
    let upX = cx - 8;
    let upY = 285;
    let upRot = -0.08;
    let lowX = cx + 8;
    let lowY = 415;
    let lowRot = 0.06;
    let onFloor = false;

    if (t < 8.52) {
      // 8.08s..8.52s: Slow-motion diagonal drift apart in mid-air!
      const p = (t - 8.08) / 0.44;
      upX = cx - 10 - p * 38;
      upY = 284 - p * 26;
      upRot = -0.08 - p * 0.24;
      lowX = cx + 10 + p * 30;
      lowY = 416 + p * 36;
      lowRot = 0.05 + p * 0.18;
    } else if (t < 9.02) {
      // 8.52s..9.02s: Time accelerates back -> mid-air recoil & gravity arc
      const p = (t - 8.52) / 0.5;
      upX = cx - 48 - p * 64;
      upY = 258 + p * p * 145;
      upRot = -0.32 - p * 0.55;
      lowX = cx + 40 + p * 44;
      lowY = 452 + p * p * 112;
      lowRot = 0.23 + p * 0.72;
    } else if (t < 9.46) {
      // 9.02s..9.46s: Heavy slam onto the wet obsidian cathedral floor
      const p = (t - 9.02) / 0.44;
      const e = this.easeOutCubic(p);
      upX = cx - 112 - e * 38;
      upY = Math.min(564, 403 + p * 195);
      upRot = -0.87 - e * 0.58;
      lowX = cx + 84 + e * 32;
      lowY = Math.min(572, 564 + p * 16);
      lowRot = 0.95 + e * 0.56;
    } else {
      onFloor = true;
      upX = cx - 150;
      upY = 564;
      upRot = -1.45;
      lowX = cx + 116;
      lowY = 572;
      lowRot = 1.51;
    }

    // Glossy expanding arterial blood pool across the obsidian floor (reflecting Malakor's crimson core!)
    if (t >= 8.48) {
      const poolP = Math.min(1, (t - 8.48) / 1.45);
      const poolRx = 110 + poolP * 265;
      const poolG = ctx.createRadialGradient(cx, 604, 18, cx, 606, poolRx);
      poolG.addColorStop(0, '#8f0713');
      poolG.addColorStop(0.55, '#4a0208');
      poolG.addColorStop(0.9, '#210004');
      poolG.addColorStop(1, 'rgba(18, 0, 4, 0)');
      ctx.fillStyle = poolG;
      ctx.beginPath();
      ctx.ellipse(cx, 606, poolRx, 12 + poolP * 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Specular crimson reflection shimmer on wet blood surface
      ctx.fillStyle = `rgba(255, 58, 78, ${(0.22 + strobe * 0.32).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(cx - 18, 604, poolRx * 0.36, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stretching pressurized arterial blood ribbons between separating halves (8.08s .. 8.95s)
    if (t < 8.95) {
      const ribA = 1 - Math.max(0, (t - 8.55) / 0.4);
      ctx.save();
      ctx.strokeStyle = `rgba(175, 8, 20, ${ribA.toFixed(2)})`;
      ctx.lineWidth = t < 8.5 ? 14 : 7;
      ctx.beginPath();
      ctx.moveTo(upX + 12, upY + 78);
      ctx.quadraticCurveTo(cx - 12, (upY + lowY) * 0.5 + 24, lowX - 14, lowY + 8);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 38, 56, ${ribA.toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(upX - 18, upY + 72);
      ctx.quadraticCurveTo(cx + 16, (upY + lowY) * 0.5 + 12, lowX + 12, lowY + 12);
      ctx.stroke();
      ctx.restore();
    }

    // --- 1. LOWER SEVERED HALF (Sheared Waist Cross-Section, Belt, Armored Thighs & Boots) ---
    ctx.save();
    ctx.translate(lowX, lowY);
    ctx.rotate(lowRot);

    // Anatomical severed waist cross-section
    ctx.fillStyle = '#4f0208';
    ctx.beginPath();
    ctx.ellipse(0, 0, 48, 16, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b80c1a';
    ctx.beginPath();
    ctx.ellipse(0, 0, 38, 11, -0.18, 0, Math.PI * 2);
    ctx.fill();
    // Severed lumbar spine bone cross-section
    ctx.fillStyle = '#ebe1d5';
    ctx.beginPath();
    ctx.ellipse(-2, 1, 8, 4.5, -0.18, 0, Math.PI * 2);
    ctx.fill();

    // Belt & Armored Legs
    ctx.fillStyle = '#0e1217';
    ctx.fillRect(-48, 10, 96, 18);
    ctx.fillStyle = '#c98e32';
    ctx.fillRect(-9, 13, 18, 12);

    for (const side of [-1, 1] as const) {
      ctx.strokeStyle = '#19232c';
      ctx.lineWidth = 32;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(side * 28, 28);
      ctx.lineTo(side * 32, 102);
      ctx.lineTo(side * 26, 168);
      ctx.stroke();

      ctx.fillStyle = '#0a0d11';
      ctx.fillRect(side * 26 - 18, 162, 36, 22);
    }
    ctx.restore();

    // --- 2. UPPER SEVERED HALF (Bloodied Chest Armor, Limp Arms & Shattered Visor Helmet) ---
    ctx.save();
    ctx.translate(upX, upY);
    ctx.rotate(upRot);

    // Outstretched limp arms
    ctx.strokeStyle = '#1f2e3b';
    ctx.lineWidth = 24;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-62, 12);
    ctx.lineTo(-112, 38);
    ctx.moveTo(62, 12);
    ctx.lineTo(108, 46);
    ctx.stroke();

    // Crushed UAC Chest Cuirass
    ctx.fillStyle = '#20303e';
    ctx.beginPath();
    ctx.moveTo(-64, -4);
    ctx.lineTo(64, -4);
    ctx.lineTo(50, 74);
    ctx.lineTo(-50, 82);
    ctx.closePath();
    ctx.fill();

    // Sheared diagonal torso cross-section wound at bottom of upper half
    ctx.fillStyle = '#57030a';
    ctx.beginPath();
    ctx.ellipse(0, 78, 50, 16, -0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cf1120';
    ctx.beginPath();
    ctx.ellipse(0, 78, 39, 11, -0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ede3d8';
    ctx.beginPath();
    ctx.ellipse(2, 78, 7.5, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Helmeted head with shattered visor & lifeless shock expression
    this.drawMateoHelmetedHeadHD(ctx, 0, -42, 0.92, {
      isAct2: true,
      lookingUp: false,
      strobe: onFloor ? strobe * 0.4 : strobe,
      bladeGlow: 0,
      talking: false,
      screaming: false,
      crackedDead: true,
      t
    });

    ctx.restore();
  }

  // ===========================================================================
  // ACT 4 (10.50s – 13.00s) — "FURIA Y COMBATE"
  // ===========================================================================

  private renderAct4BattleRoarHD(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    const cx = w * 0.5;
    const roarT = Math.min(1, (t - ACT3_END_SEC) / 1.35);

    this.drawCloseUpCathedralBackdropHD(ctx, w, h, t, 0.45);
    this.drawSteamParticlesHD(ctx, t);

    // Mateo's severed remains in the glossy foreground blood pool
    const poolG = ctx.createRadialGradient(cx, 606, 20, cx, 606, 360);
    poolG.addColorStop(0, '#780510');
    poolG.addColorStop(0.65, '#380106');
    poolG.addColorStop(1, 'rgba(15, 0, 4, 0)');
    ctx.fillStyle = poolG;
    ctx.beginPath();
    ctx.ellipse(cx, 606, 360, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Malakor lunging directly toward camera, roaring with glowing furnace jaws & bloodied Hell-Blade!
    const lungeScale = 1 + 0.12 * Math.sin(roarT * Math.PI);
    ctx.save();
    ctx.translate(cx, 310);
    ctx.scale(lungeScale, lungeScale);
    ctx.translate(-cx, -310);

    this.drawMalakorCloseUpTorsoHD(ctx, cx, t, 0.65, 'cleaved', true, true);

    // Wide roaring abyssal jaws blazing with furnace fire
    const mawG = ctx.createRadialGradient(cx, 126, 4, cx, 126, 42);
    mawG.addColorStop(0, '#fff2c2');
    mawG.addColorStop(0.45, '#ff384c');
    mawG.addColorStop(1, '#260309');
    ctx.fillStyle = mawG;
    ctx.beginPath();
    ctx.ellipse(cx, 126, 44, 26, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    this.drawBladeEnergyDripsHD(ctx);

    // Expanding acoustic Battle Roar distortion shockwave rings
    for (let ring = 0; ring < 3; ring++) {
      const rt = (t - ACT3_END_SEC) * 1.45 - ring * 0.24;
      if (rt > 0 && rt < 1) {
        const rad = 75 + rt * 580;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 58, 82, ${((1 - rt) * 0.54).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.5, (1 - rt) * 11);
        ctx.beginPath();
        ctx.arc(cx, 190, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // ===========================================================================
  // PARTICLE RENDERERS IN 720P VIRTUAL STAGE SPACE
  // ===========================================================================

  private drawSteamParticlesHD(ctx: CanvasRenderingContext2D, _t: number): void {
    for (let i = 0; i < this.steam.length; i++) {
      const st = this.steam[i];
      const p = st.life / st.maxLife;
      const alpha = Math.sin(p * Math.PI) * 0.28;
      if (alpha <= 0.01) continue;

      const g = ctx.createRadialGradient(st.x, st.y, 2, st.x, st.y, st.radius);
      const rCol = Math.round(65 + st.crimsonTint * 145);
      const gbCol = Math.round(58 - st.crimsonTint * 36);
      g.addColorStop(0, `rgba(${rCol}, ${gbCol}, ${gbCol + 12}, ${alpha.toFixed(3)})`);
      g.addColorStop(1, 'rgba(15, 8, 14, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawBladeEnergyDripsHD(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.bladeDrips.length; i++) {
      const d = this.bladeDrips[i];
      const alpha = 1 - d.life / d.maxLife;
      ctx.strokeStyle = `rgba(255, 42, 68, ${(alpha * 0.85).toFixed(2)})`;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(d.x, d.y - d.len);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();

      ctx.fillStyle = `rgba(255, 225, 195, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawSparksHD(ctx: CanvasRenderingContext2D): void {
    ctx.lineCap = 'round';
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      const alpha = 1 - s.life / s.maxLife;
      ctx.strokeStyle = s.hot
        ? `rgba(255, 246, 200, ${alpha.toFixed(2)})`
        : `rgba(255, 145, 48, ${alpha.toFixed(2)})`;
      ctx.lineWidth = s.hot ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.moveTo(s.px, s.py);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
  }

  private drawGoreJetsHD(ctx: CanvasRenderingContext2D): void {
    ctx.lineCap = 'round';
    for (let i = 0; i < this.goreJets.length; i++) {
      const g = this.goreJets[i];
      const persp = g.vz > 0 ? Math.min(3.4, 1 / Math.max(0.22, g.zDepth)) : 1.0;
      const r = g.size * persp;

      // Motion-blurred arterial stream streak
      ctx.strokeStyle = g.color;
      ctx.lineWidth = r;
      ctx.beginPath();
      ctx.moveTo(g.px, g.py);
      ctx.lineTo(g.x, g.y);
      ctx.stroke();

      if (g.brightCore) {
        ctx.fillStyle = 'rgba(255, 95, 108, 0.72)';
        ctx.beginPath();
        ctx.arc(g.x, g.y, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // ===========================================================================
  // 100% PROCEDURAL HORROR WEB AUDIO SYNTHESIS (ZERO EXTERNAL AUDIO FILES)
  // ===========================================================================

  private synthBlastDoorAndHopeOpen(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, brownNoiseBuf } = g;
    const t = ctx.currentTime;

    this.tone(ctx, out, 'sawtooth', 92, 48, t, 0.55, 0.24);
    if (brownNoiseBuf) {
      this.noise(ctx, out, brownNoiseBuf, t, 0.52, 620, 'lowpass', 0.28, 1.4, false);
    }
  }

  private synthMateoVoiceSyllable(pitchMult: number, panicked: boolean): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, whiteNoiseBuf } = g;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = panicked ? 'sawtooth' : 'triangle';
    const baseF = (panicked ? 245 : 168) * pitchMult;
    osc.frequency.setValueAtTime(baseF, t);
    osc.frequency.linearRampToValueAtTime(
      baseF * (panicked ? 1.25 : 0.92),
      t + (panicked ? 0.22 : 0.055)
    );

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(panicked ? 1320 : 1080, t);
    formant.Q.value = 3.2;

    const env = ctx.createGain();
    const dur = panicked ? 0.24 : 0.06;
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(panicked ? 0.22 : 0.095, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(formant);
    formant.connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.01);

    if (panicked && whiteNoiseBuf) {
      this.noise(ctx, out, whiteNoiseBuf, t + 0.16, 0.1, 1650, 'bandpass', 0.18, 2.2, true);
    }
  }

  private synthPowerBlackoutSlam(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, whiteNoiseBuf, brownNoiseBuf } = g;
    const t = ctx.currentTime;

    this.tone(ctx, out, 'square', 420, 95, t, 0.09, 0.36);
    this.tone(ctx, out, 'sine', 135, 22, t + 0.02, 0.68, 0.52);
    this.tone(ctx, out, 'triangle', 680, 62, t + 0.03, 0.58, 0.18);
    if (whiteNoiseBuf) {
      this.noise(ctx, out, whiteNoiseBuf, t, 0.08, 2600, 'highpass', 0.3, 1.5, true);
    }
    if (brownNoiseBuf) {
      this.noise(ctx, out, brownNoiseBuf, t, 0.32, 340, 'lowpass', 0.38, 1.1, true);
    }
  }

  private synthElectricArcSparks(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g || !g.whiteNoiseBuf) return;
    const { ctx, out, whiteNoiseBuf } = g;
    const t = ctx.currentTime;

    for (let i = 0; i < 4; i++) {
      const dt = i * 0.055;
      this.noise(ctx, out, whiteNoiseBuf, t + dt, 0.045, 3400, 'bandpass', 0.22, 3.2, true);
      this.tone(ctx, out, 'sawtooth', 1900 + i * 240, 720, t + dt, 0.035, 0.09);
    }
  }

  private synthEmergencyStrobeKlaxon(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc.frequency.setValueAtTime(370, t);
    osc.frequency.linearRampToValueAtTime(495, t + 0.13);
    osc.frequency.linearRampToValueAtTime(350, t + 0.24);
    osc2.frequency.setValueAtTime(374, t);
    osc2.frequency.linearRampToValueAtTime(501, t + 0.13);

    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(760, t);
    lp.Q.value = 2.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(0.14, t + 0.025);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.25);

    osc.connect(lp);
    osc2.connect(lp);
    lp.connect(env);
    env.connect(out);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + 0.26);
    osc2.stop(t + 0.26);
  }

  private synthAbyssalCeilingRoar(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, brownNoiseBuf, hardDriveCurve } = g;
    const t = ctx.currentTime;

    const freqs = [46, 65.1, 92.5, 110];
    const shaper = ctx.createWaveShaper();
    shaper.curve = hardDriveCurve;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(190, t);
    lp.frequency.linearRampToValueAtTime(860, t + 0.42);
    lp.frequency.exponentialRampToValueAtTime(150, t + 1.55);
    lp.Q.value = 3.8;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(0.44, t + 0.24);
    env.gain.exponentialRampToValueAtTime(0.001, t + 1.6);

    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 1.14, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, t + 1.55);
      osc.connect(shaper);
      osc.start(t);
      osc.stop(t + 1.62);
    }

    shaper.connect(lp);
    lp.connect(env);
    env.connect(out);

    if (brownNoiseBuf) {
      this.noise(ctx, out, brownNoiseBuf, t + 0.05, 1.45, 320, 'lowpass', 0.34, 1.2, true);
    }
  }

  private synthColossalLandingThud(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, brownNoiseBuf } = g;
    const t = ctx.currentTime;

    this.tone(ctx, out, 'sine', 118, 21, t, 0.48, 0.72);
    this.tone(ctx, out, 'triangle', 74, 26, t, 0.38, 0.5);
    if (brownNoiseBuf) {
      this.noise(ctx, out, brownNoiseBuf, t, 0.38, 460, 'lowpass', 0.55, 1.3, true);
    }
  }

  private synthClawGrabAndPanicGasp(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, whiteNoiseBuf } = g;
    const t = ctx.currentTime;

    this.tone(ctx, out, 'sawtooth', 290, 95, t, 0.14, 0.34);
    if (whiteNoiseBuf) {
      this.noise(ctx, out, whiteNoiseBuf, t, 0.12, 1850, 'bandpass', 0.28, 2.0, true);
    }
    this.synthMateoVoiceSyllable(1.45, true);
  }

  private synthHellBladeIgnition(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, whiteNoiseBuf } = g;
    const t = ctx.currentTime;

    this.tone(ctx, out, 'sawtooth', 220, 1280, t, 0.62, 0.22);
    this.tone(ctx, out, 'triangle', 440, 2160, t + 0.05, 0.56, 0.15);
    if (whiteNoiseBuf) {
      this.noise(ctx, out, whiteNoiseBuf, t, 0.58, 2400, 'bandpass', 0.18, 3.6, true);
    }
  }

  private synthVisceralBisectionImpact(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, whiteNoiseBuf, brownNoiseBuf, hardDriveCurve } = g;
    const t = ctx.currentTime;

    this.tone(ctx, out, 'sine', 148, 19, t, 0.88, 0.86);
    this.tone(ctx, out, 'sawtooth', 2650, 540, t, 0.26, 0.36);
    this.tone(ctx, out, 'sine', 3420, 1180, t, 0.38, 0.22);

    if (whiteNoiseBuf) {
      this.noise(ctx, out, whiteNoiseBuf, t + 0.015, 0.07, 2900, 'bandpass', 0.52, 2.8, true);
      this.noise(ctx, out, whiteNoiseBuf, t + 0.06, 0.42, 780, 'bandpass', 0.48, 1.9, true);
    }
    if (brownNoiseBuf) {
      this.noise(ctx, out, brownNoiseBuf, t + 0.02, 0.55, 540, 'lowpass', 0.62, 1.5, true);
    }

    const scream = ctx.createOscillator();
    scream.type = 'sawtooth';
    scream.frequency.setValueAtTime(510, t);
    scream.frequency.linearRampToValueAtTime(690, t + 0.07);
    scream.frequency.exponentialRampToValueAtTime(140, t + 0.21);

    const drive = ctx.createWaveShaper();
    drive.curve = hardDriveCurve;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, t);
    bp.Q.value = 2.6;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.01, t);
    env.gain.linearRampToValueAtTime(0.32, t + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    scream.connect(drive);
    drive.connect(bp);
    bp.connect(env);
    env.connect(out);
    scream.start(t);
    scream.stop(t + 0.23);
  }

  private synthArterialGushAndVisorSplash(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g || !g.whiteNoiseBuf) return;
    const { ctx, out, whiteNoiseBuf } = g;
    const t = ctx.currentTime;

    for (let i = 0; i < 4; i++) {
      const dt = i * 0.065;
      this.noise(
        ctx,
        out,
        whiteNoiseBuf,
        t + dt,
        0.16,
        980 - i * 110,
        'bandpass',
        0.34 - i * 0.04,
        2.4,
        true
      );
      this.tone(ctx, out, 'triangle', 320 - i * 35, 88, t + dt, 0.11, 0.22);
    }
  }

  private synthHeavyWetBodyCollapse(scale: number): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, brownNoiseBuf, whiteNoiseBuf } = g;
    const t = ctx.currentTime;

    this.tone(ctx, out, 'sine', 96, 26, t, 0.24, 0.46 * scale);
    if (brownNoiseBuf) {
      this.noise(ctx, out, brownNoiseBuf, t, 0.2, 420, 'lowpass', 0.38 * scale, 1.2, true);
    }
    if (whiteNoiseBuf) {
      this.noise(
        ctx,
        out,
        whiteNoiseBuf,
        t + 0.01,
        0.11,
        860,
        'bandpass',
        0.22 * scale,
        2.1,
        false
      );
    }
  }

  private startFlatlineTone(): void {
    this.stopFlatlineTone();
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc.type = 'sine';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(1046.5, t);
    osc2.frequency.setValueAtTime(1046.5, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.025);

    osc.connect(gain);
    osc2.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc2.start(t);

    this.flatlineNodes = { osc, osc2, gain, ctx };
  }

  private stopFlatlineTone(): void {
    if (!this.flatlineNodes) return;
    const { osc, osc2, gain, ctx } = this.flatlineNodes;
    this.flatlineNodes = null;
    try {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(Math.max(0.001, gain.gain.value), t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
      osc.stop(t + 0.045);
      osc2.stop(t + 0.045);
    } catch {
      // Ignore already-stopped oscillators
    }
  }

  private synthMalakorBattleRoar(): void {
    this.sound.playBossRoar(3);
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, brownNoiseBuf } = g;
    const t = ctx.currentTime;

    this.tone(ctx, out, 'sine', 82, 24, t, 1.25, 0.65);
    this.tone(ctx, out, 'sawtooth', 112, 41, t + 0.04, 1.15, 0.34);
    if (brownNoiseBuf) {
      this.noise(ctx, out, brownNoiseBuf, t, 1.2, 520, 'lowpass', 0.48, 1.4, true);
    }
  }

  private tone(
    ctx: AudioContext,
    out: GainNode,
    type: OscillatorType,
    startF: number,
    endF: number,
    t: number,
    dur: number,
    peak: number
  ): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(16, startF), t);
    if (Math.abs(endF - startF) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(16, endF), t + dur);
    }
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(
    ctx: AudioContext,
    out: GainNode,
    buf: AudioBuffer,
    t: number,
    dur: number,
    cutoffHz: number,
    filterType: BiquadFilterType,
    peak: number,
    q: number,
    saturate: boolean
  ): void {
    const g = this.sound.getCinematicAudioGraph();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const maxOffset = Math.max(0, buf.duration - dur - 0.05);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoffHz, t);
    filter.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(filter);
    if (saturate && g?.softDriveCurve) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = g.softDriveCurve;
      filter.connect(shaper);
      shaper.connect(env);
    } else {
      filter.connect(env);
    }
    env.connect(out);
    src.start(t, offset, dur + 0.02);
    src.stop(t + dur + 0.03);
  }

  // ===========================================================================
  // INPUT BINDINGS, NATIVE DPR RESOLUTION SYNC & RESPONSIVE HORROR UI STYLES
  // ===========================================================================

  private bindInputs(): void {
    const onSkipAction = (fromPointerClick: boolean): void => {
      if (!this.active) return;
      const canSkipNow = this.allowInstantSkip || this.elapsed >= FIRST_RUN_SKIP_UNLOCK_SEC;
      if (!canSkipNow) return;
      if (fromPointerClick && this.inputMode === 'pc') {
        this.callbacks.onRequestPointerLock?.();
      }
      this.skip();
    };

    this.skipBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      onSkipAction(true);
    });
    this.skipBtnEl.addEventListener(
      'touchend',
      (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        onSkipAction(false);
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      if (!this.active || e.repeat) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        const canSkipNow = this.allowInstantSkip || this.elapsed >= FIRST_RUN_SKIP_UNLOCK_SEC;
        if (canSkipNow) {
          e.preventDefault();
          onSkipAction(false);
        }
      }
    });
  }

  private updateSkipLabel(): void {
    this.skipBtnEl.textContent =
      this.inputMode === 'touch' ? 'SALTAR ⏭' : 'SALTAR [ESPACIO] ⏭';
  }

  private syncCanvasResolutions(): void {
    const vw = Math.max(320, window.innerWidth || 1280);
    const vh = Math.max(200, window.innerHeight || 720);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const aspect = Math.max(0.56, Math.min(2.6, vw / vh));

    this.virtualW = Math.round(VIRTUAL_H * aspect);

    // 1. High-definition stage canvas backing store (smooth vector/chiaroscuro rendering)
    let stageW = Math.round(vw * dpr);
    let stageH = Math.round(vh * dpr);
    if (stageW > 1600) {
      const s = 1600 / stageW;
      stageW = 1600;
      stageH = Math.max(480, Math.round(stageH * s));
    }
    if (this.stageCanvas.width !== stageW || this.stageCanvas.height !== stageH) {
      this.stageCanvas.width = stageW;
      this.stageCanvas.height = stageH;
      this.stageCtx.imageSmoothingEnabled = true;
    }

    // 2. Native-DPR visor blood splatter overlay canvas
    let visorW = Math.round(vw * dpr);
    let visorH = Math.round(vh * dpr);
    if (visorW > 1920) {
      const s = 1920 / visorW;
      visorW = 1920;
      visorH = Math.max(540, Math.round(visorH * s));
    }
    if (this.visorFxCanvas.width !== visorW || this.visorFxCanvas.height !== visorH) {
      this.visorFxCanvas.width = visorW;
      this.visorFxCanvas.height = visorH;
    }
  }

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) | 0;
    return (this.rngState >>> 8) / 16777216;
  }

  private shortestAngleDiff(from: number, to: number): number {
    let diff = (to - from) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  private easeOutCubic(x: number): number {
    const c = Math.max(0, Math.min(1, x));
    const inv = 1 - c;
    return 1 - inv * inv * inv;
  }

  private easeInCubic(x: number): number {
    const c = Math.max(0, Math.min(1, x));
    return c * c * c;
  }

  private easeInOutCubic(x: number): number {
    const c = Math.max(0, Math.min(1, x));
    return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
  }

  private injectStyles(): void {
    if (document.getElementById('pb-boss-cine-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-boss-cine-styles';
    style.textContent = `
      .pb-bc-root {
        --pb-bc-bar-h: clamp(38px, 11vh, 80px);
        position: absolute;
        inset: 0;
        z-index: 30;
        pointer-events: none;
        overflow: hidden;
        font-family: 'Cascadia Mono', 'Consolas', 'SFMono-Regular', 'Roboto Mono', 'Lucida Console', 'Courier New', monospace;
        -webkit-font-smoothing: antialiased;
        -moz-osx-font-smoothing: grayscale;
      }
      .pb-bc-hidden {
        display: none !important;
      }
      .pb-bc-ui-hidden {
        opacity: 0 !important;
        visibility: hidden !important;
      }
      .pb-bc-stage {
        position: absolute;
        inset: 0;
        z-index: 1;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }
      .pb-bc-visor-fx {
        position: absolute;
        inset: 0;
        z-index: 2;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }
      .pb-bc-bar {
        position: absolute;
        left: 0;
        right: 0;
        height: var(--pb-bc-bar-h);
        background: #000000;
        z-index: 3;
        will-change: transform;
      }
      .pb-bc-bar-top {
        top: 0;
        border-bottom: 1px solid rgba(255, 58, 78, 0.26);
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.88);
      }
      .pb-bc-bar-bot {
        bottom: 0;
        border-top: 1px solid rgba(255, 58, 78, 0.26);
        box-shadow: 0 -10px 28px rgba(0, 0, 0, 0.88);
        display: flex;
        align-items: center;
        justify-content: flex-end;
        padding: 0 calc(env(safe-area-inset-right, 0px) + 16px) env(safe-area-inset-bottom, 0px);
      }
      .pb-bc-skip {
        pointer-events: auto;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 700;
        letter-spacing: 0.9px;
        color: rgba(242, 236, 226, 0.88);
        background: rgba(20, 16, 26, 0.82);
        border: 1px solid rgba(235, 220, 195, 0.36);
        border-radius: 3px;
        padding: 5px 11px;
        cursor: pointer;
        transition: opacity 0.25s ease, background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
      }
      .pb-bc-skip:hover,
      .pb-bc-skip:active {
        color: #fff8e8;
        background: rgba(74, 18, 28, 0.92);
        border-color: rgba(255, 92, 108, 0.8);
      }
      .pb-bc-skip-hidden {
        opacity: 0;
        pointer-events: none;
      }

      /* =====================================================================
         100% NATIVE-RESOLUTION TACTICAL VHF RADIO & SUBTITLES LAYER
         ===================================================================== */
      .pb-bc-ui-layer {
        position: absolute;
        inset: 0;
        z-index: 4;
        pointer-events: none;
      }

      /* Top-Right Tactical VHF Radio Panel */
      .pb-bc-radio {
        position: absolute;
        top: calc(var(--pb-bc-bar-h) + env(safe-area-inset-top, 0px) + 12px);
        right: calc(env(safe-area-inset-right, 0px) + 16px);
        width: min(358px, calc(100vw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 28px));
        padding: 9px 11px;
        background: linear-gradient(165deg, rgba(6, 18, 19, 0.94), rgba(4, 10, 13, 0.97));
        border: 1.5px solid rgba(78, 242, 194, 0.72);
        border-right: 4px solid #4ef2c2;
        border-radius: 4px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.88), 0 0 16px rgba(78, 242, 194, 0.16);
        transition: border-color 0.16s ease, box-shadow 0.16s ease, opacity 0.16s ease;
      }
      .pb-bc-radio.pb-bc-radio-danger {
        background: linear-gradient(165deg, rgba(22, 6, 13, 0.95), rgba(10, 3, 8, 0.98));
        border-color: rgba(255, 64, 96, 0.8);
        border-right-color: #ff3358;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.92), 0 0 18px rgba(255, 42, 76, 0.28);
      }
      .pb-bc-radio.pb-bc-radio-sliced {
        border-color: rgba(220, 22, 46, 0.92);
        border-right-color: #ff1a36;
        box-shadow:
          0 12px 32px rgba(0, 0, 0, 0.95),
          0 0 22px rgba(205, 12, 32, 0.46),
          inset 0 0 18px rgba(155, 8, 22, 0.42);
        animation: pbBcRadioGlitch 0.24s steps(2, end) infinite;
      }
      .pb-bc-radio.pb-bc-radio-dead {
        animation: none;
      }
      @keyframes pbBcRadioGlitch {
        0% { transform: translate3d(0, 0, 0); }
        50% { transform: translate3d(-1px, 0.5px, 0); }
        100% { transform: translate3d(1px, -0.5px, 0); }
      }
      .pb-bc-radio-blood {
        position: absolute;
        inset: -6px;
        width: calc(100% + 12px);
        height: calc(100% + 12px);
        pointer-events: none;
        z-index: 3;
      }
      .pb-bc-radio-hdr {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 4px 8px;
        margin-bottom: 7px;
        padding-bottom: 5px;
        border-bottom: 1px solid rgba(86, 240, 198, 0.24);
      }
      .pb-bc-radio-danger .pb-bc-radio-hdr {
        border-bottom-color: rgba(255, 78, 108, 0.32);
      }
      .pb-bc-radio-hdr-left {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .pb-bc-radio-led {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #4ef2c2;
        box-shadow: 0 0 7px #4ef2c2;
        flex-shrink: 0;
      }
      .pb-bc-radio-danger .pb-bc-radio-led {
        background: #ff2e4c;
        box-shadow: 0 0 8px #ff2e4c;
      }
      .pb-bc-radio-title {
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.75px;
        line-height: 1.25;
        color: #9fffe4;
        text-shadow: 0 1px 2px #000;
        white-space: normal;
        word-wrap: break-word;
        overflow-wrap: break-word;
      }
      .pb-bc-radio-danger .pb-bc-radio-title {
        color: #ffb5c4;
      }
      .pb-bc-radio-dead .pb-bc-radio-title {
        color: #ff3852;
      }
      .pb-bc-radio-dead.pb-bc-radio-blink .pb-bc-radio-title {
        color: #fff0f3;
        text-shadow: 0 0 8px rgba(255, 48, 76, 0.85), 0 1px 2px #000;
      }
      .pb-bc-radio-badge {
        font-size: 9.5px;
        font-weight: 800;
        letter-spacing: 0.6px;
        padding: 2px 6px;
        border-radius: 2px;
        background: rgba(14, 48, 42, 0.9);
        color: #6effc8;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .pb-bc-radio-danger .pb-bc-radio-badge {
        background: rgba(74, 14, 28, 0.92);
        color: #ffd166;
      }
      .pb-bc-radio-dead .pb-bc-radio-badge {
        background: rgba(125, 10, 24, 0.95);
        color: #ffe3e8;
      }
      .pb-bc-radio-body {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .pb-bc-radio-bezel {
        width: 56px;
        height: 63px;
        padding: 1px;
        background: #040709;
        border: 1.5px solid rgba(95, 235, 195, 0.58);
        border-radius: 3px;
        box-shadow: inset 0 0 8px rgba(0, 0, 0, 0.96);
        flex-shrink: 0;
        overflow: hidden;
      }
      .pb-bc-radio-danger .pb-bc-radio-bezel {
        border-color: rgba(255, 76, 106, 0.76);
      }
      .pb-bc-radio-face-cv {
        width: 100%;
        height: 100%;
        display: block;
      }
      .pb-bc-radio-right {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .pb-bc-radio-wave-cv {
        width: 100%;
        height: 22px;
        border-radius: 2px;
        border: 1px solid rgba(90, 235, 195, 0.3);
        display: block;
      }
      .pb-bc-radio-danger .pb-bc-radio-wave-cv {
        border-color: rgba(255, 82, 112, 0.44);
      }
      .pb-bc-radio-telem {
        font-size: 10.5px;
        font-weight: 700;
        line-height: 1.32;
        letter-spacing: 0.45px;
        color: #bdfce9;
        text-shadow: 0 1px 2px #000;
        white-space: normal;
        word-wrap: break-word;
        overflow-wrap: break-word;
      }
      .pb-bc-radio-danger .pb-bc-radio-telem {
        color: #ff9eb0;
      }
      .pb-bc-radio-dead .pb-bc-radio-telem {
        color: #ff6b80;
      }

      /* Bottom Tactical Horror Subtitle & Biometric Alert Banner */
      .pb-bc-sub-wrap {
        position: absolute;
        left: calc(env(safe-area-inset-left, 0px) + 16px);
        right: calc(env(safe-area-inset-right, 0px) + 16px);
        bottom: calc(var(--pb-bc-bar-h) + 14px);
        display: flex;
        justify-content: center;
        pointer-events: none;
        transition: opacity 0.14s ease;
      }
      .pb-bc-sub-card {
        width: fit-content;
        max-width: min(720px, 100%);
        padding: 10px 16px 11px 15px;
        background: linear-gradient(180deg, rgba(7, 11, 14, 0.93), rgba(4, 6, 9, 0.97));
        border: 1px solid rgba(78, 242, 194, 0.44);
        border-left: 4px solid #4ef2c2;
        border-radius: 4px;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.92);
      }
      .pb-bc-sub-card.pb-bc-sub-danger {
        background: linear-gradient(180deg, rgba(16, 5, 10, 0.94), rgba(7, 3, 6, 0.98));
        border-color: rgba(255, 56, 84, 0.56);
        border-left-color: #ff2a48;
      }
      .pb-bc-sub-speaker {
        font-size: clamp(10.5px, 1.2vw, 12px);
        font-weight: 800;
        letter-spacing: 1px;
        line-height: 1.3;
        color: #5ef5ca;
        margin-bottom: 4px;
        text-transform: uppercase;
        text-shadow: 0 1px 2px #000;
        white-space: normal;
        word-wrap: break-word;
        overflow-wrap: break-word;
      }
      .pb-bc-sub-danger .pb-bc-sub-speaker {
        color: #ff6b82;
      }
      .pb-bc-sub-text {
        font-size: clamp(13px, 1.65vw, 16px);
        font-weight: 700;
        line-height: 1.44;
        letter-spacing: 0.25px;
        color: #ebfff9;
        text-shadow: 0 1px 3px #000, 0 0 10px rgba(0, 0, 0, 0.95);
        white-space: normal;
        word-wrap: break-word;
        overflow-wrap: break-word;
      }
      .pb-bc-sub-danger .pb-bc-sub-text {
        color: #ffe8ec;
      }
      .pb-bc-sub-ghost {
        visibility: hidden;
      }

      /* Compact Mobile Landscape Safe Margins & Non-Overlapping Layout */
      @media (max-height: 500px) and (orientation: landscape) {
        .pb-bc-root {
          --pb-bc-bar-h: clamp(28px, 8.8vh, 38px);
        }
        .pb-bc-radio {
          top: calc(var(--pb-bc-bar-h) + env(safe-area-inset-top, 0px) + 6px);
          right: calc(env(safe-area-inset-right, 0px) + 10px);
          width: min(278px, 44vw);
          padding: 6px 8px;
        }
        .pb-bc-radio-hdr {
          margin-bottom: 4px;
          padding-bottom: 3px;
        }
        .pb-bc-radio-title {
          font-size: 9.5px;
        }
        .pb-bc-radio-badge {
          font-size: 8.2px;
          padding: 1px 4px;
        }
        .pb-bc-radio-body {
          gap: 7px;
        }
        .pb-bc-radio-bezel {
          width: 40px;
          height: 45px;
        }
        .pb-bc-radio-wave-cv {
          height: 15px;
        }
        .pb-bc-radio-telem {
          font-size: 8.8px;
          line-height: 1.24;
        }
        .pb-bc-sub-wrap {
          left: calc(env(safe-area-inset-left, 0px) + 12px);
          right: calc(env(safe-area-inset-right, 0px) + 12px);
          bottom: calc(var(--pb-bc-bar-h) + 6px);
        }
        .pb-bc-sub-card {
          max-width: min(560px, 100%);
          padding: 6px 12px 7px 11px;
        }
        .pb-bc-sub-speaker {
          font-size: 9.5px;
          margin-bottom: 2px;
        }
        .pb-bc-sub-text {
          font-size: clamp(11.5px, 2.7vh, 13.5px);
          line-height: 1.32;
        }
        .pb-bc-skip {
          font-size: 10px;
          padding: 3px 9px;
        }
      }

      /* Narrow Mobile Portrait Fallback */
      @media (max-width: 520px) and (orientation: portrait) {
        .pb-bc-radio {
          left: calc(env(safe-area-inset-left, 0px) + 12px);
          right: calc(env(safe-area-inset-right, 0px) + 12px);
          width: auto;
        }
        .pb-bc-sub-card {
          padding: 8px 12px;
        }
        .pb-bc-sub-text {
          font-size: 12.5px;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
