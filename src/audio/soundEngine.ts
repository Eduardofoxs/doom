import { EnemyArchetype, WeaponId } from '../types';

export type MusicTheme = 'none' | 'menu' | 'combat' | 'boss';

export interface CinematicAudioGraph {
  ctx: AudioContext;
  out: GainNode;
  whiteNoiseBuf: AudioBuffer | null;
  brownNoiseBuf: AudioBuffer | null;
  softDriveCurve: Float32Array<ArrayBuffer> | null;
  hardDriveCurve: Float32Array<ArrayBuffer> | null;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// ============================================================================
// 64-STEP PROCEDURAL SCI-FI HORROR / DARK INDUSTRIAL SEQUENCES (0 = rest, MIDI)
// ============================================================================

// Theme 1: 'menu' — "DEAD ORBIT: STICKNEY" (56 BPM Sub-Bass Drone & Metallic Tritones)
const MENU_DRONE: readonly number[] = [
  24, 0, 0, 0, 0, 0, 0, 0, 25, 0, 0, 0, 0, 0, 0, 0,
  24, 0, 0, 0, 0, 0, 0, 0, 30, 0, 0, 0, 25, 0, 0, 0,
  24, 0, 0, 0, 0, 0, 0, 0, 25, 0, 0, 0, 0, 0, 0, 0,
  22, 0, 0, 0, 0, 0, 0, 0, 23, 0, 0, 0, 0, 0, 0, 0
];
const MENU_CHIME: readonly number[] = [
  0, 0, 0, 0, 66, 0, 0, 0, 0, 0, 60, 0, 0, 0, 61, 0,
  0, 0, 0, 0, 0, 0, 67, 0, 0, 0, 0, 0, 66, 0, 0, 0,
  0, 0, 60, 0, 0, 0, 0, 0, 66, 0, 0, 0, 0, 0, 63, 0,
  0, 0, 0, 0, 58, 0, 0, 0, 0, 0, 59, 0, 0, 0, 0, 0
];

// Theme 2: 'combat' — "SUB-LEVEL CONTAGION" (64 BPM Oppressive Horror Drones & Echoes)
const HORROR_SUB_DRONE: readonly number[] = [
  28, 0, 0, 0, 0, 0, 28, 0, 0, 0, 29, 0, 0, 0, 0, 0,
  28, 0, 0, 0, 0, 0, 22, 0, 0, 0, 0, 0, 23, 0, 0, 0,
  28, 0, 0, 0, 0, 0, 28, 0, 0, 0, 34, 0, 0, 0, 29, 0,
  26, 0, 0, 0, 0, 0, 25, 0, 0, 0, 0, 0, 22, 0, 0, 0
];
const HORROR_DISSONANCE: readonly number[] = [
  0, 0, 0, 0, 0, 0, 64, 0, 0, 0, 0, 0, 0, 0, 65, 0,
  0, 0, 0, 0, 58, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 70, 0, 0, 0, 64, 0, 0, 0, 0, 0,
  0, 0, 61, 0, 0, 0, 0, 0, 0, 0, 58, 0, 0, 0, 0, 0
];

// Theme 3: 'boss' — "MALAKOR'S ABYSS" (136 BPM Oppressive Ritual Industrial Horror)
const BOSS_RIFF: readonly number[] = [
  26, 0, 26, 27, 26, 0, 32, 0, 26, 0, 33, 0, 32, 0, 27, 0,
  26, 0, 26, 27, 26, 0, 35, 0, 33, 0, 32, 0, 30, 0, 27, 0,
  26, 26, 38, 0, 39, 0, 38, 0, 35, 0, 33, 0, 32, 0, 27, 26,
  29, 0, 32, 0, 30, 0, 33, 0, 32, 0, 35, 0, 33, 32, 30, 27
];
const BOSS_CHOIR: readonly number[] = [
  62, 0, 0, 0, 63, 0, 0, 0, 68, 0, 0, 0, 69, 0, 68, 0,
  62, 0, 0, 0, 71, 0, 0, 0, 69, 0, 68, 0, 66, 0, 63, 0,
  74, 0, 0, 75, 0, 0, 74, 0, 71, 0, 69, 0, 68, 0, 63, 0,
  65, 0, 68, 0, 66, 0, 69, 0, 68, 0, 71, 0, 74, 0, 75, 0
];

/**
 * 100% Procedural Web Audio Engine (Zero External Files).
 * Synthesizes punchy retro-industrial SFX for all 6 weapons, pneumatic doors, pickups,
 * barrels, 5 enemy archetypes, Overlord Malakor, and 3 looping synth-metal music themes.
 */
export class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private activeSfxVoiceBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private activeTrackBus: GainNode | null = null;

  private whiteNoiseBuf: AudioBuffer | null = null;
  private brownNoiseBuf: AudioBuffer | null = null;
  private softDriveCurve: Float32Array<ArrayBuffer> | null = null;
  private hardDriveCurve: Float32Array<ArrayBuffer> | null = null;

  private musicVolume = 0.55;
  private sfxVolume = 0.8;
  private musicDucked = false;

  private currentTheme: MusicTheme = 'none';
  private schedulerId: number | null = null;
  private pendingPumpTimeouts: number[] = [];
  private nextStepTime = 0;
  private currentStep = 0;

  // Per-SFX rate limiting timestamps (performance.now() ms) to prevent voice saturation
  private readonly lastSfxMs = new Map<string, number>();

  // Horror tension state: accelerated low-HP/boss heartbeat & random distant station dread
  private heartbeatTimer = 0.6;
  private ambientDreadTimer = 4.5;

  private unlocked = false;

  constructor(initialMusicVol = 0.55, initialSfxVol = 0.8) {
    this.musicVolume = Math.max(0, Math.min(1, initialMusicVol));
    this.sfxVolume = Math.max(0, Math.min(1, initialSfxVol));
    this.bindAutoUnlock();
  }

  // ===========================================================================
  // SAFE CROSS-PLATFORM AUDIOCONTEXT UNLOCK (PC + ANDROID + iOS SAFARI)
  // ===========================================================================

