import {
  ENEMY_ARCHETYPE_COUNT,
  ENEMY_FRAMES_PER_ARCHETYPE,
  EnemyAnimOffset,
  LIGHT_LEVELS,
  SPRITE_SHIFT,
  SPRITE_SIZE,
  TextureFrame
} from '../types';

const FOG_COLOR = { r: 3, g: 3, b: 4 };

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export class EnemyPixelCanvas {
  readonly raw = new Uint32Array(SPRITE_SIZE * SPRITE_SIZE);
  readonly rgb = new Uint8Array(SPRITE_SIZE * SPRITE_SIZE * 3);
  readonly alpha = new Uint8Array(SPRITE_SIZE * SPRITE_SIZE);
  readonly emissive = new Uint8Array(SPRITE_SIZE * SPRITE_SIZE);

  constructor(private readonly isLE: boolean) {}

  set(x: number, y: number, r: number, g: number, b: number, emit = 0): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= SPRITE_SIZE || iy < 0 || iy >= SPRITE_SIZE) return;
    const idx = (iy << SPRITE_SHIFT) + ix;
    const cr = clampByte(r);
    const cg = clampByte(g);
    const cb = clampByte(b);
    const c3 = idx * 3;
    this.rgb[c3] = cr;
    this.rgb[c3 + 1] = cg;
    this.rgb[c3 + 2] = cb;
    this.alpha[idx] = 255;
    this.emissive[idx] = clampByte(emit);
    this.raw[idx] = this.pack(cr, cg, cb, 255);
  }

  /** Shaded 3D capsule/ellipse limb or torso segment with pixel-art dither & dark outline */
  shadedEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    r: number,
    g: number,
    b: number,
    emit = 0,
    seed = 17
  ): void {
    const minX = Math.floor(cx - rx);
    const maxX = Math.ceil(cx + rx);
    const minY = Math.floor(cy - ry);
    const maxY = Math.ceil(cy + ry);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const nx = (x - cx) / Math.max(0.5, rx);
        const ny = (y - cy) / Math.max(0.5, ry);
        const d2 = nx * nx + ny * ny;
        if (d2 > 1.0) continue;

        const nz = Math.sqrt(1 - d2);
        const rimOutline = d2 > 0.82 ? 0.45 : 1.0;
        const light = (0.42 + 0.68 * Math.max(0, -nx * 0.35 - ny * 0.35 + nz * 0.85)) * rimOutline;
        const grit = (hash2D(x, y, seed) - 0.5) * 16;

        this.set(x, y, r * light + grit, g * light + grit, b * light + grit, emit);
      }
    }
  }

  /** Shaded thick limb line between (x0, y0) and (x1, y1) */
  limb(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    emit = 0
  ): void {
    const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.shadedEllipse(
        x0 + (x1 - x0) * t,
        y0 + (y1 - y0) * t,
        radius,
        radius,
        r,
        g,
        b,
        emit
      );
    }
  }

  rect(
    x0: number,
    y0: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number,
    emit = 0
  ): void {
    for (let y = Math.round(y0); y < Math.round(y0 + h); y++) {
      for (let x = Math.round(x0); x < Math.round(x0 + w); x++) {
        this.set(x, y, r, g, b, emit);
      }
    }
  }

  glowBall(
    cx: number,
    cy: number,
    rad: number,
    coreR: number,
    coreG: number,
    coreB: number,
    edgeR: number,
    edgeG: number,
    edgeB: number
  ): void {
    const minX = Math.floor(cx - rad);
    const maxX = Math.ceil(cx + rad);
    const minY = Math.floor(cy - rad);
    const maxY = Math.ceil(cy + rad);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > rad) continue;
        const t = 1 - d / Math.max(0.5, rad);
        this.set(
          x,
          y,
          edgeR + (coreR - edgeR) * t,
          edgeG + (coreG - edgeG) * t,
          edgeB + (coreB - edgeB) * t,
          255
        );
      }
    }
  }

  bloodSplatter(cx: number, cy: number, spread: number, count: number, color: 'red' | 'violet' | 'green', seed: number): void {
    for (let i = 0; i < count; i++) {
      const ang = hash2D(i, 1, seed) * Math.PI * 2;
      const dist = hash2D(i, 2, seed) * spread;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist * 0.75;
      const sz = 1.2 + hash2D(i, 3, seed) * 1.8;
      if (color === 'red') {
        this.shadedEllipse(px, py, sz, sz, 185, 18, 18, 40, seed);
      } else if (color === 'violet') {
        this.shadedEllipse(px, py, sz, sz, 110, 55, 220, 120, seed);
      } else {
        this.shadedEllipse(px, py, sz, sz, 55, 210, 75, 160, seed);
      }
    }
  }

  private pack(r: number, g: number, b: number, a: number): number {
    if (a === 0) return 0;
    return this.isLE
      ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  }

  build(): TextureFrame {
    const shaded: Uint32Array[] = new Array(LIGHT_LEVELS);
    const totalPixels = SPRITE_SIZE * SPRITE_SIZE;
    for (let lvl = 0; lvl < LIGHT_LEVELS; lvl++) {
      const table = new Uint32Array(totalPixels);
      const norm = lvl / (LIGHT_LEVELS - 1);
      const lightFactor = 0.045 + 0.975 * Math.pow(norm, 1.38);
      const fogBlend = Math.pow(1 - norm, 1.68) * 0.88;
      const desat = Math.pow(1 - norm, 1.45) * 0.28;

      for (let i = 0; i < totalPixels; i++) {
        if (this.alpha[i] === 0) {
          table[i] = 0;
          continue;
        }
        const c3 = i * 3;
        let r = this.rgb[c3];
        let g = this.rgb[c3 + 1];
        let b = this.rgb[c3 + 2];
        const emit = this.emissive[i] / 255;

        const luma = r * 0.299 + g * 0.587 + b * 0.114;
        const effDesat = desat * (1 - emit);
        r = r + (luma - r) * effDesat;
        g = g + (luma - g) * effDesat;
        b = b + (luma - b) * effDesat;

        const effLight = lightFactor + (1 - lightFactor) * emit;
        const effFog = fogBlend * (1 - emit * 0.9);

        const sr = clampByte(r * effLight * (1 - effFog) + FOG_COLOR.r * effFog);
        const sg = clampByte(g * effLight * (1 - effFog) + FOG_COLOR.g * effFog);
        const sb = clampByte(b * effLight * (1 - effFog) + FOG_COLOR.b * effFog);
        table[i] = this.pack(sr, sg, sb, 255);
      }
      shaded[lvl] = table;
    }

    return { raw: this.raw, emissive: this.emissive, shaded };
  }
}

