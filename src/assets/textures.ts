import {
  LIGHT_LEVELS,
  MAX_TEXTURE_ID,
  ProceduralTexture,
  SkyboxTexture,
  TEX_SIZE,
  TextureBank,
  TextureFrame,
  TextureId
} from '../types';

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5
];

const FOG_COLOR = { r: 4, g: 3, b: 6 };

function detectLittleEndian(): boolean {
  const buf = new ArrayBuffer(4);
  const u8 = new Uint8Array(buf);
  const u32 = new Uint32Array(buf);
  u8[0] = 0x11;
  u8[1] = 0x22;
  u8[2] = 0x33;
  u8[3] = 0x44;
  return u32[0] === 0x44332211;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/** Quantize & apply subtle ordered pixel-art Bayer dithering for authentic 1993 VGA grit */
function ditherChannel(val: number, x: number, y: number, strength = 6): number {
  const bayer = (BAYER_4X4[((y & 3) << 2) + (x & 3)] / 15 - 0.5) * strength;
  // Quantize slightly to 6-bit steps for crisp retro palette feel
  const q = Math.round((val + bayer) / 4) * 4;
  return clampByte(q);
}

/** Deterministic integer hash for seamless procedural noise */
function hash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Seamless tileable bilinear value noise over [0, TEX_SIZE) */
function tileNoise(x: number, y: number, scale: number, seed: number): number {
  const period = Math.max(1, Math.round(TEX_SIZE / scale));
  const gx = (x / TEX_SIZE) * period;
  const gy = (y / TEX_SIZE) * period;

  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;

  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

/** Seamless 3-octave fractal Brownian motion */
function tileFbm(x: number, y: number, baseScale: number, seed: number): number {
  const n1 = tileNoise(x, y, baseScale, seed);
  const n2 = tileNoise(x, y, baseScale * 0.5, seed + 31);
  const n3 = tileNoise(x, y, baseScale * 0.25, seed + 79);
  return n1 * 0.55 + n2 * 0.3 + n3 * 0.15;
}

/** Seamless Voronoi cellular F1 and F2-F1 edge distance for cracks, rock & magma crust */
function tileVoronoi(
  x: number,
  y: number,
  cells: number,
  seed: number,
  phase = 0
): { f1: number; edge: number; cellId: number } {
  const gx = (x / TEX_SIZE) * cells;
  const gy = (y / TEX_SIZE) * cells;
  const cx = Math.floor(gx);
  const cy = Math.floor(gy);

  let d1 = 999;
  let d2 = 999;
  let bestId = 0;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const wx = (((cx + dx) % cells) + cells) % cells;
      const wy = (((cy + dy) % cells) + cells) % cells;
      const jx = hash2D(wx, wy, seed);
      const jy = hash2D(wx, wy, seed + 101);
      const ang = hash2D(wx, wy, seed + 211) * Math.PI * 2 + phase;
      const px = cx + dx + 0.5 + (jx - 0.5) * 0.65 + Math.cos(ang) * 0.12;
      const py = cy + dy + 0.5 + (jy - 0.5) * 0.65 + Math.sin(ang) * 0.12;

      const dist = Math.hypot(gx - px, gy - py);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestId = hash2D(wx, wy, seed + 307);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }

  return { f1: d1, edge: d2 - d1, cellId: bestId };
}

class PixelPainter {
  readonly raw = new Uint32Array(TEX_SIZE * TEX_SIZE);
  readonly rgb = new Uint8Array(TEX_SIZE * TEX_SIZE * 3);
  readonly alpha = new Uint8Array(TEX_SIZE * TEX_SIZE);
  readonly emissive = new Uint8Array(TEX_SIZE * TEX_SIZE);
  private readonly isLE: boolean;

  constructor(isLE: boolean) {
    this.isLE = isLE;
  }

  setPixel(x: number, y: number, r: number, g: number, b: number, emit = 0, dither = 6): void {
    if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
    const idx = (y << 6) + x;
    const dr = dither > 0 ? ditherChannel(r, x, y, dither) : clampByte(r);
    const dg = dither > 0 ? ditherChannel(g, x, y, dither) : clampByte(g);
    const db = dither > 0 ? ditherChannel(b, x, y, dither) : clampByte(b);

    const c3 = idx * 3;
    this.rgb[c3] = dr;
    this.rgb[c3 + 1] = dg;
    this.rgb[c3 + 2] = db;
    this.alpha[idx] = 255;
    this.emissive[idx] = clampByte(emit);
    this.raw[idx] = this.pack(dr, dg, db, 255);
  }

  setTransparent(x: number, y: number): void {
    if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
    const idx = (y << 6) + x;
    this.alpha[idx] = 0;
    this.emissive[idx] = 0;
    this.raw[idx] = 0;
  }

  drawRivet(cx: number, cy: number): void {
    this.setPixel(cx, cy, 155, 162, 170, 0, 0);
    this.setPixel(cx + 1, cy, 85, 90, 96, 0, 0);
    this.setPixel(cx, cy + 1, 75, 80, 86, 0, 0);
    this.setPixel(cx + 1, cy + 1, 38, 42, 48, 0, 0);
  }

  private pack(r: number, g: number, b: number, a: number): number {
    if (a === 0) return 0;
    return this.isLE
      ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  }

  buildFrame(): TextureFrame {
    const shaded: Uint32Array[] = new Array(LIGHT_LEVELS);
    for (let lvl = 0; lvl < LIGHT_LEVELS; lvl++) {
      const table = new Uint32Array(TEX_SIZE * TEX_SIZE);
      // Oppressive sci-fi horror shadow curve (DOOM 3 / Dead Space contrast; emissive cuts through fog)
      const norm = lvl / (LIGHT_LEVELS - 1);
      const lightFactor = 0.038 + 0.962 * Math.pow(norm, 1.44);
      const fogBlend = Math.pow(1 - norm, 1.62) * 0.91;

      for (let i = 0; i < TEX_SIZE * TEX_SIZE; i++) {
        if (this.alpha[i] === 0) {
          table[i] = 0;
          continue;
        }
        const c3 = i * 3;
        const r = this.rgb[c3];
        const g = this.rgb[c3 + 1];
        const b = this.rgb[c3 + 2];
        const emit = this.emissive[i] / 255;

        // Emissive texels resist darkening and distance fog
        const effLight = lightFactor + (1 - lightFactor) * emit;
        const effFog = fogBlend * (1 - emit * 0.88);

        const sr = clampByte(r * effLight * (1 - effFog) + FOG_COLOR.r * effFog);
        const sg = clampByte(g * effLight * (1 - effFog) + FOG_COLOR.g * effFog);
        const sb = clampByte(b * effLight * (1 - effFog) + FOG_COLOR.b * effFog);

        table[i] = this.pack(sr, sg, sb, 255);
      }
      shaded[lvl] = table;
    }

    return {
      raw: this.raw,
      emissive: this.emissive,
      shaded
    };
  }
}

/** 1. TECH_WALL: UAC Industrial Steel Bulkhead Panels */
function generateTechWall(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const grain = tileFbm(x, y, 8, 11) * 26 - 13;
      const rust = Math.max(0, tileFbm(x, y, 16, 47) - 0.58) * 95;

      let r = 84 + grain + rust * 0.65;
      let g = 90 + grain + rust * 0.25;
      let b = 98 + grain - rust * 0.15;

      // Top & bottom trim molding
      if (y < 5 || y >= 56) {
        r *= 0.68;
        g *= 0.68;
        b *= 0.72;
      }

      // Caution hazard stripe band near base (y: 56..61)
      if (y >= 57 && y <= 61) {
        const stripe = ((x + y) >> 2) & 1;
        if (stripe === 0) {
          r = 190 + grain * 0.5;
          g = 148 + grain * 0.5;
          b = 28;
        } else {
          r = 32;
          g = 30;
          b = 34;
        }
      }

      // Recessed center vertical & horizontal panel seams (2x2 panels)
      const seamX = x === 0 || x === 32;
      const hiX = x === 1 || x === 33;
      const shX = x === 31 || x === 63;
      const seamY = y === 5 || y === 32 || y === 55;
      const hiY = y === 6 || y === 33;
      const shY = y === 31 || y === 54;

      if (seamX || seamY) {
        r *= 0.38;
        g *= 0.38;
        b *= 0.42;
      } else if (hiX || hiY) {
        r += 28;
        g += 30;
        b += 32;
      } else if (shX || shY) {
        r *= 0.66;
        g *= 0.66;
        b *= 0.7;
      }

      // Subtle vertical structural ribs inside lower panel
      if (y >= 35 && y <= 52 && (x % 8 >= 3 && x % 8 <= 4) && x > 3 && x < 60 && Math.abs(x - 32) > 2) {
        const ribShade = x % 8 === 3 ? 1.18 : 0.72;
        r *= ribShade;
        g *= ribShade;
        b *= ribShade;
      }

      p.setPixel(x, y, r, g, b);
    }
  }

  // Corner rivets on upper & lower plates
  for (const px of [3, 28, 35, 60]) {
    for (const py of [8, 28, 36, 51]) {
      p.drawRivet(px, py);
    }
  }
  return p.buildFrame();
}

