import {
  LIGHT_LEVELS,
  MAX_TEXTURE_ID,
  ProceduralTexture,
  SkyboxTexture,
  TEX_MASK,
  TEX_SHIFT,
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

/** Cold, suffocating soot-black abyssal fog (Silent Hill / DOOM 3 / Quake industrial dread) */
const FOG_COLOR = { r: 3, g: 3, b: 4 };

type Rgb = { r: number; g: number; b: number };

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

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Deterministic 32-bit integer hash in [0, 1] */
function hash2D(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Fine 8-bit filmic dither (ordered Bayer + micro stochastic tooth) without 6-bit cartoon posterization,
 * preserving smooth ambient-occlusion shadows, rust bleeds, and wet blood gradients.
 */
function ditherChannel(val: number, x: number, y: number, strength = 3.2): number {
  const bayer = BAYER_4X4[((y & 3) << 2) + (x & 3)] / 15 - 0.5;
  const micro = hash2D(x, y, 977) - 0.5;
  return clampByte(Math.round(val + (bayer * 0.72 + micro * 0.28) * strength));
}

/**
 * Seamless tileable value noise over [0, TEX_SIZE) with arbitrary feature scale in texels.
 * Uses bitwise wrap when period is a power of 2 for fast startup synthesis at 128x128.
 */
function tileNoise(x: number, y: number, scale: number, seed: number): number {
  const period = Math.max(1, Math.round(TEX_SIZE / scale));
  const invTex = period / TEX_SIZE;
  const gx = x * invTex;
  const gy = y * invTex;

  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;

  // Quintic C2 curve eliminates grid crease artifacts on heightfield normals
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  let ix0: number;
  let iy0: number;
  let ix1: number;
  let iy1: number;
  if ((period & (period - 1)) === 0) {
    const mask = period - 1;
    ix0 = x0 & mask;
    iy0 = y0 & mask;
    ix1 = (ix0 + 1) & mask;
    iy1 = (iy0 + 1) & mask;
  } else {
    ix0 = ((x0 % period) + period) % period;
    iy0 = ((y0 % period) + period) % period;
    ix1 = (ix0 + 1) % period;
    iy1 = (iy0 + 1) % period;
  }

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

/** Seamless 4-octave fractal Brownian motion in [0, 1] */
function tileFbm(x: number, y: number, baseScale: number, seed: number): number {
  const n1 = tileNoise(x, y, baseScale, seed);
  const n2 = tileNoise(x, y, baseScale * 0.5, seed + 31);
  const n3 = tileNoise(x, y, baseScale * 0.25, seed + 79);
  const n4 = tileNoise(x, y, Math.max(1, baseScale * 0.125), seed + 137);
  return n1 * 0.5 + n2 * 0.27 + n3 * 0.15 + n4 * 0.08;
}

/** Seamless 4-octave ridged multifractal noise for sharp rock crags, peeling paint & organic tendons */
function tileRidged(x: number, y: number, baseScale: number, seed: number): number {
  let sum = 0;
  let amp = 0.52;
  let norm = 0;
  let sc = baseScale;
  for (let o = 0; o < 4; o++) {
    const n = tileNoise(x, y, Math.max(1, sc), seed + o * 53);
    let r = 1 - Math.abs(n * 2 - 1);
    r *= r;
    sum += r * amp;
    norm += amp;
    amp *= 0.5;
    sc *= 0.5;
  }
  return sum / norm;
}

/** Anisotropic brushed cold-rolled iron micro-grain */
function metalMicroGrain(x: number, y: number, seed: number, vertical = false): number {
  const streak = vertical
    ? tileNoise(x * 3, y * 0.35, 8, seed)
    : tileNoise(x * 0.35, y * 3, 8, seed);
  const pit = tileNoise(x, y, 2, seed + 41);
  const tooth = hash2D(x, y, seed + 83);
  return streak * 0.48 + pit * 0.34 + tooth * 0.18 - 0.5;
}

/** Smooth quadratic Ambient Occlusion multiplier near joints and edges */
function seamAO(dist: number, radius: number, strength: number): number {
  if (dist >= radius) return 1;
  const t = 1 - Math.max(0, dist) / radius;
  return 1 - strength * t * t;
}

/**
 * Optimized seamless Voronoi cellular F1 and F2-F1 edge distance for basalt fissures, obsidian & magma crust.
 * Avoids inner-loop Math.hypot calls by deferring Math.sqrt until the closest cells are found.
 */
function tileVoronoi(
  x: number,
  y: number,
  cells: number,
  seed: number,
  phase = 0
): { f1: number; edge: number; cellId: number } {
  const invTex = cells / TEX_SIZE;
  const gx = x * invTex;
  const gy = y * invTex;
  const cx = Math.floor(gx);
  const cy = Math.floor(gy);
  const animated = phase !== 0;

  let d1Sq = 999;
  let d2Sq = 999;
  let bestWx = 0;
  let bestWy = 0;

  for (let dy = -1; dy <= 1; dy++) {
    const wy = (((cy + dy) % cells) + cells) % cells;
    for (let dx = -1; dx <= 1; dx++) {
      const wx = (((cx + dx) % cells) + cells) % cells;
      const jx = hash2D(wx, wy, seed);
      const jy = hash2D(wx, wy, seed + 101);
      let ox = (jx - 0.5) * 0.72;
      let oy = (jy - 0.5) * 0.72;
      if (animated) {
        const ang = hash2D(wx, wy, seed + 211) * Math.PI * 2 + phase;
        ox += Math.cos(ang) * 0.13;
        oy += Math.sin(ang) * 0.13;
      }
      const px = cx + dx + 0.5 + ox;
      const py = cy + dy + 0.5 + oy;
      const rx = gx - px;
      const ry = gy - py;
      const distSq = rx * rx + ry * ry;

      if (distSq < d1Sq) {
        d2Sq = d1Sq;
        d1Sq = distSq;
        bestWx = wx;
        bestWy = wy;
      } else if (distSq < d2Sq) {
        d2Sq = distSq;
      }
    }
  }

  const d1 = Math.sqrt(d1Sq);
  const d2 = Math.sqrt(d2Sq);
  return {
    f1: d1,
    edge: d2 - d1,
    cellId: hash2D(bestWx, bestWy, seed + 307)
  };
}

/**
 * 128x128 Material-Aware Pixel Painter with per-texel Emissive AND Specular/Wetness maps.
 * Pre-bakes 32 light levels at startup (zero per-frame raycaster CPU cost):
 *  - High light levels (close tactical flashlight) trigger realistic metallic bevel & wet-blood specular glints.
 *  - Low light levels undergo scotopic desaturation and sink into cold oppressive Silent Hill / DOOM 3 penumbra.
 */
class PixelPainter {
  readonly raw = new Uint32Array(TEX_SIZE * TEX_SIZE);
  readonly rgb = new Uint8Array(TEX_SIZE * TEX_SIZE * 3);
  readonly alpha = new Uint8Array(TEX_SIZE * TEX_SIZE);
  readonly emissive = new Uint8Array(TEX_SIZE * TEX_SIZE);
  readonly specular = new Uint8Array(TEX_SIZE * TEX_SIZE);
  private readonly isLE: boolean;

  constructor(isLE: boolean) {
    this.isLE = isLE;
  }

  setPixel(
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    emit = 0,
    dither = 3.0,
    spec = 32
  ): void {
    if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
    const idx = (y << TEX_SHIFT) + x;
    const dr = dither > 0 ? ditherChannel(r, x, y, dither) : clampByte(r);
    const dg = dither > 0 ? ditherChannel(g, x, y, dither) : clampByte(g);
    const db = dither > 0 ? ditherChannel(b, x, y, dither) : clampByte(b);

    const c3 = idx * 3;
    this.rgb[c3] = dr;
    this.rgb[c3 + 1] = dg;
    this.rgb[c3 + 2] = db;
    this.alpha[idx] = 255;
    this.emissive[idx] = clampByte(emit);
    this.specular[idx] = clampByte(spec);
    this.raw[idx] = this.pack(dr, dg, db, 255);
  }

  blendPixel(
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    mix: number,
    emit = -1,
    spec = -1
  ): void {
    if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
    const m = clamp01(mix);
    if (m <= 0.001) return;
    const idx = (y << TEX_SHIFT) + x;
    if (this.alpha[idx] === 0) return;
    const c3 = idx * 3;
    const nr = this.rgb[c3] * (1 - m) + r * m;
    const ng = this.rgb[c3 + 1] * (1 - m) + g * m;
    const nb = this.rgb[c3 + 2] * (1 - m) + b * m;
    const ne = emit >= 0 ? emit : this.emissive[idx] * (1 - m);
    const ns = spec >= 0 ? this.specular[idx] * (1 - m) + spec * m : this.specular[idx];
    this.setPixel(x, y, nr, ng, nb, ne, 1.8, ns);
  }

  multiplyAO(x: number, y: number, factor: number): void {
    if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
    const idx = (y << TEX_SHIFT) + x;
    if (this.alpha[idx] === 0) return;
    const c3 = idx * 3;
    const f = clamp01(factor);
    this.setPixel(
      x,
      y,
      this.rgb[c3] * f,
      this.rgb[c3 + 1] * f,
      this.rgb[c3 + 2] * f,
      this.emissive[idx],
      0,
      this.specular[idx] * (0.4 + 0.6 * f)
    );
  }

  setTransparent(x: number, y: number): void {
    if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
    const idx = (y << TEX_SHIFT) + x;
    this.alpha[idx] = 0;
    this.emissive[idx] = 0;
    this.specular[idx] = 0;
    this.raw[idx] = 0;
  }

  /**
   * Renders a 3D beveled industrial rivet with recessed ring AO, metallic specular crown,
   * and optional gravity-driven rust/oil seepage drip underneath.
   */
  drawRivet(cx: number, cy: number, rustDripLen = 9, seed = 17): void {
    // Gravity rust/grease drip trail beneath rivet
    for (let d = 2; d <= rustDripLen; d++) {
      const fade = Math.pow(1 - d / (rustDripLen + 1), 1.45);
      const wobble = (hash2D(cx, cy + d, seed) - 0.5) * 0.7;
      const rx = Math.round(cx + 1 + wobble);
      this.blendPixel(rx, cy + d, 76, 35, 19, 0.52 * fade, -1, 14);
      if (d < rustDripLen * 0.55) {
        this.blendPixel(rx - 1, cy + d, 64, 30, 17, 0.25 * fade, -1, 14);
      }
    }

    // Ring socket ambient occlusion
    for (let dy = -2; dy <= 3; dy++) {
      for (let dx = -2; dx <= 3; dx++) {
        const dist = Math.hypot(dx - 0.5, dy - 0.5);
        if (dist >= 1.6 && dist <= 2.8) {
          this.multiplyAO(cx + dx, cy + dy, 0.56 + (dist - 1.6) * 0.32);
        }
      }
    }

    // 3x3 domed rivet head with upper-left specular glint and lower-right shadow
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const light = -dx * 0.45 - dy * 0.48 + 0.52;
        const base = 66 + light * 74;
        const spec = dx <= 0 && dy <= 0 ? 195 : 70;
        this.setPixel(cx + 1 + dx, cy + 1 + dy, base, base + 3, base + 7, 0, 1.5, spec);
      }
    }
    // Cast drop shadow below rivet
    this.multiplyAO(cx + 1, cy + 3, 0.45);
    this.multiplyAO(cx + 2, cy + 3, 0.48);
    this.multiplyAO(cx + 3, cy + 2, 0.55);
  }

  private pack(r: number, g: number, b: number, a: number): number {
    if (a === 0) return 0;
    return this.isLE
      ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  }

  buildFrame(): TextureFrame {
    const totalPixels = TEX_SIZE * TEX_SIZE;
    const shaded: Uint32Array[] = new Array(LIGHT_LEVELS);

    for (let lvl = 0; lvl < LIGHT_LEVELS; lvl++) {
      const table = new Uint32Array(totalPixels);
      const norm = lvl / (LIGHT_LEVELS - 1);

      // Steep horror contrast curve: oppressive dark mid/far ground, crisp relief under close flashlight
      const lightFactor = 0.022 + 1.015 * Math.pow(norm, 1.62);
      const fogBlend = Math.pow(1 - norm, 1.54) * 0.945;
      // Scotopic desaturation in low light removes remaining color saturation in dark corridors
      const desat = Math.pow(1 - norm, 1.35) * 0.38;
      // Close-range flashlight specular response (active only under direct close beam / muzzle flash)
      const flashSpec = norm > 0.56 ? Math.pow((norm - 0.56) / 0.44, 2.05) * 74 : 0;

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
        const spec = this.specular[i] / 255;

        if (desat > 0.005 && emit < 0.95) {
          const luma = r * 0.299 + g * 0.587 + b * 0.114;
          const effDesat = desat * (1 - emit);
          r += (luma - r) * effDesat;
          g += (luma - g) * effDesat;
          b += (luma - b) * effDesat;
        }

        const effLight = lightFactor + (1 - lightFactor) * emit;
        const effFog = fogBlend * (1 - emit * 0.88);
        const glint = spec * flashSpec * (1 - effFog);

        // Wet crimson surfaces reflect warm-pinkish wet sheen; raw metals reflect cold industrial glint
        const isWarmBlood = r > g * 2.1 && r > b * 1.9;
        const gr = glint * (isWarmBlood ? 1.15 : 0.96);
        const gg = glint * (isWarmBlood ? 0.68 : 0.99);
        const gb = glint * (isWarmBlood ? 0.72 : 1.05);

        const sr = clampByte((r * effLight + gr) * (1 - effFog) + FOG_COLOR.r * effFog);
        const sg = clampByte((g * effLight + gg) * (1 - effFog) + FOG_COLOR.g * effFog);
        const sb = clampByte((b * effLight + gb) * (1 - effFog) + FOG_COLOR.b * effFog);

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

/**
 * 1. TECH_WALL: Heavy Corroded Steel Station Bulkhead (DOOM 3 / Dead Space / Silent Hill)
 * Chipped industrial olive-slate paint over pitted gunmetal iron, deep AO joints, oil leaks,
 * 3D rivets with rust streaks, and worn dirty hazard striping.
 */
function generateTechWall(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 11);
      const grime = tileFbm(x, y, 24, 29);
      const paintMask = tileFbm(x, y, 16, 47) + tileRidged(x, y, 12, 61) * 0.25;
      const rustField = tileFbm(x, y * 0.65, 20, 83);

      // Raw dark cold-rolled steel substrate
      let r = 56 + mGrain * 16 - grime * 12;
      let g = 60 + mGrain * 16 - grime * 11;
      let b = 64 + mGrain * 17 - grime * 10;
      let spec = 108 + mGrain * 38;

      // Flaking worn industrial slate-olive paint coat (chips away near seams and damage zones)
      const distToSeam = Math.min(
        x,
        TEX_SIZE - 1 - x,
        Math.abs(x - 64),
        Math.abs(y - 11),
        Math.abs(y - 68),
        Math.abs(y - 111)
      );
      const chipThreshold = 0.56 + Math.min(0.22, distToSeam * 0.025);
      if (paintMask < chipThreshold && y > 11 && y < 111) {
        const edgeWear = chipThreshold - paintMask;
        if (edgeWear < 0.045) {
          // Thin bright chipped paint edge / exposed steel scratch
          r += 18;
          g += 19;
          b += 20;
          spec = 175;
        } else {
          r = 68 + mGrain * 11 - grime * 14;
          g = 73 + mGrain * 11 - grime * 13;
          b = 71 + mGrain * 10 - grime * 12;
          spec = 62;
        }
      }

      // Organic corrosion & oxidized rust patches
      if (rustField > 0.57) {
        const rt = clamp01((rustField - 0.57) * 2.9);
        r = r * (1 - rt) + (82 + mGrain * 14) * rt;
        g = g * (1 - rt) + (41 + mGrain * 7) * rt;
        b = b * (1 - rt) + (24 + mGrain * 5) * rt;
        spec *= 1 - rt * 0.72;
      }

      // Upper structural header beam & lower heavy kickplate molding
      if (y < 11 || y >= 111) {
        r *= 0.68;
        g *= 0.67;
        b *= 0.69;
      }

      // Worn, grease-stained muted ochre hazard band along baseboard (y: 114..122, zero neon yellow)
      if (y >= 114 && y <= 122) {
        const diag = ((x + y) >> 3) & 1;
        const chipped = paintMask > 0.84;
        if (diag === 0 && !chipped) {
          const dirt = 0.58 + (1 - grime) * 0.42;
          r = (138 + mGrain * 12) * dirt;
          g = (96 + mGrain * 10) * dirt;
          b = (28 + mGrain * 6) * dirt;
          spec = 42;
        } else {
          r = 24 + mGrain * 6;
          g = 23 + mGrain * 6;
          b = 25 + mGrain * 6;
          spec = 48;
        }
      }

      // Stamped vertical structural ribs in lower bulkhead panels (y: 74..105)
      if (y >= 74 && y <= 105 && x > 8 && x < 120 && Math.abs(x - 64) > 7) {
        const rx = x & 15;
        if (rx >= 5 && rx <= 10) {
          if (rx === 5 || rx === 6) {
            r += 15;
            g += 16;
            b += 17;
            spec = Math.max(spec, 148);
          } else if (rx === 9 || rx === 10) {
            r *= 0.66;
            g *= 0.66;
            b *= 0.68;
          } else {
            r *= 0.86;
            g *= 0.86;
            b *= 0.88;
          }
        }
      }

      // Ambient occlusion around panel seams & moldings
      const ao =
        seamAO(distToSeam, 7, 0.46) *
        seamAO(y, 6, 0.42) *
        seamAO(TEX_SIZE - 1 - y, 6, 0.48);
      r *= ao;
      g *= ao;
      b *= ao;

      // Crisp recessed panel joints, cold bevel highlights & deep shadow grooves
      const isGrooveX = x === 0 || x === 64 || x === 127;
      const isGrooveY = y === 11 || y === 68 || y === 111;
      const isBevelHi = x === 1 || x === 65 || y === 12 || y === 69 || y === 112;
      const isBevelSh = x === 63 || x === 126 || y === 10 || y === 67 || y === 110;

      if (isGrooveX || isGrooveY) {
        r = 13;
        g = 14;
        b = 16;
        spec = 12;
      } else if (isBevelHi) {
        r += 22;
        g += 23;
        b += 25;
        spec = 180;
      } else if (isBevelSh) {
        r *= 0.54;
        g *= 0.54;
        b *= 0.56;
      }

      p.setPixel(x, y, r, g, b, 0, 3.0, spec);
    }
  }

  // Dark viscous hydraulic oil leaks weeping from the horizontal mid-seam (y = 68)
  for (const leakX of [21, 47, 86, 109]) {
    const len = 18 + Math.floor(hash2D(leakX, 68, 501) * 22);
    for (let dy = 1; dy <= len; dy++) {
      const fade = Math.pow(1 - dy / (len + 1), 1.2);
      const spread = dy < 5 ? 2 : 1;
      for (let dx = -spread; dx <= spread; dx++) {
        const w = (1 - Math.abs(dx) / (spread + 0.6)) * fade;
        p.blendPixel(leakX + dx, 68 + dy, 12, 11, 10, w * 0.76, -1, 165);
      }
    }
  }

  // 3D beveled rivets with rust seepage streaks
  for (const rx of [6, 56, 70, 119]) {
    for (const ry of [16, 60, 74, 103]) {
      const drip = Math.floor(hash2D(rx, ry, 307) * 14);
      p.drawRivet(rx, ry, drip, rx * 13 + ry);
    }
  }

  return p.buildFrame();
}

/**
 * 2. TECH_PIPES: Recessed Maintenance Alcove with Corroded Pipes, Rusted Mesh, Oil Leaks & Exposed Cables
 */
function generateTechPipes(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 92);
      const grime = tileFbm(x, y, 20, 109);
      const inAlcove = x >= 12 && x <= 115 && y >= 12 && y <= 115;

      if (!inAlcove) {
        let r = 60 + mGrain * 15 - grime * 14;
        let g = 64 + mGrain * 15 - grime * 13;
        let b = 67 + mGrain * 16 - grime * 12;
        let spec = 105;

        const dFrame = Math.min(
          Math.abs(x - 11),
          Math.abs(x - 116),
          Math.abs(y - 11),
          Math.abs(y - 116)
        );
        const ao = seamAO(dFrame, 6, 0.42) * seamAO(x, 4, 0.35) * seamAO(y, 4, 0.35);
        r *= ao;
        g *= ao;
        b *= ao;

        if (x === 11 || y === 11) {
          r *= 0.38;
          g *= 0.38;
          b *= 0.4;
        } else if (x === 116 || y === 116) {
          r += 24;
          g += 25;
          b += 26;
          spec = 175;
        }
        p.setPixel(x, y, r, g, b, 0, 2.8, spec);
        continue;
      }

      // Deep dark recessed maintenance shaft with rusted diamond backing mesh
      const cavAO =
        seamAO(x - 12, 12, 0.62) *
        seamAO(115 - x, 10, 0.45) *
        seamAO(y - 12, 12, 0.65) *
        seamAO(115 - y, 10, 0.45);
      const meshA = ((x + y) & 7) === 0;
      const meshB = ((x - y + 256) & 7) === 0;
      let r = 13 + grime * 7;
      let g = 13 + grime * 6;
      let b = 15 + grime * 6;
      let spec = 18;

      if (meshA || meshB) {
        const rust = tileFbm(x, y, 14, 141);
        r = (38 + rust * 28) * cavAO;
        g = (31 + rust * 11) * cavAO;
        b = (28 + rust * 6) * cavAO;
        spec = 68;
      } else {
        r *= cavAO;
        g *= cavAO;
        b *= cavAO;
      }

      // Exposed hanging insulated cables/wires snaking down the dark cavity
      const cable1X = 63 + Math.sin(y * 0.055) * 6.5;
      const cable2X = 68 + Math.cos(y * 0.048 + 0.9) * 5.2;
      const cable3X = 20 + Math.sin(y * 0.042 + 2.1) * 3.5;
      const dC1 = Math.abs(x - cable1X);
      const dC2 = Math.abs(x - cable2X);
      const dC3 = Math.abs(x - cable3X);
      if (dC1 < 2.2) {
        const cyl = Math.sqrt(Math.max(0, 1 - (dC1 / 2.2) ** 2));
        r = (28 + cyl * 48) * cavAO;
        g = (14 + cyl * 16) * cavAO;
        b = (14 + cyl * 16) * cavAO;
        spec = 115;
      } else if (dC2 < 1.8) {
        const cyl = Math.sqrt(Math.max(0, 1 - (dC2 / 1.8) ** 2));
        r = (22 + cyl * 30) * cavAO;
        g = (24 + cyl * 32) * cavAO;
        b = (26 + cyl * 34) * cavAO;
        spec = 95;
      } else if (dC3 < 1.7) {
        const cyl = Math.sqrt(Math.max(0, 1 - (dC3 / 1.7) ** 2));
        r = (34 + cyl * 38) * cavAO;
        g = (28 + cyl * 28) * cavAO;
        b = (16 + cyl * 14) * cavAO;
        spec = 90;
      }

      // Horizontal heavy iron manifold pipe across y = 54..69
      if (y >= 54 && y <= 69) {
        const ny = (y - 61.5) / 8.0;
        const cyl = Math.sqrt(Math.max(0, 1 - ny * ny));
        const hl = Math.pow(Math.max(0, 1 - Math.abs(ny + 0.36)), 4.2);
        const rust = tileFbm(x, y, 12, 173);
        r = 28 + cyl * (58 + rust * 26) + hl * 58 + mGrain * 9;
        g = 30 + cyl * (56 - rust * 8) + hl * 58 + mGrain * 9;
        b = 33 + cyl * (58 - rust * 18) + hl * 60 + mGrain * 9;
        spec = 85 + hl * 120;
      }

      // Twin heavy vertical pressurized pipes: corroded bronze-copper (x: 26..45) & grimy steel (x: 81..100)
      const inPipeL = x >= 26 && x <= 45;
      const inPipeR = x >= 81 && x <= 100;
      if (inPipeL || inPipeR) {
        const cx = inPipeL ? 35.5 : 90.5;
        const nx = (x - cx) / 10.0;
        const cyl = Math.sqrt(Math.max(0, 1 - nx * nx));
        const hl = Math.pow(Math.max(0, 1 - Math.abs(nx + 0.34)), 4.5);
        const pCorr = tileFbm(x, y, 14, inPipeL ? 211 : 257);
        const streak = tileFbm(x * 2, y * 0.35, 16, 293);

        // Bolted pipe flange collars at y = 32..35 and y = 88..91
        const isFlange = (y >= 32 && y <= 35) || (y >= 88 && y <= 91);
        const flangeShade = y === 32 || y === 88 ? 1.24 : y === 35 || y === 91 ? 0.55 : 0.92;

        if (inPipeL) {
          // Tarnished industrial copper/bronze with dark oil & verdigris oxidation
          r = (36 + cyl * 88 + hl * 72 + mGrain * 8 - streak * 18) * (isFlange ? flangeShade : 1);
          g = (24 + cyl * 54 + hl * 54 + pCorr * 12 - streak * 14) * (isFlange ? flangeShade : 1);
          b = (18 + cyl * 34 + hl * 38 + pCorr * 10 - streak * 10) * (isFlange ? flangeShade : 1);
          spec = (95 + hl * 125) * (1 - pCorr * 0.38);
        } else {
          // Desaturated olive-iron coolant pipe with dark grease runs
          r = (30 + cyl * 58 + hl * 62 + pCorr * 22 - streak * 18) * (isFlange ? flangeShade : 1);
          g = (34 + cyl * 64 + hl * 64 + pCorr * 8 - streak * 18) * (isFlange ? flangeShade : 1);
          b = (31 + cyl * 54 + hl * 60 - pCorr * 6 - streak * 15) * (isFlange ? flangeShade : 1);
          spec = (90 + hl * 120) * (1 - streak * 0.4);
        }
      }

      p.setPixel(x, y, r, g, b, 0, 2.8, spec);
    }
  }

  // Dirty junction box with analog pressure gauge & dim blood-amber fault LED (x: 52..75, y: 22..45)
  for (let vy = 22; vy <= 45; vy++) {
    for (let vx = 52; vx <= 75; vx++) {
      const border = vx === 52 || vx === 75 || vy === 22 || vy === 45;
      const g = metalMicroGrain(vx, vy, 331) * 10;
      p.setPixel(vx, vy, (border ? 26 : 48) + g, (border ? 28 : 51) + g, (border ? 30 : 54) + g, 0, 2, 95);
    }
  }
  // Cracked dirty analog dial (center 61, 33, r = 7)
  for (let dy = -7; dy <= 7; dy++) {
    for (let dx = -7; dx <= 7; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= 7.2) {
        if (d > 5.8) {
          p.setPixel(61 + dx, 33 + dy, 28, 30, 32, 0, 1, 130);
        } else {
          const needle = Math.abs(dx - dy * 0.85) < 0.9 && dx >= -1 && dy >= -4;
          p.setPixel(
            61 + dx,
            33 + dy,
            needle ? 165 : 118 - d * 6,
            needle ? 34 : 112 - d * 6,
            needle ? 28 : 96 - d * 5,
            needle ? 80 : 25,
            1.5,
            175
          );
        }
      }
    }
  }
  // Dim recessed fault indicator LED
  for (let ly = 31; ly <= 34; ly++) {
    for (let lx = 70; lx <= 72; lx++) {
      const core = lx === 71 && (ly === 32 || ly === 33);
      p.setPixel(lx, ly, core ? 235 : 145, core ? 62 : 24, core ? 28 : 16, core ? 215 : 130, 0, 190);
    }
  }

  for (const rx of [4, 119]) {
    p.drawRivet(rx, 5, 10, rx + 11);
    p.drawRivet(rx, 118, 5, rx + 37);
  }

  return p.buildFrame();
}