/** 1. SOLDADO POSEÍDO (Possessed UAC Rifle Marine) */
function makeTrooperFrame(isLE: boolean, anim: EnemyAnimOffset): TextureFrame {
  const c = new EnemyPixelCanvas(isLE);

  if (anim === EnemyAnimOffset.CORPSE) {
    // Fallen marine corpse lying flat in blood pool on floor
    c.shadedEllipse(32, 58, 20, 4.2, 130, 14, 16, 20, 91);
    c.shadedEllipse(24, 56, 10, 4.5, 76, 92, 62, 0, 92); // Olive armor torso
    c.shadedEllipse(40, 57, 9, 3.8, 56, 58, 64, 0, 93); // Legs/boots
    c.shadedEllipse(14, 57, 4.5, 4, 82, 96, 68, 0, 94); // Helmet
    c.rect(26, 59, 14, 2, 42, 46, 54); // Dropped rifle
    return c.build();
  }

  if (anim === EnemyAnimOffset.DEATH_1) {
    // Collapsing onto knees
    c.shadedEllipse(32, 58, 14, 3.5, 145, 16, 18, 30, 88);
    c.limb(26, 46, 22, 58, 3.5, 62, 64, 70);
    c.limb(38, 46, 42, 58, 3.5, 62, 64, 70);
    c.shadedEllipse(32, 42, 9.5, 8.5, 80, 98, 64, 0, 89);
    c.shadedEllipse(30, 31, 5.2, 5.2, 90, 106, 72, 0, 90);
    c.bloodSplatter(32, 41, 12, 14, 'red', 401);
    return c.build();
  }

  const painShift = anim === EnemyAnimOffset.PAIN ? 3 : 0;
  const strideL = anim === EnemyAnimOffset.WALK_0 ? -3 : anim === EnemyAnimOffset.WALK_1 ? 3 : 0;
  const strideR = -strideL;

  // Boots & tactical trousers
  c.limb(27 + painShift, 41, 25 + strideL, 59, 3.4, 68, 66, 62);
  c.limb(37 + painShift, 41, 39 + strideR, 59, 3.4, 68, 66, 62);
  c.shadedEllipse(25 + strideL, 60, 4.2, 2.4, 38, 36, 34);
  c.shadedEllipse(39 + strideR, 60, 4.2, 2.4, 38, 36, 34);

  // Blood-stained UAC olive tactical chest armor
  c.shadedEllipse(32 + painShift, 31, 9.5, 11, 84, 104, 68, 0, 12);
  // Crimson blood stain across chest plate
  c.shadedEllipse(34 + painShift, 33, 4, 3.5, 138, 24, 22, 0, 15);

  // Helmet & possessed glowing red eyes
  const headY = anim === EnemyAnimOffset.PAIN ? 17 : 16;
  c.shadedEllipse(32 + painShift, headY, 5.8, 6.2, 92, 112, 76, 0, 19);
  c.rect(28 + painShift, headY - 1, 9, 3, 24, 26, 30); // Dark visor
  c.set(30 + painShift, headY, 255, 45, 35, 250);
  c.set(34 + painShift, headY, 255, 45, 35, 250);

  // Arms & UAC Carbine Rifle
  if (anim === EnemyAnimOffset.PAIN || anim === EnemyAnimOffset.DEATH_0) {
    c.limb(23 + painShift, 26, 16, 34, 2.8, 125, 96, 78);
    c.limb(41 + painShift, 26, 48, 32, 2.8, 125, 96, 78);
    if (anim === EnemyAnimOffset.DEATH_0) {
      c.bloodSplatter(32, 29, 15, 22, 'red', 404);
    }
  } else if (anim === EnemyAnimOffset.ATK_WINDUP || anim === EnemyAnimOffset.ATK_FIRE) {
    // Shouldered aiming stance
    c.limb(24, 25, 28, 27, 2.8, 84, 104, 68);
    c.limb(40, 25, 35, 27, 2.8, 84, 104, 68);
    c.rect(29, 24, 7, 5, 40, 44, 52);

    if (anim === EnemyAnimOffset.ATK_WINDUP) {
      // Clear visual telegraph: bright red-orange laser/optic warning glint!
      c.glowBall(32, 25, 4.5, 255, 235, 160, 255, 55, 20);
      c.rect(23, 25, 19, 1, 255, 95, 35, 250);
    } else {
      // Muzzle flash blast!
      c.glowBall(32, 25, 8.5, 255, 255, 220, 255, 145, 25);
    }
  } else {
    // Patrol rifle carried across chest
    c.limb(23, 26, 27, 33, 2.8, 84, 104, 68);
    c.limb(41, 26, 37, 31, 2.8, 84, 104, 68);
    c.limb(24, 34, 41, 29, 2.0, 42, 46, 54);
  }

  return c.build();
}

