import {
  KeyColor,
  LIGHT_LEVELS,
  SPRITE_SHIFT,
  SPRITE_SIZE,
  SpriteId,
  TextureFrame,
  TOTAL_SPRITE_COUNT
} from '../types';
import {
  generateAllEnemySprites,
  generateEnemyProjectileSprites
} from './enemySprites';

const FOG_COLOR = { r: 3, g: 3, b: 4 };

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

class SpriteBuilder {
  readonly raw = new Uint32Array(SPRITE_SIZE * SPRITE_SIZE);
  readonly rgb = new Uint8Array(SPRITE_SIZE * SPRITE_SIZE * 3);
  readonly alpha = new Uint8Array(SPRITE_SIZE * SPRITE_SIZE);
  readonly emissive = new Uint8Array(SPRITE_SIZE * SPRITE_SIZE);

  constructor(private readonly isLE: boolean) {}

  set(x: number, y: number, r: number, g: number, b: number, emit = 0): void {
    const ix = x | 0;
    const iy = y | 0;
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
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        this.set(x, y, r, g, b, emit);
      }
    }
  }

  circle(
    cx: number,
    cy: number,
    rad: number,
    r: number,
    g: number,
    b: number,
    emit = 0
  ): void {
    const r2 = rad * rad;
    const minY = Math.floor(cy - rad);
    const maxY = Math.ceil(cy + rad);
    const minX = Math.floor(cx - rad);
    const maxX = Math.ceil(cx + rad);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) {
          this.set(x, y, r, g, b, emit);
        }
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
      const lightFactor = 0.025 + 0.995 * Math.pow(norm, 1.58);
      const fogBlend = Math.pow(1 - norm, 1.55) * 0.94;
      const desat = Math.pow(1 - norm, 1.4) * 0.34;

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

/** Toxic UAC Explosive Barrel (frame 0 & 1 animate bubbling radioactive sludge) */
function makeBarrelIdle(isLE: boolean, frame: number): TextureFrame {
  const s = new SpriteBuilder(isLE);
  for (let y = 18; y <= 62; y++) {
    // Taper top & bottom rims slightly
    const inset = y === 18 || y === 62 ? 2 : 0;
    for (let x = 18 + inset; x <= 45 - inset; x++) {
      const nx = (x - 31.5) / 14.5;
      const cyl = Math.sqrt(Math.max(0.05, 1 - nx * nx));
      const spec = Math.pow(Math.max(0, 1 - Math.abs(nx + 0.35)), 4) * 55;
      const grit = (hash2D(x, y, 41) - 0.5) * 14;

      // Ribbed steel hoops
      const isRib = y === 20 || y === 21 || y === 31 || y === 46 || y === 60 || y === 61;
      const ribMult = isRib ? 1.22 : 1.0;

      let r = (52 + cyl * 54 + spec + grit) * ribMult;
      let g = (60 + cyl * 64 + spec + grit) * ribMult;
      let b = (48 + cyl * 50 + spec * 0.8 + grit) * ribMult;
      let emit = 0;

      // Caution hazard band in middle (y: 35..41)
      if (y >= 35 && y <= 41) {
        const stripe = ((x + y) >> 2) & 1;
        if (stripe === 0) {
          r = (130 + cyl * 85) * 1.0;
          g = (100 + cyl * 65) * 1.0;
          b = 20;
        } else {
          r = 26 * cyl + 12;
          g = 26 * cyl + 12;
          b = 28 * cyl + 12;
        }
      }

      // Dark outline border
      if (x === 18 + inset || x === 45 - inset || y === 62) {
        r *= 0.38;
        g *= 0.38;
        b *= 0.4;
      }

      s.set(x, y, r, g, b, emit);
    }
  }

  // Glowing radioactive green sludge pool & dripping streak on top
  for (let y = 16; y <= 21; y++) {
    for (let x = 20; x <= 43; x++) {
      const dx = (x - 31.5) / 11.5;
      const dy = (y - 18.5) / 2.5;
      if (dx * dx + dy * dy <= 1.0) {
        const bright = 1 - (dx * dx + dy * dy) * 0.5;
        s.set(x, y, 75 * bright, 235 * bright, 50 * bright, 240);
      }
    }
  }

  // Animated toxic bubbles & side drip
  const bx = frame === 0 ? 27 : 35;
  const bx2 = frame === 0 ? 37 : 25;
  s.circle(bx, 16, 2.3, 175, 255, 95, 255);
  s.set(bx - 1, 15, 235, 255, 185, 255);
  s.circle(bx2, 17, 1.5, 130, 250, 75, 245);

  // Radioactive drip down front face
  const dripLen = frame === 0 ? 28 : 30;
  for (let y = 21; y <= dripLen; y++) {
    s.set(29, y, 90, 240, 60, 235);
    if (y < 25) s.set(30, y, 65, 200, 45, 215);
  }

  return s.build();
}