/**
 * 3. HELL_BRICK: Damp Charnel Catacomb Masonry (Quake 1996 / CULTIC)
 * Hand-hewn soot-stained stone & dark oxblood ash blocks, chipped bevels, heavy damp mortar AO,
 * organic seepage stains, and rare deep-buried smoldering fissures (no bright cartoon mortar).
 */
function generateHellBrick(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  const brickH = 16;
  const brickW = 32;

  const heightAt = (x: number, y: number): number => {
    const wx = (x + TEX_SIZE) & TEX_MASK;
    const wy = (y + TEX_SIZE) & TEX_MASK;
    const warp = (tileNoise(wx, wy, 16, 611) - 0.5) * 2.4;
    const wyWarped = (Math.round(wy + warp) + TEX_SIZE) & TEX_MASK;
    const row = (wyWarped / brickH) | 0;
    const offset = (row & 1) * (brickW >> 1);
    const ly = wyWarped % brickH;
    const sx = (wx + offset) & TEX_MASK;
    const lx = sx % brickW;

    const edgeDist = Math.min(lx, brickW - 1 - lx, ly, brickH - 1 - ly);
    const chip = tileRidged(wx, wy, 8, 631) * 1.3;
    const mortar = smoothstep(0.6, 3.2, edgeDist - chip * 0.85);
    const micro = tileFbm(wx, wy, 8, 647) * 0.35 + tileRidged(wx, wy, 6, 659) * 0.2;
    return mortar * (0.75 + micro);
  };

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const hC = heightAt(x, y);
      const hR = heightAt(x + 1, y);
      const hD = heightAt(x, y + 1);
      const nx = (hC - hR) * 2.6;
      const ny = (hC - hD) * 2.6;
      const lambert = clamp01(0.58 + nx * 0.55 + ny * 0.65);

      const row = (y / brickH) | 0;
      const offset = (row & 1) * (brickW >> 1);
      const col = (((x + offset) & TEX_MASK) / brickW) | 0;
      const blockVar = hash2D(col, row, 666);

      const grime = tileFbm(x, y * 0.55, 24, 677);
      const fissure = tileVoronoi(x, y, 5, 999).edge;
      let emit = 0;
      let spec = 28;
      let r: number;
      let g: number;
      let b: number;

      if (hC < 0.22) {
        // Deep recessed charnel mortar with rare buried ember vein
        if (fissure < 0.032 && grime > 0.52) {
          const heat = 1 - fissure / 0.032;
          r = 120 + heat * 95;
          g = 22 + heat * 46;
          b = 10 + heat * 8;
          emit = (85 + heat * 115) | 0;
          spec = 20;
        } else {
          r = 13 + grime * 8;
          g = 10 + grime * 6;
          b = 10 + grime * 6;
          spec = 14;
        }
      } else {
        // Desaturated charnel oxblood-charcoal stone block
        const shade = (0.68 + blockVar * 0.34) * (0.48 + lambert * 0.72) * (0.55 + 0.45 * Math.min(1, hC * 1.25));
        const soot = grime > 0.58 ? 1 - (grime - 0.58) * 1.25 : 1;
        r = (76 + blockVar * 16) * shade * soot;
        g = (37 + blockVar * 8) * shade * soot;
        b = (34 + blockVar * 7) * shade * soot;

        // Damp mineral & coagulated blood seepage streaks
        const seep = tileFbm(x * 1.5, y * 0.35, 18, 709);
        if (seep > 0.6) {
          const st = clamp01((seep - 0.6) * 2.6);
          r = r * (1 - st * 0.45) + 34 * st * 0.45;
          g *= 1 - st * 0.55;
          b *= 1 - st * 0.52;
          spec = 55 + st * 85; // Damp stone sheen under close flashlight
        } else {
          spec = 32 + lambert * 34;
        }
      }

      p.setPixel(x, y, r, g, b, emit, 3.0, spec);
    }
  }
  return p.buildFrame();
}