/** 2. DIABLILLO / IMP (Spiked Fireball Fiend) */
function makeImpFrame(isLE: boolean, anim: EnemyAnimOffset): TextureFrame {
  const c = new EnemyPixelCanvas(isLE);

  if (anim === EnemyAnimOffset.CORPSE) {
    c.shadedEllipse(32, 58, 21, 4.2, 138, 14, 18, 20, 101);
    c.shadedEllipse(29, 56, 13, 4.6, 126, 68, 42, 0, 102);
    c.shadedEllipse(16, 57, 5, 4, 118, 62, 38, 0, 103);
    // White bone spikes jutting from corpse
    c.limb(26, 54, 24, 50, 1.2, 230, 222, 205);
    c.limb(34, 54, 36, 50, 1.2, 230, 222, 205);
    return c.build();
  }

  if (anim === EnemyAnimOffset.DEATH_1) {
    c.shadedEllipse(32, 58, 15, 3.5, 145, 16, 18, 25, 104);
    c.limb(25, 45, 20, 58, 3.5, 120, 64, 38);
    c.limb(39, 45, 44, 58, 3.5, 120, 64, 38);
    c.shadedEllipse(32, 41, 10, 9, 132, 72, 44, 0, 105);
    c.bloodSplatter(32, 39, 14, 18, 'red', 501);
    return c.build();
  }

  const pain = anim === EnemyAnimOffset.PAIN ? -3 : 0;
  const sL = anim === EnemyAnimOffset.WALK_0 ? -3.5 : anim === EnemyAnimOffset.WALK_1 ? 3.5 : 0;

  // Muscular demon legs
  c.limb(27 + pain, 40, 24 + sL, 60, 3.3, 128, 68, 42);
  c.limb(37 + pain, 40, 40 - sL, 60, 3.3, 128, 68, 42);

  // Ribbed burnt-sienna demon torso
  c.shadedEllipse(32 + pain, 30, 9.5, 11.5, 144, 78, 46, 0, 202);
  // Bone shoulder spikes
  c.limb(22 + pain, 22, 18 + pain, 16, 1.5, 235, 225, 205);
  c.limb(42 + pain, 22, 46 + pain, 16, 1.5, 235, 225, 205);

  // Demon head with glowing fiery eyes & fanged maw
  c.shadedEllipse(32 + pain, 15, 5.8, 6.0, 140, 74, 44, 0, 205);
  c.limb(28 + pain, 11, 26 + pain, 7, 1.1, 230, 220, 200);
  c.limb(36 + pain, 11, 38 + pain, 7, 1.1, 230, 220, 200);
  c.set(30 + pain, 14, 255, 195, 30, 255);
  c.set(34 + pain, 14, 255, 195, 30, 255);
  c.rect(30 + pain, 18, 5, 2, 195, 30, 25, 140);

  if (anim === EnemyAnimOffset.ATK_WINDUP) {
    // Gathering blazing fireball in raised right claw!
    c.limb(23, 24, 16, 32, 2.8, 138, 74, 44);
    c.limb(41, 24, 49, 15, 2.8, 138, 74, 44);
    c.glowBall(50, 13, 6.2, 255, 250, 190, 255, 95, 15);
  } else if (anim === EnemyAnimOffset.ATK_FIRE) {
    // Hurling fireball forward!
    c.limb(23, 24, 19, 34, 2.8, 138, 74, 44);
    c.limb(41, 24, 35, 26, 3.2, 148, 82, 48);
    c.glowBall(34, 26, 7.5, 255, 255, 210, 255, 110, 20);
  } else {
    c.limb(23 + pain, 24, 18 + pain, 35 - sL * 0.6, 2.8, 138, 74, 44);
    c.limb(41 + pain, 24, 46 + pain, 35 + sL * 0.6, 2.8, 138, 74, 44);
    if (anim === EnemyAnimOffset.DEATH_0) {
      c.bloodSplatter(32, 28, 16, 24, 'red', 509);
    }
  }

  return c.build();
}