/** 4-frame Fiery Shockwave Explosion for Barrels & BFG/Rocket blasts */
function makeBarrelExplosion(isLE: boolean, stage: number): TextureFrame {
  const s = new SpriteBuilder(isLE);
  const radii = [14, 23, 28, 26];
  const maxR = radii[stage] ?? 22;
  const cy = 38 - stage * 3;

  for (let y = 2; y < 63; y++) {
    for (let x = 2; x < 62; x++) {
      const dx = x - 32;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const jag =
        Math.sin(angle * 7 + stage * 1.9) * 2.8 +
        Math.cos(angle * 13 - stage * 2.4) * 1.8 +
        (hash2D(x >> 1, y >> 1, 90 + stage) - 0.5) * 4.5;

      const effR = maxR + jag;
      if (dist > effR) continue;

      const t = 1 - dist / Math.max(1, effR);
      if (stage === 3 && t < 0.45 && hash2D(x, y, 333) > 0.55) continue;

      if (t > 0.72 && stage <= 1) {
        // Blinding white-yellow plasma core
        s.set(x, y, 255, 250, 195, 255);
      } else if (t > 0.44 && stage <= 2) {
        // Fierce yellow-orange fireball
        const k = (t - 0.44) / 0.28;
        s.set(x, y, 255, 130 + k * 110, 25 + k * 75, 250);
      } else if (t > 0.2 && stage <= 2) {
        // Deep crimson-ember flame rim
        const k = (t - 0.2) / 0.24;
        s.set(x, y, 165 + k * 85, 38 + k * 80, 16, 220);
      } else {
        // Billowing dark soot smoke with glowing toxic sparks
        const ember = hash2D(x, y, 777 + stage) > 0.94;
        if (ember && stage <= 2) {
          s.set(x, y, 140, 255, 85, 255);
        } else {
          const smoke = 34 + t * 45;
          s.set(x, y, smoke * 1.1, smoke * 0.9, smoke * 0.88, stage <= 1 ? 120 : 40);
        }
      }
    }
  }
  return s.build();
}

function makeMedkit(isLE: boolean, large: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);
  const w = large ? 30 : 22;
  const h = large ? 22 : 16;
  const x0 = 32 - (w >> 1);
  const y0 = 60 - h;

  // Handle on top for large kit
  if (large) {
    s.rect(27, y0 - 4, 10, 4, 70, 76, 84);
    s.rect(29, y0 - 2, 6, 2, 18, 20, 24);
  }

  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const border = x === x0 || x === x0 + w - 1 || y === y0 || y === y0 + h - 1;
      const hi = x === x0 + 1 || y === y0 + 1;
      const base = large ? 208 : 192;
      const c = border ? 54 : hi ? base + 32 : base - ((y - y0) >> 1) * 3;
      s.set(x, y, c, c + 2, c + 6, 60);
    }
  }

  // Glowing crimson medical cross
  const cx = 32;
  const cy = y0 + (h >> 1);
  const arm = large ? 5 : 3;
  const thick = large ? 2 : 1;
  s.rect(cx - arm, cy - thick, arm * 2 + 1, thick * 2 + 1, 235, 36, 36, 235);
  s.rect(cx - thick, cy - arm, thick * 2 + 1, arm * 2 + 1, 235, 36, 36, 235);
  return s.build();
}