/**
 * 4. VOLCANIC_ROCK: Damp Fractured Volcanic Basalt with Connected Deep Magma Fissures
 * Sculpted via domain-warped 3D heightfield normals + wet basalt specular + continuous tectonic cracks
 * (zero scattered red dots on black).
 */
function generateVolcanicRock(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  const hField = new Float32Array(TEX_SIZE * TEX_SIZE);
  const fissureField = new Float32Array(TEX_SIZE * TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      // Domain warp coordinates so rock fractures twist naturally like real cooled basalt lava flows
      const wx = (x + (tileFbm(x, y, 32, 401) - 0.5) * 15 + TEX_SIZE) % TEX_SIZE;
      const wy = (y + (tileFbm(x, y, 32, 419) - 0.5) * 15 + TEX_SIZE) % TEX_SIZE;

      const vMajor = tileVoronoi(wx, wy, 4, 404);
      const vMinor = tileVoronoi(wx, wy, 9, 808);
      const crag = tileRidged(wx, wy, 20, 515);
      const detail = tileFbm(x, y, 8, 541);

      const ridgeMajor = smoothstep(0.0, 0.24, vMajor.edge);
      const ridgeMinor = smoothstep(0.0, 0.22, vMinor.edge);
      const h =
        ridgeMajor * (0.52 + crag * 0.32 + detail * 0.16) * (0.78 + vMajor.cellId * 0.28) *
        (0.76 + 0.24 * ridgeMinor);

      const idx = (y << TEX_SHIFT) + x;
      hField[idx] = h;
      // Continuous connected tectonic valley metric (only along major Voronoi plate boundaries)
      const tectonicMask = tileFbm(wx, wy, 48, 577);
      fissureField[idx] = vMajor.edge + (tectonicMask < 0.44 ? 0.08 : 0);
    }
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    const yn = (y + 1) & TEX_MASK;
    for (let x = 0; x < TEX_SIZE; x++) {
      const xn = (x + 1) & TEX_MASK;
      const idx = (y << TEX_SHIFT) + x;
      const hC = hField[idx];
      const hR = hField[(y << TEX_SHIFT) + xn];
      const hD = hField[(yn << TEX_SHIFT) + x];

      const nx = (hC - hR) * 4.2;
      const ny = (hC - hD) * 4.2;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const lDot = Math.max(0.08, (-nx * 0.52 - ny * 0.58 + nz * 0.63) * invLen);

      const fis = fissureField[idx];
      const dampPatch = tileFbm(x, y * 0.7, 24, 593);
      let r: number;
      let g: number;
      let b: number;
      let emit = 0;
      let spec: number;

      if (fis < 0.046) {
        // Deep continuous volcanic fissure with recessed subterranean magma glow
        const core = 1 - fis / 0.046;
        const corePow = core * core;
        r = 52 + corePow * 172;
        g = 12 + corePow * 58;
        b = 8 + corePow * 8;
        emit = (45 + corePow * 165) | 0;
        spec = 24;
      } else {
        // Cavity AO in deep rock crevices + subtle warm magma bounce on immediate fissure lips
        const cavAO = 0.34 + 0.66 * smoothstep(0.04, 0.42, hC);
        const lipWarmth = fis < 0.11 ? Math.pow(1 - (fis - 0.046) / 0.064, 2.2) : 0;
        const base = (24 + lDot * 54) * cavAO;

        r = base * 1.02 + lipWarmth * 44;
        g = base * 0.96 + lipWarmth * 10;
        b = base * 0.98 + lipWarmth * 6;
        emit = (lipWarmth * 28) | 0;

        // Wet condensation sheen on upper-facing basalt rock facets
        const wetness = smoothstep(0.42, 0.75, dampPatch) * clamp01(lDot * 1.25);
        spec = 48 + wetness * 145;
      }

      p.setPixel(x, y, r, g, b, emit, 2.8, spec);
    }
  }

  return p.buildFrame();
}

/**
 * 5 & 15..17. ARMORED_DOOR / KEYCARD DOORS: Heavy Hydraulic Blast Bulkhead (DOOM 3 / Dead Space)
 */
function generateArmoredDoor(isLE: boolean, accent?: Rgb): TextureFrame {
  const p = new PixelPainter(isLE);
  const stripeCol: Rgb = accent
    ? { r: accent.r * 0.76, g: accent.g * 0.76, b: accent.b * 0.76 }
    : { r: 136, g: 95, b: 26 };
  const lockCol: Rgb = accent ?? { r: 58, g: 188, b: 96 };

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 701);
      const grime = tileFbm(x, y, 22, 719);
      const wear = tileRidged(x, y, 14, 727);

      let r = 54 + mGrain * 15 - grime * 13;
      let g = 58 + mGrain * 15 - grime * 12;
      let b = 62 + mGrain * 16 - grime * 11;
      let emit = 0;
      let spec = 98 + mGrain * 34;

      // Heavy dark outer pressure seal gasket
      if (y < 6 || y > 121 || x < 6 || x > 121) {
        r = 24 + mGrain * 7;
        g = 25 + mGrain * 7;
        b = 28 + mGrain * 7;
        spec = 45;
      } else if ((y >= 6 && y <= 17) || (y >= 110 && y <= 121)) {
        // Worn dirty chevron hazard bands
        const dir = x < 64 ? x + y : 127 - x + y;
        const activeStripe = ((dir >> 3) & 1) === 0;
        const chipped = wear > 0.82;
        if (activeStripe && !chipped) {
          const dirt = 0.58 + (1 - grime) * 0.42;
          r = stripeCol.r * dirt;
          g = stripeCol.g * dirt;
          b = stripeCol.b * dirt;
          spec = 54;
          if (accent) emit = 85;
        } else {
          r = 22 + mGrain * 6;
          g = 22 + mGrain * 6;
          b = 25 + mGrain * 6;
          spec = 44;
        }
      } else {
        // Interlocking center hydraulic teeth & seal around x = 62..65
        const dSeam = Math.abs(x - 63.5);
        const ao =
          seamAO(dSeam, 9, 0.52) *
          seamAO(x - 6, 8, 0.42) *
          seamAO(121 - x, 8, 0.42) *
          seamAO(y - 18, 7, 0.42) *
          seamAO(109 - y, 7, 0.42);
        r *= ao;
        g *= ao;
        b *= ao;

        if (x >= 62 && x <= 65) {
          r = 12;
          g = 13;
          b = 15;
          spec = 16;
        } else if (x === 61 || x === 66) {
          r += 24;
          g += 25;
          b += 26;
          spec = 185;
        }

        // Heavy stamped horizontal armor cassettes & hydraulic locking bars
        if (y >= 26 && y <= 101 && x >= 14 && x <= 113 && Math.abs(x - 63.5) > 10) {
          const ly = (y - 26) % 25;
          const panelIdx = ((y - 26) / 25) | 0;
          if (ly === 0 || ly === 24) {
            r *= 0.36;
            g *= 0.36;
            b *= 0.38;
            spec = 20;
          } else if (ly === 1) {
            r += 20;
            g += 21;
            b += 22;
            spec = 175;
          } else if (panelIdx === 1 && ly >= 8 && ly <= 16) {
            // Cylindrical horizontal hydraulic locking piston bar
            const pny = (ly - 12) / 4.5;
            const cyl = Math.sqrt(Math.max(0, 1 - pny * pny));
            r = 38 + cyl * 56 + mGrain * 8;
            g = 41 + cyl * 58 + mGrain * 8;
            b = 45 + cyl * 62 + mGrain * 8;
            spec = 155 + cyl * 60;
          }
        }
      }

      // Central armored lock mechanism housing (x: 50..77, y: 48..79)
      if (x >= 50 && x <= 77 && y >= 48 && y <= 79) {
        const border = x <= 51 || x >= 76 || y <= 49 || y >= 78;
        r = border ? 20 : 38 + mGrain * 8;
        g = border ? 22 : 41 + mGrain * 8;
        b = border ? 25 : 45 + mGrain * 8;
        spec = border ? 140 : 88;

        // Caged armored glass status beacon (preserves clear lock readability with protective iron bars)
        const lx0 = accent ? 55 : 57;
        const lx1 = accent ? 72 : 70;
        const ly0 = accent ? 54 : 57;
        const ly1 = accent ? 73 : 70;
        if (x >= lx0 && x <= lx1 && y >= ly0 && y <= ly1) {
          const cageBar = (y - ly0) % 5 === 0 || x === lx0 || x === lx1 || y === ly0 || y === ly1;
          if (cageBar) {
            r = 22;
            g = 24;
            b = 26;
            emit = 25;
            spec = 135;
          } else {
            const cx = (lx0 + lx1) * 0.5;
            const cy = (ly0 + ly1) * 0.5;
            const glow = Math.max(0.35, 1 - Math.hypot((x - cx) / 9, (y - cy) / 9) * 0.55);
            r = lockCol.r * glow;
            g = lockCol.g * glow;
            b = lockCol.b * glow;
            emit = (175 + glow * 75) | 0;
            spec = 200;
          }
        }
      }

      // Keycard doors: recessed caged vertical armored indicator slits on both leaves
      if (accent && ((x >= 11 && x <= 14) || (x >= 113 && x <= 116)) && y >= 24 && y <= 103) {
        const cage = (y & 7) === 0 || x === 11 || x === 14 || x === 113 || x === 116;
        if (cage) {
          r = 20;
          g = 21;
          b = 24;
          emit = 20;
        } else {
          r = accent.r * 0.88;
          g = accent.g * 0.88;
          b = accent.b * 0.88;
          emit = 205;
          spec = 185;
        }
      }

      p.setPixel(x, y, r, g, b, emit, 2.8, spec);
    }
  }

  for (const rx of [18, 44, 81, 107]) {
    p.drawRivet(rx, 21, 8, rx + 5);
    p.drawRivet(rx, 103, 4, rx + 19);
  }

  return p.buildFrame();
}

/**
 * 6 & 18..20. DOOR_FRAME / KEYCARD JAMBS: Oiled Hydraulic Guide Rail & Caged Security Beacon Jamb
 */
function generateDoorFrame(isLE: boolean, accent?: Rgb): TextureFrame {
  const p = new PixelPainter(isLE);
  const trim: Rgb = accent
    ? { r: accent.r * 0.72, g: accent.g * 0.72, b: accent.b * 0.72 }
    : { r: 132, g: 92, b: 24 };

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 733, true);
      const grime = tileFbm(x, y, 20, 751);

      let r = 48 + mGrain * 12 - grime * 11;
      let g = 51 + mGrain * 12 - grime * 10;
      let b = 55 + mGrain * 13 - grime * 9;
      let emit = 0;
      let spec = 88;

      // Recessed hydraulic guide rail channel (x: 48..79)
      if (x >= 48 && x <= 79) {
        if (accent) {
          // Caged armored security light strip behind heavy horizontal iron ribs
          const rib = (y & 15) <= 2;
          const edge = x <= 50 || x >= 77;
          if (rib || edge) {
            r = 22 + accent.r * 0.14;
            g = 22 + accent.g * 0.14;
            b = 24 + accent.b * 0.14;
            emit = 35;
            spec = 135;
          } else {
            const nx = 1 - Math.abs(x - 63.5) / 14.5;
            const dirt = 0.75 + (1 - grime) * 0.25;
            r = accent.r * (0.58 + 0.42 * nx) * dirt;
            g = accent.g * (0.58 + 0.42 * nx) * dirt;
            b = accent.b * (0.58 + 0.42 * nx) * dirt;
            emit = (165 + nx * 75) | 0;
            spec = 195;
          }
        } else {
          // Oiled mechanical track teeth
          const tooth = (y & 7) < 3 ? 0.36 : 0.58;
          const ao = seamAO(x - 48, 6, 0.5) * seamAO(79 - x, 6, 0.5);
          r *= tooth * ao;
          g *= tooth * ao;
          b *= tooth * ao;
          spec = 140;
        }
      } else if ((x >= 36 && x <= 44) || (x >= 83 && x <= 91)) {
        const stripe = ((y >> 3) & 1) === 0;
        const dirt = 0.56 + (1 - grime) * 0.44;
        if (stripe) {
          r = trim.r * dirt;
          g = trim.g * dirt;
          b = trim.b * dirt;
          if (accent) emit = 75;
        } else {
          r = 22;
          g = 22;
          b = 24;
        }
        spec = 50;
      }

      p.setPixel(x, y, r, g, b, emit, 2.8, spec);
    }
  }
  return p.buildFrame();
}