/** 3. BESTIA DEMONÍACA (Fast Muscular Melee Charger - Pinky Archetype) */
function makeDemonFrame(isLE: boolean, anim: EnemyAnimOffset): TextureFrame {
  const c = new EnemyPixelCanvas(isLE);

  if (anim === EnemyAnimOffset.CORPSE) {
    c.shadedEllipse(32, 58, 24, 4.5, 140, 14, 22, 20, 301);
    c.shadedEllipse(32, 54, 17, 6.5, 196, 88, 108, 0, 302);
    c.shadedEllipse(18, 56, 7, 5, 176, 76, 94, 0, 303);
    return c.build();
  }

  if (anim === EnemyAnimOffset.DEATH_1) {
    c.shadedEllipse(32, 58, 19, 4, 145, 14, 22, 25, 304);
    c.shadedEllipse(32, 46, 15, 10, 196, 88, 108, 0, 305);
    c.bloodSplatter(32, 44, 16, 22, 'red', 601);
    return c.build();
  }

  const sL = anim === EnemyAnimOffset.WALK_0 ? -4 : anim === EnemyAnimOffset.WALK_1 ? 4 : 0;
  const lungeY = anim === EnemyAnimOffset.ATK_FIRE ? -2 : 0;
  const painX = anim === EnemyAnimOffset.PAIN ? 3 : 0;

  // Heavy muscular haunches & clawed hooves
  c.limb(20 + painX, 38, 18 + sL, 59, 4.8, 192, 86, 106);
  c.limb(44 + painX, 38, 46 - sL, 59, 4.8, 192, 86, 106);
  c.shadedEllipse(18 + sL, 60, 5, 2.5, 72, 52, 58);
  c.shadedEllipse(46 - sL, 60, 5, 2.5, 72, 52, 58);

  // Massive hunched fleshy pink-crimson shoulders & back
  c.shadedEllipse(32 + painX, 30 + lungeY, 15.5, 13, 212, 98, 118, 0, 310);

  // Thick forward-jutting head, horns & huge fanged jaws
  c.shadedEllipse(32 + painX, 27 + lungeY, 10.5, 9.5, 204, 92, 112, 0, 311);
  c.limb(22 + painX, 21 + lungeY, 16 + painX, 15 + lungeY, 2.0, 225, 210, 185);
  c.limb(42 + painX, 21 + lungeY, 48 + painX, 15 + lungeY, 2.0, 225, 210, 185);

  // Glowing yellow feral eyes
  c.rect(26 + painX, 22 + lungeY, 3, 2, 255, 225, 45, 250);
  c.rect(36 + painX, 22 + lungeY, 3, 2, 255, 225, 45, 250);

  // Cavernous fanged maw (stretches huge on windup/bite!)
  const mouthH =
    anim === EnemyAnimOffset.ATK_WINDUP
      ? 9
      : anim === EnemyAnimOffset.ATK_FIRE
        ? 6
        : 4;
  c.rect(25 + painX, 28 + lungeY, 15, mouthH, 86, 12, 18, 90);
  for (let fx = 26; fx <= 38; fx += 3) {
    c.rect(fx + painX, 28 + lungeY, 2, 2, 245, 240, 220, 120);
    c.rect(fx + painX, 28 + lungeY + mouthH - 2, 2, 2, 245, 240, 220, 120);
  }

  // Thick clawed forelimbs
  c.limb(20 + painX, 34, 23 + painX, 46, 3.4, 198, 90, 110);
  c.limb(44 + painX, 34, 41 + painX, 46, 3.4, 198, 90, 110);

  if (anim === EnemyAnimOffset.DEATH_0) {
    c.bloodSplatter(32, 31, 18, 26, 'red', 609);
  }

  return c.build();
}

