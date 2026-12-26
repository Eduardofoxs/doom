import { ProceduralSoundEngine } from '../audio/soundEngine';
import { MateoMood, RadioSegment, RadioTransmission } from '../story/radioStory';

type PanelLifecycle = 'idle' | 'opening' | 'active' | 'closing';

const SQUELCH_OPEN_SEC = 0.22;
const SQUELCH_CLOSE_SEC = 0.24;
const CHARS_PER_SEC = 56;

/**
 * Stylized Upper-Right Tactical Radio Comms Panel for Corporal Mateo Reyes.
 * Features:
 * - Non-intrusive top-right HUD placement (never overlaps bottom status bar or mobile touch controls)
 * - 32x36 procedural animated pixel-art portrait of Mateo (blinking, darting eyes, talking mouth,
 *   progressive sweat droplets, escalating dread expressions, and VHF/dimensional static snow)
 * - 136x18 live reactive audio waveform oscilloscope synced to speech syllables & static spikes
 */
export class MateoRadioPanel {
  readonly rootEl: HTMLDivElement;
  private readonly channelEl: HTMLSpanElement;
  private readonly signalEl: HTMLSpanElement;
  private readonly textEl: HTMLDivElement;

  private readonly portraitCanvas: HTMLCanvasElement;
  private readonly portraitCtx: CanvasRenderingContext2D;

  private readonly waveCanvas: HTMLCanvasElement;
  private readonly waveCtx: CanvasRenderingContext2D;

  private readonly queue: RadioTransmission[] = [];
  private currentTx: RadioTransmission | null = null;
  private segmentIndex = 0;
  private phase: PanelLifecycle = 'idle';
  private phaseTimer = 0;
  private segmentElapsed = 0;
  private animClock = 0;

  private blinkTimer = 2.2;
  private isBlinking = false;
  private eyeLookX: -1 | 0 | 1 = 0;
  private eyeLookY: -1 | 0 = 0;
  private eyeDartTimer = 0.9;
  private lastRenderedChars = -1;
  private noiseSeed = 0x2f91a3b7;

  constructor(private readonly sound: ProceduralSoundEngine) {
    this.injectStyles();

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'pb-radio-panel pb-hidden-el';

    const header = document.createElement('div');
    header.className = 'pb-radio-hdr';

    const leftHdr = document.createElement('div');
    leftHdr.className = 'pb-radio-hdr-left';

    const led = document.createElement('span');
    led.className = 'pb-radio-led';

    this.channelEl = document.createElement('span');
    this.channelEl.className = 'pb-radio-chan';
    this.channelEl.textContent = 'CABO MATEO REYES // FREC. 114.8 MHz';

    leftHdr.append(led, this.channelEl);

    this.signalEl = document.createElement('span');
    this.signalEl.className = 'pb-radio-sig';
    this.signalEl.textContent = 'SEÑAL 92%';

    header.append(leftHdr, this.signalEl);

    const body = document.createElement('div');
    body.className = 'pb-radio-body';

    const portraitWrap = document.createElement('div');
    portraitWrap.className = 'pb-radio-face-bezel';

    this.portraitCanvas = document.createElement('canvas');
    this.portraitCanvas.width = 32;
    this.portraitCanvas.height = 36;
    this.portraitCanvas.className = 'pb-radio-face-cv';
    const pCtx = this.portraitCanvas.getContext('2d');
    if (!pCtx) {
      throw new Error('PHOBOS BREACH: Failed to create MateoRadioPanel portrait context');
    }
    this.portraitCtx = pCtx;
    this.portraitCtx.imageSmoothingEnabled = false;
    portraitWrap.appendChild(this.portraitCanvas);

    const rightCol = document.createElement('div');
    rightCol.className = 'pb-radio-content';

    this.waveCanvas = document.createElement('canvas');
    this.waveCanvas.width = 136;
    this.waveCanvas.height = 18;
    this.waveCanvas.className = 'pb-radio-wave-cv';
    const wCtx = this.waveCanvas.getContext('2d');
    if (!wCtx) {
      throw new Error('PHOBOS BREACH: Failed to create MateoRadioPanel waveform context');
    }
    this.waveCtx = wCtx;
    this.waveCtx.imageSmoothingEnabled = false;

    this.textEl = document.createElement('div');
    this.textEl.className = 'pb-radio-txt';

    rightCol.append(this.waveCanvas, this.textEl);
    body.append(portraitWrap, rightCol);
    this.rootEl.append(header, body);
  }

