import { ProceduralSoundEngine } from '../audio/soundEngine';
import { MateoMood, RadioSegment, RadioTransmission } from '../story/radioStory';

type PanelLifecycle = 'idle' | 'opening' | 'active' | 'closing';

const SQUELCH_OPEN_SEC = 0.22;
const SQUELCH_CLOSE_SEC = 0.24;
const CHARS_PER_SEC = 56;

export type MateoPortraitMood =
  | MateoMood
  | 'hope_cine'
  | 'blackout_terror'
  | 'blade_panic'
  | 'kia_static';

export interface MateoPortraitRenderParams {
  mood: MateoPortraitMood;
  voiceEnvelope: number;
  staticLevel: number;
  sweatLevel: 0 | 1 | 2 | 3;
  isBlinking: boolean;
  eyeLookX: number;
  eyeLookY: number;
  animClock: number;
  /** 0..1 red emergency strobe illumination reflecting off helmet & visor */
  strobeIntensity?: number;
  /** 0..1 incandescent crimson Hell-Blade glow reflecting off face & visor */
  bladeGlow?: number;
  /** 0..1 post-impact arterial blood & cracked feed trauma */
  bloodTrauma?: number;
}

/**
 * Deterministic fast hash pseudo-random helper for analog VHF grain & glitches.
 */
function hashNoise(seed: number): number {
  let x = seed | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x = x ^ (x >>> 16);
  return (x >>> 0) / 4294967296;
}

/**
 * Shared High-Detail Dark Sci-Fi Horror Portrait Renderer for Corporal Mateo Reyes
 * (Signalis / DOOM 64 / Dead Space Art Direction).
 *
 * Used by BOTH the in-game VHF Radio Panel (`MateoRadioPanel`) and the Level 4 Boss
 * Cinematic native-resolution VHF Comms Monitor (`BossCinematicDirector`) for 100%
 * visual continuity:
 * - Realistic human facial anatomy & chiaroscuro shading (no flat blocks or square eyes)
 * - Almond-shaped anatomical eyes with shaded sclera, detailed iris, contracting pupil & catchlights
 * - Battle-scarred, blood-smudged UAC tactical chest/collar plates & ribbed ballistic neck seal
 * - Heavy gunmetal combat helmet with curved reflective polycarbonate visor & boom microphone
 * - Dynamic visor reflections (cyan HUD telemetry, red emergency strobes, crimson Hell-Blade glare)
 */