function makeArmorVest(isLE: boolean, heavy: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);
  for (let y = 26; y <= 59; y++) {
    const dy = y - 26;
    const halfW = dy < 8 ? 14 - Math.abs(dy - 4) : 12 - ((dy - 8) >> 2);
    for (let x = 32 - halfW; x <= 32 + halfW; x++) {
      // Neck cutout
      if (dy < 6 && Math.abs(x - 32) < 5 - (dy >> 1)) continue;

      const nx = (x - 32) / Math.max(1, halfW);
      const shade = 0.65 + 0.5 * Math.sqrt(Math.max(0, 1 - nx * nx));
      const plateSeam = dy === 12 || dy === 22 || Math.abs(x - 32) === 6;
      const mult = plateSeam ? 0.55 : shade;

      if (heavy) {
        // Blue/Cyan Mega-Armor
        s.set(x, y, 36 * mult, 118 * mult, 235 * mult, 110);
      } else {
        // Emerald UAC Combat Security Armor
        s.set(x, y, 42 * mult, 175 * mult, 72 * mult, 95);
      }
    }
  }
  // Glowing chest core emblem
  s.circle(32, 39, 2.6, heavy ? 130 : 160, 255, heavy ? 255 : 140, 245);
  return s.build();
}

function makeAmmoPickup(isLE: boolean, kind: 'bullets' | 'shells' | 'cells'): TextureFrame {
  const s = new SpriteBuilder(isLE);
  if (kind === 'bullets') {
    s.rect(19, 42, 26, 18, 72, 82, 54, 45);
    s.rect(20, 43, 24, 3, 98, 110, 74, 55);
    // Brass cartridge stencil icons
    for (let bx = 24; bx <= 39; bx += 3) {
      s.rect(bx, 49, 2, 7, 225, 178, 52, 180);
      s.set(bx, 48, 245, 215, 110, 200);
    }
  } else if (kind === 'shells') {
    s.rect(20, 44, 24, 16, 148, 32, 28, 55);
    s.rect(20, 44, 24, 2, 195, 55, 45, 70);
    for (let sx = 23; sx <= 39; sx += 4) {
      s.rect(sx, 48, 2, 7, 220, 50, 42, 150);
      s.rect(sx, 55, 2, 3, 235, 190, 62, 210);
    }
  } else {
    // Energy cell battery pack
    s.rect(21, 40, 22, 20, 56, 64, 74, 50);
    for (const cx of [25, 31, 37]) {
      s.rect(cx, 43, 3, 14, 55, 235, 245, 245);
      s.rect(cx + 1, 44, 1, 12, 205, 255, 255, 255);
    }
  }
  return s.build();
}

function makeWeaponPickup(
  isLE: boolean,
  kind: 'chainsaw' | 'shotgun' | 'chaingun' | 'plasma' | 'bfg'
): TextureFrame {
  const s = new SpriteBuilder(isLE);
  // Subtle glowing holographic floor pad beacon under unlockable weapons
  for (let x = 14; x <= 50; x++) {
    const glow = 1 - Math.abs(x - 32) / 19;
    s.set(x, 59, 60 * glow, 220 * glow, 140 * glow, 220);
  }

  switch (kind) {
    case 'chainsaw': {
      // Orange/steel motor body + long plasma-toothed blade
      s.rect(10, 43, 18, 12, 205, 118, 26, 90);
      s.rect(13, 39, 10, 4, 58, 62, 68, 50);
      s.rect(28, 46, 26, 6, 115, 124, 136, 90);
      for (let tx = 29; tx <= 53; tx += 3) {
        s.set(tx, 45, 90, 245, 255, 250);
        s.set(tx + 1, 52, 90, 245, 255, 250);
      }
      break;
    }
    case 'shotgun': {
      // Stock, receiver, long barrel + pump forend
      s.rect(8, 47, 12, 6, 112, 68, 38, 65);
      s.rect(20, 44, 12, 6, 78, 84, 92, 80);
      s.rect(32, 44, 24, 3, 118, 126, 136, 95);
      s.rect(33, 47, 14, 3, 128, 78, 42, 80);
      break;
    }
    case 'chaingun': {
      // Heavy drum receiver + multi-barrel cluster
      s.rect(10, 43, 18, 11, 68, 74, 84, 80);
      s.rect(15, 53, 9, 5, 165, 130, 38, 95);
      for (const by of [43, 46, 49, 52]) {
        s.rect(28, by, 26, 2, 132, 140, 152, 110);
      }
      s.rect(46, 42, 3, 13, 82, 88, 98, 90);
      break;
    }
    case 'plasma': {
      // Futuristic UAC bullpup energy chassis + glowing blue coils
      s.rect(10, 43, 38, 10, 82, 90, 104, 85);
      s.rect(48, 45, 8, 6, 120, 132, 148, 95);
      for (let cx = 22; cx <= 42; cx += 5) {
        s.rect(cx, 42, 3, 6, 65, 215, 255, 250);
      }
      break;
    }
    case 'bfg': {
      // Massive dreadnought cannon with glowing green BFG-X core
      s.rect(7, 37, 48, 17, 68, 76, 84, 95);
      s.rect(12, 35, 34, 4, 105, 114, 124, 105);
      s.circle(31, 45, 6, 55, 245, 95, 255);
      s.circle(31, 45, 3, 210, 255, 210, 255);
      s.rect(52, 40, 6, 11, 95, 255, 125, 245);
      break;
    }
  }
  return s.build();
}