/**
 * 21. LAB_WALL: Corrupted Delta Bio-Containment / Cryo Morgue Bulkhead (DOOM 3 / Dead Space Medical)
 * Cold tarnished surgical steel, condensation streaks, aged flickering cyan tube with burnt ends,
 * and murky amniotic specimen tanks with suspended organic tissue shadow & cracked glass.
 */
function generateLabWall(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 2101);
      const stain = tileFbm(x * 1.4, y * 0.45, 22, 2113);
      let r = 38 + mGrain * 10 - stain * 11;
      let g = 43 + mGrain * 10 - stain * 10;
      let b = 47 + mGrain * 11 - stain * 9;
      let emit = 0;
      let spec = 92;

      const dSeam = Math.min(x, TEX_SIZE - 1 - x, Math.abs(x - 64), y, Math.abs(y - 86));
      const ao = seamAO(dSeam, 6, 0.45);
      r *= ao;
      g *= ao;
      b *= ao;

      if (x === 0 || x === 64 || y === 0 || y === 86) {
        r = 14;
        g = 16;
        b = 18;
        spec = 16;
      } else if (x === 1 || x === 65 || y === 1 || y === 87) {
        r += 16;
        g += 18;
        b += 20;
        spec = 165;
      }

      // Aged cold clinical fluorescent tube (y: 15..20) with blackened cathode ends
      if (y >= 15 && y <= 20 && x >= 8 && x <= 119 && Math.abs(x - 64) > 3) {
        if (y === 15 || y === 20) {
          r = 18;
          g = 22;
          b = 25;
        } else {
          const panelLocalX = x < 64 ? (x - 8) / 52 : (x - 68) / 51;
          const endBurn = Math.sin(clamp01(panelLocalX) * Math.PI);
          const ballastFactor = 0.35 + 0.65 * Math.pow(endBurn, 0.55);
          const core = y === 17 || y === 18;
          r = (core ? 112 : 46) * ballastFactor;
          g = (core ? 176 : 108) * ballastFactor;
          b = (core ? 172 : 106) * ballastFactor;
          emit = ((core ? 215 : 135) * ballastFactor) | 0;
          spec = 185;
        }
      }

      // Twin reinforced bio-specimen windows (x: 14..50 & 77..113, y: 29..76)
      const inLeftTank = x >= 14 && x <= 50 && y >= 29 && y <= 76;
      const inRightTank = x >= 77 && x <= 113 && y >= 29 && y <= 76;
      if (inLeftTank || inRightTank) {
        const tx0 = inLeftTank ? 14 : 77;
        const tx1 = inLeftTank ? 50 : 113;
        const border = x <= tx0 + 1 || x >= tx1 - 1 || y <= 30 || y >= 75;
        if (border) {
          r = 18;
          g = 21;
          b = 24;
          emit = 0;
          spec = 115;
        } else {
          const cx = (tx0 + tx1) * 0.5;
          const cy = 52.5;
          const fluid = tileFbm(x, y * 1.4, 16, inLeftTank ? 2129 : 2143);
          const glassVignette = clamp01(1 - Math.hypot((x - cx) / 21, (y - cy) / 27) * 0.55);

          // Submerged dark biological specimen silhouette suspended in murky preservative fluid
          const orgWave = Math.sin(y * 0.19 + (inLeftTank ? 0.4 : 2.1)) * 3.2;
          const orgDist = Math.hypot((x - cx - orgWave) / 7.5, (y - cy) / 14.5);
          const inSpecimen = orgDist < 1.0 + (fluid - 0.5) * 0.35;

          if (inSpecimen) {
            const coreDark = 0.35 + 0.65 * orgDist;
            r = (26 + fluid * 18) * coreDark;
            g = (28 + fluid * 24) * coreDark;
            b = (24 + fluid * 18) * coreDark;
            emit = (36 + fluid * 34) | 0;
          } else {
            r = (14 + fluid * 20) * glassVignette;
            g = (44 + fluid * 50) * glassVignette;
            b = (38 + fluid * 40) * glassVignette;
            emit = ((68 + fluid * 62) * glassVignette) | 0;
          }

          // Fine micro-bubbles & diagonal cracked glass hairline
          const crack = inRightTank && Math.abs((x - 86) * 0.85 - (y - 38)) < 0.7 && y >= 36 && y <= 66;
          if (crack) {
            r += 58;
            g += 68;
            b += 68;
            emit = Math.max(emit, 115);
          } else if (hash2D(x, y, 2161) > 0.988) {
            r = 105;
            g = 158;
            b = 142;
            emit = 175;
          }
          spec = 215; // Wet glass reflection
        }
      }

      // Stained lower exhaust louvers (y: 94..118)
      if (y >= 94 && y <= 118 && x >= 10 && x <= 117 && Math.abs(x - 64) > 5) {
        const slot = (y - 94) % 4;
        if (slot === 0 || slot === 1) {
          r = 10;
          g = 11;
          b = 13;
          spec = 12;
        } else if (slot === 2) {
          r *= 0.75;
          g *= 0.75;
          b *= 0.78;
        }
      }

      p.setPixel(x, y, r, g, b, emit, 2.6, spec);
    }
  }

  for (const rx of [6, 56, 70, 119]) {
    p.drawRivet(rx, 6, 7, rx + 71);
    p.drawRivet(rx, 79, 5, rx + 97);
  }
  return p.buildFrame();
}

/**
 * 22. OBSIDIAN: Abyssal Fractured Volcanic Glass Masonry with Bleeding Arterial Fissures
 */
function generateObsidian(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  const hField = new Float32Array(TEX_SIZE * TEX_SIZE);
  const veinField = new Float32Array(TEX_SIZE * TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    const row = (y / 32) | 0;
    const offset = (row & 1) * 32;
    for (let x = 0; x < TEX_SIZE; x++) {
      const sx = (x + offset) & TEX_MASK;
      const lx = sx & 63;
      const ly = y & 31;
      const v = tileVoronoi(x, y, 6, 2201);
      const conch = tileRidged(x, y, 16, 2213);

      const mortar = smoothstep(0.5, 3.0, Math.min(lx, 63 - lx, ly, 31 - ly));
      hField[(y << TEX_SHIFT) + x] = mortar * (0.55 + conch * 0.35 + v.f1 * 0.25);
      veinField[(y << TEX_SHIFT) + x] = mortar > 0.4 ? v.edge : 1.0;
    }
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    const yn = (y + 1) & TEX_MASK;
    for (let x = 0; x < TEX_SIZE; x++) {
      const xn = (x + 1) & TEX_MASK;
      const idx = (y << TEX_SHIFT) + x;
      const hC = hField[idx];
      const nx = (hC - hField[(y << TEX_SHIFT) + xn]) * 4.5;
      const ny = (hC - hField[(yn << TEX_SHIFT) + x]) * 4.5;
      const lDot = clamp01(0.45 + nx * 0.65 + ny * 0.65);
      const vein = veinField[idx];

      let r = (12 + lDot * 26) * (0.4 + 0.6 * hC);
      let g = (11 + lDot * 20) * (0.4 + 0.6 * hC);
      let b = (15 + lDot * 28) * (0.4 + 0.6 * hC);
      let emit = 0;
      let spec = hC < 0.2 ? 18 : 145 + lDot * 85; // Sharp volcanic glass glint

      if (vein < 0.042) {
        const vt = 1 - vein / 0.042;
        const vp = vt * vt;
        r = 55 + vp * 145;
        g = 6 + vp * 18;
        b = 10 + vp * 18;
        emit = (65 + vp * 165) | 0;
        spec = 160;
      }

      p.setPixel(x, y, r, g, b, emit, 2.5, spec);
    }
  }
  return p.buildFrame();
}

/**
 * 23. PORTAL_WALL: 8-Frame Animated Abyssal Dimensional Rift (ZERO pink/fuchsia/arcade spiral!)
 * Fractured obsidian tear rimmed with pulsing biomechanical visceral flesh, dark arterial veins,
 * and a distorted pitch-black abyssal void cracked by deep blood-crimson filaments.
 */
function generatePortalFrames(isLE: boolean, frameCount = 8): TextureFrame[] {
  const frames: TextureFrame[] = [];

  for (let f = 0; f < frameCount; f++) {
    const phase = (f / frameCount) * Math.PI * 2;
    const pulse = Math.sin(phase);
    const pulse2 = Math.cos(phase * 2);
    const flowY = Math.round((f / frameCount) * TEX_SIZE);
    const p = new PixelPainter(isLE);

    for (let y = 0; y < TEX_SIZE; y++) {
      const ny = (y - 63.5) / 56;
      for (let x = 0; x < TEX_SIZE; x++) {
        const nx = (x - 63.5) / 46;

        // Domain-warped coordinates create a jagged vertical tear rather than a round pinwheel
        const warpA = (tileFbm(x, (y + flowY) & TEX_MASK, 24, 2301) - 0.5) * 0.42;
        const warpB = (tileRidged((x + Math.round(pulse * 3) + TEX_SIZE) & TEX_MASK, y, 16, 2323) - 0.5) * 0.34;

        // Vertical slit geometry: narrower horizontally, tapering to jagged points top & bottom
        const slitWidth = Math.max(0.06, (1 - ny * ny * 0.86) * (0.52 + pulse * 0.045));
        const riftMetric = Math.abs(nx + warpA * 0.65) / slitWidth + Math.abs(ny) * 0.32 + warpB * 0.38;

        let r: number;
        let g: number;
        let b: number;
        let emit = 0;
        let spec = 40;

        if (riftMetric > 1.24) {
          // OUTER ZONE: Shattered black volcanic obsidian crags with bleeding crimson veins
          const v = tileVoronoi(x, y, 7, 2341);
          const rock = tileRidged(x, y, 16, 2357);
          const rimProx = clamp01(1 - (riftMetric - 1.24) * 1.6);

          r = 12 + rock * 20 + rimProx * 18;
          g = 10 + rock * 14;
          b = 13 + rock * 18;
          spec = 165;

          if (v.edge < 0.048 + rimProx * 0.028) {
            const vt = 1 - v.edge / (0.048 + rimProx * 0.028);
            const beat = 0.72 + 0.28 * Math.sin(phase - riftMetric * 3);
            r = 48 + vt * 138 * beat;
            g = 5 + vt * 18 * beat;
            b = 8 + vt * 16 * beat;
            emit = (65 + vt * 160 * beat) | 0;
          }
        } else if (riftMetric > 0.72) {
          // MIDDLE ZONE: Pulsing wet biomechanical flesh, stretched tendons & arterial cartilage
          const bandT = (riftMetric - 0.72) / 0.52;
          const wx = (x + Math.round(pulse * 2 * (1 - bandT)) + TEX_SIZE) & TEX_MASK;
          const wy = (y + Math.round(pulse2 * 2) + TEX_SIZE) & TEX_MASK;
          const sinew = tileRidged(wx, wy, 12, 2371);
          const bio = tileFbm(wx, wy, 18, 2383);
          const throb = 0.78 + 0.22 * Math.sin(phase * 2 - bandT * 4.5);

          // Dark wet oxblood tissue with pale-crimson stretched tendons & charred recesses
          const fold = Math.pow(sinew, 1.35) * throb;
          r = (26 + fold * 104 + bio * 24) * (0.55 + 0.45 * (1 - bandT * 0.4));
          g = (5 + fold * 17 + bio * 5) * 0.85;
          b = (7 + fold * 20 + bio * 7) * 0.85;
          emit = (38 + fold * 135) | 0;
          spec = 225; // Wet glistening organic tissue under flashlight!
        } else {
          // INNER RIFT CORE: Distorted pitch-black abyssal void & deep blood-crimson energy filaments
          const coreT = clamp01(1 - riftMetric / 0.72);
          const distortX = (x + Math.round(Math.sin(y * 0.11 + phase) * 5) + TEX_SIZE) & TEX_MASK;
          const distortY = (y + flowY) & TEX_MASK;
          const filament = tileRidged(distortX, distortY, 16, 2399);
          const deepCloud = tileFbm(distortX, (TEX_SIZE - distortY) & TEX_MASK, 28, 2411);

          // Lip rim burning dark crimson before plunging into pitch-black abyss
          const innerLip = Math.pow(1 - coreT, 2.6);
          const veinArc = filament > 0.82 ? Math.pow((filament - 0.82) / 0.18, 1.6) : 0;

          r = 3 + deepCloud * 14 * (1 - coreT * 0.7) + innerLip * 135 + veinArc * 175;
          g = 1 + innerLip * 14 + veinArc * 22;
          b = 2 + deepCloud * 6 * (1 - coreT * 0.7) + innerLip * 16 + veinArc * 20;
          emit = clampByte(18 + innerLip * 185 + veinArc * 235);
          spec = 30;
        }

        p.setPixel(x, y, r, g, b, emit, 2.2, spec);
      }
    }
    frames.push(p.buildFrame());
  }
  return frames;
}

/**
 * 24/25. EXIT_SWITCH: Heavy Cast-Iron Airlock Breaker Panel (OFF = blood-red beacon, ON = phosphor-emerald)
 */