  setBossBarOffset(active: boolean): void {
    this.rootEl.classList.toggle('pb-radio-boss-offset', active);
  }

  enqueue(tx: RadioTransmission): void {
    if (this.currentTx?.id === tx.id) return;
    if (this.queue.some((q) => q.id === tx.id)) return;

    this.queue.push(tx);
    if (this.phase === 'idle') {
      this.beginNextTransmission();
    }
  }

  clear(): void {
    this.queue.length = 0;
    this.currentTx = null;
    this.phase = 'idle';
    this.phaseTimer = 0;
    this.segmentElapsed = 0;
    this.lastRenderedChars = -1;
    this.rootEl.classList.add('pb-hidden-el');
    this.rootEl.classList.remove('pb-radio-distorted', 'pb-radio-closing');
  }

  update(dt: number): void {
    if (this.phase === 'idle') {
      if (this.queue.length > 0) {
        this.beginNextTransmission();
      } else {
        return;
      }
    }

    if (!this.currentTx) return;
    this.animClock += dt;

    // Update eye blink & nervous glances
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      if (this.isBlinking) {
        this.isBlinking = false;
        this.blinkTimer = 1.8 + Math.random() * 2.1;
      } else {
        this.isBlinking = true;
        this.blinkTimer = 0.09;
      }
    }

    const seg = this.getActiveSegment();
    this.eyeDartTimer -= dt;
    if (this.eyeDartTimer <= 0) {
      if (seg.mood === 'uneasy') {
        // Glancing upward toward the ceiling ducts above his head!
        this.eyeDartTimer = 0.45 + Math.random() * 0.7;
        this.eyeLookY = Math.random() < 0.72 ? -1 : 0;
        const r = Math.random();
        this.eyeLookX = r < 0.35 ? -1 : r < 0.7 ? 1 : 0;
      } else if (seg.mood === 'desperate' || seg.mood === 'distorted') {
        this.eyeDartTimer = 0.35 + Math.random() * 0.55;
        this.eyeLookY = Math.random() < 0.3 ? -1 : 0;
        const r = Math.random();
        this.eyeLookX = r < 0.4 ? -1 : r < 0.8 ? 1 : 0;
      } else {
        this.eyeDartTimer = 0.9 + Math.random() * 1.1;
        this.eyeLookY = 0;
        this.eyeLookX = Math.random() < 0.25 ? -1 : Math.random() < 0.35 ? 1 : 0;
      }
    }

    let voiceEnvelope = 0;
    let effectiveStatic = seg.staticLevel;