/** 2. TECH_PIPES: Recessed Technical Bay with Pressurized Copper & Steel Pipes */
function generateTechPipes(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const grain = tileFbm(x, y, 8, 92) * 20 - 10;
      const inAlcove = x >= 6 && x <= 57 && y >= 6 && y <= 57;

      if (!inAlcove) {
        // Outer steel frame
        let s = 92 + grain;
        if (x === 5 || y === 5) s *= 0.5;
        if (x === 58 || y === 58) s += 26;
        p.setPixel(x, y, s * 0.95, s, s * 1.06);
        continue;
      }

      // Dark recessed cable backing
      let r = 26 + grain * 0.5;
      let g = 28 + grain * 0.5;
      let b = 34 + grain * 0.5;
      if ((y & 3) === 0) {
        r *= 0.7;
        g *= 0.7;
        b *= 0.7;
      }

      // Horizontal steel pipe across y = 26..33
      if (y >= 26 && y <= 33) {
        const ny = (y - 29.5) / 4.0;
        const cyl = Math.sqrt(Math.max(0, 1 - ny * ny));
        const spec = Math.pow(Math.max(0, 1 - Math.abs(ny + 0.35)), 4) * 70;
        r = 55 + cyl * 75 + spec + grain * 0.4;
        g = 62 + cyl * 82 + spec + grain * 0.4;
        b = 70 + cyl * 88 + spec + grain * 0.4;
      }

      // Twin vertical copper/bronze pipes at x = 14..22 and x = 40..48
      const inPipe1 = x >= 14 && x <= 22;
      const inPipe2 = x >= 40 && x <= 48;
      if (inPipe1 || inPipe2) {
        const cx = inPipe1 ? 18 : 44;
        const nx = (x - cx) / 4.5;
        const cyl = Math.sqrt(Math.max(0, 1 - nx * nx));
        const spec = Math.pow(Math.max(0, 1 - Math.abs(nx + 0.3)), 4) * 85;
        const ring = y % 16 === 8 || y % 16 === 9 ? 0.72 : 1.0;

        if (inPipe1) {
          // Oxidized copper pipe
          r = (65 + cyl * 115 + spec) * ring;
          g = (44 + cyl * 76 + spec * 0.8) * ring;
          b = (30 + cyl * 45 + spec * 0.5) * ring;
        } else {
          // Olive industrial coolant pipe
          r = (48 + cyl * 70 + spec * 0.7) * ring;
          g = (58 + cyl * 86 + spec * 0.8) * ring;
          b = (46 + cyl * 64 + spec * 0.7) * ring;
        }
      }

      p.setPixel(x, y, r, g, b);
    }
  }

  // Glowing pressure indicator LED on valve box (center)
  for (let vy = 12; vy <= 20; vy++) {
    for (let vx = 27; vx <= 35; vx++) {
      const border = vx === 27 || vx === 35 || vy === 12 || vy === 20;
      p.setPixel(vx, vy, border ? 45 : 75, border ? 48 : 80, border ? 52 : 85, 0, 2);
    }
  }
  p.setPixel(31, 16, 255, 70, 35, 230, 0);
  p.setPixel(32, 16, 255, 120, 50, 230, 0);

  return p.buildFrame();
}

/** 3. HELL_BRICK: Blood-Stained Infernal Masonry with Smoldering Ember Cracks */
function generateHellBrick(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  const brickH = 8;
  const brickW = 16;

  for (let y = 0; y < 64; y++) {
    const row = (y / brickH) | 0;
    const offset = (row & 1) * (brickW >> 1);
    const ly = y % brickH;

    for (let x = 0; x < 64; x++) {
      const sx = (x + offset) & 63;
      const col = (sx / brickW) | 0;
      const lx = sx % brickW;

      const brickSeed = hash2D(col, row, 666);
      const grit = tileFbm(x, y, 6, 133) * 32 - 16;
      const crackNoise = tileVoronoi(x, y, 4, 999).edge;

      const isMortar = ly === 0 || lx === 0;
      let emit = 0;
      let r: number;
      let g: number;
      let b: number;

      if (isMortar) {
        // Deep soot mortar with occasional glowing hellfire vein
        if (crackNoise < 0.075) {
          r = 245;
          g = 95 + (0.075 - crackNoise) * 1400;
          b = 20;
          emit = 210;
        } else {
          r = 26 + grit * 0.3;
          g = 14 + grit * 0.2;
          b = 16 + grit * 0.2;
        }
      } else {
        // Crimson-charcoal weathered brick
        const shade = 0.78 + brickSeed * 0.42;
        r = (108 + grit) * shade;
        g = (32 + grit * 0.45) * shade;
        b = (30 + grit * 0.4) * shade;

        // Top-left bevel highlight & bottom-right bevel shadow
        if (ly === 1 || lx === 1) {
          r += 24;
          g += 10;
          b += 10;
        } else if (ly === brickH - 1 || lx === brickW - 1) {
          r *= 0.62;
          g *= 0.58;
          b *= 0.6;
        }

        // Dark blood/soot stain streaks
        const stain = tileFbm(x, y * 0.5, 12, 313);
        if (stain > 0.62) {
          r *= 0.55;
          g *= 0.35;
          b *= 0.38;
        }
      }

      p.setPixel(x, y, r, g, b, emit);
    }
  }
  return p.buildFrame();
}

/** 4. VOLCANIC_ROCK: Fractured Basalt & Obsidian Crags with Ember Fissures */
function generateVolcanicRock(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const v1 = tileVoronoi(x, y, 5, 404);
      const v2 = tileVoronoi(x, y, 10, 808);
      const detail = tileFbm(x, y, 4, 515);

      const ridge = Math.min(1, v1.edge * 2.4) * 0.7 + Math.min(1, v2.edge * 2.0) * 0.3;
      const facet = 0.75 + v1.cellId * 0.45;

      let emit = 0;
      let r: number;
      let g: number;
      let b: number;

      // Deep volcanic fissure with faint glowing magma near lower half
      if (v1.edge < 0.045 && y > 34 && detail > 0.45) {
        const heat = 1 - v1.edge / 0.045;
        r = 175 + heat * 80;
        g = 48 + heat * 75;
        b = 14;
        emit = (130 + heat * 115) | 0;
      } else {
        const base = (36 + ridge * 58 + (detail - 0.5) * 28) * facet;
        r = base * 1.08;
        g = base * 0.92;
        b = base * 0.94;
      }

      p.setPixel(x, y, r, g, b, emit);
    }
  }
  return p.buildFrame();
}

/** 5. ARMORED_DOOR: UAC Hydraulic Blast Door with Hazard Chevrons & Status LEDs */
type Rgb = { r: number; g: number; b: number };