  private bindAutoUnlock(): void {
    const unlockEvents = ['pointerdown', 'touchstart', 'touchend', 'mousedown', 'keydown'];

    const onFirstGesture = (): void => {
      this.ensureUnlocked();
      if (this.unlocked) {
        for (const ev of unlockEvents) {
          window.removeEventListener(ev, onFirstGesture, true);
        }
      }
    };

    for (const ev of unlockEvents) {
      window.addEventListener(ev, onFirstGesture, { capture: true, passive: true });
    }

    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.visibilityState === 'visible' && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    });
  }

  ensureUnlocked(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }

      this.buildMasterGraph(this.ctx);
      this.buildProceduralBuffers(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          this.onContextRunning();
        })
        .catch(() => {});
    }

    // Play 1-frame silent buffer (required by iOS WebKit on first touch gesture)
    if (!this.unlocked && this.ctx) {
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // Ignore
      }
    }

    if (this.ctx.state === 'running') {
      this.onContextRunning();
    }

    return this.ctx;
  }

  private onContextRunning(): void {
    const wasUnlocked = this.unlocked;
    this.unlocked = true;
    if (!wasUnlocked && this.currentTheme !== 'none' && this.schedulerId === null) {
      this.startMusicScheduler();
    }
  }

  private buildMasterGraph(ctx: AudioContext): void {
    // Master Limiter / Dynamics Compressor prevents clipping during heavy combat + music
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -9;
    comp.knee.value = 12;
    comp.ratio.value = 12;
    comp.attack.value = 0.002;
    comp.release.value = 0.16;

    const masterOut = ctx.createGain();
    masterOut.gain.value = 0.92;

    const sfx = ctx.createGain();
    sfx.gain.value = this.sfxVolume;

    const music = ctx.createGain();
    music.gain.value = this.effectiveMusicGain();

    sfx.connect(comp);
    music.connect(comp);
    comp.connect(masterOut);
    masterOut.connect(ctx.destination);

    this.sfxBus = sfx;
    this.musicBus = music;
    this.activeSfxVoiceBus = this.createFreshSfxVoiceBus(ctx, sfx);
  }

  private createFreshSfxVoiceBus(ctx: AudioContext, sfxMaster: GainNode): GainNode {
    const voiceBus = ctx.createGain();
    voiceBus.gain.value = 1.0;
    voiceBus.connect(sfxMaster);
    return voiceBus;
  }

  private buildProceduralBuffers(ctx: AudioContext): void {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.4);

    // 1. White Noise Buffer
    const white = ctx.createBuffer(1, len, sr);
    const wData = white.getChannelData(0);
    let seed = 0x51f2a9c3;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) | 0;
      wData[i] = ((seed >>> 8) / 8388608) - 1.0;
    }
    this.whiteNoiseBuf = white;

    // 2. Integrated Deep Brown Noise Buffer (for heavy explosions, shotgun & doors)
    const brown = ctx.createBuffer(1, len, sr);
    const bData = brown.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const wn = wData[i];
      lastOut = (lastOut + 0.045 * wn) / 1.045;
      bData[i] = Math.max(-1, Math.min(1, lastOut * 3.4));
    }
    this.brownNoiseBuf = brown;

    // 3. Waveshaper saturation curves for industrial synth-metal distortion
    this.softDriveCurve = this.makeDistortionCurve(2.6);
    this.hardDriveCurve = this.makeDistortionCurve(7.5);
  }

  private makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 512;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const norm = Math.tanh(amount);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * amount) / norm;
    }
    return curve;
  }

  // ===========================================================================
  // VOLUME & LIFECYCLE CONTROLS
  // ===========================================================================

  setVolumes(musicVol: number, sfxVol: number): void {
    this.musicVolume = Math.max(0, Math.min(1, musicVol));
    this.sfxVolume = Math.max(0, Math.min(1, sfxVol));

    if (this.ctx && this.sfxBus && this.musicBus) {
      const t = this.ctx.currentTime;
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, t, 0.02);
      this.musicBus.gain.setTargetAtTime(this.effectiveMusicGain(), t, 0.03);
    }
  }

  setMusicDucked(ducked: boolean): void {
    if (this.musicDucked === ducked) return;
    this.musicDucked = ducked;
    if (this.ctx && this.musicBus) {
      this.musicBus.gain.setTargetAtTime(
        this.effectiveMusicGain(),
        this.ctx.currentTime,
        0.04
      );
    }
  }

  private effectiveMusicGain(): number {
    return this.musicVolume * (this.musicDucked ? 0.38 : 1.0);
  }

  /** Cancels any delayed weapon pump/reload timers and flushes in-flight gameplay SFX voices cleanly */
  clearTransientSfxTimers(): void {
    for (const id of this.pendingPumpTimeouts) {
      window.clearTimeout(id);
    }
    this.pendingPumpTimeouts.length = 0;
    this.flushActiveSfxVoices();
  }

  private flushActiveSfxVoices(): void {
    if (!this.ctx || !this.sfxBus || !this.activeSfxVoiceBus) return;
    const oldVoiceBus = this.activeSfxVoiceBus;
    this.activeSfxVoiceBus = this.createFreshSfxVoiceBus(this.ctx, this.sfxBus);
    const t = this.ctx.currentTime;
    try {
      oldVoiceBus.gain.cancelScheduledValues(t);
      oldVoiceBus.gain.setValueAtTime(oldVoiceBus.gain.value, t);
      oldVoiceBus.gain.linearRampToValueAtTime(0.0001, t + 0.035);
      window.setTimeout(() => {
        try {
          oldVoiceBus.disconnect();
        } catch {
          // Ignore
        }
      }, 60);
    } catch {
      // Ignore
    }
  }

  private canPlayThrottled(key: string, minIntervalMs: number): boolean {
    const now = performance.now();
    const prev = this.lastSfxMs.get(key) ?? -9999;
    if (now - prev < minIntervalMs) return false;
    this.lastSfxMs.set(key, now);
    return true;
  }

  private spatialGain(dist: number, maxRange = 26): number {
    if (dist <= 1.5) return 1.0;
    if (dist >= maxRange) return 0;
    const t = 1 - (dist - 1.5) / (maxRange - 1.5);
    return t * t;
  }

  private getReadySfxGraph(): { ctx: AudioContext; out: GainNode } | null {
    if (this.sfxVolume <= 0.001) return null;
    const ctx = this.ensureUnlocked();
    if (!ctx || !this.sfxBus || ctx.state !== 'running') return null;
    if (!this.activeSfxVoiceBus) {
      this.activeSfxVoiceBus = this.createFreshSfxVoiceBus(ctx, this.sfxBus);
    }
    return { ctx, out: this.activeSfxVoiceBus };
  }

  private getReadyUiGraph(): { ctx: AudioContext; out: GainNode } | null {
    if (this.sfxVolume <= 0.001) return null;
    const ctx = this.ensureUnlocked();
    if (!ctx || !this.sfxBus || ctx.state !== 'running') return null;
    return { ctx, out: this.sfxBus };
  }

  /** Exposes the procedural Web Audio SFX bus and noise/waveshaper assets for scripted cinematics */
  getCinematicAudioGraph(): CinematicAudioGraph | null {
    const g = this.getReadySfxGraph();
    if (!g) return null;
    return {
      ctx: g.ctx,
      out: g.out,
      whiteNoiseBuf: this.whiteNoiseBuf,
      brownNoiseBuf: this.brownNoiseBuf,
      softDriveCurve: this.softDriveCurve,
      hardDriveCurve: this.hardDriveCurve
    };
  }

  // ===========================================================================
  // PROCEDURAL WEAPON SFX (ALL 6 WEAPONS + PUMP / CHARGE / SWITCH)
  // ===========================================================================

  playWeaponFire(weaponId: WeaponId, chainsawHitting = false): void {
    switch (weaponId) {
      case WeaponId.CHAINSAW:
        this.playChainsaw(chainsawHitting);
        break;
      case WeaponId.PISTOL:
        this.playPistol();
        break;
      case WeaponId.SHOTGUN:
        this.playShotgun();
        break;
      case WeaponId.CHAINGUN:
        this.playChaingun();
        break;
      case WeaponId.PLASMA:
        this.playPlasma();
        break;
      case WeaponId.BFG:
        this.playBfgFire();
        break;
    }
  }

  private playChainsaw(hitting: boolean): void {
    if (!this.canPlayThrottled('chainsaw', 52)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const baseFreq = hitting ? 142 + Math.random() * 28 : 84 + Math.random() * 12;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(baseFreq, t);
    osc1.frequency.linearRampToValueAtTime(baseFreq * (hitting ? 1.24 : 0.92), t + 0.085);
    osc2.frequency.setValueAtTime(baseFreq * 1.51, t);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.hardDriveCurve;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(hitting ? 1350 : 620, t);
    filter.Q.value = hitting ? 2.4 : 1.5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(hitting ? 0.34 : 0.21, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.095);

    osc1.connect(shaper);
    osc2.connect(shaper);
    shaper.connect(filter);
    filter.connect(env);
    env.connect(out);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.1);
    osc2.stop(t + 0.1);

    if (hitting && this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.07, 2200, 'bandpass', 0.22);
    }
  }

  private playPistol(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    // Punchy body transient
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(56, t + 0.09);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.45, t);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

    osc.connect(bodyGain);
    bodyGain.connect(out);
    osc.start(t);
    osc.stop(t + 0.12);

    // Sharp gunpowder crack
    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.11, 1450, 'bandpass', 0.42, 0.9);
    }
  }

  private playShotgun(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    // Heavy low-end boom
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(155, t);
    sub.frequency.exponentialRampToValueAtTime(34, t + 0.22);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.68, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(t);
    sub.stop(t + 0.25);

    // Saturated scatter blast
    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.28, 920, 'lowpass', 0.62, 0.7, true);
    }
    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.15, 1950, 'bandpass', 0.38, 0.8);
    }

    // Schedule mechanical chk-chk pump action reload
    const timerId = window.setTimeout(() => {
      const idx = this.pendingPumpTimeouts.indexOf(timerId);
      if (idx >= 0) this.pendingPumpTimeouts.splice(idx, 1);
      this.playShotgunPump();
    }, 250);
    this.pendingPumpTimeouts.push(timerId);
  }

  playShotgunPump(): void {
    const g = this.getReadySfxGraph();
    if (!g || !this.whiteNoiseBuf) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    // Dual mechanical rack slide: back (t) -> forward (t + 0.085)
    this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.055, 2400, 'bandpass', 0.26, 3.2);
    this.burstNoise(ctx, out, this.whiteNoiseBuf, t + 0.085, 0.06, 3100, 'bandpass', 0.3, 3.5);
  }

  private playChaingun(): void {
    if (!this.canPlayThrottled('chaingun', 42)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.075);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.36, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.085);

    osc.connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + 0.09);

    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.075, 1700 * jitter, 'bandpass', 0.35, 1.1);
    }
  }

  private playPlasma(): void {
    if (!this.canPlayThrottled('plasma', 48)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1040 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(165, t + 0.11);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(520 * jitter, t);
    sub.frequency.exponentialRampToValueAtTime(95, t + 0.11);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3600, t);
    filter.frequency.exponentialRampToValueAtTime(480, t + 0.11);
    filter.Q.value = 5.5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.3, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(env);
    env.connect(out);

    osc.start(t);
    sub.start(t);
    osc.stop(t + 0.125);
    sub.stop(t + 0.125);
  }

  playBfgCharge(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(85, t);
    osc1.frequency.exponentialRampToValueAtTime(780, t + 0.37);
    osc2.frequency.setValueAtTime(128, t);
    osc2.frequency.exponentialRampToValueAtTime(1160, t + 0.37);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, t);
    filter.frequency.exponentialRampToValueAtTime(2400, t + 0.37);
    filter.Q.value = 3.2;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.02, t);
    env.gain.linearRampToValueAtTime(0.42, t + 0.35);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.4);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(env);
    env.connect(out);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.41);
    osc2.stop(t + 0.41);
  }

  playBfgFire(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(240, t);
    sub.frequency.exponentialRampToValueAtTime(32, t + 0.46);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.hardDriveCurve;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.55, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.48);

    sub.connect(shaper);
    shaper.connect(env);
    env.connect(out);
    sub.start(t);
    sub.stop(t + 0.5);

    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.42, 1300, 'lowpass', 0.54, 1.4, true);
    }
  }

  playBfgDetonate(dist = 0): void {
    const att = this.spatialGain(dist, 30);
    if (att <= 0.02) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, t);
    sub.frequency.exponentialRampToValueAtTime(22, t + 0.65);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.75 * att, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
    sub.connect(env);
    env.connect(out);
    sub.start(t);
    sub.stop(t + 0.7);

    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.58, 950, 'lowpass', 0.65 * att, 1.0, true);
    }
  }

  playWeaponSwitch(): void {
    if (!this.canPlayThrottled('wpn_switch', 90)) return;
    const g = this.getReadySfxGraph();
    if (!g || !this.whiteNoiseBuf) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.035, 2800, 'bandpass', 0.16, 4.0);
  }

  // ===========================================================================
  // WORLD, PNEUMATIC DOORS, BARRELS & PICKUPS
  // ===========================================================================

  playDoorOpen(dist = 1): void {
    if (!this.canPlayThrottled('door_open', 70)) return;
    const att = this.spatialGain(dist, 20);
    if (att <= 0.02) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    // Pneumatic hydraulic hiss
    if (this.whiteNoiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1150, t);
      filt.frequency.exponentialRampToValueAtTime(340, t + 0.36);
      filt.Q.value = 1.8;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.01, t);
      env.gain.linearRampToValueAtTime(0.28 * att, t + 0.03);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

      src.connect(filt);
      filt.connect(env);
      env.connect(out);
      src.start(t);
      src.stop(t + 0.4);
    }

    // Heavy bulkhead servo hum
    const servo = ctx.createOscillator();
    servo.type = 'sawtooth';
    servo.frequency.setValueAtTime(64, t);
    servo.frequency.linearRampToValueAtTime(92, t + 0.34);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 220;

    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.22 * att, t);
    sGain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);

    servo.connect(lp);
    lp.connect(sGain);
    sGain.connect(out);
    servo.start(t);
    servo.stop(t + 0.38);
  }

  playDoorClose(dist = 1): void {
    if (!this.canPlayThrottled('door_close', 80)) return;
    const att = this.spatialGain(dist, 20);
    if (att <= 0.02) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.28, 520, 'bandpass', 0.2 * att, 1.6);
    }

    // Heavy lock thud
    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(98, t + 0.16);
    thud.frequency.exponentialRampToValueAtTime(36, t + 0.3);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.setValueAtTime(0.32 * att, t + 0.16);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.32);

    thud.connect(env);
    env.connect(out);
    thud.start(t + 0.16);
    thud.stop(t + 0.34);
  }

  playDoorLocked(): void {
    if (!this.canPlayThrottled('door_lock', 180)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    this.quickTone(ctx, out, 'square', 190, 190, t, 0.075, 0.22);
    this.quickTone(ctx, out, 'square', 138, 138, t + 0.095, 0.11, 0.24);
  }

  playSecretFound(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 987.77, 1318.5];
    for (let i = 0; i < notes.length; i++) {
      this.quickTone(ctx, out, 'triangle', notes[i], notes[i], t + i * 0.068, 0.16, 0.24);
    }
  }

  playTerminalRead(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    this.quickTone(ctx, out, 'sine', 1180, 1480, t, 0.055, 0.18);
    this.quickTone(ctx, out, 'sine', 1560, 1920, t + 0.065, 0.07, 0.18);
  }

  playExitSwitch(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    this.quickTone(ctx, out, 'sawtooth', 140, 62, t, 0.12, 0.3);
    this.quickTone(ctx, out, 'triangle', 440, 440, t + 0.1, 0.12, 0.22);
    this.quickTone(ctx, out, 'triangle', 659.25, 659.25, t + 0.22, 0.2, 0.25);
  }

  playPickup(category: 'item' | 'weapon' | 'key'): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    if (category === 'key') {
      this.quickTone(ctx, out, 'triangle', 880, 880, t, 0.07, 0.24);
      this.quickTone(ctx, out, 'triangle', 1174.66, 1174.66, t + 0.065, 0.08, 0.24);
      this.quickTone(ctx, out, 'triangle', 1567.98, 1567.98, t + 0.13, 0.16, 0.26);
    } else if (category === 'weapon') {
      if (this.whiteNoiseBuf) {
        this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.06, 2600, 'bandpass', 0.3, 3.0);
        this.burstNoise(ctx, out, this.whiteNoiseBuf, t + 0.075, 0.06, 3200, 'bandpass', 0.32, 3.2);
      }
      this.quickTone(ctx, out, 'sawtooth', 220, 220, t + 0.11, 0.22, 0.22);
      this.quickTone(ctx, out, 'sawtooth', 329.63, 329.63, t + 0.11, 0.24, 0.2);
    } else {
      this.quickTone(ctx, out, 'triangle', 523.25, 587.33, t, 0.055, 0.2);
      this.quickTone(ctx, out, 'triangle', 783.99, 880, t + 0.055, 0.09, 0.22);
    }
  }

  playBarrelExplosion(dist = 1): void {
    if (!this.canPlayThrottled('barrel_exp', 55)) return;
    const att = this.spatialGain(dist, 28);
    if (att <= 0.02) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 0.52);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.75 * att, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(t);
    sub.stop(t + 0.58);

    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.52, 780, 'lowpass', 0.68 * att, 0.8, true);
    }
    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.18, 2100, 'bandpass', 0.34 * att, 1.0);
    }
  }

  // ===========================================================================
  // PLAYER, ENEMY ARCHETYPES & OVERLORD MALAKOR BOSS SFX
  // ===========================================================================

  playPlayerHurt(damageAmount: number): void {
    if (!this.canPlayThrottled('player_hurt', 110)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const intensity = Math.min(1, 0.5 + damageAmount * 0.015);

    this.quickTone(ctx, out, 'sawtooth', 165, 68, t, 0.16, 0.36 * intensity);
    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.14, 520, 'lowpass', 0.38 * intensity);
    }
  }

  playPlayerDeath(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    this.quickTone(ctx, out, 'sawtooth', 180, 44, t, 0.65, 0.42);
    this.quickTone(ctx, out, 'triangle', 135, 36, t + 0.08, 0.72, 0.36);
    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.45, 420, 'lowpass', 0.4);
    }
  }

  playEnemyAlert(archetype: EnemyArchetype, dist: number): void {
    if (archetype === 'overlord') {
      this.playBossRoar(1);
      return;
    }
    // Heavy monsters unleash terrifying FM-modulated shrieks/roars from the dark when they spot you!
    if (
      archetype === 'demon' ||
      archetype === 'spectre' ||
      archetype === 'hellknight'
    ) {
      this.playHorrorMonsterScream(archetype, dist, true);
      return;
    }

    if (!this.canPlayThrottled(`alert_${archetype}`, 160)) return;
    const att = this.spatialGain(dist, 24);
    if (att <= 0.03) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    switch (archetype) {
      case 'trooper':
        this.quickTone(ctx, out, 'sawtooth', 195, 118, t, 0.13, 0.18 * att);
        this.quickTone(ctx, out, 'square', 158, 92, t + 0.12, 0.15, 0.18 * att);
        break;
      case 'imp':
        if (this.whiteNoiseBuf) {
          this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.28, 1750, 'bandpass', 0.26 * att, 2.8);
        }
        this.quickTone(ctx, out, 'sawtooth', 410, 165, t, 0.26, 0.18 * att);
        break;
    }
  }

  /** Terrifying FM-modulated shriek / roar emitted right before heavy monsters or Malakor strike */
  playEnemyPreAttackScream(archetype: EnemyArchetype, dist: number): void {
    if (archetype === 'overlord') {
      if (!this.canPlayThrottled('pre_overlord', 450)) return;
      this.playHorrorMonsterScream('overlord', dist, false);
      return;
    }
    if (
      archetype === 'demon' ||
      archetype === 'spectre' ||
      archetype === 'hellknight'
    ) {
      this.playHorrorMonsterScream(archetype, dist, false);
    }
  }

  private playHorrorMonsterScream(
    archetype: 'demon' | 'spectre' | 'hellknight' | 'overlord',
    dist: number,
    isDetection: boolean
  ): void {
    const key = `${isDetection ? 'det' : 'pre'}_${archetype}`;
    if (!this.canPlayThrottled(key, isDetection ? 240 : 280)) return;
    const att = this.spatialGain(dist, 28);
    if (att <= 0.025) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const dur =
      archetype === 'overlord'
        ? 0.72
        : archetype === 'hellknight'
          ? 0.56
          : archetype === 'spectre'
            ? 0.48
            : 0.4;

    // FM Carrier + Dissonant Modulator + Waveshaper Distortion + Formant Filter Sweep
    const carrier = ctx.createOscillator();
    const subCarrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();

    if (archetype === 'spectre') {
      // Piercing high-pitched banshee FM shriek from the dark
      carrier.type = 'sawtooth';
      subCarrier.type = 'triangle';
      carrier.frequency.setValueAtTime(isDetection ? 620 : 760, t);
      carrier.frequency.exponentialRampToValueAtTime(isDetection ? 1380 : 1540, t + dur * 0.36);
      carrier.frequency.exponentialRampToValueAtTime(340, t + dur);
      subCarrier.frequency.setValueAtTime(430, t);
      subCarrier.frequency.exponentialRampToValueAtTime(190, t + dur);

      mod.type = 'sawtooth';
      mod.frequency.setValueAtTime(64, t);
      modGain.gain.setValueAtTime(240, t);
    } else if (archetype === 'hellknight' || archetype === 'overlord') {
      // Bone-rattling sub-harmonic abyssal demonic roar
      const base = archetype === 'overlord' ? 58 : 76;
      carrier.type = 'sawtooth';
      subCarrier.type = 'sawtooth';
      carrier.frequency.setValueAtTime(base * 1.35, t);
      carrier.frequency.exponentialRampToValueAtTime(base * 0.68, t + dur);
      subCarrier.frequency.setValueAtTime(base * 1.92, t); // Tritone harmonic
      subCarrier.frequency.exponentialRampToValueAtTime(base * 0.95, t + dur);

      mod.type = 'square';
      mod.frequency.setValueAtTime(33, t);
      modGain.gain.setValueAtTime(88, t);
    } else {
      // Bestia Demoníaca: rabid guttural FM snarl-charge
      carrier.type = 'sawtooth';
      subCarrier.type = 'square';
      carrier.frequency.setValueAtTime(isDetection ? 168 : 196, t);
      carrier.frequency.exponentialRampToValueAtTime(64, t + dur);
      subCarrier.frequency.setValueAtTime(112, t);
      subCarrier.frequency.exponentialRampToValueAtTime(46, t + dur);

      mod.type = 'sawtooth';
      mod.frequency.setValueAtTime(46, t);
      modGain.gain.setValueAtTime(115, t);
    }

    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.hardDriveCurve;

    const filter = ctx.createBiquadFilter();
    filter.type = archetype === 'spectre' ? 'bandpass' : 'lowpass';
    filter.frequency.setValueAtTime(archetype === 'spectre' ? 1100 : 340, t);
    filter.frequency.exponentialRampToValueAtTime(
      archetype === 'spectre' ? 2450 : 1450,
      t + dur * 0.35
    );
    filter.frequency.exponentialRampToValueAtTime(
      archetype === 'spectre' ? 780 : 240,
      t + dur
    );
    filter.Q.value = archetype === 'spectre' ? 3.2 : 2.8;

    const env = ctx.createGain();
    const peak = (archetype === 'overlord' ? 0.46 : 0.38) * att;
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.035);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    carrier.connect(shaper);
    subCarrier.connect(shaper);
    shaper.connect(filter);
    filter.connect(env);
    env.connect(out);

    mod.start(t);
    carrier.start(t);
    subCarrier.start(t);
    mod.stop(t + dur + 0.02);
    carrier.stop(t + dur + 0.02);
    subCarrier.stop(t + dur + 0.02);

    // Filtered breath/screech noise layer
    if (this.whiteNoiseBuf) {
      this.burstNoise(
        ctx,
        out,
        this.whiteNoiseBuf,
        t,
        dur * 0.85,
        archetype === 'spectre' ? 2200 : 950,
        'bandpass',
        0.24 * att,
        2.4,
        true
      );
    }
  }

  playEnemyAttack(archetype: EnemyArchetype, dist: number, isMelee = false): void {
    if (archetype === 'overlord') {
      this.playBossAttack(dist);
      return;
    }
    if (!this.canPlayThrottled(`atk_${archetype}`, 75)) return;
    const att = this.spatialGain(dist, 25);
    if (att <= 0.03) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    if (isMelee || archetype === 'demon') {
      this.quickTone(ctx, out, 'sawtooth', 195, 72, t, 0.14, 0.28 * att);
      if (this.whiteNoiseBuf) {
        this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.1, 1300, 'bandpass', 0.24 * att, 1.8);
      }
      return;
    }

    switch (archetype) {
      case 'trooper':
        this.quickTone(ctx, out, 'sawtooth', 230, 65, t, 0.08, 0.24 * att);
        if (this.whiteNoiseBuf) {
          this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.09, 1650, 'bandpass', 0.28 * att, 1.2);
        }
        break;
      case 'imp':
        if (this.whiteNoiseBuf) {
          this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.2, 950, 'bandpass', 0.26 * att, 1.5);
        }
        this.quickTone(ctx, out, 'triangle', 420, 145, t, 0.18, 0.2 * att);
        break;
      case 'spectre':
        this.quickTone(ctx, out, 'sawtooth', 680, 190, t, 0.16, 0.24 * att);
        break;
      case 'hellknight':
        this.quickTone(ctx, out, 'sawtooth', 280, 88, t, 0.22, 0.3 * att);
        if (this.brownNoiseBuf) {
          this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.2, 850, 'lowpass', 0.28 * att);
        }
        break;
    }
  }

  playEnemyPain(archetype: EnemyArchetype, dist: number): void {
    if (!this.canPlayThrottled('enemy_pain', 75)) return;
    const att = this.spatialGain(dist, 24);
    if (att <= 0.03) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const basePitch =
      archetype === 'overlord'
        ? 82
        : archetype === 'hellknight'
          ? 115
          : archetype === 'demon'
            ? 145
            : archetype === 'spectre'
              ? 250
              : 215;

    this.quickTone(ctx, out, 'sawtooth', basePitch * 1.25, basePitch * 0.72, t, 0.12, 0.22 * att);
  }

  playEnemyDeath(archetype: EnemyArchetype, dist: number, isGibbed = false): void {
    if (!this.canPlayThrottled('enemy_death', 50)) return;
    const att = this.spatialGain(dist, 26);
    if (att <= 0.03) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const startHz =
      archetype === 'overlord'
        ? 120
        : archetype === 'hellknight'
          ? 145
          : archetype === 'demon'
            ? 168
            : 235;

    this.quickTone(ctx, out, 'sawtooth', startHz, 36, t, 0.36, 0.32 * att);
    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.26, 680, 'lowpass', 0.32 * att, 1.0, true);
    }
    if (isGibbed && this.whiteNoiseBuf) {
      // Wet visceral organic splatter crunch on gib kills
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.14, 1450, 'bandpass', 0.38 * att, 1.8, true);
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t + 0.06, 0.16, 920, 'bandpass', 0.32 * att, 2.2);
    }
  }

  // ===========================================================================
  // DYNAMIC HORROR TENSION: ACCELERATED HEARTBEAT & RANDOM STATION DREAD
  // ===========================================================================

  updateHorrorTension(
    dt: number,
    playerHealth: number,
    isDead: boolean,
    nearestHeavyDist: number,
    bossDist: number | null,
    allowLowHpHeartbeat = true
  ): void {
    if (isDead) return;

    // 1. Accelerated visceral heartbeat when health is low (<38%) or Overlord Malakor is close
    const hpStress =
      allowLowHpHeartbeat && playerHealth < 38 ? (38 - playerHealth) / 38 : 0;
    const bossStress =
      bossDist !== null && bossDist < 18 ? (1 - bossDist / 18) * 0.85 : 0;
    const heartStress = Math.max(hpStress, bossStress);

    if (heartStress > 0.04) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        // Accelerates from ~66 BPM (0.9s) up to frantic ~158 BPM (0.38s) near death
        this.heartbeatTimer = Math.max(0.38, 0.92 - heartStress * 0.54);
        this.playHeartbeatPulse(heartStress);
      }
    } else {
      this.heartbeatTimer = 0.25;
    }

    // 2. Random ambient dread sounds (distant metallic bangs, distorted breathing, hull creaks)
    const dreadRate = nearestHeavyDist < 14 ? 1.35 : 1.0;
    this.ambientDreadTimer -= dt * dreadRate;
    if (this.ambientDreadTimer <= 0) {
      this.ambientDreadTimer = 5.5 + Math.random() * 6.5;
      this.playRandomAmbientDread();
    }
  }

  private playHeartbeatPulse(stress: number): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const gain = 0.16 + stress * 0.28;

    // "LUB" (primary systolic thump) + "DUB" (+118ms diastolic valve thump)
    this.quickTone(ctx, out, 'sine', 64, 28, t, 0.11, gain);
    this.quickTone(ctx, out, 'triangle', 52, 24, t + 0.118, 0.13, gain * 0.82);
  }

  private playRandomAmbientDread(): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const roll = Math.floor(Math.random() * 3);

    if (roll === 0) {
      // Distant metallic hull impact with 3 cavernous industrial echo taps
      const base = 145 + Math.random() * 75;
      for (let tap = 0; tap < 3; tap++) {
        const dtTap = tap * 0.21;
        const decay = Math.pow(0.46, tap);
        this.synthMetallicClang(ctx, out, base, t + dtTap, 0.34, 0.15 * decay);
      }
    } else if (roll === 1 && this.whiteNoiseBuf) {
      // Distorted haunted breathing / vent whisper in the dark
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(480, t);
      bp.frequency.linearRampToValueAtTime(920, t + 0.38);
      bp.frequency.exponentialRampToValueAtTime(340, t + 0.95);
      bp.Q.value = 5.5;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.11, t + 0.32);
      env.gain.exponentialRampToValueAtTime(0.001, t + 1.0);

      src.connect(bp);
      bp.connect(env);
      env.connect(out);
      src.start(t, 0, 1.05);
      src.stop(t + 1.08);
    } else {
      // Stressed steel bulkhead groan / station hull creak
      const startF = 62 + Math.random() * 28;
      this.quickTone(ctx, out, 'sawtooth', startF, startF * 0.76, t, 0.85, 0.09);
      this.quickTone(ctx, out, 'sine', startF * 0.5, startF * 0.42, t, 0.9, 0.14);
    }
  }

  playBossRoar(phase: 1 | 2 | 3): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const root = phase === 3 ? 68 : phase === 2 ? 62 : 55;
    const freqs = [root, root * 1.414, root * 2.01]; // Dissonant abyssal tritone stack

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.hardDriveCurve;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280, t);
    filter.frequency.linearRampToValueAtTime(1150, t + 0.25);
    filter.frequency.exponentialRampToValueAtTime(220, t + 0.85);
    filter.Q.value = 3.5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.01, t);
    env.gain.linearRampToValueAtTime(0.46, t + 0.12);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.9);

    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 1.12, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.76, t + 0.88);
      osc.connect(shaper);
      osc.start(t);
      osc.stop(t + 0.92);
    }

    shaper.connect(filter);
    filter.connect(env);
    env.connect(out);
  }

  playBossAttack(dist: number): void {
    if (!this.canPlayThrottled('boss_atk', 90)) return;
    const att = this.spatialGain(dist, 30);
    if (att <= 0.03) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    this.quickTone(ctx, out, 'sawtooth', 360, 74, t, 0.25, 0.36 * att);
    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.22, 1100, 'lowpass', 0.34 * att, 1.2, true);
    }
  }

  playBossExplosion(isFinal: boolean): void {
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    const dur = isFinal ? 0.95 : 0.44;
    this.quickTone(ctx, out, 'sine', isFinal ? 130 : 105, 20, t, dur, isFinal ? 0.82 : 0.52);
    if (this.brownNoiseBuf) {
      this.burstNoise(
        ctx,
        out,
        this.brownNoiseBuf,
        t,
        dur,
        isFinal ? 1200 : 820,
        'lowpass',
        isFinal ? 0.78 : 0.5,
        1.1,
        true
      );
    }
  }

  /**
   * Deep subterranean tectonic rumble during Seismic Fracture, Monolith & Shockwave telegraphs.
   */
  playSeismicRumble(duration = 1.55, intensity = 0.85): void {
    if (!this.canPlayThrottled('seismic_rumble', 260)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const dur = Math.max(0.45, Math.min(2.4, duration));
    const amp = Math.max(0.2, Math.min(1.0, intensity));

    // Sub-bass tectonic fault oscillators (34Hz & 51Hz) with 12Hz tremor modulation
    const sub = ctx.createOscillator();
    const grit = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();

    sub.type = 'sine';
    grit.type = 'sawtooth';
    lfo.type = 'sine';

    sub.frequency.setValueAtTime(36, t);
    sub.frequency.linearRampToValueAtTime(46, t + dur * 0.65);
    sub.frequency.exponentialRampToValueAtTime(24, t + dur);

    grit.frequency.setValueAtTime(54, t);
    grit.frequency.linearRampToValueAtTime(68, t + dur * 0.7);
    grit.frequency.exponentialRampToValueAtTime(32, t + dur);

    lfo.frequency.setValueAtTime(12.5, t);
    lfoGain.gain.setValueAtTime(11, t);
    lfo.connect(lfoGain);
    lfoGain.connect(grit.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(145, t);
    lp.frequency.linearRampToValueAtTime(260, t + dur * 0.75);
    lp.frequency.exponentialRampToValueAtTime(95, t + dur);
    lp.Q.value = 2.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(0.36 * amp, t + Math.min(0.28, dur * 0.25));
    env.gain.linearRampToValueAtTime(0.42 * amp, t + dur * 0.78);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    sub.connect(lp);
    grit.connect(lp);
    if (this.softDriveCurve) {
      const drive = ctx.createWaveShaper();
      drive.curve = this.softDriveCurve;
      lp.connect(drive);
      drive.connect(env);
    } else {
      lp.connect(env);
    }
    env.connect(out);

    lfo.start(t);
    sub.start(t);
    grit.start(t);
    lfo.stop(t + dur + 0.03);
    sub.stop(t + dur + 0.03);
    grit.stop(t + dur + 0.03);

    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, dur, 240, 'lowpass', 0.38 * amp, 1.3, true);
    }
  }

  /**
   * Visceral deep rock fracture & floor collapse SFX when cathedral slabs shatter into `-1.1` magma chasms.
   */
  playRockFractureCollapse(dist = 4.0): void {
    if (!this.canPlayThrottled('rock_fracture', 140)) return;
    const att = this.spatialGain(dist, 34);
    if (att <= 0.03) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    // 1. Sharp stone-slab split crack transient
    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.11, 1580, 'bandpass', 0.54 * att, 1.9, true);
    }

    // 2. FM brittle basalt/granite fracture drop (295Hz -> 44Hz)
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modG = ctx.createGain();
    car.type = 'sawtooth';
    mod.type = 'square';
    car.frequency.setValueAtTime(295, t);
    car.frequency.exponentialRampToValueAtTime(42, t + 0.28);
    mod.frequency.setValueAtTime(178, t);
    mod.frequency.exponentialRampToValueAtTime(36, t + 0.28);
    modG.gain.setValueAtTime(190, t);
    modG.gain.exponentialRampToValueAtTime(16, t + 0.28);

    const crackEnv = ctx.createGain();
    crackEnv.gain.setValueAtTime(0.001, t);
    crackEnv.gain.linearRampToValueAtTime(0.42 * att, t + 0.008);
    crackEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.3);

    mod.connect(modG);
    modG.connect(car.frequency);
    if (this.hardDriveCurve) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.hardDriveCurve;
      car.connect(shaper);
      shaper.connect(crackEnv);
    } else {
      car.connect(crackEnv);
    }
    crackEnv.connect(out);
    mod.start(t);
    car.start(t);
    mod.stop(t + 0.32);
    car.stop(t + 0.32);

    // 3. Heavy cavernous chasm sub-bass drop + tumbling boulder avalanche + magma vent hiss
    this.quickTone(ctx, out, 'sine', 118, 21, t + 0.015, 0.62, 0.72 * att);
    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t + 0.02, 0.65, 520, 'lowpass', 0.66 * att, 1.2, true);
    }
    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t + 0.14, 0.48, 860, 'bandpass', 0.22 * att, 2.2, false);
    }
  }

  /**
   * Tectonic grinding ascent of 3D Obsidian Monoliths (`isCollapse = false`)
   * or violent crystalline volcanic-glass shrapnel detonation (`isCollapse = true`).
   */
  playObsidianMonolithRise(isCollapse = false, dist = 6.0): void {
    const key = isCollapse ? 'monolith_blast' : 'monolith_rise';
    if (!this.canPlayThrottled(key, 120)) return;
    const att = this.spatialGain(dist, 34);
    if (att <= 0.03) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    if (!isCollapse) {
      // Grinding stone-on-obsidian upward emergence + heavy lock-in thud
      this.quickTone(ctx, out, 'sawtooth', 46, 108, t, 0.52, 0.34 * att);
      this.quickTone(ctx, out, 'sine', 34, 64, t, 0.54, 0.44 * att);
      if (this.brownNoiseBuf) {
        this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.54, 460, 'lowpass', 0.52 * att, 1.5, true);
      }
      // Crystalline obsidian resonance chime + final lock impact
      this.synthMetallicClang(ctx, out, 235, t + 0.08, 0.38, 0.16 * att);
      this.quickTone(ctx, out, 'sine', 96, 26, t + 0.44, 0.2, 0.48 * att);
      return;
    }

    // Violent volcanic-glass / obsidian monolith explosion
    this.quickTone(ctx, out, 'sine', 136, 24, t, 0.48, 0.68 * att);
    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t, 0.46, 780, 'lowpass', 0.58 * att, 1.2, true);
    }
    if (this.whiteNoiseBuf) {
      // Razor-sharp obsidian glass shrapnel bursts
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.16, 2450, 'bandpass', 0.52 * att, 2.4, true);
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t + 0.045, 0.22, 1320, 'bandpass', 0.38 * att, 2.0, true);
    }
    this.synthMetallicClang(ctx, out, 385, t + 0.01, 0.32, 0.24 * att);
  }

  /**
   * Colossal sub-bass shockwave pulse & sweeping infernal fire-ring roar for Malakor's Abyssal Shockwave.
   */
  playAbyssalShockwavePulse(): void {
    if (!this.canPlayThrottled('abyssal_shockwave', 220)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    // 1. Massive chest-rattling sub-bass shock pulse (104Hz -> 19Hz)
    this.quickTone(ctx, out, 'sine', 104, 19, t, 0.82, 0.82);

    // 2. Dissonant abyssal brass/tritone blast (54Hz + 76Hz)
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscB.type = 'sawtooth';
    oscA.frequency.setValueAtTime(58, t);
    oscA.frequency.exponentialRampToValueAtTime(34, t + 0.78);
    oscB.frequency.setValueAtTime(82, t);
    oscB.frequency.exponentialRampToValueAtTime(48, t + 0.78);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(980, t);
    lp.frequency.exponentialRampToValueAtTime(190, t + 0.78);
    lp.Q.value = 2.8;

    const hornEnv = ctx.createGain();
    hornEnv.gain.setValueAtTime(0.001, t);
    hornEnv.gain.linearRampToValueAtTime(0.38, t + 0.03);
    hornEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.8);

    if (this.hardDriveCurve) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.hardDriveCurve;
      oscA.connect(shaper);
      oscB.connect(shaper);
      shaper.connect(lp);
    } else {
      oscA.connect(lp);
      oscB.connect(lp);
    }
    lp.connect(hornEnv);
    hornEnv.connect(out);
    oscA.start(t);
    oscB.start(t);
    oscA.stop(t + 0.82);
    oscB.stop(t + 0.82);

    // 3. Expanding infernal fire-wave sweep across the cathedral floor
    if (this.whiteNoiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(260, t);
      bp.frequency.exponentialRampToValueAtTime(1150, t + 0.28);
      bp.frequency.exponentialRampToValueAtTime(320, t + 0.95);
      bp.Q.value = 1.9;

      const fEnv = ctx.createGain();
      fEnv.gain.setValueAtTime(0.001, t);
      fEnv.gain.linearRampToValueAtTime(0.42, t + 0.08);
      fEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.96);

      src.connect(bp);
      bp.connect(fEnv);
      fEnv.connect(out);
      src.start(t, 0, 1.0);
      src.stop(t + 1.02);
    }
  }

  // ===========================================================================
  // UI CONSOLE FEEDBACK
  // ===========================================================================

  playUiClick(): void {
    const g = this.getReadyUiGraph();
    if (!g) return;
    this.quickTone(g.ctx, g.out, 'triangle', 740, 920, g.ctx.currentTime, 0.035, 0.14);
  }

  playUiConfirm(): void {
    const g = this.getReadyUiGraph();
    if (!g) return;
    const t = g.ctx.currentTime;
    this.quickTone(g.ctx, g.out, 'triangle', 587.33, 587.33, t, 0.055, 0.18);
    this.quickTone(g.ctx, g.out, 'triangle', 880, 880, t + 0.055, 0.1, 0.2);
  }

  // ===========================================================================
  // PROCEDURAL SYNTH-METAL / INDUSTRIAL LOOPING MUSIC SEQUENCER (3 THEMES)
  // ===========================================================================

  getMusicTheme(): MusicTheme {
    return this.currentTheme;
  }

  setMusicTheme(theme: MusicTheme): void {
    if (this.currentTheme === theme) return;
    this.currentTheme = theme;

    this.fadeOutActiveTrackBus();
    this.stopSchedulerInterval();

    if (theme === 'none') {
      return;
    }

    if (this.ctx && this.ctx.state === 'running') {
      this.startMusicScheduler();
    }
  }

  stopAllAudioForReset(): void {
    this.clearTransientSfxTimers();
    this.setMusicTheme('none');
  }

  private stopSchedulerInterval(): void {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private fadeOutActiveTrackBus(): void {
    if (!this.ctx || !this.activeTrackBus) {
      this.activeTrackBus = null;
      return;
    }
    const oldBus = this.activeTrackBus;
    this.activeTrackBus = null;
    const t = this.ctx.currentTime;
    try {
      oldBus.gain.cancelScheduledValues(t);
      oldBus.gain.setValueAtTime(oldBus.gain.value, t);
      oldBus.gain.linearRampToValueAtTime(0.0001, t + 0.06);
      window.setTimeout(() => {
        try {
          oldBus.disconnect();
        } catch {
          // Ignore
        }
      }, 90);
    } catch {
      // Ignore
    }
  }

  private startMusicScheduler(): void {
    if (!this.ctx || !this.musicBus || this.currentTheme === 'none') return;
    this.stopSchedulerInterval();

    const trackBus = this.ctx.createGain();
    trackBus.gain.setValueAtTime(0.001, this.ctx.currentTime);
    trackBus.gain.linearRampToValueAtTime(1.0, this.ctx.currentTime + 0.08);
    trackBus.connect(this.musicBus);
    this.activeTrackBus = trackBus;

    this.currentStep = 0;
    this.nextStepTime = this.ctx.currentTime + 0.04;

    this.schedulerId = window.setInterval(() => {
      this.advanceSequencer();
    }, 42);
  }

  private advanceSequencer(): void {
    if (
      !this.ctx ||
      !this.activeTrackBus ||
      this.currentTheme === 'none' ||
      this.ctx.state !== 'running'
    ) {
      return;
    }

    const bpm =
      this.currentTheme === 'boss' ? 136 : this.currentTheme === 'combat' ? 64 : 56;
    const stepDur = 60 / bpm / 4; // 16th-note resolution

    // Prevent catch-up burst if tab was frozen
    if (this.nextStepTime < this.ctx.currentTime - 0.25) {
      this.nextStepTime = this.ctx.currentTime + 0.02;
    }

    const lookAhead = 0.13;
    while (this.nextStepTime < this.ctx.currentTime + lookAhead) {
      if (this.musicVolume > 0.002) {
        this.scheduleMusicStep(
          this.ctx,
          this.activeTrackBus,
          this.currentTheme,
          this.currentStep,
          this.nextStepTime,
          stepDur
        );
      }
      this.nextStepTime += stepDur;
      this.currentStep = (this.currentStep + 1) & 63;
    }
  }

  private scheduleMusicStep(
    ctx: AudioContext,
    bus: GainNode,
    theme: Exclude<MusicTheme, 'none'>,
    step: number,
    t: number,
    stepDur: number
  ): void {
    const stepInBar = step & 15;

    if (theme === 'menu') {
      const droneNote = MENU_DRONE[step];
      if (droneNote > 0) {
        this.synthSubDroneVoice(ctx, bus, midiToFreq(droneNote), t, stepDur * 7.8, 0.38);
      }
      const chimeNote = MENU_CHIME[step];
      if (chimeNote > 0) {
        this.synthDissonantEchoBell(ctx, bus, midiToFreq(chimeNote), t, stepDur * 3.2, 0.11);
      }
      if (stepInBar === 0) {
        this.synthKick(ctx, bus, t, 0.28);
      }
      if (step === 24 || step === 56) {
        this.synthMetallicClang(ctx, bus, 168, t, 0.42, 0.12);
      }
      return;
    }

    if (theme === 'combat') {
      const subNote = HORROR_SUB_DRONE[step];
      if (subNote > 0) {
        this.synthSubDroneVoice(ctx, bus, midiToFreq(subNote), t, stepDur * 5.8, 0.36);
      }
      const dissNote = HORROR_DISSONANCE[step];
      if (dissNote > 0) {
        this.synthDissonantEchoBell(ctx, bus, midiToFreq(dissNote), t, stepDur * 3.5, 0.1);
      }

      // Sparse cavernous industrial echoes & slow dread pulse
      if (stepInBar === 0) {
        this.synthKick(ctx, bus, t, 0.26);
      }
      if (stepInBar === 10 && (step & 16) !== 0) {
        this.synthMetallicClang(ctx, bus, 132 + (step & 7) * 14, t, 0.38, 0.11);
      }
      return;
    }

    // Theme === 'boss': Overlord Malakor Abyssal Ritual Industrial Horror
    const bossNote = BOSS_RIFF[step];
    if (bossNote > 0) {
      const accent = bossNote >= 30 ? 0.36 : 0.28;
      this.synthBassVoice(ctx, bus, midiToFreq(bossNote), t, stepDur * 1.45, accent, true);
    }
    const choirNote = BOSS_CHOIR[step];
    if (choirNote > 0) {
      this.synthDissonantEchoBell(ctx, bus, midiToFreq(choirNote), t, stepDur * 2.4, 0.14);
    }

    if (stepInBar === 0 || stepInBar === 4 || stepInBar === 8 || stepInBar === 12 || stepInBar === 14) {
      this.synthKick(ctx, bus, t, (stepInBar & 3) === 0 ? 0.44 : 0.3);
    }
    if (stepInBar === 4 || stepInBar === 12) {
      this.synthMetallicClang(ctx, bus, 210, t, 0.24, 0.24);
    }
  }

  // ===========================================================================
  // LOW-LEVEL SYNTHESIS BUILDING BLOCKS
  // ===========================================================================

  private synthBassVoice(
    ctx: AudioContext,
    bus: GainNode,
    freq: number,
    t: number,
    dur: number,
    peak: number,
    distorted: boolean
  ): void {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);

    const sub = ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.setValueAtTime(freq * 0.5, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(distorted ? 1350 : 620, t);
    filter.frequency.exponentialRampToValueAtTime(distorted ? 290 : 180, t + dur);
    filter.Q.value = distorted ? 2.6 : 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    if (distorted && this.softDriveCurve) {
      const drive = ctx.createWaveShaper();
      drive.curve = this.softDriveCurve;
      osc.connect(drive);
      sub.connect(drive);
      drive.connect(filter);
    } else {
      osc.connect(filter);
      sub.connect(filter);
    }

    filter.connect(env);
    env.connect(bus);

    osc.start(t);
    sub.start(t);
    osc.stop(t + dur + 0.015);
    sub.stop(t + dur + 0.015);
  }

  private synthSubDroneVoice(
    ctx: AudioContext,
    bus: GainNode,
    freq: number,
    t: number,
    dur: number,
    peak: number
  ): void {
    const sub = ctx.createOscillator();
    const saw1 = ctx.createOscillator();
    const saw2 = ctx.createOscillator();
    sub.type = 'sine';
    saw1.type = 'sawtooth';
    saw2.type = 'sawtooth';

    sub.frequency.setValueAtTime(freq * 0.5, t);
    saw1.frequency.setValueAtTime(freq, t);
    saw2.frequency.setValueAtTime(freq * 1.014, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(140, t);
    filter.frequency.linearRampToValueAtTime(260, t + dur * 0.45);
    filter.frequency.exponentialRampToValueAtTime(95, t + dur);
    filter.Q.value = 3.2;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(peak, t + dur * 0.25);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    sub.connect(filter);
    saw1.connect(filter);
    saw2.connect(filter);
    filter.connect(env);
    env.connect(bus);

    sub.start(t);
    saw1.start(t);
    saw2.start(t);
    sub.stop(t + dur + 0.03);
    saw1.stop(t + dur + 0.03);
    saw2.stop(t + dur + 0.03);
  }

  private synthDissonantEchoBell(
    ctx: AudioContext,
    bus: GainNode,
    freq: number,
    t: number,
    dur: number,
    peak: number
  ): void {
    for (let tap = 0; tap < 2; tap++) {
      const start = t + tap * 0.26;
      const amp = peak * (tap === 0 ? 1 : 0.42);

      const car = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modG = ctx.createGain();
      car.type = 'sine';
      mod.type = 'triangle';
      car.frequency.setValueAtTime(freq, start);
      mod.frequency.setValueAtTime(freq * 1.414, start);
      modG.gain.setValueAtTime(freq * 0.55, start);
      modG.gain.exponentialRampToValueAtTime(2, start + dur);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, start);
      env.gain.linearRampToValueAtTime(amp, start + 0.03);
      env.gain.exponentialRampToValueAtTime(0.0008, start + dur);

      mod.connect(modG);
      modG.connect(car.frequency);
      car.connect(env);
      env.connect(bus);

      mod.start(start);
      car.start(start);
      mod.stop(start + dur + 0.02);
      car.stop(start + dur + 0.02);
    }
  }

  private synthMetallicClang(
    ctx: AudioContext,
    bus: GainNode,
    freq: number,
    t: number,
    dur: number,
    peak: number
  ): void {
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modG = ctx.createGain();
    car.type = 'square';
    mod.type = 'sawtooth';
    car.frequency.setValueAtTime(freq, t);
    car.frequency.exponentialRampToValueAtTime(freq * 0.78, t + dur);
    mod.frequency.setValueAtTime(freq * 2.37, t);
    modG.gain.setValueAtTime(freq * 1.9, t);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq * 3.1, t);
    bp.Q.value = 3.8;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    mod.connect(modG);
    modG.connect(car.frequency);
    car.connect(bp);
    bp.connect(env);
    env.connect(bus);

    mod.start(t);
    car.start(t);
    mod.stop(t + dur + 0.02);
    car.stop(t + dur + 0.02);
  }

  /**
   * Visceral procedural cranial impact SFX for Critical Headshots:
   * High-impact skull/visor fracture snap + wet FM bone/tissue crunch + sharp critical ping.
   */
  playHeadshotCrunch(): void {
    if (!this.canPlayThrottled('headshot_crit', 50)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;

    // 1. Sharp bone / helmet visor fracture crack
    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.068, 2350, 'bandpass', 0.52, 2.7, true);
    }

    // 2. Wet visceral cranial squash
    if (this.brownNoiseBuf) {
      this.burstNoise(ctx, out, this.brownNoiseBuf, t + 0.008, 0.135, 840, 'lowpass', 0.58, 1.4, true);
    }

    // 3. FM modulated skull crunch drop (370Hz -> 64Hz)
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    car.type = 'sawtooth';
    mod.type = 'square';
    car.frequency.setValueAtTime(370, t);
    car.frequency.exponentialRampToValueAtTime(64, t + 0.115);
    mod.frequency.setValueAtTime(520, t);
    mod.frequency.exponentialRampToValueAtTime(115, t + 0.115);
    modGain.gain.setValueAtTime(240, t);
    modGain.gain.exponentialRampToValueAtTime(18, t + 0.115);

    const crunchEnv = ctx.createGain();
    crunchEnv.gain.setValueAtTime(0.001, t);
    crunchEnv.gain.linearRampToValueAtTime(0.36, t + 0.004);
    crunchEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

    mod.connect(modGain);
    modGain.connect(car.frequency);
    if (this.hardDriveCurve) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.hardDriveCurve;
      car.connect(shaper);
      shaper.connect(crunchEnv);
    } else {
      car.connect(crunchEnv);
    }
    crunchEnv.connect(out);
    mod.start(t);
    car.start(t);
    mod.stop(t + 0.13);
    car.stop(t + 0.13);

    // 4. Crisp metallic critical confirmation transient
    this.quickTone(ctx, out, 'triangle', 1480, 1020, t, 0.065, 0.15);
  }

  /**
   * Dull heavy armored-boot landing thud when dropping down stairs, ledges or into basements.
   */
  playLandingThud(intensity = 0.7): void {
    if (!this.canPlayThrottled('land_thud', 90)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const amp = Math.max(0.18, Math.min(1.0, intensity));

    // Sub-bass floor thud
    this.quickTone(ctx, out, 'sine', 96, 26, t, 0.135, 0.42 * amp);

    // Filtered low-end boot & armor weight impact
    if (this.brownNoiseBuf) {
      this.burstNoise(
        ctx,
        out,
        this.brownNoiseBuf,
        t,
        0.115,
        310 + amp * 120,
        'lowpass',
        0.46 * amp,
        1.2,
        true
      );
    }

    // Subtle metallic tactical harness clink
    if (this.whiteNoiseBuf && amp > 0.35) {
      this.burstNoise(
        ctx,
        out,
        this.whiteNoiseBuf,
        t + 0.012,
        0.048,
        1080,
        'bandpass',
        0.09 * amp,
        2.4,
        false
      );
    }
  }

  /**
   * Tactical VHF Radio PTT Open SFX:
   * Crisp mechanical push-to-talk relay click + military squelch chirp + bandpass static burst.
   */
  playRadioOpen(distortion = 0.2): void {
    if (!this.canPlayThrottled('radio_open', 140)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const dist = Math.max(0, Math.min(1, distortion));

    // 1. Sharp mechanical PTT switch transient click
    this.quickTone(ctx, out, 'square', 2100, 620, t, 0.018, 0.16);
    if (this.whiteNoiseBuf) {
      this.burstNoise(ctx, out, this.whiteNoiseBuf, t, 0.022, 3100, 'highpass', 0.2, 1.4, false);
    }

    // 2. Two-tone tactical squelch chirp (warps under dimensional breach interference)
    const detune = dist > 0.4 ? -110 * dist : 0;
    this.quickTone(ctx, out, 'triangle', 1180 + detune, 1210 + detune, t + 0.018, 0.042, 0.12);
    this.quickTone(
      ctx,
      out,
      dist > 0.5 ? 'sawtooth' : 'triangle',
      1660 + detune * 1.4,
      1580 + detune,
      t + 0.062,
      0.052,
      0.11
    );

    // 3. Bandpass VHF radio carrier static burst
    if (this.whiteNoiseBuf) {
      const staticDur = 0.13 + dist * 0.14;
      const staticGain = 0.13 + dist * 0.14;
      this.burstNoise(
        ctx,
        out,
        this.whiteNoiseBuf,
        t + 0.014,
        staticDur,
        1520 - dist * 320,
        'bandpass',
        staticGain,
        2.2,
        true
      );
    }
  }

  /**
   * Subtle mid-transmission VHF carrier crackle when advancing to a high-tension segment.
   */
  playRadioStaticBurst(distortion = 0.25): void {
    if (!this.canPlayThrottled('radio_static', 180)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const dist = Math.max(0, Math.min(1, distortion));

    if (this.whiteNoiseBuf) {
      this.burstNoise(
        ctx,
        out,
        this.whiteNoiseBuf,
        t,
        0.075 + dist * 0.09,
        1420 - dist * 260,
        'bandpass',
        0.08 + dist * 0.11,
        2.5,
        true
      );
    }
    this.quickTone(ctx, out, 'sine', 1360 - dist * 280, 980, t + 0.01, 0.032, 0.055);
  }

  /**
   * Tactical VHF Radio PTT Close SFX:
   * Squelch tail static hiss + mechanical relay cut-off click.
   */
  playRadioClose(distortion = 0.2): void {
    if (!this.canPlayThrottled('radio_close', 140)) return;
    const g = this.getReadySfxGraph();
    if (!g) return;
    const { ctx, out } = g;
    const t = ctx.currentTime;
    const dist = Math.max(0, Math.min(1, distortion));

    // 1. VHF squelch tail noise burst
    if (this.whiteNoiseBuf) {
      const tailDur = 0.11 + dist * 0.11;
      this.burstNoise(
        ctx,
        out,
        this.whiteNoiseBuf,
        t,
        tailDur,
        1340 - dist * 240,
        'bandpass',
        0.14 + dist * 0.12,
        2.4,
        true
      );
    }

    // 2. Cut-off drop beep + mechanical PTT release click
    const clickAt = t + 0.085 + dist * 0.05;
    this.quickTone(ctx, out, 'triangle', 1040, 640, t + 0.01, 0.048, 0.09);
    this.quickTone(ctx, out, 'square', 1450, 420, clickAt, 0.016, 0.15);
    if (this.whiteNoiseBuf) {
      this.burstNoise(
        ctx,
        out,
        this.whiteNoiseBuf,
        clickAt,
        0.02,
        2800,
        'highpass',
        0.16,
        1.5,
        false
      );
    }
  }

  private synthKick(ctx: AudioContext, bus: GainNode, t: number, peak: number): void {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.14);

    const env = ctx.createGain();
    env.gain.setValueAtTime(peak, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    osc.connect(env);
    env.connect(bus);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  private quickTone(
    ctx: AudioContext,
    out: GainNode,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    t: number,
    dur: number,
    peak: number
  ): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(16, startFreq), t);
    if (Math.abs(endFreq - startFreq) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(16, endFreq), t + dur);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.015);
  }

  private burstNoise(
    ctx: AudioContext,
    out: GainNode,
    buf: AudioBuffer,
    t: number,
    dur: number,
    cutoffHz: number,
    filterType: BiquadFilterType,
    peak: number,
    q = 1.0,
    saturate = false
  ): void {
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
    env.gain.linearRampToValueAtTime(peak, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(filter);
    if (saturate && this.softDriveCurve) {
      const drive = ctx.createWaveShaper();
      drive.curve = this.softDriveCurve;
      filter.connect(drive);
      drive.connect(env);
    } else {
      filter.connect(env);
    }
    env.connect(out);

    src.start(t, offset, dur + 0.02);
    src.stop(t + dur + 0.025);
  }
}