function generateExitSwitch(isLE: boolean, on: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 2401);
      const grime = tileFbm(x, y, 20, 2417);
      let r = 52 + mGrain * 13 - grime * 12;
      let g = 56 + mGrain * 13 - grime * 11;
      let b = 60 + mGrain * 14 - grime * 10;
      let spec = 92;

      // Worn dirty hazard side borders
      if (x < 10 || x > 117) {
        const stripe = ((x + y) >> 3) & 1;
        const dirt = 0.56 + (1 - grime) * 0.44;
        r = stripe ? 22 : 134 * dirt;
        g = stripe ? 22 : 92 * dirt;
        b = stripe ? 24 : 24 * dirt;
        spec = 48;
      }

      // Ambient occlusion around central cast-iron breaker box (x: 30..97, y: 18..110)
      const boxDist = Math.max(30 - x, x - 97, 18 - y, y - 110);
      if (boxDist > 0) {
        const ao = seamAO(boxDist, 8, 0.55);
        r *= ao;
        g *= ao;
        b *= ao;
      }

      p.setPixel(x, y, r, g, b, 0, 2.8, spec);
    }
  }

  // Heavy cast-iron breaker housing (x: 30..97, y: 18..110)
  for (let y = 18; y <= 110; y++) {
    for (let x = 30; x <= 97; x++) {
      const g = metalMicroGrain(x, y, 2437) * 9;
      const border = x <= 31 || x >= 96 || y <= 19 || y >= 109;
      const hi = x === 32 || y === 20;
      let c = border ? 18 : hi ? 56 : 34;
      p.setPixel(x, y, c + g, c + 2 + g, c + 5 + g, 0, 2.2, hi ? 165 : 78);
    }
  }

  // Caged armored status beacon (y: 25..41, x: 48..79)
  const lamp: Rgb = on ? { r: 62, g: 205, b: 102 } : { r: 215, g: 34, b: 26 };
  for (let y = 25; y <= 41; y++) {
    for (let x = 48; x <= 79; x++) {
      const cage = x === 48 || x === 79 || y === 25 || y === 41 || x === 63 || x === 64 || y === 33;
      if (cage) {
        p.setPixel(x, y, 20, 22, 24, 30, 1, 140);
      } else {
        const d = Math.hypot((x - 63.5) / 15, (y - 33) / 8);
        const core = clamp01(1 - d * 0.65);
        p.setPixel(
          x,
          y,
          lamp.r * (0.55 + 0.45 * core) + core * 35,
          lamp.g * (0.55 + 0.45 * core) + core * 35,
          lamp.b * (0.55 + 0.45 * core) + core * 35,
          (175 + core * 80) | 0,
          1.5,
          205
        );
      }
    }
  }

  // Deep mechanical lever slot (x: 59..68, y: 48..98)
  for (let y = 48; y <= 98; y++) {
    for (let x = 59; x <= 68; x++) {
      const edge = x === 59 || x === 68;
      p.setPixel(x, y, edge ? 24 : 8, edge ? 26 : 9, edge ? 28 : 11, 0, 1, edge ? 120 : 10);
    }
  }

  // Steel lever shaft + heavy worn grip bar
  const knobY = on ? 86 : 52;
  const anchorY = 73;
  const y0 = Math.min(anchorY, knobY);
  const y1 = Math.max(anchorY, knobY);
  for (let y = y0; y <= y1; y++) {
    for (let x = 61; x <= 66; x++) {
      const cyl = 1 - Math.abs(x - 63.5) / 3.2;
      p.setPixel(x, y, 65 + cyl * 75, 68 + cyl * 78, 74 + cyl * 82, 0, 1.5, 190);
    }
  }
  // Drop shadow under throw-handle
  for (let y = knobY + 5; y <= knobY + 13; y++) {
    for (let x = 47; x <= 82; x++) {
      p.multiplyAO(x, y, 0.48);
    }
  }
  // Heavy rubberized red-iron throw handle
  for (let y = knobY - 4; y <= knobY + 8; y++) {
    for (let x = 46; x <= 81; x++) {
      const ny = (y - (knobY + 2)) / 6.5;
      const cyl = Math.sqrt(Math.max(0.1, 1 - ny * ny));
      const grip = ((x >> 2) & 1) === 0 ? 0.9 : 1.05;
      p.setPixel(
        x,
        y,
        (72 + cyl * 86) * grip,
        (20 + cyl * 22) * grip,
        (18 + cyl * 20) * grip,
        18,
        2.0,
        115
      );
    }
  }

  // Dim lower status stencil ticks
  for (let x = 40; x <= 87; x++) {
    if ((x & 7) < 5) {
      p.setPixel(x, 103, lamp.r * 0.68, lamp.g * 0.68, lamp.b * 0.68, 155, 0, 120);
      p.setPixel(x, 104, lamp.r * 0.55, lamp.g * 0.55, lamp.b * 0.55, 130, 0, 120);
    }
  }

  for (const rx of [34, 92]) {
    p.drawRivet(rx, 22, 6, rx + 3);
    p.drawRivet(rx, 104, 3, rx + 9);
  }
  return p.buildFrame();
}

/**
 * Derives a 128x128 secret sliding-wall variant with subtle realistic environmental tells:
 * a faint recessed draft-soot hairline seam and tiny scratched survival tally marks near the lower corner.
 */
function deriveSecretVariant(base: TextureFrame, isLE: boolean, glyph: Rgb): TextureFrame {
  const p = cloneFrameToPainter(base, isLE);

  // Hint 1: subtle recessed panel draft gap (offset 14px from edges) with soft AO
  const m0 = 14;
  const m1 = TEX_SIZE - 14;
  for (let i = m0; i <= m1; i++) {
    p.multiplyAO(i, m0, 0.66);
    p.multiplyAO(i, m0 + 1, 0.82);
    p.multiplyAO(i, m1, 0.64);
    p.multiplyAO(i, m1 - 1, 0.82);
    p.multiplyAO(m0, i, 0.66);
    p.multiplyAO(m0 + 1, i, 0.82);
    p.multiplyAO(m1, i, 0.64);
    p.multiplyAO(m1 - 1, i, 0.82);
  }

  // Hint 2: three small knife-scratched tally marks near lower-right corner
  for (let k = 0; k < 3; k++) {
    const bx = 97 + k * 4;
    for (let j = 0; j < 10; j++) {
      const gx = bx + (j >> 3);
      const gy = 97 + j;
      p.blendPixel(gx, gy, glyph.r * 0.85, glyph.g * 0.85, glyph.b * 0.85, 0.48, 45, 190);
      p.multiplyAO(gx + 1, gy, 0.62);
    }
  }
  return p.buildFrame();
}

/**
 * 7. TERMINAL_WALL: Corrupted UAC Tactical Console with Dusty Curved CRT Monitors & Exposed Wiring
 */
function generateTerminalWall(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 222);
      const grime = tileFbm(x, y, 20, 239);
      let r = 54 + mGrain * 13 - grime * 12;
      let g = 58 + mGrain * 13 - grime * 11;
      let b = 62 + mGrain * 14 - grime * 10;
      let emit = 0;
      let spec = 94;

      // Recessed console housing bezel (x: 8..119, y: 14..113)
      if (x >= 8 && x <= 119 && y >= 14 && y <= 113) {
        const ao =
          seamAO(x - 8, 7, 0.5) *
          seamAO(119 - x, 7, 0.5) *
          seamAO(y - 14, 7, 0.5) *
          seamAO(113 - y, 7, 0.5);
        r = (34 + mGrain * 8 - grime * 8) * ao;
        g = (37 + mGrain * 8 - grime * 8) * ao;
        b = (41 + mGrain * 9 - grime * 7) * ao;
        spec = 76;
      }

      // Main Aged Phosphor-Green CRT Monitor (x: 14..75, y: 20..73)
      if (x >= 14 && x <= 75 && y >= 20 && y <= 73) {
        const bezel = x <= 15 || x >= 74 || y <= 21 || y >= 72;
        if (bezel) {
          r = 14;
          g = 16;
          b = 18;
          spec = 110;
        } else {
          const nx = (x - 44.5) / 30;
          const ny = (y - 46.5) / 26;
          const crtCurve = clamp01(1 - (nx * nx + ny * ny) * 0.44);
          const scanline = (y & 1) === 0 ? 1.0 : 0.68;
          const smudge = 0.8 + (1 - grime) * 0.2;

          const grid = (x - 16) % 12 === 0 || (y - 22) % 12 === 0;
          const waveY =
            46 +
            Math.sin((x - 16) * 0.19) * 11 +
            Math.cos((x - 16) * 0.08) * 4 +
            (hash2D(x, 1, 251) - 0.5) * 2.2;
          const dWave = Math.abs(y - waveY);

          if (dWave < 1.35) {
            const wInt = (1 - dWave / 1.35) * scanline * crtCurve * smudge;
            r = 55 + wInt * 80;
            g = 115 + wInt * 125;
            b = 65 + wInt * 65;
            emit = (175 + wInt * 80) | 0;
          } else if (grid) {
            const k = scanline * crtCurve * smudge;
            r = 18 * k;
            g = 86 * k;
            b = 42 * k;
            emit = (125 * k) | 0;
          } else {
            const k = scanline * crtCurve * smudge;
            r = 8 * k;
            g = 42 * k;
            b = 21 * k;
            emit = (88 * k) | 0;
          }
          spec = 215; // Curved CRT glass reflection
        }
      }

      // Secondary Oxidized Amber Diagnostic Display (x: 80..113, y: 20..73)
      if (x >= 80 && x <= 113 && y >= 20 && y <= 73) {
        const bezel = x <= 81 || x >= 112 || y <= 21 || y >= 72;
        if (bezel) {
          r = 16;
          g = 14;
          b = 13;
          spec = 105;
        } else {
          const nx = (x - 96.5) / 16;
          const ny = (y - 46.5) / 26;
          const crtCurve = clamp01(1 - (nx * nx + ny * ny) * 0.42);
          const scanline = (y & 1) === 0 ? 1.0 : 0.7;
          const rowIdx = ((y - 24) / 6) | 0;
          const barLen = 8 + ((rowIdx * 11 + 5) % 19);
          const inText = (y - 24) % 6 < 3 && x - 84 >= 0 && x - 84 < barLen && (x - 84) % 5 !== 4;

          if (inText) {
            const isAlertRow = rowIdx === 1 || rowIdx === 5;
            r = (isAlertRow ? 225 : 205) * scanline * crtCurve;
            g = (isAlertRow ? 58 : 128) * scanline * crtCurve;
            b = (isAlertRow ? 32 : 28) * scanline * crtCurve;
            emit = (210 * crtCurve) | 0;
          } else {
            r = 44 * scanline * crtCurve;
            g = 24 * scanline * crtCurve;
            b = 8 * scanline * crtCurve;
            emit = (85 * crtCurve) | 0;
          }
          spec = 210;
        }
      }

      // Lower slanted mechanical keypad & pried service hatch with exposed cables (x: 14..113, y: 79..107)
      if (x >= 14 && x <= 113 && y >= 79 && y <= 107) {
        if (x === 14 || x === 113 || y === 79 || y === 107) {
          r = 16;
          g = 18;
          b = 20;
        } else if (x >= 84 && y >= 85) {
          // Open damaged wiring cavity
          r = 10;
          g = 10;
          b = 12;
          spec = 20;
          const wire1 = Math.abs(y - (92 + Math.sin(x * 0.22) * 3));
          const wire2 = Math.abs(y - (99 + Math.cos(x * 0.18) * 3));
          if (wire1 < 1.3) {
            r = 115;
            g = 26;
            b = 22;
            spec = 130;
          } else if (wire2 < 1.3) {
            r = 98;
            g = 76;
            b = 24;
            spec = 130;
          }
        } else if (x % 9 >= 2 && x % 9 <= 6 && (y >= 84 && y <= 88 || y >= 94 && y <= 98)) {
          if (y <= 88 && x >= 20 && x <= 24) {
            r = 210;
            g = 38;
            b = 30;
            emit = 210;
          } else if (y <= 88 && x >= 29 && x <= 33) {
            r = 58;
            g = 185;
            b = 82;
            emit = 195;
          } else {
            r = 78 + mGrain * 10;
            g = 82 + mGrain * 10;
            b = 86 + mGrain * 10;
            spec = 135;
          }
        }
      }

      p.setPixel(x, y, r, g, b, emit, 2.6, spec);
    }
  }

  for (const rx of [10, 114]) {
    p.drawRivet(rx, 16, 8, rx + 41);
    p.drawRivet(rx, 108, 4, rx + 59);
  }
  return p.buildFrame();
}

/**
 * 8. GRATE_WALL: Heavy Rusted Industrial Iron Rebar & Mesh Lattice (See-Through Transparent)
 */
function generateGrateWall(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const outerFrame = x < 8 || x >= 120 || y < 10 || y >= 118;
      const crossBrace = y >= 60 && y <= 67;
      const barLocal = x & 15;
      const verticalBar = barLocal >= 6 && barLocal <= 9;
      // Rusted horizontal tie-wire every 24px (with an organic snapped section in lower-right)
      const brokenGap = y === 96 && x >= 82 && x <= 93;
      const thinWire = !brokenGap && y % 24 === 0 && ((x + (y >> 3)) & 1) === 0;

      if (!outerFrame && !crossBrace && !verticalBar && !thinWire) {
        p.setTransparent(x, y);
        continue;
      }

      const rust = tileFbm(x, y, 10, 848);
      const mGrain = metalMicroGrain(x, y, 863, verticalBar);
      let r = 52 + rust * 46 + mGrain * 12;
      let g = 49 + rust * 14 + mGrain * 11;
      let b = 48 + rust * 4 + mGrain * 11;
      let spec = 95 * (1 - rust * 0.55) + 35;

      if (verticalBar && !outerFrame && !crossBrace) {
        // 3D cylindrical rebar shading + bright scratched iron highlight edge
        const nx = (barLocal - 7.5) / 2.2;
        const cyl = Math.sqrt(Math.max(0.08, 1 - nx * nx));
        const glint = barLocal === 6 ? 26 : 0;
        r = r * (0.42 + 0.78 * cyl) + glint;
        g = g * (0.42 + 0.78 * cyl) + glint;
        b = b * (0.42 + 0.78 * cyl) + glint;
        if (barLocal === 6) spec = 195;
        // AO where bars meet horizontal crossBrace and outerFrame
        const jointDist = Math.min(
          Math.abs(y - 10),
          Math.abs(y - 59),
          Math.abs(y - 68),
          Math.abs(y - 117)
        );
        const ao = seamAO(jointDist, 5, 0.48);
        r *= ao;
        g *= ao;
        b *= ao;
      } else if (crossBrace || outerFrame) {
        if (y === 10 || y === 60 || x === 8) {
          r += 20;
          g += 20;
          b += 22;
          spec = 175;
        } else if (y === 117 || y === 67 || x === 119) {
          r *= 0.48;
          g *= 0.48;
          b *= 0.5;
        }
      }

      p.setPixel(x, y, r, g, b, 0, 2.5, spec);
    }
  }

  for (const rx of [2, 62, 121]) {
    p.drawRivet(rx, 3, 5, rx + 13);
    p.drawRivet(rx, 120, 2, rx + 29);
  }
  return p.buildFrame();
}

/**
 * 9. LAVA: 8-Frame Seamless Viscous Molten Magma & Charred Basalt Slag Crust
 */