function generateArmoredDoor(isLE: boolean, accent?: Rgb): TextureFrame {
  const p = new PixelPainter(isLE);
  const stripeCol: Rgb = accent ?? { r: 205, g: 158, b: 24 };
  const lockCol: Rgb = accent ?? { r: 45, g: 240, b: 110 };
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const grain = tileFbm(x, y, 8, 701) * 18 - 9;
      let r = 74 + grain;
      let g = 80 + grain;
      let b = 86 + grain;
      let emit = 0;

      // Top and bottom hazard chevron bands
      if ((y >= 3 && y <= 8) || (y >= 55 && y <= 60)) {
        const dir = x < 32 ? x + y : 63 - x + y;
        const yellow = ((dir >> 2) & 1) === 0;
        r = yellow ? stripeCol.r : 26;
        g = yellow ? stripeCol.g : 26;
        b = yellow ? stripeCol.b : 30;
        if (yellow && accent) emit = 150;
      } else if (y < 3 || y > 60 || x < 3 || x > 60) {
        // Heavy dark outer seal
        r = 38;
        g = 41;
        b = 46;
      } else {
        // Interlocking center hydraulic seam around x = 31..32
        if (x === 31 || x === 32) {
          r = 20;
          g = 22;
          b = 26;
        } else if (x === 30 || x === 33) {
          r += 26;
          g += 28;
          b += 30;
        }

        // Diagonal armor ribs
        if (y >= 14 && y <= 49 && x >= 7 && x <= 56 && Math.abs(x - 31.5) > 5) {
          const panel = ((y - 14) / 12) | 0;
          const ly = (y - 14) % 12;
          if (ly === 0) {
            r *= 0.45;
            g *= 0.45;
            b *= 0.48;
          } else if (ly === 1) {
            r += 22;
            g += 22;
            b += 24;
          } else if (panel === 1) {
            r *= 0.86;
            g *= 0.88;
            b *= 0.9;
          }
        }
      }

      // Central armored lock housing (x: 26..37, y: 25..38)
      if (x >= 26 && x <= 37 && y >= 25 && y <= 38) {
        const border = x === 26 || x === 37 || y === 25 || y === 38;
        r = border ? 32 : 54;
        g = border ? 35 : 58;
        b = border ? 40 : 64;

        // Glowing UAC lock indicator (green for standard doors, keycard color for locked doors)
        const lockBig = accent !== undefined;
        if (
          x >= (lockBig ? 28 : 29) &&
          x <= (lockBig ? 35 : 34) &&
          y >= (lockBig ? 28 : 30) &&
          y <= (lockBig ? 35 : 33)
        ) {
          r = lockCol.r;
          g = lockCol.g;
          b = lockCol.b;
          emit = 245;
        }
      }

      // Keycard doors: glowing vertical color strips on both door leaves
      if (accent && (x === 6 || x === 7 || x === 56 || x === 57) && y >= 12 && y <= 51) {
        r = accent.r;
        g = accent.g;
        b = accent.b;
        emit = 225;
      }

      p.setPixel(x, y, r, g, b, emit);
    }
  }
  return p.buildFrame();
}

/** 6. DOOR_FRAME: Hydraulic Blast Door Track / Jamb */
function generateDoorFrame(isLE: boolean, accent?: Rgb): TextureFrame {
  const p = new PixelPainter(isLE);
  const trim: Rgb = accent ?? { r: 185, g: 140, b: 24 };
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const grain = tileFbm(x, y, 8, 733) * 14 - 7;
      let r = 64 + grain;
      let g = 68 + grain;
      let b = 74 + grain;
      let emit = 0;

      // Center recessed guide rail (x: 24..39)
      if (x >= 24 && x <= 39) {
        if (accent) {
          // Keycard jamb: bright emissive color-coded light column (clear lock indicator)
          const band = (y & 7) === 0;
          const edge = x === 24 || x === 39;
          r = band || edge ? accent.r * 0.35 : accent.r;
          g = band || edge ? accent.g * 0.35 : accent.g;
          b = band || edge ? accent.b * 0.35 : accent.b;
          emit = band || edge ? 60 : 235;
        } else {
          const dark = (y & 3) < 2 ? 0.45 : 0.65;
          r *= dark;
          g *= dark;
          b *= dark;
        }
      } else if ((x >= 18 && x <= 22) || (accent && x >= 41 && x <= 45)) {
        // Caution trim along door track
        const stripe = ((y >> 2) & 1) === 0;
        r = stripe ? trim.r : 30;
        g = stripe ? trim.g : 30;
        b = stripe ? trim.b : 34;
        if (stripe && accent) emit = 120;
      }

      p.setPixel(x, y, r, g, b, emit);
    }
  }
  return p.buildFrame();
}

/** 21. LAB_WALL: Dark sterile plasma-lab panels with teal strip lights & specimen tanks */
function generateLabWall(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const grain = tileFbm(x, y, 8, 2101) * 14 - 7;
      let r = 38 + grain;
      let g = 46 + grain;
      let b = 56 + grain;
      let emit = 0;

      if (x === 0 || x === 32 || y === 0 || y === 42) {
        r *= 0.45;
        g *= 0.45;
        b *= 0.5;
      } else if (x === 1 || x === 33 || y === 1 || y === 43) {
        r += 16;
        g += 18;
        b += 22;
      }

      // Teal fluorescent strip light
      if (y >= 8 && y <= 10 && x >= 3 && x <= 60 && Math.abs(x - 32) > 1) {
        const core = y === 9;
        r = core ? 160 : 40;
        g = core ? 255 : 190;
        b = core ? 240 : 180;
        emit = core ? 255 : 190;
      }

      // Twin specimen tanks with glowing bio-fluid
      const inWin = ((x >= 7 && x <= 24) || (x >= 39 && x <= 56)) && y >= 15 && y <= 37;
      if (inWin) {
        const border = x === 7 || x === 24 || x === 39 || x === 56 || y === 15 || y === 37;
        if (border) {
          r = 24;
          g = 28;
          b = 34;
          emit = 0;
        } else {
          const fluid = tileFbm(x, (y * 2) & 63, 8, 2111);
          r = 14 + fluid * 24;
          g = 64 + fluid * 80;
          b = 52 + fluid * 44;
          emit = 110 + fluid * 70;
          if (hash2D(x, y, 2121) > 0.962) {
            r = 175;
            g = 255;
            b = 205;
            emit = 255;
          }
        }
      }

      // Lower ventilation grille
      if (y >= 47 && y <= 58 && x >= 5 && x <= 58 && (y & 1) === 0) {
        r *= 0.4;
        g *= 0.42;
        b *= 0.46;
      }

      p.setPixel(x, y, r, g, b, emit);
    }
  }
  for (const rx of [3, 29, 36, 60]) {
    p.drawRivet(rx, 3);
    p.drawRivet(rx, 39);
  }
  return p.buildFrame();
}

/** 22. OBSIDIAN: Glassy black-violet throne masonry with crimson breach veins */
function generateObsidian(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    const row = (y / 16) | 0;
    const offset = (row & 1) * 16;
    for (let x = 0; x < 64; x++) {
      const sx = (x + offset) & 63;
      const lx = sx % 32;
      const ly = y % 16;
      const v = tileVoronoi(x, y, 5, 2201);
      const gloss = tileFbm(x, y, 8, 2211);

      let r = 24 + gloss * 20;
      let g = 15 + gloss * 10;
      let b = 32 + gloss * 28;
      let emit = 0;

      if (v.f1 < 0.2) {
        r += 14;
        g += 8;
        b += 24;
      }

      const mortar = lx === 0 || ly === 0;
      if (mortar) {
        r = 8;
        g = 5;
        b = 10;
      } else if (lx === 1 || ly === 1) {
        r += 22;
        g += 14;
        b += 32;
      }

      if (!mortar && v.edge < 0.05) {
        const h = 1 - v.edge / 0.05;
        r = 150 + h * 105;
        g = 18 + h * 40;
        b = 30 + h * 22;
        emit = (140 + h * 115) | 0;
      }

      p.setPixel(x, y, r, g, b, emit);
    }
  }
  return p.buildFrame();
}