    if (this.phase === 'opening') {
      this.phaseTimer += dt;
      const t = Math.min(1, this.phaseTimer / SQUELCH_OPEN_SEC);
      effectiveStatic = Math.max(seg.staticLevel, 0.92 * (1 - t * 0.7));
      voiceEnvelope = 0.15;
      if (this.phaseTimer >= SQUELCH_OPEN_SEC) {
        this.phase = 'active';
        this.segmentElapsed = 0;
        this.lastRenderedChars = -1;
      }
    } else if (this.phase === 'active') {
      this.segmentElapsed += dt;
      const fullText = seg.text;
      const visibleChars = Math.min(
        fullText.length,
        Math.max(1, Math.floor(this.segmentElapsed * CHARS_PER_SEC))
      );

      if (visibleChars !== this.lastRenderedChars) {
        this.lastRenderedChars = visibleChars;
        this.textEl.textContent = fullText.slice(0, visibleChars);
      }

      const isTyping = visibleChars < fullText.length;
      const postTypingHold = this.segmentElapsed - fullText.length / CHARS_PER_SEC;

      if (isTyping) {
        const ch = fullText.charCodeAt(Math.max(0, visibleChars - 1));
        const isPausePunct = ch === 32 || ch === 46 || ch === 44 || ch === 8212;
        const syllabic =
          0.52 +
          0.34 * Math.sin(this.animClock * 26.0) +
          0.22 * Math.cos(this.animClock * 41.0);
        voiceEnvelope = isPausePunct ? 0.16 : Math.max(0.22, Math.min(1.0, syllabic));
      } else if (postTypingHold < 0.65) {
        // Heavy breathing tail right after speaking
        voiceEnvelope = 0.18 + 0.12 * Math.sin(this.animClock * 11.0);
      } else {
        voiceEnvelope = 0.06;
      }

      if (this.segmentElapsed >= seg.durationSec) {
        if (this.segmentIndex + 1 < this.currentTx.segments.length) {
          this.segmentIndex++;
          this.segmentElapsed = 0;
          this.lastRenderedChars = -1;
          const nextSeg = this.getActiveSegment();
          this.rootEl.classList.toggle('pb-radio-distorted', nextSeg.staticLevel >= 0.48);
          this.sound.playRadioStaticBurst(Math.max(this.currentTx.distortion, nextSeg.staticLevel));
        } else {
          this.phase = 'closing';
          this.phaseTimer = 0;
          this.rootEl.classList.add('pb-radio-closing');
          this.sound.playRadioClose(Math.max(this.currentTx.distortion, seg.staticLevel));
        }
      }
    } else if (this.phase === 'closing') {
      this.phaseTimer += dt;
      const t = Math.min(1, this.phaseTimer / SQUELCH_CLOSE_SEC);
      effectiveStatic = Math.min(1, 0.55 + t * 0.45);
      voiceEnvelope = 0.05 * (1 - t);

      if (this.phaseTimer >= SQUELCH_CLOSE_SEC) {
        this.currentTx = null;
        this.phase = 'idle';
        this.rootEl.classList.add('pb-hidden-el');
        this.rootEl.classList.remove('pb-radio-distorted', 'pb-radio-closing');
        if (this.queue.length > 0) {
          this.beginNextTransmission();
        }
        return;
      }
    }