function generateLavaFrames(isLE: boolean, frameCount = 8): TextureFrame[] {
  const frames: TextureFrame[] = [];
  for (let f = 0; f < frameCount; f++) {
    const phase = (f / frameCount) * Math.PI * 2;
    const shiftX = Math.round(Math.cos(phase) * 5);
    const shiftY = Math.round((f / frameCount) * TEX_SIZE);
    const p = new PixelPainter(isLE);

    for (let y = 0; y < TEX_SIZE; y++) {
      const sy = (y + shiftY) & TEX_MASK;
      const waveX = Math.round(Math.sin(phase + y * 0.05) * 6);
      for (let x = 0; x < TEX_SIZE; x++) {
        const sx = (x + shiftX + TEX_SIZE) & TEX_MASK;
        const wx = (x + waveX + TEX_SIZE) & TEX_MASK;

        const vor = tileVoronoi(sx, sy, 6, 1993, phase);
        const flow = tileFbm(wx, sy, 18, 2025);
        const slag = tileRidged(sx, sy, 12, 2039);

        const heat = clamp01((1 - vor.edge * 2.15) * 0.76 + flow * 0.36 - slag * 0.12);
        let r: number;
        let g: number;
        let b: number;
        let emit: number;
        let spec = 30;

        if (heat > 0.78) {
          // Thin searing magma core veins
          const t = (heat - 0.78) / 0.22;
          r = 225 + t * 30;
          g = 115 + t * 95;
          b = 18 + t * 48;
          emit = 250;
        } else if (heat > 0.44) {
          // Viscous deep arterial-orange molten rock
          const t = (heat - 0.44) / 0.34;
          r = 120 + t * 105;
          g = 20 + t * 95;
          b = 6 + t * 12;
          emit = (145 + t * 100) | 0;
        } else {
          // Cooling charred black-umber basalt slag crust plates floating on magma
          const t = heat / 0.44;
          r = 22 + slag * 16 + t * 82;
          g = 12 + slag * 10 + t * 10;
          b = 12 + slag * 10 + t * 4;
          emit = (22 + t * 105) | 0;
          spec = 68;
        }

        p.setPixel(x, y, r, g, b, emit, 3.2, spec);
      }
    }
    frames.push(p.buildFrame());
  }
  return frames;
}

/**
 * 10. ACID: 8-Frame Seamless Murky Bio-Industrial Toxic Sludge & Oily Chemical Scum
 */
function generateAcidFrames(isLE: boolean, frameCount = 8): TextureFrame[] {
  const frames: TextureFrame[] = [];
  for (let f = 0; f < frameCount; f++) {
    const phase = (f / frameCount) * Math.PI * 2;
    const flow = Math.round((f / frameCount) * TEX_SIZE);
    const p = new PixelPainter(isLE);

    for (let y = 0; y < TEX_SIZE; y++) {
      const wy = (y + flow) & TEX_MASK;
      const rowWarp = Math.round(Math.sin(y * 0.098 + phase) * 5);
      for (let x = 0; x < TEX_SIZE; x++) {
        const wx = (x + rowWarp + TEX_SIZE) & TEX_MASK;

        const base = tileFbm(wx, wy, 18, 550);
        const scum = tileRidged(wx, wy, 14, 569);
        const vor = tileVoronoi(wx, wy, 7, 777, phase);

        const bubbleRim = vor.f1 > 0.105 && vor.f1 < 0.165;
        const bubbleCore = vor.f1 <= 0.105;
        const glow = clamp01(base * 0.68 + scum * 0.24 + (1 - vor.f1) * 0.22);

        let r: number;
        let g: number;
        let b: number;
        let emit: number;
        let spec = 175; // Wet oily liquid surface sheen

        if (bubbleRim) {
          r = 126;
          g = 168;
          b = 62;
          emit = 195;
          spec = 235;
        } else if (bubbleCore) {
          r = 46;
          g = 72;
          b = 26;
          emit = 115;
          spec = 210;
        } else if (glow > 0.62) {
          const t = (glow - 0.62) / 0.38;
          r = 52 + t * 64;
          g = 96 + t * 66;
          b = 24 + t * 28;
          emit = (125 + t * 65) | 0;
        } else {
          const t = glow / 0.62;
          r = 14 + t * 34;
          g = 28 + t * 62;
          b = 12 + t * 12;
          emit = (48 + t * 70) | 0;
        }

        p.setPixel(x, y, r, g, b, emit, 3.0, spec);
      }
    }
    frames.push(p.buildFrame());
  }
  return frames;
}

/**
 * 11. FLOOR_METAL: Heavy Bolted Diamond-Tread Industrial Decking with Grease, Rust & Scuffed Steel Glint
 */
function generateFloorMetal(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 910);
      const grime = tileFbm(x, y, 22, 929);
      const rust = tileFbm(x, y, 16, 947);

      let r = 48 + mGrain * 12 - grime * 14;
      let g = 51 + mGrain * 12 - grime * 13;
      let b = 55 + mGrain * 13 - grime * 12;
      let spec = 72;

      if (rust > 0.61) {
        const rt = clamp01((rust - 0.61) * 2.7);
        r = r * (1 - rt) + 74 * rt;
        g = g * (1 - rt) + 38 * rt;
        b = b * (1 - rt) + 23 * rt;
        spec *= 1 - rt * 0.65;
      }

      // 64x64 deck plate joints (2x2 plates per 128x128 tile)
      const lx = x & 63;
      const ly = y & 63;
      const dSeam = Math.min(lx, 63 - lx, ly, 63 - ly);
      const ao = seamAO(dSeam, 6, 0.48);
      r *= ao;
      g *= ao;
      b *= ao;

      if (lx === 0 || ly === 0) {
        r = 12;
        g = 13;
        b = 15;
        spec = 14;
      } else if (lx === 1 || ly === 1) {
        r += 16;
        g += 17;
        b += 19;
        spec = 165;
      } else if (lx === 63 || ly === 63) {
        r *= 0.56;
        g *= 0.56;
        b *= 0.58;
      } else if (dSeam > 4) {
        // Raised alternating diamond-plate lugs (8x8 subcells)
        const cellParity = (((x >> 3) + (y >> 3)) & 1) === 0;
        const cx = (x & 7) - 3.5;
        const cy = (y & 7) - 3.5;
        const lug = cellParity
          ? Math.abs(cx - cy) < 1.35 && Math.abs(cx + cy) < 3.6
          : Math.abs(cx + cy) < 1.35 && Math.abs(cx - cy) < 3.6;

        if (lug) {
          const bevel = cx + cy < 0 ? 15 : -8;
          r += bevel;
          g += bevel;
          b += bevel + 1;
          spec = 175; // Bare scuffed metal tread catches close flashlight!
        }
      }

      p.setPixel(x, y, r, g, b, 0, 2.8, spec);
    }
  }

  for (const bx of [5, 58, 69, 122]) {
    for (const by of [5, 58, 69, 122]) {
      p.drawRivet(bx, by, 0, bx * 7 + by);
    }
  }
  return p.buildFrame();
}

/**
 * 12. FLOOR_GRATE: Rusted Serrated Steel Catwalk Grating over Damp Sump & Corroded Sub-Floor Pipes
 */
function generateFloorGrate(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const lx = x & 63;
      const ly = y & 63;
      const frame = lx < 5 || lx >= 59 || ly < 5 || ly >= 59;
      const hole = !frame && (x & 7) >= 2 && (x & 7) <= 5 && (y & 7) >= 2 && (y & 7) <= 5;

      if (hole) {
        // Dark sump cavity underneath with corroded sub-floor pipe & stagnant puddle sheen
        const inSubPipe = x >= 38 && x <= 54;
        if (inSubPipe) {
          const pnx = (x - 46) / 8.5;
          const cyl = Math.sqrt(Math.max(0, 1 - pnx * pnx));
          p.setPixel(x, y, 14 + cyl * 24, 13 + cyl * 18, 13 + cyl * 16, 0, 1.8, 65);
        } else {
          const sump = tileFbm(x, y, 20, 1201);
          p.setPixel(x, y, 6 + sump * 6, 7 + sump * 6, 8 + sump * 7, 0, 1.5, 85);
        }
      } else {
        const mGrain = metalMicroGrain(x, y, 303);
        const rust = tileFbm(x, y, 12, 317);
        const hi = !frame && ((x & 7) === 1 || (y & 7) === 1) ? 16 : 0;
        const sh = !frame && ((x & 7) === 6 || (y & 7) === 6) ? -14 : 0;

        let r = 56 + mGrain * 11 + hi + sh + rust * 24;
        let g = 58 + mGrain * 11 + hi + sh - rust * 4;
        let b = 61 + mGrain * 12 + hi + sh - rust * 14;
        const spec = hi > 0 ? 185 : 95 * (1 - rust * 0.45);
        p.setPixel(x, y, r, g, b, 0, 2.6, spec);
      }
    }
  }
  return p.buildFrame();
}

/**
 * 13. FLOOR_STONE: Damp Fractured Volcanic Flagstones & Compacted Ash Regolith
 */
function generateFloorStone(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);
  const hField = new Float32Array(TEX_SIZE * TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const vor = tileVoronoi(x, y, 5, 1212);
      const grit = tileFbm(x, y, 10, 1414);
      const crack = smoothstep(0.0, 0.12, vor.edge);
      hField[(y << TEX_SHIFT) + x] = crack * (0.55 + grit * 0.35 + vor.cellId * 0.18);
    }
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    const yn = (y + 1) & TEX_MASK;
    for (let x = 0; x < TEX_SIZE; x++) {
      const xn = (x + 1) & TEX_MASK;
      const idx = (y << TEX_SHIFT) + x;
      const hC = hField[idx];
      const nx = (hC - hField[(y << TEX_SHIFT) + xn]) * 3.2;
      const ny = (hC - hField[(yn << TEX_SHIFT) + x]) * 3.2;
      const lDot = clamp01(0.5 + nx * 0.55 + ny * 0.55);
      const damp = tileFbm(x, y, 24, 1451);

      const tone = (24 + lDot * 44) * (0.38 + 0.62 * smoothstep(0.0, 0.45, hC));
      const isPuddle = damp > 0.64 && hC < 0.42;
      const spec = isPuddle ? 195 : 36 + smoothstep(0.5, 0.8, damp) * 85;

      p.setPixel(
        x,
        y,
        tone * (isPuddle ? 0.78 : 1.06),
        tone * (isPuddle ? 0.76 : 0.92),
        tone * (isPuddle ? 0.8 : 0.9),
        0,
        2.8,
        spec
      );
    }
  }
  return p.buildFrame();
}

/**
 * 14. CEIL_TECH: Oppressive Soot-Stained Steel I-Beams & Recessed Corrugated Decking
 * Pure dark industrial overhead plating without baked/painted white lamp rectangles
 * (illumination now originates exclusively from real 3D ceiling luminaires).
 */
function generateCeilTech(isLE: boolean): TextureFrame {
  const p = new PixelPainter(isLE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const mGrain = metalMicroGrain(x, y, 1616);
      const soot = tileFbm(x, y, 22, 1637);
      const rust = tileFbm(x, y, 15, 1663);

      let r = 30 + mGrain * 8 - soot * 9;
      let g = 33 + mGrain * 8 - soot * 9;
      let b = 36 + mGrain * 9 - soot * 8;
      let spec = 64;

      if (rust > 0.62) {
        const rt = clamp01((rust - 0.62) * 2.5);
        r = r * (1 - rt) + 58 * rt;
        g = g * (1 - rt) + 31 * rt;
        b = b * (1 - rt) + 20 * rt;
        spec *= 1 - rt * 0.65;
      }

      const inOuterBeam = x < 9 || x >= 119 || y < 9 || y >= 119;
      const inCrossBeam = (x >= 60 && x <= 67) || (y >= 61 && y <= 66);

      if (inOuterBeam || inCrossBeam) {
        // Heavy structural steel I-beam flanges & cross-ribs
        r = 21 + mGrain * 6 - soot * 5;
        g = 23 + mGrain * 6 - soot * 5;
        b = 26 + mGrain * 7 - soot * 4;
        spec = 88;

        const isBevelHi =
          x === 9 || x === 68 || y === 9 || y === 67 || x === 1 || y === 1;
        const isBevelSh =
          x === 8 || x === 59 || x === 118 || y === 8 || y === 60 || y === 118;
        const isGroove = x === 0 || x === 63 || x === 64 || y === 0 || y === 63;

        if (isGroove) {
          r = 10;
          g = 11;
          b = 13;
          spec = 14;
        } else if (isBevelHi) {
          r += 14;
          g += 15;
          b += 17;
          spec = 152;
        } else if (isBevelSh) {
          r *= 0.56;
          g *= 0.56;
          b *= 0.58;
          spec = 26;
        }
      } else {
        // Corrugated dark sub-ceiling acoustic/steel decking inside the 4 recessed bays
        const rib = y & 15;
        if (rib === 0 || rib === 1) {
          r *= 0.5;
          g *= 0.5;
          b *= 0.53;
          spec = 22;
        } else if (rib === 2) {
          r += 9;
          g += 10;
          b += 11;
          spec = 116;
        } else if (rib === 15) {
          r *= 0.72;
          g *= 0.72;
          b *= 0.74;
        }

        const dBayEdge = Math.min(
          x - 9,
          118 - x,
          Math.abs(x - 60),
          Math.abs(x - 67),
          y - 9,
          118 - y,
          Math.abs(y - 61),
          Math.abs(y - 66)
        );
        const ao = seamAO(dBayEdge, 8, 0.52);
        r *= ao;
        g *= ao;
        b *= ao;
      }

      p.setPixel(x, y, r, g, b, 0, 2.5, spec);
    }
  }

  for (const rx of [4, 55, 71, 122]) {
    for (const ry of [4, 56, 70, 122]) {
      p.drawRivet(rx, ry, 0, rx * 11 + ry);
    }
  }

  return p.buildFrame();
}

function cloneFrameToPainter(base: TextureFrame, isLE: boolean): PixelPainter {
  const p = new PixelPainter(isLE);
  for (let y = 0; y < TEX_SIZE; y++) {
    const rowOff = y << TEX_SHIFT;
    for (let x = 0; x < TEX_SIZE; x++) {
      const idx = rowOff + x;
      const v = base.raw[idx];
      if (v === 0) {
        p.setTransparent(x, y);
        continue;
      }
      const r = isLE ? v & 255 : v >>> 24;
      const g = isLE ? (v >>> 8) & 255 : (v >>> 16) & 255;
      const b = isLE ? (v >>> 16) & 255 : (v >>> 8) & 255;
      // Estimate base surface metallic specular from neutral contrast
      const baseSpec = Math.abs(r - b) < 18 ? 90 : 40;
      p.setPixel(x, y, r, g, b, base.emissive[idx], 0, baseSpec);
    }
  }
  return p;
}

/**
 * Forensic two-state blood shader:
 *  - Low freshness (0..0.45): oxidized, matte dark brown-maroon coagulated blood crust.
 *  - High freshness (0.55..1.0): rich dark arterial crimson with high liquid specular sheen under close flashlight!
 */