function makePlasmaProjectile(isLE: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);
  for (let y = 14; y <= 50; y++) {
    for (let x = 14; x <= 50; x++) {
      const dx = x - 32;
      const dy = y - 32;
      const d = Math.hypot(dx, dy);
      const star = Math.min(Math.abs(dx), Math.abs(dy)) < 2.2 && d < 16;
      if (d <= 6.5) {
        s.set(x, y, 225, 252, 255, 255);
      } else if (d <= 12.5 || star) {
        const k = Math.max(0.2, 1 - d / 16);
        s.set(x, y, 45 * k, 185 * k + 50, 255, 255);
      }
    }
  }
  return s.build();
}

function makeBfgProjectile(isLE: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);
  for (let y = 4; y < 60; y++) {
    for (let x = 4; x < 60; x++) {
      const dx = x - 32;
      const dy = y - 32;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const arc = Math.abs(Math.sin(ang * 6 + d * 0.35)) > 0.88 && d < 26;
      if (d <= 11) {
        s.set(x, y, 225, 255, 225, 255);
      } else if (d <= 20) {
        const k = 1 - (d - 11) / 10;
        s.set(x, y, 50 + k * 120, 255, 75 + k * 110, 255);
      } else if (arc) {
        s.set(x, y, 95, 255, 130, 255);
      }
    }
  }
  return s.build();
}

function makeKeycardPickup(isLE: boolean, color: KeyColor): TextureFrame {
  const s = new SpriteBuilder(isLE);
  const palette =
    color === 'blue'
      ? { r: 45, g: 145, b: 255, hiR: 165, hiG: 225, hiB: 255 }
      : color === 'yellow'
        ? { r: 250, g: 198, b: 32, hiR: 255, hiG: 245, hiB: 155 }
        : { r: 245, g: 45, b: 42, hiR: 255, hiG: 170, hiB: 165 };

  // Radiant floor beacon underneath keycard so it stands out across dark corridors
  for (let x = 16; x <= 48; x++) {
    const glow = 1 - Math.abs(x - 32) / 17;
    s.set(x, 59, palette.r * glow, palette.g * glow, palette.b * glow, 245);
    s.set(x, 58, palette.hiR * glow * 0.6, palette.hiG * glow * 0.6, palette.hiB * glow * 0.6, 210);
  }

  // UAC Security Keycard body (x: 21..42, y: 33..55)
  s.rect(20, 32, 24, 24, 24, 28, 36, 90);
  s.rect(21, 33, 22, 22, palette.r, palette.g, palette.b, 235);
  s.rect(22, 34, 20, 4, palette.hiR, palette.hiG, palette.hiB, 255);

  // Dark magnetic stripe & gold microchip contacts
  s.rect(22, 41, 20, 3, 28, 32, 40, 80);
  s.rect(24, 46, 6, 6, 245, 205, 80, 230);
  s.rect(25, 47, 4, 4, 255, 245, 170, 250);

  // Glowing white clearance bars
  s.rect(33, 47, 7, 2, 245, 250, 255, 255);
  s.rect(33, 51, 5, 2, 245, 250, 255, 255);

  return s.build();
}