/** 23. PORTAL_WALL: 8-frame animated swirling dimensional breach vortex */
function generatePortalFrames(isLE: boolean, frameCount = 8): TextureFrame[] {
  const frames: TextureFrame[] = [];
  for (let f = 0; f < frameCount; f++) {
    const phase = (f / frameCount) * Math.PI * 2;
    const p = new PixelPainter(isLE);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        if (x < 4 || x > 59 || y < 4 || y > 59) {
          const gr = tileFbm(x, y, 8, 2301);
          const edge = x === 4 || x === 59 || y === 4 || y === 59;
          p.setPixel(x, y, 30 + gr * 22, 18 + gr * 10, 38 + gr * 22, edge ? 120 : 0, 3);
          continue;
        }
        const dx = x - 31.5;
        const dy = y - 31.5;
        const rad = Math.hypot(dx, dy) / 28;
        const ang = Math.atan2(dy, dx);
        const swirl = Math.sin(ang * 3 + rad * 10 - phase);
        const t = 0.5 + 0.5 * swirl;
        const core = Math.max(0, 1 - rad * 1.7);

        let r = 95 + t * 140 + core * 60;
        let g = 8 + t * 26 + core * 170;
        let b = 70 + t * 100 + core * 140;
        if (hash2D(x, y, 2311 + f * 7) > 0.986) {
          r = 255;
          g = 235;
          b = 255;
        }
        p.setPixel(x, y, r, g, b, 255, 4);
      }
    }
    frames.push(p.buildFrame());
  }
  return frames;
}

/** 24/25. EXIT_SWITCH: Sector transit lever panel (OFF = red lamp / lever up, ON = green / lever down) */
function generateExitSwitch(isLE: boolean, on: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const grain = tileFbm(x, y, 8, 2401) * 14 - 7;
      let r = 62 + grain;
      let g = 66 + grain;
      let b = 72 + grain;
      if (x < 5 || x > 58) {
        const stripe = ((x + y) >> 2) & 1;
        r = stripe ? 28 : 205;
        g = stripe ? 28 : 158;
        b = stripe ? 30 : 24;
      }
      p.setPixel(x, y, r, g, b);
    }
  }

  // Housing box
  for (let y = 10; y <= 54; y++) {
    for (let x = 16; x <= 47; x++) {
      const border = x === 16 || x === 47 || y === 10 || y === 54;
      p.setPixel(x, y, border ? 22 : 34, border ? 24 : 36, border ? 28 : 42, 0, 2);
    }
  }

  // Status lamp
  const lamp: Rgb = on ? { r: 70, g: 255, b: 120 } : { r: 255, g: 50, b: 40 };
  for (let y = 13; y <= 20; y++) {
    for (let x = 26; x <= 37; x++) {
      const core = y >= 15 && y <= 18 && x >= 28 && x <= 35;
      p.setPixel(x, y, core ? 255 : lamp.r, core ? 255 : lamp.g, core ? 255 : lamp.b, 255, 0);
    }
  }
  for (let x = 26; x <= 37; x++) {
    p.setPixel(x, 15, lamp.r, lamp.g, lamp.b, 255, 0);
  }

  // Lever slot
  for (let y = 24; y <= 49; y++) {
    for (let x = 30; x <= 33; x++) {
      p.setPixel(x, y, 8, 9, 12, 0, 0);
    }
  }

  // Lever handle + knob
  const knobY = on ? 44 : 25;
  for (let y = knobY - 1; y <= knobY + 6; y++) {
    for (let x = 25; x <= 38; x++) {
      const shade = y === knobY - 1 ? 1.25 : y === knobY + 6 ? 0.6 : 1;
      p.setPixel(x, y, 200 * shade, 40 * shade, 34 * shade, 40, 0);
    }
  }

  // Glowing transit label stripes
  for (let x = 20; x <= 43; x++) {
    if ((x & 3) !== 0) {
      p.setPixel(x, 51, lamp.r * 0.8, lamp.g * 0.8, lamp.b * 0.8, 200, 0);
    }
  }
  return p.buildFrame();
}

/**
 * Derives a secret sliding-wall variant from a base wall texture with SUBTLE hints:
 * a faint misaligned hairline seam and a tiny scratched glyph near the lower corner.
 */
function deriveSecretVariant(base: TextureFrame, isLE: boolean, glyph: Rgb): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const idx = (y << 6) + x;
      const v = base.raw[idx];
      if (v === 0) {
        p.setTransparent(x, y);
        continue;
      }
      const r = isLE ? v & 255 : v >>> 24;
      const g = isLE ? (v >>> 8) & 255 : (v >>> 16) & 255;
      const b = isLE ? (v >>> 16) & 255 : (v >>> 8) & 255;
      p.setPixel(x, y, r, g, b, base.emissive[idx], 0);
    }
  }

  const darken = (x: number, y: number, k: number): void => {
    const c3 = ((y << 6) + x) * 3;
    p.setPixel(x, y, p.rgb[c3] * k, p.rgb[c3 + 1] * k, p.rgb[c3 + 2] * k, p.emissive[(y << 6) + x], 0);
  };

  // Hint 1: faint hairline seam rectangle, offset 1px (panel doesn't sit flush)
  for (let i = 7; i <= 57; i++) {
    darken(i, 7, 0.72);
    darken(i, 57, 0.72);
    darken(7, i, 0.72);
    darken(57, i, 0.72);
  }

  // Hint 2: tiny scratched glyph (three tally marks) near lower-right corner
  for (let k = 0; k < 3; k++) {
    for (let j = 0; j < 5; j++) {
      const gx = 49 + k * 2;
      const gy = 49 + j;
      const c3 = ((gy << 6) + gx) * 3;
      p.setPixel(
        gx,
        gy,
        p.rgb[c3] * 0.55 + glyph.r * 0.45,
        p.rgb[c3 + 1] * 0.55 + glyph.g * 0.45,
        p.rgb[c3 + 2] * 0.55 + glyph.b * 0.45,
        55,
        0
      );
    }
  }
  return p.buildFrame();
}

/** 7. TERMINAL_WALL: UAC Computer Console with Glowing CRT Screens */
function generateTerminalWall(isLE: boolean): TextureFrame {
  // Start from industrial metal base
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const grain = tileFbm(x, y, 8, 222) * 16 - 8;
      let r = 72 + grain;
      let g = 78 + grain;
      let b = 86 + grain;
      let emit = 0;

      // Console bezel frame (x: 4..59, y: 7..56)
      if (x >= 4 && x <= 59 && y >= 7 && y <= 56) {
        r = 44 + grain * 0.5;
        g = 48 + grain * 0.5;
        b = 54 + grain * 0.5;
      }

      // Main Phosphor-Green CRT Screen (x: 7..37, y: 10..36)
      if (x >= 7 && x <= 37 && y >= 10 && y <= 36) {
        const bezel = x === 7 || x === 37 || y === 10 || y === 36;
        if (bezel) {
          r = 20;
          g = 24;
          b = 26;
        } else {
          const scanline = (y & 1) === 0 ? 1.0 : 0.72;
          // Radar grid & sine telemetry wave
          const grid = (x - 8) % 6 === 0 || (y - 11) % 6 === 0;
          const waveY = Math.round(23 + Math.sin((x - 8) * 0.36) * 6 + Math.cos((x - 8) * 0.15) * 2);
          const isWave = Math.abs(y - waveY) <= 1;

          if (isWave) {
            r = 120 * scanline;
            g = 255 * scanline;
            b = 150 * scanline;
            emit = 255;
          } else if (grid) {
            r = 24 * scanline;
            g = 135 * scanline;
            b = 65 * scanline;
            emit = 190;
          } else {
            r = 10 * scanline;
            g = 72 * scanline;
            b = 34 * scanline;
            emit = 150;
          }
        }
      }

      // Secondary Amber Diagnostic CRT (x: 40..56, y: 10..36)
      if (x >= 40 && x <= 56 && y >= 10 && y <= 36) {
        const bezel = x === 40 || x === 56 || y === 10 || y === 36;
        if (bezel) {
          r = 22;
          g = 20;
          b = 18;
        } else {
          const scanline = (y & 1) === 0 ? 1.0 : 0.74;
          const rowIdx = ((y - 12) / 4) | 0;
          const barLen = 4 + ((rowIdx * 7 + 3) % 10);
          const inTextBar = (y - 12) % 4 < 2 && x - 42 >= 0 && x - 42 < barLen;

          if (inTextBar) {
            r = 255 * scanline;
            g = 176 * scanline;
            b = 42 * scanline;
            emit = 245;
          } else {
            r = 68 * scanline;
            g = 38 * scanline;
            b = 10 * scanline;
            emit = 135;
          }
        }
      }

      // Lower keypad / control deck (y: 40..53)
      if (x >= 7 && x <= 56 && y >= 40 && y <= 53) {
        if (y === 40 || y === 53 || x === 7 || x === 56) {
          r = 26;
          g = 28;
          b = 32;
        } else if ((x % 5 >= 1 && x % 5 <= 3) && (y === 43 || y === 44 || y === 48 || y === 49)) {
          // Physical console switches & glowing indicator LEDs
          if (y <= 44 && x === 12) {
            r = 250;
            g = 48;
            b = 40;
            emit = 235;
          } else if (y <= 44 && x === 17) {
            r = 55;
            g = 240;
            b = 95;
            emit = 235;
          } else {
            r = 110;
            g = 115;
            b = 122;
          }
        }
      }

      p.setPixel(x, y, r, g, b, emit);
    }
  }
  return p.buildFrame();
}

