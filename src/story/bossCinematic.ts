import { ProceduralSoundEngine } from '../audio/soundEngine';
import { DeviceInputMode, PlayerState, VisorBloodDrop } from '../types';

export const BOSS_CINEMATIC_DURATION_SEC = 13.0;
const FIRST_RUN_SKIP_UNLOCK_SEC = 3.0;

const ACT1_END_SEC = 3.5;
const ACT2_END_SEC = 6.5;
const ACT3_END_SEC = 10.5;
const SLICE_IMPACT_SEC = 7.86;
const FLATLINE_START_SEC = 9.18;

const MATEO_HOPE_LINE =
  '«¡Lo logramos! ¡Abre la compuerta de extracción y salimos de este infierno—!»';

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  hot: boolean;
}

interface GoreParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  hitVisor: boolean;
}

interface LensBloodSplat {
  nx: number;
  ny: number;
  radius: number;
  dripLen: number;
  dripSpeed: number;
  alpha: number;
  bornAt: number;
  seed: number;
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
 * Four-Act Structure:
 *  - Act 1 (0.0s–3.5s)  "Esperanza": Blast seal opens; Corporal Mateo Reyes turns excitedly in HD pixel-art,
 *                       waving and shouting over VHF 114.8 MHz that extraction is right ahead.
 *  - Act 2 (3.5s–6.5s)  "Terror Vertical": Sudden power blackout into icy silence, showering electrical sparks,
 *                       red strobe emergency sirens, camera pitch sweep upward, and Overlord Malakor's colossal
 *                       horned silhouette descending from the 2.45m obsidian vault behind a paralyzed Mateo.
 *  - Act 3 (6.5s–10.5s) "El Corte en Dos": 9-pose procedural pixel-art close-up animation — Malakor snatches
 *                       Mateo in his obsidian talons, ignites his serrated biomechanical Hell-Blade, and cleaves
 *                       Mateo cleanly in two during a slow-motion crimson flash; arterial blood explodes onto
 *                       the player's visor with violent screen shake as both halves collapse heavily and Mateo's
 *                       blood-splattered VHF radio monitor flatlines ("SEÑAL PERDIDA — M. REYES").
 *  - Act 4 (10.5s–13.0s) "Furia y Combate": Malakor steps over Mateo's blood and unleashes his battle roar directly
 *                       at the player; letterbox bars smoothly retract leaving arterial blood on the visor,
 *                       pitch/weapon/HUD/controls restore cleanly, and the final boss fight begins at max intensity.
 */
export class BossCinematicDirector {
  private readonly rootEl: HTMLDivElement;
  private readonly stageCanvas: HTMLCanvasElement;
  private readonly stageCtx: CanvasRenderingContext2D;
  private readonly topBarEl: HTMLDivElement;
  private readonly bottomBarEl: HTMLDivElement;
  private readonly skipBtnEl: HTMLButtonElement;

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

  // Procedural particle pools (zero external assets)
  private readonly sparks: SparkParticle[] = [];
  private readonly gore: GoreParticle[] = [];
  private readonly lensSplats: LensBloodSplat[] = [];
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

    this.stageCanvas = document.createElement('canvas');
    this.stageCanvas.width = 384;
    this.stageCanvas.height = 216;
    this.stageCanvas.className = 'pb-bc-stage';
    const ctx = this.stageCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('PHOBOS BREACH: Unable to initialize BossCinematicDirector 2D context.');
    }
    this.stageCtx = ctx;
    this.stageCtx.imageSmoothingEnabled = false;

    this.topBarEl = document.createElement('div');
    this.topBarEl.className = 'pb-bc-bar pb-bc-bar-top';

    this.bottomBarEl = document.createElement('div');
    this.bottomBarEl.className = 'pb-bc-bar pb-bc-bar-bot';

    this.skipBtnEl = document.createElement('button');
    this.skipBtnEl.type = 'button';
    this.skipBtnEl.className = 'pb-bc-skip pb-bc-skip-hidden';
    this.skipBtnEl.textContent = 'SALTAR [ESPACIO] ⏭';

    this.bottomBarEl.appendChild(this.skipBtnEl);
    this.rootEl.append(this.stageCanvas, this.topBarEl, this.bottomBarEl);
    container.appendChild(this.rootEl);