/** Persistent glistening dark-crimson blood puddle flush on the floor */
function makeGoreBloodPool(isLE: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);
  for (let y = 50; y <= 62; y++) {
    const ny = (y - 56) / 6.2;
    for (let x = 8; x <= 56; x++) {
      const nx = (x - 32) / 23.5;
      const wobble = Math.sin(x * 0.35 + y * 0.7) * 0.14 + (hash2D(x, y, 610) - 0.5) * 0.16;
      const d = nx * nx + ny * ny + wobble;
      if (d <= 1.0) {
        const core = d < 0.45;
        const spec = y === 54 && (x === 24 || x === 25 || x === 37);
        if (spec) {
          s.set(x, y, 210, 58, 62, 15);
        } else if (core) {
          s.set(x, y, 86, 5, 9, 0);
        } else {
          s.set(x, y, 134, 11, 15, 0);
        }
      }
    }
  }
  return s.build();
}

/** Obliterated organic gore pile (shattered ribs, dark meat chunks & arterial puddle) */
function makeGoreGibPile(isLE: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);
  // Base blood pool
  for (let y = 49; y <= 62; y++) {
    const ny = (y - 56) / 6.5;
    for (let x = 9; x <= 55; x++) {
      const nx = (x - 32) / 23;
      if (nx * nx + ny * ny + (hash2D(x, y, 712) - 0.5) * 0.2 <= 1.0) {
        s.set(x, y, 98, 7, 11);
      }
    }
  }

  // Visceral flesh mounds
  const chunks: readonly [number, number, number][] = [
    [23, 53, 5],
    [32, 51, 6.5],
    [41, 54, 4.8],
    [28, 56, 4.5],
    [37, 56, 4.2]
  ];
  for (const [cx, cy, r] of chunks) {
    s.circle(cx, cy, r, 138, 16, 20);
    s.circle(cx - 1, cy - 1, r * 0.6, 182, 28, 30);
  }

  // Exposed white/ivory rib & bone shards sticking out of gore
  for (const bx of [26, 30, 34, 38]) {
    for (let dy = 0; dy < 6; dy++) {
      s.set(bx + (dy >> 1), 46 + dy, 220 - dy * 12, 205 - dy * 14, 185 - dy * 14);
    }
  }

  return s.build();
}

/** Slumped fallen UAC Marine comrade sitting dead against a bulkhead in a pool of blood */
function makeMarineCorpseSlumped(isLE: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);

  // Dark blood pool spreading beneath boots & hips
  for (let y = 52; y <= 62; y++) {
    const ny = (y - 57.5) / 5.2;
    for (let x = 10; x <= 54; x++) {
      const nx = (x - 32) / 22;
      if (nx * nx + ny * ny <= 1.0) {
        s.set(x, y, nx * nx + ny * ny < 0.5 ? 78 : 122, 6, 10);
      }
    }
  }

  // Outstretched limp legs & UAC armored boots
  s.rect(17, 51, 11, 6, 44, 52, 46); // Left leg
  s.rect(34, 52, 12, 6, 40, 48, 42); // Right leg
  s.rect(13, 54, 6, 6, 28, 30, 34);  // Left boot
  s.rect(44, 55, 6, 6, 28, 30, 34);  // Right boot

  // Torn Olive-Slate UAC Tactical Chest Armor slumped back
  s.rect(22, 34, 18, 18, 56, 70, 58);
  s.rect(24, 35, 14, 14, 68, 84, 70);
  // Ripped bloody chest cavity wound across armor!
  for (let y = 38; y <= 48; y++) {
    for (let x = 26; x <= 36; x++) {
      if (Math.abs(x - 26 - (y - 38)) <= 2 || hash2D(x, y, 901) > 0.55) {
        s.set(x, y, (x + y) & 1 ? 164 : 96, 10, 14);
      }
    }
  }

  // Limp arms hanging to the floor
  s.rect(17, 36, 5, 15, 48, 60, 50);
  s.rect(40, 37, 5, 15, 48, 60, 50);
  s.rect(16, 50, 4, 3, 145, 92, 74); // Bloody glove/hand

  // Tilted UAC Marine Helmet slumped onto chest with shattered dark-crimson visor
  s.circle(30, 29, 6.2, 62, 78, 64);
  s.rect(25, 25, 10, 3, 82, 98, 84);
  // Cracked bloody visor
  s.rect(26, 29, 9, 4, 22, 26, 32);
  s.set(28, 30, 195, 28, 28, 85);
  s.set(29, 31, 165, 18, 22);
  s.set(32, 30, 90, 185, 220, 130); // Faint dying HUD LED

  return s.build();
}