/** 8. GRATE_WALL: Rusted Industrial Steel Bars & Mesh (See-Through Transparent!) */
function generateGrateWall(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const outerFrame = x < 4 || x >= 60 || y < 5 || y >= 59;
      const crossBrace = y >= 30 && y <= 33;
      const verticalBar = (x % 8 >= 3 && x % 8 <= 4);
      const thinWire = (y % 12 === 0 && (x & 1) === 0);

      if (!outerFrame && !crossBrace && !verticalBar && !thinWire) {
        p.setTransparent(x, y);
        continue;
      }

      const rust = tileFbm(x, y, 6, 848);
      let r = 74 + rust * 42;
      let g = 72 + rust * 22;
      let b = 74 + rust * 10;

      if (verticalBar && !outerFrame && !crossBrace) {
        // Cylindrical bar shading
        const leftHalf = x % 8 === 3;
        const mult = leftHalf ? 1.24 : 0.65;
        r *= mult;
        g *= mult;
        b *= mult;
      } else if (crossBrace || outerFrame) {
        if (y === 5 || y === 30 || x === 4) {
          r += 22;
          g += 22;
          b += 24;
        } else if (y === 58 || y === 33 || x === 59) {
          r *= 0.58;
          g *= 0.58;
          b *= 0.62;
        }
      }

      p.setPixel(x, y, r, g, b, 0, 4);
    }
  }

  for (const rx of [1, 31, 61]) {
    p.drawRivet(rx, 2);
    p.drawRivet(rx, 60);
  }
  return p.buildFrame();
}

/** 9. LAVA: Seamless 8-Frame Animated Molten Magma */
function generateLavaFrames(isLE: boolean, frameCount = 8): TextureFrame[] {
  const frames: TextureFrame[] = [];
  for (let f = 0; f < frameCount; f++) {
    const phase = (f / frameCount) * Math.PI * 2;
    const shiftX = Math.round(Math.cos(phase) * 3);
    const shiftY = Math.round((f / frameCount) * TEX_SIZE);
    const p = new PixelPainter(isLE);

    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const sx = (x + shiftX + 64) & 63;
        const sy = (y + shiftY) & 63;

        const vor = tileVoronoi(sx, sy, 5, 1993, phase);
        const swirl = tileFbm(
          (x + Math.sin(phase + y * 0.1) * 4 + 64) & 63,
          sy,
          8,
          2025
        );

        // Crust islands in cell centers, white-hot magma along Voronoi edges
        const heat = Math.max(0, Math.min(1, (1 - vor.edge * 1.95) * 0.75 + swirl * 0.45));

        let r: number;
        let g: number;
        let b: number;
        let emit: number;

        if (heat > 0.74) {
          // Incandescent yellow-white core
          const t = (heat - 0.74) / 0.26;
          r = 255;
          g = 175 + t * 75;
          b = 35 + t * 95;
          emit = 255;
        } else if (heat > 0.42) {
          // Bright molten orange-red
          const t = (heat - 0.42) / 0.32;
          r = 175 + t * 80;
          g = 42 + t * 133;
          b = 10 + t * 25;
          emit = (185 + t * 70) | 0;
        } else {
          // Dark cooling basalt slag crust floating on magma
          const t = heat / 0.42;
          r = 46 + t * 115;
          g = 18 + t * 24;
          b = 16 + t * 6;
          emit = (55 + t * 110) | 0;
        }

        p.setPixel(x, y, r, g, b, emit, 5);
      }
    }
    frames.push(p.buildFrame());
  }
  return frames;
}

/** 10. ACID: Seamless 8-Frame Animated Radioactive Nuclear Sludge */
function generateAcidFrames(isLE: boolean, frameCount = 8): TextureFrame[] {
  const frames: TextureFrame[] = [];
  for (let f = 0; f < frameCount; f++) {
    const phase = (f / frameCount) * Math.PI * 2;
    const flow = Math.round((f / frameCount) * TEX_SIZE);
    const p = new PixelPainter(isLE);

    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const wx = (x + Math.round(Math.sin(y * 0.196 + phase) * 3) + 64) & 63;
        const wy = (y + flow) & 63;

        const base = tileFbm(wx, wy, 8, 550);
        const vor = tileVoronoi(wx, wy, 6, 777, phase);

        // Popping radioactive bubbles where f1 is small
        const bubbleRing = vor.f1 > 0.11 && vor.f1 < 0.19;
        const glow = Math.max(0, Math.min(1, base * 0.8 + (1 - vor.f1) * 0.35));

        let r: number;
        let g: number;
        let b: number;
        let emit: number;

        if (bubbleRing) {
          r = 175;
          g = 255;
          b = 95;
          emit = 245;
        } else if (glow > 0.62) {
          const t = (glow - 0.62) / 0.38;
          r = 75 + t * 85;
          g = 195 + t * 58;
          b = 32 + t * 40;
          emit = (180 + t * 60) | 0;
        } else {
          const t = glow / 0.62;
          r = 18 + t * 44;
          g = 68 + t * 115;
          b = 20 + t * 14;
          emit = (95 + t * 80) | 0;
        }

        p.setPixel(x, y, r, g, b, emit, 5);
      }
    }
    frames.push(p.buildFrame());
  }
  return frames;
}

/** 11. FLOOR_METAL: Diamond-Tread Industrial Deck Plates */
function generateFloorMetal(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const wear = tileFbm(x, y, 8, 910) * 20 - 10;
      let r = 68 + wear;
      let g = 73 + wear;
      let b = 80 + wear;

      // 32x32 floor tile seams
      const lx = x & 31;
      const ly = y & 31;
      if (lx === 0 || ly === 0) {
        r *= 0.42;
        g *= 0.42;
        b *= 0.46;
      } else if (lx === 1 || ly === 1) {
        r += 18;
        g += 20;
        b += 22;
      } else if (lx === 31 || ly === 31) {
        r *= 0.72;
        g *= 0.72;
        b *= 0.76;
      } else {
        // Subtle alternating diamond-plate tread
        const tread = (((x >> 2) + (y >> 2)) & 1) === 0 ? (x & 3) === 1 && (y & 3) <= 2 : (y & 3) === 1 && (x & 3) <= 2;
        if (tread) {
          r += 15;
          g += 16;
          b += 18;
        }
      }

      p.setPixel(x, y, r, g, b);
    }
  }
  return p.buildFrame();
}