function stainBloodPixel(
  p: PixelPainter,
  x: number,
  y: number,
  freshness = 0.8,
  coverage = 0.9
): void {
  if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
  const idx = (y << TEX_SHIFT) + x;
  if (p.alpha[idx] === 0) return;

  const f = clamp01(freshness);
  const cov = clamp01(coverage);
  const c3 = idx * 3;

  // Coagulated dark oxidized crust vs fresh wet arterial blood (zero bright cartoon 255,0,0)
  const br = 34 + f * 96;
  const bg = 6 + (1 - f) * 5 + f * 4;
  const bb = 7 + (1 - f) * 4 + f * 6;
  const mix = clamp01((0.58 + 0.36 * f) * cov);
  const wetSpec = f > 0.48 ? 165 + (f - 0.48) * 160 : 18 + f * 30;

  p.setPixel(
    x,
    y,
    p.rgb[c3] * (1 - mix) + br * mix,
    p.rgb[c3 + 1] * (1 - mix) + bg * mix,
    p.rgb[c3 + 2] * (1 - mix) + bb * mix,
    p.emissive[idx] * (1 - mix * 0.85),
    1.6,
    p.specular[idx] * (1 - mix) + wetSpec * mix
  );
}

/**
 * 31. TECH_WALL_BLOOD: Arterial Impact Splatter, Coagulated Crust, Wet Drips & Dragged Bloody Handprint
 */
function deriveBloodyWallVariant(base: TextureFrame, isLE: boolean, seed: number): TextureFrame {
  const p = cloneFrameToPainter(base, isLE);

  // Organic multi-scale arterial impact bursts + gravity runs
  const hubs: readonly [number, number, number][] = [
    [38, 46, 19],
    [84, 37, 15],
    [62, 70, 23],
    [27, 86, 13],
    [99, 78, 17]
  ];

  for (let h = 0; h < hubs.length; h++) {
    const [cx, cy, rad] = hubs[h];
    for (let dy = -rad; dy <= rad + 28; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 1 || px >= TEX_SIZE - 1 || py < 4 || py >= TEX_SIZE - 1) continue;

        const fbm = tileFbm(px, py, 12, seed + h * 41);
        const micro = hash2D(px, py, seed + h * 73);
        const dist = Math.hypot(dx, dy > 0 ? dy * 0.44 : dy);
        const radiusThresh = rad * (0.38 + fbm * 0.62 + micro * 0.16);

        if (dist < radiusThresh) {
          const coreRatio = 1 - dist / Math.max(1, radiusThresh);
          // Center of splatter stays thick & wet; outer fringe dries into dark coagulated crust
          const fresh = clamp01(coreRatio * 1.25 - 0.1);
          stainBloodPixel(p, px, py, fresh, clamp01(0.65 + coreRatio * 0.35));
        } else if (dist < rad * 1.35 && micro > 0.968) {
          // Fine high-velocity arterial mist droplets around impact
          stainBloodPixel(p, px, py, 0.32, 0.85);
        }
      }
    }
  }

  // Smeared palm & 5 desperate finger trails sliding down the bulkhead
  const palmX = 54;
  const palmY = 50;
  for (let dy = -6; dy <= 7; dy++) {
    for (let dx = -7; dx <= 7; dx++) {
      const d = Math.hypot(dx * 0.95, dy * 1.15);
      if (d < 6.8 + (hash2D(palmX + dx, palmY + dy, seed + 88) - 0.5) * 1.8) {
        stainBloodPixel(p, palmX + dx, palmY + dy, 0.78, 0.85);
      }
    }
  }
  const fingerOffsets = [-6, -3, 0, 3, 6];
  for (let f = 0; f < fingerOffsets.length; f++) {
    const fx0 = palmX + fingerOffsets[f];
    const streakLen = 30 + (f % 2) * 6;
    for (let fy = -10; fy < streakLen; fy++) {
      const fade = fy < 0 ? 1 : clamp01(1 - fy / (streakLen + 2));
      const sway = Math.sin(fy * 0.11 + f) * 1.2;
      const px = Math.round(fx0 + sway);
      if (hash2D(px, palmY + fy, seed + 109 + f) > 0.08) {
        stainBloodPixel(p, px, palmY + fy, 0.88 * fade, 0.9 * fade);
        stainBloodPixel(p, px + 1, palmY + fy, 0.62 * fade, 0.65 * fade);
      }
    }
  }

  // Pooled coagulated & wet blood crust along the floor baseboard
  for (let x = 0; x < TEX_SIZE; x++) {
    const poolTop = 117 - Math.floor(tileFbm(x, 120, 14, seed + 333) * 10);
    for (let y = poolTop; y < TEX_SIZE; y++) {
      const depth = (y - poolTop) / Math.max(1, TEX_SIZE - poolTop);
      stainBloodPixel(p, x, y, 0.25 + depth * 0.55, 0.75 + depth * 0.25);
    }
  }

  return p.buildFrame();
}

/**
 * 32 & 35. CLAW GOUGES: Brutal Diagonal Monster Claw Tears Ripping Open Heavy Steel Plates
 */