/**
 * Fallen UAC Marine lying in a pool of blood with a CRACKED FLICKERING HELMET VISOR!
 * Frame 0 = visor sparking bright cyan/white; Frame 1 = visor dim/dead.
 */
function makeMarineCorpseFallen(isLE: boolean, flickerOn: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);

  // Wide arterial blood pool
  for (let y = 51; y <= 62; y++) {
    const ny = (y - 57) / 5.6;
    for (let x = 6; x <= 58; x++) {
      const nx = (x - 31) / 25;
      if (nx * nx + ny * ny + (hash2D(x, y, 313) - 0.5) * 0.18 <= 1.0) {
        s.set(x, y, nx * nx + ny * ny < 0.45 ? 82 : 128, 7, 11);
      }
    }
  }

  // Prone Marine torso, legs & boots lying horizontally (x: 11..54, y: 46..58)
  s.rect(34, 49, 15, 7, 46, 56, 48); // Legs
  s.rect(48, 50, 6, 7, 26, 28, 32);  // Combat boots
  s.rect(19, 45, 17, 10, 62, 78, 64); // Armored torso
  s.rect(21, 44, 12, 3, 80, 96, 82);  // Shoulder plate

  // Violent claw wound across torso
  s.rect(24, 47, 8, 6, 148, 12, 16);
  s.rect(26, 49, 5, 4, 92, 6, 10);

  // Desperate outstretched arm
  s.rect(9, 52, 11, 4, 52, 64, 54);
  s.rect(6, 53, 4, 3, 168, 112, 88);

  // Helmet on left side (x: 12..21, y: 43..52)
  s.circle(16, 47, 5.4, 66, 84, 68);
  // Cracked Visor (sparks & illuminates in darkness on flickerOn!)
  if (flickerOn) {
    s.rect(12, 46, 6, 4, 85, 225, 255, 240);
    s.set(14, 47, 255, 255, 255, 255);
    s.set(15, 48, 255, 90, 70, 220);
  } else {
    s.rect(12, 46, 6, 4, 20, 38, 46, 35);
    s.set(14, 47, 155, 22, 24, 45);
  }

  return s.build();
}

/** Dropped bloody Marine helmet + abandoned UAC assault rifle & spent casings */
function makeMarineGearScatter(isLE: boolean): TextureFrame {
  const s = new SpriteBuilder(isLE);

  // Blood splatter underneath gear
  for (let y = 54; y <= 61; y++) {
    for (let x = 14; x <= 50; x++) {
      const d = ((x - 30) / 18) ** 2 + ((y - 58) / 4) ** 2;
      if (d <= 1.0) s.set(x, y, 115, 9, 13);
    }
  }

  // Abandoned UAC Pulse Rifle lying diagonally on floor
  s.rect(24, 53, 24, 4, 44, 48, 56);
  s.rect(20, 54, 6, 5, 30, 32, 38); // Stock
  s.rect(33, 56, 4, 5, 34, 38, 44); // Magazine
  s.rect(47, 54, 6, 2, 78, 84, 92); // Barrel
  s.set(38, 54, 255, 70, 55, 210);  // Red empty-ammo LED on rifle

  // Severed/dropped Marine Helmet next to rifle
  s.circle(21, 51, 5.5, 64, 80, 66);
  s.rect(18, 50, 6, 4, 24, 32, 38);
  s.set(19, 51, 185, 20, 22); // Blood crack across visor
  s.set(20, 52, 185, 20, 22);

  // Spent brass shell casings glinting on deck
  for (const [cx, cy] of [
    [30, 60],
    [36, 59],
    [42, 60],
    [27, 58]
  ]) {
    s.rect(cx, cy, 2, 1, 225, 182, 68, 90);
  }

  return s.build();
}

export class ProceduralSpriteBank {
  private readonly frames: TextureFrame[];