/** 4. ESPECTRO FLOTANTE (Levitating Cacodemon-inspired Astral Spherical Horror) */
function makeSpectreFrame(isLE: boolean, anim: EnemyAnimOffset): TextureFrame {
  const c = new EnemyPixelCanvas(isLE);

  if (anim === EnemyAnimOffset.CORPSE) {
    // Deflated horned crimson-violet husk resting on floor in blue-violet ichor
    c.shadedEllipse(32, 58, 22, 4.5, 58, 45, 165, 95, 701);
    c.shadedEllipse(32, 53, 17, 7, 158, 36, 78, 0, 702);
    c.limb(22, 49, 18, 44, 1.6, 230, 220, 200);
    c.limb(42, 49, 46, 44, 1.6, 230, 220, 200);
    return c.build();
  }

  if (anim === EnemyAnimOffset.DEATH_1) {
    c.shadedEllipse(32, 44, 16, 12, 165, 38, 82, 0, 703);
    c.bloodSplatter(32, 42, 18, 26, 'violet', 704);
    return c.build();
  }

  const swayX = anim === EnemyAnimOffset.WALK_0 ? -1.5 : anim === EnemyAnimOffset.WALK_1 ? 1.5 : 0;
  const painY = anim === EnemyAnimOffset.PAIN ? -2 : 0;
  const cx = 32 + swayX;
  const cy = 29 + painY;

  // Dangling underside astral tendrils
  for (const ox of [-10, -4, 3, 9]) {
    c.limb(cx + ox, cy + 14, cx + ox - swayX, cy + 23, 1.8, 128, 28, 68);
  }

  // Crown of ivory horns radiating around spherical body
  c.limb(cx - 13, cy - 10, cx - 19, cy - 18, 2.0, 235, 226, 206);
  c.limb(cx + 13, cy - 10, cx + 19, cy - 18, 2.0, 235, 226, 206);
  c.limb(cx - 6, cy - 15, cx - 8, cy - 23, 1.8, 235, 226, 206);
  c.limb(cx + 6, cy - 15, cx + 8, cy - 23, 1.8, 235, 226, 206);

  // Main spherical crimson-magenta armored body
  c.shadedEllipse(cx, cy, 17.5, 16.5, 198, 38, 84, 20, 710);

  // Giant glowing emerald-gold cyclops eye
  c.shadedEllipse(cx, cy - 5, 5.2, 4.2, 65, 255, 95, 250, 711);
  c.rect(cx - 1, cy - 7, 2, 5, 20, 45, 25, 0);

  // Glowing electric-blue / violet fanged mouth
  const openMaw =
    anim === EnemyAnimOffset.ATK_WINDUP || anim === EnemyAnimOffset.ATK_FIRE;
  c.shadedEllipse(
    cx,
    cy + 6,
    11,
    openMaw ? 6.5 : 3.8,
    38,
    145,
    255,
    openMaw ? 250 : 185,
    712
  );
  for (let fx = -8; fx <= 8; fx += 4) {
    c.rect(cx + fx, cy + 2, 2, 2, 245, 245, 255, 200);
  }

  if (anim === EnemyAnimOffset.ATK_WINDUP) {
    c.glowBall(cx, cy + 6, 5.8, 230, 255, 255, 145, 65, 255);
  } else if (anim === EnemyAnimOffset.ATK_FIRE) {
    c.glowBall(cx, cy + 6, 9.5, 255, 255, 255, 85, 195, 255);
  } else if (anim === EnemyAnimOffset.DEATH_0) {
    c.bloodSplatter(cx, cy, 19, 28, 'violet', 719);
  }

  return c.build();
}