/** 12. FLOOR_GRATE: Perforated Steel Walkway Grate over Dark Sub-Floor Conduit */
function generateFloorGrate(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const border = x < 3 || x >= 61 || y < 3 || y >= 61 || x === 31 || x === 32 || y === 31 || y === 32;
      const hole = !border && (x & 3) >= 1 && (x & 3) <= 2 && (y & 3) >= 1 && (y & 3) <= 2;

      if (hole) {
        // Dark sub-floor void with faint conduit pipe underneath
        const pipe = x >= 20 && x <= 26 ? 26 : 10;
        p.setPixel(x, y, pipe, pipe + 2, pipe + 5, 0, 2);
      } else {
        const grit = tileFbm(x, y, 8, 303) * 18 - 9;
        const hi = (x & 3) === 0 || (y & 3) === 0 ? 14 : 0;
        p.setPixel(x, y, 78 + grit + hi, 82 + grit + hi, 88 + grit + hi, 0, 4);
      }
    }
  }
  return p.buildFrame();
}

/** 13. FLOOR_STONE: Weathered Phobos Crater & Basalt Flagstones */
function generateFloorStone(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const vor = tileVoronoi(x, y, 4, 1212);
      const dust = tileFbm(x, y, 4, 1414);
      const edgeDark = vor.edge < 0.08 ? 0.52 : 1.0;
      const tone = (46 + dust * 36 + vor.cellId * 18) * edgeDark;

      // Subtle reddish-brown Martian regolith dust tint
      p.setPixel(x, y, tone * 1.15, tone * 0.88, tone * 0.82);
    }
  }
  return p.buildFrame();
}

/** 14. CEIL_TECH: Ribbed UAC Ceiling Beams with Recessed Glowing Light Panel */
function generateCeilTech(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const grain = tileFbm(x, y, 8, 1616) * 12 - 6;
      let r = 46 + grain;
      let g = 50 + grain;
      let b = 56 + grain;
      let emit = 0;

      // Cross structural trusses
      if (x < 4 || x >= 60 || y < 4 || y >= 60) {
        r = 34 + grain * 0.5;
        g = 36 + grain * 0.5;
        b = 42 + grain * 0.5;
      } else if (x >= 22 && x <= 41 && y >= 18 && y <= 45) {
        // Recessed overhead UAC fluorescent light fixture
        const frame = x === 22 || x === 41 || y === 18 || y === 45 || y === 31 || y === 32;
        if (frame) {
          r = 28;
          g = 30;
          b = 36;
        } else {
          r = 185;
          g = 198;
          b = 212;
          emit = 180;
        }
      } else if ((y & 7) === 0) {
        r *= 0.65;
        g *= 0.65;
        b *= 0.7;
      }

      p.setPixel(x, y, r, g, b, emit);
    }
  }
  return p.buildFrame();
}

function cloneFrameToPainter(base: TextureFrame, isLE: boolean): PixelPainter {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const idx = (y << 6) + x;
      const v = base.raw[idx];
      if (v === 0) {
        p.setTransparent(x, y);
        continue;
      }
      const r = isLE ? v & 255 : v >>> 24;
      const g = isLE ? (v >>> 8) & 255 : (v >>> 16) & 255;
      const b = isLE ? (v >>> 16) & 255 : (v >>> 8) & 255;
      p.setPixel(x, y, r, g, b, base.emissive[idx], 0);
    }
  }
  return p;
}

function stainBloodPixel(p: PixelPainter, x: number, y: number, freshness = 1.0): void {
  if (x < 0 || x >= 64 || y < 0 || y >= 64) return;
  const c3 = ((y << 6) + x) * 3;
  const br = (74 + 92 * freshness) | 0;
  const bg = (6 + 10 * freshness) | 0;
  const bb = (9 + 11 * freshness) | 0;
  const mix = 0.72 + 0.2 * freshness;
  p.setPixel(
    x,
    y,
    p.rgb[c3] * (1 - mix) + br * mix,
    p.rgb[c3 + 1] * (1 - mix) + bg * mix,
    p.rgb[c3 + 2] * (1 - mix) + bb * mix,
    0,
    2
  );
}

/** Wall variant drenched in arterial splatter, smeared bloody handprint & coagulated base drips */
function deriveBloodyWallVariant(base: TextureFrame, isLE: boolean, seed: number): TextureFrame {
  const p = cloneFrameToPainter(base, isLE);

  // Arterial spray clusters + gravity drips
  const hubs: readonly [number, number, number][] = [
    [20, 24, 9],
    [41, 19, 7],
    [31, 35, 11],
    [14, 43, 6],
    [49, 39, 8]
  ];
  for (let h = 0; h < hubs.length; h++) {
    const [cx, cy, rad] = hubs[h];
    for (let dy = -rad; dy <= rad + 12; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 1 || px > 62 || py < 3 || py > 62) continue;
        const n = hash2D(px, py, seed + h * 41);
        const dist = Math.hypot(dx, dy > 0 ? dy * 0.45 : dy);
        if (dist < rad * (0.48 + n * 0.62)) {
          stainBloodPixel(p, px, py, dist < rad * 0.38 ? 0.95 : 0.45);
        }
      }
    }
  }

  // Dragged bloody handprint & 4 finger streaks sliding down panel
  for (let fy = 0; fy < 16; fy++) {
    const fade = 1 - fy / 18;
    for (const fx of [24, 26, 28, 30]) {
      if (hash2D(fx, 26 + fy, seed + 99) > 0.12) {
        stainBloodPixel(p, fx, 26 + fy, 0.85 * fade);
      }
    }
  }
  // Baseboard coagulated blood trim
  for (let x = 0; x < 64; x++) {
    const h = 58 - Math.floor(hash2D(x, 1, seed + 333) * 5);
    for (let y = h; y < 64; y++) {
      stainBloodPixel(p, x, y, 0.35);
    }
  }

  return p.buildFrame();
}

/** Wall variant ripped open by 4 deep diagonal monster claw gouges with dripping blood */
function deriveClawGougedVariant(base: TextureFrame, isLE: boolean, seed: number): TextureFrame {
  const p = cloneFrameToPainter(base, isLE);

  for (let claw = 0; claw < 4; claw++) {
    const startX = 11 + claw * 9;
    const startY = 10 + (claw & 1) * 3;
    const len = 34 + (claw % 2) * 5;

    for (let s = 0; s < len; s++) {
      const gx = startX + Math.floor(s * 0.62 + Math.sin(s * 0.25) * 1.1);
      const gy = startY + s;
      if (gx < 2 || gx > 61 || gy < 4 || gy > 61) continue;

      // Bright torn steel edge highlight above/right, pitch-black ripped gash in center
      p.setPixel(gx - 1, gy, 145, 150, 158, 0, 2);
      p.setPixel(gx, gy, 10, 6, 8, 0, 0);
      p.setPixel(gx + 1, gy, 18, 8, 10, 0, 0);
      stainBloodPixel(p, gx + 2, gy + 1, 0.8);

      // Dripping blood threads from the claw gash
      if ((s & 3) === 0) {
        const dripLen = 3 + Math.floor(hash2D(gx, gy, seed + claw) * 9);
        for (let d = 1; d <= dripLen; d++) {
          stainBloodPixel(p, gx, gy + d, Math.max(0.25, 1 - d / dripLen));
        }
      }
    }
  }

  return p.buildFrame();
}

const BLOOD_GLYPHS_5X7: Record<string, readonly string[]> = {
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  M: ['10001', '11011', '10101', '10001', '10001', '10001', '10001'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110']
};

/** Wall variant with desperate blood-scrawled warning message ("HUYE" / "MUERTE") & drips */
function deriveBloodWarningVariant(
  base: TextureFrame,
  isLE: boolean,
  word: string,
  seed: number
): TextureFrame {
  const p = deriveBloodyWallVariant(base, isLE, seed);
  const painter = cloneFrameToPainter(p, isLE);

  const scaleX = 2;
  const scaleY = 2;
  const charW = 5 * scaleX + 2;
  const totalW = word.length * charW - 2;
  const startX = Math.max(3, ((64 - totalW) >> 1));
  const startY = 17;

  for (let c = 0; c < word.length; c++) {
    const glyph = BLOOD_GLYPHS_5X7[word[c]];
    if (!glyph) continue;
    const ox = startX + c * charW;
    const jitterY = (c & 1) === 0 ? 0 : 1;

    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        for (let sy = 0; sy < scaleY; sy++) {
          for (let sx = 0; sx < scaleX; sx++) {
            const px = ox + gx * scaleX + sx;
            const py = startY + jitterY + gy * scaleY + sy;
            painter.setPixel(px, py, 196, 14, 18, 35, 2);
          }
        }
        if (gy === 6 && hash2D(ox + gx, gy, seed) > 0.35) {
          const drip = 3 + Math.floor(hash2D(ox + gx, 99, seed) * 10);
          for (let d = 1; d <= drip; d++) {
            stainBloodPixel(painter, ox + gx * scaleX, startY + jitterY + 14 + d, 0.9 - d * 0.06);
          }
        }
      }
    }
  }

  return painter.buildFrame();
}

