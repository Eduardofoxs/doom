import * as THREE from 'three';
import { ProceduralSpriteBank } from '../assets/sprites';
import { detectMobileHardware } from '../input/inputManager';
import {
  BillboardSprite,
  ControlSettings,
  DoorState,
  DynamicLight,
  FlashlightShadowMode,
  GraphicsPreset,
  LevelMap,
  LightFxKind,
  MaterialLightQuality,
  MAX_TEXTURE_ID,
  Particle25D,
  ParticleDensityMode,
  PixelRatioScaleMode,
  PlayerState,
  SkyTheme,
  SPRITE_SIZE,
  SpriteId,
  SpriteTintMode,
  TEX_SIZE,
  TextureBank,
  TextureFrame,
  TextureId,
  TOTAL_SPRITE_COUNT
} from '../types';
import { World } from './world';

const MAX_BILLBOARD_POOL = 288;
const MAX_PARTICLE_INSTANCES = 760;
const MAX_POINT_LIGHT_POOL = 8;
const FULL_LIGHT_BUDGET_PC = 8;
const FULL_LIGHT_BUDGET_MOBILE = 6;
const MEDIUM_LIGHT_BUDGET_PC = 6;
const MEDIUM_LIGHT_BUDGET_MOBILE = 5;
const BASIC_LIGHT_BUDGET_PC = 3;
const BASIC_LIGHT_BUDGET_MOBILE = 2;
const MAX_LIGHT_CANDIDATES = 160;
const MAX_BEACON_DOME_INSTANCES = 192;
const MAX_LIGHT_TUBE_INSTANCES = 384;
const WEAPON_OVERLAY_SHORT_AXIS = 420;
const WEAPON_OVERLAY_MAX_AXIS = 1120;

interface FrameTextureMaps {
  map: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  /** Packed ORM-style map: Green (.g) = physical roughness, Blue (.b) = metallic mask */
  roughnessMap: THREE.DataTexture;
  emissiveMap: THREE.DataTexture | null;
}

interface CachedWallTextureSet {
  id: TextureId;
  transparent: boolean;
  fps: number;
  frames: FrameTextureMaps[];
  currentFrameIdx: number;
  pbrMat: THREE.MeshStandardMaterial;
  basicMat: THREE.MeshLambertMaterial;
}

interface CachedSpriteTextureSet {
  colorTex: THREE.DataTexture;
  emissiveTex: THREE.DataTexture | null;
  silhouetteTex: THREE.DataTexture | null;
  pbrLitMat: THREE.MeshStandardMaterial | null;
  basicLitMat: THREE.MeshLambertMaterial | null;
  fullBrightMat: THREE.MeshBasicMaterial | null;
  whiteHitMat: THREE.MeshBasicMaterial | null;
  redHitMat: THREE.MeshBasicMaterial | null;
}

interface DynamicDoorMeshEntry {
  door: DoorState;
  mesh: THREE.Mesh;
  texId: TextureId;
  baseX: number;
  baseY: number;
  baseZ: number;
  slideX: number;
  slideY: number;
  slideZ: number;
  isSecret: boolean;
}

interface DynamicSwitchMeshEntry {
  cellIdx: number;
  mesh: THREE.Mesh;
  currentTexId: TextureId;
}

interface WorldMeshMaterialBinding {
  mesh: THREE.Mesh;
  texId: TextureId;
}

interface HazardLightNode {
  x: number;
  y: number;
  z: number;
  kind: 'lava' | 'acid' | 'portal' | 'fissure';
  seed: number;
  radius: number;
  baseIntensity: number;
}

interface LuminaireFixtureNode {
  kind: 'emergency' | 'flicker' | 'normal_tech' | 'normal_crypt';
  seed: number;
  meshTarget: 'dome' | 'tube';
  instanceIdx: number;
  instanceCount: number;
  lightX: number;
  lightY: number;
  lightZ: number;
  radius: number;
  baseIntensity: number;
}

interface LightCandidate {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  distance: number;
  intensity: number;
  score: number;
  dedupGroup: number;
}

interface PooledBillboardSlot {
  mesh: THREE.Mesh;
  colorAttr: THREE.BufferAttribute;
  colorArray: Float32Array;
  lastR: number;
  lastG: number;
  lastB: number;
}

class SurfaceGeometryBucket {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  private vertexCount = 0;

  isEmpty(): boolean {
    return this.vertexCount === 0;
  }

  /**
   * Appends an oriented quad with counter-clockwise winding `(v0, v1, v2), (v0, v2, v3)`.
   * For vertical walls facing viewer: `v0 = TopLeft, v1 = BottomLeft, v2 = BottomRight, v3 = TopRight`.
   */
  addQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    nx: number,
    ny: number,
    nz: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    u2: number,
    v2: number,
    u3: number,
    v3: number,
    r0: number,
    g0: number,
    b0: number,
    r1: number,
    g1: number,
    b1: number,
    r2: number,
    g2: number,
    b2: number,
    r3: number,
    g3: number,
    b3: number
  ): void {
    const base = this.vertexCount;
    this.positions.push(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.uvs.push(u0, v0, u1, v1, u2, v2, u3, v3);
    this.colors.push(r0, g0, b0, r1, g1, b1, r2, g2, b2, r3, g3, b3);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    this.vertexCount += 4;
  }

  /**
   * Appends a CCW quad computing its exact outward flat normal `(v1 - v0) x (v2 - v0)` automatically.
   */
  addAutoNormalQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    u2: number,
    v2: number,
    u3: number,
    v3: number,
    r0: number,
    g0: number,
    b0: number,
    r1: number,
    g1: number,
    b1: number,
    r2: number,
    g2: number,
    b2: number,
    r3: number,
    g3: number,
    b3: number
  ): void {
    const e1x = x1 - x0;
    const e1y = y1 - y0;
    const e1z = z1 - z0;
    const e2x = x2 - x0;
    const e2y = y2 - y0;
    const e2z = z2 - z0;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return;
    const inv = 1 / len;
    nx *= inv;
    ny *= inv;
    nz *= inv;
    this.addQuad(
      x0, y0, z0,
      x1, y1, z1,
      x2, y2, z2,
      x3, y3, z3,
      nx, ny, nz,
      u0, v0, u1, v1, u2, v2, u3, v3,
      r0, g0, b0,
      r1, g1, b1,
      r2, g2, b2,
      r3, g3, b3
    );
  }

  /**
   * Appends a single CCW flat-shaded polygon facet `(v0, v1, v2)` with exact geometric face normal.
   */
  addAutoNormalTriangle(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    u2: number,
    v2: number,
    r0: number,
    g0: number,
    b0: number,
    r1: number,
    g1: number,
    b1: number,
    r2: number,
    g2: number,
    b2: number
  ): void {
    const e1x = x1 - x0;
    const e1y = y1 - y0;
    const e1z = z1 - z0;
    const e2x = x2 - x0;
    const e2y = y2 - y0;
    const e2z = z2 - z0;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return;
    const inv = 1 / len;
    nx *= inv;
    ny *= inv;
    nz *= inv;

    const base = this.vertexCount;
    this.positions.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.uvs.push(u0, v0, u1, v1, u2, v2);
    this.colors.push(r0, g0, b0, r1, g1, b1, r2, g2, b2);
    this.indices.push(base, base + 1, base + 2);
    this.vertexCount += 3;
  }

  /**
   * Appends an axis-aligned 3D architectural box, emitting only visible faces selected by `faceMask`
   * (`1=+X, 2=-X, 4=+Y, 8=-Y, 16=+Z, 32=-Z`).
   */
  addBox(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    rTop: number,
    gTop: number,
    bTop: number,
    rBot: number,
    gBot: number,
    bBot: number,
    faceMask = 63,
    uvScale = 1.0
  ): void {
    const sx = (maxX - minX) * uvScale;
    const sy = (maxY - minY) * uvScale;
    const sz = (maxZ - minZ) * uvScale;
    if (sx <= 0.0005 && sy <= 0.0005 && sz <= 0.0005) return;

    // +Z (South-facing)
    if (faceMask & 16) {
      this.addQuad(
        minX, maxY, maxZ,
        minX, minY, maxZ,
        maxX, minY, maxZ,
        maxX, maxY, maxZ,
        0, 0, 1,
        0, 0, 0, sy, sx, sy, sx, 0,
        rTop * 0.92, gTop * 0.92, bTop * 0.92,
        rBot * 0.92, gBot * 0.92, bBot * 0.92,
        rBot * 0.92, gBot * 0.92, bBot * 0.92,
        rTop * 0.92, gTop * 0.92, bTop * 0.92
      );
    }
    // -Z (North-facing)
    if (faceMask & 32) {
      this.addQuad(
        maxX, maxY, minZ,
        maxX, minY, minZ,
        minX, minY, minZ,
        minX, maxY, minZ,
        0, 0, -1,
        0, 0, 0, sy, sx, sy, sx, 0,
        rTop * 0.92, gTop * 0.92, bTop * 0.92,
        rBot * 0.92, gBot * 0.92, bBot * 0.92,
        rBot * 0.92, gBot * 0.92, bBot * 0.92,
        rTop * 0.92, gTop * 0.92, bTop * 0.92
      );
    }
    // +X (East-facing)
    if (faceMask & 1) {
      this.addQuad(
        maxX, maxY, maxZ,
        maxX, minY, maxZ,
        maxX, minY, minZ,
        maxX, maxY, minZ,
        1, 0, 0,
        0, 0, 0, sy, sz, sy, sz, 0,
        rTop, gTop, bTop,
        rBot, gBot, bBot,
        rBot, gBot, bBot,
        rTop, gTop, bTop
      );
    }
    // -X (West-facing)
    if (faceMask & 2) {
      this.addQuad(
        minX, maxY, minZ,
        minX, minY, minZ,
        minX, minY, maxZ,
        minX, maxY, maxZ,
        -1, 0, 0,
        0, 0, 0, sy, sz, sy, sz, 0,
        rTop, gTop, bTop,
        rBot, gBot, bBot,
        rBot, gBot, bBot,
        rTop, gTop, bTop
      );
    }
    // +Y (Top-facing)
    if (faceMask & 4) {
      this.addQuad(
        minX, maxY, minZ,
        minX, maxY, maxZ,
        maxX, maxY, maxZ,
        maxX, maxY, minZ,
        0, 1, 0,
        0, 0, 0, sz, sx, sz, sx, 0,
        rTop * 1.04, gTop * 1.04, bTop * 1.04,
        rTop * 1.04, gTop * 1.04, bTop * 1.04,
        rTop * 1.04, gTop * 1.04, bTop * 1.04,
        rTop * 1.04, gTop * 1.04, bTop * 1.04
      );
    }
    // -Y (Bottom-facing soffit)
    if (faceMask & 8) {
      this.addQuad(
        minX, minY, maxZ,
        minX, minY, minZ,
        maxX, minY, minZ,
        maxX, minY, maxZ,
        0, -1, 0,
        0, 0, 0, sz, sx, sz, sx, 0,
        rBot * 0.74, gBot * 0.74, bBot * 0.74,
        rBot * 0.74, gBot * 0.74, bBot * 0.74,
        rBot * 0.74, gBot * 0.74, bBot * 0.74,
        rBot * 0.74, gBot * 0.74, bBot * 0.74
      );
    }
  }

  /**
   * Appends a Y-rotated 3D box centered at `(cx, cy, cz)` for angled ceiling troughs & mounts.
   */
  addYawBox(
    cx: number,
    cy: number,
    cz: number,
    sizeX: number,
    sizeY: number,
    sizeZ: number,
    yawRad: number,
    rTop: number,
    gTop: number,
    bTop: number,
    rBot: number,
    gBot: number,
    bBot: number,
    emitTopFace = false
  ): void {
    const hx = sizeX * 0.5;
    const hy = sizeY * 0.5;
    const hz = sizeZ * 0.5;
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);

    const tx = (lx: number, lz: number): number => cx + lx * cosY - lz * sinY;
    const tz = (lx: number, lz: number): number => cz + lx * sinY + lz * cosY;

    const xNN = tx(-hx, -hz), zNN = tz(-hx, -hz);
    const xPN = tx(hx, -hz), zPN = tz(hx, -hz);
    const xPP = tx(hx, hz), zPP = tz(hx, hz);
    const xNP = tx(-hx, hz), zNP = tz(-hx, hz);
    const y0 = cy - hy;
    const y1 = cy + hy;

    this.addAutoNormalQuad(
      xNP, y1, zNP, xNP, y0, zNP, xPP, y0, zPP, xPP, y1, zPP,
      0, 0, 0, sizeY, sizeX, sizeY, sizeX, 0,
      rTop, gTop, bTop, rBot, gBot, bBot, rBot, gBot, bBot, rTop, gTop, bTop
    );
    this.addAutoNormalQuad(
      xPN, y1, zPN, xPN, y0, zPN, xNN, y0, zNN, xNN, y1, zNN,
      0, 0, 0, sizeY, sizeX, sizeY, sizeX, 0,
      rTop, gTop, bTop, rBot, gBot, bBot, rBot, gBot, bBot, rTop, gTop, bTop
    );
    this.addAutoNormalQuad(
      xPP, y1, zPP, xPP, y0, zPP, xPN, y0, zPN, xPN, y1, zPN,
      0, 0, 0, sizeY, sizeZ, sizeY, sizeZ, 0,
      rTop * 0.92, gTop * 0.92, bTop * 0.92,
      rBot * 0.92, gBot * 0.92, bBot * 0.92,
      rBot * 0.92, gBot * 0.92, bBot * 0.92,
      rTop * 0.92, gTop * 0.92, bTop * 0.92
    );
    this.addAutoNormalQuad(
      xNN, y1, zNN, xNN, y0, zNN, xNP, y0, zNP, xNP, y1, zNP,
      0, 0, 0, sizeY, sizeZ, sizeY, sizeZ, 0,
      rTop * 0.92, gTop * 0.92, bTop * 0.92,
      rBot * 0.92, gBot * 0.92, bBot * 0.92,
      rBot * 0.92, gBot * 0.92, bBot * 0.92,
      rTop * 0.92, gTop * 0.92, bTop * 0.92
    );
    this.addAutoNormalQuad(
      xNP, y0, zNP, xNN, y0, zNN, xPN, y0, zPN, xPP, y0, zPP,
      0, 0, 0, sizeZ, sizeX, sizeZ, sizeX, 0,
      rBot * 0.8, gBot * 0.8, bBot * 0.8,
      rBot * 0.8, gBot * 0.8, bBot * 0.8,
      rBot * 0.8, gBot * 0.8, bBot * 0.8,
      rBot * 0.8, gBot * 0.8, bBot * 0.8
    );
    if (emitTopFace) {
      this.addAutoNormalQuad(
        xNN, y1, zNN, xNP, y1, zNP, xPP, y1, zPP, xPN, y1, zPN,
        0, 0, 0, sizeZ, sizeX, sizeZ, sizeX, 0,
        rTop, gTop, bTop, rTop, gTop, bTop, rTop, gTop, bTop, rTop, gTop, bTop
      );
    }
  }

  buildBufferGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.vertexCount <= 65535) {
      geo.setIndex(new THREE.Uint16BufferAttribute(this.indices, 1));
    } else {
      geo.setIndex(new THREE.Uint32BufferAttribute(this.indices, 1));
    }
    geo.computeBoundingSphere();
    return geo;
  }
}

/** Welded polygonal rocky terrain builder with true `computeVertexNormals()` across neighbor cells */
class WeldedRockyTerrainBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  private vertexCount = 0;
  private readonly weldIndex: Int32Array;
  private readonly weldFloorH: Float32Array;
  private readonly latticeStride: number;

  constructor(mapW: number, mapH: number, subdiv: number) {
    this.latticeStride = mapW * subdiv + 1;
    const total = this.latticeStride * (mapH * subdiv + 1);
    this.weldIndex = new Int32Array(total);
    this.weldIndex.fill(-1);
    this.weldFloorH = new Float32Array(total);
  }

  isEmpty(): boolean {
    return this.indices.length === 0;
  }

  getCachedVertex(u: number, v: number, refFloorH: number): number {
    const k = v * this.latticeStride + u;
    const idx = this.weldIndex[k];
    if (idx >= 0 && Math.abs(this.weldFloorH[k] - refFloorH) < 0.001) {
      return idx;
    }
    return -1;
  }

  addWeldedVertex(
    u: number,
    v: number,
    refFloorH: number,
    wx: number,
    wy: number,
    wz: number,
    r: number,
    g: number,
    b: number
  ): number {
    const idx = this.vertexCount++;
    this.positions.push(wx, wy, wz);
    // Continuous world-space UVs wrap seamlessly with RepeatWrapping across welded cell seams!
    this.uvs.push(wx, wz);
    this.colors.push(r, g, b);

    const k = v * this.latticeStride + u;
    this.weldIndex[k] = idx;
    this.weldFloorH[k] = refFloorH;
    return idx;
  }

  addSubQuadTriangles(iNW: number, iSW: number, iSE: number, iNE: number, flipDiag: boolean): void {
    if (flipDiag) {
      this.indices.push(iNW, iSW, iNE, iNE, iSW, iSE);
    } else {
      this.indices.push(iNW, iSW, iSE, iNW, iSE, iNE);
    }
  }

  buildBufferGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.vertexCount <= 65535) {
      geo.setIndex(new THREE.Uint16BufferAttribute(this.indices, 1));
    } else {
      geo.setIndex(new THREE.Uint32BufferAttribute(this.indices, 1));
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }
}