/** 5. CABALLERO INFERNAL (Towering Goat-Horned Tank with Emerald Hellfire Fists) */
function makeHellKnightFrame(isLE: boolean, anim: EnemyAnimOffset): TextureFrame {
  const c = new EnemyPixelCanvas(isLE);

  if (anim === EnemyAnimOffset.CORPSE) {
    c.shadedEllipse(32, 58, 25, 4.8, 42, 145, 58, 90, 801);
    c.shadedEllipse(32, 53, 19, 6.5, 168, 128, 96, 0, 802);
    c.shadedEllipse(14, 55, 6.5, 5, 148, 110, 82, 0, 803);
    c.limb(11, 52, 7, 46, 1.8, 44, 42, 48);
    return c.build();
  }

  if (anim === EnemyAnimOffset.DEATH_1) {
    c.shadedEllipse(32, 58, 18, 4, 48, 165, 65, 110, 804);
    c.limb(24, 42, 19, 58, 4.5, 82, 62, 52);
    c.limb(40, 42, 45, 58, 4.5, 82, 62, 52);
    c.shadedEllipse(32, 37, 13, 11, 168, 128, 96, 0, 805);
    c.bloodSplatter(32, 36, 18, 26, 'green', 806);
    return c.build();
  }

  const sL = anim === EnemyAnimOffset.WALK_0 ? -3.5 : anim === EnemyAnimOffset.WALK_1 ? 3.5 : 0;
  const pain = anim === EnemyAnimOffset.PAIN ? 3 : 0;

  // Heavy dark-furred goat legs & cloven hooves
  c.limb(25 + pain, 38, 23 + sL, 59, 4.4, 86, 66, 56);
  c.limb(39 + pain, 38, 41 - sL, 59, 4.4, 86, 66, 56);
  c.shadedEllipse(23 + sL, 60, 4.8, 2.5, 36, 34, 38);
  c.shadedEllipse(41 - sL, 60, 4.8, 2.5, 36, 34, 38);

  // Towering muscular bronze-tan warlord torso
  c.shadedEllipse(32 + pain, 25, 13.5, 14, 178, 136, 102, 0, 810);
  c.shadedEllipse(32 + pain, 35, 9.5, 5, 115, 84, 64, 0, 811);

  // Horned goat-skull head & blazing emerald eyes
  c.shadedEllipse(32 + pain, 11, 6.6, 6.8, 166, 124, 92, 0, 812);
  c.limb(26 + pain, 8, 18 + pain, 3, 2.1, 46, 44, 50);
  c.limb(38 + pain, 8, 46 + pain, 3, 2.1, 46, 44, 50);
  c.rect(29 + pain, 10, 2, 2, 90, 255, 105, 255);
  c.rect(34 + pain, 10, 2, 2, 90, 255, 105, 255);

  if (anim === EnemyAnimOffset.ATK_WINDUP) {
    // Both massive claws raised high channeling emerald hellfire!
    c.limb(19, 20, 12, 9, 3.8, 174, 132, 98);
    c.limb(45, 20, 52, 9, 3.8, 174, 132, 98);
    c.glowBall(11, 8, 5.8, 225, 255, 225, 45, 245, 85);
    c.glowBall(53, 8, 5.8, 225, 255, 225, 45, 245, 85);
  } else if (anim === EnemyAnimOffset.ATK_FIRE) {
    // Twin-claw emerald plasma barrage hurled forward!
    c.limb(19, 21, 26, 24, 4.0, 174, 132, 98);
    c.limb(45, 21, 38, 24, 4.0, 174, 132, 98);
    c.glowBall(32, 24, 10.5, 235, 255, 235, 45, 255, 85);
  } else {
    // Smoldering emerald hellfire fists at sides
    c.limb(19 + pain, 20, 14 + pain, 34 - sL * 0.5, 3.8, 174, 132, 98);
    c.limb(45 + pain, 20, 50 + pain, 34 + sL * 0.5, 3.8, 174, 132, 98);
    c.glowBall(14 + pain, 35 - sL * 0.5, 3.6, 200, 255, 205, 45, 230, 80);
    c.glowBall(50 + pain, 35 + sL * 0.5, 3.6, 200, 255, 205, 45, 230, 80);
    if (anim === EnemyAnimOffset.DEATH_0) {
      c.bloodSplatter(32, 24, 19, 28, 'green', 819);
    }
  }

  return c.build();
}