/** Metal deck floor stained with dragged crimson blood trails & pools */
function deriveBloodyFloorVariant(base: TextureFrame, isLE: boolean): TextureFrame {
  const p = cloneFrameToPainter(base, isLE);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const pool = tileFbm(x, y, 16, 4401);
      const streak = Math.abs(x - 32 + Math.sin(y * 0.14) * 8) < 7;
      if (pool > 0.56 || (streak && pool > 0.43)) {
        const fresh = Math.min(1, (pool - 0.4) * 2.2);
        stainBloodPixel(p, x, y, fresh * 0.75);
      }
    }
  }
  return p.buildFrame();
}

/**
 * Generates a panoramic 360-degree 512x160 Martian/Phobos Skybox:
 * Deep starry space overhead, Planet Mars looming large with sunlit rust crescent,
 * crimson dust horizon, and jagged silhouette of Phobos crater peaks.
 */
function generatePhobosSkybox(isLE: boolean): SkyboxTexture {
  const width = 512;
  const height = 160;
  const pixels = new Uint32Array(width * height);

  const pack = (r: number, g: number, b: number): number => {
    const cr = clampByte(r);
    const cg = clampByte(g);
    const cb = clampByte(b);
    return isLE
      ? ((255 << 24) | (cb << 16) | (cg << 8) | cr) >>> 0
      : ((cr << 24) | (cg << 16) | (cb << 8) | 255) >>> 0;
  };

  // Precompute seamless 1D mountain silhouettes (far ridge & near crater rim)
  const farMountain = new Float32Array(width);
  const nearMountain = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const a = (x / width) * Math.PI * 2;
    const f1 =
      Math.sin(a * 3) * 14 +
      Math.cos(a * 7 + 1.2) * 9 +
      Math.sin(a * 15 + 0.4) * 5 +
      Math.cos(a * 29) * 2.5;
    const f2 =
      Math.cos(a * 4 + 2.1) * 12 +
      Math.sin(a * 9 + 0.7) * 8 +
      Math.cos(a * 19 + 1.7) * 4 +
      Math.sin(a * 37) * 2;
    farMountain[x] = 104 - Math.abs(f1);
    nearMountain[x] = 122 - Math.abs(f2);
  }

  // Planet Mars disk center in skybox
  const marsCX = 148;
  const marsCY = 54;
  const marsR = 34;

  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    for (let x = 0; x < width; x++) {
      // Atmospheric twilight gradient (deep void violet -> bruised crimson -> rusty ember horizon)
      let r = 12 + Math.pow(t, 1.7) * 135;
      let g = 8 + Math.pow(t, 2.2) * 42;
      let b = 20 + Math.pow(t, 1.4) * 34 - Math.pow(t, 3) * 22;

      // Twinkling crisp starfield in upper sky
      if (y < 105) {
        const starHash = hash2D(x, y, 4242);
        if (starHash > 0.9945) {
          const bright = (150 + (starHash - 0.9945) * 19000) * (1 - t * 0.85);
          r += bright;
          g += bright * 0.95;
          b += bright;
        }
      }

      // Looming Planet Mars sphere
      const dx = (x - marsCX) / marsR;
      const dy = (y - marsCY) / marsR;
      const d2 = dx * dx + dy * dy;
      if (d2 <= 1.0) {
        const nz = Math.sqrt(1 - d2);
        // Sun direction from upper-left
        const lambert = Math.max(0.06, -dx * 0.68 - dy * 0.38 + nz * 0.62);
        const albedo = hash2D((x >> 1) + 50, (y >> 1) + 50, 888) * 0.16 + 0.88;
        const rim = Math.pow(1 - nz, 3) * 0.35;

        r = (218 * albedo * lambert + rim * 240) * 0.92 + r * 0.12;
        g = (88 * albedo * lambert + rim * 110) * 0.92 + g * 0.12;
        b = (46 * albedo * lambert + rim * 75) * 0.92 + b * 0.12;
      }

      // Far Phobos crater ridge
      if (y >= farMountain[x]) {
        const ridgeDepth = (y - farMountain[x]) * 0.8;
        r = Math.max(24, 58 - ridgeDepth * 0.5);
        g = Math.max(12, 24 - ridgeDepth * 0.25);
        b = Math.max(16, 28 - ridgeDepth * 0.25);
      }

      // Near jagged basaltic crater rim
      if (y >= nearMountain[x]) {
        const rimHighlight = y - nearMountain[x] < 1.6 ? 14 : 0;
        r = 22 + rimHighlight;
        g = 13 + rimHighlight * 0.5;
        b = 17 + rimHighlight * 0.5;
      }

      // Subtle Bayer dither for smooth retro banding
      const bayer = (BAYER_4X4[((y & 3) << 2) + (x & 3)] / 15 - 0.5) * 5;
      pixels[y * width + x] = pack(r + bayer, g + bayer, b + bayer);
    }
  }

  return { width, height, pixels };
}

/**
 * Synthesizes the entire procedural pixel-art texture bank & pre-shaded light tables at startup.
 */