    this.drawMateoPortrait(seg, voiceEnvelope, effectiveStatic);
    this.drawWaveform(voiceEnvelope, effectiveStatic, seg.mood);
  }

  private beginNextTransmission(): void {
    const next = this.queue.shift();
    if (!next || next.segments.length === 0) return;

    this.currentTx = next;
    this.segmentIndex = 0;
    this.phase = 'opening';
    this.phaseTimer = 0;
    this.segmentElapsed = 0;
    this.lastRenderedChars = -1;

    const firstSeg = next.segments[0];
    this.channelEl.textContent = next.channelLabel;
    this.signalEl.textContent = next.signalLabel;
    this.textEl.textContent = '··· SINCRONIZANDO PORTADORA VHF ···';

    this.rootEl.classList.remove('pb-hidden-el', 'pb-radio-closing');
    this.rootEl.classList.toggle(
      'pb-radio-distorted',
      next.distortion >= 0.48 || firstSeg.staticLevel >= 0.48
    );

    this.sound.playRadioOpen(Math.max(next.distortion, firstSeg.staticLevel));
  }

  private getActiveSegment(): RadioSegment {
    if (!this.currentTx) {
      return {
        text: '',
        durationSec: 1,
        mood: 'relief',
        sweatLevel: 0,
        staticLevel: 0.1
      };
    }
    return this.currentTx.segments[
      Math.min(this.segmentIndex, this.currentTx.segments.length - 1)
    ];
  }

  private nextRand(): number {
    this.noiseSeed = (this.noiseSeed * 1664525 + 1013904223) | 0;
    return (this.noiseSeed >>> 8) / 16777216;
  }

  private pRect(x: number, y: number, w: number, h: number, color: string): void {
    this.portraitCtx.fillStyle = color;
    this.portraitCtx.fillRect(x, y, w, h);
  }

  /**
   * Procedural 32x36 Pixel-Art Portrait of Corporal Mateo Reyes:
   * UAC Field Comms Cap + raised welding/tech goggles + headset boom mic + expressive eyes/mouth +
   * progressive sweat droplets + real-time VHF/Breach static interference.
   */
  private drawMateoPortrait(
    seg: RadioSegment,
    voiceEnv: number,
    staticLevel: number
  ): void {
    const c = this.portraitCtx;
    c.clearRect(0, 0, 32, 36);

    const isBreach = seg.mood === 'distorted' || seg.mood === 'desperate';
    const glitchShift =
      staticLevel > 0.42 && this.nextRand() < staticLevel * 0.45
        ? this.nextRand() < 0.5
          ? -1
          : 1
        : 0;

    // 1. Tactical Comms Monitor Backdrop
    this.pRect(0, 0, 32, 36, isBreach ? '#1c0c18' : '#0b1918');
    this.pRect(1, 1, 30, 34, isBreach ? '#271022' : '#102422');

    // Subtle background grid lines
    this.pRect(1, 9, 30, 1, isBreach ? '#36162e' : '#16322f');
    this.pRect(1, 19, 30, 1, isBreach ? '#36162e' : '#16322f');
    this.pRect(1, 29, 30, 1, isBreach ? '#36162e' : '#16322f');

    const gx = glitchShift;

    // 2. UAC Comms Engineer Jacket & Shoulder Armor
    this.pRect(3 + gx, 30, 26, 6, '#243542');
    this.pRect(5 + gx, 29, 22, 2, '#354d5e');
    this.pRect(11 + gx, 30, 10, 6, '#1a232b'); // Inner tee
    this.pRect(6 + gx, 32, 3, 2, '#e8a948'); // Corporal rank stripe

    // 3. Mateo's Skin Tone (progressively paler under extreme terror/blood-loss shock)
    const pale = seg.mood === 'shock' || seg.mood === 'desperate';
    const skinHi = pale ? '#dfbfa6' : '#e0a77e';
    const skinMid = pale ? '#c59e82' : '#c6875e';
    const skinShd = pale ? '#967159' : '#995f3d';
    const skinDeep = '#693e27';

    // Head & Jaw
    this.pRect(7 + gx, 10, 18, 13, skinMid);
    this.pRect(9 + gx, 23, 14, 5, skinMid);
    this.pRect(11 + gx, 28, 10, 2, skinShd);

    // Cheekbones & shading
    this.pRect(7 + gx, 11, 2, 11, skinShd);
    this.pRect(23 + gx, 11, 2, 11, skinShd);
    this.pRect(10 + gx, 10, 12, 2, skinHi);

    // Light rugged jaw stubble (distinctive from protagonist)
    this.pRect(9 + gx, 24, 2, 3, '#7b533c');
    this.pRect(21 + gx, 24, 2, 3, '#7b533c');
    this.pRect(11 + gx, 27, 10, 1, '#7b533c');

    // Dark wavy hair sideburns under cap
    this.pRect(6 + gx, 9, 3, 5, '#201815');
    this.pRect(23 + gx, 9, 3, 5, '#201815');

    // 4. UAC Field Technician Cap + Raised Tactical Goggles on Brow
    this.pRect(6 + gx, 2, 20, 7, '#26343f');
    this.pRect(8 + gx, 1, 16, 2, '#344857');
    this.pRect(6 + gx, 8, 20, 2, '#18222a'); // Cap visor brim shadow
    // Goggles resting on cap forehead
    this.pRect(8 + gx, 4, 6, 4, '#161c22');
    this.pRect(18 + gx, 4, 6, 4, '#161c22');
    this.pRect(9 + gx, 5, 4, 2, '#4ad8c2'); // Cyan lens glint L
    this.pRect(19 + gx, 5, 4, 2, '#4ad8c2'); // Cyan lens glint R
    this.pRect(14 + gx, 5, 4, 2, '#3f4c56'); // Goggle bridge

    // Headset earpiece & Boom Microphone reaching across left cheek
    this.pRect(4 + gx, 12, 3, 8, '#2b363d');
    this.pRect(5 + gx, 14, 1, 4, '#58f2c8');
    this.pRect(6 + gx, 20, 3, 1, '#262f36');
    this.pRect(8 + gx, 21, 4, 1, '#262f36');
    this.pRect(11 + gx, 22, 2, 2, '#192024'); // Mic foam tip

    // 5. Expressive Eyebrows
    if (seg.mood === 'relief') {
      this.pRect(9 + gx, 12, 5, 1, '#221712');
      this.pRect(18 + gx, 12, 5, 1, '#221712');
    } else if (seg.mood === 'shock') {
      // High arched shock brows
      this.pRect(9 + gx, 11, 5, 1, '#221712');
      this.pRect(18 + gx, 11, 5, 1, '#221712');
    } else {
      // Tense inner-raised worried brows ('uneasy', 'distorted', 'desperate')
      this.pRect(9 + gx, 12, 2, 1, '#221712');
      this.pRect(11 + gx, 11, 3, 1, '#221712');
      this.pRect(18 + gx, 11, 3, 1, '#221712');
      this.pRect(21 + gx, 12, 2, 1, '#221712');
    }

    // 6. Animated Eyes
    if (this.isBlinking) {
      this.pRect(9 + gx, 15, 5, 1, '#2a1b14');
      this.pRect(18 + gx, 15, 5, 1, '#2a1b14');
    } else {
      const wideEyes = seg.mood === 'shock' || seg.mood === 'desperate';
      const eyeH = wideEyes ? 3 : 2;
      const eyeY = wideEyes ? 13 : 14;
      this.pRect(9 + gx, eyeY, 5, eyeH, '#f4efe8');
      this.pRect(18 + gx, eyeY, 5, eyeH, '#f4efe8');

      // Dark circles under eyes in high stress
      if (seg.sweatLevel >= 2) {
        this.pRect(9 + gx, eyeY + eyeH, 5, 1, '#84523b');
        this.pRect(18 + gx, eyeY + eyeH, 5, 1, '#84523b');
      }

      const pupilH = wideEyes ? 2 : eyeH;
      const pupilY = eyeY + (wideEyes && this.eyeLookY === 0 ? 1 : 0);
      const pxL = 11 + this.eyeLookX + gx;
      const pxR = 20 + this.eyeLookX + gx;
      this.pRect(pxL, pupilY, 2, pupilH, '#182026');
      this.pRect(pxR, pupilY, 2, pupilH, '#182026');
    }

    // Nose
    this.pRect(15 + gx, 14, 2, 5, skinHi);
    this.pRect(14 + gx, 19, 4, 1, skinShd);
    this.pRect(15 + gx, 20, 2, 1, skinDeep);

    // 7. Animated Talking / Strained Mouth
    const talkingOpen = voiceEnv > 0.42 ? (voiceEnv > 0.72 ? 2 : 1) : 0;
    if (talkingOpen === 2) {
      this.pRect(13 + gx, 22, 6, 3, '#260e0e');
      this.pRect(14 + gx, 22, 4, 1, '#efe7dc');
      this.pRect(14 + gx, 24, 4, 1, '#9e3232');
    } else if (talkingOpen === 1) {
      this.pRect(13 + gx, 23, 6, 2, '#2a1210');
      this.pRect(14 + gx, 23, 4, 1, '#e6ddd2');
    } else if (seg.mood === 'relief') {
      // Faint relieved half-smile
      this.pRect(13 + gx, 23, 6, 1, '#5e3424');
      this.pRect(19 + gx, 22, 1, 1, '#5e3424');
    } else if (seg.mood === 'shock' || seg.mood === 'desperate') {
      // Tense parted gasping mouth
      this.pRect(13 + gx, 23, 6, 2, '#2b1111');
      this.pRect(14 + gx, 23, 4, 1, '#ded5ca');
    } else {
      this.pRect(13 + gx, 23, 6, 1, '#4c281c');
    }

    // 8. Progressive Animated Sweat Droplets (sweatLevel 1..3)
    const dropSlide = Math.floor(this.animClock * 4.5) % 4;
    if (seg.sweatLevel >= 1) {
      this.pRect(22 + gx, 11 + (dropSlide >> 1), 1, 2, '#9cf6ff');
      this.pRect(22 + gx, 10 + (dropSlide >> 1), 1, 1, '#ffffff');
    }
    if (seg.sweatLevel >= 2) {
      const s2 = (dropSlide + 2) % 4;
      this.pRect(8 + gx, 16 + s2, 1, 2, '#8ceeff');
      this.pRect(21 + gx, 19 + (dropSlide >> 1), 1, 2, '#8ceeff');
    }
    if (seg.sweatLevel >= 3) {
      // Drenched in cold sweat + smudge of ash/blood on temple
      this.pRect(9 + gx, 10, 3, 2, '#7d2824');
      this.pRect(12 + gx, 10 + (dropSlide % 3), 1, 2, '#bffaff');
      this.pRect(19 + gx, 23 + (dropSlide >> 1), 1, 2, '#9cf6ff');
    }

    // 9. Procedural CRT Scanlines, Rolling Interference Bar & VHF Static Snow
    const rollY = Math.floor(this.animClock * 22) % 36;
    c.fillStyle = isBreach ? 'rgba(255, 85, 175, 0.14)' : 'rgba(95, 255, 215, 0.11)';
    c.fillRect(0, rollY, 32, 3);

    // Subtle horizontal scanlines
    c.fillStyle = 'rgba(0, 0, 0, 0.22)';
    for (let y = 0; y < 36; y += 2) {
      c.fillRect(0, y, 32, 1);
    }

    // Static snow pixels scaled by staticLevel
    const snowCount = Math.floor(staticLevel * 78);
    for (let i = 0; i < snowCount; i++) {
      const sx = Math.floor(this.nextRand() * 32);
      const sy = Math.floor(this.nextRand() * 36);
      const bright = this.nextRand();
      if (isBreach && bright > 0.62) {
        c.fillStyle = `rgba(255, 110, 195, ${(0.35 + staticLevel * 0.5).toFixed(2)})`;
      } else {
        c.fillStyle = `rgba(195, 255, 240, ${(0.25 + bright * 0.55 * staticLevel).toFixed(2)})`;
      }
      c.fillRect(sx, sy, 1 + (bright > 0.86 ? 1 : 0), 1);
    }

    // Heavy glitch slice tear when signal is severely degraded
    if (staticLevel > 0.52 && this.nextRand() < staticLevel * 0.55) {
      const gy = 4 + Math.floor(this.nextRand() * 26);
      c.fillStyle = isBreach ? 'rgba(255, 72, 120, 0.48)' : 'rgba(130, 255, 225, 0.42)';
      c.fillRect(0, gy, 32, 2);
    }
  }

  /**
   * Renders live 136x18 reactive tactical audio waveform (frequency bars + carrier oscilloscope).
   */
  private drawWaveform(voiceEnv: number, staticLevel: number, mood: MateoMood): void {
    const ctx = this.waveCtx;
    const w = this.waveCanvas.width;
    const h = this.waveCanvas.height;
    const midY = h * 0.5;
    const isDistorted = mood === 'distorted' || mood === 'desperate' || staticLevel >= 0.48;

    ctx.fillStyle = isDistorted ? '#140812' : '#071413';
    ctx.fillRect(0, 0, w, h);

    // Center baseline
    ctx.fillStyle = isDistorted ? 'rgba(255, 90, 130, 0.2)' : 'rgba(85, 245, 195, 0.18)';
    ctx.fillRect(0, midY, w, 1);

    // 22 reactive spectrum bars
    const bars = 22;
    const stepX = Math.floor(w / bars);
    for (let i = 0; i < bars; i++) {
      const centerWeight = 1 - Math.abs(i - bars * 0.5) / (bars * 0.65);
      const wave =
        Math.abs(Math.sin(this.animClock * 19 + i * 0.85)) * 0.65 +
        Math.abs(Math.cos(this.animClock * 31 - i * 1.3)) * 0.35;
      const noiseSpike = this.nextRand() * staticLevel * 0.85;
      const amp = Math.min(
        1,
        voiceEnv * centerWeight * (0.45 + wave * 0.8) + noiseSpike * 0.65
      );
      const barH = Math.max(2, Math.round(amp * (h - 2)));
      const bx = i * stepX + 1;
      const by = Math.floor(midY - barH * 0.5);

      ctx.fillStyle = isDistorted
        ? amp > 0.72
          ? '#ff94b8'
          : '#ff4d79'
        : amp > 0.72
          ? '#b8fff0'
          : '#4ef2c2';
      ctx.fillRect(bx, by, stepX - 2, barH);
    }

    // Bright oscilloscope carrier line overlay
    ctx.fillStyle = isDistorted ? '#ffd166' : '#dcfff5';
    for (let x = 0; x < w; x += 2) {
      const carrier =
        Math.sin(x * 0.22 + this.animClock * 28) * voiceEnv * (h * 0.34) +
        (this.nextRand() - 0.5) * staticLevel * (h * 0.55);
      const py = Math.max(1, Math.min(h - 2, Math.round(midY + carrier)));
      ctx.fillRect(x, py, 2, 1);
    }
  }

  private injectStyles(): void {
    if (document.getElementById('pb-mateo-radio-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-mateo-radio-styles';
    style.textContent = `
      .pb-radio-panel {
        position: absolute;
        right: calc(env(safe-area-inset-right, 0px) + 12px);
        top: calc(env(safe-area-inset-top, 0px) + 46px);
        width: min(316px, calc(100vw - 24px));
        padding: 7px 9px;
        background: linear-gradient(165deg, rgba(7, 22, 22, 0.92), rgba(5, 13, 16, 0.94));
        border: 1.5px solid rgba(78, 242, 194, 0.68);
        border-right: 4px solid #4ef2c2;
        border-radius: 4px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.82), 0 0 14px rgba(78, 242, 194, 0.16);
        pointer-events: none;
        z-index: 18;
        animation: pbRadioSlideIn 0.16s ease-out;
        transition: top 0.18s ease, border-color 0.18s ease, opacity 0.16s ease;
      }
      .pb-radio-panel.pb-radio-distorted {
        background: linear-gradient(165deg, rgba(26, 9, 20, 0.93), rgba(14, 6, 15, 0.95));
        border-color: rgba(255, 82, 125, 0.76);
        border-right-color: #ff527d;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.86), 0 0 16px rgba(255, 72, 120, 0.24);
      }
      .pb-radio-panel.pb-radio-closing {
        opacity: 0.55;
      }
      @media (max-width: 920px) {
        .pb-radio-panel.pb-radio-boss-offset {
          top: calc(env(safe-area-inset-top, 0px) + 100px);
        }
      }
      @media (max-width: 560px) {
        .pb-radio-panel {
          width: min(268px, calc(100vw - 20px));
          padding: 6px 8px;
        }
      }
      @keyframes pbRadioSlideIn {
        from {
          opacity: 0;
          transform: translateX(12px) scale(0.98);
        }
        to {
          opacity: 1;
          transform: translateX(0) scale(1);
        }
      }
      .pb-radio-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin-bottom: 5px;
        padding-bottom: 3px;
        border-bottom: 1px solid rgba(90, 240, 200, 0.22);
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-hdr {
        border-bottom-color: rgba(255, 95, 135, 0.28);
      }
      .pb-radio-hdr-left {
        display: flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
      }
      .pb-radio-led {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #4ef2c2;
        box-shadow: 0 0 6px #4ef2c2;
        flex-shrink: 0;
        animation: pbRadioPulse 0.9s infinite alternate;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-led {
        background: #ff527d;
        box-shadow: 0 0 7px #ff527d;
        animation-duration: 0.32s;
      }
      @keyframes pbRadioPulse {
        from { opacity: 0.35; }
        to { opacity: 1; }
      }
      .pb-radio-chan {
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.7px;
        color: #98ffe2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-chan {
        color: #ffb0c6;
      }
      .pb-radio-sig {
        font-size: 8.5px;
        font-weight: 800;
        padding: 1px 5px;
        border-radius: 2px;
        background: rgba(16, 48, 42, 0.85);
        color: #6effc8;
        letter-spacing: 0.5px;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-sig {
        background: rgba(68, 16, 32, 0.88);
        color: #ffd166;
      }
      .pb-radio-body {
        display: flex;
        align-items: flex-start;
        gap: 8px;
      }
      .pb-radio-face-bezel {
        width: 44px;
        height: 50px;
        padding: 1px;
        background: #060d0e;
        border: 1.5px solid rgba(95, 235, 195, 0.55);
        border-radius: 3px;
        box-shadow: inset 0 0 6px rgba(0, 0, 0, 0.95);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-face-bezel {
        border-color: rgba(255, 95, 135, 0.65);
      }
      .pb-radio-face-cv {
        width: 40px;
        height: 45px;
        image-rendering: pixelated;
        image-rendering: crisp-edges;
        display: block;
      }
      .pb-radio-content {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .pb-radio-wave-cv {
        width: 100%;
        height: 16px;
        border-radius: 2px;
        border: 1px solid rgba(90, 235, 195, 0.28);
        image-rendering: pixelated;
        display: block;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-wave-cv {
        border-color: rgba(255, 95, 135, 0.36);
      }
      .pb-radio-txt {
        font-size: 10.5px;
        line-height: 1.36;
        color: #e4fff7;
        text-shadow: 0 1px 2px #000;
        min-height: 28px;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-txt {
        color: #ffe8ef;
      }
      @media (max-height: 460px) and (orientation: landscape) {
        .pb-radio-panel,
        .pb-radio-panel.pb-radio-boss-offset {
          top: calc(env(safe-area-inset-top, 0px) + 38px);
          right: calc(env(safe-area-inset-right, 0px) + 10px);
          width: min(244px, 38vw);
          padding: 4px 7px;
        }
        .pb-radio-hdr {
          margin-bottom: 3px;
          padding-bottom: 2px;
        }
        .pb-radio-chan {
          font-size: 8px;
        }
        .pb-radio-sig {
          font-size: 7.5px;
          padding: 1px 4px;
        }
        .pb-radio-body {
          gap: 6px;
        }
        .pb-radio-face-bezel {
          width: 32px;
          height: 36px;
        }
        .pb-radio-face-cv {
          width: 28px;
          height: 32px;
        }
        .pb-radio-wave-cv {
          height: 11px;
        }
        .pb-radio-txt {
          font-size: 9.2px;
          line-height: 1.26;
          min-height: 20px;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
