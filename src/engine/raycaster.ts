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

  /** Per-column maximum visible perpendicular distance (fast column reject for sprites/particles) */
  private zBuffer!: Float32Array;
  /** Per-pixel exact perpendicular surface depth for vertical occlusion behind stairs, ledges & lintels */
  private depthBuffer!: Float32Array;

  // Preallocated per-row projection LUTs
  private invDyTable!: Float32Array;
  private rowFlashTable!: Float32Array;
  private rowFlashFpTable!: Int32Array;
  private readonly grateFlash = new Int32Array(MAX_GRATE_SLICES);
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
  private readonly grateFloorH = new Float32Array(MAX_GRATE_SLICES);
  private readonly grateCeilH = new Float32Array(MAX_GRATE_SLICES);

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
    this.depthBuffer = new Float32Array(w * h);

    this.invDyTable = new Float32Array(h);
    this.rowFlashTable = new Float32Array(h);
    this.rowFlashFpTable = new Int32Array(h);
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
    const depthBuf = this.depthBuffer;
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
    const floorHGrid = map.floorHeightGrid;
    const ceilHGrid = map.ceilHeightGrid;
    const lowerWallGrid = map.lowerWallGrid;
    const upperWallGrid = map.upperWallGrid;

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
    const startCellIdx = (((posY | 0) & mapMaskY) << mapShift) + ((posX | 0) & mapMaskX);
    const camMinZ = floorHGrid[startCellIdx] + 0.08;
    const camMaxZ = Math.max(camMinZ + 0.04, ceilHGrid[startCellIdx] - 0.08);
    const eyeZ = Math.max(camMinZ, Math.min(camMaxZ, player.eyeZ + player.shakeZOffset));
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

    // Y-shearing Freelook horizon clamped cleanly to [-40%, +40%] of render height around center
    const minHorizon = Math.round(h * 0.1);
    const maxHorizon = Math.round(h * 0.9);
    const horizon = Math.max(
      minHorizon,
      Math.min(maxHorizon, Math.round(h * 0.5 + player.pitch * projPlaneDist))
    );

    const invDyTbl = this.invDyTable;
    const rowFlashTbl = this.rowFlashTable;
    const rowFlashFpTbl = this.rowFlashFpTable;

    // Center the Tactical Flashlight vertical cone on screen center (crosshair = h * 0.5), not horizon!
    const screenCenterY = h * 0.5;
    const invScreenHalfH = 1 / Math.max(1, screenCenterY);

    for (let y = 0; y < h; y++) {
      const normY = (y - screenCenterY) * invScreenHalfH;
      const vCone = 1 - normY * normY * 1.55;
      const clampedCone = vCone > 0 ? vCone : 0;
      rowFlashTbl[y] = clampedCone;
      rowFlashFpTbl[y] = (clampedCone * 256) | 0;
      const absDy = Math.abs(y - horizon);
      invDyTbl[y] = absDy > 0 ? 1.0 / absDy : 0;
    }

    const lavaTex = texById[TextureId.LAVA]!;
    const acidTex = texById[TextureId.ACID]!;
    const portalTex = texById[TextureId.PORTAL_WALL]!;
    const lavaFrameIdx = ((elapsedSeconds * lavaTex.fps) | 0) % lavaTex.frames.length;
    const acidFrameIdx = ((elapsedSeconds * acidTex.fps) | 0) % acidTex.frames.length;
    const portalFrameIdx = ((elapsedSeconds * portalTex.fps) | 0) % portalTex.frames.length;

    const invTwoPi = 1 / (Math.PI * 2);
    const skyVScale = (skyH - 20) / Math.max(100, h * 0.94);

    let grateCount = 0;

    // Helper closure for vertical wall/step/lintel/door stripes (inlined by V8 JIT)
    const drawVerticalWallSpan = (
      colX: number,
      y0: number,
      y1: number,
      perpDist: number,
      texId: number,
      texX: number,
      worldRefTopZ: number,
      worldSpanZ: number,
      lightCellIdx: number,
      hitSide: number,
      wx: number,
      wy: number,
      colFlashVal: number,
      upperBulkheadTexId: number
    ): void => {
      if (y1 < y0) return;
      const wallFrame = this.resolveFrame(
        texId,
        lavaFrameIdx,
        acidFrameIdx,
        portalFrameIdx,
        fallbackFrame
      );
      const ambient = lightGrid[lightCellIdx];
      const fxMode = lightFxGrid[lightCellIdx];
      const alarmPhase = (lightCellIdx >> 2) & 3;
      const fxBoost =
        fxMode === LightFxKind.FLICKER
          ? this.flickerLut[lightCellIdx & 7]
          : fxMode === LightFxKind.EMERGENCY_RED
            ? this.alarmBoostLut[alarmPhase]
            : 0;
      const flashBoost =
        perpDist < FLASHLIGHT_MAX_RANGE
          ? (colFlashVal * (1 - perpDist * FLASHLIGHT_INV_RANGE) * FLASHLIGHT_PEAK_BOOST) | 0
          : 0;
      const nearAura = perpDist < 2.2 ? ((1 - perpDist * 0.45) * 5) | 0 : 0;
      const dirPenalty = hitSide === 1 ? 4 : 0;
      const fogPenalty = (perpDist * FOG_DISTANCE_SCALE) | 0;
      const dynBoost =
        dynLightCount > 0
          ? this.sampleDynamicLights(wx, wy, dynamicLights, dynLightCount)
          : 0;

      let baseWallLight =
        ambient + fxBoost + nearAura - dirPenalty - fogPenalty + dynBoost + ambientLightBias;
      if (baseWallLight < 0) baseWallLight = 0;
      else if (baseWallLight >= LIGHT_LEVELS) baseWallLight = LIGHT_LEVELS - 1;

      const fullUnitPx = projPlaneDist / perpDist;
      const refTopExact = horizon - (worldRefTopZ - eyeZ) * fullUnitPx;
      const spanPx = fullUnitPx * worldSpanZ;
      const stepFp = ((TEX_SIZE * 65536) / Math.max(0.5, spanPx)) | 0;
      let texPosFp = ((y0 - refTopExact) * stepFp) | 0;

      // Single-panel human-height fixtures (terminals, exit switches, blood warnings) don't repeat on upper rafters
      const isSinglePanelFixture =
        upperBulkheadTexId !== TextureId.NONE &&
        (texId === TextureId.TERMINAL_WALL ||
          texId === TextureId.EXIT_SWITCH ||
          texId === TextureId.EXIT_SWITCH_ON ||
          texId === TextureId.WALL_BLOOD_WARNING);
      const fixtureSplitRow = isSinglePanelFixture ? Math.ceil(refTopExact) : -1;
      const upperFrame = isSinglePanelFixture
        ? this.resolveFrame(
            upperBulkheadTexId,
            lavaFrameIdx,
            acidFrameIdx,
            portalFrameIdx,
            fallbackFrame
          )
        : wallFrame;

      let pIdx = y0 * w + colX;
      if (fxMode === LightFxKind.EMERGENCY_RED) {
        for (let y = y0; y <= y1; y++) {
          const texY = (texPosFp >>> 16) & TEX_MASK;
          texPosFp += stepFp;
          let wl = baseWallLight + ((flashBoost * rowFlashFpTbl[y]) >> 8);
          if (wl >= LIGHT_LEVELS) wl = LIGHT_LEVELS - 1;
          const frames = y < fixtureSplitRow ? upperFrame.shaded : wallFrame.shaded;
          buf[pIdx] = this.applyEmergencyRedTint(
            frames[wl][(texY << TEX_SHIFT) + texX],
            alarmPhase,
            isLE
          );
          depthBuf[pIdx] = perpDist;
          pIdx += w;
        }
      } else if (flashBoost > 0 || isSinglePanelFixture) {
        for (let y = y0; y <= y1; y++) {
          const texY = (texPosFp >>> 16) & TEX_MASK;
          texPosFp += stepFp;
          let wl = baseWallLight + ((flashBoost * rowFlashFpTbl[y]) >> 8);
          if (wl >= LIGHT_LEVELS) wl = LIGHT_LEVELS - 1;
          const frames = y < fixtureSplitRow ? upperFrame.shaded : wallFrame.shaded;
          buf[pIdx] = frames[wl][(texY << TEX_SHIFT) + texX];
          depthBuf[pIdx] = perpDist;
          pIdx += w;
        }
      } else {
        const shadedTex = wallFrame.shaded[baseWallLight];
        for (let y = y0; y <= y1; y++) {
          const texY = (texPosFp >>> 16) & TEX_MASK;
          texPosFp += stepFp;
          buf[pIdx] = shadedTex[(texY << TEX_SHIFT) + texX];
          depthBuf[pIdx] = perpDist;
          pIdx += w;
        }
      }
    };

    // --- FRONT-TO-BACK ZERO-OVERDRAW MULTI-HEIGHT PORTAL DDA PASS ---
    for (let x = 0; x < w; x++) {
      const cameraX = (2 * x) / w - 1;
      const hConeRaw = 1 - cameraX * cameraX * 1.95;
      const colFlash = hConeRaw > 0 ? hConeRaw * flashlightPower : 0;
      const rayDirX = dirX + planeX * cameraX;
      const rayDirY = dirY + planeY * cameraX;

      let normAngle = Math.atan2(rayDirY, rayDirX) * invTwoPi;
      if (normAngle < 0) normAngle += 1;
      const skyX = ((normAngle * skyW) | 0) & skyMaskX;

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

      let yTop = 0;
      let yBot = h - 1;
      let maxColDepth = 0.04;

      let currIdx = ((mapY & mapMaskY) << mapShift) + (mapX & mapMaskX);
      let currFloorH = floorHGrid[currIdx];
      let currCeilH = ceilHGrid[currIdx];

      // Helper to render currIdx's visible ceiling & floor horizontal spans up to `segEndDist`
      const renderSectorFlatsUpTo = (
        sectorIdx: number,
        secFloorH: number,
        secCeilH: number,
        segEndDist: number,
        nextIsOpenSky: boolean
      ): { ceilProjExact: number; floorProjExact: number } => {
        const safeDist = segEndDist < 0.03 ? 0.03 : segEndDist;
        const invDist = projPlaneDist / safeDist;
        const ceilProjExact = horizon - (secCeilH - eyeZ) * invDist;
        const floorProjExact = horizon + (eyeZ - secFloorH) * invDist;

        const ceilId = ceilGrid[sectorIdx];
        const secAmbient = lightGrid[sectorIdx];
        const secFxMode = lightFxGrid[sectorIdx];
        const secAlarmPhase = (sectorIdx >> 2) & 3;
        const secFxBoost =
          secFxMode === LightFxKind.FLICKER
            ? this.flickerLut[sectorIdx & 7]
            : secFxMode === LightFxKind.EMERGENCY_RED
              ? this.alarmBoostLut[secAlarmPhase]
              : 0;

        // 1. Ceiling / Open Skybox span of `sectorIdx`
        if (ceilId === TextureId.NONE) {
          // If transitioning outdoor -> outdoor, don't clip sky prematurely above higher neighbor sky
          if (!nextIsOpenSky) {
            let skyEnd = Math.ceil(ceilProjExact) - 1;
            if (skyEnd > yBot) skyEnd = yBot;
            if (skyEnd >= yTop) {
              let pIdx = yTop * w + x;
              for (let y = yTop; y <= skyEnd; y++) {
                let skyY = (skyH - 22 - (horizon - y) * skyVScale) | 0;
                if (skyY < 0) skyY = 0;
                else if (skyY >= skyH) skyY = skyH - 1;
                buf[pIdx] = skyPixels[skyY * skyW + skyX];
                depthBuf[pIdx] = 1e6;
                pIdx += w;
              }
              if (1e6 > maxColDepth) maxColDepth = 1e6;
              yTop = skyEnd + 1;
            }
          }
        } else if (secCeilH > eyeZ) {
          let cEnd = Math.ceil(ceilProjExact) - 1;
          if (cEnd >= horizon) cEnd = horizon - 1;
          if (cEnd > yBot) cEnd = yBot;
          if (cEnd >= yTop) {
            const cTex = texById[ceilId];
            const cFrame = cTex ? cTex.frames[0] : fallbackFrame;
            const ceilScale = (secCeilH - eyeZ) * projPlaneDist;
            let pIdx = yTop * w + x;

            for (let y = yTop; y <= cEnd; y++) {
              const dist = ceilScale * invDyTbl[y];
              if (dist > maxColDepth) maxColDepth = dist;
              const wx = posX + rayDirX * dist;
              const wy = posY + rayDirY * dist;
              const tx = ((wx * TEX_SIZE) | 0) & TEX_MASK;
              const ty = ((wy * TEX_SIZE) | 0) & TEX_MASK;

              const dynBoost =
                dynLightCount > 0
                  ? this.sampleDynamicLights(wx, wy, dynamicLights, dynLightCount)
                  : 0;
              const flashBoost =
                dist < FLASHLIGHT_MAX_RANGE
                  ? (colFlash *
                      rowFlashTbl[y] *
                      (1 - dist * FLASHLIGHT_INV_RANGE) *
                      FLASHLIGHT_PEAK_BOOST) |
                    0
                  : 0;
              const fog = (dist * FOG_DISTANCE_SCALE) | 0;
              let light =
                secAmbient + secFxBoost + flashBoost - fog - 2 + dynBoost + ambientLightBias;
              if (light < 0) light = 0;
              else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

              let col = cFrame.shaded[light][(ty << TEX_SHIFT) + tx];
              if (secFxMode === LightFxKind.EMERGENCY_RED) {
                col = this.applyEmergencyRedTint(col, secAlarmPhase, isLE);
              }
              buf[pIdx] = col;
              depthBuf[pIdx] = dist;
              pIdx += w;
            }
            yTop = cEnd + 1;
          }
        }

        // 2. Floor span of `sectorIdx`
        if (secFloorH < eyeZ && yTop <= yBot) {
          let fStart = Math.floor(floorProjExact) + 1;
          if (fStart <= horizon) fStart = horizon + 1;
          if (fStart < yTop) fStart = yTop;
          if (fStart <= yBot) {
            const floorId = floorGrid[sectorIdx];
            const fFrame = this.resolveFrame(
              floorId,
              lavaFrameIdx,
              acidFrameIdx,
              portalFrameIdx,
              fallbackFrame
            );
            const floorScale = (eyeZ - secFloorH) * projPlaneDist;
            let pIdx = fStart * w + x;

            for (let y = fStart; y <= yBot; y++) {
              const dist = floorScale * invDyTbl[y];
              if (dist > maxColDepth) maxColDepth = dist;
              const wx = posX + rayDirX * dist;
              const wy = posY + rayDirY * dist;
              const tx = ((wx * TEX_SIZE) | 0) & TEX_MASK;
              const ty = ((wy * TEX_SIZE) | 0) & TEX_MASK;

              const dynBoost =
                dynLightCount > 0
                  ? this.sampleDynamicLights(wx, wy, dynamicLights, dynLightCount)
                  : 0;
              const flashBoost =
                dist < FLASHLIGHT_MAX_RANGE
                  ? (colFlash *
                      rowFlashTbl[y] *
                      (1 - dist * FLASHLIGHT_INV_RANGE) *
                      FLASHLIGHT_PEAK_BOOST) |
                    0
                  : 0;
              const nearAura = dist < 2.2 ? ((1 - dist * 0.45) * 5) | 0 : 0;
              const fog = (dist * FOG_DISTANCE_SCALE) | 0;
              let light =
                secAmbient +
                secFxBoost +
                flashBoost +
                nearAura -
                fog +
                dynBoost +
                ambientLightBias;
              if (light < 0) light = 0;
              else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

              let col = fFrame.shaded[light][(ty << TEX_SHIFT) + tx];
              if (secFxMode === LightFxKind.EMERGENCY_RED) {
                col = this.applyEmergencyRedTint(col, secAlarmPhase, isLE);
              }
              buf[pIdx] = col;
              depthBuf[pIdx] = dist;
              pIdx += w;
            }
            yBot = fStart - 1;
          }
        }

        return { ceilProjExact, floorProjExact };
      };

      for (let step = 0; step < MAX_DDA_STEPS && yTop <= yBot; step++) {
        const prevDoor = world.getDoorAtIndex(currIdx);
        const prevDoorFrameTex = prevDoor ? prevDoor.frameTexture : TextureId.NONE;

        let side: number;
        if (sideDistX < sideDistY) {
          sideDistX += deltaDistX;
          mapX += stepX;
          side = 0;
        } else {
          sideDistY += deltaDistY;
          mapY += stepY;
          side = 1;
        }

        let bDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
        if (bDist < 0.03) bDist = 0.03;

        // Map boundary solid wall hit
        if (mapX < 0 || mapX >= mapW || mapY < 0 || mapY >= mapH) {
          renderSectorFlatsUpTo(currIdx, currFloorH, currCeilH, bDist, false);
          if (yTop <= yBot) {
            const hwx = posX + rayDirX * bDist;
            const hwy = posY + rayDirY * bDist;
            let wx = side === 0 ? hwy : hwx;
            wx -= Math.floor(wx);
            let tx = (wx * TEX_SIZE) | 0;
            if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) tx = TEX_MASK - tx;
            if (bDist > maxColDepth) maxColDepth = bDist;
            drawVerticalWallSpan(
              x,
              yTop,
              yBot,
              bDist,
              TextureId.TECH_WALL,
              tx & TEX_MASK,
              currFloorH + 1.0,
              1.0,
              currIdx,
              side,
              hwx,
              hwy,
              colFlash,
              TextureId.NONE
            );
            yTop = yBot + 1;
          }
          break;
        }

        const nextIdx = (mapY << mapShift) + mapX;
        const wallId = wallGrid[nextIdx];
        const door = wallId !== TextureId.NONE ? world.getDoorAtIndex(nextIdx) : undefined;
        const texObj = wallId !== TextureId.NONE ? texById[wallId] : undefined;
        const isTransparentGrate = Boolean(texObj && texObj.transparent && door === undefined);
        const isPortalCell = wallId === TextureId.NONE || door !== undefined || isTransparentGrate;

        const nextIsOpenSky =
          isPortalCell &&
          ceilGrid[currIdx] === TextureId.NONE &&
          ceilGrid[nextIdx] === TextureId.NONE;

        const { ceilProjExact, floorProjExact } = renderSectorFlatsUpTo(
          currIdx,
          currFloorH,
          currCeilH,
          bDist,
          nextIsOpenSky
        );
        if (yTop > yBot) break;

        const hitWorldX = posX + rayDirX * bDist;
        const hitWorldY = posY + rayDirY * bDist;
        let boundaryU = side === 0 ? hitWorldY : hitWorldX;
        boundaryU -= Math.floor(boundaryU);
        let boundaryTexX = (boundaryU * TEX_SIZE) | 0;
        if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) {
          boundaryTexX = TEX_MASK - boundaryTexX;
        }
        boundaryTexX &= TEX_MASK;

        // CASE 1: Opaque Solid Wall (no door, no transparent grate)
        if (!isPortalCell) {
          const hitTex = prevDoorFrameTex !== TextureId.NONE ? prevDoorFrameTex : wallId;
          const upperBulkhead =
            upperWallGrid[nextIdx] !== TextureId.NONE
              ? upperWallGrid[nextIdx]
              : TextureId.TECH_WALL;
          if (bDist > maxColDepth) maxColDepth = bDist;
          drawVerticalWallSpan(
            x,
            yTop,
            yBot,
            bDist,
            hitTex,
            boundaryTexX,
            currFloorH + 1.0,
            1.0,
            currIdx,
            side,
            hitWorldX,
            hitWorldY,
            colFlash,
            upperBulkhead
          );
          yTop = yBot + 1;
          break;
        }

        // CASE 2: Portal Cell (Walkable sector, Sliding Door, Flush Secret, or Transparent Grate)
        const nextFloorH = floorHGrid[nextIdx];
        const nextCeilH = ceilHGrid[nextIdx];
        const invBDist = projPlaneDist / bDist;

        // 2A. Upper Wall Step (Ceiling Lintel / Drop)
        if (nextCeilH < currCeilH && !nextIsOpenSky) {
          const nextCeilExact = horizon - (nextCeilH - eyeZ) * invBDist;
          let uEnd = Math.ceil(nextCeilExact) - 1;
          if (uEnd > yBot) uEnd = yBot;
          if (uEnd >= yTop) {
            const uTex =
              door && door.frameTexture !== TextureId.NONE
                ? door.frameTexture
                : prevDoorFrameTex !== TextureId.NONE
                  ? prevDoorFrameTex
                  : upperWallGrid[nextIdx] !== TextureId.NONE
                    ? upperWallGrid[nextIdx]
                    : TextureId.TECH_WALL;
            if (bDist > maxColDepth) maxColDepth = bDist;
            drawVerticalWallSpan(
              x,
              yTop,
              uEnd,
              bDist,
              uTex,
              boundaryTexX,
              nextCeilH + 1.0,
              1.0,
              currIdx,
              side,
              hitWorldX,
              hitWorldY,
              colFlash,
              TextureId.NONE
            );
            yTop = uEnd + 1;
          }
        }
        if (!nextIsOpenSky) {
          const portalCeilClip = Math.ceil(ceilProjExact);
          if (portalCeilClip > yTop) yTop = portalCeilClip;
        }
        if (yTop > yBot) break;

        // 2B. Lower Wall Step (Stair Riser / Balcony Face / Ledge)
        if (nextFloorH > currFloorH) {
          const nextFloorExact = horizon + (eyeZ - nextFloorH) * invBDist;
          let lStart = Math.floor(nextFloorExact) + 1;
          if (lStart < yTop) lStart = yTop;
          if (lStart <= yBot) {
            const lTex =
              lowerWallGrid[nextIdx] !== TextureId.NONE
                ? lowerWallGrid[nextIdx]
                : TextureId.TECH_WALL;
            if (bDist > maxColDepth) maxColDepth = bDist;
            drawVerticalWallSpan(
              x,
              lStart,
              yBot,
              bDist,
              lTex,
              boundaryTexX,
              nextFloorH,
              1.0,
              currIdx,
              side,
              hitWorldX,
              hitWorldY,
              colFlash,
              TextureId.NONE
            );
            yBot = lStart - 1;
          }
        }
        const portalFloorClip = Math.floor(floorProjExact);
        if (portalFloorClip < yBot) yBot = portalFloorClip;
        if (yTop > yBot) break;

        // 2C. Interactive Sliding Door / Secret Wall inside `nextIdx`
        if (door !== undefined && door.openOffset < 0.99) {
          const openOffset = door.openOffset;

          if (door.kind === 'secret') {
            if (boundaryU >= openOffset) {
              let secTexX = ((boundaryU - openOffset) * TEX_SIZE) | 0;
              if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) {
                secTexX = TEX_MASK - secTexX;
              }
              if (bDist > maxColDepth) maxColDepth = bDist;
              drawVerticalWallSpan(
                x,
                yTop,
                yBot,
                bDist,
                door.texture,
                secTexX & TEX_MASK,
                nextFloorH + 1.0,
                1.0,
                currIdx,
                side,
                hitWorldX,
                hitWorldY,
                colFlash,
                TextureId.NONE
              );
              yTop = yBot + 1;
              break;
            }
          } else {
            // Recessed Blast / Keycard Door halfway inside `nextIdx`
            const doorDist =
              side === 0 ? sideDistX - deltaDistX * 0.5 : sideDistY - deltaDistY * 0.5;
            if (doorDist > 0.03) {
              const hitCoord =
                side === 0 ? posY + rayDirY * doorDist : posX + rayDirX * doorDist;
              const cellStart = side === 0 ? mapY : mapX;
              if (hitCoord >= cellStart && hitCoord < cellStart + 1) {
                const localU = hitCoord - cellStart;
                if (localU >= openOffset) {
                  // Render the 0.5-tile doorway alcove ceiling & floor up to the recessed slab
                  renderSectorFlatsUpTo(nextIdx, nextFloorH, nextCeilH, doorDist, false);
                  if (yTop <= yBot) {
                    let dTexX = ((localU - openOffset) * TEX_SIZE) | 0;
                    if (dTexX < 0) dTexX = 0;
                    else if (dTexX > TEX_MASK) dTexX = TEX_MASK;
                    const doorSpan = Math.max(0.5, nextCeilH - nextFloorH);
                    if (doorDist > maxColDepth) maxColDepth = doorDist;
                    drawVerticalWallSpan(
                      x,
                      yTop,
                      yBot,
                      doorDist,
                      door.texture,
                      dTexX,
                      nextCeilH,
                      doorSpan,
                      nextIdx,
                      side,
                      posX + rayDirX * doorDist,
                      posY + rayDirY * doorDist,
                      colFlash,
                      TextureId.NONE
                    );
                    yTop = yBot + 1;
                  }
                  break;
                }
              }
            }
          }
        }

        // 2D. Transparent See-Through Steel Grate queued for depth-sorted Pass D
        if (isTransparentGrate && grateCount < MAX_GRATE_SLICES && bDist > 0.05) {
          const ambient = lightGrid[currIdx];
          const fxMode = lightFxGrid[currIdx];
          const fxBoost =
            fxMode === LightFxKind.FLICKER
              ? this.flickerLut[currIdx & 7]
              : fxMode === LightFxKind.EMERGENCY_RED
                ? this.alarmBoostLut[(currIdx >> 2) & 3]
                : 0;
          const flashBoost =
            bDist < FLASHLIGHT_MAX_RANGE
              ? (colFlash * (1 - bDist * FLASHLIGHT_INV_RANGE) * FLASHLIGHT_PEAK_BOOST) | 0
              : 0;
          const nearAura = bDist < 2.2 ? ((1 - bDist * 0.45) * 5) | 0 : 0;
          const dirPenalty = side === 1 ? 4 : 0;
          const fogPenalty = (bDist * FOG_DISTANCE_SCALE) | 0;
          const dynBoost =
            dynLightCount > 0
              ? this.sampleDynamicLights(hitWorldX, hitWorldY, dynamicLights, dynLightCount)
              : 0;
          let light =
            ambient + fxBoost + nearAura - dirPenalty - fogPenalty + dynBoost + ambientLightBias;
          if (light < 0) light = 0;
          else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

          this.grateCol[grateCount] = x;
          this.grateDist[grateCount] = bDist;
          this.grateTexX[grateCount] = boundaryTexX;
          this.grateLight[grateCount] = light;
          this.grateFlash[grateCount] = flashBoost;
          this.grateTexId[grateCount] = wallId;
          this.grateFloorH[grateCount] = currFloorH > nextFloorH ? currFloorH : nextFloorH;
          this.grateCeilH[grateCount] = currCeilH < nextCeilH ? currCeilH : nextCeilH;
          grateCount++;
        }

        currIdx = nextIdx;
        currFloorH = nextFloorH;
        currCeilH = nextCeilH;
      }

      // Fill any residual horizon pixels beyond MAX_DDA_STEPS with deep pitch-dark fog
      if (yTop <= yBot) {
        if (ceilGrid[currIdx] === TextureId.NONE) {
          let pIdx = yTop * w + x;
          for (let y = yTop; y <= yBot; y++) {
            let skyY = (skyH - 22 - (horizon - y) * skyVScale) | 0;
            if (skyY < 0) skyY = 0;
            else if (skyY >= skyH) skyY = skyH - 1;
            buf[pIdx] = skyPixels[skyY * skyW + skyX];
            depthBuf[pIdx] = 1e6;
            pIdx += w;
          }
          maxColDepth = 1e6;
        } else {
          let pIdx = yTop * w + x;
          for (let y = yTop; y <= yBot; y++) {
            buf[pIdx] = this.packedFogColor;
            depthBuf[pIdx] = 32.0;
            pIdx += w;
          }
          if (32.0 > maxColDepth) maxColDepth = 32.0;
        }
      }

      zBuf[x] = maxColDepth;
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
    const depthBuf = this.depthBuffer;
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
        if (tDist > zBuf[colX] + 0.04) continue;

        const tLineH = projPlaneDist / tDist;
        const gFloor = this.grateFloorH[gi];
        const gCeil = this.grateCeilH[gi];
        const tTopExact = horizon - (gCeil - eyeZ) * tLineH;
        const tBotExact = horizon + (eyeZ - gFloor) * tLineH;
        const tStart = tTopExact < 0 ? 0 : tTopExact > h ? h : Math.ceil(tTopExact);
        const tEnd = tBotExact < -1 ? -1 : tBotExact >= h ? h - 1 : Math.floor(tBotExact);
        if (tEnd < tStart) continue;

        const tTex = this.textures.byId[this.grateTexId[gi]];
        if (!tTex) continue;
        const gFrames = tTex.frames[0].shaded;
        const baseGLight = this.grateLight[gi];
        const gFlash = this.grateFlash[gi];
        const tx = this.grateTexX[gi];
        const rFpTbl = this.rowFlashFpTable;

        const unitTopExact = horizon - (gFloor + 1.0 - eyeZ) * tLineH;
        const stepFp = ((TEX_SIZE * 65536) / tLineH) | 0;
        let texPosFp = ((tStart - unitTopExact) * stepFp) | 0;
        let tPixIdx = tStart * w + colX;

        for (let y = tStart; y <= tEnd; y++) {
          const texY = (texPosFp >>> 16) & TEX_MASK;
          texPosFp += stepFp;
          if (tDist <= depthBuf[tPixIdx] + 0.03) {
            let gl = baseGLight + ((gFlash * rFpTbl[y]) >> 8);
            if (gl >= LIGHT_LEVELS) gl = LIGHT_LEVELS - 1;
            const color = gFrames[gl][(texY << TEX_SHIFT) + tx];
            if (color !== 0) {
              buf[tPixIdx] = color;
            }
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
        let baseLightLevel = LIGHT_LEVELS - 1;
        let spriteFlashBoost = 0;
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
          spriteFlashBoost =
            ty < FLASHLIGHT_MAX_RANGE
              ? (sCone * (1 - ty * FLASHLIGHT_INV_RANGE) * FLASHLIGHT_PEAK_BOOST) | 0
              : 0;
          const nearAura = ty < 2.2 ? ((1 - ty * 0.45) * 5) | 0 : 0;
          const fog = (ty * FOG_DISTANCE_SCALE) | 0;
          const dyn =
            dynCount > 0 ? this.sampleDynamicLights(sp.x, sp.y, dynamicLights, dynCount) : 0;
          baseLightLevel = ambient + fxBoost + nearAura - fog + dyn;
          if (baseLightLevel < 0) baseLightLevel = 0;
          else if (baseLightLevel >= LIGHT_LEVELS) baseLightLevel = LIGHT_LEVELS - 1;
        }

        const shadedArr = frame.shaded;
        const flatShaded = shadedArr[baseLightLevel];
        const rFpTbl = this.rowFlashFpTable;
        const stepFp = ((TEX_SIZE * 65536) / spriteSize) | 0;
        const tintColor =
          sp.tintMode === 'white'
            ? this.packedWhiteHit
            : sp.tintMode === 'red'
              ? this.packedRedHit
              : 0;

        const depthLimit = ty - 0.06;
        for (let stripe = drawStartX; stripe <= drawEndX; stripe++) {
          if (depthLimit >= zBuf[stripe]) continue;

          const texX = (((stripe - hLeftExact) * TEX_SIZE) / spriteSize) | 0;
          if (texX < 0 || texX >= TEX_SIZE) continue;

          let texPosFp = ((drawStartY - vTopExact) * stepFp) | 0;
          let pixIdx = drawStartY * w + stripe;

          if (tintColor !== 0) {
            for (let y = drawStartY; y <= drawEndY; y++) {
              const texY = (texPosFp >>> 16) & TEX_MASK;
              texPosFp += stepFp;
              if (depthLimit < depthBuf[pixIdx] && flatShaded[(texY << TEX_SHIFT) + texX] !== 0) {
                buf[pixIdx] = tintColor;
              }
              pixIdx += w;
            }
          } else if (spriteFlashBoost > 0) {
            for (let y = drawStartY; y <= drawEndY; y++) {
              const texY = (texPosFp >>> 16) & TEX_MASK;
              texPosFp += stepFp;
              if (depthLimit < depthBuf[pixIdx]) {
                let sl = baseLightLevel + ((spriteFlashBoost * rFpTbl[y]) >> 8);
                if (sl >= LIGHT_LEVELS) sl = LIGHT_LEVELS - 1;
                const col = shadedArr[sl][(texY << TEX_SHIFT) + texX];
                if (col !== 0) {
                  buf[pixIdx] = col;
                }
              }
              pixIdx += w;
            }
          } else {
            for (let y = drawStartY; y <= drawEndY; y++) {
              const texY = (texPosFp >>> 16) & TEX_MASK;
              texPosFp += stepFp;
              if (depthLimit < depthBuf[pixIdx]) {
                const col = flatShaded[(texY << TEX_SHIFT) + texX];
                if (col !== 0) {
                  buf[pixIdx] = col;
                }
              }
              pixIdx += w;
            }
          }
        }
        continue;
      }

      // PARTICLE rendering (2.5D projected crisp pixel-art quads clipped against 2D depthBuffer)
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
      const ptDepthLimit = ty - 0.05;
      // Avoid unused planeLen lint warning while keeping signature clean
      void planeLen;

      for (let sx = x0; sx <= x1; sx++) {
        if (ptDepthLimit >= zBuf[sx]) continue;
        let pIdx = y0 * w + sx;
        for (let sy = y0; sy <= y1; sy++) {
          if (ptDepthLimit < depthBuf[pIdx]) {
            buf[pIdx] = color;
          }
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