export function renderRealisticMateoPortrait(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  params: MateoPortraitRenderParams
): void {
  const {
    mood,
    voiceEnvelope,
    staticLevel,
    sweatLevel,
    isBlinking,
    eyeLookX,
    eyeLookY,
    animClock,
    strobeIntensity = 0,
    bladeGlow = 0,
    bloodTrauma = 0
  } = params;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  // Base virtual coordinate space: 160 x 180
  const sx = w / 160;
  const sy = h / 180;
  ctx.scale(sx, sy);

  const isKia = mood === 'kia_static';
  const isCrimsonAlert =
    isKia ||
    mood === 'distorted' ||
    mood === 'desperate' ||
    mood === 'blackout_terror' ||
    mood === 'blade_panic' ||
    strobeIntensity > 0.15 ||
    bladeGlow > 0.15;

  const frameTick = Math.floor(animClock * 30);
  const glitchRand = hashNoise(frameTick * 37 + 11);
  const glitchX =
    staticLevel > 0.36 && glitchRand < staticLevel * 0.48
      ? (hashNoise(frameTick * 97) - 0.5) * 7 * staticLevel
      : 0;

  // 1. Tactical CRT Monitor Void Backdrop
  const bgGrad = ctx.createRadialGradient(80, 78, 12, 80, 92, 118);
  if (isKia) {
    bgGrad.addColorStop(0, '#1f050a');
    bgGrad.addColorStop(0.65, '#0f0206');
    bgGrad.addColorStop(1, '#040103');
  } else if (mood === 'blackout_terror') {
    const rBoost = Math.round(strobeIntensity * 48);
    bgGrad.addColorStop(0, `rgb(${10 + rBoost}, 5, 10)`);
    bgGrad.addColorStop(0.7, `rgb(${5 + (rBoost >> 1)}, 3, 7)`);
    bgGrad.addColorStop(1, '#020104');
  } else if (isCrimsonAlert) {
    bgGrad.addColorStop(0, '#260a14');
    bgGrad.addColorStop(0.65, '#13050c');
    bgGrad.addColorStop(1, '#060205');
  } else {
    bgGrad.addColorStop(0, '#112927');
    bgGrad.addColorStop(0.65, '#081617');
    bgGrad.addColorStop(1, '#03090a');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 160, 180);

  // Subtle tactical telemetry grid lines & corner reticle ticks
  ctx.strokeStyle = isCrimsonAlert
    ? 'rgba(255, 64, 96, 0.13)'
    : 'rgba(84, 240, 198, 0.12)';
  ctx.lineWidth = 1;
  for (let gy = 28; gy < 175; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(160, gy);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(80, 0);
  ctx.lineTo(80, 180);
  ctx.stroke();

  // If signal is completely dead KIA, render fractured static snow & dead biometric carrier
  if (isKia) {
    renderKiaDeadFeed(ctx, animClock, bloodTrauma);
    ctx.restore();
    return;
  }

  // Agitated breathing oscillation (faster when panicked/desperate)
  const highStress =
    mood === 'shock' ||
    mood === 'desperate' ||
    mood === 'distorted' ||
    mood === 'blackout_terror' ||
    mood === 'blade_panic';
  const breathFreq = highStress ? 7.4 : 3.6;
  const breathAmp = highStress ? 2.2 : 1.1;
  const breathY = Math.sin(animClock * breathFreq) * breathAmp;
  const trembleX =
    mood === 'blackout_terror' || mood === 'blade_panic'
      ? Math.sin(animClock * 47) * 1.15
      : 0;

  ctx.save();
  ctx.translate(glitchX + trembleX, breathY);

  const redLight = Math.min(1, strobeIntensity * 0.9 + bladeGlow * 1.05);
  const isDarkBlackout = mood === 'blackout_terror' && redLight < 0.22;

  // =========================================================================
  // 2. DAMAGED & BLOODIED UAC TACTICAL ARMOR COLLAR & PAULDRONS
  // =========================================================================
  // Ribbed Dead Space-style ballistic undersuit neck seal
  const neckSuitGrad = ctx.createLinearGradient(52, 118, 108, 152);
  neckSuitGrad.addColorStop(0, '#0d1217');
  neckSuitGrad.addColorStop(0.5, '#1b242e');
  neckSuitGrad.addColorStop(1, '#090d11');
  ctx.fillStyle = neckSuitGrad;
  ctx.beginPath();
  ctx.moveTo(48, 126);
  ctx.lineTo(112, 126);
  ctx.lineTo(126, 182);
  ctx.lineTo(34, 182);
  ctx.closePath();
  ctx.fill();

  // Horizontal ballistic ribs on undersuit
  ctx.strokeStyle = 'rgba(6, 8, 12, 0.85)';
  ctx.lineWidth = 2.2;
  for (let ry = 136; ry <= 174; ry += 7) {
    ctx.beginPath();
    ctx.moveTo(52, ry);
    ctx.quadraticCurveTo(80, ry + 4, 108, ry);
    ctx.stroke();
  }

  // Heavy segmented gunmetal shoulder pauldrons & gorget collar plates
  const armorGrad = ctx.createLinearGradient(10, 126, 150, 180);
  if (isDarkBlackout) {
    armorGrad.addColorStop(0, '#0d131a');
    armorGrad.addColorStop(0.45, '#18232e');
    armorGrad.addColorStop(1, '#090d12');
  } else {
    armorGrad.addColorStop(0, '#18242e');
    armorGrad.addColorStop(0.35, '#2d4152');
    armorGrad.addColorStop(0.7, '#1d2b38');
    armorGrad.addColorStop(1, redLight > 0.25 ? '#4a1220' : '#0f171f');
  }
  ctx.fillStyle = armorGrad;

  // Left armor pauldron & collar flange
  ctx.beginPath();
  ctx.moveTo(-4, 184);
  ctx.lineTo(4, 146);
  ctx.quadraticCurveTo(22, 131, 52, 130);
  ctx.lineTo(64, 158);
  ctx.lineTo(58, 184);
  ctx.closePath();
  ctx.fill();

  // Right armor pauldron & collar flange
  ctx.beginPath();
  ctx.moveTo(164, 184);
  ctx.lineTo(156, 146);
  ctx.quadraticCurveTo(138, 131, 108, 130);
  ctx.lineTo(96, 158);
  ctx.lineTo(102, 184);
  ctx.closePath();
  ctx.fill();

  // Sternum chest plate bridge
  ctx.fillStyle = isDarkBlackout ? '#121a22' : '#223240';
  ctx.beginPath();
  ctx.moveTo(56, 154);
  ctx.lineTo(104, 154);
  ctx.lineTo(110, 184);
  ctx.lineTo(50, 184);
  ctx.closePath();
  ctx.fill();

  // Beveled metallic rim highlights on armor plates
  ctx.strokeStyle =
    redLight > 0.25
      ? `rgba(255, 62, 88, ${(0.35 + redLight * 0.55).toFixed(2)})`
      : 'rgba(130, 185, 210, 0.34)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(8, 147);
  ctx.quadraticCurveTo(26, 133, 51, 132);
  ctx.lineTo(62, 157);
  ctx.moveTo(152, 147);
  ctx.quadraticCurveTo(134, 133, 109, 132);
  ctx.lineTo(98, 157);
  ctx.stroke();

  // Corporal gold rank stripes (chipped) on left shoulder plate
  ctx.fillStyle = isDarkBlackout ? '#7a5824' : '#d99b38';
  ctx.beginPath();
  ctx.moveTo(18, 156);
  ctx.lineTo(35, 151);
  ctx.lineTo(36, 155);
  ctx.lineTo(19, 160);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(20, 163);
  ctx.lineTo(37, 158);
  ctx.lineTo(38, 162);
  ctx.lineTo(21, 167);
  ctx.closePath();
  ctx.fill();

  // Battle damage: claw gouges & dried/fresh blood smears on armor plates
  ctx.strokeStyle = 'rgba(165, 190, 208, 0.42)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(24, 145);
  ctx.lineTo(42, 164);
  ctx.moveTo(29, 143);
  ctx.lineTo(46, 161);
  ctx.moveTo(118, 148);
  ctx.lineTo(136, 162);
  ctx.stroke();

  // Coagulated blood stain across right gorget & chest plate
  ctx.fillStyle = 'rgba(96, 8, 16, 0.78)';
  ctx.beginPath();
  ctx.ellipse(122, 156, 16, 9, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(155, 14, 24, 0.65)';
  ctx.beginPath();
  ctx.ellipse(117, 153, 9, 5, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // =========================================================================
  // 3. REALISTIC HUMAN NECK, HEAD & CHIAROSCURO FACIAL SHADING
  // =========================================================================
  const paleFactor =
    highStress ? 1 : mood === 'uneasy' ? 0.45 : 0;

  // Muscular neck & sternocleidomastoid tendons under chin
  const neckGrad = ctx.createLinearGradient(58, 110, 102, 145);
  neckGrad.addColorStop(0, paleFactor > 0.5 ? '#59423a' : '#633d2b');
  neckGrad.addColorStop(0.5, paleFactor > 0.5 ? '#7d5e52' : '#8a573e');
  neckGrad.addColorStop(1, '#261510');
  ctx.fillStyle = neckGrad;
  ctx.beginPath();
  ctx.moveTo(58, 112);
  ctx.lineTo(102, 112);
  ctx.lineTo(98, 146);
  ctx.quadraticCurveTo(80, 154, 62, 146);
  ctx.closePath();
  ctx.fill();

  // Anatomical skull, cheekbones & tapered jawline
  const skinCenterCol = isDarkBlackout
    ? '#6c5852'
    : paleFactor > 0.5
      ? '#caa795'
      : '#d49a76';
  const skinMidCol = isDarkBlackout
    ? '#483836'
    : paleFactor > 0.5
      ? '#9c7868'
      : '#a66d4c';
  const skinShadowCol = isDarkBlackout
    ? '#1f1618'
    : paleFactor > 0.5
      ? '#4d332c'
      : '#54301f';

  const faceGrad = ctx.createRadialGradient(77, 78, 8, 80, 86, 54);
  faceGrad.addColorStop(0, skinCenterCol);
  faceGrad.addColorStop(0.58, skinMidCol);
  faceGrad.addColorStop(1, skinShadowCol);

  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.moveTo(43, 54);
  ctx.bezierCurveTo(41, 76, 43, 98, 50, 112);
  ctx.bezierCurveTo(57, 125, 69, 134, 80, 135);
  ctx.bezierCurveTo(91, 134, 103, 125, 110, 112);
  ctx.bezierCurveTo(117, 98, 119, 76, 117, 54);
  ctx.closePath();
  ctx.fill();

  // Dramatic Dead Space / Signalis internal visor cyan uplight on cheekbones
  if (!isDarkBlackout || strobeIntensity < 0.1) {
    const visorFaceGlow = ctx.createRadialGradient(80, 76, 6, 80, 78, 46);
    visorFaceGlow.addColorStop(
      0,
      redLight > 0.35
        ? `rgba(255, 58, 78, ${(0.22 * redLight).toFixed(2)})`
        : 'rgba(82, 238, 205, 0.14)'
    );
    visorFaceGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = visorFaceGlow;
    ctx.fill();
  }

  // Intense right-side crimson rim light from emergency strobe / Hell-Blade
  if (redLight > 0.08) {
    const rimGrad = ctx.createLinearGradient(84, 58, 118, 92);
    rimGrad.addColorStop(0, 'rgba(255, 30, 52, 0)');
    rimGrad.addColorStop(0.65, `rgba(235, 24, 48, ${(0.32 * redLight).toFixed(2)})`);
    rimGrad.addColorStop(1, `rgba(255, 110, 125, ${(0.68 * redLight).toFixed(2)})`);
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.moveTo(82, 54);
    ctx.lineTo(117, 54);
    ctx.bezierCurveTo(119, 76, 117, 98, 110, 112);
    ctx.bezierCurveTo(103, 125, 91, 134, 80, 135);
    ctx.closePath();
    ctx.fill();
  }

  // Cheekbone hollows & under-chin occlusion shadow
  ctx.fillStyle = 'rgba(26, 12, 10, 0.34)';
  ctx.beginPath();
  ctx.moveTo(45, 88);
  ctx.quadraticCurveTo(55, 103, 56, 117);
  ctx.lineTo(49, 110);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(115, 88);
  ctx.quadraticCurveTo(105, 103, 104, 117);
  ctx.lineTo(111, 110);
  ctx.closePath();
  ctx.fill();

  // Rugged 5-o'clock jaw stubble shading + fine hair texture
  const stubbleGrad = ctx.createLinearGradient(80, 98, 80, 135);
  stubbleGrad.addColorStop(0, 'rgba(38, 24, 19, 0)');
  stubbleGrad.addColorStop(0.45, 'rgba(36, 23, 18, 0.28)');
  stubbleGrad.addColorStop(1, 'rgba(24, 15, 12, 0.54)');
  ctx.fillStyle = stubbleGrad;
  ctx.beginPath();
  ctx.moveTo(47, 96);
  ctx.quadraticCurveTo(64, 108, 80, 106);
  ctx.quadraticCurveTo(96, 108, 113, 96);
  ctx.bezierCurveTo(112, 115, 97, 133, 80, 135);
  ctx.bezierCurveTo(63, 133, 48, 115, 47, 96);
  ctx.closePath();
  ctx.fill();

  // Battle wound: dried crimson scrape & trickle on right cheekbone/temple
  ctx.strokeStyle = 'rgba(118, 12, 20, 0.82)';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(101, 65);
  ctx.quadraticCurveTo(106, 74, 104, 86);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(185, 22, 32, 0.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(102, 67);
  ctx.lineTo(104, 80);
  ctx.stroke();

  // =========================================================================
  // 4. REALISTIC ALMOND EYES, ORBITAL SHADOWS, IRISES & EXPRESSIVE BROWS
  // =========================================================================
  const wideTerror =
    mood === 'shock' ||
    mood === 'desperate' ||
    mood === 'blackout_terror' ||
    mood === 'blade_panic';
  const lookUpY = eyeLookY * 2.4 - (mood === 'blackout_terror' ? 1.8 : 0);
  const lookSideX = eyeLookX * 2.6;

  // Deep orbital eye-socket shadows (Signalis / DOOM 64 chiaroscuro)
  for (const side of [-1, 1] as const) {
    const ex = 80 + side * 16.5;
    const ey = 75.5;
    const sockGrad = ctx.createRadialGradient(ex, ey + 1, 2, ex, ey + 1, 13);
    sockGrad.addColorStop(0, 'rgba(34, 16, 13, 0.62)');
    sockGrad.addColorStop(0.7, 'rgba(42, 20, 16, 0.34)');
    sockGrad.addColorStop(1, 'rgba(42, 20, 16, 0)');
    ctx.fillStyle = sockGrad;
    ctx.beginPath();
    ctx.ellipse(ex, ey + 1, 13, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw left & right realistic almond eyes
  for (const side of [-1, 1] as const) {
    const cxEye = 80 + side * 16.5;
    const cyEye = 75.5;

    if (isBlinking) {
      // Closed curved eyelid crease + eyelashes
      ctx.strokeStyle = '#1e110d';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cxEye - 9.5, cyEye + 0.5);
      ctx.quadraticCurveTo(cxEye, cyEye + 3.8, cxEye + 9.5, cyEye + 0.5);
      ctx.stroke();
      continue;
    }

    const openTop = wideTerror ? 6.2 : 4.3;
    const openBot = wideTerror ? 5.2 : 3.8;

    ctx.save();
    // Almond eye contour clip path
    ctx.beginPath();
    ctx.moveTo(cxEye - 9.5, cyEye + 0.6);
    ctx.quadraticCurveTo(cxEye - side * 1.2, cyEye - openTop, cxEye + 9.5, cyEye + 0.2);
    ctx.quadraticCurveTo(cxEye, cyEye + openBot, cxEye - 9.5, cyEye + 0.6);
    ctx.closePath();

    // Shaded sclera (never flat pure white!)
    const scleraGrad = ctx.createRadialGradient(cxEye, cyEye, 2, cxEye, cyEye, 10);
    scleraGrad.addColorStop(0, '#ece5dc');
    scleraGrad.addColorStop(0.72, '#cfc4b8');
    scleraGrad.addColorStop(1, highStress ? '#a86b68' : '#9c8d82');
    ctx.fillStyle = scleraGrad;
    ctx.fill();

    ctx.clip();

    // Iris & Pupil inside clipped almond eye
    const ix = cxEye + lookSideX;
    const iy = cyEye + Math.max(-3.2, Math.min(2.6, lookUpY));
    const irisR = wideTerror ? 4.3 : 4.6;

    // Outer limbal ring
    ctx.fillStyle = '#1f140e';
    ctx.beginPath();
    ctx.arc(ix, iy, irisR, 0, Math.PI * 2);
    ctx.fill();

    // Warm dark-amber iris gradient
    const irisGrad = ctx.createRadialGradient(ix - 0.6, iy + 1.2, 0.5, ix, iy, irisR - 0.5);
    irisGrad.addColorStop(0, '#85593b');
    irisGrad.addColorStop(0.65, '#4b301f');
    irisGrad.addColorStop(1, '#22140c');
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(ix, iy, irisR - 0.6, 0, Math.PI * 2);
    ctx.fill();

    // Pupil (contracts sharply in genuine terror/adrenaline!)
    const pupilR = wideTerror ? 1.55 : 2.15;
    ctx.fillStyle = '#07090c';
    ctx.beginPath();
    ctx.arc(ix, iy, pupilR, 0, Math.PI * 2);
    ctx.fill();

    // Upper eyelid shadow cast onto top of eyeball
    ctx.fillStyle = 'rgba(18, 10, 10, 0.36)';
    ctx.fillRect(cxEye - 11, cyEye - openTop - 1, 22, 3.2);

    // Crisp corneal catchlight reflecting visor HUD or crimson Hell-Blade/strobe
    ctx.fillStyle = redLight > 0.3 ? '#ff9ea8' : '#d8fff4';
    ctx.beginPath();
    ctx.arc(ix - 1.3, iy - 1.2, 0.95, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Upper & lower eyelid anatomical definition lines
    ctx.strokeStyle = '#1c100c';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cxEye - 9.8, cyEye + 0.7);
    ctx.quadraticCurveTo(cxEye - side * 1.2, cyEye - openTop, cxEye + 9.8, cyEye + 0.2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 28, 22, 0.72)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(cxEye - 8.8, cyEye + 1.0);
    ctx.quadraticCurveTo(cxEye, cyEye + openBot, cxEye + 9.0, cyEye + 0.6);
    ctx.stroke();

    // Exhausted dark under-eye crease in stress
    if (sweatLevel >= 1 || highStress) {
      ctx.strokeStyle = 'rgba(64, 30, 26, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cxEye - 7.5, cyEye + openBot + 1.6);
      ctx.quadraticCurveTo(cxEye, cyEye + openBot + 3.4, cxEye + 6.5, cyEye + openBot + 1.2);
      ctx.stroke();
    }
  }

  // Expressive sculpted eyebrows
  ctx.fillStyle = '#1c1310';
  for (const side of [-1, 1] as const) {
    const bxInner = 80 + side * 6.5;
    const bxMid = 80 + side * 16.5;
    const bxOuter = 80 + side * 27;

    let yInner = 67.5;
    let yMid = 65.5;
    let yOuter = 68.0;

    if (mood === 'relief' || mood === 'hope_cine') {
      yInner = 66.2;
      yMid = 64.5;
      yOuter = 67.2;
    } else if (mood === 'shock') {
      yInner = 63.5;
      yMid = 61.5;
      yOuter = 65.5;
    } else if (
      mood === 'uneasy' ||
      mood === 'desperate' ||
      mood === 'distorted' ||
      mood === 'blackout_terror' ||
      mood === 'blade_panic'
    ) {
      // Genuine anguished terror: inner brows drawn sharply upward & knitted!
      yInner = 62.2;
      yMid = 64.0;
      yOuter = 68.8;
    }

    ctx.beginPath();
    ctx.moveTo(bxInner, yInner);
    ctx.quadraticCurveTo(bxMid, yMid - 1.8, bxOuter, yOuter);
    ctx.quadraticCurveTo(bxMid, yMid + 1.6, bxInner, yInner + 2.8);
    ctx.closePath();
    ctx.fill();
  }

  // Furrowed glabellar stress creases between brows in terror
  if (highStress || mood === 'uneasy') {
    ctx.strokeStyle = 'rgba(58, 28, 22, 0.58)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(77.5, 61);
    ctx.lineTo(78, 68);
    ctx.moveTo(82.5, 61);
    ctx.lineTo(82, 68);
    ctx.stroke();
  }

  // =========================================================================
  // 5. ANATOMICAL NOSE, LIPS & ARTICULATED SPEECH / TERROR MOUTH
  // =========================================================================
  // Nasal bridge & tip shadow
  ctx.fillStyle = 'rgba(48, 22, 16, 0.38)';
  ctx.beginPath();
  ctx.moveTo(78, 74);
  ctx.lineTo(74, 92);
  ctx.quadraticCurveTo(80, 97, 86, 92);
  ctx.lineTo(83, 89);
  ctx.quadraticCurveTo(80, 92, 77, 89);
  ctx.closePath();
  ctx.fill();

  // Nose bridge highlight
  ctx.strokeStyle =
    redLight > 0.35
      ? 'rgba(255, 160, 165, 0.36)'
      : 'rgba(245, 205, 180, 0.32)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(80, 75);
  ctx.lineTo(80.5, 90);
  ctx.stroke();

  // Nostrils
  ctx.fillStyle = '#2e1510';
  ctx.beginPath();
  ctx.ellipse(76.5, 92.8, 1.8, 1.1, -0.3, 0, Math.PI * 2);
  ctx.ellipse(83.5, 92.8, 1.8, 1.1, 0.3, 0, Math.PI * 2);
  ctx.fill();

  // Mouth articulation
  const mouthY = 107.5;
  const openAmt =
    mood === 'blade_panic'
      ? Math.max(0.75, voiceEnvelope)
      : mood === 'blackout_terror'
        ? Math.max(0.32, voiceEnvelope)
        : voiceEnvelope;

  if (openAmt > 0.24) {
    const openH = 2.2 + openAmt * 7.2;
    const halfW = 10.5 + openAmt * 2.2;

    // Dark oral cavity
    ctx.fillStyle = '#1c0709';
    ctx.beginPath();
    ctx.moveTo(80 - halfW, mouthY);
    ctx.quadraticCurveTo(80, mouthY - openH * 0.48, 80 + halfW, mouthY);
    ctx.quadraticCurveTo(80, mouthY + openH * 0.92, 80 - halfW, mouthY);
    ctx.closePath();
    ctx.fill();

    // Subtle upper teeth row
    ctx.fillStyle = '#dfd5c9';
    ctx.beginPath();
    ctx.moveTo(80 - halfW * 0.72, mouthY - openH * 0.12);
    ctx.quadraticCurveTo(80, mouthY - openH * 0.32, 80 + halfW * 0.72, mouthY - openH * 0.12);
    ctx.lineTo(80 + halfW * 0.68, mouthY + 1.1);
    ctx.lineTo(80 - halfW * 0.68, mouthY + 1.1);
    ctx.closePath();
    ctx.fill();

    // Tongue / lower inner mouth tint when shouting wide
    if (openAmt > 0.55) {
      ctx.fillStyle = '#751f26';
      ctx.beginPath();
      ctx.ellipse(80, mouthY + openH * 0.45, halfW * 0.48, openH * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Upper & lower lip contours
    ctx.strokeStyle = '#4d2620';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(80 - halfW, mouthY);
    ctx.quadraticCurveTo(80, mouthY - openH * 0.52, 80 + halfW, mouthY);
    ctx.stroke();

    ctx.strokeStyle = '#7a4438';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(80 - halfW * 0.88, mouthY + 0.8);
    ctx.quadraticCurveTo(80, mouthY + openH * 0.96, 80 + halfW * 0.88, mouthY + 0.8);
    ctx.stroke();
  } else {
    // Closed / tense lips
    const smile = mood === 'relief' || mood === 'hope_cine' ? -1.4 : highStress ? 1.5 : 0.3;
    ctx.fillStyle = '#5c3128';
    ctx.beginPath();
    ctx.moveTo(69.5, mouthY + smile);
    ctx.quadraticCurveTo(75, mouthY - 2.2, 80, mouthY - 1.4);
    ctx.quadraticCurveTo(85, mouthY - 2.2, 90.5, mouthY + smile);
    ctx.quadraticCurveTo(80, mouthY + 0.8, 69.5, mouthY + smile);
    ctx.closePath();
    ctx.fill();

    // Lower lip fullness highlight
    ctx.fillStyle = 'rgba(138, 79, 66, 0.72)';
    ctx.beginPath();
    ctx.moveTo(72, mouthY + 0.5);
    ctx.quadraticCurveTo(80, mouthY + 3.8, 88, mouthY + 0.5);
    ctx.closePath();
    ctx.fill();
  }

  // Cold sweat droplets sliding down temple & cheek under stress
  if (sweatLevel >= 1 || highStress) {
    const slide1 = (animClock * 11) % 18;
    drawSweatDrop(ctx, 104, 68 + slide1 * 0.7);
    if (sweatLevel >= 2 || highStress) {
      const slide2 = ((animClock * 14) + 7) % 20;
      drawSweatDrop(ctx, 55, 76 + slide2 * 0.8);
    }
    if (sweatLevel >= 3 || mood === 'blade_panic' || mood === 'blackout_terror') {
      const slide3 = ((animClock * 16) + 13) % 16;
      drawSweatDrop(ctx, 98, 92 + slide3 * 0.75);
    }
  }

  // =========================================================================
  // 6. UAC TACTICAL COMBAT HELMET, BOOM MIC & REFLECTIVE POLYCARBONATE VISOR
  // =========================================================================
  // Helmet rear interior shadow framing head
  ctx.fillStyle = '#090d12';
  ctx.beginPath();
  ctx.ellipse(80, 68, 46, 50, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Left & Right armored cheek/jaw helmet guards
  const guardGrad = ctx.createLinearGradient(28, 62, 54, 122);
  guardGrad.addColorStop(0, '#273745');
  guardGrad.addColorStop(0.6, '#17212b');
  guardGrad.addColorStop(1, '#0d1319');
  ctx.fillStyle = guardGrad;

  // Left jaw pod + VHF ear comms housing
  ctx.beginPath();
  ctx.moveTo(31, 56);
  ctx.lineTo(44, 60);
  ctx.lineTo(47, 104);
  ctx.lineTo(54, 118);
  ctx.lineTo(44, 123);
  ctx.lineTo(31, 104);
  ctx.closePath();
  ctx.fill();

  // Right jaw pod
  ctx.beginPath();
  ctx.moveTo(129, 56);
  ctx.lineTo(116, 60);
  ctx.lineTo(113, 104);
  ctx.lineTo(106, 118);
  ctx.lineTo(116, 123);
  ctx.lineTo(129, 104);
  ctx.closePath();
  ctx.fill();

  // Left ear VHF transceiver pod & glowing status LED
  ctx.fillStyle = '#141d24';
  ctx.fillRect(24, 68, 9, 28);
  ctx.strokeStyle = 'rgba(130, 175, 198, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(24.5, 68.5, 8, 27);

  // Whip antenna tip behind left helmet pod
  ctx.strokeStyle = '#4c6070';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(27, 68);
  ctx.lineTo(23, 22);
  ctx.stroke();

  const ledCol = isCrimsonAlert ? '#ff2a44' : '#4ef2c2';
  ctx.fillStyle = ledCol;
  ctx.beginPath();
  ctx.arc(28.5, 81, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Articulated tactical boom microphone curving from left pod to mouth corner
  ctx.strokeStyle = '#202a33';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(33, 94);
  ctx.quadraticCurveTo(46, 112, 66, 112);
  ctx.stroke();
  ctx.strokeStyle = '#566d7e';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(34, 93);
  ctx.quadraticCurveTo(46, 110.5, 65, 110.8);
  ctx.stroke();
  // Foam mic windscreen capsule
  ctx.fillStyle = '#12171c';
  ctx.beginPath();
  ctx.ellipse(68, 112, 5.2, 3.2, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // Curved Semi-Transparent Ballistic Polycarbonate Visor Glass (Dead Space / Signalis / ODST style)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(38, 52);
  ctx.lineTo(122, 52);
  ctx.bezierCurveTo(124, 76, 120, 95, 112, 103);
  ctx.quadraticCurveTo(96, 107, 86, 100);
  ctx.quadraticCurveTo(80, 95, 74, 100);
  ctx.quadraticCurveTo(64, 107, 48, 103);
  ctx.bezierCurveTo(40, 95, 36, 76, 38, 52);
  ctx.closePath();

  // Subtle smoked ballistic tint + internal HUD / external strobe glass tint
  const visorTint = ctx.createLinearGradient(38, 50, 122, 105);
  if (redLight > 0.25) {
    visorTint.addColorStop(0, `rgba(255, 38, 62, ${(0.18 * redLight).toFixed(2)})`);
    visorTint.addColorStop(0.5, 'rgba(18, 10, 18, 0.12)');
    visorTint.addColorStop(1, `rgba(255, 75, 95, ${(0.28 * redLight).toFixed(2)})`);
  } else {
    visorTint.addColorStop(0, 'rgba(72, 232, 198, 0.11)');
    visorTint.addColorStop(0.5, 'rgba(12, 26, 32, 0.08)');
    visorTint.addColorStop(1, 'rgba(72, 215, 235, 0.14)');
  }
  ctx.fillStyle = visorTint;
  ctx.fill();

  ctx.clip();

  // Diagonal curved glass specular reflection bands across visor!
  const specAlpha = isDarkBlackout ? 0.08 : 0.22 + redLight * 0.28;
  ctx.fillStyle =
    redLight > 0.25
      ? `rgba(255, 125, 140, ${specAlpha.toFixed(2)})`
      : `rgba(200, 255, 245, ${specAlpha.toFixed(2)})`;
  ctx.beginPath();
  ctx.moveTo(42, 48);
  ctx.lineTo(62, 48);
  ctx.lineTo(46, 104);
  ctx.lineTo(32, 104);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(68, 48);
  ctx.lineTo(75, 48);
  ctx.lineTo(59, 104);
  ctx.lineTo(53, 104);
  ctx.closePath();
  ctx.fill();

  // Emergency strobe / Hell-Blade fiery reflection sweeping across right side of visor!
  if (redLight > 0.18) {
    const hotRefl = ctx.createRadialGradient(104, 72, 2, 104, 72, 26);
    hotRefl.addColorStop(0, `rgba(255, 230, 210, ${(0.52 * redLight).toFixed(2)})`);
    hotRefl.addColorStop(0.45, `rgba(255, 42, 68, ${(0.38 * redLight).toFixed(2)})`);
    hotRefl.addColorStop(1, 'rgba(255, 20, 44, 0)');
    ctx.fillStyle = hotRefl;
    ctx.fillRect(74, 48, 52, 58);
  }

  // Subtle projected micro-HUD reticle arc on inside of Mateo's visor
  ctx.strokeStyle = isCrimsonAlert
    ? 'rgba(255, 82, 104, 0.24)'
    : 'rgba(94, 250, 210, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(45, 95);
  ctx.lineTo(57, 95);
  ctx.moveTo(103, 95);
  ctx.lineTo(115, 95);
  ctx.stroke();

  ctx.restore();

  // Visor polycarbonate beveled rim outline
  ctx.strokeStyle =
    redLight > 0.3
      ? `rgba(255, 88, 108, ${(0.45 + redLight * 0.4).toFixed(2)})`
      : 'rgba(115, 225, 210, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(38, 52);
  ctx.lineTo(122, 52);
  ctx.bezierCurveTo(124, 76, 120, 95, 112, 103);
  ctx.quadraticCurveTo(96, 107, 86, 100);
  ctx.quadraticCurveTo(80, 95, 74, 100);
  ctx.quadraticCurveTo(64, 107, 48, 103);
  ctx.bezierCurveTo(40, 95, 36, 76, 38, 52);
  ctx.stroke();

  // Heavy Armored Combat Helmet Dome & Sculpted Brow Shell (top)
  const helmGrad = ctx.createLinearGradient(32, 10, 128, 62);
  if (isDarkBlackout) {
    helmGrad.addColorStop(0, '#10171f');
    helmGrad.addColorStop(0.5, '#1d2936');
    helmGrad.addColorStop(1, '#0b1016');
  } else {
    helmGrad.addColorStop(0, '#1a2630');
    helmGrad.addColorStop(0.42, '#34495a');
    helmGrad.addColorStop(0.75, '#21303d');
    helmGrad.addColorStop(1, redLight > 0.25 ? '#591625' : '#121a22');
  }
  ctx.fillStyle = helmGrad;
  ctx.beginPath();
  ctx.moveTo(30, 60);
  ctx.bezierCurveTo(29, 26, 50, 11, 80, 11);
  ctx.bezierCurveTo(110, 11, 131, 26, 130, 60);
  ctx.lineTo(121, 57);
  ctx.quadraticCurveTo(80, 49, 39, 57);
  ctx.closePath();
  ctx.fill();

  // Raised central armored ridge plate & brow overhang shadow
  ctx.fillStyle = isDarkBlackout ? '#16202a' : '#293a47';
  ctx.beginPath();
  ctx.moveTo(64, 12);
  ctx.lineTo(96, 12);
  ctx.lineTo(102, 50);
  ctx.lineTo(58, 50);
  ctx.closePath();
  ctx.fill();

  // Brow visor seal trim & tactical headlamp housing
  ctx.fillStyle = '#0e141a';
  ctx.beginPath();
  ctx.moveTo(34, 57);
  ctx.quadraticCurveTo(80, 47, 126, 57);
  ctx.lineTo(123, 61);
  ctx.quadraticCurveTo(80, 52, 37, 61);
  ctx.closePath();
  ctx.fill();

  // Stenciled UAC Corporal stripe & battle scratches on helmet dome
  ctx.fillStyle = isDarkBlackout ? '#7a5926' : '#dfa03b';
  ctx.fillRect(73, 24, 14, 4);
  ctx.fillStyle = 'rgba(205, 225, 235, 0.45)';
  ctx.fillRect(62, 35, 36, 1.5);

  ctx.strokeStyle = 'rgba(175, 200, 216, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(46, 28);
  ctx.lineTo(59, 43);
  ctx.moveTo(50, 26);
  ctx.lineTo(61, 39);
  ctx.stroke();

  // Crimson strobe rim highlight along right helmet crown
  if (redLight > 0.15) {
    ctx.strokeStyle = `rgba(255, 72, 94, ${(0.75 * redLight).toFixed(2)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(84, 12);
    ctx.bezierCurveTo(112, 13, 129, 28, 129, 58);
    ctx.stroke();
  }

  ctx.restore(); // end character breathing/glitch transform

  // =========================================================================
  // 7. ANALOG VHF SCANLINES, INTERFERENCE TEARS & BLOOD TRAUMA OVERLAY
  // =========================================================================
  if (bloodTrauma > 0.02) {
    drawCameraFeedBloodSplatter(ctx, bloodTrauma);
  }

  // Rolling VHF carrier bar
  const rollY = (animClock * 58) % 196 - 16;
  const barGrad = ctx.createLinearGradient(0, rollY, 0, rollY + 16);
  barGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  barGrad.addColorStop(
    0.5,
    isCrimsonAlert ? 'rgba(255, 72, 115, 0.14)' : 'rgba(90, 255, 215, 0.11)'
  );
  barGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = barGrad;
  ctx.fillRect(0, rollY, 160, 16);

  // Crisp fine CRT scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  for (let y = 0; y < 180; y += 3) {
    ctx.fillRect(0, y, 160, 1.2);
  }

  // Analog VHF static snow scaled by staticLevel
  if (staticLevel > 0.03) {
    const grainCount = Math.floor(staticLevel * 185);
    for (let i = 0; i < grainCount; i++) {
      const r1 = hashNoise(frameTick * 193 + i * 31);
      const r2 = hashNoise(frameTick * 271 + i * 53);
      const r3 = hashNoise(frameTick * 353 + i * 79);
      const gx = r1 * 158;
      const gy = r2 * 178;
      const gw = 1.5 + r3 * 4.5;
      ctx.fillStyle =
        isCrimsonAlert && r3 > 0.48
          ? `rgba(255, 92, 130, ${(0.22 + staticLevel * 0.52).toFixed(2)})`
          : `rgba(195, 255, 240, ${(0.18 + r3 * 0.48 * staticLevel).toFixed(2)})`;
      ctx.fillRect(gx, gy, gw, 1.4);
    }
  }

  // Horizontal sync tear bar under heavy distortion
  if (staticLevel > 0.46 && hashNoise(frameTick * 61 + 7) < staticLevel * 0.62) {
    const ty = 16 + hashNoise(frameTick * 89) * 144;
    const th = 3 + hashNoise(frameTick * 107) * 7;
    ctx.fillStyle = isCrimsonAlert
      ? 'rgba(255, 58, 96, 0.42)'
      : 'rgba(120, 255, 220, 0.36)';
    ctx.fillRect(0, ty, 160, th);
  }

  // Inner monitor vignette
  const vig = ctx.createRadialGradient(80, 90, 48, 80, 90, 114);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.58)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, 160, 180);

  ctx.restore();
}

function drawSweatDrop(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = 'rgba(165, 242, 255, 0.78)';
  ctx.beginPath();
  ctx.moveTo(x, y - 3.2);
  ctx.quadraticCurveTo(x + 2.1, y + 1.2, x, y + 3.0);
  ctx.quadraticCurveTo(x - 2.1, y + 1.2, x, y - 3.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.arc(x - 0.5, y + 0.8, 0.7, 0, Math.PI * 2);
  ctx.fill();
}

function drawCameraFeedBloodSplatter(
  ctx: CanvasRenderingContext2D,
  amount: number
): void {
  const drip = Math.min(48, amount * 52);
  ctx.fillStyle = 'rgba(105, 4, 12, 0.9)';
  ctx.beginPath();
  ctx.arc(38, 44, 24, 0, Math.PI * 2);
  ctx.arc(54, 56, 15, 0, Math.PI * 2);
  ctx.arc(118, 66, 20, 0, Math.PI * 2);
  ctx.fill();

  // Gravity rivulets down camera lens
  ctx.fillRect(33, 46, 8, drip);
  ctx.fillRect(51, 58, 5, drip * 0.75);
  ctx.fillRect(115, 68, 6, drip * 0.85);

  ctx.fillStyle = 'rgba(198, 18, 30, 0.72)';
  ctx.beginPath();
  ctx.arc(33, 39, 11, 0, Math.PI * 2);
  ctx.arc(114, 62, 9, 0, Math.PI * 2);
  ctx.fill();
}

function renderKiaDeadFeed(
  ctx: CanvasRenderingContext2D,
  animClock: number,
  bloodTrauma: number
): void {
  const tick = Math.floor(animClock * 36);
  // Fractured crimson/obsidian dead carrier snow
  for (let i = 0; i < 240; i++) {
    const rx = hashNoise(tick * 151 + i * 29) * 156;
    const ry = hashNoise(tick * 211 + i * 47) * 178;
    const rw = 2 + hashNoise(tick * 97 + i * 19) * 12;
    const hot = i % 4 === 0;
    ctx.fillStyle = hot ? 'rgba(255, 62, 88, 0.65)' : 'rgba(92, 10, 22, 0.58)';
    ctx.fillRect(rx, ry, rw, 2);
  }

  // Horizontal loss-of-sync tear bands
  for (let b = 0; b < 3; b++) {
    const by = ((animClock * (75 + b * 34) + b * 62) % 180);
    ctx.fillStyle = 'rgba(255, 36, 62, 0.24)';
    ctx.fillRect(0, by, 160, 6);
  }

  drawCameraFeedBloodSplatter(ctx, Math.max(0.85, bloodTrauma));

  // Crisp flatlined biometric crosshairs
  ctx.strokeStyle = 'rgba(255, 56, 82, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(18, 90);
  ctx.lineTo(142, 90);
  ctx.moveTo(80, 56);
  ctx.lineTo(80, 124);
  ctx.stroke();

  // CRT scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  for (let y = 0; y < 180; y += 3) {
    ctx.fillRect(0, y, 160, 1.3);
  }
}

/**
 * Shared High-Resolution Reactive Tactical VHF Oscilloscope Renderer.
 */
export function renderTacticalVhfWaveform(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  params: {
    voiceEnv: number;
    staticLevel: number;
    isDanger: boolean;
    isDeadFlatline?: boolean;
    isSaturatingSpike?: boolean;
    animClock: number;
  }
): void {
  const {
    voiceEnv,
    staticLevel,
    isDanger,
    isDeadFlatline = false,
    isSaturatingSpike = false,
    animClock
  } = params;

  const midY = h * 0.5;
  ctx.fillStyle = isDanger || isDeadFlatline ? '#11050b' : '#061312';
  ctx.fillRect(0, 0, w, h);

  // Subtle oscilloscope grid
  ctx.fillStyle =
    isDanger || isDeadFlatline
      ? 'rgba(255, 76, 108, 0.16)'
      : 'rgba(85, 245, 195, 0.15)';
  ctx.fillRect(0, Math.round(midY), w, 1);

  if (isDeadFlatline) {
    // Continuous flatline carrier with subtle fading phosphor glow
    ctx.fillStyle = 'rgba(255, 32, 56, 0.25)';
    ctx.fillRect(0, Math.round(midY - 2.5), w, 5);
    ctx.fillStyle = '#ff2844';
    ctx.fillRect(0, Math.round(midY - 1), w, 2);
    return;
  }

  const tick = Math.floor(animClock * 40);
  const bars = 28;
  const stepX = w / bars;

  for (let i = 0; i < bars; i++) {
    const centerWeight = 1 - Math.abs(i - bars * 0.5) / (bars * 0.66);
    let amp: number;
    if (isSaturatingSpike) {
      amp =
        0.35 +
        0.65 * Math.abs(Math.sin(animClock * 58 + i * 1.4)) *
          hashNoise(tick * 59 + i * 17);
    } else {
      const wave =
        Math.abs(Math.sin(animClock * 19 + i * 0.85)) * 0.65 +
        Math.abs(Math.cos(animClock * 31 - i * 1.3)) * 0.35;
      const noiseSpike = hashNoise(tick * 83 + i * 23) * staticLevel * 0.85;
      amp = Math.min(1, voiceEnv * centerWeight * (0.45 + wave * 0.8) + noiseSpike * 0.65);
    }

    const barH = Math.max(2, amp * (h - 4));
    const bx = i * stepX + 1.5;
    const by = midY - barH * 0.5;

    ctx.fillStyle = isDanger
      ? amp > 0.72
        ? '#ff9eb5'
        : '#ff385c'
      : amp > 0.72
        ? '#c2fff0'
        : '#4ef2c2';
    ctx.fillRect(bx, by, Math.max(1.5, stepX - 3), barH);
  }

  // Smooth continuous oscilloscope carrier trace
  ctx.strokeStyle = isDanger ? '#ffd166' : '#e2fff7';
  ctx.lineWidth = Math.max(1.2, h * 0.045);
  ctx.beginPath();
  for (let x = 0; x <= w; x += 3) {
    const n = hashNoise(tick * 131 + x * 13) - 0.5;
    const carrier = isSaturatingSpike
      ? n * (h * 0.82)
      : Math.sin(x * 0.14 + animClock * 28) * voiceEnv * (h * 0.34) +
        n * staticLevel * (h * 0.56);
    const py = Math.max(1.5, Math.min(h - 1.5, midY + carrier));
    if (x === 0) ctx.moveTo(x, py);
    else ctx.lineTo(x, py);
  }
  ctx.stroke();
}

/**
 * Stylized Upper-Right Tactical Radio Comms Panel for Corporal Mateo Reyes.
 * Features:
 * - Non-intrusive top-right HUD placement (never overlaps bottom status bar or mobile touch controls)
 * - High-resolution dark realistic portrait of Mateo (helmet, reflective visor, realistic eyes,
 *   battle-damaged armor, progressive sweat droplets, dread expressions, and VHF interference)
 * - Crisp live reactive audio waveform oscilloscope synced to speech syllables & static spikes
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
    this.portraitCanvas.width = 160;
    this.portraitCanvas.height = 180;
    this.portraitCanvas.className = 'pb-radio-face-cv';
    const pCtx = this.portraitCanvas.getContext('2d');
    if (!pCtx) {
      throw new Error('PHOBOS BREACH: Failed to create MateoRadioPanel portrait context');
    }
    this.portraitCtx = pCtx;
    portraitWrap.appendChild(this.portraitCanvas);

    const rightCol = document.createElement('div');
    rightCol.className = 'pb-radio-content';

    this.waveCanvas = document.createElement('canvas');
    this.waveCanvas.width = 272;
    this.waveCanvas.height = 36;
    this.waveCanvas.className = 'pb-radio-wave-cv';
    const wCtx = this.waveCanvas.getContext('2d');
    if (!wCtx) {
      throw new Error('PHOBOS BREACH: Failed to create MateoRadioPanel waveform context');
    }
    this.waveCtx = wCtx;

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

    const isDistorted =
      seg.mood === 'distorted' || seg.mood === 'desperate' || effectiveStatic >= 0.48;
    const strobePulse = isDistorted
      ? 0.25 + 0.35 * Math.max(0, Math.sin(this.animClock * 9.5))
      : 0;

    renderRealisticMateoPortrait(
      this.portraitCtx,
      this.portraitCanvas.width,
      this.portraitCanvas.height,
      {
        mood: seg.mood,
        voiceEnvelope,
        staticLevel: effectiveStatic,
        sweatLevel: seg.sweatLevel,
        isBlinking: this.isBlinking,
        eyeLookX: this.eyeLookX,
        eyeLookY: this.eyeLookY,
        animClock: this.animClock,
        strobeIntensity: strobePulse
      }
    );

    renderTacticalVhfWaveform(
      this.waveCtx,
      this.waveCanvas.width,
      this.waveCanvas.height,
      {
        voiceEnv: voiceEnvelope,
        staticLevel: effectiveStatic,
        isDanger: isDistorted,
        animClock: this.animClock
      }
    );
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

  private injectStyles(): void {
    if (document.getElementById('pb-mateo-radio-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-mateo-radio-styles';
    style.textContent = `
      .pb-radio-panel {
        position: absolute;
        right: calc(env(safe-area-inset-right, 0px) + 12px);
        top: calc(env(safe-area-inset-top, 0px) + 46px);
        width: min(328px, calc(100vw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 24px));
        padding: 8px 10px;
        background: linear-gradient(165deg, rgba(6, 18, 19, 0.94), rgba(4, 10, 13, 0.96));
        border: 1.5px solid rgba(78, 242, 194, 0.68);
        border-right: 4px solid #4ef2c2;
        border-radius: 4px;
        box-shadow: 0 8px 26px rgba(0, 0, 0, 0.86), 0 0 14px rgba(78, 242, 194, 0.16);
        pointer-events: none;
        z-index: 18;
        font-family: 'Cascadia Mono', 'Consolas', 'SFMono-Regular', 'Roboto Mono', 'Courier New', monospace;
        animation: pbRadioSlideIn 0.16s ease-out;
        transition: top 0.18s ease, border-color 0.18s ease, opacity 0.16s ease;
      }
      .pb-radio-panel.pb-radio-distorted {
        background: linear-gradient(165deg, rgba(24, 7, 16, 0.95), rgba(11, 4, 11, 0.97));
        border-color: rgba(255, 72, 112, 0.78);
        border-right-color: #ff426b;
        box-shadow: 0 8px 26px rgba(0, 0, 0, 0.88), 0 0 16px rgba(255, 64, 104, 0.25);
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
          width: min(278px, calc(100vw - 20px));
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
        flex-wrap: wrap;
        gap: 4px 6px;
        margin-bottom: 6px;
        padding-bottom: 4px;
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
        flex: 1 1 auto;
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
        background: #ff426b;
        box-shadow: 0 0 7px #ff426b;
        animation-duration: 0.32s;
      }
      @keyframes pbRadioPulse {
        from { opacity: 0.35; }
        to { opacity: 1; }
      }
      .pb-radio-chan {
        font-size: 9.5px;
        font-weight: 800;
        letter-spacing: 0.65px;
        color: #98ffe2;
        white-space: normal;
        word-wrap: break-word;
        overflow-wrap: break-word;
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
        gap: 9px;
      }
      .pb-radio-face-bezel {
        width: 50px;
        height: 56px;
        padding: 1px;
        background: #04080a;
        border: 1.5px solid rgba(95, 235, 195, 0.55);
        border-radius: 3px;
        box-shadow: inset 0 0 8px rgba(0, 0, 0, 0.96);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        overflow: hidden;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-face-bezel {
        border-color: rgba(255, 85, 125, 0.72);
      }
      .pb-radio-face-cv {
        width: 100%;
        height: 100%;
        display: block;
      }
      .pb-radio-content {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .pb-radio-wave-cv {
        width: 100%;
        height: 17px;
        border-radius: 2px;
        border: 1px solid rgba(90, 235, 195, 0.28);
        display: block;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-wave-cv {
        border-color: rgba(255, 95, 135, 0.38);
      }
      .pb-radio-txt {
        font-size: 11px;
        line-height: 1.38;
        color: #e8fff8;
        text-shadow: 0 1px 2px #000, 0 0 6px rgba(0, 0, 0, 0.85);
        min-height: 30px;
        white-space: normal;
        word-wrap: break-word;
        overflow-wrap: break-word;
      }
      .pb-radio-panel.pb-radio-distorted .pb-radio-txt {
        color: #ffe8ef;
      }
      @media (max-height: 460px) and (orientation: landscape) {
        .pb-radio-panel,
        .pb-radio-panel.pb-radio-boss-offset {
          top: calc(env(safe-area-inset-top, 0px) + 38px);
          right: calc(env(safe-area-inset-right, 0px) + 10px);
          width: min(256px, 40vw);
          padding: 5px 7px;
        }
        .pb-radio-hdr {
          margin-bottom: 3px;
          padding-bottom: 2px;
        }
        .pb-radio-chan {
          font-size: 8.2px;
        }
        .pb-radio-sig {
          font-size: 7.5px;
          padding: 1px 4px;
        }
        .pb-radio-body {
          gap: 6px;
        }
        .pb-radio-face-bezel {
          width: 36px;
          height: 40px;
        }
        .pb-radio-wave-cv {
          height: 12px;
        }
        .pb-radio-txt {
          font-size: 9.5px;
          line-height: 1.28;
          min-height: 22px;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
