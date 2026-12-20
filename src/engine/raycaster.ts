import { ProceduralSpriteBank } from '../assets/sprites';
import {
  BillboardSprite,
  DynamicLight,
  LIGHT_LEVELS,
  LightFxKind,
  Particle25D,
  PlayerState,
  TEX_MASK,
  TEX_SHIFT,
  TEX_SIZE,
  TextureBank,
  TextureFrame,
  TextureId
} from '../types';
import { World } from './world';

const MAX_DDA_STEPS = 96;
const MAX_GRATE_SLICES = 2048;
const MAX_DEPTH_ITEMS = 3072;
const FOG_DISTANCE_SCALE = 2.45;
const FLASHLIGHT_MAX_RANGE = 11.2;
const FLASHLIGHT_INV_RANGE = 1 / FLASHLIGHT_MAX_RANGE;
const FLASHLIGHT_PEAK_BOOST = 15;

const enum DepthItemKind {
  GRATE = 0,
  SPRITE = 1,
  PARTICLE = 2
}

interface DepthSortEntry {
  kind: DepthItemKind;
  depth: number;
  index: number;
  tx: number; // Camera-space horizontal X for sprites/particles
}

export class Raycaster {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly textures: TextureBank;
  private readonly sprites: ProceduralSpriteBank;
  private readonly packedFogColor: number;
  private readonly packedWhiteHit: number;
  private readonly packedRedHit: number;

  private width = 0;
  private height = 0;
  private imageData!: ImageData;
  private buf32!: Uint32Array;

  /** Per-column corrected perpendicular wall distance */
  private zBuffer!: Float32Array;

  // Preallocated per-row projection LUTs
  private floorDistTable!: Float32Array;
  private ceilDistTable!: Float32Array;
  private floorFogTable!: Int32Array;
  private ceilFogTable!: Int32Array;
  private rowFlashTable!: Float32Array;
  private readonly flickerLut = new Int32Array(8);
  private readonly alarmBoostLut = new Int32Array(4);
  private readonly alarmTintR = new Int32Array(4);
  private readonly alarmDimGB = new Int32Array(4);

  // Preallocated transparent grate column queue across the frame
  private readonly grateCol = new Int32Array(MAX_GRATE_SLICES);
  private readonly grateDist = new Float32Array(MAX_GRATE_SLICES);
  private readonly grateTexX = new Int32Array(MAX_GRATE_SLICES);
  private readonly grateLight = new Int32Array(MAX_GRATE_SLICES);
  private readonly grateTexId = new Int32Array(MAX_GRATE_SLICES);

  // Reusable depth-sorting pool (zero per-frame heap churn)
  private readonly depthPool: DepthSortEntry[] = [];
  private readonly activeDepthList: DepthSortEntry[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    textures: TextureBank,
    sprites: ProceduralSpriteBank,
    initialW = 480,
    initialH = 270
  ) {
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) {
      throw new Error('PHOBOS BREACH: Failed to initialize 2D Canvas context.');
    }
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;
    this.textures = textures;
    this.sprites = sprites;

    const fc = textures.fogColor;
    this.packedFogColor = textures.isLittleEndian
      ? ((255 << 24) | (fc.b << 16) | (fc.g << 8) | fc.r) >>> 0
      : ((fc.r << 24) | (fc.g << 16) | (fc.b << 8) | 255) >>> 0;
    this.packedWhiteHit = 0xffffffff;
    this.packedRedHit = textures.isLittleEndian
      ? ((255 << 24) | (55 << 16) | (55 << 8) | 255) >>> 0
      : ((255 << 24) | (55 << 16) | (55 << 8) | 255) >>> 0;

    for (let i = 0; i < MAX_DEPTH_ITEMS; i++) {
      this.depthPool.push({ kind: DepthItemKind.SPRITE, depth: 0, index: 0, tx: 0 });
    }