/** Deterministic 32-bit integer hash in [0, 1] for continuous 3D terrain & procedural low-poly rocks */
function terrainHash2D(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function terrainValueNoise(x: number, z: number, freq: number, seed: number): number {
  const gx = x * freq;
  const gz = z * freq;
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const fx = gx - x0;
  const fz = gz - z0;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const n00 = terrainHash2D(x0, z0, seed);
  const n10 = terrainHash2D(x0 + 1, z0, seed);
  const n01 = terrainHash2D(x0, z0 + 1, seed);
  const n11 = terrainHash2D(x0 + 1, z0 + 1, seed);

  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uz;
}

/**
 * Continuous world-space multi-octave rocky displacement in [-1, +1].
 * Mixes geological swells, eroded ruts, and sharp ridged basalt crags across cell borders.
 */
function sampleRockyNoiseNormalized(wx: number, wz: number): number {
  const macro = terrainValueNoise(wx, wz, 0.56, 4101) * 2 - 1;
  const mid = terrainValueNoise(wx + 7.3, wz - 3.1, 1.38, 4219) * 2 - 1;
  const ridgeRaw = 1 - Math.abs(terrainValueNoise(wx - 2.7, wz + 5.9, 2.72, 4337) * 2 - 1);
  const ridge = ridgeRaw * ridgeRaw * 2 - 0.86;
  const micro = terrainValueNoise(wx, wz, 4.5, 4451) * 2 - 1;
  const v = macro * 0.33 + mid * 0.31 + ridge * 0.25 + micro * 0.17;
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function isProjectileSprite(id: SpriteId): boolean {
  return (
    id === SpriteId.PROJ_PLASMA ||
    id === SpriteId.PROJ_BFG ||
    id === SpriteId.PROJ_IMP_FIREBALL ||
    id === SpriteId.PROJ_SPECTRE_ORB ||
    id === SpriteId.PROJ_HELL_BOLT ||
    id === SpriteId.PROJ_BOSS_ORB
  );
}

function isSinglePanelWallFixture(id: TextureId): boolean {
  return (
    id === TextureId.TERMINAL_WALL ||
    id === TextureId.EXIT_SWITCH ||
    id === TextureId.EXIT_SWITCH_ON ||
    id === TextureId.WALL_BLOOD_WARNING
  );
}

interface MaterialPbrProfile {
  metalness: number;
  roughMin: number;
  roughMax: number;
  bumpScale: number;
  envMapIntensity: number;
  emissiveIntensity: number;
  kind:
    | 'rock'
    | 'metal'
    | 'lab'
    | 'liquid_lava'
    | 'liquid_acid'
    | 'liquid_portal'
    | 'blood_metal'
    | 'blood_lab';
}

function getMaterialProfile(id: TextureId): MaterialPbrProfile {
  switch (id) {
    // --- WET LIQUIDS, LAVA & DIMENSIONAL BREACHES ---
    case TextureId.LAVA:
      return {
        metalness: 0.0,
        roughMin: 0.18,
        roughMax: 0.28,
        bumpScale: 0.074,
        envMapIntensity: 0.16,
        emissiveIntensity: 2.15,
        kind: 'liquid_lava'
      };
    case TextureId.ACID:
      return {
        metalness: 0.0,
        roughMin: 0.15,
        roughMax: 0.27,
        bumpScale: 0.034,
        envMapIntensity: 0.34,
        emissiveIntensity: 1.78,
        kind: 'liquid_acid'
      };
    case TextureId.PORTAL_WALL:
      return {
        metalness: 0.0,
        roughMin: 0.16,
        roughMax: 0.27,
        bumpScale: 0.064,
        envMapIntensity: 0.24,
        emissiveIntensity: 2.05,
        kind: 'liquid_portal'
      };

    // --- ROCK, VOLCANIC BASALT, CATACOMBS & EXTERIOR STONE FLOORS (100% MATTE, ZERO METALNESS) ---
    case TextureId.FLOOR_STONE:
      return {
        metalness: 0.0,
        roughMin: 0.93,
        roughMax: 0.98,
        bumpScale: 0.088,
        envMapIntensity: 0.03,
        emissiveIntensity: 1.0,
        kind: 'rock'
      };
    case TextureId.VOLCANIC_ROCK:
    case TextureId.SECRET_ROCK:
      return {
        metalness: 0.0,
        roughMin: 0.91,
        roughMax: 0.98,
        bumpScale: 0.094,
        envMapIntensity: 0.04,
        emissiveIntensity: 1.85,
        kind: 'rock'
      };
    case TextureId.HELL_BRICK:
    case TextureId.SECRET_BRICK:
      return {
        metalness: 0.0,
        roughMin: 0.90,
        roughMax: 0.97,
        bumpScale: 0.084,
        envMapIntensity: 0.05,
        emissiveIntensity: 1.65,
        kind: 'rock'
      };
    case TextureId.OBSIDIAN:
    case TextureId.SECRET_OBSIDIAN:
      return {
        metalness: 0.0,
        roughMin: 0.90,
        roughMax: 0.96,
        bumpScale: 0.082,
        envMapIntensity: 0.07,
        emissiveIntensity: 1.85,
        kind: 'rock'
      };

    // --- UAC BIO-LABS & TACTICAL CONSOLES (SURGICAL STEEL + GLOSSY WET TANKS / CRT GLASS) ---
    case TextureId.TERMINAL_WALL:
      return {
        metalness: 0.58,
        roughMin: 0.45,
        roughMax: 0.64,
        bumpScale: 0.046,
        envMapIntensity: 0.62,
        emissiveIntensity: 1.85,
        kind: 'lab'
      };
    case TextureId.LAB_WALL:
    case TextureId.SECRET_LAB:
      return {
        metalness: 0.56,
        roughMin: 0.43,
        roughMax: 0.61,
        bumpScale: 0.046,
        envMapIntensity: 0.62,
        emissiveIntensity: 1.75,
        kind: 'lab'
      };
    case TextureId.LAB_WALL_BLOOD:
    case TextureId.LAB_WALL_CLAWS:
      return {
        metalness: 0.56,
        roughMin: 0.43,
        roughMax: 0.61,
        bumpScale: 0.05,
        envMapIntensity: 0.6,
        emissiveIntensity: 1.65,
        kind: 'blood_lab'
      };

    // --- INDUSTRIAL METALS, BLAST DOORS, GRATES & BLOOD-STAINED BULKHEADS ---
    case TextureId.ARMORED_DOOR:
    case TextureId.DOOR_BLUE:
    case TextureId.DOOR_YELLOW:
    case TextureId.DOOR_RED:
      return {
        metalness: 0.74,
        roughMin: 0.42,
        roughMax: 0.59,
        bumpScale: 0.058,
        envMapIntensity: 0.78,
        emissiveIntensity: 1.7,
        kind: 'metal'
      };
    case TextureId.GRATE_WALL:
    case TextureId.FLOOR_GRATE:
      return {
        metalness: 0.72,
        roughMin: 0.42,
        roughMax: 0.62,
        bumpScale: 0.056,
        envMapIntensity: 0.72,
        emissiveIntensity: 1.2,
        kind: 'metal'
      };
    case TextureId.TECH_PIPES:
      return {
        metalness: 0.70,
        roughMin: 0.42,
        roughMax: 0.62,
        bumpScale: 0.06,
        envMapIntensity: 0.74,
        emissiveIntensity: 1.65,
        kind: 'metal'
      };
    case TextureId.DOOR_FRAME:
    case TextureId.FRAME_BLUE:
    case TextureId.FRAME_YELLOW:
    case TextureId.FRAME_RED:
      return {
        metalness: 0.68,
        roughMin: 0.43,
        roughMax: 0.62,
        bumpScale: 0.054,
        envMapIntensity: 0.7,
        emissiveIntensity: 1.75,
        kind: 'metal'
      };
    case TextureId.FLOOR_METAL:
      return {
        metalness: 0.66,
        roughMin: 0.43,
        roughMax: 0.63,
        bumpScale: 0.054,
        envMapIntensity: 0.68,
        emissiveIntensity: 1.2,
        kind: 'metal'
      };
    case TextureId.EXIT_SWITCH:
    case TextureId.EXIT_SWITCH_ON:
      return {
        metalness: 0.65,
        roughMin: 0.44,
        roughMax: 0.62,
        bumpScale: 0.052,
        envMapIntensity: 0.68,
        emissiveIntensity: 1.85,
        kind: 'metal'
      };
    case TextureId.CEIL_TECH:
      return {
        metalness: 0.58,
        roughMin: 0.48,
        roughMax: 0.65,
        bumpScale: 0.054,
        envMapIntensity: 0.54,
        emissiveIntensity: 1.0,
        kind: 'metal'
      };
    case TextureId.TECH_WALL_BLOOD:
    case TextureId.TECH_WALL_CLAWS:
    case TextureId.WALL_BLOOD_WARNING:
    case TextureId.FLOOR_METAL_BLOOD:
      return {
        metalness: 0.64,
        roughMin: 0.44,
        roughMax: 0.64,
        bumpScale: 0.056,
        envMapIntensity: 0.66,
        emissiveIntensity: 1.35,
        kind: 'blood_metal'
      };
    case TextureId.TECH_WALL:
    case TextureId.SECRET_TECH:
    default:
      return {
        metalness: 0.64,
        roughMin: 0.44,
        roughMax: 0.65,
        bumpScale: 0.055,
        envMapIntensity: 0.66,
        emissiveIntensity: 1.45,
        kind: 'metal'
      };
  }
}

/**
 * Hardware-accelerated WebGL 3D Renderer powered by Three.js (Phase 3D-1).
 * Drop-in replacement for the software `Raycaster` honoring `ENGINE_INTERFACES.md`.
 */
export class ThreeRenderer {
  private readonly glCanvas: HTMLCanvasElement;
  private readonly prevCanvasImageRendering: string;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly overlayCtx: CanvasRenderingContext2D;

  private readonly textures: TextureBank;
  private readonly sprites: ProceduralSpriteBank;
  private readonly isLittleEndian: boolean;
  private readonly isMobile: boolean;

  private readonly webgl: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly fog: THREE.FogExp2;
  private readonly baseFogColor: THREE.Color;

  // Lighting rig (DOOM 3 Horror Style)
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly flashlight: THREE.SpotLight;
  private readonly flashlightTarget: THREE.Object3D;
  private readonly pointLightPool: THREE.PointLight[] = [];
  private readonly lightCandidates: LightCandidate[] = [];

  // Skybox 3D dome
  private readonly skyGroup: THREE.Group;
  private readonly skyCylinderMat: THREE.MeshBasicMaterial;
  private readonly skyCapMat: THREE.MeshBasicMaterial;
  private readonly skyTextures: Record<SkyTheme, { tex: THREE.DataTexture; zenithColor: THREE.Color }>;
  private activeSkyTheme: SkyTheme = 'mars';

  // Texture & material banks (shared across levels)
  private readonly maxAnisotropy: number;
  private readonly wallTextureCache: (CachedWallTextureSet | undefined)[] = [];
  private readonly animatedWallSets: CachedWallTextureSet[] = [];
  private readonly spriteTextureCache: CachedSpriteTextureSet[] = [];

  // Current level merged geometry & dynamic doors / switches / 3D luminaires
  private readonly worldGroup: THREE.Group;
  private currentMapRef: LevelMap | null = null;
  private currentMapName = '';
  private currentFirstDoorRef: DoorState | null = null;
  private activeTerrainSubdiv = 0;
  private levelGeometryDirty = false;
  private readonly worldMeshBindings: WorldMeshMaterialBinding[] = [];
  private readonly doorEntries: DynamicDoorMeshEntry[] = [];
  private readonly switchEntries: DynamicSwitchMeshEntry[] = [];
  private readonly luminaireNodes: LuminaireFixtureNode[] = [];
  private readonly hazardLightNodes: HazardLightNode[] = [];

  // Instanced 3D Emissive Luminaire Domes & Fluorescent Tubes (2 draw calls total, 100% synced with lights)
  private readonly beaconDomeGeo: THREE.BufferGeometry;
  private readonly beaconDomeMat: THREE.MeshBasicMaterial;
  private readonly beaconDomeMesh: THREE.InstancedMesh;
  private readonly beaconDomeColors: Float32Array;
  private activeBeaconDomeCount = 0;

  private readonly lightTubeGeo: THREE.BufferGeometry;
  private readonly lightTubeMat: THREE.MeshBasicMaterial;
  private readonly lightTubeMesh: THREE.InstancedMesh;
  private readonly lightTubeColors: Float32Array;
  private activeLightTubeCount = 0;

  // Reusable 3D Billboard & Particle pools (zero per-frame heap allocations)
  private readonly billboardGroup: THREE.Group;
  private readonly billboardPool: PooledBillboardSlot[] = [];
  private activeBillboardCount = 0;

  private readonly particleGeo: THREE.PlaneGeometry;
  private readonly litParticleMat: THREE.MeshLambertMaterial;
  private readonly glowParticleMat: THREE.MeshBasicMaterial;
  private readonly litParticleMesh: THREE.InstancedMesh;
  private readonly glowParticleMesh: THREE.InstancedMesh;
  private readonly litParticleColors: Float32Array;
  private readonly glowParticleColors: Float32Array;

  // Live graphics settings state
  private graphicsPreset: GraphicsPreset = 'auto';
  private pixelRatioMode: PixelRatioScaleMode = 'auto';
  private flashlightShadows: FlashlightShadowMode = 'medium';
  private materialQuality: MaterialLightQuality = 'full';
  private particleDensity: ParticleDensityMode = 'high';
  private activeShadowMapSize = 0;
  private activePointLightBudget = FULL_LIGHT_BUDGET_PC;
  private autoScale = 1.0;

  // Dimensions
  private cssWidth = 480;
  private cssHeight = 270;
  private renderWidth = 480;
  private renderHeight = 270;
  private overlayWidth = 480;
  private overlayHeight = 270;

  // Scratch preallocated math objects & LUTs (zero GC per frame)
  private readonly lookTarget = new THREE.Vector3();
  private readonly tempColor = new THREE.Color();
  private readonly instMatrix = new THREE.Matrix4();
  private readonly instPos = new THREE.Vector3();
  private readonly instQuat = new THREE.Quaternion();
  private readonly instEuler = new THREE.Euler();
  private readonly instScale = new THREE.Vector3();
  private readonly skyBaseTint = new THREE.Color(0x90a2be);
  private readonly groundBaseTint = new THREE.Color(0x3b2622);
  private readonly furySkyTint = new THREE.Color(0xb84844);
  private readonly strobeRedTint = new THREE.Color(0x961c1a);
  private readonly flickerLut = new Float32Array(8);
  private readonly alarmPulseLut = new Float32Array(4);

  constructor(
    canvas: HTMLCanvasElement,
    textures: TextureBank,
    sprites: ProceduralSpriteBank,
    initialSettings?: ControlSettings,
    initialW = 480,
    initialH = 270
  ) {
    this.glCanvas = canvas;
    this.prevCanvasImageRendering = canvas.style.imageRendering;
    canvas.style.imageRendering = 'auto';

    this.textures = textures;
    this.sprites = sprites;
    this.isLittleEndian = textures.isLittleEndian;
    this.isMobile = detectMobileHardware();

    // 1. Transparent 2D Overlay Canvas Bridge for crisp pixel-art first-person weapons
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.id = 'pb-weapon-overlay-canvas';
    this.overlayCanvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;z-index:1;display:block;' +
      'pointer-events:none;touch-action:none;image-rendering:pixelated;image-rendering:crisp-edges;';
    if (canvas.parentElement) {
      canvas.insertAdjacentElement('afterend', this.overlayCanvas);
    }
    const oCtx = this.overlayCanvas.getContext('2d', { alpha: true });
    if (!oCtx) {
      throw new Error('PHOBOS BREACH: Failed to initialize 2D weapon overlay canvas context.');
    }
    this.overlayCtx = oCtx;
    this.overlayCtx.imageSmoothingEnabled = false;

    // 2. Hardware WebGLRenderer
    this.webgl = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isMobile,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance'
    });
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.08;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;

    this.maxAnisotropy = Math.min(8, Math.max(1, this.webgl.capabilities.getMaxAnisotropy()));

    // 3. Scene, Exponential Horror Fog & Perspective Camera
    this.scene = new THREE.Scene();
    this.baseFogColor = new THREE.Color().setRGB(
      textures.fogColor.r / 255,
      textures.fogColor.g / 255,
      textures.fogColor.b / 255,
      THREE.SRGBColorSpace
    );
    this.fog = new THREE.FogExp2(0x000000, 0.064);
    this.fog.color.copy(this.baseFogColor);
    this.scene.fog = this.fog;
    this.webgl.setClearColor(this.baseFogColor, 1);

    this.camera = new THREE.PerspectiveCamera(60.23, initialW / Math.max(1, initialH), 0.055, 110);
    this.camera.up.set(0, 1, 0);
    this.scene.add(this.camera);

    // 4. Horror Ambient + Tactical 3D SpotLight Flashlight attached to Camera
    this.hemiLight = new THREE.HemisphereLight(0x90a2be, 0x3b2622, 1.32);
    this.hemiLight.position.set(0, 10, 0);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0x6e788a, 0.42);
    this.scene.add(this.ambientLight);

    this.flashlight = new THREE.SpotLight(0xfff1dc, 23.0, 15.0, 0.5, 0.62, 1.45);
    // Offset slightly right & below eye (shoulder/weapon tactical mount) so shadows project visibly!
    this.flashlight.position.set(0.13, -0.09, 0.02);
    this.flashlight.shadow.camera.near = 0.16;
    this.flashlight.shadow.camera.far = 15.5;
    this.flashlight.shadow.bias = -0.0005;
    this.flashlight.shadow.normalBias = 0.018;
    this.flashlight.shadow.radius = 2.2;

    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0, 0, -9.0);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    // 5. Fixed Pool of Dynamic PointLights (kept at constant visible count per quality tier to prevent shader recompiles)
    for (let i = 0; i < MAX_POINT_LIGHT_POOL; i++) {
      const pl = new THREE.PointLight(0xffaa55, 0, 5.0, 1.6);
      pl.castShadow = false;
      pl.position.set(0, -50, 0);
      this.scene.add(pl);
      this.pointLightPool.push(pl);
    }
    for (let i = 0; i < MAX_LIGHT_CANDIDATES; i++) {
      this.lightCandidates.push({
        x: 0,
        y: 0,
        z: 0,
        r: 1,
        g: 1,
        b: 1,
        distance: 4,
        intensity: 0,
        score: 0,
        dedupGroup: 0
      });
    }

    // 6. Synthesize PBR Wall Textures (map + bumpMap + roughnessMap + emissiveMap) & Sprite Bank
    this.buildWallTextureBank();
    this.buildSpriteTextureBank();

    // 7. 3D Skybox Dome (Mars & Hell)
    this.skyTextures = {
      mars: this.createSkyboxDataTexture(textures.skyboxes.mars ?? textures.skybox),
      hell: this.createSkyboxDataTexture(textures.skyboxes.hell ?? textures.skybox)
    };
    this.skyGroup = new THREE.Group();
    const cylGeo = new THREE.CylinderGeometry(74, 74, 44, 48, 1, true);
    // Align inward cylinder UVs so azimuth matches atan2(dirZ, dirX) and v=0.8625 sits at eye horizon
    const cylUv = cylGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < cylUv.count; i++) {
      const u = cylUv.getX(i);
      const v = cylUv.getY(i);
      cylUv.setXY(i, 1.0 - u, 1.0 - v);
    }
    this.skyCylinderMat = new THREE.MeshBasicMaterial({
      map: this.skyTextures.mars.tex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false
    });
    const skyCylMesh = new THREE.Mesh(cylGeo, this.skyCylinderMat);
    skyCylMesh.renderOrder = -10;
    skyCylMesh.frustumCulled = false;

    const capGeo = new THREE.CircleGeometry(74.5, 48);
    capGeo.rotateX(Math.PI * 0.5);
    capGeo.translate(0, 21.9, 0);
    this.skyCapMat = new THREE.MeshBasicMaterial({
      color: this.skyTextures.mars.zenithColor,
      side: THREE.FrontSide,
      fog: false,
      depthWrite: false
    });
    const skyCapMesh = new THREE.Mesh(capGeo, this.skyCapMat);
    skyCapMesh.renderOrder = -10;
    skyCapMesh.frustumCulled = false;

    this.skyGroup.add(skyCylMesh, skyCapMesh);
    this.scene.add(this.skyGroup);

    // 8. World Container Group
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    // 9. Reusable 3D Billboard Entity Pool
    this.billboardGroup = new THREE.Group();
    this.scene.add(this.billboardGroup);
    this.initBillboardPool();

    // 10. Zero-Allocation Instanced 3D Particles (Lit Blood/Gibs + Unlit Sparks/Plasma/Fire)
    this.particleGeo = new THREE.PlaneGeometry(1, 1);
    this.litParticleMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide
    });
    this.glowParticleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      fog: true
    });

    this.litParticleMesh = new THREE.InstancedMesh(
      this.particleGeo,
      this.litParticleMat,
      MAX_PARTICLE_INSTANCES
    );
    this.litParticleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.litParticleColors = new Float32Array(MAX_PARTICLE_INSTANCES * 3);
    this.litParticleMesh.instanceColor = new THREE.InstancedBufferAttribute(
      this.litParticleColors,
      3
    );
    this.litParticleMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.litParticleMesh.count = 0;
    this.litParticleMesh.frustumCulled = false;
    this.scene.add(this.litParticleMesh);

    this.glowParticleMesh = new THREE.InstancedMesh(
      this.particleGeo,
      this.glowParticleMat,
      MAX_PARTICLE_INSTANCES
    );
    this.glowParticleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.glowParticleColors = new Float32Array(MAX_PARTICLE_INSTANCES * 3);
    this.glowParticleMesh.instanceColor = new THREE.InstancedBufferAttribute(
      this.glowParticleColors,
      3
    );
    this.glowParticleMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.glowParticleMesh.count = 0;
    this.glowParticleMesh.frustumCulled = false;
    this.scene.add(this.glowParticleMesh);

    // 11. Instanced 3D Emissive Luminaire Domes (Emergency Red Klaxons & Crypt Lanterns)
    const domeGeo = new THREE.CylinderGeometry(0.048, 0.068, 0.086, 8, 1, false);
    domeGeo.translate(0, 0.043, 0); // Base anchored at local y=0, lens tip at y=+0.086
    this.beaconDomeGeo = domeGeo;
    this.beaconDomeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      fog: true
    });
    this.beaconDomeMesh = new THREE.InstancedMesh(
      this.beaconDomeGeo,
      this.beaconDomeMat,
      MAX_BEACON_DOME_INSTANCES
    );
    this.beaconDomeColors = new Float32Array(MAX_BEACON_DOME_INSTANCES * 3);
    this.beaconDomeColors.fill(1.0);
    this.beaconDomeMesh.instanceColor = new THREE.InstancedBufferAttribute(
      this.beaconDomeColors,
      3
    );
    this.beaconDomeMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.beaconDomeMesh.count = 0;
    this.beaconDomeMesh.frustumCulled = false;
    this.scene.add(this.beaconDomeMesh);

    // 12. Instanced 3D Emissive Fluorescent & Recessed Industrial Tubes
    const tubeGeo = new THREE.CylinderGeometry(0.5, 0.5, 1.0, 6, 1, false);
    tubeGeo.rotateZ(Math.PI * 0.5); // Unit length along local X [-0.5..+0.5], unit diameter in YZ
    this.lightTubeGeo = tubeGeo;
    this.lightTubeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      fog: true
    });
    this.lightTubeMesh = new THREE.InstancedMesh(
      this.lightTubeGeo,
      this.lightTubeMat,
      MAX_LIGHT_TUBE_INSTANCES
    );
    this.lightTubeColors = new Float32Array(MAX_LIGHT_TUBE_INSTANCES * 3);
    this.lightTubeColors.fill(1.0);
    this.lightTubeMesh.instanceColor = new THREE.InstancedBufferAttribute(
      this.lightTubeColors,
      3
    );
    this.lightTubeMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.lightTubeMesh.count = 0;
    this.lightTubeMesh.frustumCulled = false;
    this.scene.add(this.lightTubeMesh);

    if (initialSettings) {
      this.applyGraphicsSettings(initialSettings);
    } else {
      this.syncQualityPipeline(true);
    }

    this.resize(initialW, initialH);
  }

  /** Applies persistent 3D graphics settings live without restarting the mission */
  applyGraphicsSettings(settings: ControlSettings): void {
    const prevMatQuality = this.materialQuality;
    const prevShadows = this.flashlightShadows;
    const prevPixelRatioMode = this.pixelRatioMode;
    const prevPreset = this.graphicsPreset;

    this.graphicsPreset = settings.graphicsPreset;
    this.pixelRatioMode = settings.pixelRatioMode;
    this.flashlightShadows = settings.flashlightShadows;
    this.materialQuality = settings.materialQuality;
    this.particleDensity = settings.particleDensity;

    if (
      prevMatQuality !== this.materialQuality ||
      prevShadows !== this.flashlightShadows ||
      prevPreset !== this.graphicsPreset
    ) {
      this.syncQualityPipeline(prevMatQuality !== this.materialQuality);
    }

    if (
      this.activeTerrainSubdiv > 0 &&
      this.resolveTerrainSubdivisions() !== this.activeTerrainSubdiv
    ) {
      this.levelGeometryDirty = true;
    }

    if (
      prevPixelRatioMode !== this.pixelRatioMode ||
      prevPreset !== this.graphicsPreset
    ) {
      this.applyWebglViewportSize();
    }
  }

  /** Updates dynamic FPS resolution scaler multiplier (used when `pixelRatioMode === 'auto'`) */
  setAutoResolutionScale(scale: number): void {
    const clamped = Math.max(0.6, Math.min(1.25, scale));
    if (Math.abs(clamped - this.autoScale) < 0.01) return;
    this.autoScale = clamped;
    if (this.pixelRatioMode === 'auto') {
      this.applyWebglViewportSize();
    }
  }

  resize(width: number, height: number): void {
    const cssW = Math.max(120, Math.floor(width));
    const cssH = Math.max(120, Math.floor(height));
    this.cssWidth = cssW;
    this.cssHeight = cssH;

    this.applyWebglViewportSize();

    // Size the crisp 2D weapon overlay canvas preserving exact viewport aspect ratio
    const aspect = cssW / cssH;
    let ow: number;
    let oh: number;
    if (aspect >= 1) {
      oh = WEAPON_OVERLAY_SHORT_AXIS;
      ow = WEAPON_OVERLAY_SHORT_AXIS * aspect;
    } else {
      ow = WEAPON_OVERLAY_SHORT_AXIS;
      oh = WEAPON_OVERLAY_SHORT_AXIS / aspect;
    }
    const longest = Math.max(ow, oh);
    if (longest > WEAPON_OVERLAY_MAX_AXIS) {
      const s = WEAPON_OVERLAY_MAX_AXIS / longest;
      ow *= s;
      oh *= s;
    }
    const finalOw = Math.max(120, Math.round(ow) & ~1);
    const finalOh = Math.max(120, Math.round(oh) & ~1);

    if (finalOw !== this.overlayWidth || finalOh !== this.overlayHeight) {
      this.overlayWidth = finalOw;
      this.overlayHeight = finalOh;
      this.overlayCanvas.width = finalOw;
      this.overlayCanvas.height = finalOh;
      this.overlayCtx.imageSmoothingEnabled = false;
    }
  }

  getWidth(): number {
    return this.overlayWidth;
  }

  getHeight(): number {
    return this.overlayHeight;
  }

  /** Returns actual WebGL 3D framebuffer width in physical pixels for HUD telemetry */
  getRenderWidth(): number {
    return this.renderWidth;
  }

  /** Returns actual WebGL 3D framebuffer height in physical pixels for HUD telemetry */
  getRenderHeight(): number {
    return this.renderHeight;
  }

  getContext(): CanvasRenderingContext2D {
    return this.overlayCtx;
  }

  render(
    world: World,
    player: PlayerState,
    elapsedSeconds: number,
    billboards: readonly BillboardSprite[] = [],
    particles: readonly Particle25D[] = [],
    dynamicLights: readonly DynamicLight[] = [],
    ambientLightBias = 0,
    flashlightPower = 1.0,
    hasActiveParticles = true
  ): void {
    // 0. Clear transparent 2D weapon overlay canvas every frame before GameLoop draws weapon/cinematics
    this.overlayCtx.clearRect(0, 0, this.overlayWidth, this.overlayHeight);

    const map = world.map;
    const doors = world.getAllDoors();
    const firstDoor = doors.length > 0 ? doors[0] : null;

    // 1. Rebuild merged 3D level geometry whenever the active map, world instance, or Low/High subdivision tier changes
    if (
      this.levelGeometryDirty ||
      map !== this.currentMapRef ||
      map.name !== this.currentMapName ||
      firstDoor !== this.currentFirstDoorRef
    ) {
      this.rebuildLevelGeometry(world);
    }

    // 2. Precompute broken-fluorescent stutter (with true 0.0 dead-ballast blackouts) & red klaxon pulse phases
    for (let k = 0; k < 8; k++) {
      const t = elapsedSeconds * (7.4 + k * 1.08) + k * 2.37;
      const wave = Math.sin(t) + 0.68 * Math.sin(t * 3.7) + 0.48 * Math.cos(t * 7.3);
      this.flickerLut[k] =
        wave > 0.68 ? 1.32 : wave < -0.46 ? 0.0 : wave < 0.04 ? 0.34 : 0.78;
    }
    for (let k = 0; k < 4; k++) {
      const raw = Math.max(0, Math.sin(elapsedSeconds * 3.85 + k * 1.57));
      this.alarmPulseLut[k] = raw <= 0.08 ? 0.0 : Math.pow((raw - 0.08) / 0.92, 1.55);
    }

    // 3. Advance animated PBR textures (LAVA, ACID, PORTAL_WALL) with zero GPU re-uploads
    this.updateAnimatedTextures(elapsedSeconds);

    // 4. Sync interactive exit switches & sliding 3D doors
    this.updateSwitchesAndDoors(map);

    // 5. Sync exact 3D Camera Pose, Pitch, Death Roll & Hitscan-aligned FOV
    const mapMaskX = map.width - 1;
    const mapMaskY = map.height - 1;
    const startCellIdx = (((player.y | 0) & mapMaskY) << map.widthShift) + ((player.x | 0) & mapMaskX);
    const camTerrainBump = Math.max(0, this.sampleVisualFloorOffset(map, player.x, player.y));
    const camMinY = map.floorHeightGrid[startCellIdx] + camTerrainBump + 0.085;
    const ceilHasSky = map.ceilGrid[startCellIdx] === TextureId.NONE;
    const rawCeilY = ceilHasSky
      ? Math.max(map.ceilHeightGrid[startCellIdx], map.floorHeightGrid[startCellIdx] + 4.5)
      : map.ceilHeightGrid[startCellIdx];
    const camMaxY = Math.max(camMinY + 0.04, rawCeilY - 0.08);
    const eyeY = Math.max(camMinY, Math.min(camMaxY, player.eyeZ + player.shakeZOffset));
    const viewAngle = player.angle + player.shakeAngleOffset;

    const dirX = Math.cos(viewAngle);
    const dirZ = Math.sin(viewAngle);

    // Match Raycaster's exact aspect-adaptive FOV + sprint fovBoost so crosshair & hitscan align 100%
    const aspect = this.cssWidth / Math.max(1, this.cssHeight);
    const baseTanHalfVFov = 0.58 + player.fovBoost;
    const planeLen = Math.max(0.64 + player.fovBoost, baseTanHalfVFov * aspect);
    const tanHalfVFov = planeLen / Math.max(0.2, aspect);
    const targetFovDeg = THREE.MathUtils.radToDeg(2 * Math.atan(tanHalfVFov));
    if (Math.abs(this.camera.fov - targetFovDeg) > 0.01 || Math.abs(this.camera.aspect - aspect) > 0.001) {
      this.camera.fov = targetFovDeg;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    this.camera.up.set(0, 1, 0);
    this.camera.position.set(player.x, eyeY, player.y);
    this.lookTarget.set(player.x + dirX, eyeY + player.pitch, player.y + dirZ);
    this.camera.lookAt(this.lookTarget);
    if (Math.abs(player.deathTiltRad) > 0.0005) {
      // Roll around optical local Z axis without shifting center crosshair ray
      this.camera.rotateZ(-player.deathTiltRad);
    }
    this.camera.updateMatrixWorld(true);

    // Keep Skybox dome centered around camera with skyHorizonY (86.25% down from top) locked at eyeY
    this.skyGroup.position.set(player.x, eyeY + 15.95, player.y);

    // 6. Horror Ambient Bias, Fog, Cinematic Level 4 Blackout/Strobe, 3D Luminaires & Tactical Flashlight
    this.updateAtmosphereAndLights(
      world,
      player,
      eyeY,
      elapsedSeconds,
      billboards,
      dynamicLights,
      ambientLightBias,
      flashlightPower
    );

    // 7. Update 3D Billboards (Enemies, Pickups, Barrels, Corpses, Projectiles)
    this.updateBillboards(map, player, viewAngle, billboards, ambientLightBias);

    // 8. Update Zero-Allocation Instanced 3D Particles
    this.updateParticles(particles, hasActiveParticles);

    // 9. Execute GPU WebGL 3D Render Pass
    this.webgl.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposeCurrentLevelGeometries();

    for (let i = 0; i < this.billboardPool.length; i++) {
      this.billboardPool[i].mesh.geometry.dispose();
    }
    this.billboardPool.length = 0;

    this.particleGeo.dispose();
    this.litParticleMat.dispose();
    this.glowParticleMat.dispose();
    this.litParticleMesh.dispose();
    this.glowParticleMesh.dispose();

    this.beaconDomeGeo.dispose();
    this.beaconDomeMat.dispose();
    this.beaconDomeMesh.dispose();
    this.lightTubeGeo.dispose();
    this.lightTubeMat.dispose();
    this.lightTubeMesh.dispose();

    for (const child of this.skyGroup.children) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
    }
    this.skyCylinderMat.dispose();
    this.skyCapMat.dispose();
    this.skyTextures.mars.tex.dispose();
    this.skyTextures.hell.tex.dispose();

    for (let id = 1; id <= MAX_TEXTURE_ID; id++) {
      const set = this.wallTextureCache[id];
      if (!set) continue;
      for (const f of set.frames) {
        f.map.dispose();
        f.bumpMap.dispose();
        f.roughnessMap.dispose();
        f.emissiveMap?.dispose();
      }
      set.pbrMat.dispose();
      set.basicMat.dispose();
    }

    for (let i = 0; i < this.spriteTextureCache.length; i++) {
      const sp = this.spriteTextureCache[i];
      if (!sp) continue;
      sp.colorTex.dispose();
      sp.emissiveTex?.dispose();
      sp.silhouetteTex?.dispose();
      sp.pbrLitMat?.dispose();
      sp.basicLitMat?.dispose();
      sp.fullBrightMat?.dispose();
      sp.whiteHitMat?.dispose();
      sp.redHitMat?.dispose();
    }

    this.flashlight.shadow.map?.dispose();
    this.webgl.dispose();
    this.overlayCanvas.remove();
    this.glCanvas.style.imageRendering = this.prevCanvasImageRendering;
  }

  // ===========================================================================
  // GRAPHICS QUALITY PIPELINE & VIEWPORT DPR SCALING
  // ===========================================================================

  private computeEffectivePixelRatio(): number {
    const nativeDpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));

    switch (this.pixelRatioMode) {
      case 'low':
        return this.isMobile
          ? Math.max(0.6, Math.min(0.85, nativeDpr * 0.5))
          : Math.max(0.62, Math.min(0.85, nativeDpr * 0.65));
      case 'medium':
        return Math.min(nativeDpr, 1.0);
      case 'high':
        if (this.graphicsPreset === 'auto' && this.isMobile) {
          return Math.min(nativeDpr, 1.5);
        }
        return Math.min(nativeDpr, 1.6);
      case 'native':
        return nativeDpr;
      case 'auto':
      default: {
        const baseTarget = this.isMobile
          ? Math.min(nativeDpr, 1.35)
          : Math.min(nativeDpr, 1.65);
        const scaled = baseTarget * this.autoScale;
        const maxAuto = this.isMobile ? 1.5 : 2.0;
        return Math.max(0.6, Math.min(maxAuto, +scaled.toFixed(2)));
      }
    }
  }

  private applyWebglViewportSize(): void {
    const dpr = this.computeEffectivePixelRatio();
    this.webgl.setPixelRatio(dpr);
    this.webgl.setSize(this.cssWidth, this.cssHeight, false);
    this.renderWidth = Math.max(120, Math.round(this.cssWidth * dpr));
    this.renderHeight = Math.max(120, Math.round(this.cssHeight * dpr));
    this.camera.aspect = this.cssWidth / Math.max(1, this.cssHeight);
    this.camera.updateProjectionMatrix();
  }

  private resolveTerrainSubdivisions(): number {
    if (this.graphicsPreset === 'low' || this.materialQuality === 'basic') {
      return 2;
    }
    if (this.graphicsPreset === 'medium' || (this.graphicsPreset === 'auto' && this.isMobile)) {
      return 3;
    }
    return 4;
  }

  private resolvePointLightBudget(): number {
    if (this.graphicsPreset === 'low' || this.materialQuality === 'basic') {
      return this.isMobile ? BASIC_LIGHT_BUDGET_MOBILE : BASIC_LIGHT_BUDGET_PC;
    }
    if (this.graphicsPreset === 'medium') {
      return this.isMobile ? MEDIUM_LIGHT_BUDGET_MOBILE : MEDIUM_LIGHT_BUDGET_PC;
    }
    return this.isMobile ? FULL_LIGHT_BUDGET_MOBILE : FULL_LIGHT_BUDGET_PC;
  }

  private syncQualityPipeline(swapMaterials: boolean): void {
    // 1. Dynamic Flashlight Soft Shadows
    const enableShadows = this.flashlightShadows !== 'off';
    const targetShadowSize =
      this.flashlightShadows === 'high' ? 2048 : this.flashlightShadows === 'medium' ? 1024 : 0;

    this.webgl.shadowMap.enabled = enableShadows;
    this.flashlight.castShadow = enableShadows;

    if (enableShadows && targetShadowSize !== this.activeShadowMapSize) {
      this.activeShadowMapSize = targetShadowSize;
      this.flashlight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      if (this.flashlight.shadow.map) {
        this.flashlight.shadow.map.dispose();
        this.flashlight.shadow.map = null;
      }
    }

    // 2. Active Dynamic PointLight Pool Budget (constant visible count per tier avoids mid-combat shader compiles)
    this.activePointLightBudget = this.resolvePointLightBudget();

    for (let i = 0; i < MAX_POINT_LIGHT_POOL; i++) {
      const pl = this.pointLightPool[i];
      const inBudget = i < this.activePointLightBudget;
      pl.visible = inBudget;
      if (!inBudget) {
        pl.intensity = 0;
      }
    }

    // 3. Live swap between Standard PBR (bump/roughness) and fast Lambert materials
    if (swapMaterials) {
      const usePbr = this.materialQuality === 'full';
      for (let i = 0; i < this.worldMeshBindings.length; i++) {
        const b = this.worldMeshBindings[i];
        b.mesh.material = this.getWallMaterial(b.texId, usePbr);
      }
      for (let i = 0; i < this.doorEntries.length; i++) {
        const d = this.doorEntries[i];
        d.mesh.material = this.getWallMaterial(d.texId, usePbr);
      }
      for (let i = 0; i < this.switchEntries.length; i++) {
        const sw = this.switchEntries[i];
        sw.mesh.material = this.getWallMaterial(sw.currentTexId, usePbr);
      }
    }
  }

  private getWallMaterial(texId: TextureId, usePbr: boolean): THREE.Material {
    const set =
      this.wallTextureCache[texId] ?? this.wallTextureCache[TextureId.TECH_WALL]!;
    return usePbr ? set.pbrMat : set.basicMat;
  }

  // ===========================================================================
  // PROCEDURAL PBR TEXTURE SYNTHESIS (128x128 ALBEDO + BUMP + ROUGHNESS + EMISSIVE)
  // ===========================================================================

  private unpackPixel(packed: number, out: Uint8Array, offset: number): void {
    if (packed === 0) {
      out[offset] = 0;
      out[offset + 1] = 0;
      out[offset + 2] = 0;
      out[offset + 3] = 0;
      return;
    }
    if (this.isLittleEndian) {
      out[offset] = packed & 0xff;
      out[offset + 1] = (packed >>> 8) & 0xff;
      out[offset + 2] = (packed >>> 16) & 0xff;
      out[offset + 3] = 255;
    } else {
      out[offset] = (packed >>> 24) & 0xff;
      out[offset + 1] = (packed >>> 16) & 0xff;
      out[offset + 2] = (packed >>> 8) & 0xff;
      out[offset + 3] = 255;
    }
  }

  private buildPbrFrameMaps(
    frame: TextureFrame,
    profile: MaterialPbrProfile,
    transparent: boolean,
    hasEmissive: boolean
  ): FrameTextureMaps {
    const count = TEX_SIZE * TEX_SIZE;
    const rgba = new Uint8Array(count * 4);
    const lumaBuf = new Float32Array(count);
    const wetBloodMask = new Uint8Array(count);
    const rustOrPaintMask = new Uint8Array(count);

    for (let i = 0; i < count; i++) {
      const o = i * 4;
      this.unpackPixel(frame.raw[i], rgba, o);
      if (!transparent) {
        rgba[o + 3] = 255;
      }
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      lumaBuf[i] = (r * 0.299 + g * 0.587 + b * 0.114) / 255;

      // Detect wet vs dried arterial blood on bloodied walls/floors
      if (
        (profile.kind === 'blood_metal' || profile.kind === 'blood_lab') &&
        r > 36 &&
        r > g * 1.78 &&
        r > b * 1.75
      ) {
        // Fresh thick arterial crimson has higher red intensity than dried dark coagulated crust
        wetBloodMask[i] = r >= 54 ? 2 : 1;
      } else if (
        (profile.kind === 'metal' ||
          profile.kind === 'blood_metal' ||
          profile.kind === 'lab' ||
          profile.kind === 'blood_lab') &&
        frame.emissive[i] <= 8 &&
        r > b + 15 &&
        r > g + 8
      ) {
        // Oxidized rust patches & dirty ochre hazard stripes are dielectric and matte
        rustOrPaintMask[i] = 1;
      }
    }

    const bumpData = new Uint8Array(count * 4);
    const roughData = new Uint8Array(count * 4);
    const emissiveData = hasEmissive ? new Uint8Array(count * 4) : null;
    const mask = TEX_SIZE - 1;

    for (let y = 0; y < TEX_SIZE; y++) {
      const yUp = ((y - 1) & mask) * TEX_SIZE;
      const yRow = y * TEX_SIZE;
      const yDn = ((y + 1) & mask) * TEX_SIZE;

      for (let x = 0; x < TEX_SIZE; x++) {
        const i = yRow + x;
        const o = i * 4;
        const lum = lumaBuf[i];
        const nbrAvg =
          (lumaBuf[yRow + ((x - 1) & mask)] +
            lumaBuf[yRow + ((x + 1) & mask)] +
            lumaBuf[yUp + x] +
            lumaBuf[yDn + x]) *
          0.25;
        const highPass = lum - nbrAvg;
        const emitByte = frame.emissive[i];
        const emitNorm = emitByte / 255;
        const bloodState = wetBloodMask[i];
        const isRustOrPaint = rustOrPaintMask[i] === 1;

        // 1. Procedural Bump Height (rivets, diamond lugs & rock crags embossed; mortar & seams recessed)
        let hVal = lum * 0.64 + highPass * 1.65 + 0.18;
        if (bloodState === 2) {
          hVal += 0.08;
        } else if (profile.kind === 'liquid_lava') {
          hVal = (1.0 - emitNorm) * 0.76 + highPass * 1.3;
        } else if (profile.kind === 'liquid_acid' || profile.kind === 'liquid_portal') {
          hVal = 0.45 + highPass * 1.35;
        }
        const bumpByte = clampByte(hVal * 255);
        bumpData[o] = bumpByte;
        bumpData[o + 1] = bumpByte;
        bumpData[o + 2] = bumpByte;
        bumpData[o + 3] = 255;

        // 2. Physically Differentiated Roughness (.g) & Metalness Mask (.b)
        let roughNorm: number;
        let metalMask = 1.0;

        if (bloodState === 2) {
          // Fresh wet arterial blood: low roughness liquid sheen, strictly dielectric
          roughNorm = 0.15 + (1 - lum) * 0.11;
          metalMask = 0.0;
        } else if (bloodState === 1) {
          // Dried coagulated blood crust: rough matte organic crust, non-metallic
          roughNorm = 0.86 + (1 - lum) * 0.1;
          metalMask = 0.0;
        } else {
          switch (profile.kind) {
            case 'rock': {
              // Rock, volcanic basalt, catacomb masonry & stone floors: 0.90..0.98 matte & rough;
              // ONLY molten magma / bleeding fissures (emitByte > 42) have wet liquid sheen
              if (emitByte > 42) {
                roughNorm = 0.19 + (1 - emitNorm) * 0.1;
              } else {
                const span = profile.roughMax - profile.roughMin;
                roughNorm = profile.roughMin + (1 - clamp01(lum * 1.25)) * span;
              }
              metalMask = 0.0;
              break;
            }
            case 'liquid_lava': {
              // Molten glowing lava veins are fluid (0.18..0.28); cooled black basalt crust is completely matte (0.92..0.97)
              if (emitNorm > 0.16) {
                roughNorm = profile.roughMin + (1 - emitNorm) * (profile.roughMax - profile.roughMin);
              } else {
                roughNorm = 0.92 + (1 - lum) * 0.05;
              }
              metalMask = 0.0;
              break;
            }
            case 'liquid_acid': {
              roughNorm = profile.roughMin + (1 - clamp01(lum * 1.3)) * (profile.roughMax - profile.roughMin);
              metalMask = 0.0;
              break;
            }
            case 'liquid_portal': {
              // Outer fractured stone rim stays matte (0.91..0.97); wet biomechanical flesh & rift gleam (0.16..0.27)
              if (emitByte > 20 || rgba[o] > 42) {
                roughNorm = profile.roughMin + (1 - clamp01(emitNorm + 0.25)) * (profile.roughMax - profile.roughMin);
              } else {
                roughNorm = 0.91 + (1 - lum) * 0.06;
              }
              metalMask = 0.0;
              break;
            }
            case 'lab':
            case 'blood_lab': {
              if (emitByte > 24) {
                // Curved CRT monitor glass, specimen tank fluid & status lamps
                roughNorm = 0.16 + (1 - emitNorm) * 0.09;
                metalMask = 0.06;
              } else if (isRustOrPaint || lum < 0.11) {
                roughNorm = 0.84 + (1 - lum) * 0.11;
                metalMask = 0.12;
              } else {
                const edgeGlint = clamp01(lum * 1.15 + highPass * 1.8);
                roughNorm = profile.roughMax - edgeGlint * (profile.roughMax - profile.roughMin);
                metalMask = 0.78 + edgeGlint * 0.22;
              }
              break;
            }
            case 'metal':
            case 'blood_metal':
            default: {
              if (emitByte > 28) {
                // Armored glass lock/status beacons on doors & switches
                roughNorm = 0.18 + (1 - emitNorm) * 0.08;
                metalMask = 0.08;
              } else if (isRustOrPaint) {
                // Oxidized rust & chipped ochre hazard paint: matte & non-metallic!
                roughNorm = 0.85 + (1 - lum) * 0.11;
                metalMask = 0.08;
              } else if (lum < 0.12) {
                // Deep panel seams, oil soot & grime recesses: matte dirt
                roughNorm = 0.84 + (0.12 - lum) * 0.9;
                metalMask = 0.16;
              } else {
                // Brushed UAC steel: bare rivets, diamond lugs & bevels glint (0.42..0.65)
                const edgePolish = clamp01((lum - 0.12) * 1.35 + highPass * 2.1);
                roughNorm = profile.roughMax - edgePolish * (profile.roughMax - profile.roughMin);
                metalMask = 0.74 + edgePolish * 0.26;
              }
              break;
            }
          }
        }

        const roughByte = clampByte(clamp01(roughNorm) * 255);
        const metalByte = clampByte(clamp01(metalMask) * 255);
        roughData[o] = roughByte;
        roughData[o + 1] = roughByte; // Three.js roughnessMap reads Green (.g)
        roughData[o + 2] = metalByte; // Three.js metalnessMap reads Blue (.b)
        roughData[o + 3] = 255;

        // 3. Procedural Emissive Map strictly restricted to true emissive texels (`frame.emissive > 8`)
        if (emissiveData) {
          if (emitByte > 8) {
            const boost = 0.32 + emitNorm * 1.02;
            emissiveData[o] = clampByte(rgba[o] * boost);
            emissiveData[o + 1] = clampByte(rgba[o + 1] * boost);
            emissiveData[o + 2] = clampByte(rgba[o + 2] * boost);
          }
          emissiveData[o + 3] = 255;
        }
      }
    }

    const configureDataTex = (
      data: Uint8Array,
      srgb: boolean,
      isCutout: boolean
    ): THREE.DataTexture => {
      const tex = new THREE.DataTexture(data, TEX_SIZE, TEX_SIZE, THREE.RGBAFormat);
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.magFilter = isCutout ? THREE.NearestFilter : THREE.LinearFilter;
      tex.minFilter = isCutout ? THREE.NearestMipmapLinearFilter : THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = this.maxAnisotropy;
      tex.needsUpdate = true;
      return tex;
    };

    return {
      map: configureDataTex(rgba, true, transparent),
      bumpMap: configureDataTex(bumpData, false, false),
      roughnessMap: configureDataTex(roughData, false, false),
      emissiveMap: emissiveData ? configureDataTex(emissiveData, true, false) : null
    };
  }

  private buildWallTextureBank(): void {
    for (let id = 1; id <= MAX_TEXTURE_ID; id++) {
      const proc = this.textures.byId[id];
      if (!proc || proc.frames.length === 0) continue;

      const texId = id as TextureId;
      const profile = getMaterialProfile(texId);
      const isCutout = proc.transparent;

      let hasEmissive = false;
      for (let f = 0; f < proc.frames.length && !hasEmissive; f++) {
        const em = proc.frames[f].emissive;
        for (let i = 0; i < em.length; i++) {
          if (em[i] > 8) {
            hasEmissive = true;
            break;
          }
        }
      }

      const frames: FrameTextureMaps[] = [];
      for (let f = 0; f < proc.frames.length; f++) {
        frames.push(this.buildPbrFrameMaps(proc.frames[f], profile, isCutout, hasEmissive));
      }

      const f0 = frames[0];
      const side = isCutout ? THREE.DoubleSide : THREE.FrontSide;
      const alphaTest = isCutout ? 0.45 : 0;

      const pbrMat = new THREE.MeshStandardMaterial({
        map: f0.map,
        bumpMap: f0.bumpMap,
        bumpScale: profile.bumpScale,
        roughnessMap: f0.roughnessMap,
        roughness: 1.0, // Driven per-texel by procedural roughnessMap (.g)
        metalnessMap: profile.metalness > 0 ? f0.roughnessMap : null,
        metalness: profile.metalness, // Scaled per-texel by metalness mask (.b) so rust/blood/dirt stay dielectric
        envMapIntensity: profile.envMapIntensity,
        vertexColors: true,
        side,
        alphaTest
      });

      const basicMat = new THREE.MeshLambertMaterial({
        map: f0.map,
        vertexColors: true,
        side,
        alphaTest
      });

      if (f0.emissiveMap) {
        pbrMat.emissive.setHex(0xffffff);
        pbrMat.emissiveMap = f0.emissiveMap;
        pbrMat.emissiveIntensity = profile.emissiveIntensity;

        basicMat.emissive.setHex(0xffffff);
        basicMat.emissiveMap = f0.emissiveMap;
        basicMat.emissiveIntensity = profile.emissiveIntensity * 0.92;
      }

      const entry: CachedWallTextureSet = {
        id: texId,
        transparent: isCutout,
        fps: proc.fps,
        frames,
        currentFrameIdx: 0,
        pbrMat,
        basicMat
      };

      this.wallTextureCache[id] = entry;
      if (frames.length > 1 && proc.fps > 0) {
        this.animatedWallSets.push(entry);
      }
    }
  }

  private updateAnimatedTextures(elapsedSeconds: number): void {
    for (let i = 0; i < this.animatedWallSets.length; i++) {
      const set = this.animatedWallSets[i];
      const frameIdx = ((elapsedSeconds * set.fps) | 0) % set.frames.length;
      if (frameIdx !== set.currentFrameIdx) {
        set.currentFrameIdx = frameIdx;
        const fm = set.frames[frameIdx];
        set.pbrMat.map = fm.map;
        set.pbrMat.bumpMap = fm.bumpMap;
        set.pbrMat.roughnessMap = fm.roughnessMap;
        if (set.pbrMat.metalness > 0) {
          set.pbrMat.metalnessMap = fm.roughnessMap;
        }
        if (fm.emissiveMap) {
          set.pbrMat.emissiveMap = fm.emissiveMap;
          set.basicMat.emissiveMap = fm.emissiveMap;
        }
        set.basicMat.map = fm.map;
      }

      // Subtle organic magma/portal pulse on emissive fluids
      if (set.id === TextureId.LAVA || set.id === TextureId.PORTAL_WALL) {
        const base = set.id === TextureId.LAVA ? 2.05 : 1.95;
        const pulse = base + 0.32 * Math.sin(elapsedSeconds * 3.4 + i * 1.7);
        set.pbrMat.emissiveIntensity = pulse;
        set.basicMat.emissiveIntensity = pulse * 0.9;
      }
    }
  }

  private createSkyboxDataTexture(sky: {
    width: number;
    height: number;
    pixels: Uint32Array;
  }): { tex: THREE.DataTexture; zenithColor: THREE.Color } {
    const count = sky.width * sky.height;
    const rgba = new Uint8Array(count * 4);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;

    for (let i = 0; i < count; i++) {
      const o = i * 4;
      this.unpackPixel(sky.pixels[i], rgba, o);
      rgba[o + 3] = 255;
      if (i < sky.width) {
        rSum += rgba[o];
        gSum += rgba[o + 1];
        bSum += rgba[o + 2];
      }
    }

    const tex = new THREE.DataTexture(rgba, sky.width, sky.height, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;

    const invW = 1 / Math.max(1, sky.width * 255);
    const zenithColor = new THREE.Color().setRGB(
      rSum * invW,
      gSum * invW,
      bSum * invW,
      THREE.SRGBColorSpace
    );
    return { tex, zenithColor };
  }

  // ===========================================================================
  // SPRITE TEXTURE BANK & REUSABLE 3D BILLBOARD POOL
  // ===========================================================================

  private buildSpriteTextureBank(): void {
    const pxCount = SPRITE_SIZE * SPRITE_SIZE;

    for (let id = 0; id < TOTAL_SPRITE_COUNT; id++) {
      const frame = this.sprites.getFrame(id as SpriteId);
      if (!frame) continue;

      const rgba = new Uint8Array(pxCount * 4);
      let hasEmissive = false;
      for (let i = 0; i < pxCount; i++) {
        this.unpackPixel(frame.raw[i], rgba, i * 4);
        if (frame.emissive[i] > 4 && frame.raw[i] !== 0) {
          hasEmissive = true;
        }
      }

      const colorTex = new THREE.DataTexture(rgba, SPRITE_SIZE, SPRITE_SIZE, THREE.RGBAFormat);
      colorTex.colorSpace = THREE.SRGBColorSpace;
      colorTex.magFilter = THREE.NearestFilter;
      colorTex.minFilter = THREE.NearestFilter;
      colorTex.generateMipmaps = false;
      colorTex.needsUpdate = true;

      let emissiveTex: THREE.DataTexture | null = null;
      if (hasEmissive) {
        const emData = new Uint8Array(pxCount * 4);
        for (let i = 0; i < pxCount; i++) {
          const o = i * 4;
          if (rgba[o + 3] > 0 && frame.emissive[i] > 4) {
            const e = frame.emissive[i] / 255;
            emData[o] = clampByte(rgba[o] * (0.35 + e * 0.95));
            emData[o + 1] = clampByte(rgba[o + 1] * (0.35 + e * 0.95));
            emData[o + 2] = clampByte(rgba[o + 2] * (0.35 + e * 0.95));
            emData[o + 3] = 255;
          }
        }
        emissiveTex = new THREE.DataTexture(emData, SPRITE_SIZE, SPRITE_SIZE, THREE.RGBAFormat);
        emissiveTex.colorSpace = THREE.SRGBColorSpace;
        emissiveTex.magFilter = THREE.NearestFilter;
        emissiveTex.minFilter = THREE.NearestFilter;
        emissiveTex.generateMipmaps = false;
        emissiveTex.needsUpdate = true;
      }

      this.spriteTextureCache[id] = {
        colorTex,
        emissiveTex,
        silhouetteTex: null,
        pbrLitMat: null,
        basicLitMat: null,
        fullBrightMat: null,
        whiteHitMat: null,
        redHitMat: null
      };
    }
  }

  private resolveBillboardMaterial(
    spriteId: SpriteId,
    fullBright: boolean,
    tintMode: SpriteTintMode
  ): THREE.Material {
    const entry =
      this.spriteTextureCache[spriteId] ?? this.spriteTextureCache[SpriteId.BARREL_IDLE_0];

    if (tintMode === 'white' || tintMode === 'red') {
      if (!entry.silhouetteTex) {
        const src = entry.colorTex.image.data as Uint8Array;
        const sil = new Uint8Array(src.length);
        for (let i = 0; i < src.length; i += 4) {
          const a = src[i + 3];
          if (a > 0) {
            sil[i] = 255;
            sil[i + 1] = 255;
            sil[i + 2] = 255;
            sil[i + 3] = a;
          }
        }
        const silTex = new THREE.DataTexture(sil, SPRITE_SIZE, SPRITE_SIZE, THREE.RGBAFormat);
        silTex.colorSpace = THREE.SRGBColorSpace;
        silTex.magFilter = THREE.NearestFilter;
        silTex.minFilter = THREE.NearestFilter;
        silTex.generateMipmaps = false;
        silTex.needsUpdate = true;
        entry.silhouetteTex = silTex;
      }

      if (tintMode === 'white') {
        if (!entry.whiteHitMat) {
          entry.whiteHitMat = new THREE.MeshBasicMaterial({
            map: entry.silhouetteTex,
            color: 0xffffff,
            alphaTest: 0.45,
            side: THREE.DoubleSide,
            fog: true
          });
        }
        return entry.whiteHitMat;
      }

      if (!entry.redHitMat) {
        entry.redHitMat = new THREE.MeshBasicMaterial({
          map: entry.silhouetteTex,
          color: 0xff3838,
          alphaTest: 0.45,
          side: THREE.DoubleSide,
          fog: true
        });
      }
      return entry.redHitMat;
    }

    if (fullBright) {
      if (!entry.fullBrightMat) {
        entry.fullBrightMat = new THREE.MeshBasicMaterial({
          map: entry.colorTex,
          alphaTest: 0.42,
          side: THREE.DoubleSide,
          fog: true
        });
      }
      return entry.fullBrightMat;
    }

    if (this.materialQuality === 'full') {
      if (!entry.pbrLitMat) {
        entry.pbrLitMat = new THREE.MeshStandardMaterial({
          map: entry.colorTex,
          roughness: 0.78,
          metalness: 0.08,
          alphaTest: 0.45,
          vertexColors: true,
          side: THREE.DoubleSide
        });
        if (entry.emissiveTex) {
          entry.pbrLitMat.emissive.setHex(0xffffff);
          entry.pbrLitMat.emissiveMap = entry.emissiveTex;
          entry.pbrLitMat.emissiveIntensity = 1.45;
        }
      }
      return entry.pbrLitMat;
    }

    if (!entry.basicLitMat) {
      entry.basicLitMat = new THREE.MeshLambertMaterial({
        map: entry.colorTex,
        alphaTest: 0.45,
        vertexColors: true,
        side: THREE.DoubleSide
      });
      if (entry.emissiveTex) {
        entry.basicLitMat.emissive.setHex(0xffffff);
        entry.basicLitMat.emissiveMap = entry.emissiveTex;
        entry.basicLitMat.emissiveIntensity = 1.35;
      }
    }
    return entry.basicLitMat;
  }

  private initBillboardPool(): void {
    const defaultMat = this.resolveBillboardMaterial(SpriteId.BARREL_IDLE_0, false, 'none');

    for (let i = 0; i < MAX_BILLBOARD_POOL; i++) {
      // Bottom-anchored 1x1 quad: x in [-0.5..0.5], y in [0..1]
      // DataTexture has flipY=false: top vertices (y=1) take v=0, bottom vertices (y=0) take v=1
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array([-0.5, 1, 0, -0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0]);
      const norm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
      const uvs = new Float32Array([0, 0, 0, 1, 1, 1, 1, 0]);
      const colorArray = new Float32Array(12);
      colorArray.fill(1.0);
      const colorAttr = new THREE.BufferAttribute(colorArray, 3);
      colorAttr.setUsage(THREE.DynamicDrawUsage);

      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setAttribute('color', colorAttr);
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, defaultMat);
      mesh.visible = false;
      mesh.receiveShadow = true;
      this.billboardGroup.add(mesh);

      this.billboardPool.push({
        mesh,
        colorAttr,
        colorArray,
        lastR: 1,
        lastG: 1,
        lastB: 1
      });
    }
  }

  // ===========================================================================
  // MERGED 3D WORLD GEOMETRY CONSTRUCTION + VERTEX LIGHTING / AO + DOORS
  // ===========================================================================

  private disposeCurrentLevelGeometries(): void {
    for (let i = 0; i < this.worldGroup.children.length; i++) {
      const obj = this.worldGroup.children[i];
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    }
    this.worldGroup.clear();
    this.worldMeshBindings.length = 0;
    this.doorEntries.length = 0;
    this.switchEntries.length = 0;
    this.luminaireNodes.length = 0;
    this.hazardLightNodes.length = 0;
    this.activeBeaconDomeCount = 0;
    this.beaconDomeMesh.count = 0;
    this.activeLightTubeCount = 0;
    this.lightTubeMesh.count = 0;
  }

  private computeSectorBaseLum(lightLevel: number): number {
    const norm = clamp01(lightLevel / 31);
    return 0.13 + 0.87 * Math.pow(norm, 1.42);
  }

  private computeEmergencySeed(gx: number, gy: number): number {
    return ((gx >> 2) + (gy >> 2)) & 3;
  }

  private computeFlickerSeed(gx: number, gy: number): number {
    return ((gx >> 1) * 5 + (gy >> 1) * 11) & 7;
  }

  private isRockyFloorTexture(texId: number): boolean {
    return (
      texId === TextureId.FLOOR_STONE ||
      texId === TextureId.VOLCANIC_ROCK ||
      texId === TextureId.HELL_BRICK ||
      texId === TextureId.OBSIDIAN
    );
  }

  /**
   * Fast O(1) query of the visual 3D rocky floor displacement at world `(wx, wz)`
   * so ground decals/corpses/pickups and low death-cam never clip inside raised rock ridges.
   */
  private sampleVisualFloorOffset(map: LevelMap, wx: number, wz: number): number {
    const gx = wx | 0;
    const gz = wz | 0;
    if (gx < 0 || gx >= map.width || gz < 0 || gz >= map.height) return 0;
    const idx = (gz << map.widthShift) + gx;
    if (map.doorKindGrid[idx] !== 0 || !this.isRockyFloorTexture(map.floorGrid[idx])) {
      return 0;
    }

    const refH = map.floorHeightGrid[idx];
    const isOpenSky = map.ceilGrid[idx] === TextureId.NONE;
    const isGrandVault = map.ceilHeightGrid[idx] - refH >= 2.05;
    const baseAmp = isOpenSky || isGrandVault ? 0.085 : 0.056;

    // Smoothly attenuate near elevation steps / doors / non-rocky neighbor borders matching mesh pinning
    const fx = wx - gx;
    const fz = wz - gz;
    let edgeFade = 1.0;

    const checkNeighbor = (nx: number, nz: number, borderDist: number): void => {
      if (borderDist >= 0.28) return;
      if (nx < 0 || nx >= map.width || nz < 0 || nz >= map.height) return;
      const nIdx = (nz << map.widthShift) + nx;
      const nWall = map.wallGrid[nIdx];
      const nIsDoor = map.doorKindGrid[nIdx] !== 0;
      if (nWall !== TextureId.NONE && !nIsDoor) {
        if (
          nWall === TextureId.TERMINAL_WALL ||
          nWall === TextureId.EXIT_SWITCH ||
          nWall === TextureId.EXIT_SWITCH_ON
        ) {
          edgeFade = Math.min(edgeFade, borderDist / 0.28);
        } else {
          edgeFade = Math.min(edgeFade, 0.52 + (borderDist / 0.28) * 0.48);
        }
        return;
      }
      if (
        nIsDoor ||
        !this.isRockyFloorTexture(map.floorGrid[nIdx]) ||
        Math.abs(map.floorHeightGrid[nIdx] - refH) > 0.003
      ) {
        edgeFade = Math.min(edgeFade, borderDist / 0.28);
      }
    };

    checkNeighbor(gx - 1, gz, fx);
    checkNeighbor(gx + 1, gz, 1 - fx);
    checkNeighbor(gx, gz - 1, fz);
    checkNeighbor(gx, gz + 1, 1 - fz);

    if (edgeFade <= 0.001) return 0;
    return sampleRockyNoiseNormalized(wx, wz) * baseAmp * edgeFade;
  }

  private pushBeaconDomeInstance(
    x: number,
    y: number,
    z: number,
    hangDown: boolean,
    scaleXZ = 1.0,
    scaleY = 1.0
  ): number {
    if (this.activeBeaconDomeCount >= MAX_BEACON_DOME_INSTANCES) return -1;
    const idx = this.activeBeaconDomeCount++;
    this.instPos.set(x, y, z);
    this.instEuler.set(hangDown ? Math.PI : 0, 0, 0);
    this.instQuat.setFromEuler(this.instEuler);
    this.instScale.set(scaleXZ, scaleY, scaleXZ);
    this.instMatrix.compose(this.instPos, this.instQuat, this.instScale);
    this.beaconDomeMesh.setMatrixAt(idx, this.instMatrix);
    return idx;
  }

  private pushLightTubeInstance(
    x: number,
    y: number,
    z: number,
    length: number,
    thicknessY: number,
    widthZ: number,
    yawRad: number,
    pitchTiltRad = 0
  ): number {
    if (this.activeLightTubeCount >= MAX_LIGHT_TUBE_INSTANCES) return -1;
    const idx = this.activeLightTubeCount++;
    this.instPos.set(x, y, z);
    this.instEuler.set(0, yawRad, pitchTiltRad, 'YXZ');
    this.instQuat.setFromEuler(this.instEuler);
    this.instScale.set(length, thicknessY, widthZ);
    this.instMatrix.compose(this.instPos, this.instQuat, this.instScale);
    this.lightTubeMesh.setMatrixAt(idx, this.instMatrix);
    return idx;
  }

  /**
   * Emits a faceted low-poly volcanic/obsidian boulder directly into a static `SurfaceGeometryBucket`
   * with crisp flat face normals and dark ground-contact ambient occlusion.
   */
  private emitLowPolyRock(
    bucket: SurfaceGeometryBucket,
    cx: number,
    baseY: number,
    cz: number,
    radX: number,
    height: number,
    radZ: number,
    sides: number,
    seed: number,
    rTop: number,
    gTop: number,
    bTop: number
  ): void {
    const ring0X: number[] = [];
    const ring0Z: number[] = [];
    const ring1X: number[] = [];
    const ring1Y: number[] = [];
    const ring1Z: number[] = [];

    const y0 = baseY - 0.085; // Buried skirt guarantees zero floating gaps on displaced terrain
    for (let s = 0; s < sides; s++) {
      const baseAng = (s / sides) * Math.PI * 2;
      const angJitter = (terrainHash2D(s, seed, 9101) - 0.5) * (Math.PI / sides) * 0.65;
      const ang = baseAng + angJitter;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);

      const r0Scale = 0.84 + terrainHash2D(s, seed, 9137) * 0.3;
      ring0X.push(cx + cosA * radX * r0Scale);
      ring0Z.push(cz + sinA * radZ * r0Scale);

      const r1Scale = 0.52 + terrainHash2D(s, seed, 9173) * 0.34;
      const h1Scale = 0.44 + terrainHash2D(s, seed, 9209) * 0.28;
      ring1X.push(cx + cosA * radX * r1Scale);
      ring1Z.push(cz + sinA * radZ * r1Scale);
      ring1Y.push(baseY + height * h1Scale);
    }

    const apexX = cx + (terrainHash2D(1, seed, 9241) - 0.5) * radX * 0.36;
    const apexZ = cz + (terrainHash2D(2, seed, 9277) - 0.5) * radZ * 0.36;
    const apexY = baseY + height;

    const rBot = rTop * 0.42;
    const gBot = gTop * 0.42;
    const bBot = bTop * 0.42;
    const rMid = rTop * 0.78;
    const gMid = gTop * 0.78;
    const bMid = bTop * 0.78;

    for (let s = 0; s < sides; s++) {
      const sn = (s + 1) % sides;
      const u0 = s / sides;
      const u1 = (s + 1) / sides;

      // Lower faceted skirt (2 crisp flat-shaded triangles per side; CCW viewed from outside)
      bucket.addAutoNormalTriangle(
        ring1X[s], ring1Y[s], ring1Z[s],
        ring0X[s], y0, ring0Z[s],
        ring0X[sn], y0, ring0Z[sn],
        u0, 0.35, u0, 1.0, u1, 1.0,
        rMid, gMid, bMid, rBot, gBot, bBot, rBot, gBot, bBot
      );
      bucket.addAutoNormalTriangle(
        ring1X[s], ring1Y[s], ring1Z[s],
        ring0X[sn], y0, ring0Z[sn],
        ring1X[sn], ring1Y[sn], ring1Z[sn],
        u0, 0.35, u1, 1.0, u1, 0.35,
        rMid, gMid, bMid, rBot, gBot, bBot, rMid, gMid, bMid
      );

      // Upper craggy crown facet meeting at angular apex
      bucket.addAutoNormalTriangle(
        apexX, apexY, apexZ,
        ring1X[s], ring1Y[s], ring1Z[s],
        ring1X[sn], ring1Y[sn], ring1Z[sn],
        (u0 + u1) * 0.5, 0.0, u0, 0.35, u1, 0.35,
        rTop, gTop, bTop, rMid, gMid, bMid, rMid, gMid, bMid
      );
    }
  }

  /**
   * Extrudes a 3D chamfered coping bullnose (and optional base plinth on tall ledges)
   * along an elevation step boundary `(lx, lz) -> (rx, rz)` facing `(nx, nz)`.
   */
  private emitStepBevelMolding(
    bucket: SurfaceGeometryBucket,
    lx: number,
    lz: number,
    rx: number,
    rz: number,
    nx: number,
    nz: number,
    yBot: number,
    yTop: number,
    rTop: number,
    gTop: number,
    bTop: number
  ): void {
    const stepH = yTop - yBot;
    if (stepH <= 0.035) return;

    const lipD = Math.min(0.046, stepH * 0.28);
    const lipH = Math.min(0.056, stepH * 0.34);
    const cham = lipD * 0.52;

    const lxOut = lx + nx * lipD;
    const lzOut = lz + nz * lipD;
    const rxOut = rx + nx * lipD;
    const rzOut = rz + nz * lipD;
    const lxMid = lx + nx * (lipD - cham);
    const lzMid = lz + nz * (lipD - cham);
    const rxMid = rx + nx * (lipD - cham);
    const rzMid = rz + nz * (lipD - cham);

    const yCap = yTop + 0.005;
    const yChamTop = yTop - cham * 0.65;
    const yNoseBot = yTop - lipH;
    const ySoffitBot = Math.max(yBot + 0.01, yNoseBot - cham * 0.85);

    const rHi = Math.min(1.0, rTop * 1.1);
    const gHi = Math.min(1.0, gTop * 1.1);
    const bHi = Math.min(1.0, bTop * 1.1);
    const rSh = rTop * 0.58;
    const gSh = gTop * 0.58;
    const bSh = bTop * 0.58;

    // 1. Top narrow coping shelf (back -> mid)
    bucket.addAutoNormalQuad(
      lx, yCap, lz, lxMid, yCap, lzMid, rxMid, yCap, rzMid, rx, yCap, rz,
      0, 0, 0, 0.05, 1, 0.05, 1, 0,
      rTop, gTop, bTop, rHi, gHi, bHi, rHi, gHi, bHi, rTop, gTop, bTop
    );
    // 2. 45-degree upper chamfer bevel (mid -> front)
    bucket.addAutoNormalQuad(
      lxMid, yCap, lzMid, lxOut, yChamTop, lzOut, rxOut, yChamTop, rzOut, rxMid, yCap, rzMid,
      0, 0.05, 0, 0.1, 1, 0.1, 1, 0.05,
      rHi, gHi, bHi, rHi, gHi, bHi, rHi, gHi, bHi, rHi, gHi, bHi
    );
    // 3. Vertical bullnose front face
    bucket.addAutoNormalQuad(
      lxOut, yChamTop, lzOut, lxOut, yNoseBot, lzOut, rxOut, yNoseBot, rzOut, rxOut, yChamTop, rzOut,
      0, 0.1, 0, 0.18, 1, 0.18, 1, 0.1,
      rTop, gTop, bTop, rTop * 0.85, gTop * 0.85, bTop * 0.85,
      rTop * 0.85, gTop * 0.85, bTop * 0.85, rTop, gTop, bTop
    );
    // 4. Angled underside soffit bevel back into riser wall (strong AO shadow)
    bucket.addAutoNormalQuad(
      lxOut, yNoseBot, lzOut, lx, ySoffitBot, lz, rx, ySoffitBot, rz, rxOut, yNoseBot, rzOut,
      0, 0.18, 0, 0.24, 1, 0.24, 1, 0.18,
      rSh, gSh, bSh, rSh * 0.72, gSh * 0.72, bSh * 0.72,
      rSh * 0.72, gSh * 0.72, bSh * 0.72, rSh, gSh, bSh
    );

    // 5. Heavy chamfered base plinth on tall platform/balcony/catacomb walls (stepH >= 0.38)
    if (stepH >= 0.38) {
      const pD = 0.052;
      const pH = Math.min(0.095, stepH * 0.22);
      const lxP = lx + nx * pD;
      const lzP = lz + nz * pD;
      const rxP = rx + nx * pD;
      const rzP = rz + nz * pD;
      const ySlopeTop = yBot + pH + 0.038;
      const yPlinthMid = yBot + pH;

      // 45-degree sloped plinth cap
      bucket.addAutoNormalQuad(
        lx, ySlopeTop, lz, lxP, yPlinthMid, lzP, rxP, yPlinthMid, rzP, rx, ySlopeTop, rz,
        0, 0.8, 0, 0.88, 1, 0.88, 1, 0.8,
        rTop * 0.82, gTop * 0.82, bTop * 0.82, rTop * 0.9, gTop * 0.9, bTop * 0.9,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rTop * 0.82, gTop * 0.82, bTop * 0.82
      );
      // Vertical plinth skirt into lower floor
      bucket.addAutoNormalQuad(
        lxP, yPlinthMid, lzP, lxP, yBot - 0.03, lzP, rxP, yBot - 0.03, rzP, rxP, yPlinthMid, rzP,
        0, 0.88, 0, 1.0, 1, 1.0, 1, 0.88,
        rTop * 0.78, gTop * 0.78, bTop * 0.78, rSh, gSh, bSh,
        rSh, gSh, bSh, rTop * 0.78, gTop * 0.78, bTop * 0.78
      );
    }
  }

  /**
   * Emits a real 3D recessed blast-door frame (armored side jamb casings, inner U-channel
   * guide-rail pockets flanking the sliding slab, twin overhead lintel headers, and floor sill).
   */
  private emitRecessedDoorFrame(
    frameBucket: SurfaceGeometryBucket,
    sillBucket: SurfaceGeometryBucket,
    gx: number,
    gy: number,
    fH: number,
    cH: number,
    spansX: boolean,
    rTop: number,
    gTop: number,
    bTop: number,
    rBot: number,
    gBot: number,
    bBot: number
  ): void {
    const lintelH = Math.min(0.11, (cH - fH) * 0.12);
    const yUnderLintel = cH - lintelH;
    const outerJamb = 0.068;
    const railJamb = 0.098;

    if (spansX) {
      // Door slab slides along X at z = gy + 0.5 (occupying z in [gy + 0.442, gy + 0.558])
      // 1. Overhead 3D North & South recessed lintel headers framing the door slot
      frameBucket.addBox(
        gx, yUnderLintel, gy + 0.03, gx + 1, cH, gy + 0.436,
        rTop, gTop, bTop, rTop * 0.82, gTop * 0.82, bTop * 0.82,
        8 | 16 | 32
      );
      frameBucket.addBox(
        gx, yUnderLintel, gy + 0.564, gx + 1, cH, gy + 0.97,
        rTop, gTop, bTop, rTop * 0.82, gTop * 0.82, bTop * 0.82,
        8 | 16 | 32
      );

      // 2. Outer armored side jamb pillars (North & South approaches, West & East walls)
      frameBucket.addBox(
        gx, fH, gy + 0.03, gx + outerJamb, yUnderLintel, gy + 0.365,
        rTop, gTop, bTop, rBot, gBot, bBot,
        1 | 16 | 32
      );
      frameBucket.addBox(
        gx + 1 - outerJamb, fH, gy + 0.03, gx + 1, yUnderLintel, gy + 0.365,
        rTop, gTop, bTop, rBot, gBot, bBot,
        2 | 16 | 32
      );
      frameBucket.addBox(
        gx, fH, gy + 0.635, gx + outerJamb, yUnderLintel, gy + 0.97,
        rTop, gTop, bTop, rBot, gBot, bBot,
        1 | 16 | 32
      );
      frameBucket.addBox(
        gx + 1 - outerJamb, fH, gy + 0.635, gx + 1, yUnderLintel, gy + 0.97,
        rTop, gTop, bTop, rBot, gBot, bBot,
        2 | 16 | 32
      );

      // 3. Deeper inner U-channel guide-rail cheeks physically gripping the sliding blast door
      frameBucket.addBox(
        gx, fH, gy + 0.365, gx + railJamb, yUnderLintel, gy + 0.438,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rBot * 0.88, gBot * 0.88, bBot * 0.88,
        1 | 16 | 32
      );
      frameBucket.addBox(
        gx + 1 - railJamb, fH, gy + 0.365, gx + 1, yUnderLintel, gy + 0.438,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rBot * 0.88, gBot * 0.88, bBot * 0.88,
        2 | 16 | 32
      );
      frameBucket.addBox(
        gx, fH, gy + 0.562, gx + railJamb, yUnderLintel, gy + 0.635,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rBot * 0.88, gBot * 0.88, bBot * 0.88,
        1 | 16 | 32
      );
      frameBucket.addBox(
        gx + 1 - railJamb, fH, gy + 0.562, gx + 1, yUnderLintel, gy + 0.635,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rBot * 0.88, gBot * 0.88, bBot * 0.88,
        2 | 16 | 32
      );

      // 4. Twin raised steel floor threshold sill tracks flanking the recessed door groove
      sillBucket.addBox(
        gx + outerJamb, fH, gy + 0.36, gx + 1 - outerJamb, fH + 0.013, gy + 0.435,
        rBot * 1.05, gBot * 1.05, bBot * 1.05, rBot * 0.75, gBot * 0.75, bBot * 0.75,
        4 | 16 | 32
      );
      sillBucket.addBox(
        gx + outerJamb, fH, gy + 0.565, gx + 1 - outerJamb, fH + 0.013, gy + 0.64,
        rBot * 1.05, gBot * 1.05, bBot * 1.05, rBot * 0.75, gBot * 0.75, bBot * 0.75,
        4 | 16 | 32
      );
    } else {
      // Door slab slides along Z at x = gx + 0.5 (occupying x in [gx + 0.442, gx + 0.558])
      frameBucket.addBox(
        gx + 0.03, yUnderLintel, gy, gx + 0.436, cH, gy + 1,
        rTop, gTop, bTop, rTop * 0.82, gTop * 0.82, bTop * 0.82,
        1 | 2 | 8
      );
      frameBucket.addBox(
        gx + 0.564, yUnderLintel, gy, gx + 0.97, cH, gy + 1,
        rTop, gTop, bTop, rTop * 0.82, gTop * 0.82, bTop * 0.82,
        1 | 2 | 8
      );

      frameBucket.addBox(
        gx + 0.03, fH, gy, gx + 0.365, yUnderLintel, gy + outerJamb,
        rTop, gTop, bTop, rBot, gBot, bBot,
        1 | 2 | 16
      );
      frameBucket.addBox(
        gx + 0.03, fH, gy + 1 - outerJamb, gx + 0.365, yUnderLintel, gy + 1,
        rTop, gTop, bTop, rBot, gBot, bBot,
        1 | 2 | 32
      );
      frameBucket.addBox(
        gx + 0.635, fH, gy, gx + 0.97, yUnderLintel, gy + outerJamb,
        rTop, gTop, bTop, rBot, gBot, bBot,
        1 | 2 | 16
      );
      frameBucket.addBox(
        gx + 0.635, fH, gy + 1 - outerJamb, gx + 0.97, yUnderLintel, gy + 1,
        rTop, gTop, bTop, rBot, gBot, bBot,
        1 | 2 | 32
      );

      frameBucket.addBox(
        gx + 0.365, fH, gy, gx + 0.438, yUnderLintel, gy + railJamb,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rBot * 0.88, gBot * 0.88, bBot * 0.88,
        1 | 2 | 16
      );
      frameBucket.addBox(
        gx + 0.365, fH, gy + 1 - railJamb, gx + 0.438, yUnderLintel, gy + 1,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rBot * 0.88, gBot * 0.88, bBot * 0.88,
        1 | 2 | 32
      );
      frameBucket.addBox(
        gx + 0.562, fH, gy, gx + 0.635, yUnderLintel, gy + railJamb,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rBot * 0.88, gBot * 0.88, bBot * 0.88,
        1 | 2 | 16
      );
      frameBucket.addBox(
        gx + 0.562, fH, gy + 1 - railJamb, gx + 0.635, yUnderLintel, gy + 1,
        rTop * 0.9, gTop * 0.9, bTop * 0.9, rBot * 0.88, gBot * 0.88, bBot * 0.88,
        1 | 2 | 32
      );

      sillBucket.addBox(
        gx + 0.36, fH, gy + outerJamb, gx + 0.435, fH + 0.013, gy + 1 - outerJamb,
        rBot * 1.05, gBot * 1.05, bBot * 1.05, rBot * 0.75, gBot * 0.75, bBot * 0.75,
        1 | 2 | 4
      );
      sillBucket.addBox(
        gx + 0.565, fH, gy + outerJamb, gx + 0.64, fH + 0.013, gy + 1 - outerJamb,
        rBot * 1.05, gBot * 1.05, bBot * 1.05, rBot * 0.75, gBot * 0.75, bBot * 0.75,
        1 | 2 | 4
      );
    }
  }

  private rebuildLevelGeometry(world: World): void {
    this.disposeCurrentLevelGeometries();
    this.levelGeometryDirty = false;

    const map = world.map;
    const doors = world.getAllDoors();
    const terrainSubdiv = this.resolveTerrainSubdivisions();
    this.activeTerrainSubdiv = terrainSubdiv;
    this.currentMapRef = map;
    this.currentMapName = map.name;
    this.currentFirstDoorRef = doors.length > 0 ? doors[0] : null;

    // Switch Skybox theme ('mars' vs 'hell')
    const theme: SkyTheme = map.skyTheme === 'hell' ? 'hell' : 'mars';
    this.activeSkyTheme = theme;
    this.skyCylinderMat.map = this.skyTextures[theme].tex;
    this.skyCylinderMat.needsUpdate = true;
    this.skyCapMat.color.copy(this.skyTextures[theme].zenithColor);

    const mapW = map.width;
    const mapH = map.height;
    const shift = map.widthShift;
    const wallGrid = map.wallGrid;
    const floorGrid = map.floorGrid;
    const ceilGrid = map.ceilGrid;
    const floorHGrid = map.floorHeightGrid;
    const ceilHGrid = map.ceilHeightGrid;
    const lowerWallGrid = map.lowerWallGrid;
    const upperWallGrid = map.upperWallGrid;
    const stairGrid = map.stairGrid;
    const lightGrid = map.lightGrid;
    const lightFxGrid = map.lightFxGrid;

    const isTransparentTex = (id: number): boolean => {
      if (id === TextureId.NONE) return false;
      const t = this.textures.byId[id];
      return Boolean(t && t.transparent);
    };

    const isPortalAt = (gx: number, gy: number): boolean => {
      if (gx < 0 || gx >= mapW || gy < 0 || gy >= mapH) return false;
      const idx = (gy << shift) + gx;
      const wId = wallGrid[idx];
      if (wId === TextureId.NONE) return true;
      if (world.getDoorAtIndex(idx) !== undefined) return true;
      return isTransparentTex(wId);
    };

    const isGrateAt = (gx: number, gy: number): boolean => {
      if (gx < 0 || gx >= mapW || gy < 0 || gy >= mapH) return false;
      const idx = (gy << shift) + gx;
      const wId = wallGrid[idx];
      return wId !== TextureId.NONE && world.getDoorAtIndex(idx) === undefined && isTransparentTex(wId);
    };

    const isPlainSolidWallAt = (gx: number, gy: number): boolean => {
      if (gx < 0 || gx >= mapW || gy < 0 || gy >= mapH) return false;
      const idx = (gy << shift) + gx;
      if (isPortalAt(gx, gy)) return false;
      const wId = wallGrid[idx] as TextureId;
      return (
        wId !== TextureId.TERMINAL_WALL &&
        wId !== TextureId.EXIT_SWITCH &&
        wId !== TextureId.EXIT_SWITCH_ON
      );
    };

    const isRockyCellAt = (gx: number, gy: number): boolean => {
      if (gx < 0 || gx >= mapW || gy < 0 || gy >= mapH) return false;
      if (!isPortalAt(gx, gy)) return false;
      const idx = (gy << shift) + gx;
      if (world.getDoorAtIndex(idx) !== undefined) return false;
      return this.isRockyFloorTexture(floorGrid[idx]);
    };

    const isNearMapEntity = (wx: number, wz: number, minDist = 0.52): boolean => {
      const minSq = minDist * minDist;
      const sdx = map.spawnX - wx;
      const sdz = map.spawnY - wz;
      if (sdx * sdx + sdz * sdz < minSq) return true;

      for (let i = 0; i < map.pickups.length; i++) {
        const dx = map.pickups[i].x - wx;
        const dz = map.pickups[i].y - wz;
        if (dx * dx + dz * dz < minSq) return true;
      }
      for (let i = 0; i < map.barrels.length; i++) {
        const dx = map.barrels[i].x - wx;
        const dz = map.barrels[i].y - wz;
        if (dx * dx + dz * dz < minSq) return true;
      }
      for (let i = 0; i < map.props.length; i++) {
        const dx = map.props[i].x - wx;
        const dz = map.props[i].y - wz;
        if (dx * dx + dz * dz < minSq) return true;
      }
      return false;
    };

    // Sector ambient base luminance (dimmed slightly in FLICKER/EMERGENCY sectors so real 3D luminaires drive dramatic contrast!)
    const computeBakedCellLum = (idx: number): number => {
      const raw = this.computeSectorBaseLum(lightGrid[idx]);
      const fx = lightFxGrid[idx];
      if (fx === LightFxKind.FLICKER) return raw * 0.62;
      if (fx === LightFxKind.EMERGENCY_RED) return raw * 0.68;
      return raw;
    };

    // Precompute grid-corner Ambient Occlusion & smooth neighbor light averages on (mapW+1)x(mapH+1)
    const stride = mapW + 1;
    const cornerSolidCount = new Uint8Array(stride * (mapH + 1));
    const cornerAvgLum = new Float32Array(stride * (mapH + 1));

    for (let cy = 0; cy <= mapH; cy++) {
      for (let cx = 0; cx <= mapW; cx++) {
        let solids = 0;
        let openCount = 0;
        let lumSum = 0;
        for (let dy = -1; dy <= 0; dy++) {
          for (let dx = -1; dx <= 0; dx++) {
            const gx = cx + dx;
            const gy = cy + dy;
            if (!isPortalAt(gx, gy)) {
              solids++;
            } else {
              openCount++;
              lumSum += computeBakedCellLum((gy << shift) + gx);
            }
          }
        }
        const cIdx = cy * stride + cx;
        cornerSolidCount[cIdx] = solids;
        cornerAvgLum[cIdx] = openCount > 0 ? lumSum / openCount : 0.2;
      }
    }

    const buckets: (SurfaceGeometryBucket | undefined)[] = new Array(MAX_TEXTURE_ID + 1);
    const getBucket = (texId: TextureId): SurfaceGeometryBucket => {
      const safeId =
        texId >= 1 && texId <= MAX_TEXTURE_ID && this.wallTextureCache[texId]
          ? texId
          : TextureId.TECH_WALL;
      let b = buckets[safeId];
      if (!b) {
        b = new SurfaceGeometryBucket();
        buckets[safeId] = b;
      }
      return b;
    };

    const rockyTerrain = new WeldedRockyTerrainBuilder(mapW, mapH, terrainSubdiv);
    const usePbr = this.materialQuality === 'full';
    const isLowPreset = this.graphicsPreset === 'low' || this.materialQuality === 'basic';

    // Helper to colorize sector vertex with subtle warm-red ambient bounce in klaxon sectors
    const writeVertexRgb = (
      lum: number,
      fxMode: number,
      out: [number, number, number]
    ): void => {
      if (fxMode === LightFxKind.EMERGENCY_RED) {
        out[0] = Math.min(1.0, lum * 1.08 + 0.02);
        out[1] = lum * 0.78;
        out[2] = lum * 0.78;
      } else {
        out[0] = lum;
        out[1] = lum;
        out[2] = lum;
      }
    };

    const c0: [number, number, number] = [1, 1, 1];
    const c1: [number, number, number] = [1, 1, 1];
    const c2: [number, number, number] = [1, 1, 1];
    const c3: [number, number, number] = [1, 1, 1];
    const trimTop: [number, number, number] = [1, 1, 1];
    const trimBot: [number, number, number] = [1, 1, 1];

    // Helper to evaluate or fetch a welded 3D rocky terrain vertex on global lattice (u, v)
    const resolveRockyVertex = (
      u: number,
      v: number,
      refFloorH: number,
      cNW_R: number,
      cNW_G: number,
      cNW_B: number,
      cSW_R: number,
      cSW_G: number,
      cSW_B: number,
      cSE_R: number,
      cSE_G: number,
      cSE_B: number,
      cNE_R: number,
      cNE_G: number,
      cNE_B: number,
      localTx: number,
      localTz: number
    ): number => {
      const cached = rockyTerrain.getCachedVertex(u, v, refFloorH);
      if (cached >= 0) return cached;

      const baseX = u / terrainSubdiv;
      const baseZ = v / terrainSubdiv;
      const onGridX = u % terrainSubdiv === 0;
      const onGridZ = v % terrainSubdiv === 0;
      const qx0 = onGridX ? u / terrainSubdiv - 1 : Math.floor(baseX);
      const qx1 = onGridX ? u / terrainSubdiv : qx0;
      const qz0 = onGridZ ? v / terrainSubdiv - 1 : Math.floor(baseZ);
      const qz1 = onGridZ ? v / terrainSubdiv : qz0;

      let mustPinZero = false;
      let touchesSolidRockWall = false;
      let ampSum = 0;
      let rockyCount = 0;

      for (let cz = qz0; cz <= qz1 && !mustPinZero; cz++) {
        for (let cx = qx0; cx <= qx1; cx++) {
          if (cx < 0 || cx >= mapW || cz < 0 || cz >= mapH) {
            touchesSolidRockWall = true;
            continue;
          }
          const qIdx = (cz << shift) + cx;
          if (isRockyCellAt(cx, cz)) {
            if (Math.abs(floorHGrid[qIdx] - refFloorH) > 0.003) {
              mustPinZero = true;
              break;
            }
            const openSky = ceilGrid[qIdx] === TextureId.NONE;
            const grandVault = ceilHGrid[qIdx] - floorHGrid[qIdx] >= 2.05;
            ampSum += openSky || grandVault ? 0.086 : 0.056;
            rockyCount++;
          } else if (!isPortalAt(cx, cz)) {
            const wId = wallGrid[qIdx] as TextureId;
            if (
              wId === TextureId.TERMINAL_WALL ||
              wId === TextureId.EXIT_SWITCH ||
              wId === TextureId.EXIT_SWITCH_ON
            ) {
              mustPinZero = true;
              break;
            }
            touchesSolidRockWall = true;
          } else {
            // Borders door, secret door, metal floor, grate, lava, or acid -> pin flat for 100% watertight join!
            mustPinZero = true;
            break;
          }
        }
      }

      let wx = baseX;
      let wz = baseZ;
      let dy = 0;

      if (!mustPinZero && rockyCount > 0) {
        let amp = ampSum / rockyCount;

        // Soften 1-subdivision ring next to elevation steps or doors so ramps ease organically
        const cellX = Math.min(mapW - 1, Math.max(0, Math.floor(baseX)));
        const cellZ = Math.min(mapH - 1, Math.max(0, Math.floor(baseZ)));
        if (!onGridX && !onGridZ && terrainSubdiv >= 3) {
          const lu = u % terrainSubdiv;
          const lv = v % terrainSubdiv;
          const nearW = lu === 1 && (!isRockyCellAt(cellX - 1, cellZ) || Math.abs(floorHGrid[(cellZ << shift) + cellX - 1] - refFloorH) > 0.003) && isPortalAt(cellX - 1, cellZ);
          const nearE = lu === terrainSubdiv - 1 && (!isRockyCellAt(cellX + 1, cellZ) || Math.abs(floorHGrid[(cellZ << shift) + cellX + 1] - refFloorH) > 0.003) && isPortalAt(cellX + 1, cellZ);
          const nearN = lv === 1 && (!isRockyCellAt(cellX, cellZ - 1) || Math.abs(floorHGrid[((cellZ - 1) << shift) + cellX] - refFloorH) > 0.003) && isPortalAt(cellX, cellZ - 1);
          const nearS = lv === terrainSubdiv - 1 && (!isRockyCellAt(cellX, cellZ + 1) || Math.abs(floorHGrid[((cellZ + 1) << shift) + cellX] - refFloorH) > 0.003) && isPortalAt(cellX, cellZ + 1);
          if (nearW || nearE || nearN || nearS) {
            amp *= 0.56;
          }
        }

        if (touchesSolidRockWall) {
          // Keep XZ flush against rock wall plane while undulating Y within buried wall skirt
          dy = sampleRockyNoiseNormalized(wx, wz) * amp * 0.52;
        } else {
          // Deterministic organic XY jitter breaks regular grid diagonals into natural rock facets
          const jitter = 0.24 / terrainSubdiv;
          wx += (terrainHash2D(u, v, 7103) - 0.5) * 2 * jitter;
          wz += (terrainHash2D(u, v, 7219) - 0.5) * 2 * jitter;
          dy = sampleRockyNoiseNormalized(wx, wz) * amp;
        }
      }

      // Bilinearly interpolate cell corner lighting + micro cavity/crest AO from vertical relief
      const topR = cNW_R + (cNE_R - cNW_R) * localTx;
      const topG = cNW_G + (cNE_G - cNW_G) * localTx;
      const topB = cNW_B + (cNE_B - cNW_B) * localTx;
      const botR = cSW_R + (cSE_R - cSW_R) * localTx;
      const botG = cSW_G + (cSE_G - cSW_G) * localTx;
      const botB = cSW_B + (cSE_B - cSW_B) * localTx;

      const reliefShade = Math.max(0.84, Math.min(1.1, 1.0 + dy * 1.55));
      const vr = (topR + (botR - topR) * localTz) * reliefShade;
      const vg = (topG + (botG - topG) * localTz) * reliefShade;
      const vb = (topB + (botB - topB) * localTz) * reliefShade;

      return rockyTerrain.addWeldedVertex(u, v, refFloorH, wx, refFloorH + dy, wz, vr, vg, vb);
    };

    // Helper to emit a vertical wall quad (or dedicated switch mesh if EXIT_SWITCH)
    const emitVerticalWallSpan = (
      texId: TextureId,
      switchCellIdx: number,
      lx: number,
      lz: number,
      rx: number,
      rz: number,
      yBot: number,
      yTop: number,
      nx: number,
      nz: number,
      refTopY: number,
      spanY: number,
      baseLum: number,
      fxMode: number,
      leftCornerIdx: number,
      rightCornerIdx: number,
      floorFloorTouch: boolean,
      ceilTouch: boolean,
      rockySkirtDrop = 0
    ): void => {
      if (yTop - yBot <= 0.002) return;

      const actualYBot = yBot - rockySkirtDrop;
      const dirShade = Math.abs(nz) > 0.5 ? 0.91 : 1.0;
      const leftCornerAo = 1.0 - Math.min(2, cornerSolidCount[leftCornerIdx]) * 0.09;
      const rightCornerAo = 1.0 - Math.min(2, cornerSolidCount[rightCornerIdx]) * 0.09;
      const topSeamAo = ceilTouch ? 0.8 : 0.95;
      const botSeamAo = floorFloorTouch ? 0.72 : 0.92;

      writeVertexRgb(baseLum * dirShade * leftCornerAo * topSeamAo, fxMode, c0);
      writeVertexRgb(baseLum * dirShade * leftCornerAo * botSeamAo, fxMode, c1);
      writeVertexRgb(baseLum * dirShade * rightCornerAo * botSeamAo, fxMode, c2);
      writeVertexRgb(baseLum * dirShade * rightCornerAo * topSeamAo, fxMode, c3);

      const invSpan = 1 / Math.max(0.05, spanY);
      const vTop = (refTopY - yTop) * invSpan;
      const vBot = (refTopY - actualYBot) * invSpan;

      if (
        switchCellIdx >= 0 &&
        (texId === TextureId.EXIT_SWITCH || texId === TextureId.EXIT_SWITCH_ON)
      ) {
        const swBucket = new SurfaceGeometryBucket();
        swBucket.addQuad(
          lx, yTop, lz,
          lx, actualYBot, lz,
          rx, actualYBot, rz,
          rx, yTop, rz,
          nx, 0, nz,
          0, vTop,
          0, vBot,
          1, vBot,
          1, vTop,
          c0[0], c0[1], c0[2],
          c1[0], c1[1], c1[2],
          c2[0], c2[1], c2[2],
          c3[0], c3[1], c3[2]
        );
        const swGeo = swBucket.buildBufferGeometry();
        const swMesh = new THREE.Mesh(swGeo, this.getWallMaterial(texId, usePbr));
        swMesh.receiveShadow = true;
        this.worldGroup.add(swMesh);
        this.switchEntries.push({
          cellIdx: switchCellIdx,
          mesh: swMesh,
          currentTexId: texId
        });
        return;
      }

      getBucket(texId).addQuad(
        lx, yTop, lz,
        lx, actualYBot, lz,
        rx, actualYBot, rz,
        rx, yTop, rz,
        nx, 0, nz,
        0, vTop,
        0, vBot,
        1, vBot,
        1, vTop,
        c0[0], c0[1], c0[2],
        c1[0], c1[1], c1[2],
        c2[0], c2[1], c2[2],
        c3[0], c3[1], c3[2]
      );
    };

    const dirs: readonly {
      dx: number;
      dy: number;
      nx: number;
      nz: number;
      lxOff: number;
      lzOff: number;
      rxOff: number;
      rzOff: number;
    }[] = [
      { dx: 1, dy: 0, nx: -1, nz: 0, lxOff: 1, lzOff: 0, rxOff: 1, rzOff: 1 },
      { dx: -1, dy: 0, nx: 1, nz: 0, lxOff: 0, lzOff: 1, rxOff: 0, rzOff: 0 },
      { dx: 0, dy: 1, nx: 0, nz: -1, lxOff: 1, lzOff: 1, rxOff: 0, rzOff: 1 },
      { dx: 0, dy: -1, nx: 0, nz: 1, lxOff: 0, lzOff: 0, rxOff: 1, rzOff: 0 }
    ];

    // --- PASS 1: FLOORS (WELDED 3D ROCKY TERRAIN + FLAT DECKS), CEILINGS, WALLS, BEVELS & ROCKS ---
    for (let gy = 0; gy < mapH; gy++) {
      for (let gx = 0; gx < mapW; gx++) {
        const idx = (gy << shift) + gx;

        if (!isPortalAt(gx, gy)) {
          const bordersOpenSky =
            (isPortalAt(gx + 1, gy) && ceilGrid[idx + 1] === TextureId.NONE) ||
            (isPortalAt(gx - 1, gy) && ceilGrid[idx - 1] === TextureId.NONE) ||
            (isPortalAt(gx, gy + 1) && ceilGrid[idx + mapW] === TextureId.NONE) ||
            (isPortalAt(gx, gy - 1) && ceilGrid[idx - mapW] === TextureId.NONE);

          if (bordersOpenSky) {
            let maxNeighborCeil = ceilHGrid[idx];
            if (isPortalAt(gx + 1, gy)) maxNeighborCeil = Math.max(maxNeighborCeil, ceilHGrid[idx + 1]);
            if (isPortalAt(gx - 1, gy)) maxNeighborCeil = Math.max(maxNeighborCeil, ceilHGrid[idx - 1]);
            if (isPortalAt(gx, gy + 1)) maxNeighborCeil = Math.max(maxNeighborCeil, ceilHGrid[idx + mapW]);
            if (isPortalAt(gx, gy - 1)) maxNeighborCeil = Math.max(maxNeighborCeil, ceilHGrid[idx - mapW]);

            const capTex = wallGrid[idx] !== TextureId.NONE ? (wallGrid[idx] as TextureId) : TextureId.TECH_WALL;
            const capLum = 0.28;
            getBucket(capTex).addQuad(
              gx, maxNeighborCeil, gy,
              gx, maxNeighborCeil, gy + 1,
              gx + 1, maxNeighborCeil, gy + 1,
              gx + 1, maxNeighborCeil, gy,
              0, 1, 0,
              0, 0, 0, 1, 1, 1, 1, 0,
              capLum, capLum, capLum,
              capLum, capLum, capLum,
              capLum, capLum, capLum,
              capLum, capLum, capLum
            );
          }
          continue;
        }

        const currFloorH = floorHGrid[idx];
        const currCeilH = ceilHGrid[idx];
        const currCeilTex = ceilGrid[idx] as TextureId;
        const currFloorTex = (floorGrid[idx] || TextureId.FLOOR_METAL) as TextureId;
        const currBaseLum = computeBakedCellLum(idx);
        const currFx = lightFxGrid[idx];
        const currDoor = world.getDoorAtIndex(idx);
        const currDoorFrameTex = currDoor ? currDoor.frameTexture : TextureId.NONE;
        const currIsGrate = isGrateAt(gx, gy);
        const currIsRocky = currDoor === undefined && this.isRockyFloorTexture(currFloorTex);
        const rockySkirt = currIsRocky ? 0.095 : 0;

        const cNW = gy * stride + gx;
        const cSW = (gy + 1) * stride + gx;
        const cSE = (gy + 1) * stride + (gx + 1);
        const cNE = gy * stride + (gx + 1);

        const cornerFloorLum = (cIdx: number): number => {
          const blended = currBaseLum * 0.72 + cornerAvgLum[cIdx] * 0.28;
          const ao = 1.0 - Math.min(3, cornerSolidCount[cIdx]) * 0.11;
          return blended * ao;
        };

        writeVertexRgb(cornerFloorLum(cNW), currFx, c0);
        writeVertexRgb(cornerFloorLum(cSW), currFx, c1);
        writeVertexRgb(cornerFloorLum(cSE), currFx, c2);
        writeVertexRgb(cornerFloorLum(cNE), currFx, c3);

        // 1A. Sector Floor: Subdivided Welded 3D Polygonal Rocky Terrain OR Crisp Flat Industrial/Liquid Quad
        if (currIsRocky && currFloorTex === TextureId.FLOOR_STONE) {
          const uBase = gx * terrainSubdiv;
          const vBase = gy * terrainSubdiv;
          const invN = 1 / terrainSubdiv;

          for (let sz = 0; sz < terrainSubdiv; sz++) {
            const tz0 = sz * invN;
            const tz1 = (sz + 1) * invN;
            for (let sx = 0; sx < terrainSubdiv; sx++) {
              const tx0 = sx * invN;
              const tx1 = (sx + 1) * invN;

              const iNW = resolveRockyVertex(
                uBase + sx, vBase + sz, currFloorH,
                c0[0], c0[1], c0[2], c1[0], c1[1], c1[2],
                c2[0], c2[1], c2[2], c3[0], c3[1], c3[2],
                tx0, tz0
              );
              const iSW = resolveRockyVertex(
                uBase + sx, vBase + sz + 1, currFloorH,
                c0[0], c0[1], c0[2], c1[0], c1[1], c1[2],
                c2[0], c2[1], c2[2], c3[0], c3[1], c3[2],
                tx0, tz1
              );
              const iSE = resolveRockyVertex(
                uBase + sx + 1, vBase + sz + 1, currFloorH,
                c0[0], c0[1], c0[2], c1[0], c1[1], c1[2],
                c2[0], c2[1], c2[2], c3[0], c3[1], c3[2],
                tx1, tz1
              );
              const iNE = resolveRockyVertex(
                uBase + sx + 1, vBase + sz, currFloorH,
                c0[0], c0[1], c0[2], c1[0], c1[1], c1[2],
                c2[0], c2[1], c2[2], c3[0], c3[1], c3[2],
                tx1, tz0
              );

              const flipDiag = ((uBase + sx + vBase + sz) & 1) === 1;
              rockyTerrain.addSubQuadTriangles(iNW, iSW, iSE, iNE, flipDiag);
            }
          }
        } else {
          getBucket(currFloorTex).addQuad(
            gx, currFloorH, gy,
            gx, currFloorH, gy + 1,
            gx + 1, currFloorH, gy + 1,
            gx + 1, currFloorH, gy,
            0, 1, 0,
            0, 0, 0, 1, 1, 1, 1, 0,
            c0[0], c0[1], c0[2],
            c1[0], c1[1], c1[2],
            c2[0], c2[1], c2[2],
            c3[0], c3[1], c3[2]
          );
        }

        // 1B. Sector Indoor Ceiling Quad (normal -Y), skipped where ceilGrid === 0 (Open Skybox!)
        if (currCeilTex !== TextureId.NONE) {
          const ceilDim = 0.84;
          writeVertexRgb(cornerFloorLum(cNW) * ceilDim, currFx, c0);
          writeVertexRgb(cornerFloorLum(cNE) * ceilDim, currFx, c1);
          writeVertexRgb(cornerFloorLum(cSE) * ceilDim, currFx, c2);
          writeVertexRgb(cornerFloorLum(cSW) * ceilDim, currFx, c3);

          getBucket(currCeilTex).addQuad(
            gx, currCeilH, gy,
            gx + 1, currCeilH, gy,
            gx + 1, currCeilH, gy + 1,
            gx, currCeilH, gy + 1,
            0, -1, 0,
            0, 0, 1, 0, 1, 1, 0, 1,
            c0[0], c0[1], c0[2],
            c1[0], c1[1], c1[2],
            c2[0], c2[1], c2[2],
            c3[0], c3[1], c3[2]
          );
        }

        // 1C. Four Cardinal Boundary Walls, Steps + 3D Bevel Moldings, Lintels & Steel Grates
        for (let d = 0; d < 4; d++) {
          const dir = dirs[d];
          const nxCell = gx + dir.dx;
          const nyCell = gy + dir.dy;
          const lx = gx + dir.lxOff;
          const lz = gy + dir.lzOff;
          const rx = gx + dir.rxOff;
          const rz = gy + dir.rzOff;
          const leftCIdx = lz * stride + lx;
          const rightCIdx = rz * stride + rx;

          if (nxCell < 0 || nxCell >= mapW || nyCell < 0 || nyCell >= mapH) {
            emitVerticalWallSpan(
              TextureId.TECH_WALL,
              -1,
              lx, lz, rx, rz,
              currFloorH, currCeilH,
              dir.nx, dir.nz,
              currFloorH + 1.0, 1.0,
              currBaseLum, currFx,
              leftCIdx, rightCIdx,
              true, currCeilTex !== TextureId.NONE,
              rockySkirt
            );
            continue;
          }

          const nextIdx = (nyCell << shift) + nxCell;
          const nextWallId = wallGrid[nextIdx] as TextureId;

          // Solid Wall Neighbor
          if (!isPortalAt(nxCell, nyCell)) {
            const hitTex =
              currDoorFrameTex !== TextureId.NONE ? currDoorFrameTex : nextWallId;
            const upperBulkhead =
              upperWallGrid[nextIdx] !== TextureId.NONE
                ? (upperWallGrid[nextIdx] as TextureId)
                : TextureId.TECH_WALL;
            const switchCellIdx =
              hitTex === TextureId.EXIT_SWITCH || hitTex === TextureId.EXIT_SWITCH_ON
                ? nextIdx
                : -1;

            if (isSinglePanelWallFixture(hitTex) && currCeilH > currFloorH + 1.02) {
              const splitY = currFloorH + 1.0;
              emitVerticalWallSpan(
                hitTex,
                switchCellIdx,
                lx, lz, rx, rz,
                currFloorH, splitY,
                dir.nx, dir.nz,
                splitY, 1.0,
                currBaseLum, currFx,
                leftCIdx, rightCIdx,
                true, false,
                switchCellIdx >= 0 ? 0 : rockySkirt
              );
              emitVerticalWallSpan(
                upperBulkhead,
                -1,
                lx, lz, rx, rz,
                splitY, currCeilH,
                dir.nx, dir.nz,
                splitY + 1.0, 1.0,
                currBaseLum, currFx,
                leftCIdx, rightCIdx,
                false, currCeilTex !== TextureId.NONE
              );
            } else {
              emitVerticalWallSpan(
                hitTex,
                switchCellIdx,
                lx, lz, rx, rz,
                currFloorH, currCeilH,
                dir.nx, dir.nz,
                currFloorH + 1.0, 1.0,
                currBaseLum, currFx,
                leftCIdx, rightCIdx,
                true, currCeilTex !== TextureId.NONE,
                switchCellIdx >= 0 ? 0 : rockySkirt
              );
            }
            continue;
          }

          // Portal Neighbor (Open Sector, Door, Secret, or Grate)
          const nextFloorH = floorHGrid[nextIdx];
          const nextCeilH = ceilHGrid[nextIdx];
          const nextCeilTex = ceilGrid[nextIdx] as TextureId;
          const nextDoor = world.getDoorAtIndex(nextIdx);
          const nextIsOpenSky =
            currCeilTex === TextureId.NONE && nextCeilTex === TextureId.NONE;

          // Lower Wall Step (Stair Riser / Balcony Ledge) + Real 3D Beveled Coping & Plinth Molding
          if (nextFloorH > currFloorH + 0.002) {
            const lTex =
              lowerWallGrid[nextIdx] !== TextureId.NONE
                ? (lowerWallGrid[nextIdx] as TextureId)
                : TextureId.TECH_WALL;
            emitVerticalWallSpan(
              lTex,
              -1,
              lx, lz, rx, rz,
              currFloorH, nextFloorH,
              dir.nx, dir.nz,
              nextFloorH, 1.0,
              currBaseLum, currFx,
              leftCIdx, rightCIdx,
              true, false
            );

            // Choose metal bullnose for industrial catwalks/tech risers vs carved stone/obsidian coping
            const isStoneTrim =
              lTex === TextureId.HELL_BRICK ||
              lTex === TextureId.VOLCANIC_ROCK ||
              lTex === TextureId.OBSIDIAN;
            const trimTex = isStoneTrim ? lTex : TextureId.DOOR_FRAME;
            writeVertexRgb(currBaseLum * 0.94, currFx, trimTop);
            this.emitStepBevelMolding(
              getBucket(trimTex),
              lx, lz, rx, rz,
              dir.nx, dir.nz,
              currFloorH, nextFloorH,
              trimTop[0], trimTop[1], trimTop[2]
            );
          }

          // Upper Wall Step (Ceiling Lintel / Exterior Bunker Facade under Open Sky)
          const lintelTopY =
            currCeilTex === TextureId.NONE && nextCeilTex !== TextureId.NONE
              ? Math.max(currCeilH, nextCeilH + 1.1)
              : currCeilH;

          if (nextCeilH < lintelTopY - 0.002 && !nextIsOpenSky) {
            const uTex =
              nextDoor && nextDoor.frameTexture !== TextureId.NONE
                ? nextDoor.frameTexture
                : currDoorFrameTex !== TextureId.NONE
                  ? currDoorFrameTex
                  : upperWallGrid[nextIdx] !== TextureId.NONE
                    ? (upperWallGrid[nextIdx] as TextureId)
                    : TextureId.TECH_WALL;
            emitVerticalWallSpan(
              uTex,
              -1,
              lx, lz, rx, rz,
              nextCeilH, lintelTopY,
              dir.nx, dir.nz,
              nextCeilH + 1.0, 1.0,
              currBaseLum, currFx,
              leftCIdx, rightCIdx,
              false, currCeilTex !== TextureId.NONE
            );
          }

          // See-Through Steel Grate (`GRATE_WALL = 8`) at entry boundary into Grate Cell
          if (!currIsGrate && isGrateAt(nxCell, nyCell)) {
            const gFloor = Math.max(currFloorH, nextFloorH);
            const gCeil = Math.min(currCeilH, nextCeilH);
            if (gCeil > gFloor + 0.02) {
              emitVerticalWallSpan(
                nextWallId,
                -1,
                lx, lz, rx, rz,
                gFloor, gCeil,
                dir.nx, dir.nz,
                gFloor + 1.0, 1.0,
                currBaseLum, currFx,
                leftCIdx, rightCIdx,
                true, true
              );
            }
          }
        }
      }
    }

    // --- PASS 1D: 3D CEILING & WALL LUMINAIRES (EMERGENCY_RED, FLICKER, SPACED NORMAL) ---
    // Built before ceiling girders so structural ceiling ribs frame around light fixtures cleanly!
    const cellHasCeilingFixture = new Uint8Array(mapW * mapH);

    // First, place EMERGENCY_RED & FLICKER 3D fixtures in every matching walkable cell
    for (let gy = 1; gy < mapH - 1; gy++) {
      for (let gx = 1; gx < mapW - 1; gx++) {
        const idx = (gy << shift) + gx;
        if (!isPortalAt(gx, gy) || world.getDoorAtIndex(idx) !== undefined) continue;

        const fx = lightFxGrid[idx];
        const currFloorH = floorHGrid[idx];
        const currCeilH = ceilHGrid[idx];
        const currCeilTex = ceilGrid[idx] as TextureId;
        const lum = computeBakedCellLum(idx);
        writeVertexRgb(lum * 0.88, fx, trimTop);
        writeVertexRgb(lum * 0.62, fx, trimBot);

        if (fx === LightFxKind.EMERGENCY_RED) {
          const emSeed = this.computeEmergencySeed(gx, gy);

          if (currCeilTex !== TextureId.NONE) {
            // Indoor Ceiling-Mounted 3D Red Emergency Klaxon Beacon (armored collar + cross cage + red dome)
            cellHasCeilingFixture[idx] = 1;
            const cx = gx + 0.5;
            const cz = gy + 0.5;
            const housingBucket = getBucket(TextureId.DOOR_FRAME);

            housingBucket.addBox(
              cx - 0.105, currCeilH - 0.038, cz - 0.105,
              cx + 0.105, currCeilH, cz + 0.105,
              trimTop[0], trimTop[1], trimTop[2],
              trimBot[0], trimBot[1], trimBot[2],
              1 | 2 | 8 | 16 | 32
            );
            // Protective iron cage arches around the dome
            housingBucket.addBox(
              cx - 0.088, currCeilH - 0.132, cz - 0.011,
              cx + 0.088, currCeilH - 0.038, cz + 0.011,
              trimBot[0], trimBot[1], trimBot[2],
              trimBot[0] * 0.8, trimBot[1] * 0.8, trimBot[2] * 0.8,
              1 | 2 | 8 | 16 | 32
            );
            housingBucket.addBox(
              cx - 0.011, currCeilH - 0.132, cz - 0.088,
              cx + 0.011, currCeilH - 0.038, cz + 0.088,
              trimBot[0], trimBot[1], trimBot[2],
              trimBot[0] * 0.8, trimBot[1] * 0.8, trimBot[2] * 0.8,
              1 | 2 | 8 | 16 | 32
            );

            const domeIdx = this.pushBeaconDomeInstance(cx, currCeilH - 0.036, cz, true, 1.0, 1.0);
            if (domeIdx >= 0) {
              this.luminaireNodes.push({
                kind: 'emergency',
                seed: emSeed,
                meshTarget: 'dome',
                instanceIdx: domeIdx,
                instanceCount: 1,
                lightX: cx,
                lightY: currCeilH - 0.14,
                lightZ: cz,
                radius: 5.6,
                baseIntensity: 6.4
              });
            }
          } else {
            // Open Skybox (`ceilGrid === 0`): NEVER float a lamp in mid-air!
            // Mount an armored wall L-bracket beacon on an adjacent solid wall, or a corner beacon post.
            let mounted = false;
            for (let d = 0; d < 4; d++) {
              const dir = dirs[d];
              const wxCell = gx + dir.dx;
              const wzCell = gy + dir.dy;
              if (!isPlainSolidWallAt(wxCell, wzCell)) continue;

              const wallPlaneX = gx + (dir.dx === 1 ? 1 : dir.dx === -1 ? 0 : 0.5);
              const wallPlaneZ = gy + (dir.dy === 1 ? 1 : dir.dy === -1 ? 0 : 0.5);
              const mountY = currFloorH + Math.min(1.12, Math.max(0.76, currCeilH - currFloorH - 0.2));
              const bx = wallPlaneX + dir.nx * 0.095;
              const bz = wallPlaneZ + dir.nz * 0.095;
              const housingBucket = getBucket(TextureId.DOOR_FRAME);

              // Wall flange + horizontal cantilever arm
              housingBucket.addBox(
                wallPlaneX + Math.min(0, dir.nx * 0.035) - Math.abs(dir.nz) * 0.075,
                mountY - 0.09,
                wallPlaneZ + Math.min(0, dir.nz * 0.035) - Math.abs(dir.nx) * 0.075,
                wallPlaneX + Math.max(0, dir.nx * 0.035) + Math.abs(dir.nz) * 0.075,
                mountY + 0.03,
                wallPlaneZ + Math.max(0, dir.nz * 0.035) + Math.abs(dir.nx) * 0.075,
                trimTop[0], trimTop[1], trimTop[2],
                trimBot[0], trimBot[1], trimBot[2],
                63
              );
              housingBucket.addBox(
                bx - 0.075, mountY - 0.024, bz - 0.075,
                bx + 0.075, mountY + 0.012, bz + 0.075,
                trimTop[0], trimTop[1], trimTop[2],
                trimBot[0], trimBot[1], trimBot[2],
                63
              );

              const domeIdx = this.pushBeaconDomeInstance(bx, mountY + 0.012, bz, false, 1.0, 1.0);
              if (domeIdx >= 0) {
                this.luminaireNodes.push({
                  kind: 'emergency',
                  seed: emSeed,
                  meshTarget: 'dome',
                  instanceIdx: domeIdx,
                  instanceCount: 1,
                  lightX: wallPlaneX + dir.nx * 0.16,
                  lightY: mountY + 0.08,
                  lightZ: wallPlaneZ + dir.nz * 0.16,
                  radius: 5.8,
                  baseIntensity: 6.6
                });
              }
              mounted = true;
              break;
            }

            // Fallback exterior corner bollard post when touching a diagonal solid wall corner
            if (!mounted && stairGrid[idx] === 0) {
              const diagOffsets: readonly [number, number, number, number][] = [
                [-1, -1, 0.12, 0.12],
                [1, -1, 0.88, 0.12],
                [-1, 1, 0.12, 0.88],
                [1, 1, 0.88, 0.88]
              ];
              for (let k = 0; k < 4; k++) {
                const [ddx, ddz, ox, oz] = diagOffsets[k];
                if (!isPlainSolidWallAt(gx + ddx, gy + ddz)) continue;
                const px = gx + ox;
                const pz = gy + oz;
                if (isNearMapEntity(px, pz, 0.36)) continue;

                const postTop = currFloorH + 0.82;
                const housingBucket = getBucket(TextureId.DOOR_FRAME);
                housingBucket.addBox(
                  px - 0.045, currFloorH - 0.06, pz - 0.045,
                  px + 0.045, postTop, pz + 0.045,
                  trimTop[0], trimTop[1], trimTop[2],
                  trimBot[0], trimBot[1], trimBot[2],
                  1 | 2 | 4 | 16 | 32
                );
                housingBucket.addBox(
                  px - 0.075, postTop - 0.025, pz - 0.075,
                  px + 0.075, postTop + 0.01, pz + 0.075,
                  trimTop[0], trimTop[1], trimTop[2],
                  trimBot[0], trimBot[1], trimBot[2],
                  63
                );

                const domeIdx = this.pushBeaconDomeInstance(px, postTop + 0.01, pz, false, 1.0, 1.0);
                if (domeIdx >= 0) {
                  this.luminaireNodes.push({
                    kind: 'emergency',
                    seed: emSeed,
                    meshTarget: 'dome',
                    instanceIdx: domeIdx,
                    instanceCount: 1,
                    lightX: px,
                    lightY: postTop + 0.09,
                    lightZ: pz,
                    radius: 5.6,
                    baseIntensity: 6.4
                  });
                }
                break;
              }
            }
          }
        } else if (fx === LightFxKind.FLICKER && currCeilTex !== TextureId.NONE) {
          // Indoor Damaged 3D Industrial Fluorescent Tube (trough reflector + crooked/dangling emissive tube)
          cellHasCeilingFixture[idx] = 1;
          const cx = gx + 0.5;
          const cz = gy + 0.5;
          const flSeed = this.computeFlickerSeed(gx, gy);

          const wallNS = (!isPortalAt(gx, gy - 1) ? 1 : 0) + (!isPortalAt(gx, gy + 1) ? 1 : 0);
          const wallEW = (!isPortalAt(gx - 1, gy) ? 1 : 0) + (!isPortalAt(gx + 1, gy) ? 1 : 0);
          const baseYaw = wallEW > wallNS ? Math.PI * 0.5 : 0;
          const skewYaw = baseYaw + (terrainHash2D(gx, gy, 8101) - 0.5) * 0.28;

          const isDangling = terrainHash2D(gx, gy, 8209) > 0.36;
          const tiltSign = terrainHash2D(gx, gy, 8263) > 0.5 ? 1 : -1;
          const pitchTilt = isDangling
            ? tiltSign * (0.1 + terrainHash2D(gx, gy, 8317) * 0.13)
            : 0;

          const housingBucket = getBucket(TextureId.DOOR_FRAME);
          // Corroded steel ceiling ballast trough
          housingBucket.addYawBox(
            cx, currCeilH - 0.022, cz,
            0.68, 0.044, 0.155,
            skewYaw,
            trimTop[0], trimTop[1], trimTop[2],
            trimBot[0], trimBot[1], trimBot[2],
            false
          );
          // End-cap sockets
          const cosY = Math.cos(skewYaw);
          const sinY = Math.sin(skewYaw);
          housingBucket.addYawBox(
            cx - cosY * 0.3, currCeilH - 0.052, cz - sinY * 0.3,
            0.045, 0.045, 0.11,
            skewYaw,
            trimBot[0], trimBot[1], trimBot[2],
            trimBot[0] * 0.8, trimBot[1] * 0.8, trimBot[2] * 0.8,
            false
          );
          housingBucket.addYawBox(
            cx + cosY * 0.3, currCeilH - 0.052, cz + sinY * 0.3,
            0.045, 0.045, 0.11,
            skewYaw,
            trimBot[0], trimBot[1], trimBot[2],
            trimBot[0] * 0.8, trimBot[1] * 0.8, trimBot[2] * 0.8,
            false
          );

          // Thin broken suspension wire on dangling end
          if (isDangling) {
            const dropEndSign = tiltSign < 0 ? 1 : -1;
            const dropDist = Math.abs(Math.sin(pitchTilt)) * 0.3;
            const wx = cx + cosY * 0.27 * dropEndSign;
            const wz = cz + sinY * 0.27 * dropEndSign;
            housingBucket.addBox(
              wx - 0.008, currCeilH - 0.055 - dropDist, wz - 0.008,
              wx + 0.008, currCeilH - 0.04, wz + 0.008,
              trimBot[0], trimBot[1], trimBot[2],
              trimBot[0], trimBot[1], trimBot[2],
              1 | 2 | 16 | 32
            );
          }

          const tubeCenterY = currCeilH - 0.058 - Math.abs(Math.sin(pitchTilt)) * 0.14;
          const tubeIdx = this.pushLightTubeInstance(
            cx, tubeCenterY, cz,
            0.59, 0.042, 0.046,
            skewYaw, pitchTilt
          );
          if (tubeIdx >= 0) {
            this.luminaireNodes.push({
              kind: 'flicker',
              seed: flSeed,
              meshTarget: 'tube',
              instanceIdx: tubeIdx,
              instanceCount: 1,
              lightX: cx,
              lightY: currCeilH - 0.14,
              lightZ: cz,
              radius: 5.1,
              baseIntensity: 5.6
            });
          }
        }
      }
    }

    // Second, distribute recessed 3D industrial / crypt luminaires every ~3 cells across well-lit NORMAL indoor sectors
    // Two-pass greedy placement: Pass 0 prioritizes open room centerlines (0 adjacent walls), Pass 1 covers corridors!
    const hasNearbyNormalFixture = (gx: number, gy: number, minRadSq: number): boolean => {
      for (let dy = -3; dy <= 3; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= mapH) continue;
        for (let dx = -3; dx <= 3; dx++) {
          if (dx * dx + dy * dy > minRadSq) continue;
          const nx = gx + dx;
          if (nx < 0 || nx >= mapW) continue;
          if (cellHasCeilingFixture[(ny << shift) + nx] !== 0) return true;
        }
      }
      return false;
    };

    for (let pass = 0; pass < 2; pass++) {
      for (let gy = 1; gy < mapH - 1; gy++) {
        for (let gx = 1; gx < mapW - 1; gx++) {
          const idx = (gy << shift) + gx;
          if (cellHasCeilingFixture[idx] !== 0) continue;
          if (!isPortalAt(gx, gy) || world.getDoorAtIndex(idx) !== undefined) continue;
          const currCeilTex = ceilGrid[idx] as TextureId;
          if (currCeilTex === TextureId.NONE) continue;
          if (lightFxGrid[idx] !== LightFxKind.NORMAL) continue;

          const isTechCeil = currCeilTex === TextureId.CEIL_TECH;
          const minLight = isTechCeil ? 12 : 14;
          if (lightGrid[idx] < minLight) continue;

          const adjSolids =
            (!isPortalAt(gx - 1, gy) ? 1 : 0) +
            (!isPortalAt(gx + 1, gy) ? 1 : 0) +
            (!isPortalAt(gx, gy - 1) ? 1 : 0) +
            (!isPortalAt(gx, gy + 1) ? 1 : 0);

          if (pass === 0 && adjSolids > 0) continue;
          // Logical spacing: ~3 cells (radius^2 = 7 -> min distance sqrt(8) = 2.83 or 3.0 cardinally)
          if (hasNearbyNormalFixture(gx, gy, 7)) continue;

          cellHasCeilingFixture[idx] = 1;
          const currCeilH = ceilHGrid[idx];
          const cx = gx + 0.5;
          const cz = gy + 0.5;
          const lum = computeBakedCellLum(idx);
          writeVertexRgb(lum * 0.9, LightFxKind.NORMAL, trimTop);
          writeVertexRgb(lum * 0.64, LightFxKind.NORMAL, trimBot);

          if (isTechCeil) {
            const wallNS = (!isPortalAt(gx, gy - 1) ? 1 : 0) + (!isPortalAt(gx, gy + 1) ? 1 : 0);
            const wallEW = (!isPortalAt(gx - 1, gy) ? 1 : 0) + (!isPortalAt(gx + 1, gy) ? 1 : 0);
            const yaw = wallEW > wallNS ? Math.PI * 0.5 : 0;
            const housingBucket = getBucket(TextureId.DOOR_FRAME);

            // Recessed armored UAC luminaire bezel + central louver bar
            housingBucket.addYawBox(
              cx, currCeilH - 0.022, cz,
              0.64, 0.044, 0.28,
              yaw,
              trimTop[0], trimTop[1], trimTop[2],
              trimBot[0], trimBot[1], trimBot[2],
              false
            );
            housingBucket.addYawBox(
              cx, currCeilH - 0.036, cz,
              0.6, 0.026, 0.032,
              yaw,
              trimBot[0], trimBot[1], trimBot[2],
              trimBot[0] * 0.85, trimBot[1] * 0.85, trimBot[2] * 0.85,
              false
            );

            // Twin industrial emissive diffuser tubes nested inside the bezel
            const latX = -Math.sin(yaw) * 0.068;
            const latZ = Math.cos(yaw) * 0.068;
            const tIdx0 = this.pushLightTubeInstance(
              cx + latX, currCeilH - 0.046, cz + latZ,
              0.56, 0.032, 0.052, yaw, 0
            );
            const tIdx1 = this.pushLightTubeInstance(
              cx - latX, currCeilH - 0.046, cz - latZ,
              0.56, 0.032, 0.052, yaw, 0
            );
            if (tIdx0 >= 0) {
              this.luminaireNodes.push({
                kind: 'normal_tech',
                seed: (gx * 3 + gy * 7) & 7,
                meshTarget: 'tube',
                instanceIdx: tIdx0,
                instanceCount: tIdx1 === tIdx0 + 1 ? 2 : 1,
                lightX: cx,
                lightY: currCeilH - 0.13,
                lightZ: cz,
                radius: 5.2,
                baseIntensity: 2.5 + clamp01((lightGrid[idx] - 12) / 14) * 2.1
              });
            }
          } else {
            // Indoor Masonry / Obsidian Vault Ceiling Lantern Sconce
            const sconceBucket = getBucket(currCeilTex);
            sconceBucket.addBox(
              cx - 0.13, currCeilH - 0.05, cz - 0.13,
              cx + 0.13, currCeilH, cz + 0.13,
              trimTop[0], trimTop[1], trimTop[2],
              trimBot[0], trimBot[1], trimBot[2],
              1 | 2 | 8 | 16 | 32
            );
            const domeIdx = this.pushBeaconDomeInstance(cx, currCeilH - 0.048, cz, true, 1.22, 1.05);
            if (domeIdx >= 0) {
              this.luminaireNodes.push({
                kind: 'normal_crypt',
                seed: (gx * 5 + gy * 9) & 7,
                meshTarget: 'dome',
                instanceIdx: domeIdx,
                instanceCount: 1,
                lightX: cx,
                lightY: currCeilH - 0.15,
                lightZ: cz,
                radius: 5.4,
                baseIntensity: 2.7 + clamp01((lightGrid[idx] - 14) / 14) * 2.2
              });
            }
          }
        }
      }
    }

    // --- PASS 1E: 3D ARCHITECTURAL DETAILS (RECESSED DOOR FRAMES, CEILING GIRDERS, PILLARS & ROCK CLUSTERS) ---
    for (let gy = 1; gy < mapH - 1; gy++) {
      for (let gx = 1; gx < mapW - 1; gx++) {
        const idx = (gy << shift) + gx;
        if (!isPortalAt(gx, gy)) continue;

        const currDoor = world.getDoorAtIndex(idx);
        const currFloorH = floorHGrid[idx];
        const currCeilH = ceilHGrid[idx];
        const currCeilTex = ceilGrid[idx] as TextureId;
        const currFloorTex = (floorGrid[idx] || TextureId.FLOOR_METAL) as TextureId;
        const currFx = lightFxGrid[idx];
        const lum = computeBakedCellLum(idx);
        writeVertexRgb(lum * 0.9, currFx, trimTop);
        writeVertexRgb(lum * 0.62, currFx, trimBot);

        // 1. 3D Recessed Door Frames on non-secret sliding doors
        if (currDoor) {
          if (currDoor.kind !== 'secret') {
            const ewJambs = (!isPortalAt(gx - 1, gy) ? 1 : 0) + (!isPortalAt(gx + 1, gy) ? 1 : 0);
            const nsJambs = (!isPortalAt(gx, gy - 1) ? 1 : 0) + (!isPortalAt(gx, gy + 1) ? 1 : 0);
            const frameTex =
              currDoor.frameTexture !== TextureId.NONE
                ? currDoor.frameTexture
                : TextureId.DOOR_FRAME;
            this.emitRecessedDoorFrame(
              getBucket(frameTex),
              getBucket(TextureId.FLOOR_METAL),
              gx, gy,
              currFloorH, currCeilH,
              ewJambs >= nsJambs,
              trimTop[0], trimTop[1], trimTop[2],
              trimBot[0], trimBot[1], trimBot[2]
            );
          }
          continue;
        }

        const roomH = currCeilH - currFloorH;
        const solidW = isPlainSolidWallAt(gx - 1, gy);
        const solidE = isPlainSolidWallAt(gx + 1, gy);
        const solidN = isPlainSolidWallAt(gx, gy - 1);
        const solidS = isPlainSolidWallAt(gx, gy + 1);

        // 2. Overhead 3D Structural Steel Girders on Industrial Ceilings (`CEIL_TECH`)
        if (
          currCeilTex === TextureId.CEIL_TECH &&
          cellHasCeilingFixture[idx] === 0 &&
          roomH >= 0.92
        ) {
          const girderH = roomH >= 1.35 ? 0.135 : 0.075;
          const girderBucket = getBucket(TextureId.DOOR_FRAME);

          if (solidW && solidE && !solidN && !solidS) {
            if ((gy & 1) === 0) {
              girderBucket.addBox(
                gx, currCeilH - girderH, gy + 0.425,
                gx + 1, currCeilH, gy + 0.575,
                trimTop[0], trimTop[1], trimTop[2],
                trimBot[0], trimBot[1], trimBot[2],
                8 | 16 | 32
              );
            }
          } else if (solidN && solidS && !solidW && !solidE) {
            if ((gx & 1) === 0) {
              girderBucket.addBox(
                gx + 0.425, currCeilH - girderH, gy,
                gx + 0.575, currCeilH, gy + 1,
                trimTop[0], trimTop[1], trimTop[2],
                trimBot[0], trimBot[1], trimBot[2],
                1 | 2 | 8
              );
            }
          } else if (roomH >= 1.2) {
            if (gx % 3 === 0) {
              girderBucket.addBox(
                gx + 0.02, currCeilH - girderH, gy,
                gx + 0.16, currCeilH, gy + 1,
                trimTop[0], trimTop[1], trimTop[2],
                trimBot[0], trimBot[1], trimBot[2],
                1 | 2 | 8
              );
            } else if (gy % 3 === 0) {
              girderBucket.addBox(
                gx, currCeilH - girderH, gy + 0.02,
                gx + 1, currCeilH, gy + 0.16,
                trimTop[0], trimTop[1], trimTop[2],
                trimBot[0], trimBot[1], trimBot[2],
                8 | 16 | 32
              );
            }
          }
        }

        if (stairGrid[idx] !== 0) continue;

        // 3. Concave 90-degree Corner Columns, Gothic/Obsidian Buttresses & Low-Poly Rock Clusters
        // Placed strictly inside unreachable concave wall corners (<=0.20..0.24 from corner < PLAYER_RADIUS 0.27)
        const rockSides = isLowPreset ? 4 : 6;
        const cornerDefs: readonly [boolean, boolean, number, number, number, number, number][] = [
          // [wallA, wallB, cornerX, cornerZ, signX, signZ, faceMask]
          [solidW, solidN, gx, gy, 1, 1, 1 | 16],
          [solidE, solidN, gx + 1, gy, -1, 1, 2 | 16],
          [solidW, solidS, gx, gy + 1, 1, -1, 1 | 32],
          [solidE, solidS, gx + 1, gy + 1, -1, -1, 2 | 32]
        ];

        for (let c = 0; c < 4; c++) {
          const [wA, wB, cx0, cz0, sx, sz, shaftFaces] = cornerDefs[c];
          if (!wA || !wB) continue;

          if (currCeilTex === TextureId.CEIL_TECH) {
            // Industrial UAC Steel Corner Column + Base Boot + Upper Gusset Capital
            const colBucket = getBucket(TextureId.DOOR_FRAME);
            const xMin = sx > 0 ? cx0 : cx0 - 0.13;
            const xMax = sx > 0 ? cx0 + 0.13 : cx0;
            const zMin = sz > 0 ? cz0 : cz0 - 0.13;
            const zMax = sz > 0 ? cz0 + 0.13 : cz0;
            colBucket.addBox(
              xMin, currFloorH, zMin, xMax, currCeilH, zMax,
              trimTop[0], trimTop[1], trimTop[2],
              trimBot[0], trimBot[1], trimBot[2],
              shaftFaces
            );
            colBucket.addBox(
              sx > 0 ? cx0 : cx0 - 0.17, currFloorH, sz > 0 ? cz0 : cz0 - 0.17,
              sx > 0 ? cx0 + 0.17 : cx0, currFloorH + 0.12, sz > 0 ? cz0 + 0.17 : cz0,
              trimBot[0] * 1.1, trimBot[1] * 1.1, trimBot[2] * 1.1,
              trimBot[0] * 0.8, trimBot[1] * 0.8, trimBot[2] * 0.8,
              shaftFaces | 4
            );
            colBucket.addBox(
              sx > 0 ? cx0 : cx0 - 0.2, currCeilH - 0.12, sz > 0 ? cz0 : cz0 - 0.2,
              sx > 0 ? cx0 + 0.2 : cx0, currCeilH, sz > 0 ? cz0 + 0.2 : cz0,
              trimTop[0], trimTop[1], trimTop[2],
              trimTop[0] * 0.8, trimTop[1] * 0.8, trimTop[2] * 0.8,
              shaftFaces | 8
            );
          } else if (currCeilTex !== TextureId.NONE) {
            // Catacombs / Malakor Vault Masonry & Obsidian Corner Buttress Pillar
            const pilBucket = getBucket(currCeilTex);
            pilBucket.addBox(
              sx > 0 ? cx0 : cx0 - 0.155, currFloorH - 0.08, sz > 0 ? cz0 : cz0 - 0.155,
              sx > 0 ? cx0 + 0.155 : cx0, currCeilH, sz > 0 ? cz0 + 0.155 : cz0,
              trimTop[0], trimTop[1], trimTop[2],
              trimBot[0], trimBot[1], trimBot[2],
              shaftFaces
            );
            pilBucket.addBox(
              sx > 0 ? cx0 : cx0 - 0.21, currFloorH - 0.08, sz > 0 ? cz0 : cz0 - 0.21,
              sx > 0 ? cx0 + 0.21 : cx0, currFloorH + 0.19, sz > 0 ? cz0 + 0.21 : cz0,
              trimBot[0] * 1.15, trimBot[1] * 1.15, trimBot[2] * 1.15,
              trimBot[0] * 0.75, trimBot[1] * 0.75, trimBot[2] * 0.75,
              shaftFaces | 4
            );
            pilBucket.addBox(
              sx > 0 ? cx0 : cx0 - 0.225, currCeilH - 0.17, sz > 0 ? cz0 : cz0 - 0.225,
              sx > 0 ? cx0 + 0.225 : cx0, currCeilH, sz > 0 ? cz0 + 0.225 : cz0,
              trimTop[0], trimTop[1], trimTop[2],
              trimTop[0] * 0.78, trimTop[1] * 0.78, trimTop[2] * 0.78,
              shaftFaces | 8
            );

            // Low-poly collapsed rubble shards at foot of catacomb corner buttresses
            if (
              !isLowPreset &&
              currFloorTex === TextureId.FLOOR_STONE &&
              ((gx * 13 + gy * 29 + c) & 1) === 0 &&
              !isNearMapEntity(cx0 + sx * 0.18, cz0 + sz * 0.18, 0.48)
            ) {
              const rockTex =
                currCeilTex === TextureId.OBSIDIAN ? TextureId.OBSIDIAN : TextureId.VOLCANIC_ROCK;
              this.emitLowPolyRock(
                getBucket(rockTex),
                cx0 + sx * 0.2, currFloorH, cz0 + sz * 0.11,
                0.085, 0.11, 0.075,
                rockSides, idx * 7 + c,
                trimTop[0] * 0.86, trimTop[1] * 0.86, trimTop[2] * 0.86
              );
            }
          } else if (currFloorTex === TextureId.FLOOR_STONE) {
            // Exterior Open-Sky Cliff Corner: 2-3 Faceted Low-Poly Volcanic / Obsidian Boulder Cluster
            const rCenterX = cx0 + sx * 0.135;
            const rCenterZ = cz0 + sz * 0.135;
            if (!isNearMapEntity(rCenterX, rCenterZ, 0.48)) {
              const neighborWallTex = wallGrid[(gy << shift) + (gx - sx)] as TextureId;
              const rockTex =
                neighborWallTex === TextureId.OBSIDIAN
                  ? TextureId.OBSIDIAN
                  : TextureId.VOLCANIC_ROCK;
              const rockBucket = getBucket(rockTex);
              const seedBase = idx * 17 + c * 53;
              const mainH = 0.2 + terrainHash2D(gx, gy, seedBase) * 0.14;

              this.emitLowPolyRock(
                rockBucket,
                rCenterX, currFloorH, rCenterZ,
                0.155, mainH, 0.15,
                rockSides, seedBase,
                trimTop[0] * 0.94, trimTop[1] * 0.94, trimTop[2] * 0.94
              );
              if (!isLowPreset) {
                this.emitLowPolyRock(
                  rockBucket,
                  cx0 + sx * 0.25, currFloorH, cz0 + sz * 0.095,
                  0.085, mainH * 0.56, 0.08,
                  rockSides, seedBase + 19,
                  trimTop[0] * 0.85, trimTop[1] * 0.85, trimTop[2] * 0.85
                );
                this.emitLowPolyRock(
                  rockBucket,
                  cx0 + sx * 0.095, currFloorH, cz0 + sz * 0.25,
                  0.08, mainH * 0.48, 0.088,
                  rockSides, seedBase + 37,
                  trimTop[0] * 0.82, trimTop[1] * 0.82, trimTop[2] * 0.82
                );
              }
            }
          }
        }

        // 4. Straight-Wall Structural Pilasters / Buttresses & Exterior Cliff-Base Talus Shards
        if (((gx * 3 + gy * 5) % 3) === 0) {
          for (let d = 0; d < 4; d++) {
            const dir = dirs[d];
            const wxCell = gx + dir.dx;
            const wzCell = gy + dir.dy;
            if (!isPlainSolidWallAt(wxCell, wzCell)) continue;
            // Ensure opposite cell is open so narrow 1-tile passages stay wide & uncluttered
            if (!isPortalAt(gx - dir.dx, gy - dir.dy)) continue;

            const wTex = wallGrid[(wzCell << shift) + wxCell] as TextureId;
            const wallX = gx + (dir.dx === 1 ? 1 : dir.dx === -1 ? 0 : 0.5);
            const wallZ = gy + (dir.dy === 1 ? 1 : dir.dy === -1 ? 0 : 0.5);

            if (currCeilTex === TextureId.CEIL_TECH) {
              // Slim 0.055-deep industrial bulkhead rib
              const ribD = 0.055;
              const ribW = 0.08;
              const cxR = wallX + dir.nx * (ribD * 0.5);
              const czR = wallZ + dir.nz * (ribD * 0.5);
              const spanX = Math.abs(dir.nx) > 0.5 ? ribD : ribW * 2;
              const spanZ = Math.abs(dir.nz) > 0.5 ? ribD : ribW * 2;
              getBucket(TextureId.DOOR_FRAME).addBox(
                cxR - spanX * 0.5, currFloorH, czR - spanZ * 0.5,
                cxR + spanX * 0.5, currCeilH, czR + spanZ * 0.5,
                trimTop[0], trimTop[1], trimTop[2],
                trimBot[0], trimBot[1], trimBot[2],
                1 | 2 | 16 | 32
              );
            } else if (currCeilTex !== TextureId.NONE && roomH >= 1.28) {
              // Tall Catacomb / Obsidian Cathedral Wall Buttress + Stepped Base Plinth
              const pilTex =
                wTex === TextureId.OBSIDIAN || wTex === TextureId.HELL_BRICK
                  ? wTex
                  : currCeilTex;
              const pilD = 0.082;
              const pilHalfW = 0.11;
              const cxP = wallX + dir.nx * (pilD * 0.5);
              const czP = wallZ + dir.nz * (pilD * 0.5);
              const spanX = Math.abs(dir.nx) > 0.5 ? pilD : pilHalfW * 2;
              const spanZ = Math.abs(dir.nz) > 0.5 ? pilD : pilHalfW * 2;
              const pBucket = getBucket(pilTex);

              pBucket.addBox(
                cxP - spanX * 0.5, currFloorH - 0.08, czP - spanZ * 0.5,
                cxP + spanX * 0.5, currCeilH, czP + spanZ * 0.5,
                trimTop[0], trimTop[1], trimTop[2],
                trimBot[0], trimBot[1], trimBot[2],
                1 | 2 | 16 | 32
              );
              const baseD = 0.12;
              const cxB = wallX + dir.nx * (baseD * 0.5);
              const czB = wallZ + dir.nz * (baseD * 0.5);
              const bSpanX = Math.abs(dir.nx) > 0.5 ? baseD : (pilHalfW + 0.03) * 2;
              const bSpanZ = Math.abs(dir.nz) > 0.5 ? baseD : (pilHalfW + 0.03) * 2;
              pBucket.addBox(
                cxB - bSpanX * 0.5, currFloorH - 0.08, czB - bSpanZ * 0.5,
                cxB + bSpanX * 0.5, currFloorH + 0.22, czB + bSpanZ * 0.5,
                trimBot[0] * 1.15, trimBot[1] * 1.15, trimBot[2] * 1.15,
                trimBot[0] * 0.75, trimBot[1] * 0.75, trimBot[2] * 0.75,
                1 | 2 | 4 | 16 | 32
              );
            } else if (
              !isLowPreset &&
              currCeilTex === TextureId.NONE &&
              currFloorTex === TextureId.FLOOR_STONE
            ) {
              // Low jagged exterior cliff-base talus rock (protrudes <= 0.11 from rock wall)
              const rxPos = wallX + dir.nx * 0.068;
              const rzPos = wallZ + dir.nz * 0.068;
              if (!isNearMapEntity(rxPos, rzPos, 0.46)) {
                const rockTex =
                  wTex === TextureId.OBSIDIAN ? TextureId.OBSIDIAN : TextureId.VOLCANIC_ROCK;
                const rHalfW = 0.1 + terrainHash2D(gx, gy, 9501 + d) * 0.05;
                const rH = 0.13 + terrainHash2D(gx, gy, 9551 + d) * 0.11;
                this.emitLowPolyRock(
                  getBucket(rockTex),
                  rxPos, currFloorH, rzPos,
                  Math.abs(dir.nx) > 0.5 ? 0.065 : rHalfW,
                  rH,
                  Math.abs(dir.nz) > 0.5 ? 0.065 : rHalfW,
                  rockSides,
                  idx * 19 + d,
                  trimTop[0] * 0.9, trimTop[1] * 0.9, trimTop[2] * 0.9
                );
              }
            }
            break; // At most 1 straight-wall detail per sampled cell
          }
        }
      }
    }

    // Finalize instanced 3D luminaire counts & upload static transforms once at level load
    this.beaconDomeMesh.count = this.activeBeaconDomeCount;
    if (this.activeBeaconDomeCount > 0) {
      this.beaconDomeMesh.instanceMatrix.needsUpdate = true;
    }
    this.lightTubeMesh.count = this.activeLightTubeCount;
    if (this.activeLightTubeCount > 0) {
      this.lightTubeMesh.instanceMatrix.needsUpdate = true;
    }

    // --- PASS 2A: MATERIALIZE WELDED 3D ROCKY TERRAIN MESH (`computeVertexNormals()`) ---
    if (!rockyTerrain.isEmpty()) {
      const terrainGeo = rockyTerrain.buildBufferGeometry();
      const terrainMat = this.getWallMaterial(TextureId.FLOOR_STONE, usePbr);
      const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
      terrainMesh.castShadow = false;
      terrainMesh.receiveShadow = true;
      this.worldGroup.add(terrainMesh);
      this.worldMeshBindings.push({ mesh: terrainMesh, texId: TextureId.FLOOR_STONE });
    }

    // --- PASS 2B: MATERIALIZE MERGED STATIC MESHES GROUPED BY TEXTURE_ID ---
    for (let id = 1; id <= MAX_TEXTURE_ID; id++) {
      const bucket = buckets[id];
      if (!bucket || bucket.isEmpty()) continue;

      const texId = id as TextureId;
      const geo = bucket.buildBufferGeometry();
      const mat = this.getWallMaterial(texId, usePbr);
      const mesh = new THREE.Mesh(geo, mat);
      const texSet = this.wallTextureCache[id];
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (texSet?.transparent) {
        mesh.renderOrder = 1;
      }

      this.worldGroup.add(mesh);
      this.worldMeshBindings.push({ mesh, texId });
    }

    // --- PASS 3: BUILD INDEPENDENT SLIDING 3D DOORS (NESTED INSIDE 3D RECESSED TRACKS) & FLUSH SECRETS ---
    for (let i = 0; i < doors.length; i++) {
      const door = doors[i];
      const gx = door.gridX;
      const gy = door.gridY;
      const idx = (gy << shift) + gx;
      const fH = floorHGrid[idx];
      const cH = ceilHGrid[idx];
      const doorH = Math.max(0.5, cH - fH);
      const lum = computeBakedCellLum(idx);
      const fx = lightFxGrid[idx];

      const solidWest = !isPortalAt(gx - 1, gy);
      const solidEast = !isPortalAt(gx + 1, gy);
      const solidNorth = !isPortalAt(gx, gy - 1);
      const solidSouth = !isPortalAt(gx, gy + 1);

      const isSecret = door.kind === 'secret';
      const lintelDrop = isSecret ? 0 : Math.min(0.08, doorH * 0.08);
      const slabH = doorH - lintelDrop;
      let spanX: number;
      let spanZ: number;
      let slideX = 0;
      let slideY = 0;
      let slideZ = 0;

      if (isSecret) {
        spanX = 1.0;
        spanZ = 1.0;
        if (solidEast && !isPortalAt(gx + 2, gy)) slideX = 0.975;
        else if (solidWest && !isPortalAt(gx - 2, gy)) slideX = -0.975;
        else if (solidSouth && !isPortalAt(gx, gy + 2)) slideZ = 0.975;
        else if (solidNorth && !isPortalAt(gx, gy - 2)) slideZ = -0.975;
        else if (solidEast) slideX = 0.975;
        else if (solidWest) slideX = -0.975;
        else if (solidSouth) slideZ = 0.975;
        else if (solidNorth) slideZ = -0.975;
        else slideY = -doorH * 0.98;
      } else {
        const ewJambs = (solidWest ? 1 : 0) + (solidEast ? 1 : 0);
        const nsJambs = (solidNorth ? 1 : 0) + (solidSouth ? 1 : 0);
        if (ewJambs >= nsJambs) {
          // Recessed blast door spanning X inside physical 3D U-channel guide rails
          spanX = 0.96;
          spanZ = 0.116;
          if (solidEast) slideX = 0.955;
          else if (solidWest) slideX = -0.955;
          else slideY = slabH * 0.96;
        } else {
          // Recessed blast door spanning Z inside physical 3D U-channel guide rails
          spanX = 0.116;
          spanZ = 0.96;
          if (solidSouth) slideZ = 0.955;
          else if (solidNorth) slideZ = -0.955;
          else slideY = slabH * 0.96;
        }
      }

      const doorGeo = this.buildDoorBoxGeometry(
        spanX,
        slabH,
        spanZ,
        lum,
        fx,
        isSecret ? 1.0 : slabH,
        c0,
        c1
      );
      const doorMesh = new THREE.Mesh(doorGeo, this.getWallMaterial(door.texture, usePbr));
      doorMesh.castShadow = true;
      doorMesh.receiveShadow = true;

      const baseX = gx + 0.5;
      const baseY = fH + slabH * 0.5;
      const baseZ = gy + 0.5;
      doorMesh.position.set(baseX, baseY, baseZ);

      this.worldGroup.add(doorMesh);
      this.doorEntries.push({
        door,
        mesh: doorMesh,
        texId: door.texture,
        baseX,
        baseY,
        baseZ,
        slideX,
        slideY,
        slideZ,
        isSecret
      });
    }

    // --- PASS 4: EXTRACT MOLTEN LAVA, ACID, PORTAL RIFT & EXTERIOR MAGMA FISSURE GLOW NODES ---
    this.extractLevelHazardLights(map, isPortalAt);
  }

  private buildDoorBoxGeometry(
    sizeX: number,
    sizeY: number,
    sizeZ: number,
    baseLum: number,
    fxMode: number,
    vSpanRef: number,
    topRgb: [number, number, number],
    botRgb: [number, number, number]
  ): THREE.BufferGeometry {
    const bucket = new SurfaceGeometryBucket();
    const hx = sizeX * 0.5;
    const hy = sizeY * 0.5;
    const hz = sizeZ * 0.5;

    const writeRgb = (lum: number, out: [number, number, number]): void => {
      if (fxMode === LightFxKind.EMERGENCY_RED) {
        out[0] = Math.min(1, lum * 1.22 + 0.03);
        out[1] = lum * 0.74;
        out[2] = lum * 0.74;
      } else {
        out[0] = lum;
        out[1] = lum;
        out[2] = lum;
      }
    };

    writeRgb(baseLum * 0.92, topRgb);
    writeRgb(baseLum * 0.78, botRgb);

    const vBot = sizeY / Math.max(0.25, vSpanRef);
    const uX = sizeX >= 0.5 ? 1.0 : 0.14;
    const uZ = sizeZ >= 0.5 ? 1.0 : 0.14;

    // +Z face (facing South)
    bucket.addQuad(
      -hx, hy, hz, -hx, -hy, hz, hx, -hy, hz, hx, hy, hz,
      0, 0, 1,
      0, 0, 0, vBot, uX, vBot, uX, 0,
      topRgb[0], topRgb[1], topRgb[2], botRgb[0], botRgb[1], botRgb[2],
      botRgb[0], botRgb[1], botRgb[2], topRgb[0], topRgb[1], topRgb[2]
    );
    // -Z face (facing North)
    bucket.addQuad(
      hx, hy, -hz, hx, -hy, -hz, -hx, -hy, -hz, -hx, hy, -hz,
      0, 0, -1,
      0, 0, 0, vBot, uX, vBot, uX, 0,
      topRgb[0], topRgb[1], topRgb[2], botRgb[0], botRgb[1], botRgb[2],
      botRgb[0], botRgb[1], botRgb[2], topRgb[0], topRgb[1], topRgb[2]
    );
    // +X face (facing East)
    bucket.addQuad(
      hx, hy, hz, hx, -hy, hz, hx, -hy, -hz, hx, hy, -hz,
      1, 0, 0,
      0, 0, 0, vBot, uZ, vBot, uZ, 0,
      topRgb[0], topRgb[1], topRgb[2], botRgb[0], botRgb[1], botRgb[2],
      botRgb[0], botRgb[1], botRgb[2], topRgb[0], topRgb[1], topRgb[2]
    );
    // -X face (facing West)
    bucket.addQuad(
      -hx, hy, -hz, -hx, -hy, -hz, -hx, -hy, hz, -hx, hy, hz,
      -1, 0, 0,
      0, 0, 0, vBot, uZ, vBot, uZ, 0,
      topRgb[0], topRgb[1], topRgb[2], botRgb[0], botRgb[1], botRgb[2],
      botRgb[0], botRgb[1], botRgb[2], topRgb[0], topRgb[1], topRgb[2]
    );
    // Bottom & Top trims
    bucket.addQuad(
      -hx, -hy, hz, -hx, -hy, -hz, hx, -hy, -hz, hx, -hy, hz,
      0, -1, 0,
      0, 0, 0, uZ, uX, uZ, uX, 0,
      botRgb[0], botRgb[1], botRgb[2], botRgb[0], botRgb[1], botRgb[2],
      botRgb[0], botRgb[1], botRgb[2], botRgb[0], botRgb[1], botRgb[2]
    );
    bucket.addQuad(
      -hx, hy, -hz, -hx, hy, hz, hx, hy, hz, hx, hy, -hz,
      0, 1, 0,
      0, 0, 0, uZ, uX, uZ, uX, 0,
      topRgb[0], topRgb[1], topRgb[2], topRgb[0], topRgb[1], topRgb[2],
      topRgb[0], topRgb[1], topRgb[2], topRgb[0], topRgb[1], topRgb[2]
    );

    return bucket.buildBufferGeometry();
  }

  private extractLevelHazardLights(
    map: LevelMap,
    isPortalAt: (gx: number, gy: number) => boolean
  ): void {
    const mapW = map.width;
    const mapH = map.height;
    const shift = map.widthShift;

    // Sample 3x3 blocks for surface/rift hazard PointLights (LAVA, ACID, PORTAL_WALL & exterior magma fissures)
    for (let by = 1; by < mapH - 1; by += 3) {
      for (let bx = 1; bx < mapW - 1; bx += 3) {
        let hzX = 0;
        let hzZ = 0;
        let hzY = 0;
        let hzCount = 0;
        let hzKind: 'lava' | 'acid' | 'portal' = 'lava';

        let fisX = 0;
        let fisY = 0;
        let fisZ = 0;
        let fisCount = 0;

        for (let dy = 0; dy < 3 && by + dy < mapH - 1; dy++) {
          for (let dx = 0; dx < 3 && bx + dx < mapW - 1; dx++) {
            const gx = bx + dx;
            const gy = by + dy;
            const idx = (gy << shift) + gx;

            if (map.wallGrid[idx] === TextureId.PORTAL_WALL) {
              hzX += gx + 0.5;
              hzZ += gy + 0.5;
              hzY += map.floorHeightGrid[idx] + 0.7;
              hzCount++;
              hzKind = 'portal';
              continue;
            }

            if (!isPortalAt(gx, gy)) continue;

            const flTex = map.floorGrid[idx];
            if (flTex === TextureId.LAVA || flTex === TextureId.ACID) {
              hzX += gx + 0.5;
              hzZ += gy + 0.5;
              hzY += map.floorHeightGrid[idx] + 0.35;
              hzCount++;
              hzKind = flTex === TextureId.LAVA ? 'lava' : 'acid';
            } else if (
              map.ceilGrid[idx] === TextureId.NONE &&
              (((bx + by) & 1) === 0) &&
              (map.wallGrid[idx - 1] === TextureId.VOLCANIC_ROCK ||
                map.wallGrid[idx + 1] === TextureId.VOLCANIC_ROCK ||
                map.wallGrid[idx - mapW] === TextureId.VOLCANIC_ROCK ||
                map.wallGrid[idx + mapW] === TextureId.VOLCANIC_ROCK)
            ) {
              // Subtle smoldering magma fissure glow along open-sky volcanic basalt walls
              fisX += gx + 0.5;
              fisZ += gy + 0.5;
              fisY += map.floorHeightGrid[idx] + 0.42;
              fisCount++;
            }
          }
        }

        if (hzCount > 0) {
          this.hazardLightNodes.push({
            x: hzX / hzCount,
            y: hzY / hzCount,
            z: hzZ / hzCount,
            kind: hzKind,
            seed: (bx * 7 + by * 13) & 7,
            radius: 5.5,
            baseIntensity: hzKind === 'lava' ? 5.8 : 4.8
          });
        } else if (fisCount > 0) {
          this.hazardLightNodes.push({
            x: fisX / fisCount,
            y: fisY / fisCount,
            z: fisZ / fisCount,
            kind: 'fissure',
            seed: (bx * 5 + by * 11) & 7,
            radius: 4.4,
            baseIntensity: 2.6
          });
        }
      }
    }
  }

  private updateSwitchesAndDoors(map: LevelMap): void {
    const usePbr = this.materialQuality === 'full';

    for (let i = 0; i < this.switchEntries.length; i++) {
      const sw = this.switchEntries[i];
      const liveTex = map.wallGrid[sw.cellIdx] as TextureId;
      if (liveTex !== sw.currentTexId && liveTex !== TextureId.NONE) {
        sw.currentTexId = liveTex;
        sw.mesh.material = this.getWallMaterial(liveTex, usePbr);
      }
    }

    for (let i = 0; i < this.doorEntries.length; i++) {
      const entry = this.doorEntries[i];
      const off = clamp01(entry.door.openOffset);

      if (entry.isSecret) {
        if (off >= 0.998) {
          entry.mesh.visible = false;
          continue;
        }
        entry.mesh.visible = true;
        // Inset by 4mm while sliding so flush secret walls never z-fight inside adjacent solid blocks
        const inset = off > 0.002 ? 0.992 : 1.0;
        entry.mesh.scale.set(inset, inset, inset);
      } else {
        entry.mesh.visible = true;
      }

      entry.mesh.position.set(
        entry.baseX + entry.slideX * off,
        entry.baseY + entry.slideY * off,
        entry.baseZ + entry.slideZ * off
      );
    }
  }

  // ===========================================================================
  // DOOM 3 HORROR LIGHTING: FOG, BLACKOUT/FURY BIAS, FLASHLIGHT & POINT POOL
  // ===========================================================================

  private updateAtmosphereAndLights(
    world: World,
    player: PlayerState,
    eyeY: number,
    elapsedSeconds: number,
    billboards: readonly BillboardSprite[],
    dynamicLights: readonly DynamicLight[],
    ambientLightBias: number,
    flashlightPower: number
  ): void {
    // 1. Ambient & Fog modulation (supports Level 4 Boss Cinematic Blackout/Strobe & Phase 3 Fury)
    const biasFactor = Math.max(0.02, Math.min(2.1, 1.0 + ambientLightBias / 17.5));
    this.hemiLight.intensity = 1.32 * biasFactor;
    this.ambientLight.intensity = 0.42 * biasFactor;

    if (ambientLightBias < -4) {
      // Level 4 Cinematic blackout & red emergency strobe flashes
      const strobeT = clamp01((ambientLightBias + 22) / 16) * clamp01((-ambientLightBias - 3) / 6);
      this.hemiLight.color.copy(this.skyBaseTint).lerp(this.strobeRedTint, strobeT * 0.78);
      this.hemiLight.groundColor.copy(this.groundBaseTint);
      this.tempColor.copy(this.baseFogColor).multiplyScalar(Math.max(0.15, biasFactor));
      this.fog.color.copy(this.tempColor);
      this.fog.density = 0.064 + clamp01(-ambientLightBias / 24) * 0.042;
      this.webgl.setClearColor(this.tempColor, 1);

      const skyDim = Math.max(0.12, biasFactor);
      this.skyCylinderMat.color.setRGB(skyDim, skyDim, skyDim);
      this.skyCapMat.color
        .copy(this.skyTextures[this.activeSkyTheme].zenithColor)
        .multiplyScalar(skyDim);
    } else if (ambientLightBias > 0.5) {
      // Boss Phase 3 Fury crimson arena pulse or cinematic warm boost
      const furyT = clamp01(ambientLightBias / 8);
      this.hemiLight.color.copy(this.skyBaseTint).lerp(this.furySkyTint, furyT * 0.65);
      this.tempColor.copy(this.baseFogColor);
      this.tempColor.r = Math.min(0.16, this.tempColor.r + furyT * 0.05);
      this.fog.color.copy(this.tempColor);
      this.fog.density = Math.max(0.052, 0.064 - furyT * 0.008);
      this.webgl.setClearColor(this.tempColor, 1);
      this.skyCylinderMat.color.setHex(0xffffff);
      this.skyCapMat.color.copy(this.skyTextures[this.activeSkyTheme].zenithColor);
    } else {
      this.hemiLight.color.copy(this.skyBaseTint);
      this.hemiLight.groundColor.copy(this.groundBaseTint);
      this.fog.color.copy(this.baseFogColor);
      this.fog.density = 0.064;
      this.webgl.setClearColor(this.baseFogColor, 1);
      this.skyCylinderMat.color.setHex(0xffffff);
      this.skyCapMat.color.copy(this.skyTextures[this.activeSkyTheme].zenithColor);
    }

    // 2. Tactical 3D SpotLight Flashlight coupled to camera
    const fp = clamp01(flashlightPower);
    this.flashlight.visible = fp > 0.008;
    this.flashlight.intensity = 23.5 * fp;

    // 3. Score & assign Dynamic PointLights + 100% Synchronized 3D Luminaires + Hazard Lights (zero allocations)
    const budget = this.activePointLightBudget;
    let candCount = 0;
    const px = player.x;
    const pz = player.y;

    // 3A. Gameplay DynamicLights (muzzle flashes, plasma/BFG projectiles, explosions, flickering visors)
    for (let i = 0; i < dynamicLights.length && candCount < MAX_LIGHT_CANDIDATES; i++) {
      const dl = dynamicLights[i];
      if (dl.radius <= 0.05 || dl.intensity <= 0.1) continue;

      const dx = dl.x - px;
      const dz = dl.y - pz;
      const distSq = dx * dx + dz * dz;
      if (distSq > 625) continue; // >25m away

      let ly = world.getFloorHeight(dl.x, dl.y) + 0.52;
      let lr = 1.0;
      let lg = 0.72;
      let lb = 0.36;

      if (distSq < 0.55 && player.muzzleFlash > 0.05) {
        ly = eyeY - 0.1;
      }

      for (let bIdx = 0; bIdx < billboards.length; bIdx++) {
        const b = billboards[bIdx];
        if (!b.fullBright && b.spriteId < SpriteId.MARINE_CORPSE_SLUMPED) continue;
        const bdx = b.x - dl.x;
        const bdy = b.y - dl.y;
        if (bdx * bdx + bdy * bdy > 0.25) continue;

        ly = b.zOffset + b.scale * 0.5;
        switch (b.spriteId) {
          case SpriteId.PROJ_PLASMA:
            lr = 0.32;
            lg = 0.88;
            lb = 1.0;
            break;
          case SpriteId.PROJ_BFG:
            lr = 0.36;
            lg = 1.0;
            lb = 0.48;
            break;
          case SpriteId.PROJ_IMP_FIREBALL:
          case SpriteId.BARREL_EXP_0:
          case SpriteId.BARREL_EXP_1:
          case SpriteId.BARREL_EXP_2:
          case SpriteId.BARREL_EXP_3:
            lr = 1.0;
            lg = 0.52;
            lb = 0.16;
            break;
          case SpriteId.PROJ_SPECTRE_ORB:
            lr = 0.74;
            lg = 0.32;
            lb = 1.0;
            break;
          case SpriteId.PROJ_HELL_BOLT:
            lr = 0.28;
            lg = 1.0;
            lb = 0.42;
            break;
          case SpriteId.PROJ_BOSS_ORB:
            lr = 1.0;
            lg = 0.24;
            lb = 0.18;
            break;
          case SpriteId.MARINE_CORPSE_FALLEN_0:
          case SpriteId.MARINE_CORPSE_FALLEN_1:
            lr = 0.45;
            lg = 0.76;
            lb = 1.0;
            ly = b.zOffset + 0.18;
            break;
        }
        break;
      }

      const c = this.lightCandidates[candCount++];
      c.x = dl.x;
      c.y = ly;
      c.z = dl.y;
      c.r = lr;
      c.g = lg;
      c.b = lb;
      c.distance = Math.max(2.0, dl.radius * 1.28);
      c.intensity = dl.intensity * 1.18;
      c.score = (dl.intensity * 4.5 + 18) / (1 + distSq * 0.35);
      c.dedupGroup = 0; // Never deduplicate active combat/projectile lights
    }

    // 3B. Update 3D Luminaire Emissive Meshes & Emit Exact 1:1 Synchronized PointLight Candidates
    const domeColors = this.beaconDomeColors;
    const tubeColors = this.lightTubeColors;

    for (let i = 0; i < this.luminaireNodes.length; i++) {
      const node = this.luminaireNodes[i];
      let inten = 0;
      let lr = 1.0;
      let lg = 1.0;
      let lb = 1.0;
      let priorityWeight = 1.0;
      let dedupGroup = 0;

      switch (node.kind) {
        case 'emergency': {
          const wave = this.alarmPulseLut[node.seed & 3];
          // Emissive red dome & PointLight turn completely OFF at wave=0 and surge to peak together!
          const cOff = node.instanceIdx * 3;
          domeColors[cOff] = 0.065 + 2.45 * wave;
          domeColors[cOff + 1] = 0.008 + 0.13 * wave * wave;
          domeColors[cOff + 2] = 0.008 + 0.09 * wave * wave;

          inten = node.baseIntensity * wave;
          lr = 1.0;
          lg = 0.11;
          lb = 0.09;
          priorityWeight = 1.35;
          dedupGroup = 100 + (node.seed & 3);
          break;
        }
        case 'flicker': {
          const fl = this.flickerLut[node.seed & 7] * biasFactor;
          // Broken fluorescent tube goes dead dark phosphor grey when fl===0, flaring bright on arc surges!
          const cOff = node.instanceIdx * 3;
          if (fl <= 0.01) {
            tubeColors[cOff] = 0.038;
            tubeColors[cOff + 1] = 0.044;
            tubeColors[cOff + 2] = 0.048;
          } else {
            tubeColors[cOff] = 0.04 + 1.26 * fl;
            tubeColors[cOff + 1] = 0.05 + 1.5 * fl;
            tubeColors[cOff + 2] = 0.055 + 1.66 * fl;
          }

          inten = node.baseIntensity * fl;
          lr = 0.8;
          lg = 0.93;
          lb = 1.0;
          priorityWeight = 1.3;
          dedupGroup = 200 + (node.seed & 7);
          break;
        }
        case 'normal_tech': {
          const hum = biasFactor * (0.9 + 0.04 * Math.sin(elapsedSeconds * 2.4 + node.seed));
          const tr = 0.05 + 1.12 * hum;
          const tg = 0.055 + 1.22 * hum;
          const tb = 0.06 + 1.28 * hum;
          for (let k = 0; k < node.instanceCount; k++) {
            const cOff = (node.instanceIdx + k) * 3;
            tubeColors[cOff] = tr;
            tubeColors[cOff + 1] = tg;
            tubeColors[cOff + 2] = tb;
          }

          inten = node.baseIntensity * hum;
          lr = 0.86;
          lg = 0.94;
          lb = 1.0;
          priorityWeight = 0.72;
          dedupGroup = 0; // Already spaced >= 3 cells apart
          break;
        }
        case 'normal_crypt': {
          const ember = biasFactor * (0.86 + 0.14 * Math.sin(elapsedSeconds * 3.2 + node.seed * 1.3));
          const cOff = node.instanceIdx * 3;
          domeColors[cOff] = 0.08 + 1.55 * ember;
          domeColors[cOff + 1] = 0.02 + 0.56 * ember;
          domeColors[cOff + 2] = 0.01 + 0.15 * ember;

          inten = node.baseIntensity * ember;
          lr = 1.0;
          lg = 0.5;
          lb = 0.18;
          priorityWeight = 0.74;
          dedupGroup = 0;
          break;
        }
      }

      if (inten <= 0.12 || candCount >= MAX_LIGHT_CANDIDATES) continue;
      const dx = node.lightX - px;
      const dz = node.lightZ - pz;
      const distSq = dx * dx + dz * dz;
      if (distSq > 240) continue; // >15.5m away

      const c = this.lightCandidates[candCount++];
      c.x = node.lightX;
      c.y = node.lightY;
      c.z = node.lightZ;
      c.r = lr;
      c.g = lg;
      c.b = lb;
      c.distance = node.radius;
      c.intensity = inten;
      c.score = (inten * priorityWeight) / (1.35 + distSq * 0.45);
      c.dedupGroup = dedupGroup;
    }

    if (this.activeBeaconDomeCount > 0 && this.beaconDomeMesh.instanceColor) {
      this.beaconDomeMesh.instanceColor.needsUpdate = true;
    }
    if (this.activeLightTubeCount > 0 && this.lightTubeMesh.instanceColor) {
      this.lightTubeMesh.instanceColor.needsUpdate = true;
    }

    // 3C. Nearby Environmental Surface/Rift Hazard Lights (`LAVA`, `ACID`, `PORTAL`, `FISSURE`)
    for (let i = 0; i < this.hazardLightNodes.length && candCount < MAX_LIGHT_CANDIDATES; i++) {
      const node = this.hazardLightNodes[i];
      const dx = node.x - px;
      const dz = node.z - pz;
      const distSq = dx * dx + dz * dz;
      if (distSq > 225) continue;

      const pulse = 0.88 + 0.14 * Math.sin(elapsedSeconds * 3.1 + node.seed);
      const inten = node.baseIntensity * pulse;
      if (inten <= 0.15) continue;

      let lr = 1.0;
      let lg = 0.36;
      let lb = 0.08;
      if (node.kind === 'acid') {
        lr = 0.34;
        lg = 1.0;
        lb = 0.28;
      } else if (node.kind === 'portal') {
        lr = 0.88;
        lg = 0.22;
        lb = 0.34;
      } else if (node.kind === 'fissure') {
        lr = 1.0;
        lg = 0.3;
        lb = 0.08;
      }

      const c = this.lightCandidates[candCount++];
      c.x = node.x;
      c.y = node.y;
      c.z = node.z;
      c.r = lr;
      c.g = lg;
      c.b = lb;
      c.distance = node.radius;
      c.intensity = inten;
      c.score = inten / (1.5 + distSq * 0.45);
      c.dedupGroup = 0;
    }

    // 3D. Greedy top-`budget` selection with spatial cluster deduplication (prevents 1 alarm room starving the pool)
    let assignedSlots = 0;
    let poolStart = 0;
    while (assignedSlots < budget && poolStart < candCount) {
      let bestIdx = poolStart;
      let bestScore = this.lightCandidates[poolStart].score;
      for (let j = poolStart + 1; j < candCount; j++) {
        if (this.lightCandidates[j].score > bestScore) {
          bestScore = this.lightCandidates[j].score;
          bestIdx = j;
        }
      }
      if (bestIdx !== poolStart) {
        const tmp = this.lightCandidates[poolStart];
        this.lightCandidates[poolStart] = this.lightCandidates[bestIdx];
        this.lightCandidates[bestIdx] = tmp;
      }

      const cand = this.lightCandidates[poolStart++];
      if (cand.score <= 0) break;

      // Check if an identical-phase luminaire PointLight was already placed within 2.25m
      if (cand.dedupGroup > 0) {
        let mergedIntoExisting = false;
        for (let s = 0; s < assignedSlots; s++) {
          const prev = this.lightCandidates[s];
          if (prev.dedupGroup !== cand.dedupGroup) continue;
          const sdx = prev.x - cand.x;
          const sdz = prev.z - cand.z;
          if (sdx * sdx + sdz * sdz < 5.06) {
            const plPrev = this.pointLightPool[s];
            plPrev.intensity = Math.min(cand.intensity * 1.45, plPrev.intensity + cand.intensity * 0.22);
            plPrev.distance = Math.max(plPrev.distance, cand.distance + 0.65);
            mergedIntoExisting = true;
            break;
          }
        }
        if (mergedIntoExisting) continue;
      }

      // Store accepted candidate into prefix `[0..assignedSlots)` for subsequent dedup checks
      if (assignedSlots !== poolStart - 1) {
        const tmp = this.lightCandidates[assignedSlots];
        this.lightCandidates[assignedSlots] = cand;
        this.lightCandidates[poolStart - 1] = tmp;
      }

      const chosen = this.lightCandidates[assignedSlots];
      const pl = this.pointLightPool[assignedSlots];
      pl.position.set(chosen.x, chosen.y, chosen.z);
      pl.color.setRGB(chosen.r, chosen.g, chosen.b);
      pl.distance = chosen.distance;
      pl.intensity = chosen.intensity;
      assignedSlots++;
    }

    // Park unused active slots cleanly at intensity 0 (keeping `.visible = true` so shader light count never mutates)
    for (let slot = assignedSlots; slot < budget; slot++) {
      const pl = this.pointLightPool[slot];
      pl.intensity = 0;
      pl.position.set(0, -50, 0);
    }
  }

  // ===========================================================================
  // 3D BILLBOARD ENTITIES & ZERO-ALLOCATION INSTANCED PARTICLES
  // ===========================================================================

  private updateBillboards(
    map: LevelMap,
    player: PlayerState,
    viewAngle: number,
    billboards: readonly BillboardSprite[],
    ambientLightBias: number
  ): void {
    // Cylindrical Y-axis billboard rotation so vertical [zOffset..zOffset+scale] matches hitscan headshots 100%
    const cylindricalRotY = -viewAngle - Math.PI * 0.5;
    const camQuat = this.camera.quaternion;
    const shadowsActive = this.flashlightShadows !== 'off';

    const mapMaskX = map.width - 1;
    const mapMaskY = map.height - 1;
    const shift = map.widthShift;

    let used = 0;
    const count = billboards.length;

    for (let i = 0; i < count && used < MAX_BILLBOARD_POOL; i++) {
      const sp = billboards[i];
      const dx = sp.x - player.x;
      const dz = sp.y - player.y;
      if (dx * dx + dz * dz > 1024) continue; // >32m cull

      const slot = this.billboardPool[used++];
      const mesh = slot.mesh;
      mesh.visible = true;
      mesh.material = this.resolveBillboardMaterial(sp.spriteId, sp.fullBright, sp.tintMode);

      const isProj = isProjectileSprite(sp.spriteId);
      const cx = (sp.x | 0) & mapMaskX;
      const cy = (sp.y | 0) & mapMaskY;
      const cIdx = (cy << shift) + cx;

      if (isProj) {
        // Projectiles pivot spherically around their exact 3D center (sp.x, sp.zOffset + 0.5*scale, sp.y)
        const halfS = sp.scale * 0.5;
        const camEl = this.camera.matrixWorld.elements;
        mesh.position.set(
          sp.x - camEl[4] * halfS,
          sp.zOffset + halfS - camEl[5] * halfS,
          sp.y - camEl[6] * halfS
        );
        mesh.quaternion.copy(camQuat);
      } else {
        // Keep ground decals/corpses/pickups/barrels flush above displaced rocky terrain while keeping enemy headshots hitscan-true
        const isEnemySprite =
          sp.spriteId >= SpriteId.ENEMY_SPRITE_BASE &&
          sp.spriteId < SpriteId.MARINE_CORPSE_SLUMPED;
        let terrainLift = 0;
        if (!isEnemySprite) {
          const cellFloor = map.floorHeightGrid[cIdx];
          if (sp.zOffset <= cellFloor + 0.28) {
            terrainLift = Math.max(-0.02, this.sampleVisualFloorOffset(map, sp.x, sp.y));
          }
        }
        mesh.position.set(sp.x, sp.zOffset + terrainLift + 0.003, sp.y);
        mesh.rotation.set(0, cylindricalRotY, 0);
      }

      mesh.scale.set(sp.scale, sp.scale, 1);
      mesh.castShadow = shadowsActive && !sp.fullBright && !isProj && sp.scale >= 0.48;

      // Sync sector lighting, FLICKER & EMERGENCY_RED tint using the exact same cluster seeds as the 3D luminaires!
      let sr = 1;
      let sg = 1;
      let sb = 1;
      if (!sp.fullBright && sp.tintMode === 'none') {
        const fx = map.lightFxGrid[cIdx];
        let rawLight = map.lightGrid[cIdx] + ambientLightBias * 0.35;
        if (fx === LightFxKind.FLICKER) {
          const flSeed = this.computeFlickerSeed(cx, cy);
          rawLight += (this.flickerLut[flSeed] - 0.65) * 11;
        }
        const lum = Math.max(0.14, this.computeSectorBaseLum(rawLight));
        if (fx === LightFxKind.EMERGENCY_RED) {
          const emSeed = this.computeEmergencySeed(cx, cy);
          const p = this.alarmPulseLut[emSeed];
          sr = Math.min(1.22, lum * (0.85 + p * 0.55));
          sg = lum * (0.76 - p * 0.26);
          sb = lum * (0.76 - p * 0.26);
        } else {
          sr = lum;
          sg = lum;
          sb = lum;
        }
      }

      if (
        Math.abs(sr - slot.lastR) > 0.012 ||
        Math.abs(sg - slot.lastG) > 0.012 ||
        Math.abs(sb - slot.lastB) > 0.012
      ) {
        slot.lastR = sr;
        slot.lastG = sg;
        slot.lastB = sb;
        const arr = slot.colorArray;
        arr[0] = sr;
        arr[1] = sg;
        arr[2] = sb;
        arr[3] = sr;
        arr[4] = sg;
        arr[5] = sb;
        arr[6] = sr;
        arr[7] = sg;
        arr[8] = sb;
        arr[9] = sr;
        arr[10] = sg;
        arr[11] = sb;
        slot.colorAttr.needsUpdate = true;
      }
    }

    // Hide any slots that were active on the previous frame beyond `used`
    for (let i = used; i < this.activeBillboardCount; i++) {
      this.billboardPool[i].mesh.visible = false;
    }
    this.activeBillboardCount = used;
  }

  private updateParticles(
    particles: readonly Particle25D[],
    hasActiveParticles: boolean
  ): void {
    if (!hasActiveParticles || particles.length === 0) {
      if (this.litParticleMesh.count !== 0) this.litParticleMesh.count = 0;
      if (this.glowParticleMesh.count !== 0) this.glowParticleMesh.count = 0;
      return;
    }

    // Extract camera right (col 0) & up (col 1) world basis directly from matrixWorld (zero object churn)
    const camEl = this.camera.matrixWorld.elements;
    const rx = camEl[0];
    const ry = camEl[1];
    const rz = camEl[2];
    const ux = camEl[4];
    const uy = camEl[5];
    const uz = camEl[6];
    const fx = camEl[8];
    const fy = camEl[9];
    const fz = camEl[10];

    const litMatrices = this.litParticleMesh.instanceMatrix.array as Float32Array;
    const glowMatrices = this.glowParticleMesh.instanceMatrix.array as Float32Array;
    const litColors = this.litParticleColors;
    const glowColors = this.glowParticleColors;

    const density = this.particleDensity;
    const sizeScale = density === 'high' ? 1.08 : 1.0;
    const isLE = this.isLittleEndian;
    const inv255 = 1 / 255;

    let litCount = 0;
    let glowCount = 0;

    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      if (!pt.active) continue;

      // Deterministic index thinning so live Particle Density settings never cause per-frame flicker
      if (density === 'low') {
        if (i % 3 !== 0) continue;
      } else if (density === 'normal') {
        if ((i & 3) === 3) continue;
      }

      const lifeRatio = pt.fullBright ? 1.0 : Math.max(0.28, pt.life / Math.max(0.001, pt.maxLife));
      const s = Math.max(0.014, pt.size * lifeRatio * sizeScale);

      const packed = pt.color;
      let cr: number;
      let cg: number;
      let cb: number;
      if (isLE) {
        cr = srgbToLinear((packed & 0xff) * inv255);
        cg = srgbToLinear(((packed >>> 8) & 0xff) * inv255);
        cb = srgbToLinear(((packed >>> 16) & 0xff) * inv255);
      } else {
        cr = srgbToLinear(((packed >>> 24) & 0xff) * inv255);
        cg = srgbToLinear(((packed >>> 16) & 0xff) * inv255);
        cb = srgbToLinear(((packed >>> 8) & 0xff) * inv255);
      }

      if (pt.fullBright) {
        if (glowCount >= MAX_PARTICLE_INSTANCES) continue;
        const mOff = glowCount * 16;
        glowMatrices[mOff] = rx * s;
        glowMatrices[mOff + 1] = ry * s;
        glowMatrices[mOff + 2] = rz * s;
        glowMatrices[mOff + 3] = 0;
        glowMatrices[mOff + 4] = ux * s;
        glowMatrices[mOff + 5] = uy * s;
        glowMatrices[mOff + 6] = uz * s;
        glowMatrices[mOff + 7] = 0;
        glowMatrices[mOff + 8] = fx * s;
        glowMatrices[mOff + 9] = fy * s;
        glowMatrices[mOff + 10] = fz * s;
        glowMatrices[mOff + 11] = 0;
        glowMatrices[mOff + 12] = pt.x;
        glowMatrices[mOff + 13] = pt.z;
        glowMatrices[mOff + 14] = pt.y;
        glowMatrices[mOff + 15] = 1;

        const cOff = glowCount * 3;
        glowColors[cOff] = cr;
        glowColors[cOff + 1] = cg;
        glowColors[cOff + 2] = cb;
        glowCount++;
      } else {
        if (litCount >= MAX_PARTICLE_INSTANCES) continue;
        const mOff = litCount * 16;
        litMatrices[mOff] = rx * s;
        litMatrices[mOff + 1] = ry * s;
        litMatrices[mOff + 2] = rz * s;
        litMatrices[mOff + 3] = 0;
        litMatrices[mOff + 4] = ux * s;
        litMatrices[mOff + 5] = uy * s;
        litMatrices[mOff + 6] = uz * s;
        litMatrices[mOff + 7] = 0;
        litMatrices[mOff + 8] = fx * s;
        litMatrices[mOff + 9] = fy * s;
        litMatrices[mOff + 10] = fz * s;
        litMatrices[mOff + 11] = 0;
        litMatrices[mOff + 12] = pt.x;
        litMatrices[mOff + 13] = pt.z;
        litMatrices[mOff + 14] = pt.y;
        litMatrices[mOff + 15] = 1;

        // Slightly boost base blood/gib albedo so arterial splatter reads clearly under tactical lighting
        const cOff = litCount * 3;
        litColors[cOff] = Math.min(1, cr * 1.25);
        litColors[cOff + 1] = Math.min(1, cg * 1.25);
        litColors[cOff + 2] = Math.min(1, cb * 1.25);
        litCount++;
      }
    }

    this.litParticleMesh.count = litCount;
    if (litCount > 0) {
      this.litParticleMesh.instanceMatrix.needsUpdate = true;
      if (this.litParticleMesh.instanceColor) {
        this.litParticleMesh.instanceColor.needsUpdate = true;
      }
    }

    this.glowParticleMesh.count = glowCount;
    if (glowCount > 0) {
      this.glowParticleMesh.instanceMatrix.needsUpdate = true;
      if (this.glowParticleMesh.instanceColor) {
        this.glowParticleMesh.instanceColor.needsUpdate = true;
      }
    }
  }
}