export function createProceduralTextureBank(): TextureBank {
  const isLittleEndian = detectLittleEndian();
  const textures = new Map<TextureId, ProceduralTexture>();

  const register = (
    id: TextureId,
    name: string,
    frames: TextureFrame[],
    transparent = false,
    fps = 0
  ): void => {
    textures.set(id, { id, name, transparent, fps, frames });
  };

  register(TextureId.TECH_WALL, 'Industrial Metal Panels', [generateTechWall(isLittleEndian)]);
  register(TextureId.TECH_PIPES, 'Industrial Pipes Bay', [generateTechPipes(isLittleEndian)]);
  register(TextureId.HELL_BRICK, 'Infernal Masonry', [generateHellBrick(isLittleEndian)]);
  register(TextureId.VOLCANIC_ROCK, 'Volcanic Basalt', [generateVolcanicRock(isLittleEndian)]);
  register(TextureId.ARMORED_DOOR, 'UAC Blast Door', [generateArmoredDoor(isLittleEndian)]);
  register(TextureId.DOOR_FRAME, 'Door Track Frame', [generateDoorFrame(isLittleEndian)]);
  register(TextureId.TERMINAL_WALL, 'UAC CRT Terminal', [generateTerminalWall(isLittleEndian)]);
  register(TextureId.GRATE_WALL, 'Steel Grate Bars', [generateGrateWall(isLittleEndian)], true, 0);
  register(TextureId.LAVA, 'Molten Lava', generateLavaFrames(isLittleEndian, 8), false, 8);
  register(TextureId.ACID, 'Radioactive Acid', generateAcidFrames(isLittleEndian, 8), false, 8);
  register(TextureId.FLOOR_METAL, 'Metal Deck Plate', [generateFloorMetal(isLittleEndian)]);
  register(TextureId.FLOOR_GRATE, 'Walkway Grate', [generateFloorGrate(isLittleEndian)]);
  register(TextureId.FLOOR_STONE, 'Phobos Basalt Slab', [generateFloorStone(isLittleEndian)]);
  register(TextureId.CEIL_TECH, 'UAC Light Truss', [generateCeilTech(isLittleEndian)]);

  // Phase 4: keycard doors with color-coded glowing jambs
  const BLUE: Rgb = { r: 50, g: 130, b: 255 };
  const YELLOW: Rgb = { r: 255, g: 205, b: 40 };
  const RED: Rgb = { r: 255, g: 45, b: 40 };
  register(TextureId.DOOR_BLUE, 'Blue Keycard Door', [generateArmoredDoor(isLittleEndian, BLUE)]);
  register(TextureId.DOOR_YELLOW, 'Yellow Keycard Door', [generateArmoredDoor(isLittleEndian, YELLOW)]);
  register(TextureId.DOOR_RED, 'Red Keycard Door', [generateArmoredDoor(isLittleEndian, RED)]);
  register(TextureId.FRAME_BLUE, 'Blue Door Jamb', [generateDoorFrame(isLittleEndian, BLUE)]);
  register(TextureId.FRAME_YELLOW, 'Yellow Door Jamb', [generateDoorFrame(isLittleEndian, YELLOW)]);
  register(TextureId.FRAME_RED, 'Red Door Jamb', [generateDoorFrame(isLittleEndian, RED)]);

  // Campaign sector walls
  register(TextureId.LAB_WALL, 'Plasma Lab Panels', [generateLabWall(isLittleEndian)]);
  register(TextureId.OBSIDIAN, 'Breach Obsidian', [generateObsidian(isLittleEndian)]);
  register(TextureId.PORTAL_WALL, 'Dimensional Portal', generatePortalFrames(isLittleEndian, 8), false, 10);
  register(TextureId.EXIT_SWITCH, 'Exit Lever (Off)', [generateExitSwitch(isLittleEndian, false)]);
  register(TextureId.EXIT_SWITCH_ON, 'Exit Lever (On)', [generateExitSwitch(isLittleEndian, true)]);

  // Secret sliding walls (subtle hint variants derived from the surrounding wall material)
  const baseFrame = (id: TextureId): TextureFrame => textures.get(id)!.frames[0];
  const glyph: Rgb = { r: 210, g: 200, b: 170 };
  register(TextureId.SECRET_TECH, 'Loose Tech Panel', [deriveSecretVariant(baseFrame(TextureId.TECH_WALL), isLittleEndian, glyph)]);
  register(TextureId.SECRET_LAB, 'Loose Lab Panel', [deriveSecretVariant(baseFrame(TextureId.LAB_WALL), isLittleEndian, glyph)]);
  register(TextureId.SECRET_ROCK, 'Hollow Basalt', [deriveSecretVariant(baseFrame(TextureId.VOLCANIC_ROCK), isLittleEndian, { r: 255, g: 150, b: 70 })]);
  register(TextureId.SECRET_BRICK, 'Hollow Brickwork', [deriveSecretVariant(baseFrame(TextureId.HELL_BRICK), isLittleEndian, { r: 255, g: 170, b: 90 })]);
  register(TextureId.SECRET_OBSIDIAN, 'Hollow Obsidian', [deriveSecretVariant(baseFrame(TextureId.OBSIDIAN), isLittleEndian, { r: 255, g: 90, b: 110 })]);

  // Horror Overhaul: Blood-splattered walls, monster claw gouges, blood warnings & stained decks
  register(TextureId.TECH_WALL_BLOOD, 'Bloodstained Bulkhead', [
    deriveBloodyWallVariant(baseFrame(TextureId.TECH_WALL), isLittleEndian, 701)
  ]);
  register(TextureId.TECH_WALL_CLAWS, 'Claw-Torn Steel Panel', [
    deriveClawGougedVariant(baseFrame(TextureId.TECH_WALL), isLittleEndian, 809)
  ]);
  register(TextureId.WALL_BLOOD_WARNING, 'Blood Warning Bulkhead', [
    deriveBloodWarningVariant(baseFrame(TextureId.TECH_WALL), isLittleEndian, 'HUYE', 919)
  ]);
  register(TextureId.LAB_WALL_BLOOD, 'Bloodstained Cryo Lab', [
    deriveBloodWarningVariant(baseFrame(TextureId.LAB_WALL), isLittleEndian, 'MUERTE', 1031)
  ]);
  register(TextureId.LAB_WALL_CLAWS, 'Claw-Slashed Lab Panel', [
    deriveClawGougedVariant(baseFrame(TextureId.LAB_WALL), isLittleEndian, 1151)
  ]);
  register(TextureId.FLOOR_METAL_BLOOD, 'Blood-Trailed Deck Plate', [
    deriveBloodyFloorVariant(baseFrame(TextureId.FLOOR_METAL), isLittleEndian)
  ]);

  const byId: (ProceduralTexture | undefined)[] = new Array(MAX_TEXTURE_ID + 1);
  for (const [id, tex] of textures.entries()) {
    byId[id] = tex;
  }

  const skybox = generatePhobosSkybox(isLittleEndian);
  const hellSky = generateHellSkybox(isLittleEndian);

  return {
    isLittleEndian,
    textures,
    byId,
    skybox,
    skyboxes: { mars: skybox, hell: hellSky },
    fogColor: FOG_COLOR
  };
}

/** Crimson infernal sky with a swirling dimensional breach vortex & black spires (Sectors 3-4) */
function generateHellSkybox(isLE: boolean): SkyboxTexture {
  const width = 512;
  const height = 160;
  const pixels = new Uint32Array(width * height);
  const pack = (r: number, g: number, b: number): number => {
    const cr = clampByte(r);
    const cg = clampByte(g);
    const cb = clampByte(b);
    return isLE
      ? ((255 << 24) | (cb << 16) | (cg << 8) | cr) >>> 0
      : ((cr << 24) | (cg << 16) | (cb << 8) | 255) >>> 0;
  };

  const far = new Float32Array(width);
  const near = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const a = (x / width) * Math.PI * 2;
    const f = Math.abs(Math.sin(a * 5) + 0.6 * Math.sin(a * 13 + 1.1));
    const n = Math.abs(Math.sin(a * 7 + 0.4) + 0.5 * Math.cos(a * 17 + 2.3));
    far[x] = 110 - Math.pow(f, 1.5) * 20 - Math.abs(Math.sin(a * 31)) * 6;
    near[x] = 126 - Math.pow(n, 2.2) * 16 - Math.abs(Math.sin(a * 43 + 0.7)) * 5;
  }

  const vcx = 384;
  const vcy = 52;
  const vr = 46;

  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    for (let x = 0; x < width; x++) {
      let r = 36 + Math.pow(t, 1.3) * 205;
      let g = 5 + Math.pow(t, 2.0) * 92;
      let b = 12 + t * 16 - Math.pow(t, 3) * 12;

      if (y < 118 && hash2D(x, y, 5151) > 0.992) {
        r += 130;
        g += 70;
        b += 12;
      }

      let dx = x - vcx;
      if (dx > width / 2) dx -= width;
      if (dx < -width / 2) dx += width;
      const dy = y - vcy;
      const d = Math.hypot(dx, dy * 1.15) / vr;
      if (d < 1.45) {
        const ang = Math.atan2(dy, dx);
        const spiral = 0.5 + 0.5 * Math.sin(ang * 4 + d * 11);
        const fall = Math.max(0, 1 - d / 1.45);
        r += fall * (120 * spiral + 60);
        g += fall * (22 * spiral);
        b += fall * (150 * spiral + 20);
        if (d < 0.28) {
          const k = 1 - d / 0.28;
          r = r * (1 - k) + 255 * k;
          g = g * (1 - k) + 215 * k;
          b = b * (1 - k) + 245 * k;
        }
      }

      if (y >= far[x]) {
        r = 46;
        g = 10;
        b = 12;
      }
      if (y >= near[x]) {
        const rim = y - near[x] < 1.5 ? 1 : 0;
        r = 14 + rim * 120;
        g = 6 + rim * 40;
        b = 8 + rim * 6;
      }

      const bayer = (BAYER_4X4[((y & 3) << 2) + (x & 3)] / 15 - 0.5) * 5;
      pixels[y * width + x] = pack(r + bayer, g + bayer, b + bayer);
    }
  }
  return { width, height, pixels };
}