/** 6. OVERLORD MALAKOR (Colossal Biomechanical Arch-Demon Final Boss) */
function makeOverlordFrame(isLE: boolean, anim: EnemyAnimOffset): TextureFrame {
  const c = new EnemyPixelCanvas(isLE);

  if (anim === EnemyAnimOffset.CORPSE) {
    // Shattered colossal obsidian-cybernetic warlord carcass smoking on floor
    c.shadedEllipse(32, 58, 29, 5.2, 165, 16, 26, 75, 950);
    c.shadedEllipse(31, 51, 23, 8.5, 58, 36, 52, 0, 951);
    c.shadedEllipse(16, 54, 9, 6, 130, 38, 36, 0, 952);
    c.limb(10, 50, 4, 41, 2.4, 220, 175, 70);
    c.limb(48, 53, 58, 56, 3.6, 74, 80, 92); // Detached cyber-cannon
    c.glowBall(31, 52, 4.5, 255, 140, 60, 160, 20, 25); // Dying reactor ember
    return c.build();
  }

  if (anim === EnemyAnimOffset.DEATH_1) {
    c.shadedEllipse(32, 58, 24, 4.5, 180, 18, 28, 85, 953);
    c.limb(21, 40, 15, 58, 5.8, 58, 42, 52);
    c.limb(43, 40, 49, 58, 5.8, 66, 72, 84);
    c.shadedEllipse(32, 34, 18, 14, 72, 36, 48, 0, 954);
    c.glowBall(32, 34, 11, 255, 250, 200, 255, 45, 30);
    c.bloodSplatter(32, 34, 24, 34, 'red', 955);
    return c.build();
  }

  const sL = anim === EnemyAnimOffset.WALK_0 ? -4 : anim === EnemyAnimOffset.WALK_1 ? 4 : 0;
  const pain = anim === EnemyAnimOffset.PAIN ? 3 : 0;

  // Massive piston-reinforced cloven legs (left flesh-armor, right cybernetic titanium)
  c.limb(22 + pain, 37, 19 + sL, 59, 5.5, 92, 34, 42);
  c.limb(42 + pain, 37, 45 - sL, 59, 5.5, 76, 84, 96);
  c.shadedEllipse(19 + sL, 60, 6.2, 2.8, 36, 26, 32);
  c.shadedEllipse(45 - sL, 60, 6.2, 2.8, 52, 58, 68);
  // Knee spikes
  c.limb(19 + sL, 48, 15 + sL, 44, 1.6, 235, 190, 85);
  c.limb(45 - sL, 48, 49 - sL, 44, 1.6, 235, 190, 85);

  // Colossal obsidian-crimson armored torso & shoulder pauldrons
  c.shadedEllipse(32 + pain, 25, 17.5, 15.5, 64, 32, 46, 0, 960);
  c.shadedEllipse(16 + pain, 16, 7.5, 5.5, 88, 36, 44, 0, 961);
  c.shadedEllipse(48 + pain, 16, 7.5, 5.5, 74, 82, 96, 0, 962);
  // Pauldron spikes
  c.limb(12 + pain, 13, 6 + pain, 5, 2.0, 235, 185, 75);
  c.limb(52 + pain, 13, 58 + pain, 5, 2.0, 235, 185, 75);

  // Blazing Dimensional Breach Reactor Core embedded in ribcage!
  const coreRad =
    anim === EnemyAnimOffset.ATK_WINDUP
      ? 7.8
      : anim === EnemyAnimOffset.ATK_FIRE
        ? 9.2
        : 5.8;
  c.glowBall(32 + pain, 24, coreRad, 255, 245, 190, 245, 28, 55);

  // Sovereign horned skull crown & 3 blazing infernal eyes
  c.shadedEllipse(32 + pain, 10, 8.2, 7.5, 118, 38, 46, 0, 963);
  c.limb(25 + pain, 7, 13 + pain, 1, 2.6, 230, 182, 78);
  c.limb(39 + pain, 7, 51 + pain, 1, 2.6, 230, 182, 78);
  c.limb(32 + pain, 5, 32 + pain, 0, 1.9, 255, 90, 50, 220);

  c.rect(28 + pain, 9, 3, 2, 255, 220, 60, 255);
  c.rect(34 + pain, 9, 3, 2, 255, 220, 60, 255);
  c.rect(31 + pain, 6, 3, 2, 255, 65, 95, 255); // Third crown eye
  c.rect(28 + pain, 13, 9, 2, 255, 70, 40, 220); // Snarling furnace maw

  // Left Hellfire Claw & Right Heavy Dimensional Cyber-Cannon
  if (anim === EnemyAnimOffset.ATK_WINDUP) {
    c.limb(15, 18, 7, 8, 4.5, 128, 40, 48);
    c.limb(49, 18, 57, 9, 5.0, 82, 90, 104);
    c.glowBall(7, 7, 6.8, 255, 250, 210, 255, 35, 85);
    c.glowBall(57, 8, 7.2, 255, 250, 210, 255, 120, 25);
  } else if (anim === EnemyAnimOffset.ATK_FIRE) {
    c.limb(15, 19, 22, 25, 4.6, 128, 40, 48);
    c.limb(49, 19, 43, 25, 5.2, 82, 90, 104);
    c.glowBall(21, 26, 8.5, 255, 255, 230, 255, 40, 90);
    c.glowBall(44, 26, 9.5, 255, 255, 230, 255, 130, 25);
  } else {
    c.limb(15 + pain, 18, 9 + pain, 34 - sL * 0.5, 4.4, 128, 40, 48);
    c.glowBall(9 + pain, 36 - sL * 0.5, 4.2, 255, 220, 150, 235, 30, 70);
    // Heavy right-arm siege cannon barrel
    c.limb(49 + pain, 18, 55 + pain, 35 + sL * 0.5, 5.0, 78, 86, 100);
    c.rect(52 + pain, 33 + sL * 0.5, 7, 7, 36, 40, 48);
    c.glowBall(55 + pain, 37 + sL * 0.5, 3.2, 255, 200, 90, 255, 55, 25);

    if (anim === EnemyAnimOffset.DEATH_0) {
      c.glowBall(32, 24, 14, 255, 255, 220, 255, 50, 30);
      c.bloodSplatter(32, 24, 24, 36, 'red', 969);
    }
  }

  return c.build();
}