  constructor(isLittleEndian: boolean) {
    this.frames = new Array(TOTAL_SPRITE_COUNT);
    this.frames[SpriteId.BARREL_IDLE_0] = makeBarrelIdle(isLittleEndian, 0);
    this.frames[SpriteId.BARREL_IDLE_1] = makeBarrelIdle(isLittleEndian, 1);
    this.frames[SpriteId.BARREL_EXP_0] = makeBarrelExplosion(isLittleEndian, 0);
    this.frames[SpriteId.BARREL_EXP_1] = makeBarrelExplosion(isLittleEndian, 1);
    this.frames[SpriteId.BARREL_EXP_2] = makeBarrelExplosion(isLittleEndian, 2);
    this.frames[SpriteId.BARREL_EXP_3] = makeBarrelExplosion(isLittleEndian, 3);

    this.frames[SpriteId.MEDKIT_SMALL] = makeMedkit(isLittleEndian, false);
    this.frames[SpriteId.MEDKIT_LARGE] = makeMedkit(isLittleEndian, true);
    this.frames[SpriteId.ARMOR_LIGHT] = makeArmorVest(isLittleEndian, false);
    this.frames[SpriteId.ARMOR_HEAVY] = makeArmorVest(isLittleEndian, true);

    this.frames[SpriteId.AMMO_BULLETS] = makeAmmoPickup(isLittleEndian, 'bullets');
    this.frames[SpriteId.AMMO_SHELLS] = makeAmmoPickup(isLittleEndian, 'shells');
    this.frames[SpriteId.AMMO_CELLS] = makeAmmoPickup(isLittleEndian, 'cells');

    this.frames[SpriteId.WPN_CHAINSAW] = makeWeaponPickup(isLittleEndian, 'chainsaw');
    this.frames[SpriteId.WPN_SHOTGUN] = makeWeaponPickup(isLittleEndian, 'shotgun');
    this.frames[SpriteId.WPN_CHAINGUN] = makeWeaponPickup(isLittleEndian, 'chaingun');
    this.frames[SpriteId.WPN_PLASMA] = makeWeaponPickup(isLittleEndian, 'plasma');
    this.frames[SpriteId.WPN_BFG] = makeWeaponPickup(isLittleEndian, 'bfg');

    this.frames[SpriteId.PROJ_PLASMA] = makePlasmaProjectile(isLittleEndian);
    this.frames[SpriteId.PROJ_BFG] = makeBfgProjectile(isLittleEndian);

    // Enemy & Boss 2.5D projectiles
    const enemyProjs = generateEnemyProjectileSprites(isLittleEndian);
    this.frames[SpriteId.PROJ_IMP_FIREBALL] = enemyProjs.impFireball;
    this.frames[SpriteId.PROJ_SPECTRE_ORB] = enemyProjs.spectreOrb;
    this.frames[SpriteId.PROJ_HELL_BOLT] = enemyProjs.hellBolt;
    this.frames[SpriteId.PROJ_BOSS_ORB] = enemyProjs.bossOrb;

    // Security Keycards (Blue, Yellow, Red)
    this.frames[SpriteId.KEY_BLUE] = makeKeycardPickup(isLittleEndian, 'blue');
    this.frames[SpriteId.KEY_YELLOW] = makeKeycardPickup(isLittleEndian, 'yellow');
    this.frames[SpriteId.KEY_RED] = makeKeycardPickup(isLittleEndian, 'red');

    // 6 Enemy Archetypes (including Overlord Malakor) x 9 animation frames
    const enemyFrames = generateAllEnemySprites(isLittleEndian);
    for (let i = 0; i < enemyFrames.length; i++) {
      this.frames[SpriteId.ENEMY_SPRITE_BASE + i] = enemyFrames[i];
    }

    // Horror Overhaul: Fallen Marine comrades, flickering visors, scattered gear, blood pools & gibs
    this.frames[SpriteId.MARINE_CORPSE_SLUMPED] = makeMarineCorpseSlumped(isLittleEndian);
    this.frames[SpriteId.MARINE_CORPSE_FALLEN_0] = makeMarineCorpseFallen(isLittleEndian, true);
    this.frames[SpriteId.MARINE_CORPSE_FALLEN_1] = makeMarineCorpseFallen(isLittleEndian, false);
    this.frames[SpriteId.MARINE_GEAR_SCATTER] = makeMarineGearScatter(isLittleEndian);
    this.frames[SpriteId.GORE_BLOOD_POOL] = makeGoreBloodPool(isLittleEndian);
    this.frames[SpriteId.GORE_GIB_PILE] = makeGoreGibPile(isLittleEndian);
  }

  getFrame(id: SpriteId): TextureFrame {
    return this.frames[id];
  }
}