    this.resize(initialW, initialH);
  }

  resize(newWidth: number, newHeight: number): void {
    const w = Math.max(120, Math.floor(newWidth));
    const h = Math.max(120, Math.floor(newHeight));
    if (w === this.width && h === this.height) return;

    this.width = w;
    this.height = h;
    this.ctx.canvas.width = w;
    this.ctx.canvas.height = h;
    this.ctx.imageSmoothingEnabled = false;

    this.imageData = this.ctx.createImageData(w, h);
    this.buf32 = new Uint32Array(this.imageData.data.buffer);
    this.zBuffer = new Float32Array(w);

    this.floorDistTable = new Float32Array(h);
    this.ceilDistTable = new Float32Array(h);
    this.floorFogTable = new Int32Array(h);
    this.ceilFogTable = new Int32Array(h);
    this.rowFlashTable = new Float32Array(h);
  }

  getWidth(): number {
    return this.width;
  }

  getHeight(): number {
    return this.height;
  }

  getContext(): CanvasRenderingContext2D {
    return this.ctx;
  }

  getZBuffer(): Float32Array {
    return this.zBuffer;
  }

  getPixelBuffer(): Uint32Array {
    return this.buf32;
  }

  /**
   * Renders the full 2.5D world + dynamic lights + Z-buffered sprites, particles & grates,
   * then flushes the pixel buffer to the 2D canvas ready for first-person weapon rendering.
   */
  render(
    world: World,
    player: PlayerState,
    elapsedSeconds: number,
    billboards: readonly BillboardSprite[] = [],
    particles: readonly Particle25D[] = [],
    dynamicLights: readonly DynamicLight[] = [],
    ambientLightBias = 0,
    flashlightPower = 1.0
  ): void {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const zBuf = this.zBuffer;
    const isLE = this.textures.isLittleEndian;

    const map = world.map;
    const mapW = map.width;
    const mapH = map.height;
    const mapMaskX = mapW - 1;
    const mapMaskY = mapH - 1;
    const mapShift = map.widthShift;
    const wallGrid = map.wallGrid;
    const floorGrid = map.floorGrid;
    const ceilGrid = map.ceilGrid;
    const lightGrid = map.lightGrid;
    const lightFxGrid = map.lightFxGrid;

    // Precompute 8 broken-fluorescent stutter buckets & 4 emergency red klaxon phases for this frame
    for (let k = 0; k < 8; k++) {
      const t = elapsedSeconds * (7.5 + k * 1.1) + k * 2.37;
      const wave = Math.sin(t) + 0.65 * Math.sin(t * 3.7) + 0.45 * Math.cos(t * 7.3);
      this.flickerLut[k] = wave > 0.72 ? 6 : wave < -0.55 ? -6 : -1;
    }
    for (let k = 0; k < 4; k++) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSeconds * 3.9 + k * 1.57);
      const p2 = pulse * pulse;
      this.alarmBoostLut[k] = (2 + p2 * 7) | 0;
      this.alarmTintR[k] = (14 + p2 * 64) | 0;
      this.alarmDimGB[k] = (232 - p2 * 72) | 0; // /256 fixed-point green/blue attenuation
    }

    const texById = this.textures.byId;
    const fallbackFrame = texById[TextureId.TECH_WALL]!.frames[0];

    const sky = this.textures.skyboxes[map.skyTheme] ?? this.textures.skybox;
    const skyW = sky.width;
    const skyMaskX = skyW - 1;
    const skyH = sky.height;
    const skyPixels = sky.pixels;

    const posX = player.x;
    const posY = player.y;
    const eyeZ = Math.max(0.18, Math.min(0.82, player.eyeZ + player.shakeZOffset));
    const viewAngle = player.angle + player.shakeAngleOffset;
    const dynLightCount = dynamicLights.length;

    // Aspect-accurate camera plane for both Landscape & Portrait
    const aspect = w / h;
    const baseTanHalfVFov = 0.58 + player.fovBoost;
    const planeLen = Math.max(0.64 + player.fovBoost, baseTanHalfVFov * aspect);
    const projPlaneDist = (w * 0.5) / planeLen;

    const dirX = Math.cos(viewAngle);
    const dirY = Math.sin(viewAngle);
    const planeX = -dirY * planeLen;
    const planeY = dirX * planeLen;

    const horizon = h >> 1;

    const floorDistTbl = this.floorDistTable;
    const ceilDistTbl = this.ceilDistTable;
    const floorFogTbl = this.floorFogTable;
    const ceilFogTbl = this.ceilFogTable;
    const rowFlashTbl = this.rowFlashTable;

    const floorCamScale = eyeZ * projPlaneDist;
    const ceilCamScale = (1.0 - eyeZ) * projPlaneDist;
    const invHalfH = 1 / Math.max(1, horizon);

    for (let y = 0; y < h; y++) {
      const normY = (y - horizon) * invHalfH;
      const vCone = 1 - normY * normY * 1.35;
      rowFlashTbl[y] = vCone > 0 ? vCone : 0;

      if (y < horizon) {
        const dy = horizon - y;
        const d = ceilCamScale / dy;
        ceilDistTbl[y] = d;
        ceilFogTbl[y] = (d * FOG_DISTANCE_SCALE) | 0;
      } else if (y > horizon) {
        const dy = y - horizon;
        const d = floorCamScale / dy;
        floorDistTbl[y] = d;
        floorFogTbl[y] = (d * FOG_DISTANCE_SCALE) | 0;
      } else {
        ceilDistTbl[y] = 1e6;
        floorDistTbl[y] = 1e6;
        ceilFogTbl[y] = LIGHT_LEVELS;
        floorFogTbl[y] = LIGHT_LEVELS;
      }
    }

    const lavaTex = texById[TextureId.LAVA]!;
    const acidTex = texById[TextureId.ACID]!;
    const portalTex = texById[TextureId.PORTAL_WALL]!;
    const lavaFrameIdx = ((elapsedSeconds * lavaTex.fps) | 0) % lavaTex.frames.length;
    const acidFrameIdx = ((elapsedSeconds * acidTex.fps) | 0) % acidTex.frames.length;
    const portalFrameIdx = ((elapsedSeconds * portalTex.fps) | 0) % portalTex.frames.length;

    const invTwoPi = 1 / (Math.PI * 2);
    const skyVScale = (skyH * 0.78) / Math.max(80, projPlaneDist * 0.62);

    let grateCount = 0;

    // --- COLUMN-BY-COLUMN ZERO-OVERDRAW DDA PASS ---
    for (let x = 0; x < w; x++) {
      const cameraX = (2 * x) / w - 1;
      const hConeRaw = 1 - cameraX * cameraX * 1.95;
      const colFlash = hConeRaw > 0 ? hConeRaw * flashlightPower : 0;
      const rayDirX = dirX + planeX * cameraX;
      const rayDirY = dirY + planeY * cameraX;

      let mapX = posX | 0;
      let mapY = posY | 0;

      const deltaDistX = Math.abs(rayDirX) < 1e-8 ? 1e30 : Math.abs(1 / rayDirX);
      const deltaDistY = Math.abs(rayDirY) < 1e-8 ? 1e30 : Math.abs(1 / rayDirY);

      let stepX: number;
      let sideDistX: number;
      if (rayDirX < 0) {
        stepX = -1;
        sideDistX = (posX - mapX) * deltaDistX;
      } else {
        stepX = 1;
        sideDistX = (mapX + 1.0 - posX) * deltaDistX;
      }

      let stepY: number;
      let sideDistY: number;
      if (rayDirY < 0) {
        stepY = -1;
        sideDistY = (posY - mapY) * deltaDistY;
      } else {
        stepY = 1;
        sideDistY = (mapY + 1.0 - posY) * deltaDistY;
      }

      let side = 0;
      let hitWallId = TextureId.TECH_WALL;
      let perpWallDist = 32.0;
      let wallTexX = 0;
      let hitWorldX = posX;
      let hitWorldY = posY;
      let prevCellIdx = ((mapY & mapMaskY) << mapShift) + (mapX & mapMaskX);
      let prevDoorFrameTex = TextureId.NONE;

      for (let step = 0; step < MAX_DDA_STEPS; step++) {
        prevCellIdx = ((mapY & mapMaskY) << mapShift) + (mapX & mapMaskX);
        const prevDoor = world.getDoorAtIndex(prevCellIdx);
        prevDoorFrameTex = prevDoor ? prevDoor.frameTexture : TextureId.NONE;

        if (sideDistX < sideDistY) {
          sideDistX += deltaDistX;
          mapX += stepX;
          side = 0;
        } else {
          sideDistY += deltaDistY;
          mapY += stepY;
          side = 1;
        }

        if (mapX < 0 || mapX >= mapW || mapY < 0 || mapY >= mapH) {
          perpWallDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
          hitWallId = TextureId.TECH_WALL;
          hitWorldX = posX + rayDirX * perpWallDist;
          hitWorldY = posY + rayDirY * perpWallDist;
          break;
        }

        const cellIdx = (mapY << mapShift) + mapX;
        const wallId = wallGrid[cellIdx];
        if (wallId === TextureId.NONE) continue;

        // 1. Interactive Sliding Doors (Normal, Blue/Yellow/Red Keycard Doors & Flush Secret Walls)
        const door = world.getDoorAtIndex(cellIdx);
        if (door !== undefined) {
          const openOffset = door.openOffset;
          if (openOffset >= 0.99) continue;

          if (door.kind === 'secret') {
            // Flush secret wall: looks identical in plane to surrounding walls until slid open!
            const secDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
            if (secDist <= 0.03) continue;

            const hitCoord = side === 0 ? posY + rayDirY * secDist : posX + rayDirX * secDist;
            const localU = hitCoord - Math.floor(hitCoord);
            if (localU < openOffset) continue;

            perpWallDist = secDist;
            hitWallId = door.texture;
            hitWorldX = posX + rayDirX * secDist;
            hitWorldY = posY + rayDirY * secDist;
            wallTexX = ((localU - openOffset) * TEX_SIZE) | 0;
            if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) {
              wallTexX = TEX_MASK - wallTexX;
            }
            wallTexX &= TEX_MASK;
            break;
          }

          // Recessed Blast / Keycard Door
          const doorDist =
            side === 0 ? sideDistX - deltaDistX * 0.5 : sideDistY - deltaDistY * 0.5;
          if (doorDist <= 0.03) continue;

          const hitCoord =
            side === 0 ? posY + rayDirY * doorDist : posX + rayDirX * doorDist;
          const cellStart = side === 0 ? mapY : mapX;

          if (hitCoord < cellStart || hitCoord >= cellStart + 1) {
            continue;
          }

          const localU = hitCoord - cellStart;
          if (localU < openOffset) continue;

          perpWallDist = doorDist;
          hitWallId = door.texture;
          hitWorldX = posX + rayDirX * doorDist;
          hitWorldY = posY + rayDirY * doorDist;
          wallTexX = ((localU - openOffset) * TEX_SIZE) | 0;
          if (wallTexX < 0) wallTexX = 0;
          else if (wallTexX > TEX_MASK) wallTexX = TEX_MASK;
          break;
        }

        // 2. Transparent See-Through Steel Grate check (queued for exact depth-sorted Pass D)
        const texObj = texById[wallId];
        if (texObj && texObj.transparent) {
          if (grateCount < MAX_GRATE_SLICES) {
            const d = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
            if (d > 0.05) {
              const gwx = posX + rayDirX * d;
              const gwy = posY + rayDirY * d;
              let wx = side === 0 ? gwy : gwx;
              wx -= Math.floor(wx);
              let tx = (wx * TEX_SIZE) | 0;
              if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) {
                tx = TEX_MASK - tx;
              }

              const ambient = lightGrid[prevCellIdx];
              const fxMode = lightFxGrid[prevCellIdx];
              const fxBoost =
                fxMode === LightFxKind.FLICKER
                  ? this.flickerLut[prevCellIdx & 7]
                  : fxMode === LightFxKind.EMERGENCY_RED
                    ? this.alarmBoostLut[(prevCellIdx >> 2) & 3]
                    : 0;
              const flashBoost =
                d < FLASHLIGHT_MAX_RANGE
                  ? (colFlash * (1 - d * FLASHLIGHT_INV_RANGE) * FLASHLIGHT_PEAK_BOOST) | 0
                  : 0;
              const nearAura = d < 2.2 ? ((1 - d * 0.45) * 5) | 0 : 0;
              const dirPenalty = side === 1 ? 4 : 0;
              const fogPenalty = (d * FOG_DISTANCE_SCALE) | 0;
              const dynBoost =
                dynLightCount > 0
                  ? this.sampleDynamicLights(gwx, gwy, dynamicLights, dynLightCount)
                  : 0;
              let light =
                ambient + fxBoost + flashBoost + nearAura - dirPenalty - fogPenalty + dynBoost;
              if (light < 0) light = 0;
              else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

              this.grateCol[grateCount] = x;
              this.grateDist[grateCount] = d;
              this.grateTexX[grateCount] = tx & TEX_MASK;
              this.grateLight[grateCount] = light;
              this.grateTexId[grateCount] = wallId;
              grateCount++;
            }
          }
          continue;
        }

        // 3. Solid Wall hit (automatically apply color-coded door jamb frame if adjacent to a door!)
        perpWallDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
        if (perpWallDist < 0.04) perpWallDist = 0.04;

        hitWallId = prevDoorFrameTex !== TextureId.NONE ? prevDoorFrameTex : wallId;
        hitWorldX = posX + rayDirX * perpWallDist;
        hitWorldY = posY + rayDirY * perpWallDist;

        let wallX = side === 0 ? hitWorldY : hitWorldX;
        wallX -= Math.floor(wallX);
        wallTexX = (wallX * TEX_SIZE) | 0;
        if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) {
          wallTexX = TEX_MASK - wallTexX;
        }
        wallTexX &= TEX_MASK;
        break;
      }

      zBuf[x] = perpWallDist;

      // Trim any queued grates behind solid wall
      while (
        grateCount > 0 &&
        this.grateCol[grateCount - 1] === x &&
        this.grateDist[grateCount - 1] >= perpWallDist
      ) {
        grateCount--;
      }

      const lineHeight = projPlaneDist / perpWallDist;
      const wallTopExact = horizon - (1.0 - eyeZ) * lineHeight;
      const wallBotExact = horizon + eyeZ * lineHeight;

      const drawStart = wallTopExact < 0 ? 0 : wallTopExact > h ? h : Math.ceil(wallTopExact);
      const drawEnd =
        wallBotExact < -1 ? -1 : wallBotExact >= h ? h - 1 : Math.floor(wallBotExact);

      let normAngle = Math.atan2(rayDirY, rayDirX) * invTwoPi;
      if (normAngle < 0) normAngle += 1;
      const skyX = ((normAngle * skyW) | 0) & skyMaskX;

      // --- PASS A: CEILING & OPEN SKYBOX ---
      let pixIdx = x;
      for (let y = 0; y < drawStart; y++) {
        if (y >= horizon) {
          buf[pixIdx] = this.packedFogColor;
          pixIdx += w;
          continue;
        }

        const dist = ceilDistTbl[y];
        const wx = posX + rayDirX * dist;
        const wy = posY + rayDirY * dist;
        const cx = (wx | 0) & mapMaskX;
        const cy = (wy | 0) & mapMaskY;
        const mIdx = (cy << mapShift) + cx;
        const ceilId = ceilGrid[mIdx];

        if (ceilId === TextureId.NONE) {
          let skyY = (skyH - 22 - (horizon - y) * skyVScale) | 0;
          if (skyY < 0) skyY = 0;
          else if (skyY >= skyH) skyY = skyH - 1;
          buf[pixIdx] = skyPixels[skyY * skyW + skyX];
        } else {
          const tx = ((wx * TEX_SIZE) | 0) & TEX_MASK;
          const ty = ((wy * TEX_SIZE) | 0) & TEX_MASK;
          const cTex = texById[ceilId];
          const cFrame = cTex ? cTex.frames[0] : fallbackFrame;

          const dynBoost =
            dynLightCount > 0
              ? this.sampleDynamicLights(wx, wy, dynamicLights, dynLightCount)
              : 0;
          const fxMode = lightFxGrid[mIdx];
          const fxBoost =
            fxMode === LightFxKind.FLICKER
              ? this.flickerLut[mIdx & 7]
              : fxMode === LightFxKind.EMERGENCY_RED
                ? this.alarmBoostLut[(mIdx >> 2) & 3]
                : 0;
          const flashBoost =
            dist < FLASHLIGHT_MAX_RANGE
              ? (colFlash * rowFlashTbl[y] * (1 - dist * FLASHLIGHT_INV_RANGE) * FLASHLIGHT_PEAK_BOOST) | 0
              : 0;
          let light =
            lightGrid[mIdx] + fxBoost + flashBoost - ceilFogTbl[y] - 2 + dynBoost + ambientLightBias;
          if (light < 0) light = 0;
          else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

          let col = cFrame.shaded[light][(ty << TEX_SHIFT) + tx];
          if (fxMode === LightFxKind.EMERGENCY_RED) {
            col = this.applyEmergencyRedTint(col, (mIdx >> 2) & 3, isLE);
          }
          buf[pixIdx] = col;
        }
        pixIdx += w;
      }

      // --- PASS B: SOLID WALL VERTICAL STRIPE ---
      if (drawEnd >= drawStart) {
        const wallFrame = this.resolveFrame(
          hitWallId,
          lavaFrameIdx,
          acidFrameIdx,
          portalFrameIdx,
          fallbackFrame
        );
        const ambient = lightGrid[prevCellIdx];
        const fxMode = lightFxGrid[prevCellIdx];
        const alarmPhase = (prevCellIdx >> 2) & 3;
        const fxBoost =
          fxMode === LightFxKind.FLICKER
            ? this.flickerLut[prevCellIdx & 7]
            : fxMode === LightFxKind.EMERGENCY_RED
              ? this.alarmBoostLut[alarmPhase]
              : 0;
        const flashBoost =
          perpWallDist < FLASHLIGHT_MAX_RANGE
            ? (colFlash * (1 - perpWallDist * FLASHLIGHT_INV_RANGE) * FLASHLIGHT_PEAK_BOOST) | 0
            : 0;
        const nearAura = perpWallDist < 2.2 ? ((1 - perpWallDist * 0.45) * 5) | 0 : 0;
        const dirPenalty = side === 1 ? 4 : 0;
        const fogPenalty = (perpWallDist * FOG_DISTANCE_SCALE) | 0;
        const dynBoost =
          dynLightCount > 0
            ? this.sampleDynamicLights(hitWorldX, hitWorldY, dynamicLights, dynLightCount)
            : 0;

        let wallLight =
          ambient + fxBoost + flashBoost + nearAura - dirPenalty - fogPenalty + dynBoost + ambientLightBias;
        if (wallLight < 0) wallLight = 0;
        else if (wallLight >= LIGHT_LEVELS) wallLight = LIGHT_LEVELS - 1;

        const shadedTex = wallFrame.shaded[wallLight];
        const stepFp = ((TEX_SIZE * 65536) / lineHeight) | 0;
        let texPosFp = ((drawStart - wallTopExact) * stepFp) | 0;

        pixIdx = drawStart * w + x;
        if (fxMode === LightFxKind.EMERGENCY_RED) {
          for (let y = drawStart; y <= drawEnd; y++) {
            const texY = (texPosFp >>> 16) & TEX_MASK;
            texPosFp += stepFp;
            buf[pixIdx] = this.applyEmergencyRedTint(
              shadedTex[(texY << TEX_SHIFT) + wallTexX],
              alarmPhase,
              isLE
            );
            pixIdx += w;
          }
        } else {
          for (let y = drawStart; y <= drawEnd; y++) {
            const texY = (texPosFp >>> 16) & TEX_MASK;
            texPosFp += stepFp;
            buf[pixIdx] = shadedTex[(texY << TEX_SHIFT) + wallTexX];
            pixIdx += w;
          }
        }
      }

      // --- PASS C: TEXTURED & ANIMATED FLOOR ---
      const floorStart = drawEnd + 1 < 0 ? 0 : drawEnd + 1;
      pixIdx = floorStart * w + x;
      for (let y = floorStart; y < h; y++) {
        if (y <= horizon) {
          buf[pixIdx] = this.packedFogColor;
          pixIdx += w;
          continue;
        }

        const dist = floorDistTbl[y];
        const wx = posX + rayDirX * dist;
        const wy = posY + rayDirY * dist;
        const cx = (wx | 0) & mapMaskX;
        const cy = (wy | 0) & mapMaskY;
        const mIdx = (cy << mapShift) + cx;
        const floorId = floorGrid[mIdx];

        const fFrame = this.resolveFrame(
          floorId,
          lavaFrameIdx,
          acidFrameIdx,
          portalFrameIdx,
          fallbackFrame
        );
        const tx = ((wx * TEX_SIZE) | 0) & TEX_MASK;
        const ty = ((wy * TEX_SIZE) | 0) & TEX_MASK;

        const dynBoost =
          dynLightCount > 0
            ? this.sampleDynamicLights(wx, wy, dynamicLights, dynLightCount)
            : 0;
        const fxMode = lightFxGrid[mIdx];
        const fxBoost =
          fxMode === LightFxKind.FLICKER
            ? this.flickerLut[mIdx & 7]
            : fxMode === LightFxKind.EMERGENCY_RED
              ? this.alarmBoostLut[(mIdx >> 2) & 3]
              : 0;
        const flashBoost =
          dist < FLASHLIGHT_MAX_RANGE
            ? (colFlash * rowFlashTbl[y] * (1 - dist * FLASHLIGHT_INV_RANGE) * FLASHLIGHT_PEAK_BOOST) | 0
            : 0;
        const nearAura = dist < 2.2 ? ((1 - dist * 0.45) * 5) | 0 : 0;
        let light =
          lightGrid[mIdx] + fxBoost + flashBoost + nearAura - floorFogTbl[y] + dynBoost + ambientLightBias;
        if (light < 0) light = 0;
        else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

        let col = fFrame.shaded[light][(ty << TEX_SHIFT) + tx];
        if (fxMode === LightFxKind.EMERGENCY_RED) {
          col = this.applyEmergencyRedTint(col, (mIdx >> 2) & 3, isLE);
        }
        buf[pixIdx] = col;
        pixIdx += w;
      }
    }

    // --- PASS D: Z-BUFFERED 2.5D SPRITES, PARTICLES & TRANSPARENT GRATES ---
    this.renderDepthSortedEntities(
      world,
      posX,
      posY,
      eyeZ,
      dirX,
      dirY,
      planeX,
      planeY,
      planeLen,
      projPlaneDist,
      horizon,
      grateCount,
      billboards,
      particles,
      dynamicLights,
      flashlightPower
    );

    // Flush pixel buffer to canvas
    this.ctx.putImageData(this.imageData, 0, 0);

    // Apply dramatic camera roll/tilt when player falls at 0 HP
    if (Math.abs(player.deathTiltRad) > 0.002) {
      this.ctx.save();
      this.ctx.translate(w * 0.5, h * 0.5);
      this.ctx.rotate(player.deathTiltRad);
      this.ctx.scale(1.18, 1.18);
      this.ctx.drawImage(this.ctx.canvas, -w * 0.5, -h * 0.5);
      this.ctx.restore();
    }
  }

  private renderDepthSortedEntities(
    world: World,
    posX: number,
    posY: number,
    eyeZ: number,
    dirX: number,
    dirY: number,
    planeX: number,
    planeY: number,
    planeLen: number,
    projPlaneDist: number,
    horizon: number,
    grateCount: number,
    billboards: readonly BillboardSprite[],
    particles: readonly Particle25D[],
    dynamicLights: readonly DynamicLight[],
    flashlightPower: number
  ): void {
    const list = this.activeDepthList;
    list.length = 0;
    let poolIdx = 0;

    const invDet = 1.0 / (planeX * dirY - dirX * planeY);

    // 1. Enqueue transparent grate columns
    for (let i = 0; i < grateCount && poolIdx < MAX_DEPTH_ITEMS; i++) {
      const entry = this.depthPool[poolIdx++];
      entry.kind = DepthItemKind.GRATE;
      entry.depth = this.grateDist[i];
      entry.index = i;
      entry.tx = 0;
      list.push(entry);
    }

    // 2. Enqueue visible 2.5D billboards (barrels, pickups, plasma/BFG projectiles)
    for (let i = 0; i < billboards.length && poolIdx < MAX_DEPTH_ITEMS; i++) {
      const b = billboards[i];
      const relX = b.x - posX;
      const relY = b.y - posY;
      const ty = invDet * (-planeY * relX + planeX * relY);
      if (ty <= 0.12 || ty > 30) continue;

      const tx = invDet * (dirY * relX - dirX * relY);
      if (Math.abs(tx) > ty * 1.45) continue;

      const entry = this.depthPool[poolIdx++];
      entry.kind = DepthItemKind.SPRITE;
      entry.depth = ty;
      entry.index = i;
      entry.tx = tx;
      list.push(entry);
    }

    // 3. Enqueue active 2.5D particles (sparks, smoke, explosion embers, trails)
    for (let i = 0; i < particles.length && poolIdx < MAX_DEPTH_ITEMS; i++) {
      const pt = particles[i];
      if (!pt.active) continue;
      const relX = pt.x - posX;
      const relY = pt.y - posY;
      const ty = invDet * (-planeY * relX + planeX * relY);
      if (ty <= 0.1 || ty > 24) continue;

      const tx = invDet * (dirY * relX - dirX * relY);
      if (Math.abs(tx) > ty * 1.35) continue;

      const entry = this.depthPool[poolIdx++];
      entry.kind = DepthItemKind.PARTICLE;
      entry.depth = ty;
      entry.index = i;
      entry.tx = tx;
      list.push(entry);
    }

    if (list.length === 0) return;

    // Sort back-to-front (largest depth first)
    list.sort((a, b) => b.depth - a.depth);

    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const zBuf = this.zBuffer;
    const map = world.map;
    const lightGrid = map.lightGrid;
    const mapMaskX = map.width - 1;
    const mapMaskY = map.height - 1;
    const mapShift = map.widthShift;
    const dynCount = dynamicLights.length;

    for (let idx = 0; idx < list.length; idx++) {
      const item = list[idx];

      if (item.kind === DepthItemKind.GRATE) {
        const gi = item.index;
        const colX = this.grateCol[gi];
        const tDist = item.depth;
        if (tDist >= zBuf[colX]) continue;

        const tLineH = projPlaneDist / tDist;
        const tTopExact = horizon - (1.0 - eyeZ) * tLineH;
        const tBotExact = horizon + eyeZ * tLineH;
        const tStart = tTopExact < 0 ? 0 : tTopExact > h ? h : Math.ceil(tTopExact);
        const tEnd = tBotExact < -1 ? -1 : tBotExact >= h ? h - 1 : Math.floor(tBotExact);
        if (tEnd < tStart) continue;

        const tTex = this.textures.byId[this.grateTexId[gi]];
        if (!tTex) continue;
        const shadedTex = tTex.frames[0].shaded[this.grateLight[gi]];
        const tx = this.grateTexX[gi];

        const stepFp = ((TEX_SIZE * 65536) / tLineH) | 0;
        let texPosFp = ((tStart - tTopExact) * stepFp) | 0;
        let tPixIdx = tStart * w + colX;

        for (let y = tStart; y <= tEnd; y++) {
          const texY = (texPosFp >>> 16) & TEX_MASK;
          texPosFp += stepFp;
          const color = shadedTex[(texY << TEX_SHIFT) + tx];
          if (color !== 0) {
            buf[tPixIdx] = color;
          }
          tPixIdx += w;
        }
        continue;
      }

      if (item.kind === DepthItemKind.SPRITE) {
        const sp = billboards[item.index];
        const ty = item.depth;
        // Note: cameraX = tx / ty because rayDir = dir + plane * cameraX
        const screenX = Math.round((w * 0.5) * (1 + item.tx / ty));

        // Square-pixel world-to-screen size using projPlaneDist
        const fullUnitPx = projPlaneDist / ty;
        const spriteSize = Math.max(2, Math.round(fullUnitPx * sp.scale));

        // Floor at screen Y = horizon + eyeZ * fullUnitPx; shift upward by zOffset * fullUnitPx
        const floorScreenY = horizon + (eyeZ - sp.zOffset) * fullUnitPx;
        const vTopExact = floorScreenY - spriteSize;
        const vBotExact = floorScreenY;

        const drawStartY = Math.max(0, Math.floor(vTopExact));
        const drawEndY = Math.min(h - 1, Math.floor(vBotExact));
        if (drawEndY < drawStartY) continue;

        const halfW = spriteSize * 0.5;
        const hLeftExact = screenX - halfW;
        const drawStartX = Math.max(0, Math.floor(hLeftExact));
        const drawEndX = Math.min(w - 1, Math.floor(screenX + halfW));
        if (drawEndX < drawStartX) continue;

        const frame = this.sprites.getFrame(sp.spriteId);
        let lightLevel = LIGHT_LEVELS - 1;
        if (!sp.fullBright) {
          const cx = (sp.x | 0) & mapMaskX;
          const cy = (sp.y | 0) & mapMaskY;
          const cIdx = (cy << mapShift) + cx;
          const ambient = lightGrid[cIdx];
          const fxMode = map.lightFxGrid[cIdx];
          const fxBoost =
            fxMode === LightFxKind.FLICKER
              ? this.flickerLut[cIdx & 7]
              : fxMode === LightFxKind.EMERGENCY_RED
                ? this.alarmBoostLut[(cIdx >> 2) & 3]
                : 0;
          const camX = item.tx / ty;
          const sCone = Math.max(0, 1 - camX * camX * 1.95) * flashlightPower;
          const flashBoost =
            ty < FLASHLIGHT_MAX_RANGE
              ? (sCone * (1 - ty * FLASHLIGHT_INV_RANGE) * FLASHLIGHT_PEAK_BOOST) | 0
              : 0;
          const nearAura = ty < 2.2 ? ((1 - ty * 0.45) * 5) | 0 : 0;
          const fog = (ty * FOG_DISTANCE_SCALE) | 0;
          const dyn =
            dynCount > 0 ? this.sampleDynamicLights(sp.x, sp.y, dynamicLights, dynCount) : 0;
          lightLevel = ambient + fxBoost + flashBoost + nearAura - fog + dyn;
          if (lightLevel < 0) lightLevel = 0;
          else if (lightLevel >= LIGHT_LEVELS) lightLevel = LIGHT_LEVELS - 1;
        }

        const shaded = frame.shaded[lightLevel];
        const stepFp = ((TEX_SIZE * 65536) / spriteSize) | 0;
        const tintColor =
          sp.tintMode === 'white'
            ? this.packedWhiteHit
            : sp.tintMode === 'red'
              ? this.packedRedHit
              : 0;

        for (let stripe = drawStartX; stripe <= drawEndX; stripe++) {
          if (ty >= zBuf[stripe]) continue;

          const texX = (((stripe - hLeftExact) * TEX_SIZE) / spriteSize) | 0;
          if (texX < 0 || texX >= TEX_SIZE) continue;

          let texPosFp = ((drawStartY - vTopExact) * stepFp) | 0;
          let pixIdx = drawStartY * w + stripe;

          if (tintColor !== 0) {
            for (let y = drawStartY; y <= drawEndY; y++) {
              const texY = (texPosFp >>> 16) & TEX_MASK;
              texPosFp += stepFp;
              if (shaded[(texY << TEX_SHIFT) + texX] !== 0) {
                buf[pixIdx] = tintColor;
              }
              pixIdx += w;
            }
          } else {
            for (let y = drawStartY; y <= drawEndY; y++) {
              const texY = (texPosFp >>> 16) & TEX_MASK;
              texPosFp += stepFp;
              const col = shaded[(texY << TEX_SHIFT) + texX];
              if (col !== 0) {
                buf[pixIdx] = col;
              }
              pixIdx += w;
            }
          }
        }
        continue;
      }

      // PARTICLE rendering (2.5D projected crisp pixel-art quads clipped against zBuffer)
      const pt = particles[item.index];
      const ty = item.depth;
      const screenX = Math.round((w * 0.5) * (1 + item.tx / ty));
      const fullUnitPx = projPlaneDist / ty;
      const screenY = Math.round(horizon + (eyeZ - pt.z) * fullUnitPx);

      const lifeRatio = Math.max(0.25, pt.life / pt.maxLife);
      const pxSize = Math.max(
        1,
        Math.min(18, Math.round(fullUnitPx * pt.size * (pt.fullBright ? 1 : lifeRatio)))
      );
      const half = pxSize >> 1;

      const x0 = Math.max(0, screenX - half);
      const x1 = Math.min(w - 1, screenX - half + pxSize - 1);
      const y0 = Math.max(0, screenY - half);
      const y1 = Math.min(h - 1, screenY - half + pxSize - 1);
      if (x1 < x0 || y1 < y0) continue;

      const color = pt.color;
      // Avoid unused planeLen lint warning while keeping signature clean
      void planeLen;

      for (let sx = x0; sx <= x1; sx++) {
        if (ty >= zBuf[sx]) continue;
        let pIdx = y0 * w + sx;
        for (let sy = y0; sy <= y1; sy++) {
          buf[pIdx] = color;
          pIdx += w;
        }
      }
    }
  }

  private sampleDynamicLights(
    wx: number,
    wy: number,
    lights: readonly DynamicLight[],
    count: number
  ): number {
    let totalBoost = 0;
    for (let i = 0; i < count; i++) {
      const l = lights[i];
      const dx = wx - l.x;
      const dy = wy - l.y;
      const r = l.radius;
      const dSq = dx * dx + dy * dy;
      if (dSq < r * r) {
        const atten = 1 - Math.sqrt(dSq) / r;
        totalBoost += atten * l.intensity;
      }
    }
    return totalBoost | 0;
  }

  private applyEmergencyRedTint(col: number, phaseIdx: number, isLE: boolean): number {
    const addR = this.alarmTintR[phaseIdx];
    const dim = this.alarmDimGB[phaseIdx];
    if (isLE) {
      let r = (col & 0xff) + addR;
      if (r > 255) r = 255;
      const g = (((col >>> 8) & 0xff) * dim) >>> 8;
      const b = (((col >>> 16) & 0xff) * dim) >>> 8;
      return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
    }
    let r = ((col >>> 24) & 0xff) + addR;
    if (r > 255) r = 255;
    const g = (((col >>> 16) & 0xff) * dim) >>> 8;
    const b = (((col >>> 8) & 0xff) * dim) >>> 8;
    return ((r << 24) | (g << 16) | (b << 8) | 0xff) >>> 0;
  }

  private resolveFrame(
    id: number,
    lavaFrameIdx: number,
    acidFrameIdx: number,
    portalFrameIdx: number,
    fallback: TextureFrame
  ): TextureFrame {
    if (id === TextureId.LAVA) {
      return this.textures.byId[TextureId.LAVA]!.frames[lavaFrameIdx];
    }
    if (id === TextureId.ACID) {
      return this.textures.byId[TextureId.ACID]!.frames[acidFrameIdx];
    }
    if (id === TextureId.PORTAL_WALL) {
      return this.textures.byId[TextureId.PORTAL_WALL]!.frames[portalFrameIdx];
    }
    const tex = this.textures.byId[id];
    return tex ? tex.frames[0] : fallback;
  }
}