export function generateEnemyProjectileSprites(isLE: boolean): {
  impFireball: TextureFrame;
  spectreOrb: TextureFrame;
  hellBolt: TextureFrame;
  bossOrb: TextureFrame;
} {
  // 1. Imp Fireball
  const fb = new EnemyPixelCanvas(isLE);
  fb.glowBall(32, 32, 13, 255, 252, 200, 255, 78, 12);
  fb.bloodSplatter(32, 32, 15, 10, 'red', 901);

  // 2. Floating Spectre Astral Plasma Orb
  const sp = new EnemyPixelCanvas(isLE);
  sp.glowBall(32, 32, 14, 225, 255, 255, 165, 45, 255);

  // 3. Hell Knight Emerald Hellfire Bolt
  const hb = new EnemyPixelCanvas(isLE);
  hb.glowBall(32, 32, 15, 235, 255, 235, 38, 245, 78);

  // 4. Overlord Malakor Crimson-Gold Dimensional Singularity Orb
  const bo = new EnemyPixelCanvas(isLE);
  bo.glowBall(32, 32, 19, 255, 255, 225, 245, 28, 75);
  bo.glowBall(32, 32, 10, 255, 250, 200, 255, 155, 30);

  return {
    impFireball: fb.build(),
    spectreOrb: sp.build(),
    hellBolt: hb.build(),
    bossOrb: bo.build()
  };
}

/**
 * Generates all 54 enemy animation sprites (6 archetypes x 9 frames each).
 * Block order: 0 = trooper, 1 = imp, 2 = demon, 3 = spectre, 4 = hellknight, 5 = overlord
 */
export function generateAllEnemySprites(isLE: boolean): TextureFrame[] {
  const out: TextureFrame[] = new Array(ENEMY_ARCHETYPE_COUNT * ENEMY_FRAMES_PER_ARCHETYPE);
  const builders = [
    makeTrooperFrame,
    makeImpFrame,
    makeDemonFrame,
    makeSpectreFrame,
    makeHellKnightFrame,
    makeOverlordFrame
  ];

  for (let b = 0; b < builders.length; b++) {
    const fn = builders[b];
    const base = b * ENEMY_FRAMES_PER_ARCHETYPE;
    for (let anim = 0; anim < ENEMY_FRAMES_PER_ARCHETYPE; anim++) {
      out[base + anim] = fn(isLE, anim as EnemyAnimOffset);
    }
  }

  return out;
}