function deriveClawGougedVariant(base: TextureFrame, isLE: boolean, seed: number): TextureFrame {
  const p = cloneFrameToPainter(base, isLE);

  for (let claw = 0; claw < 4; claw++) {
    const startX = 20 + claw * 18;
    const startY = 18 + (claw & 1) * 6;
    const len = 72 + (claw % 2) * 10;

    for (let s = 0; s < len; s++) {
      const t = s / len;
      const taper = Math.sin(t * Math.PI); // Wider gash in middle, sharp entry & exit tips
      const halfW = 0.6 + taper * 1.85;
      const gx = startX + s * 0.62 + Math.sin(s * 0.13 + claw) * 2.1;
      const gy = startY + s;
      const igy = Math.round(gy);
      if (igy < 7 || igy > TEX_SIZE - 6) continue;

      const minX = Math.floor(gx - halfW - 3);
      const maxX = Math.ceil(gx + halfW + 3);
      for (let px = minX; px <= maxX; px++) {
        if (px < 4 || px > TEX_SIZE - 5) continue;
        const d = px - gx;
        const absD = Math.abs(d);

        if (absD <= halfW) {
          // Pitch-black ripped void inside steel plate
          p.setPixel(px, igy, 7, 4, 5, 0, 0, 8);
        } else if (d < -halfW && d >= -halfW - 1.8) {
          // Torn, curled upper-left bare steel burr catching sharp specular light
          p.setPixel(px, igy, 138, 143, 149, 0, 1.5, 235);
        } else if (d > halfW && d <= halfW + 1.8) {
          // Bent lower-right edge drenched in dark arterial blood
          p.multiplyAO(px, igy, 0.45);
          stainBloodPixel(p, px, igy, 0.82, 0.9);
        } else {
          // Scraped paint & impact AO halo
          p.multiplyAO(px, igy, 0.76);
        }
      }

      // Viscous wet arterial blood threads dripping from the torn steel gashes
      if ((s & 7) === 3 && taper > 0.35) {
        const dripX = Math.round(gx);
        const dripLen = 8 + Math.floor(hash2D(dripX, igy, seed + claw * 17) * 22);
        for (let d = 1; d <= dripLen; d++) {
          const isBead = d >= dripLen - 1;
          const fresh = isBead ? 0.96 : Math.max(0.32, 0.92 - (d / dripLen) * 0.52);
          stainBloodPixel(p, dripX, igy + d, fresh, 0.92);
          if (d < 5 || isBead) {
            stainBloodPixel(p, dripX + 1, igy + d, fresh * 0.8, 0.65);
          }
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

/**
 * 33 & 34. BLOOD WARNINGS ("HUYE" / "MUERTE"): Organic Finger-Smeared Desperate Blood Scrawl at 128x128
 */
function deriveBloodWarningVariant(
  base: TextureFrame,
  isLE: boolean,
  word: string,
  seed: number
): TextureFrame {
  const bloodied = deriveBloodyWallVariant(base, isLE, seed);
  const painter = cloneFrameToPainter(bloodied, isLE);

  // Fit 4-to-6 letter scrawled words across 128px width with organic hand-tremor distortion
  const scaleX = word.length > 5 ? 3 : 4;
  const scaleY = 4;
  const gap = word.length > 5 ? 3 : 5;
  const charW = 5 * scaleX + gap;
  const totalW = word.length * charW - gap;
  const startX = Math.max(5, (TEX_SIZE - totalW) >> 1);
  const startY = 33;

  for (let c = 0; c < word.length; c++) {
    const glyph = BLOOD_GLYPHS_5X7[word[c]];
    if (!glyph) continue;
    const ox = startX + c * charW;
    const charTilt = (hash2D(c, 3, seed) - 0.5) * 4;

    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        const cx = ox + gx * scaleX + scaleX * 0.5 + (gy - 3) * charTilt * 0.18;
        const cy = startY + gy * scaleY + scaleY * 0.5 + ((c & 1) * 2 - 1) * 1.4;
        const brushRad = scaleX * 0.72;

        // Paint organic smeared finger-dab stroke rather than hard rectangular blocks
        const rCeil = Math.ceil(brushRad + 1.5);
        for (let dy = -rCeil; dy <= rCeil; dy++) {
          for (let dx = -rCeil; dx <= rCeil; dx++) {
            const px = Math.round(cx + dx);
            const py = Math.round(cy + dy);
            const bristle = tileFbm(px, py, 6, seed + 55);
            const d = Math.hypot(dx, dy) / brushRad;
            if (d < 0.75 + bristle * 0.55) {
              const pressure = clamp01(1.15 - d * 0.75);
              stainBloodPixel(painter, px, py, 0.85 * pressure + 0.15, pressure);
            }
          }
        }

        // Long gravity blood drips running from lower letter strokes
        if ((gy === 6 || (gy === 3 && gx === 2)) && hash2D(ox + gx, gy, seed + 77) > 0.28) {
          const dripLen = 10 + Math.floor(hash2D(ox + gx, 99, seed) * 26);
          const dx0 = Math.round(cx);
          const dy0 = Math.round(cy + scaleY * 0.5);
          for (let d = 1; d <= dripLen; d++) {
            const sway = Math.round(Math.sin(d * 0.16 + gx) * 0.7);
            const bead = d === dripLen;
            const fresh = bead ? 0.96 : Math.max(0.35, 0.94 - (d / dripLen) * 0.55);
            stainBloodPixel(painter, dx0 + sway, dy0 + d, fresh, 0.9);
          }
        }
      }
    }
  }

  return painter.buildFrame();
}

/**
 * 36. FLOOR_METAL_BLOOD: Dragged Body Blood Trail, Coagulated Fringe & Wet Arterial Puddles on Deck Plates
 */
function deriveBloodyFloorVariant(base: TextureFrame, isLE: boolean): TextureFrame {
  const p = cloneFrameToPainter(base, isLE);
  for (let y = 0; y < TEX_SIZE; y++) {
    const dragCenter = 64 + Math.sin(y * 0.049) * 16;
    for (let x = 0; x < TEX_SIZE; x++) {
      const pool = tileFbm(x, y, 26, 4401);
      const fine = tileFbm(x, y, 8, 4423);
      const dDrag = Math.abs(x - dragCenter);
      const inDrag = dDrag < 16;
      // Furrows inside the drag trail look like smeared fingers/boots
      const dragFurrow = Math.sin((x - dragCenter) * 0.85) * 0.12;

      const metric = pool * 0.75 + fine * 0.25 + (inDrag ? (1 - dDrag / 16) * 0.34 + dragFurrow : 0);
      if (metric > 0.56) {
        const depth = clamp01((metric - 0.56) * 2.8);
        // Deepest centers stay glistening wet arterial blood; outer edges coagulate dark brown-maroon
        const fresh = smoothstep(0.15, 0.78, depth);
        stainBloodPixel(p, x, y, fresh, clamp01(0.62 + depth * 0.38));
      }
    }
  }
  return p.buildFrame();
}

/**
 * Fast power-of-2 seamless panoramic 2D noise over skybox width (width MUST be a power of 2, e.g. 1024).
 */
function skyNoise(x: number, y: number, periodX: number, scaleY: number, seed: number, skyW: number): number {
  const maskX = periodX - 1;
  const gx = (x / skyW) * periodX;
  const gy = y / scaleY;

  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;

  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const ix0 = x0 & maskX;
  const ix1 = (ix0 + 1) & maskX;

  const n00 = hash2D(ix0, y0, seed);
  const n10 = hash2D(ix1, y0, seed);
  const n01 = hash2D(ix0, y0 + 1, seed);
  const n11 = hash2D(ix1, y0 + 1, seed);

  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

/** 5-octave seamless panoramic storm-cloud fBm */
function skyFbm(x: number, y: number, basePeriodX: number, baseScaleY: number, seed: number, skyW: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePeriodX;
  let sy = baseScaleY;
  for (let o = 0; o < 5; o++) {
    sum += skyNoise(x, y, px, sy, seed + o * 43, skyW) * amp;
    norm += amp;
    amp *= 0.52;
    px <<= 1;
    sy *= 0.5;
  }
  return sum / norm;
}

/**
 * High-Resolution 1024x320 Dark Martian Horror Skybox (Sectors 1-2):
 * Layered dark crimson-ash storm clouds, drifting volcanic dust, a grim blackened eclipse with
 * a thin smoldering blood-amber corona, and eroded distant ridges dissolving into dense horizon fog.
 */
function generatePhobosSkybox(isLE: boolean): SkyboxTexture {
  const width = 1024;
  const height = 320;
  const pixels = new Uint32Array(width * height);

  const pack = (r: number, g: number, b: number, x: number, y: number): number => {
    return isLE
      ? ((255 << 24) |
          (ditherChannel(b, x, y, 2.8) << 16) |
          (ditherChannel(g, x, y, 2.8) << 8) |
          ditherChannel(r, x, y, 2.8)) >>> 0
      : ((ditherChannel(r, x, y, 2.8) << 24) |
          (ditherChannel(g, x, y, 2.8) << 16) |
          (ditherChannel(b, x, y, 2.8) << 8) |
          255) >>> 0;
  };

  // Smooth multi-octave eroded terrain ridges (dissolved in mist, zero blocky silhouettes)
  const ridgeFar = new Float32Array(width);
  const ridgeMid = new Float32Array(width);
  const ridgeNear = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const n1 = skyFbm(x, 10, 8, 32, 4111, width);
    const n2 = skyFbm(x, 30, 16, 24, 4127, width);
    const n3 = skyFbm(x, 55, 16, 18, 4153, width);
    ridgeFar[x] = 204 - n1 * 42;
    ridgeMid[x] = 228 - n2 * 34;
    ridgeNear[x] = 250 - n3 * 26;
  }

  // Grim distant Martian Eclipse coordinates
  const eclX = 310;
  const eclY = 102;
  const eclR = 42;

  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    for (let x = 0; x < width; x++) {
      // Cold abyssal zenith -> dark bruised rust-slate mid-sky -> smoky ash-crimson horizon
      let r = 6 + Math.pow(t, 1.55) * 66;
      let g = 5 + Math.pow(t, 1.95) * 24;
      let b = 8 + Math.pow(t, 1.45) * 22 - Math.pow(t, 2.8) * 10;

      // Faint cold stars peeking only through thin upper storm gaps
      const warpX = (x + Math.round((skyNoise(x, y, 8, 64, 4201, width) - 0.5) * 48) + width) & (width - 1);
      const stormUpper = skyFbm(warpX, y * 1.6, 8, 44, 4219, width);
      const stormLower = skyFbm((warpX + 317) & (width - 1), y * 2.1 + 40, 16, 32, 4243, width);

      if (y < 145 && stormUpper < 0.43) {
        const star = hash2D(x, y, 4261);
        if (star > 0.9965) {
          const sInt = (110 + (star - 0.9965) * 24000) * (1 - t * 1.5) * (0.43 - stormUpper) * 2.4;
          r += sInt;
          g += sInt * 0.92;
          b += sInt * 0.96;
        }
      }

      // Grim Eclipse: dead obsidian disc ringed by an eerie blood-amber corona behind clouds
      let dx = x - eclX;
      if (dx > width * 0.5) dx -= width;
      if (dx < -width * 0.5) dx += width;
      const dy = y - eclY;
      const dist = Math.hypot(dx, dy) / eclR;

      if (dist < 2.6) {
        // Outer atmospheric blood-rust halo
        const halo = Math.pow(Math.max(0, 1 - dist / 2.6), 2.4);
        r += halo * 64;
        g += halo * 17;
        b += halo * 11;

        if (dist <= 1.0) {
          // Black occluded eclipse disc (dark bruised void)
          const limbDark = smoothstep(0.75, 1.0, dist);
          r = 5 + limbDark * 18;
          g = 3 + limbDark * 6;
          b = 4 + limbDark * 5;
        } else if (dist < 1.38) {
          // Thin smoldering corona ring with subtle solar-ash prominences
          const ang = Math.atan2(dy, dx);
          const flare = 0.72 + 0.28 * Math.sin(ang * 7 + stormLower * 6);
          const ring = Math.pow(1 - (dist - 1.0) / 0.38, 2.3) * flare;
          r += ring * 158;
          g += ring * 54;
          b += ring * 24;
        }
      }

      // Multi-layered dark crimson & volcanic-ash storm clouds veiling the sky and eclipse
      const cloudDensity = clamp01((stormUpper * 0.62 + stormLower * 0.38 - 0.34) * 2.15);
      if (cloudDensity > 0.01) {
        const underLit = smoothstep(0.25, 0.92, t) * (1 - stormLower * 0.55);
        const cr = 16 + underLit * 68 + stormLower * 18;
        const cg = 8 + underLit * 21 + stormLower * 6;
        const cb = 10 + underLit * 18 + stormLower * 7;
        const alpha = cloudDensity * (0.58 + 0.34 * (1 - Math.abs(t - 0.45)));
        r = r * (1 - alpha) + cr * alpha;
        g = g * (1 - alpha) + cg * alpha;
        b = b * (1 - alpha) + cb * alpha;
      }

      // Eroded distant crater ridges shrouded in atmospheric dust perspective
      if (y >= ridgeFar[x]) {
        const k = clamp01((y - ridgeFar[x]) / 6.0) * 0.72;
        r = r * (1 - k) + 36 * k;
        g = g * (1 - k) + 16 * k;
        b = b * (1 - k) + 17 * k;
      }
      if (y >= ridgeMid[x]) {
        const k = clamp01((y - ridgeMid[x]) / 4.5) * 0.85;
        r = r * (1 - k) + 23 * k;
        g = g * (1 - k) + 11 * k;
        b = b * (1 - k) + 13 * k;
      }
      if (y >= ridgeNear[x]) {
        const k = clamp01((y - ridgeNear[x]) / 3.2);
        r = r * (1 - k) + 13 * k;
        g = g * (1 - k) + 8 * k;
        b = b * (1 - k) + 10 * k;
      }

      // Thick volcanic ash & oppressive horizon fog bank seamlessly merging sky into world darkness
      const fogBank = smoothstep(0.58, 0.96, t) * (0.68 + stormLower * 0.32);
      if (fogBank > 0.005) {
        const fr = 22 * (1 - smoothstep(0.78, 1.0, t)) + FOG_COLOR.r * smoothstep(0.78, 1.0, t);
        const fg = 10 * (1 - smoothstep(0.78, 1.0, t)) + FOG_COLOR.g * smoothstep(0.78, 1.0, t);
        const fb = 11 * (1 - smoothstep(0.78, 1.0, t)) + FOG_COLOR.b * smoothstep(0.78, 1.0, t);
        r = r * (1 - fogBank) + fr * fogBank;
        g = g * (1 - fogBank) + fg * fogBank;
        b = b * (1 - fogBank) + fb * fogBank;
      }

      pixels[y * width + x] = pack(r, g, b, x, y);
    }
  }

  return { width, height, pixels };
}

/**
 * High-Resolution 1024x320 Abyssal Breach Skybox (Sectors 3-4):
 * Towering soot-and-coagulated-crimson storm clouds, falling volcanic ash embers,
 * a Bleeding Dark Eclipse (zero pink/violet pinwheels!), and ruined crags drowned in horizon fog.
 */
function generateHellSkybox(isLE: boolean): SkyboxTexture {
  const width = 1024;
  const height = 320;
  const pixels = new Uint32Array(width * height);

  const pack = (r: number, g: number, b: number, x: number, y: number): number => {
    return isLE
      ? ((255 << 24) |
          (ditherChannel(b, x, y, 2.8) << 16) |
          (ditherChannel(g, x, y, 2.8) << 8) |
          ditherChannel(r, x, y, 2.8)) >>> 0
      : ((ditherChannel(r, x, y, 2.8) << 24) |
          (ditherChannel(g, x, y, 2.8) << 16) |
          (ditherChannel(b, x, y, 2.8) << 8) |
          255) >>> 0;
  };

  const cragFar = new Float32Array(width);
  const cragNear = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const c1 = skyFbm(x, 18, 8, 26, 5101, width);
    const c2 = skyFbm(x, 42, 16, 20, 5119, width);
    cragFar[x] = 212 - Math.pow(c1, 1.35) * 54;
    cragNear[x] = 242 - Math.pow(c2, 1.45) * 42;
  }

  // Looming Bleeding Eclipse center
  const eclX = 736;
  const eclY = 98;
  const eclR = 50;

  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    for (let x = 0; x < width; x++) {
      // Soot-black abyss overhead -> smoldering arterial-crimson storm glow toward horizon
      let r = 9 + Math.pow(t, 1.35) * 96;
      let g = 3 + Math.pow(t, 2.15) * 19;
      let b = 4 + Math.pow(t, 1.8) * 14;

      const warp = Math.round((skyNoise(x, y, 8, 56, 5209, width) - 0.5) * 64);
      const wx = (x + warp + width) & (width - 1);
      const stormA = skyFbm(wx, y * 1.5, 8, 42, 5227, width);
      const stormB = skyFbm((wx + 461) & (width - 1), y * 2.0 + 25, 16, 28, 5261, width);

      // Churning dark storm clouds with internal crimson magma-lightning veins
      const sootVeil = smoothstep(0.38, 0.82, stormA);
      const bloodVein = Math.max(0, 1 - Math.abs(stormB - 0.52) * 11) * (0.4 + 0.6 * t);
      r = r * (1 - sootVeil * 0.68) + 12 * sootVeil + bloodVein * 95;
      g = g * (1 - sootVeil * 0.75) + 4 * sootVeil + bloodVein * 14;
      b = b * (1 - sootVeil * 0.75) + 5 * sootVeil + bloodVein * 12;

      // Drifting volcanic ash & faint ember flecks
      if (y < 240) {
        const ash = hash2D(x, y, 5303);
        if (ash > 0.9968) {
          const glow = (ash - 0.9968) * 310;
          r += 55 + glow * 95;
          g += 14 + glow * 26;
          b += 10;
        }
      }

      // Bleeding Eclipse: dead black void sun with weeping dark-crimson corona
      let dx = x - eclX;
      if (dx > width * 0.5) dx -= width;
      if (dx < -width * 0.5) dx += width;
      const dy = y - eclY;
      const dist = Math.hypot(dx, dy) / eclR;

      if (dist < 2.8) {
        const aura = Math.pow(Math.max(0, 1 - dist / 2.8), 2.3) * (1 - sootVeil * 0.45);
        r += aura * 88;
        g += aura * 12;
        b += aura * 10;

        if (dist <= 1.0) {
          const edge = smoothstep(0.8, 1.0, dist);
          r = 3 + edge * 24;
          g = 1 + edge * 4;
          b = 2 + edge * 4;
        } else if (dist < 1.46) {
          const ang = Math.atan2(dy, dx);
          const tendrils = 0.65 + 0.35 * Math.sin(ang * 9 + stormB * 8);
          const ring = Math.pow(1 - (dist - 1.0) / 0.46, 2.15) * tendrils * (1 - sootVeil * 0.35);
          r += ring * 185;
          g += ring * 28;
          b += ring * 20;
        }

        // Weeping crimson eclipse drip tendrils below the lower limb
        if (Math.abs(dx) < eclR * 0.85 && dy > eclR * 0.82 && dy < eclR * 2.35) {
          const streakNoise = skyNoise(x * 4, y, 64, 48, 5347, width);
          if (streakNoise > 0.64) {
            const fade = (1 - (dy - eclR * 0.82) / (eclR * 1.53)) * (1 - Math.abs(dx) / (eclR * 0.85));
            r += fade * 110;
            g += fade * 12;
            b += fade * 10;
          }
        }
      }

      // Distant volcanic ruins & basalt spires softened by ash haze
      if (y >= cragFar[x]) {
        const k = clamp01((y - cragFar[x]) / 5.5) * 0.8;
        r = r * (1 - k) + 28 * k;
        g = g * (1 - k) + 7 * k;
        b = b * (1 - k) + 8 * k;
      }
      if (y >= cragNear[x]) {
        const k = clamp01((y - cragNear[x]) / 3.5);
        r = r * (1 - k) + 11 * k;
        g = g * (1 - k) + 5 * k;
        b = b * (1 - k) + 6 * k;
      }

      // Dense suffocating blood-ash horizon fog blending smoothly into abyssal FOG_COLOR
      const ashFog = smoothstep(0.54, 0.96, t) * (0.72 + stormB * 0.28);
      if (ashFog > 0.005) {
        const sink = smoothstep(0.76, 1.0, t);
        const fr = 28 * (1 - sink) + FOG_COLOR.r * sink;
        const fg = 7 * (1 - sink) + FOG_COLOR.g * sink;
        const fb = 8 * (1 - sink) + FOG_COLOR.b * sink;
        r = r * (1 - ashFog) + fr * ashFog;
        g = g * (1 - ashFog) + fg * ashFog;
        b = b * (1 - ashFog) + fb * ashFog;
      }

      pixels[y * width + x] = pack(r, g, b, x, y);
    }
  }

  return { width, height, pixels };
}

/**
 * Synthesizes the entire 128x128 procedural horror texture bank, 32-level specular/scotopic light LUTs,
 * and 1024x320 panoramic storm/eclipse skyboxes at startup.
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

  // Keycard doors & armored security jambs (weathered industrial beacons, zero neon plastic)
  const BLUE: Rgb = { r: 58, g: 128, b: 215 };
  const YELLOW: Rgb = { r: 215, g: 162, b: 42 };
  const RED: Rgb = { r: 205, g: 38, b: 32 };
  register(TextureId.DOOR_BLUE, 'Blue Keycard Door', [generateArmoredDoor(isLittleEndian, BLUE)]);
  register(TextureId.DOOR_YELLOW, 'Yellow Keycard Door', [generateArmoredDoor(isLittleEndian, YELLOW)]);
  register(TextureId.DOOR_RED, 'Red Keycard Door', [generateArmoredDoor(isLittleEndian, RED)]);
  register(TextureId.FRAME_BLUE, 'Blue Door Jamb', [generateDoorFrame(isLittleEndian, BLUE)]);
  register(TextureId.FRAME_YELLOW, 'Yellow Door Jamb', [generateDoorFrame(isLittleEndian, YELLOW)]);
  register(TextureId.FRAME_RED, 'Red Door Jamb', [generateDoorFrame(isLittleEndian, RED)]);

  // Campaign sector walls & abyssal dimensional rift
  register(TextureId.LAB_WALL, 'Plasma Lab Panels', [generateLabWall(isLittleEndian)]);
  register(TextureId.OBSIDIAN, 'Breach Obsidian', [generateObsidian(isLittleEndian)]);
  register(TextureId.PORTAL_WALL, 'Dimensional Rift', generatePortalFrames(isLittleEndian, 8), false, 9);
  register(TextureId.EXIT_SWITCH, 'Exit Lever (Off)', [generateExitSwitch(isLittleEndian, false)]);
  register(TextureId.EXIT_SWITCH_ON, 'Exit Lever (On)', [generateExitSwitch(isLittleEndian, true)]);

  // Secret sliding walls (subtle recessed draft seam & scratched survival tally marks)
  const baseFrame = (id: TextureId): TextureFrame => textures.get(id)!.frames[0];
  const glyph: Rgb = { r: 175, g: 166, b: 146 };
  register(TextureId.SECRET_TECH, 'Loose Tech Panel', [deriveSecretVariant(baseFrame(TextureId.TECH_WALL), isLittleEndian, glyph)]);
  register(TextureId.SECRET_LAB, 'Loose Lab Panel', [deriveSecretVariant(baseFrame(TextureId.LAB_WALL), isLittleEndian, glyph)]);
  register(TextureId.SECRET_ROCK, 'Hollow Basalt', [deriveSecretVariant(baseFrame(TextureId.VOLCANIC_ROCK), isLittleEndian, { r: 195, g: 118, b: 64 })]);
  register(TextureId.SECRET_BRICK, 'Hollow Brickwork', [deriveSecretVariant(baseFrame(TextureId.HELL_BRICK), isLittleEndian, { r: 195, g: 132, b: 78 })]);
  register(TextureId.SECRET_OBSIDIAN, 'Hollow Obsidian', [deriveSecretVariant(baseFrame(TextureId.OBSIDIAN), isLittleEndian, { r: 195, g: 68, b: 76 })]);

  // Visceral Horror Variants: Coagulated & wet arterial blood, monster claw tears & finger-scrawled warnings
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