    this.bindInputs();
    this.syncCanvasAspect();
    window.addEventListener('resize', () => {
      if (this.active) this.syncCanvasAspect();
    });
    window.addEventListener('orientationchange', () => {
      setTimeout(() => {
        if (this.active) this.syncCanvasAspect();
      }, 70);
    });
  }

  isActive(): boolean {
    return this.active;
  }

  getElapsedSeconds(): number {
    return this.elapsed;
  }

  /** Whether 3D enemy billboards should be hidden behind the pixel-art stage (Acts 1–3) */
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
    this.rootEl.classList.add('pb-bc-hidden');
    this.skipBtnEl.classList.add('pb-bc-skip-hidden');
    this.topBarEl.style.transform = 'translateY(-102%)';
    this.bottomBarEl.style.transform = 'translateY(102%)';
    this.stageCanvas.style.opacity = '1';
    this.sparks.length = 0;
    this.gore.length = 0;
    this.lensSplats.length = 0;
    this.firedCues.clear();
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

    this.sparks.length = 0;
    this.gore.length = 0;
    this.lensSplats.length = 0;
    this.firedCues.clear();
    this.speechBlipAccum = 0;
    this.strobeCycleIdx = -1;
    this.rngState = 0x51f2a9c3;

    this.syncCanvasAspect();
    this.updateSkipLabel();
    this.skipBtnEl.classList.add('pb-bc-skip-hidden');
    this.stageCanvas.style.opacity = '1';
    this.topBarEl.style.transform = 'translateY(-100%)';
    this.bottomBarEl.style.transform = 'translateY(100%)';
    this.rootEl.classList.remove('pb-bc-hidden');

    // Duck combat music slightly for Act 1 radio clarity before the sudden Act 2 power cut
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

    // 1. Discreet Skip Pill visibility (instant on retry/dev, after 3.0s on first run)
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

    // 3. Stage Canvas Opacity (crossfades cleanly into live 3D arena during Act 4: 11.45s..12.85s)
    if (t <= 11.45) {
      this.stageCanvas.style.opacity = '1';
    } else {
      const fade = Math.max(0, 1 - this.easeInOutCubic(Math.min(1, (t - 11.45) / 1.35)));
      this.stageCanvas.style.opacity = fade.toFixed(3);
    }

    // 4. Update Camera Pose (Position, Yaw, Vertical Pitch, Screen Shake & Weapon Lower/Raise)
    this.updateCameraAndLighting(dt, t, player);

    // 5. Trigger Scripted Horror Audio Milestones & Particle Bursts
    this.processTimelineMilestones(dt, t);

    // 6. Advance Procedural Sparks & Arterial Gore Physics
    this.updateParticles(dt, t);

    // 7. Render High-Definition Multi-Frame Pixel-Art Stage
    this.renderStage(t);

    // 8. Complete Cinematic at 13.0s -> Cleanly enter Boss Fight!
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

  private finishInternal(wasSkipped: boolean): void {
    this.active = false;
    this.skipVisible = false;
    this.boundPlayerState = null;
    this.rootEl.classList.add('pb-bc-hidden');
    this.skipBtnEl.classList.add('pb-bc-skip-hidden');
    this.stageCanvas.style.opacity = '1';
    this.sparks.length = 0;
    this.gore.length = 0;
    this.lensSplats.length = 0;
    this.firedCues.clear();
    this.callbacks.onComplete(wasSkipped);
  }

  // ===========================================================================
  // CAMERA POSE, PITCH SWEEP, SCREEN SHAKE & RAYCASTER LIGHTING CHOREOGRAPHY
  // ===========================================================================

  private updateCameraAndLighting(_dt: number, t: number, p: PlayerState): void {
    // Smoothly align player to center of opened Cathedral doorway (16.0, 6.25) facing South (PI/2)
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

    // Weapon lowers during 0..0.3s, stays lowered until 11.7s, then smoothly rises ready for combat!
    if (t < 0.3) {
      this.currentWeaponOffset = this.easeOutCubic(t / 0.3);
    } else if (t < 11.75) {
      this.currentWeaponOffset = 1.0;
    } else {
      this.currentWeaponOffset = 1.0 - this.easeOutCubic(Math.min(1, (t - 11.75) / 1.15));
    }

    // Vertical Camera Pitch choreography:
    // - Act 1 (0..3.5s): Settles to level horizon (0.0) looking straight at Mateo.
    // - Act 2 (3.5..6.5s): At 4.45s, sweeps upward (+0.26) toward the towering 2.45m vault as Malakor roars & descends!
    // - Act 3 (6.5..10.5s): Locked medium close-up (+0.08) with violent arterial impact jolt at 7.86s.
    // - Act 4 (10.5..13.0s): Looks slightly up at roaring Malakor (+0.11) then eases cleanly back to 0.0!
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

    // Screen Shake Envelope (ceiling rumble -> landing thud -> VIOLENT bisection shake -> battle roar)
    let shakeAmp = 0;
    if (t >= 4.55 && t < 6.22) {
      shakeAmp = 0.16;
    } else if (t >= 6.22 && t < 6.55) {
      shakeAmp = 0.58 * (1 - (t - 6.22) / 0.33);
    } else if (t >= 6.55 && t < 6.9) {
      shakeAmp = 0.36 * (1 - (t - 6.55) / 0.35);
    } else if (t >= SLICE_IMPACT_SEC && t < 8.95) {
      const decay = 1 - (t - SLICE_IMPACT_SEC) / (8.95 - SLICE_IMPACT_SEC);
      shakeAmp = 1.15 * decay;
    } else if (t >= 9.08 && t < 9.65) {
      shakeAmp = 0.32 * (1 - (t - 9.08) / 0.57);
    } else if (t >= ACT3_END_SEC && t < 11.85) {
      const roarEnv = Math.sin(Math.min(1, (t - ACT3_END_SEC) / 1.35) * Math.PI);
      shakeAmp = 0.68 * roarEnv;
    }

    if (shakeAmp > 0.005) {
      p.shakeAngleOffset = Math.sin(t * 59.0) * 0.022 * shakeAmp;
      p.shakeZOffset = Math.cos(t * 73.0) * 0.042 * shakeAmp;
    } else {
      p.shakeAngleOffset = 0;
      p.shakeZOffset = 0;
    }

    // Raycaster Cathedral Ambient Lighting & Flashlight Modulation
    if (t < ACT1_END_SEC) {
      // Warm hopeful threshold floodlight
      this.currentAmbientBias = 3;
      this.currentFlashlightPower = 1.0;
    } else if (t < ACT2_END_SEC) {
      // Sudden total power blackout + rhythmic red emergency strobe pulses!
      const strobe = this.computeStrobeIntensity(t);
      this.currentAmbientBias = Math.round(-22 + strobe * 15);
      this.currentFlashlightPower = t < 3.65 ? 0.0 : 0.08 + strobe * 0.14;
    } else if (t < ACT3_END_SEC) {
      this.currentAmbientBias = -14;
      this.currentFlashlightPower = 0.25;
    } else {
      // Act 4: Crimson arena fury rises into normal combat visibility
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
      return 0.65 * Math.sin(((phase - 0.22) / 0.12) * Math.PI);
    }
    return 0;
  }

  // ===========================================================================
  // TIMELINE MILESTONES, GORE SPAWNING & 100% PROCEDURAL HORROR AUDIO
  // ===========================================================================

  private processTimelineMilestones(dt: number, t: number): void {
    // Act 1: Mateo's excited radio voice syllables (0.55s .. 3.42s)
    if (t >= 0.52 && !this.firedCues.has('act1_ptt')) {
      this.firedCues.add('act1_ptt');
      this.sound.playRadioOpen(0.18);
    }

    if (t >= 0.62 && t < 3.42) {
      this.speechBlipAccum += dt;
      if (this.speechBlipAccum >= 0.072) {
        this.speechBlipAccum = 0;
        const charIdx = Math.floor(((t - 0.62) / 2.75) * MATEO_HOPE_LINE.length);
        const ch = MATEO_HOPE_LINE.charCodeAt(Math.max(0, Math.min(MATEO_HOPE_LINE.length - 1, charIdx)));
        if (ch !== 32 && ch !== 171 && ch !== 187) {
          this.synthMateoVoiceSyllable(0.55 + ((charIdx * 17) % 11) * 0.045, false);
        }
      }
    }

    // Act 2 (3.50s): HARD POWER CUT + ELECTRIC SPARKS SHOWER!
    if (t >= ACT1_END_SEC && !this.firedCues.has('act2_blackout')) {
      this.firedCues.add('act2_blackout');
      this.sound.setMusicTheme('none');
      this.synthPowerBlackoutSlam();
      this.spawnSparkBurst(this.stageCanvas.width * 0.28, 28, 24);
      this.spawnSparkBurst(this.stageCanvas.width * 0.73, 24, 26);
    }

    if (t >= 3.82 && !this.firedCues.has('act2_sparks2')) {
      this.firedCues.add('act2_sparks2');
      this.synthElectricArcSparks();
      this.spawnSparkBurst(this.stageCanvas.width * 0.52, 20, 20);
    }

    // Act 2: Strobe siren klaxon pulses (3.92s .. 6.45s)
    if (t >= 3.92 && t < ACT2_END_SEC) {
      const idx = Math.floor((t - 3.92) * 2.15);
      if (idx !== this.strobeCycleIdx) {
        this.strobeCycleIdx = idx;
        this.synthEmergencyStrobeKlaxon();
        if (idx % 2 === 1) {
          this.spawnSparkBurst(
            this.stageCanvas.width * (0.22 + this.rand() * 0.56),
            22,
            10
          );
        }
      }
    }

    // Act 2 (4.50s): Monstrous Ceiling Roar & Descent Rumble
    if (t >= 4.5 && !this.firedCues.has('act2_ceiling_roar')) {
      this.firedCues.add('act2_ceiling_roar');
      this.synthAbyssalCeilingRoar();
    }

    // Act 2 (6.22s): Overlord Malakor Tectonic Landing behind Mateo
    if (t >= 6.22 && !this.firedCues.has('act2_landing')) {
      this.firedCues.add('act2_landing');
      this.synthColossalLandingThud();
    }

    // Act 3 (6.52s): Malakor's Claw Snatches Mateo + Panic Gasp
    if (t >= ACT2_END_SEC && !this.firedCues.has('act3_grab')) {
      this.firedCues.add('act3_grab');
      this.synthClawGrabAndPanicGasp();
    }

    // Act 3 (7.18s): Biomechanical Hell-Blade Plasma Rune Ignition
    if (t >= 7.18 && !this.firedCues.has('act3_blade_ignite')) {
      this.firedCues.add('act3_blade_ignite');
      this.synthHellBladeIgnition();
    }

    // Act 3 (7.58s): Mateo's desperate final choked cry ("¡CORRE!")
    if (t >= 7.58 && !this.firedCues.has('act3_final_cry')) {
      this.firedCues.add('act3_final_cry');
      this.synthMateoVoiceSyllable(1.38, true);
    }

    // Act 3 (7.86s): THE CLEAN SLICE IN TWO — Slow-Mo Crimson Flash, Arterial Explosion & Visor Splatter!
    if (t >= SLICE_IMPACT_SEC && !this.firedCues.has('act3_slice_impact')) {
      this.firedCues.add('act3_slice_impact');
      this.synthVisceralBisectionImpact();
      this.spawnArterialExplosion(t, 88);
    }

    if (t >= 8.28 && !this.firedCues.has('act3_arterial_burst_2')) {
      this.firedCues.add('act3_arterial_burst_2');
      this.synthArterialGushAndVisorSplash();
      this.spawnArterialExplosion(t, 76);
      this.spawnLensSplats(t);

      if (!this.visorSplattered) {
        this.visorSplattered = true;
        this.injectPersistentVisorBlood();
      }
    }

    // Act 3 (9.12s & 9.42s): Both halves of Mateo hit the obsidian cathedral floor heavily
    if (t >= 9.12 && !this.firedCues.has('act3_body_thud_1')) {
      this.firedCues.add('act3_body_thud_1');
      this.synthHeavyWetBodyCollapse(1.0);
    }
    if (t >= 9.42 && !this.firedCues.has('act3_body_thud_2')) {
      this.firedCues.add('act3_body_thud_2');
      this.synthHeavyWetBodyCollapse(0.84);
    }

    // Act 3 (9.18s .. 10.50s): Continuous Dead-Signal Flatline Beep ("SEÑAL PERDIDA — M. REYES")
    if (t >= FLATLINE_START_SEC && t < ACT3_END_SEC && !this.firedCues.has('act3_flatline')) {
      this.firedCues.add('act3_flatline');
      this.sound.playRadioStaticBurst(0.95);
      this.startFlatlineTone();
    }

    // Act 4 (10.50s): Flatline cuts -> Malakor unleashes Battle Roar directly at Player & Boss Music erupts!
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
        // Slow decay so arterial droplets remain on the visor into the opening seconds of boss combat
        decay: 0.09 + (i % 4) * 0.022
      });
    }
    this.callbacks.onInjectVisorBlood(drops);
  }

  // ===========================================================================
  // PARTICLE SIMULATION (ELECTRIC SPARKS + SLOW-MO ARTERIAL BLOOD FOUNTAIN)
  // ===========================================================================

  private spawnSparkBurst(originX: number, originY: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (this.rand() - 0.5) * Math.PI * 1.35 + Math.PI * 0.5;
      const speed = 35 + this.rand() * 125;
      this.sparks.push({
        x: originX + (this.rand() - 0.5) * 18,
        y: originY + (this.rand() - 0.5) * 6,
        vx: Math.cos(angle) * speed * 0.75,
        vy: Math.sin(angle) * speed * 0.55 - 18,
        life: 0,
        maxLife: 0.45 + this.rand() * 0.75,
        hot: this.rand() > 0.38
      });
    }
  }

  private spawnArterialExplosion(_t: number, count: number): void {
    const cx = this.stageCanvas.width * 0.5;
    const cy = 114;
    const palette = ['#420206', '#6e050b', '#9e0a14', '#cf1320', '#f52c3a', '#ff5964'];

    for (let i = 0; i < count; i++) {
      // Directed outward along the diagonal slash plane + toward camera edges
      const spread = (this.rand() - 0.5) * Math.PI * 1.95;
      const speed = 42 + this.rand() * 185;
      const size = this.rand() > 0.78 ? 4 : this.rand() > 0.4 ? 3 : 2;
      this.gore.push({
        x: cx + (this.rand() - 0.5) * 32,
        y: cy + (this.rand() - 0.5) * 18,
        vx: Math.cos(spread) * speed,
        vy: Math.sin(spread) * speed - 48,
        size,
        color: palette[Math.floor(this.rand() * palette.length)],
        life: 0,
        maxLife: 0.85 + this.rand() * 1.25,
        hitVisor: speed > 150 && this.rand() > 0.45
      });
    }
  }

  private spawnLensSplats(bornAt: number): void {
    const spots: readonly [number, number, number][] = [
      [0.16, 0.24, 15],
      [0.29, 0.41, 11],
      [0.45, 0.26, 18],
      [0.61, 0.33, 16],
      [0.78, 0.23, 14],
      [0.86, 0.46, 12],
      [0.21, 0.66, 13],
      [0.39, 0.61, 15],
      [0.67, 0.63, 17],
      [0.82, 0.71, 11],
      [0.52, 0.49, 10]
    ];
    for (let i = 0; i < spots.length; i++) {
      const [nx, ny, radius] = spots[i];
      this.lensSplats.push({
        nx,
        ny,
        radius,
        dripLen: 4,
        dripSpeed: 10 + (i % 4) * 5,
        alpha: 0.92,
        bornAt,
        seed: i * 19 + 7
      });
    }
  }

  private updateParticles(dt: number, t: number): void {
    // Slow-motion time dilation factor right during the crimson bisection (7.86s .. 8.38s)!
    const timeScale =
      t >= SLICE_IMPACT_SEC && t < 8.38 ? 0.34 : t >= 8.38 && t < 8.65 ? 0.75 : 1.0;
    const effDt = dt * timeScale;
    const floorY = 186;

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy += 260 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y >= floorY) {
        s.y = floorY;
        s.vy = -Math.abs(s.vy) * 0.42;
        s.vx *= 0.72;
      }
    }

    for (let i = this.gore.length - 1; i >= 0; i--) {
      const g = this.gore[i];
      g.life += effDt;
      if (g.life >= g.maxLife) {
        this.gore.splice(i, 1);
        continue;
      }
      g.vy += 235 * effDt;
      g.x += g.vx * effDt;
      g.y += g.vy * effDt;
      if (g.y >= floorY + 6) {
        g.y = floorY + 6;
        g.vy = 0;
        g.vx *= 0.3;
      }
    }

    for (let i = 0; i < this.lensSplats.length; i++) {
      const sp = this.lensSplats[i];
      sp.dripLen = Math.min(58, sp.dripLen + sp.dripSpeed * dt);
      if (t > ACT3_END_SEC) {
        sp.alpha = Math.max(0.28, sp.alpha - dt * 0.18);
      }
    }
  }

  // ===========================================================================
  // HIGH-DEFINITION PIXEL-ART STAGE RENDERER (ACTS 1, 2, 3 & 4)
  // ===========================================================================

  private renderStage(t: number): void {
    const ctx = this.stageCtx;
    const w = this.stageCanvas.width;
    const h = this.stageCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Compute pixel-art camera shake offset for visceral impact
    let sx = 0;
    let sy = 0;
    if (t >= 6.22 && t < 6.52) {
      const m = (1 - (t - 6.22) / 0.3) * 5;
      sx = Math.round(Math.sin(t * 78) * m);
      sy = Math.round(Math.cos(t * 92) * m);
    } else if (t >= SLICE_IMPACT_SEC && t < 8.95) {
      const m = (1 - (t - SLICE_IMPACT_SEC) / (8.95 - SLICE_IMPACT_SEC)) * 9.5;
      sx = Math.round(Math.sin(t * 88) * m);
      sy = Math.round(Math.cos(t * 104) * m);
    } else if (t >= 9.1 && t < 9.6) {
      const m = (1 - (t - 9.1) / 0.5) * 3.5;
      sy = Math.round(Math.abs(Math.sin(t * 42)) * m);
    } else if (t >= ACT3_END_SEC && t < 11.9) {
      const m = Math.sin(Math.min(1, (t - ACT3_END_SEC) / 1.4) * Math.PI) * 5.5;
      sx = Math.round(Math.sin(t * 74) * m);
      sy = Math.round(Math.cos(t * 86) * m);
    }

    ctx.save();
    ctx.translate(sx, sy);

    if (t < ACT2_END_SEC) {
      this.renderActs1And2WideCathedral(ctx, w, h, t);
    } else if (t < ACT3_END_SEC) {
      this.renderAct3CloseUpBisection(ctx, w, h, t);
    } else {
      this.renderAct4BattleRoar(ctx, w, h, t);
    }

    // Active electric sparks (Act 2)
    this.drawSparks(ctx);

    // Active arterial gore spray (Act 3 & 4)
    this.drawGoreParticles(ctx);

    ctx.restore();

    // Camera Visor Arterial Blood Splatter (unshaken, stuck directly to player's helmet glass!)
    this.drawLensBloodOverlay(ctx, w, h, t);

    // Tactical VHF Radio Comms Monitor & Cinematic Subtitles (Acts 1–3)
    this.drawCinematicCommsAndSubtitles(ctx, w, h, t);
  }

  /**
   * ACTS 1 & 2 (0.0s – 6.5s):
   * Composited directly over the live 2.5D raycasted Level 4 Obsidian Cathedral!
   * Features Mateo Reyes in full HD pixel-art standing ahead on the obsidian tiles,
   * turning excitedly in Act 1, then paralyzed in Act 2 as blackout + red strobes hit
   * and Overlord Malakor's colossal horned silhouette descends behind him!
   */
  private renderActs1And2WideCathedral(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    const cx = Math.floor(w * 0.5);
    const isAct2 = t >= ACT1_END_SEC;
    const strobe = isAct2 ? this.computeStrobeIntensity(t) : 0;

    // 1. Atmospheric lighting veil over the 3D raycasted cathedral
    if (!isAct2) {
      // Warm golden-cyan extraction beacon cone illuminating Mateo at the threshold
      const grad = ctx.createRadialGradient(cx, 128, 12, cx, 128, 138);
      grad.addColorStop(0, 'rgba(255, 224, 165, 0.17)');
      grad.addColorStop(0.55, 'rgba(72, 210, 195, 0.06)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
      ctx.fillStyle = grad;
      ctx.fillRect(-10, -10, w + 20, h + 20);
    } else {
      // Sudden icy blackout at 3.5s + strobe emergency red wash
      const blackoutDepth = t < 3.92 ? 0.76 : 0.66 - strobe * 0.22;
      ctx.fillStyle = `rgba(3, 2, 7, ${blackoutDepth.toFixed(3)})`;
      ctx.fillRect(-10, -10, w + 20, h + 20);

      if (strobe > 0.02) {
        const sGrad = ctx.createRadialGradient(cx, 38, 10, cx, 108, 185);
        sGrad.addColorStop(0, `rgba(255, 28, 44, ${(strobe * 0.42).toFixed(3)})`);
        sGrad.addColorStop(0.6, `rgba(150, 8, 22, ${(strobe * 0.24).toFixed(3)})`);
        sGrad.addColorStop(1, 'rgba(20, 0, 4, 0)');
        ctx.fillStyle = sGrad;
        ctx.fillRect(-10, -10, w + 20, h + 20);

        // Twin emergency strobe beacon housings on upper cathedral pillars
        this.px(ctx, cx - 122, 34, 8, 4, '#2a0c12');
        this.px(ctx, cx + 114, 34, 8, 4, '#2a0c12');
        this.px(ctx, cx - 120, 35, 4, 3, strobe > 0.45 ? '#ff9aa6' : '#ff2438');
        this.px(ctx, cx + 116, 35, 4, 3, strobe > 0.45 ? '#ff9aa6' : '#ff2438');
      }
    }

    // Sliding heavy blast door lateral jaws retracting in first 0.55s of Act 1
    if (t < 0.62) {
      const openFrac = this.easeOutCubic(t / 0.62);
      const jawW = Math.round((1 - openFrac) * (w * 0.52));
      if (jawW > 1) {
        this.px(ctx, 0, 0, jawW, h, '#191d24');
        this.px(ctx, jawW - 6, 0, 6, h, '#38414f');
        this.px(ctx, jawW - 2, 0, 2, h, '#d99b26');
        this.px(ctx, w - jawW, 0, jawW, h, '#191d24');
        this.px(ctx, w - jawW, 0, 6, h, '#38414f');
        this.px(ctx, w - jawW, 0, 2, h, '#d99b26');
      }
    }

    // Vertical camera pitch shift reflected in 2D character anchor so 2D & 3D stay locked together!
    let pitchShiftPx = 0;
    if (t >= 4.45) {
      const upFrac =
        t < 5.75
          ? this.easeInOutCubic((t - 4.45) / 1.3)
          : 1 - 0.52 * this.easeInOutCubic((t - 5.75) / 0.75);
      pitchShiftPx = Math.round(upFrac * 26);
    }

    const floorBaseY = 172 + pitchShiftPx;

    // 2. Act 2 (4.55s–6.5s): Colossal Silhouette of OVERLORD MALAKOR descending behind Mateo!
    if (t >= 4.52) {
      const descendRaw = Math.min(1, (t - 4.52) / 1.72);
      const descendEased =
        descendRaw < 0.86
          ? descendRaw * 0.88
          : 0.757 + this.easeInCubic((descendRaw - 0.86) / 0.14) * 0.243;
      const malakorFeetY = Math.round(-28 + descendEased * (floorBaseY - 6 + 28));
      this.drawColossalMalakorSilhouette(ctx, cx, malakorFeetY, t, strobe, descendRaw >= 0.98);
    }

    // 3. High-Definition Pixel-Art Corporal Mateo Reyes in Foreground
    const trembleX =
      isAct2 && t >= 4.55 ? (Math.floor(t * 28) % 2 === 0 ? -1 : 1) : 0;
    this.drawMateoFullBodyWide(ctx, cx + trembleX, floorBaseY, t, isAct2, strobe);
  }

  /**
   * Draws Colossal Overlord Malakor descending from the upper cathedral darkness behind Mateo (Act 2).
   */
  private drawColossalMalakorSilhouette(
    ctx: CanvasRenderingContext2D,
    cx: number,
    feetY: number,
    t: number,
    strobe: number,
    landed: boolean
  ): void {
    const bodyCol = '#09050c';
    const armorShd = '#140b1c';
    const rimCol = strobe > 0.22 ? '#7a1224' : '#260c18';
    const hotRim = strobe > 0.45 ? '#d9233c' : '#4a1020';
    const topY = feetY - 148;

    // Oppressive dark abyssal aura cloud around Malakor
    const aura = ctx.createRadialGradient(cx, topY + 66, 12, cx, topY + 72, 92);
    aura.addColorStop(0, 'rgba(8, 2, 12, 0.92)');
    aura.addColorStop(0.65, 'rgba(18, 4, 16, 0.55)');
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(cx - 98, topY - 24, 196, 186);

    // Massive digitigrade legs & armored greaves
    this.px(ctx, cx - 34, feetY - 52, 22, 52, bodyCol);
    this.px(ctx, cx + 12, feetY - 52, 22, 52, bodyCol);
    this.px(ctx, cx - 36, feetY - 10, 26, 10, armorShd);
    this.px(ctx, cx + 10, feetY - 10, 26, 10, armorShd);

    // Colossal V-tapered biomechanical torso & dorsal spines
    this.px(ctx, cx - 44, topY + 34, 88, 42, bodyCol);
    this.px(ctx, cx - 32, topY + 74, 64, 26, bodyCol);
    this.px(ctx, cx - 56, topY + 26, 26, 24, armorShd); // Left pauldrons
    this.px(ctx, cx + 30, topY + 26, 26, 24, armorShd); // Right pauldrons

    // Jagged dorsal shoulder spires
    this.px(ctx, cx - 54, topY + 10, 8, 18, bodyCol);
    this.px(ctx, cx - 44, topY + 16, 7, 14, bodyCol);
    this.px(ctx, cx + 46, topY + 10, 8, 18, bodyCol);
    this.px(ctx, cx + 37, topY + 16, 7, 14, bodyCol);

    // Crimson strobe rim highlights along shoulders & horns
    this.px(ctx, cx - 56, topY + 26, 24, 2, hotRim);
    this.px(ctx, cx + 32, topY + 26, 24, 2, hotRim);

    // Horned abyssal skull crown
    this.px(ctx, cx - 17, topY + 12, 34, 26, bodyCol);
    // Sweeping curved obsidian horns (left & right)
    this.px(ctx, cx - 32, topY + 6, 16, 9, bodyCol);
    this.px(ctx, cx - 44, topY - 4, 14, 11, bodyCol);
    this.px(ctx, cx - 50, topY - 16, 9, 13, bodyCol);
    this.px(ctx, cx - 50, topY - 16, 3, 12, hotRim);

    this.px(ctx, cx + 16, topY + 6, 16, 9, bodyCol);
    this.px(ctx, cx + 30, topY - 4, 14, 11, bodyCol);
    this.px(ctx, cx + 41, topY - 16, 9, 13, bodyCol);
    this.px(ctx, cx + 47, topY - 16, 3, 12, hotRim);

    // 4 Blazing Furnace-Crimson Eyes piercing the pitch-black cathedral!
    const eyeGlow = Math.min(1, Math.max(0, (t - 4.75) / 0.6));
    if (eyeGlow > 0.05) {
      ctx.fillStyle = `rgba(255, 24, 48, ${(0.36 * eyeGlow).toFixed(2)})`;
      ctx.fillRect(cx - 18, topY + 19, 36, 10);
      // Primary eyes
      this.px(ctx, cx - 11, topY + 23, 6, 3, '#ff2638');
      this.px(ctx, cx + 5, topY + 23, 6, 3, '#ff2638');
      this.px(ctx, cx - 9, topY + 24, 3, 1, '#fff0b8');
      this.px(ctx, cx + 6, topY + 24, 3, 1, '#fff0b8');
      // Upper auxiliary demonic eyes
      this.px(ctx, cx - 14, topY + 19, 4, 2, '#ff4d5e');
      this.px(ctx, cx + 10, topY + 19, 4, 2, '#ff4d5e');
    }

    // Glowing magma rib-fissures in chest core
    if (t >= 5.1) {
      const coreCol = strobe > 0.35 ? '#ff5938' : '#b81d2a';
      this.px(ctx, cx - 4, topY + 46, 8, 16, '#470912');
      this.px(ctx, cx - 2, topY + 48, 4, 12, coreCol);
      this.px(ctx, cx - 18, topY + 48, 10, 2, rimCol);
      this.px(ctx, cx + 8, topY + 48, 10, 2, rimCol);
      this.px(ctx, cx - 15, topY + 55, 9, 2, rimCol);
      this.px(ctx, cx + 6, topY + 55, 9, 2, rimCol);
    }

    // Massive clawed arms + Serrated Biomechanical Hell-Blade at his right side
    this.px(ctx, cx - 64, topY + 48, 16, 46, bodyCol);
    this.px(ctx, cx + 48, topY + 48, 16, 46, bodyCol);

    // Hell-Blade silhouette with igniting crimson rune edge (right hand)
    const bladeX = cx + 56;
    const bladeY = topY + 62;
    this.px(ctx, bladeX, bladeY, 10, 58, '#16111c');
    this.px(ctx, bladeX + 10, bladeY + 6, 4, 48, hotRim);
    // Serrated teeth
    for (let k = 0; k < 5; k++) {
      this.px(ctx, bladeX + 12, bladeY + 8 + k * 9, 4, 4, '#ff334b');
    }

    // Tectonic landing dust shockwave ring at 6.22s
    if (landed) {
      const lt = Math.min(1, (t - 6.22) / 0.3);
      const spread = Math.round(44 + lt * 64);
      ctx.fillStyle = `rgba(210, 175, 165, ${(0.35 * (1 - lt)).toFixed(2)})`;
      ctx.fillRect(cx - spread, feetY - 4, spread * 2, 4);
    }
  }

  /**
   * Draws High-Definition Pixel-Art Corporal Mateo Reyes (~74px tall) in Acts 1 & 2.
   * - 0.00s..0.32s: Back-3/4 pose turning away from an extraction junction panel
   * - 0.32s..0.56s: Mid-turn 3/4 profile spotting the player
   * - 0.56s..3.50s: Full front hopeful pose, waving arm overhead & talking excitedly into boom mic
   * - 3.50s..4.55s: Frozen in dark shock, breath misting in icy air
   * - 4.55s..6.50s: Paralyzed terror looking straight UP at Malakor descending behind him!
   */
  private drawMateoFullBodyWide(
    ctx: CanvasRenderingContext2D,
    cx: number,
    feetY: number,
    t: number,
    isAct2: boolean,
    strobe: number
  ): void {
    const breathe = !isAct2 ? Math.round(Math.sin(t * 7.5)) : 0;
    const topY = feetY - 74 + breathe;

    // Palette shifts between Act 1 warm floodlight & Act 2 dark blackout + crimson strobe rim
    const dark = isAct2;
    const jktMain = dark ? '#131d26' : '#263847';
    const jktHi = dark ? (strobe > 0.3 ? '#6b1c2c' : '#1d2b38') : '#385266';
    const jktShd = dark ? '#0b1016' : '#18242e';
    const pantsCol = dark ? '#11161c' : '#222b33';
    const skinMid = dark ? (strobe > 0.35 ? '#b57474' : '#856b5c') : '#cc8c63';
    const skinShd = dark ? '#543c36' : '#9c6240';
    const capCol = dark ? '#141d24' : '#273642';
    const goggleCyan = dark ? (strobe > 0.4 ? '#ff6b7a' : '#32a898') : '#4ef2c2';
    const rankGold = dark ? '#8c6326' : '#f0b254';

    // Ground contact shadow on obsidian floor
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.fillRect(cx - 16, feetY - 2, 32, 4);

    // Combat Boots & Tactical Trousers
    this.px(ctx, cx - 11, feetY - 8, 8, 8, '#121518');
    this.px(ctx, cx + 3, feetY - 8, 8, 8, '#121518');
    this.px(ctx, cx - 10, feetY - 26, 8, 18, pantsCol);
    this.px(ctx, cx + 2, feetY - 26, 8, 18, pantsCol);
    // Knee pads
    this.px(ctx, cx - 10, feetY - 17, 7, 4, jktShd);
    this.px(ctx, cx + 3, feetY - 17, 7, 4, jktShd);

    // Pose 0 (0.0s..0.34s): Turning around from back/side view
    if (t < 0.34) {
      // Back of UAC Comms Jacket & radio backpack unit
      this.px(ctx, cx - 13, topY + 24, 26, 24, jktMain);
      this.px(ctx, cx - 8, topY + 27, 16, 15, '#1b242b'); // Field radio pack
      this.px(ctx, cx + 5, topY + 23, 2, 10, '#627380'); // Whip antenna
      this.px(ctx, cx + 5, topY + 22, 2, 2, '#4ef2c2');
      // Back of head & cap
      this.px(ctx, cx - 8, topY + 6, 16, 14, capCol);
      this.px(ctx, cx - 7, topY + 16, 14, 5, '#201815');
      return;
    }

    // Torso: UAC Field Comms Jacket + Tactical Belt + Chest PTT Rig
    this.px(ctx, cx - 14, topY + 24, 28, 24, jktMain);
    this.px(ctx, cx - 12, topY + 24, 24, 3, jktHi);
    this.px(ctx, cx - 4, topY + 26, 8, 20, jktShd); // Inner dark tee & zip
    this.px(ctx, cx - 13, topY + 45, 26, 4, '#161a1f'); // Tactical belt
    this.px(ctx, cx - 2, topY + 45, 4, 3, rankGold); // Belt buckle
    // Corporal gold stripes on sleeve & green radio LED on chest
    this.px(ctx, cx - 14, topY + 29, 3, 2, rankGold);
    this.px(ctx, cx + 5, topY + 31, 3, 2, dark ? '#ff3b4e' : '#58f2c8');
    // Slung compact carbine across hip
    this.px(ctx, cx - 10, topY + 38, 20, 4, '#181e24');

    const turnOffset = t < 0.56 ? 2 : 0;

    // Left Arm (pressing ear headset PTT in Act 1; dropping helplessly in Act 2)
    if (!isAct2) {
      this.px(ctx, cx - 19, topY + 20, 6, 14, jktMain);
      this.px(ctx, cx - 16, topY + 15, 4, 6, skinMid); // Hand holding headset earpiece
    } else {
      this.px(ctx, cx - 18, topY + 26, 5, 18, jktMain);
      this.px(ctx, cx - 18, topY + 43, 4, 4, skinMid);
    }

    // Right Arm (excitedly waving overhead in Act 1; frozen tense at side in Act 2)
    if (!isAct2 && t >= 0.56) {
      const waveX = Math.round(Math.sin(t * 11.5) * 4);
      this.px(ctx, cx + 13, topY + 12, 6, 15, jktHi);
      this.px(ctx, cx + 14 + waveX, topY + 3, 5, 10, jktHi);
      this.px(ctx, cx + 14 + waveX, topY - 1, 5, 5, skinMid); // Waving hand!
    } else {
      this.px(ctx, cx + 13, topY + 26, 5, 18, jktHi);
      this.px(ctx, cx + 14, topY + 43, 4, 4, skinMid);
    }

    // Head & Facial Expression
    const lookingUp = isAct2 && t >= 4.55;
    const headY = topY + (lookingUp ? 5 : 6);

    // Neck
    this.px(ctx, cx - 4, topY + 20, 8, 5, skinShd);
    // Face block
    this.px(ctx, cx - 8 + turnOffset, headY + 4, 16, 13, skinMid);
    this.px(ctx, cx - 6 + turnOffset, headY + 15, 12, 3, skinShd); // Rugged stubble jaw

    if (!lookingUp) {
      // Cap & Raised Cyan Tech Goggles
      this.px(ctx, cx - 9 + turnOffset, headY - 1, 18, 6, capCol);
      this.px(ctx, cx - 9 + turnOffset, headY + 4, 18, 2, '#11181f'); // Brim
      this.px(ctx, cx - 7 + turnOffset, headY + 1, 5, 3, goggleCyan);
      this.px(ctx, cx + 2 + turnOffset, headY + 1, 5, 3, goggleCyan);

      // Eyes & Talking/Shocked Mouth
      if (!isAct2) {
        this.px(ctx, cx - 5 + turnOffset, headY + 8, 3, 2, '#ffffff');
        this.px(ctx, cx + 2 + turnOffset, headY + 8, 3, 2, '#ffffff');
        this.px(ctx, cx - 4 + turnOffset, headY + 8, 2, 2, '#141a20');
        this.px(ctx, cx + 3 + turnOffset, headY + 8, 2, 2, '#141a20');

        // Animated shouting mouth synced to Act 1 dialogue
        const mouthOpen = t >= 0.62 && t < 3.42 && Math.sin(t * 28) > -0.2;
        if (mouthOpen) {
          this.px(ctx, cx - 3 + turnOffset, headY + 12, 6, 3, '#2b0e10');
          this.px(ctx, cx - 2 + turnOffset, headY + 12, 4, 1, '#fff5e8');
        } else {
          this.px(ctx, cx - 3 + turnOffset, headY + 13, 6, 1, '#fff5e8');
        }
      } else {
        // 3.5s..4.55s: Wide frozen eyes in sudden blackout + cold breath puff!
        this.px(ctx, cx - 6, headY + 7, 4, 3, '#f5f2eb');
        this.px(ctx, cx + 2, headY + 7, 4, 3, '#f5f2eb');
        this.px(ctx, cx - 4, headY + 8, 2, 2, '#101418');
        this.px(ctx, cx + 3, headY + 8, 2, 2, '#101418');
        this.px(ctx, cx - 2, headY + 13, 4, 2, '#240d10');

        // Freezing air breath vapor mist
        const mistA = Math.max(0, Math.sin((t - 3.6) * 3.8) * 0.36);
        if (mistA > 0.04) {
          ctx.fillStyle = `rgba(205, 235, 255, ${mistA.toFixed(2)})`;
          ctx.fillRect(cx + 4, headY + 11, 7, 4);
          ctx.fillRect(cx + 9, headY + 9, 6, 4);
        }
      }
    } else {
      // Looking straight UP in paralyzed horror (4.55s..6.50s)!
      // Cap pushed back on crown, chin & throat exposed, wide eyes rolled upward toward ceiling
      this.px(ctx, cx - 9, headY - 2, 18, 4, capCol);
      this.px(ctx, cx - 7, headY - 1, 5, 2, goggleCyan);
      this.px(ctx, cx + 2, headY - 1, 5, 2, goggleCyan);

      // Wide upward-staring whites of eyes
      this.px(ctx, cx - 6, headY + 5, 4, 4, '#ffffff');
      this.px(ctx, cx + 2, headY + 5, 4, 4, '#ffffff');
      this.px(ctx, cx - 5, headY + 5, 2, 2, '#0d1117'); // Pupils pinned at top edge!
      this.px(ctx, cx + 3, headY + 5, 2, 2, '#0d1117');

      // Trembling open jaw + cold sweat droplets
      this.px(ctx, cx - 3, headY + 11, 6, 3, '#1f090c');
      this.px(ctx, cx + 6, headY + 8, 1, 3, '#9cf6ff');
    }

    // Boom microphone across left cheek
    this.px(ctx, cx - 10, headY + 8, 3, 5, '#2b363d');
    this.px(ctx, cx - 8, headY + 12, 5, 1, '#2b363d');
  }

  /**
   * ACT 3 (6.5s – 10.5s) — "EL CORTE EN DOS":
   * Detailed 9-Pose Frame-by-Frame Procedural Pixel-Art Medium/Close-Up Sequence!
   *  - Pose 0 (6.50–6.80s): Malakor's 4-taloned obsidian gauntlet lunges & clamps Mateo's shoulder
   *  - Pose 1 (6.80–7.18s): Mateo hoisted dangling off the floor, clawing desperately at talons
   *  - Pose 2 (7.18–7.56s): Malakor raises his serrated biomechanical Hell-Blade high; runes ignite
   *  - Pose 3 (7.56–7.86s): Pre-strike plasma-arc apex; Mateo screams one final warning
   *  - Pose 4 (7.86–8.04s): SLOW-MO CRIMSON IMPACT FLASH — Blinding diagonal slash cleaves torso!
   *  - Pose 5 (8.04–8.46s): Slow-motion clean bisection — halves drift apart with anatomical gore & jets
   *  - Pose 6 (8.46–8.98s): Arterial blood explosion; cap flies loose, cyan goggles crack dark
   *  - Pose 7 (8.98–9.42s): Both severed halves tumble downward as Malakor releases his bloodied claw
   *  - Pose 8 (9.42–10.50s): Both halves collapsed heavily on the obsidian floor in a spreading blood pool
   */
  private renderAct3CloseUpBisection(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    const cx = Math.floor(w * 0.5);

    // Pose 4 (7.86s..8.04s): HIGH-CONTRAST CRIMSON SLOW-MOTION IMPACT FRAME!
    const isImpactFlash = t >= SLICE_IMPACT_SEC && t < 8.04;
    if (isImpactFlash) {
      const flashSub = (t - SLICE_IMPACT_SEC) / (8.04 - SLICE_IMPACT_SEC);
      // First 55ms stark white-crimson inversion, then deep blood-crimson silhouette frame!
      ctx.fillStyle = flashSub < 0.32 ? '#fff0f2' : '#5e040e';
      ctx.fillRect(-16, -16, w + 32, h + 32);

      const silCol = flashSub < 0.32 ? '#140206' : '#070205';
      // Stark silhouette of Malakor towering over Mateo
      this.px(ctx, cx - 72, 18, 144, 168, silCol);
      this.px(ctx, cx - 94, 4, 26, 36, silCol); // Left horn
      this.px(ctx, cx + 68, 4, 26, 36, silCol); // Right horn

      // Blazing white-crimson diagonal Hell-Blade slash beam cleaving across entire frame!
      ctx.save();
      ctx.strokeStyle = flashSub < 0.32 ? '#ff122a' : '#ffffff';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(w * 0.86, 18);
      ctx.lineTo(w * 0.14, 188);
      ctx.stroke();

      ctx.strokeStyle = '#ff384c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(w * 0.9, 10);
      ctx.lineTo(w * 0.1, 196);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // 1. Gothic-Industrial Obsidian Cathedral Close-Up Backdrop
    this.drawCloseUpCathedralBackdrop(ctx, w, h, t);

    // Determine exact animation pose index (0..8)
    let pose = 0;
    if (t < 6.8) pose = 0;
    else if (t < 7.18) pose = 1;
    else if (t < 7.56) pose = 2;
    else if (t < SLICE_IMPACT_SEC) pose = 3;
    else if (t < 8.46) pose = 5;
    else if (t < 8.98) pose = 6;
    else if (t < 9.42) pose = 7;
    else pose = 8;

    // 2. Render Overlord Malakor's Towering Upper Body & Serrated Biomechanical Hell-Blade
    const bladeState: 'low' | 'raising' | 'apex' | 'cleaved' =
      pose <= 1 ? 'low' : pose === 2 ? 'raising' : pose === 3 ? 'apex' : 'cleaved';
    const clawReleasing = pose >= 7;
    this.drawMalakorCloseUpTorso(ctx, cx, t, bladeState, clawReleasing, pose >= 5);

    // 3. Render Mateo Reyes in Close-Up: Either Struggling Intact (Poses 0..3) OR Bisected in Two (Poses 5..8)!
    if (pose <= 3) {
      this.drawMateoCloseUpIntact(ctx, cx, t, pose as 0 | 1 | 2 | 3);
    } else {
      this.drawMateoCloseUpBisected(ctx, cx, t, pose as 5 | 6 | 7 | 8);
    }

    // 4. Lingering diagonal crimson plasma-slash trail right after the cut (8.04s..8.62s)
    if (t >= 8.04 && t < 8.62) {
      const trailAlpha = 1 - (t - 8.04) / 0.58;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 64, 84, ${(trailAlpha * 0.88).toFixed(2)})`;
      ctx.lineWidth = Math.max(1, Math.round(5 * trailAlpha));
      ctx.beginPath();
      ctx.moveTo(cx + 96, 36);
      ctx.lineTo(cx - 98, 172);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 235, 220, ${(trailAlpha * 0.72).toFixed(2)})`;
      ctx.lineWidth = Math.max(1, Math.round(2 * trailAlpha));
      ctx.beginPath();
      ctx.moveTo(cx + 88, 42);
      ctx.lineTo(cx - 90, 166);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCloseUpCathedralBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    const cx = Math.floor(w * 0.5);
    // Deep abyssal obsidian void gradient
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#07040c');
    bg.addColorStop(0.58, '#140713');
    bg.addColorStop(1, '#09050a');
    ctx.fillStyle = bg;
    ctx.fillRect(-16, -16, w + 32, h + 32);

    // Fluted obsidian cathedral pillars framing left & right
    for (const pxOff of [-148, -112, 104, 140]) {
      this.px(ctx, cx + pxOff, 0, 16, 182, '#100c18');
      this.px(ctx, cx + pxOff + 14, 0, 3, 182, '#281326');
    }

    // Swirling crimson dimensional portal glow in the deep altar background
    const pulse = 0.22 + 0.08 * Math.sin(t * 6.5);
    const rift = ctx.createRadialGradient(cx, 88, 10, cx, 94, 128);
    rift.addColorStop(0, `rgba(185, 16, 38, ${pulse.toFixed(2)})`);
    rift.addColorStop(0.6, 'rgba(68, 8, 28, 0.25)');
    rift.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rift;
    ctx.fillRect(0, 0, w, h);

    // Cathedral carved obsidian floor tiles (y >= 178)
    this.px(ctx, -16, 178, w + 32, h - 162, '#110d16');
    this.px(ctx, -16, 178, w + 32, 2, '#2e1a29');
    for (let gx = -12; gx < w + 16; gx += 28) {
      this.px(ctx, gx, 180, 2, 36, '#1b1424');
    }
  }

  /**
   * Draws Overlord Malakor in rich biomechanical pixel-art close-up behind Mateo (Act 3).
   */
  private drawMalakorCloseUpTorso(
    ctx: CanvasRenderingContext2D,
    cx: number,
    t: number,
    bladeState: 'low' | 'raising' | 'apex' | 'cleaved',
    clawOpen: boolean,
    bloodied: boolean
  ): void {
    const obsDark = '#0c0812';
    const obsMid = '#1b1226';
    const obsRim = '#4c182e';
    const fleshBio = '#3b0e1b';
    const hotRune = '#ff2e46';

    // Massive biomechanical torso & rib-armor towering from top of frame
    this.px(ctx, cx - 68, 22, 136, 156, obsDark);
    this.px(ctx, cx - 58, 28, 116, 110, obsMid);

    // Pauldron armor plates & jagged obsidian spikes
    this.px(ctx, cx - 92, 20, 34, 42, obsMid);
    this.px(ctx, cx - 92, 20, 34, 3, obsRim);
    this.px(ctx, cx - 86, 2, 12, 20, obsDark);
    this.px(ctx, cx + 58, 20, 34, 42, obsMid);
    this.px(ctx, cx + 58, 20, 34, 3, obsRim);
    this.px(ctx, cx + 74, 2, 12, 20, obsDark);

    // Ribbed biomechanical chest core & magma sternum furnace
    for (let r = 0; r < 4; r++) {
      const ry = 54 + r * 14;
      this.px(ctx, cx - 44, ry, 32, 7, fleshBio);
      this.px(ctx, cx + 12, ry, 32, 7, fleshBio);
      this.px(ctx, cx - 44, ry, 32, 2, obsRim);
      this.px(ctx, cx + 12, ry, 32, 2, obsRim);
    }
    this.px(ctx, cx - 10, 52, 20, 48, '#2b0610');
    this.px(ctx, cx - 6, 56, 12, 40, '#a81327');
    this.px(ctx, cx - 3, 60, 6, 30, '#ff6b4a');

    // Abyssal horned skull head looming right above Mateo!
    this.px(ctx, cx - 26, 4, 52, 42, obsDark);
    this.px(ctx, cx - 22, 8, 44, 34, obsMid);
    // Sweeping Great Horns with crimson rune ridges
    this.px(ctx, cx - 54, 4, 28, 14, obsDark);
    this.px(ctx, cx - 74, -6, 24, 14, obsDark);
    this.px(ctx, cx - 74, -6, 24, 3, hotRune);
    this.px(ctx, cx + 26, 4, 28, 14, obsDark);
    this.px(ctx, cx + 50, -6, 24, 14, obsDark);
    this.px(ctx, cx + 50, -6, 24, 3, hotRune);

    // Snarling fanged maw & 4 blazing furnace eyes
    this.px(ctx, cx - 14, 31, 28, 10, '#1f050a');
    for (let fx = -12; fx <= 10; fx += 5) {
      this.px(ctx, cx + fx, 31, 3, 4, '#d9c5b2');
      this.px(ctx, cx + fx, 38, 3, 3, '#b89f8d');
    }
    // Primary + Auxiliary Crimson Eyes
    this.px(ctx, cx - 17, 20, 10, 5, '#ff1e38');
    this.px(ctx, cx + 7, 20, 10, 5, '#ff1e38');
    this.px(ctx, cx - 14, 21, 5, 2, '#fff5bd');
    this.px(ctx, cx + 9, 21, 5, 2, '#fff5bd');
    this.px(ctx, cx - 21, 14, 7, 3, '#ff4d62');
    this.px(ctx, cx + 14, 14, 7, 3, '#ff4d62');

    // Malakor's Left Clawed Arm (reaching forward to clamp Mateo's shoulder, then releasing!)
    if (!clawOpen) {
      this.px(ctx, cx - 78, 56, 36, 26, obsMid);
      this.px(ctx, cx - 50, 70, 28, 22, '#251733');
    } else {
      // Blood-dripping open talons held wide after dropping Mateo's halves
      this.px(ctx, cx - 96, 62, 30, 32, obsMid);
      for (let c = 0; c < 4; c++) {
        this.px(ctx, cx - 98 + c * 7, 94, 4, 14, '#140c1c');
        if (bloodied) {
          this.px(ctx, cx - 98 + c * 7, 102, 4, 7, '#b80c18');
        }
      }
    }

    // Malakor's Right Biomechanical Arm & Gigantic Serrated Hell-Blade!
    if (bladeState === 'low') {
      this.px(ctx, cx + 62, 54, 26, 56, obsMid);
      this.drawHellBlade(ctx, cx + 76, 86, 'side', 0.3, false);
    } else if (bladeState === 'raising') {
      const p = Math.min(1, (t - 7.18) / 0.38);
      const armY = Math.round(44 - p * 26);
      this.px(ctx, cx + 56, armY, 28, 44, obsMid);
      this.drawHellBlade(ctx, cx + 66, armY - 36, 'raised', 0.4 + p * 0.6, false);
    } else if (bladeState === 'apex') {
      const quiver = Math.floor(t * 40) % 2;
      this.px(ctx, cx + 52 + quiver, 14, 30, 40, obsMid);
      this.drawHellBlade(ctx, cx + 56 + quiver, -24, 'apex', 1.0, false);
    } else {
      // 'cleaved': Swept diagonally down-left across the screen, drenched in arterial blood!
      this.px(ctx, cx - 32, 62, 92, 24, obsMid);
      this.drawHellBlade(ctx, cx - 96, 98, 'cleaved', 0.85, true);
    }
  }

  private drawHellBlade(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    orientation: 'side' | 'raised' | 'apex' | 'cleaved',
    runePower: number,
    bloodSoaked: boolean
  ): void {
    const steel = '#241c2e';
    const edge = runePower > 0.7 ? '#ff3b52' : '#8f1d2e';
    const core = runePower > 0.8 ? '#ffd89c' : '#ff5964';

    if (orientation === 'cleaved') {
      // Swept low-left horizontal/diagonal cleaver follow-through, dripping arterial blood
      this.px(ctx, x, y, 76, 18, steel);
      this.px(ctx, x - 12, y + 4, 16, 12, steel);
      this.px(ctx, x - 12, y + 15, 88, 4, edge);
      for (let i = 0; i < 6; i++) {
        this.px(ctx, x - 6 + i * 13, y + 18, 6, 4, '#ff2638');
        this.px(ctx, x + i * 12, y + 8, 5, 3, core);
        if (bloodSoaked) {
          const drip = 5 + ((i * 7) % 11);
          this.px(ctx, x - 4 + i * 13, y + 14, 7, 6, '#9e0812');
          this.px(ctx, x - 2 + i * 13, y + 20, 3, drip, '#cf1320');
        }
      }
      return;
    }

    // Vertical / angled overhead massive serrated biomechanical cleaver
    const tilt = orientation === 'apex' ? -4 : 0;
    for (let seg = 0; seg < 7; seg++) {
      const bx = x + seg * tilt * 0.4;
      const by = y + seg * 10;
      this.px(ctx, bx, by, 18, 11, steel);
      this.px(ctx, bx - 4, by + 1, 5, 9, edge); // Razor plasma edge facing Mateo!
      this.px(ctx, bx - 6, by + 3, 3, 4, core); // Serrated biomechanical tooth
      if (runePower > 0.35 && seg >= 1 && seg <= 5) {
        this.px(ctx, bx + 6, by + 3, 5, 4, core);
      }
    }
  }

  /**
   * Draws Mateo Reyes intact in Medium Close-Up (~108px scale) during Poses 0..3 (6.50s..7.86s):
   * Clamped in Malakor's obsidian talons, hoisted off his boots, terrified & bathed in Hell-Blade glow.
   */
  private drawMateoCloseUpIntact(
    ctx: CanvasRenderingContext2D,
    cx: number,
    t: number,
    pose: 0 | 1 | 2 | 3
  ): void {
    const liftPx = pose === 0 ? Math.round(((t - 6.5) / 0.3) * 14) : 16;
    const struggleX = Math.floor(t * 26) % 2 === 0 ? -1 : 1;
    const mx = cx + struggleX;
    const torsoY = 104 - liftPx;
    const bladeRim = pose >= 2;

    // Legs kicking helplessly above floor
    const kick = Math.round(Math.sin(t * 24) * 4);
    this.px(ctx, mx - 16, torsoY + 46, 13, 34 + kick, '#1c242b');
    this.px(ctx, mx + 3, torsoY + 46, 13, 34 - kick, '#1c242b');
    this.px(ctx, mx - 17, torsoY + 76 + kick, 14, 10, '#0f1215');
    this.px(ctx, mx + 3, torsoY + 76 - kick, 14, 10, '#0f1215');

    // UAC Comms Engineer Jacket & Tactical Belt
    this.px(ctx, mx - 22, torsoY, 44, 46, '#233442');
    this.px(ctx, mx - 19, torsoY, 38, 5, '#354e61');
    this.px(ctx, mx - 7, torsoY + 4, 14, 40, '#162028');
    this.px(ctx, mx - 21, torsoY + 42, 42, 6, '#14171c');
    this.px(ctx, mx - 3, torsoY + 43, 6, 4, '#e8a948'); // Belt buckle
    this.px(ctx, mx - 22, torsoY + 10, 5, 3, '#e8a948'); // Corporal rank stripe
    this.px(ctx, mx + 9, torsoY + 12, 4, 3, '#58f2c8'); // Radio chest beacon

    // Hot crimson Hell-Blade rim-light along Mateo's right shoulder & cheek (Poses 2 & 3)
    if (bladeRim) {
      this.px(ctx, mx + 18, torsoY, 4, 42, '#e02840');
    }

    // Malakor's 4 Giant Obsidian Talons clamped tightly across Mateo's chest & left shoulder!
    for (let c = 0; c < 4; c++) {
      const cy = torsoY + 3 + c * 8;
      this.px(ctx, mx - 30, cy, 24, 6, '#0d0814');
      this.px(ctx, mx - 30, cy, 22, 2, '#5c1a30');
      this.px(ctx, mx - 7, cy + 1, 5, 4, '#1f1329'); // Sharp claw tip digging into jacket!
    }

    // Mateo's hands clawing desperately at Malakor's giant talons
    this.px(ctx, mx - 30, torsoY + 16, 10, 18, '#2b3e4f');
    this.px(ctx, mx - 23, torsoY + 12, 8, 8, '#cf9370');
    this.px(ctx, mx + 16, torsoY + 10, 10, 20, '#354e61');
    this.px(ctx, mx - 12, torsoY + 18, 9, 7, '#cf9370');

    // Mateo's Head, Raised Cyan Goggles (reflecting crimson blade!), Sweat & Screaming Mouth
    const headY = torsoY - 29;
    this.px(ctx, mx - 6, torsoY - 6, 12, 7, '#966245'); // Neck
    this.px(ctx, mx - 13, headY + 6, 26, 20, '#d69e7c'); // Pale terrified skin
    this.px(ctx, mx - 10, headY + 23, 20, 4, '#875840'); // Jaw stubble
    if (bladeRim) {
      this.px(ctx, mx + 10, headY + 6, 3, 19, '#ff4258'); // Crimson blade reflection on face
    }

    // Field Cap & Cyan Tech Goggles
    this.px(ctx, mx - 14, headY - 2, 28, 9, '#263542');
    this.px(ctx, mx - 14, headY + 6, 28, 3, '#131b22');
    const lensCol = bladeRim ? '#ff5970' : '#4ef2c2';
    this.px(ctx, mx - 11, headY + 1, 9, 4, '#151c22');
    this.px(ctx, mx + 2, headY + 1, 9, 4, '#151c22');
    this.px(ctx, mx - 10, headY + 2, 7, 2, lensCol);
    this.px(ctx, mx + 3, headY + 2, 7, 2, lensCol);

    // Wide terrified eyes & sweat beads
    this.px(ctx, mx - 10, headY + 11, 7, 5, '#ffffff');
    this.px(ctx, mx + 3, headY + 11, 7, 5, '#ffffff');
    this.px(ctx, mx - 7, headY + 12, 3, 3, '#121820');
    this.px(ctx, mx + 5, headY + 12, 3, 3, '#121820');
    this.px(ctx, mx + 10, headY + 10, 2, 3, '#a6f9ff');
    this.px(ctx, mx - 11, headY + 17, 2, 3, '#a6f9ff');

    // Screaming open mouth & bent headset boom mic
    this.px(ctx, mx - 5, headY + 18, 10, 6, '#26080c');
    this.px(ctx, mx - 4, headY + 18, 8, 2, '#f5ede2');
    this.px(ctx, mx - 3, headY + 22, 6, 2, '#a82834');
    this.px(ctx, mx - 16, headY + 12, 3, 8, '#2b363d');
    this.px(ctx, mx - 13, headY + 19, 8, 2, '#2b363d');
  }

  /**
   * Draws Mateo Reyes CLEANLY BISECTED IN TWO across Poses 5..8 (8.04s..10.50s):
   *  - Upper Torso + Head + Arms (cap knocking loose, goggles cracked dark) drifting/falling upper-left
   *  - Lower Waist + Tactical Belt + Legs collapsing downward-right
   *  - Detailed anatomical cross-section wound + pressurized arterial blood ribbons + floor blood pool
   */
  private drawMateoCloseUpBisected(
    ctx: CanvasRenderingContext2D,
    cx: number,
    t: number,
    pose: 5 | 6 | 7 | 8
  ): void {
    // Compute kinematic trajectories of Upper Half, Lower Half & Knocked-Off Field Cap
    let upX = cx;
    let upY = 88;
    let lowX = cx;
    let lowY = 114;
    let capX = cx - 14;
    let capY = 56;
    let onFloor = false;

    if (pose === 5) {
      // 8.04s..8.46s: Slow-motion separation! Clean gap widens from 4px to 22px
      const p = (t - 8.04) / 0.42;
      upX = Math.round(cx - p * 11);
      upY = Math.round(86 - p * 8);
      lowX = Math.round(cx + p * 8);
      lowY = Math.round(116 + p * 12);
      capX = Math.round(upX - 15 - p * 8);
      capY = Math.round(upY - 30 - p * 10);
    } else if (pose === 6) {
      // 8.46s..8.98s: Full-force arterial rupture & mid-air recoil
      const p = (t - 8.46) / 0.52;
      upX = Math.round(cx - 11 - p * 18);
      upY = Math.round(78 + p * p * 34);
      lowX = Math.round(cx + 8 + p * 12);
      lowY = Math.round(128 + p * p * 36);
      capX = Math.round(cx - 26 - p * 26);
      capY = Math.round(44 + p * p * 68);
    } else if (pose === 7) {
      // 8.98s..9.42s: Heavy gravity tumble to obsidian cathedral floor
      const p = (t - 8.98) / 0.44;
      upX = Math.round(cx - 29 - p * 12);
      upY = Math.round(112 + p * 46);
      lowX = Math.round(cx + 20 + p * 8);
      lowY = Math.min(158, Math.round(154 + p * 10));
      capX = Math.round(cx - 54 - p * 12);
      capY = Math.min(173, Math.round(112 + p * 64));
    } else {
      // 9.42s..10.50s: Both severed halves lying motionless on the blood-soaked obsidian floor
      onFloor = true;
      upX = cx - 42;
      upY = 158;
      lowX = cx + 28;
      lowY = 158;
      capX = cx - 72;
      capY = 173;
    }

    // Expanding dark arterial blood pool across the obsidian cathedral floor (y = 179)
    if (t >= 8.55) {
      const poolGrow = Math.min(1, (t - 8.55) / 1.45);
      const pw = Math.round(36 + poolGrow * 138);
      this.px(ctx, cx - (pw >> 1), 178, pw, 8, '#3b0206');
      this.px(ctx, cx - Math.round(pw * 0.38), 180, Math.round(pw * 0.76), 5, '#6e050c');
      this.px(ctx, cx - Math.round(pw * 0.2), 181, Math.round(pw * 0.4), 2, '#b80e1a');
    }

    // Pressurized arterial blood ribbons & spinal cords stretching between separating halves (Poses 5 & 6)
    if (pose === 5 || pose === 6) {
      ctx.save();
      ctx.strokeStyle = '#b80a14';
      ctx.lineWidth = pose === 5 ? 6 : 4;
      ctx.beginPath();
      ctx.moveTo(upX + 4, upY + 26);
      ctx.lineTo(lowX - 4, lowY + 4);
      ctx.stroke();

      ctx.strokeStyle = '#ff2a38';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(upX - 8, upY + 24);
      ctx.lineTo(lowX + 6, lowY + 6);
      ctx.stroke();
      ctx.restore();
    }

    // --- LOWER SEVERED HALF (Waist, Tactical Belt & Boots) ---
    if (!onFloor) {
      // Severed anatomical waist cross-section (top of lower half)
      this.px(ctx, lowX - 20, lowY, 40, 8, '#5e040a');
      this.px(ctx, lowX - 16, lowY + 1, 32, 5, '#b80e19');
      this.px(ctx, lowX - 3, lowY + 2, 6, 3, '#efe6dc'); // Severed lumbar spine gleam!

      this.px(ctx, lowX - 20, lowY + 7, 40, 7, '#14171c'); // Tactical belt
      this.px(ctx, lowX - 3, lowY + 8, 6, 4, '#e8a948');
      this.px(ctx, lowX - 17, lowY + 14, 14, 30, '#1c242b');
      this.px(ctx, lowX + 3, lowY + 14, 14, 28, '#1c242b');
      this.px(ctx, lowX - 18, lowY + 42, 15, 9, '#0e1114');
      this.px(ctx, lowX + 3, lowY + 40, 15, 9, '#0e1114');
    } else {
      // Collapsed sideways on the obsidian floor
      this.px(ctx, lowX - 16, 168, 48, 12, '#1a2229');
      this.px(ctx, lowX - 20, 168, 8, 12, '#7d0710'); // Bloody severed waist end
      this.px(ctx, lowX - 18, 171, 3, 4, '#e8dfd5'); // Bone
      this.px(ctx, lowX - 12, 167, 6, 13, '#14171c'); // Belt
      this.px(ctx, lowX + 26, 169, 12, 11, '#0e1114'); // Boots lying flat
    }

    // --- UPPER SEVERED HALF (Chest, Limp Outstretched Arm, Pale Face & Cracked Dark Goggles) ---
    if (!onFloor) {
      // Jacket chest & blood-drenched severed ribcage cross-section
      this.px(ctx, upX - 22, upY, 44, 26, '#233442');
      this.px(ctx, upX - 18, upY, 36, 4, '#354e61');
      this.px(ctx, upX - 22, upY + 8, 5, 3, '#e8a948');
      // Cauterized / bloody diagonal torso cut at bottom of upper half
      this.px(ctx, upX - 21, upY + 22, 42, 8, '#6e050d');
      this.px(ctx, upX - 17, upY + 24, 34, 5, '#cf111e');
      this.px(ctx, upX - 2, upY + 24, 5, 4, '#f0e7dd'); // Spine cross-section
      this.px(ctx, upX - 11, upY + 25, 4, 2, '#e6ded5'); // Rib tip

      // Outstretched limp arms
      this.px(ctx, upX - 34, upY + 4, 14, 10, '#233442');
      this.px(ctx, upX - 38, upY + 8, 6, 6, '#c48f74');
      this.px(ctx, upX + 20, upY + 6, 14, 10, '#2d4252');
      this.px(ctx, upX + 32, upY + 10, 6, 6, '#c48f74');

      // Bare head (cap blown off!), tousled dark hair, blood from mouth, eyes fading in shock
      const hy = upY - 26;
      this.px(ctx, upX - 13, hy + 4, 26, 20, '#c79882');
      this.px(ctx, upX - 14, hy - 1, 28, 7, '#1d1512'); // Dark wavy hair exposed!
      // Cracked goggles dangling askew on forehead (left lens shattered dark!)
      this.px(ctx, upX - 11, hy + 3, 9, 4, '#12171c');
      this.px(ctx, upX + 2, hy + 4, 9, 4, '#12171c');
      this.px(ctx, upX - 9, hy + 4, 4, 2, '#1f2b2a'); // Shattered dead lens
      this.px(ctx, upX + 4, hy + 5, 5, 2, '#2a7d72'); // Dimming lens

      // Shocked half-lidded eyes & blood trail from corner of mouth
      this.px(ctx, upX - 9, hy + 11, 6, 3, '#e8e2da');
      this.px(ctx, upX + 3, hy + 11, 6, 3, '#e8e2da');
      this.px(ctx, upX - 7, hy + 12, 2, 2, '#1a2026');
      this.px(ctx, upX + 5, hy + 12, 2, 2, '#1a2026');
      this.px(ctx, upX - 4, hy + 18, 8, 4, '#36060a');
      this.px(ctx, upX + 1, hy + 20, 3, 6, '#b80c16'); // Arterial trickle down chin
    } else {
      // Collapsed upper torso & lifeless head slumped on the obsidian tiles, one hand toward player
      this.px(ctx, upX - 18, 164, 38, 16, '#1f2e3b');
      this.px(ctx, upX + 16, 166, 9, 14, '#7d0710'); // Severed bloody torso end
      this.px(ctx, upX + 19, 170, 3, 3, '#e8dfd5');
      // Lifeless head & limp hand resting in blood pool
      this.px(ctx, upX - 32, 165, 16, 14, '#b38a78');
      this.px(ctx, upX - 33, 163, 16, 5, '#1d1512');
      this.px(ctx, upX - 28, 171, 4, 2, '#3a4247'); // Dead dark eyes
      this.px(ctx, upX - 14, 175, 12, 5, '#b38a78'); // Limp hand reaching forward
    }

    // Detached UAC Field Cap tumbling & landing in the blood pool
    this.px(ctx, capX, capY, 18, 6, '#263542');
    this.px(ctx, capX - 3, capY + 5, 22, 2, '#131b22');
  }

  /**
   * ACT 4 (10.5s – 13.0s) — "FURIA Y COMBATE":
   * Overlord Malakor glares directly at the player and unleashes his colossal Battle Roar
   * with radial shockwave rings before smoothly crossfading into live 3D combat!
   */
  private renderAct4BattleRoar(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    const cx = Math.floor(w * 0.5);
    const roarT = Math.min(1, (t - ACT3_END_SEC) / 1.35);

    this.drawCloseUpCathedralBackdrop(ctx, w, h, t);

    // Mateo's severed remains in the foreground blood pool
    this.px(ctx, cx - 84, 178, 168, 8, '#3b0206');
    this.px(ctx, cx - 60, 166, 34, 14, '#1b2833');
    this.px(ctx, cx + 22, 169, 42, 11, '#182026');

    // Malakor leans forward roaring straight into the camera, arms & bloodied Hell-Blade spread wide!
    const lungeScale = 1 + 0.1 * Math.sin(roarT * Math.PI);
    ctx.save();
    ctx.translate(cx, 96);
    ctx.scale(lungeScale, lungeScale);
    ctx.translate(-cx, -96);

    this.drawMalakorCloseUpTorso(ctx, cx, t, 'cleaved', true, true);

    // Wide roaring abyssal jaws glowing with furnace fire!
    this.px(ctx, cx - 16, 29, 32, 16, '#2e040a');
    this.px(ctx, cx - 12, 32, 24, 10, '#a81426');
    this.px(ctx, cx - 7, 34, 14, 6, '#ff7747');
    for (let fx = -14; fx <= 12; fx += 5) {
      this.px(ctx, cx + fx, 29, 3, 4, '#efe2d2');
      this.px(ctx, cx + fx, 41, 3, 4, '#efe2d2');
    }

    // Horizontal crimson anamorphic eye-glare streaks locking onto the player!
    ctx.fillStyle = 'rgba(255, 42, 68, 0.72)';
    ctx.fillRect(cx - 52, 21, 104, 2);
    ctx.restore();

    // Expanding acoustic roar shockwave rings
    for (let ring = 0; ring < 3; ring++) {
      const rt = ((t - ACT3_END_SEC) * 1.45 - ring * 0.24);
      if (rt > 0 && rt < 1) {
        const rad = 22 + rt * 175;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 68, 88, ${((1 - rt) * 0.52).toFixed(2)})`;
        ctx.lineWidth = Math.max(1, Math.round((1 - rt) * 4));
        ctx.beginPath();
        ctx.arc(cx, 54, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawSparks(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      const alpha = 1 - s.life / s.maxLife;
      ctx.fillStyle = s.hot
        ? `rgba(255, 245, 190, ${alpha.toFixed(2)})`
        : `rgba(255, 155, 55, ${alpha.toFixed(2)})`;
      ctx.fillRect(Math.round(s.x), Math.round(s.y), 2, 2);
    }
  }

  private drawGoreParticles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.gore.length; i++) {
      const g = this.gore[i];
      ctx.fillStyle = g.color;
      const sz = g.hitVisor && g.life > 0.14 ? g.size + 2 : g.size;
      ctx.fillRect(Math.round(g.x), Math.round(g.y), sz, sz);
    }
  }

  /**
   * Renders thick arterial blood droplets & gravity streaks splattered directly onto the player's visor glass.
   */
  private drawLensBloodOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    if (this.lensSplats.length === 0) return;

    // Brief crimson mist vignette right when arterial spray hits the visor (8.28s..9.4s)
    if (t >= 8.25 && t < 9.6) {
      const vAlpha = Math.max(0, 0.34 * (1 - (t - 8.25) / 1.35));
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, w * 0.58);
      vig.addColorStop(0, 'rgba(120, 4, 10, 0)');
      vig.addColorStop(1, `rgba(135, 6, 14, ${vAlpha.toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    for (let i = 0; i < this.lensSplats.length; i++) {
      const s = this.lensSplats[i];
      const bx = Math.round(s.nx * w);
      const by = Math.round(s.ny * h);
      const r = s.radius;
      const drip = Math.round(s.dripLen);

      // Outer coagulated arterial blotch
      ctx.fillStyle = `rgba(98, 4, 10, ${(s.alpha * 0.86).toFixed(2)})`;
      ctx.fillRect(bx - (r >> 1), by - (r >> 1), r, r);
      ctx.fillRect(bx - (r >> 1) - 2, by - (r >> 2), r + 4, Math.max(2, r >> 1));

      // Gravity drip streak down the visor lens
      const streakW = Math.max(2, Math.round(r * 0.34));
      ctx.fillRect(bx - (streakW >> 1), by, streakW, drip);
      ctx.fillRect(bx - (streakW >> 1) - 1, by + drip - 2, streakW + 2, 3);

      // Wet arterial specular highlight
      ctx.fillStyle = `rgba(225, 36, 46, ${(s.alpha * 0.62).toFixed(2)})`;
      ctx.fillRect(bx - (r >> 2), by - (r >> 2), Math.max(2, r >> 2), Math.max(2, r >> 2));
    }
  }

  /**
   * Renders Mateo's VHF Tactical Comms Monitor (top-right inside viewport) + Dialogue Subtitle:
   * - Act 1 (0.5s..3.5s): Clear green/cyan signal, live waveform & hopeful extraction line.
   * - Act 2 (3.5s..6.5s): Heavy red interference & paralyzed gasp.
   * - Act 3 (6.5s..10.5s): Splattered with dripping arterial blood, violent static snow,
   *                        flatlining crimson waveform & blinking "SEÑAL PERDIDA — M. REYES".
   */
  private drawCinematicCommsAndSubtitles(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number
  ): void {
    if (t < 0.48 || t >= ACT3_END_SEC + 0.45) return;

    const fadeOut = t > ACT3_END_SEC ? Math.max(0, 1 - (t - ACT3_END_SEC) / 0.45) : 1;
    ctx.save();
    ctx.globalAlpha = fadeOut;

    // 1. Upper-Right VHF Tactical Comms Monitor Box (142 x 42 px on stage canvas)
    const boxW = 148;
    const boxH = 42;
    const bx = w - boxW - 10;
    const by = 32;
    const isDeadSignal = t >= FLATLINE_START_SEC;
    const isSliced = t >= SLICE_IMPACT_SEC;
    const isDanger = t >= ACT1_END_SEC;

    this.px(ctx, bx, by, boxW, boxH, isDanger ? 'rgba(18, 5, 10, 0.9)' : 'rgba(6, 17, 16, 0.88)');
    const borderCol = isDeadSignal ? '#ff2438' : isDanger ? '#ff5c77' : '#4ef2c2';
    this.strokeRectPx(ctx, bx, by, boxW, boxH, borderCol);

    // Mini Portrait Bezel (28 x 30)
    const px0 = bx + 4;
    const py0 = by + 9;
    this.px(ctx, px0, py0, 28, 30, isDanger ? '#1c0811' : '#0d2220');

    if (!isDeadSignal) {
      // Mini Mateo portrait inside VHF monitor
      this.px(ctx, px0 + 4, py0 + 22, 20, 8, '#263847');
      this.px(ctx, px0 + 7, py0 + 8, 14, 14, isDanger ? '#b88d7a' : '#cc8c63');
      this.px(ctx, px0 + 6, py0 + 3, 16, 6, '#273642');
      this.px(ctx, px0 + 8, py0 + 5, 4, 2, '#4ef2c2');
      this.px(ctx, px0 + 16, py0 + 5, 4, 2, '#4ef2c2');
      this.px(ctx, px0 + 9, py0 + 12, 3, 2, '#ffffff');
      this.px(ctx, px0 + 16, py0 + 12, 3, 2, '#ffffff');
      if (!isDanger && Math.sin(t * 26) > 0) {
        this.px(ctx, px0 + 11, py0 + 17, 6, 3, '#260b0d');
      } else {
        this.px(ctx, px0 + 11, py0 + 18, 6, 2, '#3d1616');
      }
    } else {
      // Dead red/crimson static snow filling Mateo's radio feed
      for (let i = 0; i < 64; i++) {
        const sx = px0 + ((i * 17 + Math.floor(t * 90)) % 27);
        const sy = py0 + ((i * 23 + Math.floor(t * 130)) % 29);
        this.px(ctx, sx, sy, 2, 1, i % 3 === 0 ? '#ff4d62' : '#4f0913');
      }
    }

    // Thick arterial blood splattered directly across the VHF Radio Monitor after 7.86s!
    if (isSliced) {
      const dripGrow = Math.min(18, Math.round((t - SLICE_IMPACT_SEC) * 9));
      this.px(ctx, px0 + 2, py0 + 3, 13, 10, 'rgba(135, 6, 14, 0.92)');
      this.px(ctx, px0 + 6, py0 + 12, 4, dripGrow, 'rgba(175, 10, 20, 0.9)');
      this.px(ctx, px0 + 16, py0 + 9, 10, 8, 'rgba(120, 5, 12, 0.88)');
      this.px(ctx, px0 + 19, py0 + 16, 3, Math.max(3, dripGrow - 4), 'rgba(185, 14, 24, 0.9)');
      this.px(ctx, bx + 44, by + 4, 22, 7, 'rgba(130, 5, 12, 0.78)');
    }

    // Header Label inside Radio Box
    ctx.font = 'bold 6px "Courier New", monospace';
    ctx.textBaseline = 'top';
    if (isDeadSignal) {
      const blink = Math.floor(t * 8) % 2 === 0;
      ctx.fillStyle = blink ? '#ff384c' : '#ffd1d6';
      ctx.fillText('SEÑAL PERDIDA — M. REYES', bx + 5, by + 2);
    } else {
      ctx.fillStyle = isDanger ? '#ff8da1' : '#78ffda';
      ctx.fillText('M. REYES // 114.8 MHz', bx + 5, by + 2);
    }

    // Reactive Oscilloscope / Dead Flatline Carrier Wave (bx + 36 .. bx + 142)
    const wx = bx + 36;
    const wy = by + 11;
    const ww = 106;
    const wh = 16;
    this.px(ctx, wx, wy, ww, wh, '#090408');

    if (isDeadSignal) {
      // Continuous dead-signal flatline!
      this.px(ctx, wx, wy + (wh >> 1), ww, 2, '#ff1f36');
      ctx.fillStyle = '#ff8090';
      ctx.font = 'bold 6px "Courier New", monospace';
      ctx.fillText('CONSTANTES: 0 BPM // KIA', wx + 2, wy + wh + 3);
    } else if (isSliced) {
      // Violent saturating spike chaos right during the cut (7.86s..9.18s)
      for (let x = 0; x < ww; x += 3) {
        const amp = Math.max(2, Math.round(Math.abs(Math.sin(t * 65 + x)) * (wh - 2)));
        this.px(ctx, wx + x, wy + ((wh - amp) >> 1), 2, amp, '#ff263b');
      }
      ctx.fillStyle = '#ff4d62';
      ctx.fillText('—KZZZZZZT— ERROR VITAL', wx + 2, wy + wh + 3);
    } else {
      // Live voice bars (Act 1 green-cyan, Act 2 nervous low static)
      const voiceAmp = !isDanger ? 0.45 + 0.45 * Math.abs(Math.sin(t * 22)) : 0.14;
      for (let x = 0; x < ww; x += 4) {
        const bar = Math.max(
          2,
          Math.round(voiceAmp * (0.4 + 0.6 * Math.abs(Math.cos(t * 17 + x * 0.25))) * (wh - 2))
        );
        this.px(
          ctx,
          wx + x,
          wy + ((wh - bar) >> 1),
          3,
          bar,
          isDanger ? '#ff5978' : '#4ef2c2'
        );
      }
      ctx.fillStyle = isDanger ? '#ff99ac' : '#aefce6';
      ctx.fillText(isDanger ? '⚠ INTERFERENCIA CRÍTICA' : 'SEÑAL VHF 88% // ACTIVA', wx + 2, wy + wh + 3);
    }

    // 2. Cinematic Dialogue / Narrative Subtitle Banner above Bottom Letterbox Bar
    let subSpeaker = '';
    let subLine = '';
    let subColor = '#e8fff8';

    if (t >= 0.58 && t < ACT1_END_SEC) {
      subSpeaker = 'CABO MATEO REYES [RADIO]:';
      const typed = Math.min(
        MATEO_HOPE_LINE.length,
        Math.max(1, Math.floor((t - 0.58) * 34))
      );
      subLine = MATEO_HOPE_LINE.slice(0, typed);
      subColor = '#d6fff4';
    } else if (t >= 3.55 && t < 4.5) {
      subSpeaker = 'CABO MATEO REYES:';
      subLine = '«...¿Qué...? Se cortó toda la energía...»';
      subColor = '#ffd6de';
    } else if (t >= 6.62 && t < 7.84) {
      subSpeaker = 'CABO MATEO REYES:';
      subLine = t < 7.45 ? '«¡AAARGH! ¡ME TIENE—!»' : '«¡NO— CORRE, HERMANO—!»';
      subColor = '#ff9ea8';
    } else if (t >= FLATLINE_START_SEC && t < ACT3_END_SEC) {
      subSpeaker = 'SISTEMA BIOMÉTRICO UAC // 114.8 MHz:';
      subLine = '[ SEÑAL PERDIDA — CABO M. REYES // TRANSMISIÓN TERMINADA ]';
      subColor = '#ff4255';
    }

    if (subLine) {
      const barY = h - 52;
      this.px(ctx, Math.floor(w * 0.5) - 156, barY, 312, 22, 'rgba(6, 5, 10, 0.84)');
      this.px(
        ctx,
        Math.floor(w * 0.5) - 156,
        barY,
        3,
        22,
        isDanger ? '#ff2e46' : '#4ef2c2'
      );

      ctx.textAlign = 'center';
      ctx.font = 'bold 6px "Courier New", monospace';
      ctx.fillStyle = isDanger ? '#ff6b7d' : '#58f2c8';
      ctx.fillText(subSpeaker, Math.floor(w * 0.5), barY + 3);

      ctx.font = 'bold 7px "Courier New", monospace';
      ctx.fillStyle = subColor;
      ctx.fillText(subLine, Math.floor(w * 0.5), barY + 12);
      ctx.textAlign = 'left';
    }

    ctx.restore();
  }

  // ===========================================================================
  // 100% PROCEDURAL HORROR WEB AUDIO SYNTHESIS (ZERO EXTERNAL AUDIO FILES)
  // ===========================================================================

  private synthBlastDoorAndHopeOpen(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, brownNoiseBuf } = g;
    const t = ctx.currentTime;

    // Pneumatic heavy blast door unsealing hiss + low mechanical slide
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

    // Bandpass-filtered VHF human-formant vocal cadence pulse
    const osc = ctx.createOscillator();
    osc.type = panicked ? 'sawtooth' : 'triangle';
    const baseF = (panicked ? 245 : 168) * pitchMult;
    osc.frequency.setValueAtTime(baseF, t);
    osc.frequency.linearRampToValueAtTime(baseF * (panicked ? 1.25 : 0.92), t + (panicked ? 0.22 : 0.055));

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

    // Heavy industrial breaker CLANK + descending turbine power-down drop into silence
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

    // Distant cavernous UAC red-alert strobe klaxon pulse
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

    // Cavernous monstrous roar echoing down from the 2.45m obsidian vault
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

    // Metallic armor grab crunch + choked human gasp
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

    // Rising demonic plasma-steel resonance whine
    this.tone(ctx, out, 'sawtooth', 220, 1280, t, 0.62, 0.22);
    this.tone(ctx, out, 'triangle', 440, 2160, t + 0.05, 0.56, 0.15);
    if (whiteNoiseBuf) {
      this.noise(ctx, out, whiteNoiseBuf, t, 0.58, 2400, 'bandpass', 0.18, 3.6, true);
    }
  }

  /**
   * Heart-stopping procedural audio for Act 3's Clean Bisection (7.86s):
   * Slow-motion sub-bass time-dilation drop + razor metallic cleaver ring +
   * brutal wet visceral rending/bone-snap crunch + Mateo's cut-off radio scream!
   */
  private synthVisceralBisectionImpact(): void {
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out, whiteNoiseBuf, brownNoiseBuf, hardDriveCurve } = g;
    const t = ctx.currentTime;

    // 1. Slow-motion sub-bass time-dilation boom
    this.tone(ctx, out, 'sine', 148, 19, t, 0.88, 0.86);

    // 2. Razor-sharp biomechanical Hell-Blade steel cleave ring
    this.tone(ctx, out, 'sawtooth', 2650, 540, t, 0.26, 0.36);
    this.tone(ctx, out, 'sine', 3420, 1180, t, 0.38, 0.22);

    // 3. Visceral wet flesh rending + spinal bone snap crunch
    if (whiteNoiseBuf) {
      this.noise(ctx, out, whiteNoiseBuf, t + 0.015, 0.07, 2900, 'bandpass', 0.52, 2.8, true);
      this.noise(ctx, out, whiteNoiseBuf, t + 0.06, 0.42, 780, 'bandpass', 0.48, 1.9, true);
    }
    if (brownNoiseBuf) {
      this.noise(ctx, out, brownNoiseBuf, t + 0.02, 0.55, 540, 'lowpass', 0.62, 1.5, true);
    }

    // 4. Mateo's agonizing scream severed mid-syllable into harsh VHF static!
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

    // Pressurized wet arterial burst splattering directly against helmet visor glass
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
      this.noise(ctx, out, whiteNoiseBuf, t + 0.01, 0.11, 860, 'bandpass', 0.22 * scale, 2.1, false);
    }
  }

  private startFlatlineTone(): void {
    this.stopFlatlineTone();
    const g = this.sound.getCinematicAudioGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    // Chilling continuous UAC biometric / VHF dead-carrier flatline tone (1046.5 Hz)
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

    // Extra earth-shaking sub-bass chest bellow layered onto playBossRoar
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
  // INPUT BINDINGS, RESPONSIVE PIXEL-ART ASPECT & STYLES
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

  private syncCanvasAspect(): void {
    const vw = Math.max(180, window.innerWidth || 384);
    const vh = Math.max(180, window.innerHeight || 216);
    const aspect = vw / vh;
    let targetW: number;
    let targetH: number;
    if (aspect >= 1) {
      targetH = 216;
      targetW = Math.round(targetH * aspect);
      if (targetW > 560) {
        const s = 560 / targetW;
        targetW = 560;
        targetH = Math.max(160, Math.round(targetH * s));
      }
    } else {
      targetW = 240;
      targetH = Math.min(480, Math.max(216, Math.round(targetW / aspect)));
    }
    if (this.stageCanvas.width !== targetW || this.stageCanvas.height !== targetH) {
      this.stageCanvas.width = targetW;
      this.stageCanvas.height = targetH;
      this.stageCtx.imageSmoothingEnabled = false;
    }
  }

  private px(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string
  ): void {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  private strokeRectPx(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string
  ): void {
    this.px(ctx, x, y, w, 1, color);
    this.px(ctx, x, y + h - 1, w, 1, color);
    this.px(ctx, x, y, 1, h, color);
    this.px(ctx, x + w - 1, y, 1, h, color);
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
        position: absolute;
        inset: 0;
        z-index: 30;
        pointer-events: none;
        overflow: hidden;
      }
      .pb-bc-hidden {
        display: none !important;
      }
      .pb-bc-stage {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        image-rendering: pixelated;
        image-rendering: crisp-edges;
        pointer-events: none;
      }
      .pb-bc-bar {
        position: absolute;
        left: 0;
        right: 0;
        height: max(12.5%, 36px);
        background: #000000;
        z-index: 2;
        will-change: transform;
      }
      .pb-bc-bar-top {
        top: 0;
        border-bottom: 1px solid rgba(255, 58, 78, 0.24);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.85);
      }
      .pb-bc-bar-bot {
        bottom: 0;
        border-top: 1px solid rgba(255, 58, 78, 0.24);
        box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.85);
        display: flex;
        align-items: center;
        justify-content: flex-end;
        padding: 0 calc(env(safe-area-inset-right, 0px) + 16px) env(safe-area-inset-bottom, 0px);
      }
      .pb-bc-skip {
        pointer-events: auto;
        font-family: 'Courier New', Courier, monospace;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.9px;
        color: rgba(235, 228, 218, 0.82);
        background: rgba(22, 18, 28, 0.72);
        border: 1px solid rgba(235, 220, 195, 0.3);
        border-radius: 3px;
        padding: 5px 10px;
        cursor: pointer;
        transition: opacity 0.25s ease, background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
      }
      .pb-bc-skip:hover,
      .pb-bc-skip:active {
        color: #fff6e0;
        background: rgba(68, 20, 28, 0.88);
        border-color: rgba(255, 92, 108, 0.75);
      }
      .pb-bc-skip-hidden {
        opacity: 0;
        pointer-events: none;
      }
    `;
    document.head.appendChild(style);
  }
}
