import { ProceduralSpriteBank } from '../assets/sprites';
import {
  BillboardSprite,
  DynamicLight,
  LIGHT_LEVELS,
  LightFxKind,
  LevelMap,
  Particle25D,
  PlayerState,
  SPRITE_MASK,
  SPRITE_SHIFT,
  SPRITE_SIZE,
  TEX_MASK,
  TEX_SHIFT,
  TEX_SIZE,
  TextureBank,
  TextureFrame,
  TextureId
} from '../types';
import { World } from './world';

const MAX_DDA_STEPS = 96;
const MAX_GRATE_SLICES = 4096;
const MAX_DEPTH_ITEMS = 5120;
const MAX_DYN_LIGHTS = 64;
const FOG_DISTANCE_SCALE = 2.75;
const FLASHLIGHT_MAX_RANGE = 10.8;
const FLASHLIGHT_INV_RANGE = 1 / FLASHLIGHT_MAX_RANGE;
const FLASHLIGHT_PEAK_BOOST = 18.5;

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

  // Preallocated flat dynamic light buffers + per-tile AABB culling scratch (zero per-frame heap churn)
  private packedLightCount = 0;
  private readonly dynX = new Float32Array(MAX_DYN_LIGHTS);
  private readonly dynY = new Float32Array(MAX_DYN_LIGHTS);
  private readonly dynRSq = new Float32Array(MAX_DYN_LIGHTS);
  private readonly dynInvRSq = new Float32Array(MAX_DYN_LIGHTS);
  private readonly dynInt = new Float32Array(MAX_DYN_LIGHTS);
  private readonly dynMinGX = new Int32Array(MAX_DYN_LIGHTS);
  private readonly dynMaxGX = new Int32Array(MAX_DYN_LIGHTS);
  private readonly dynMinGY = new Int32Array(MAX_DYN_LIGHTS);
  private readonly dynMaxGY = new Int32Array(MAX_DYN_LIGHTS);
  private readonly cellDynIdx = new Int32Array(MAX_DYN_LIGHTS);

  // Reusable depth-sorting pool + explicit non-recursive QuickSort stack (zero per-frame heap churn)
  private readonly depthPool: DepthSortEntry[] = [];
  private readonly activeDepthList: DepthSortEntry[] = [];
  private readonly sortStackLo = new Int32Array(64);
  private readonly sortStackHi = new Int32Array(64);

  // Cached per-frame & per-column scalar state to eliminate per-column closures and per-step return objects
  private curMap!: LevelMap;
  private curFallbackFrame!: TextureFrame;
  private curSkyPixels!: Uint32Array;
  private curSkyW = 0;
  private curSkyH = 0;
  private curSkyHorizonY = 138;
  private curSkyVScale = 1;
  private curPosX = 0;
  private curPosY = 0;
  private curEyeZ = 0.5;
  private curProjPlaneDist = 1;
  private curHorizon = 135;
  private curAmbientBias = 0;
  private curLavaFrameIdx = 0;
  private curAcidFrameIdx = 0;
  private curPortalFrameIdx = 0;

  private colX = 0;
  private colRayDirX = 1;
  private colRayDirY = 0;
  private colSkyX = 0;
  private colFlashPeak = 0;
  private colHasFlash = false;
  private colYTop = 0;
  private colYBot = 0;
  private colMaxDepth = 0.04;
  private flatCeilProjExact = 0;
  private flatFloorProjExact = 0;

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
    flashlightPower = 1.0,
    hasActiveParticles = true
  ): void {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const zBuf = this.zBuffer;
    const depthBuf = this.depthBuffer;

    const map = world.map;
    this.curMap = map;
    const mapW = map.width;
    const mapH = map.height;
    const mapMaskX = mapW - 1;
    const mapMaskY = mapH - 1;
    const mapShift = map.widthShift;
    const wallGrid = map.wallGrid;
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
      this.alarmDimGB[k] = (232 - p2 * 72) | 0;
    }

    // Pre-pack active dynamic lights into flat typed arrays with grid AABBs for O(1) tile rejection
    let pLightCount = 0;
    const rawLightLen = dynamicLights.length;
    for (let i = 0; i < rawLightLen && pLightCount < MAX_DYN_LIGHTS; i++) {
      const l = dynamicLights[i];
      const r = l.radius;
      const inten = l.intensity;
      if (r <= 0.05 || inten <= 0.1) continue;
      const rSq = r * r;
      this.dynX[pLightCount] = l.x;
      this.dynY[pLightCount] = l.y;
      this.dynRSq[pLightCount] = rSq;
      this.dynInvRSq[pLightCount] = 1.0 / rSq;
      this.dynInt[pLightCount] = inten;
      this.dynMinGX[pLightCount] = Math.floor(l.x - r);
      this.dynMaxGX[pLightCount] = Math.floor(l.x + r);
      this.dynMinGY[pLightCount] = Math.floor(l.y - r);
      this.dynMaxGY[pLightCount] = Math.floor(l.y + r);
      pLightCount++;
    }
    this.packedLightCount = pLightCount;

    const texById = this.textures.byId;
    const fallbackFrame = texById[TextureId.TECH_WALL]!.frames[0];
    this.curFallbackFrame = fallbackFrame;

    const sky = this.textures.skyboxes[map.skyTheme] ?? this.textures.skybox;
    const skyW = sky.width;
    const skyMaskX = skyW - 1;
    const skyH = sky.height;
    const skyPixels = sky.pixels;
    this.curSkyW = skyW;
    this.curSkyH = skyH;
    this.curSkyPixels = skyPixels;

    const posX = player.x;
    const posY = player.y;
    const startCellIdx = (((posY | 0) & mapMaskY) << mapShift) + ((posX | 0) & mapMaskX);
    const camMinZ = floorHGrid[startCellIdx] + 0.08;
    const camMaxZ = Math.max(camMinZ + 0.04, ceilHGrid[startCellIdx] - 0.08);
    const eyeZ = Math.max(camMinZ, Math.min(camMaxZ, player.eyeZ + player.shakeZOffset));
    const viewAngle = player.angle + player.shakeAngleOffset;

    // Aspect-accurate camera plane for both Landscape & Portrait across all resolution scales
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

    // Center the Tactical Flashlight vertical cone on screen center (crosshair = h * 0.5)
    const screenCenterY = h * 0.5;
    const invScreenHalfH = 1 / Math.max(1, screenCenterY);

    for (let y = 0; y < h; y++) {
      const normY = (y - screenCenterY) * invScreenHalfH;
      const vCone = 1 - normY * normY * 1.65;
      const clampedCone = vCone > 0 ? vCone * (0.68 + 0.32 * vCone) : 0;
      rowFlashTbl[y] = clampedCone;
      rowFlashFpTbl[y] = (clampedCone * 256) | 0;
      const absDy = Math.abs(y - horizon);
      invDyTbl[y] = absDy > 0 ? 1.0 / absDy : 0;
    }

    const lavaTex = texById[TextureId.LAVA]!;
    const acidTex = texById[TextureId.ACID]!;
    const portalTex = texById[TextureId.PORTAL_WALL]!;
    this.curLavaFrameIdx = ((elapsedSeconds * lavaTex.fps) | 0) % lavaTex.frames.length;
    this.curAcidFrameIdx = ((elapsedSeconds * acidTex.fps) | 0) % acidTex.frames.length;
    this.curPortalFrameIdx = ((elapsedSeconds * portalTex.fps) | 0) % portalTex.frames.length;

    const invTwoPi = 1 / (Math.PI * 2);
    const skyHorizonY = skyH - Math.round(skyH * 0.1375);
    const skyVScale = (skyH - Math.round(skyH * 0.125)) / Math.max(100, h * 0.94);

    this.curPosX = posX;
    this.curPosY = posY;
    this.curEyeZ = eyeZ;
    this.curProjPlaneDist = projPlaneDist;
    this.curHorizon = horizon;
    this.curAmbientBias = ambientLightBias;
    this.curSkyHorizonY = skyHorizonY;
    this.curSkyVScale = skyVScale;

    let grateCount = 0;
    const invW2 = 2 / w;

    // --- FRONT-TO-BACK ZERO-OVERDRAW MULTI-HEIGHT PORTAL DDA PASS ---
    for (let x = 0; x < w; x++) {
      // Pixel-center optical ray keeps low-res (260p) and high-res (540p) locked onto CSS 50% crosshair
      const cameraX = (x + 0.5) * invW2 - 1;
      const hConeRaw = 1 - cameraX * cameraX * 2.1;
      const colFlash =
        hConeRaw > 0 ? hConeRaw * (0.68 + 0.32 * hConeRaw) * flashlightPower : 0;
      const rayDirX = dirX + planeX * cameraX;
      const rayDirY = dirY + planeY * cameraX;

      let normAngle = Math.atan2(rayDirY, rayDirX) * invTwoPi;
      if (normAngle < 0) normAngle += 1;
      const skyX = ((normAngle * skyW) | 0) & skyMaskX;

      this.colX = x;
      this.colRayDirX = rayDirX;
      this.colRayDirY = rayDirY;
      this.colSkyX = skyX;
      this.colFlashPeak = colFlash * FLASHLIGHT_PEAK_BOOST;
      this.colHasFlash = this.colFlashPeak > 0.05;
      this.colYTop = 0;
      this.colYBot = h - 1;
      this.colMaxDepth = 0.04;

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

      let currIdx = ((mapY & mapMaskY) << mapShift) + (mapX & mapMaskX);
      let currFloorH = floorHGrid[currIdx];
      let currCeilH = ceilHGrid[currIdx];

      for (let step = 0; step < MAX_DDA_STEPS && this.colYTop <= this.colYBot; step++) {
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
          this.renderSectorFlatsUpTo(currIdx, currFloorH, currCeilH, bDist, false);
          if (this.colYTop <= this.colYBot) {
            const hwx = posX + rayDirX * bDist;
            const hwy = posY + rayDirY * bDist;
            let wx = side === 0 ? hwy : hwx;
            wx -= Math.floor(wx);
            let tx = (wx * TEX_SIZE) | 0;
            if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) tx = TEX_MASK - tx;
            if (bDist > this.colMaxDepth) this.colMaxDepth = bDist;
            this.drawVerticalWallSpan(
              x,
              this.colYTop,
              this.colYBot,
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
            this.colYTop = this.colYBot + 1;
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

        this.renderSectorFlatsUpTo(currIdx, currFloorH, currCeilH, bDist, nextIsOpenSky);
        if (this.colYTop > this.colYBot) break;

        const ceilProjExact = this.flatCeilProjExact;
        const floorProjExact = this.flatFloorProjExact;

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
          if (bDist > this.colMaxDepth) this.colMaxDepth = bDist;
          this.drawVerticalWallSpan(
            x,
            this.colYTop,
            this.colYBot,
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
          this.colYTop = this.colYBot + 1;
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
          if (uEnd > this.colYBot) uEnd = this.colYBot;
          if (uEnd >= this.colYTop) {
            const uTex =
              door && door.frameTexture !== TextureId.NONE
                ? door.frameTexture
                : prevDoorFrameTex !== TextureId.NONE
                  ? prevDoorFrameTex
                  : upperWallGrid[nextIdx] !== TextureId.NONE
                    ? upperWallGrid[nextIdx]
                    : TextureId.TECH_WALL;
            if (bDist > this.colMaxDepth) this.colMaxDepth = bDist;
            this.drawVerticalWallSpan(
              x,
              this.colYTop,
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
            this.colYTop = uEnd + 1;
          }
        }
        if (!nextIsOpenSky) {
          const portalCeilClip = Math.ceil(ceilProjExact);
          if (portalCeilClip > this.colYTop) this.colYTop = portalCeilClip;
        }
        if (this.colYTop > this.colYBot) break;

        // 2B. Lower Wall Step (Stair Riser / Balcony Face / Ledge)
        if (nextFloorH > currFloorH) {
          const nextFloorExact = horizon + (eyeZ - nextFloorH) * invBDist;
          let lStart = Math.floor(nextFloorExact) + 1;
          if (lStart < this.colYTop) lStart = this.colYTop;
          if (lStart <= this.colYBot) {
            const lTex =
              lowerWallGrid[nextIdx] !== TextureId.NONE
                ? lowerWallGrid[nextIdx]
                : TextureId.TECH_WALL;
            if (bDist > this.colMaxDepth) this.colMaxDepth = bDist;
            this.drawVerticalWallSpan(
              x,
              lStart,
              this.colYBot,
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
            this.colYBot = lStart - 1;
          }
        }
        const portalFloorClip = Math.floor(floorProjExact);
        if (portalFloorClip < this.colYBot) this.colYBot = portalFloorClip;
        if (this.colYTop > this.colYBot) break;

        // 2C. Interactive Sliding Door / Secret Wall inside `nextIdx`
        if (door !== undefined && door.openOffset < 0.99) {
          const openOffset = door.openOffset;

          if (door.kind === 'secret') {
            if (boundaryU >= openOffset) {
              let secTexX = ((boundaryU - openOffset) * TEX_SIZE) | 0;
              if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) {
                secTexX = TEX_MASK - secTexX;
              }
              if (bDist > this.colMaxDepth) this.colMaxDepth = bDist;
              this.drawVerticalWallSpan(
                x,
                this.colYTop,
                this.colYBot,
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
              this.colYTop = this.colYBot + 1;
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
                  this.renderSectorFlatsUpTo(nextIdx, nextFloorH, nextCeilH, doorDist, false);
                  if (this.colYTop <= this.colYBot) {
                    let dTexX = ((localU - openOffset) * TEX_SIZE) | 0;
                    if (dTexX < 0) dTexX = 0;
                    else if (dTexX > TEX_MASK) dTexX = TEX_MASK;
                    const doorSpan = Math.max(0.5, nextCeilH - nextFloorH);
                    if (doorDist > this.colMaxDepth) this.colMaxDepth = doorDist;
                    this.drawVerticalWallSpan(
                      x,
                      this.colYTop,
                      this.colYBot,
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
                    this.colYTop = this.colYBot + 1;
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
          const flashAtten = 1 - bDist * FLASHLIGHT_INV_RANGE;
          const flashBoost =
            flashAtten > 0
              ? (colFlash * flashAtten * (0.45 + 0.55 * flashAtten) * FLASHLIGHT_PEAK_BOOST) | 0
              : 0;
          const nearAura = bDist < 1.95 ? ((1 - bDist * 0.51) * 4) | 0 : 0;
          const dirPenalty = side === 1 ? 4 : 0;
          const fogPenalty = (bDist * FOG_DISTANCE_SCALE) | 0;
          const dynBoost =
            pLightCount > 0 ? this.samplePackedLightsAtPoint(hitWorldX, hitWorldY) : 0;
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

      // Fill any residual horizon pixels beyond MAX_DDA_STEPS with deep pitch-dark fog or sky
      if (this.colYTop <= this.colYBot) {
        if (ceilGrid[currIdx] === TextureId.NONE) {
          let pIdx = this.colYTop * w + x;
          for (let y = this.colYTop; y <= this.colYBot; y++) {
            let skyY = (skyHorizonY - (horizon - y) * skyVScale) | 0;
            if (skyY < 0) skyY = 0;
            else if (skyY >= skyH) skyY = skyH - 1;
            buf[pIdx] = skyPixels[skyY * skyW + skyX];
            depthBuf[pIdx] = 1e6;
            pIdx += w;
          }
          this.colMaxDepth = 1e6;
        } else {
          let pIdx = this.colYTop * w + x;
          for (let y = this.colYTop; y <= this.colYBot; y++) {
            buf[pIdx] = this.packedFogColor;
            depthBuf[pIdx] = 32.0;
            pIdx += w;
          }
          if (32.0 > this.colMaxDepth) this.colMaxDepth = 32.0;
        }
      }

      zBuf[x] = this.colMaxDepth;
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
      projPlaneDist,
      horizon,
      grateCount,
      billboards,
      particles,
      flashlightPower,
      hasActiveParticles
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

  /**
   * Zero-allocation sector ceiling & floor span renderer with per-tile dynamic light AABB culling
   * and fast paths for unlit / non-flashlight pixels.
   */
  private renderSectorFlatsUpTo(
    sectorIdx: number,
    secFloorH: number,
    secCeilH: number,
    segEndDist: number,
    nextIsOpenSky: boolean
  ): void {
    const projPlaneDist = this.curProjPlaneDist;
    const horizon = this.curHorizon;
    const eyeZ = this.curEyeZ;

    const safeDist = segEndDist < 0.03 ? 0.03 : segEndDist;
    const invDist = projPlaneDist / safeDist;
    const ceilProjExact = horizon - (secCeilH - eyeZ) * invDist;
    const floorProjExact = horizon + (eyeZ - secFloorH) * invDist;
    this.flatCeilProjExact = ceilProjExact;
    this.flatFloorProjExact = floorProjExact;

    let yTop = this.colYTop;
    let yBot = this.colYBot;
    if (yTop > yBot) return;

    const w = this.width;
    const x = this.colX;
    const buf = this.buf32;
    const depthBuf = this.depthBuffer;
    const map = this.curMap;
    const ceilId = map.ceilGrid[sectorIdx];

    // Check whether either ceiling or floor span will actually draw pixels before doing light setup
    const drawsSky = ceilId === TextureId.NONE && !nextIsOpenSky && Math.ceil(ceilProjExact) - 1 >= yTop;
    let cEnd = -1;
    let drawsIndoorCeil = false;
    if (ceilId !== TextureId.NONE && secCeilH > eyeZ) {
      cEnd = Math.ceil(ceilProjExact) - 1;
      if (cEnd >= horizon) cEnd = horizon - 1;
      if (cEnd > yBot) cEnd = yBot;
      drawsIndoorCeil = cEnd >= yTop;
    }

    if (drawsSky) {
      let skyEnd = Math.ceil(ceilProjExact) - 1;
      if (skyEnd > yBot) skyEnd = yBot;
      const skyW = this.curSkyW;
      const skyH = this.curSkyH;
      const skyX = this.colSkyX;
      const skyHorizonY = this.curSkyHorizonY;
      const skyVScale = this.curSkyVScale;
      const skyPixels = this.curSkyPixels;
      let pIdx = yTop * w + x;
      for (let y = yTop; y <= skyEnd; y++) {
        let skyY = (skyHorizonY - (horizon - y) * skyVScale) | 0;
        if (skyY < 0) skyY = 0;
        else if (skyY >= skyH) skyY = skyH - 1;
        buf[pIdx] = skyPixels[skyY * skyW + skyX];
        depthBuf[pIdx] = 1e6;
        pIdx += w;
      }
      if (1e6 > this.colMaxDepth) this.colMaxDepth = 1e6;
      yTop = skyEnd + 1;
      this.colYTop = yTop;
    }

    let fStart = yBot + 1;
    let drawsFloor = false;
    if (secFloorH < eyeZ && yTop <= yBot) {
      fStart = Math.floor(floorProjExact) + 1;
      if (fStart <= horizon) fStart = horizon + 1;
      if (fStart < yTop) fStart = yTop;
      drawsFloor = fStart <= yBot;
    }

    if (!drawsIndoorCeil && !drawsFloor) return;

    // Filter packed dynamic lights against this 1x1 grid tile [sx, sx+1] x [sy, sy+1]
    const totalLights = this.packedLightCount;
    let cellDynCount = 0;
    if (totalLights > 0) {
      const sx = sectorIdx & (map.width - 1);
      const sy = sectorIdx >> map.widthShift;
      const sx1 = sx + 1;
      const sy1 = sy + 1;
      for (let li = 0; li < totalLights; li++) {
        if (
          sx < this.dynMinGX[li] ||
          sx > this.dynMaxGX[li] ||
          sy < this.dynMinGY[li] ||
          sy > this.dynMaxGY[li]
        ) {
          continue;
        }
        const lx = this.dynX[li];
        const ly = this.dynY[li];
        const cx = lx < sx ? sx : lx > sx1 ? sx1 : lx;
        const cy = ly < sy ? sy : ly > sy1 ? sy1 : ly;
        const dx = lx - cx;
        const dy = ly - cy;
        if (dx * dx + dy * dy < this.dynRSq[li]) {
          this.cellDynIdx[cellDynCount++] = li;
        }
      }
    }

    const secAmbient = map.lightGrid[sectorIdx];
    const secFxMode = map.lightFxGrid[sectorIdx];
    const secAlarmPhase = (sectorIdx >> 2) & 3;
    const secFxBoost =
      secFxMode === LightFxKind.FLICKER
        ? this.flickerLut[sectorIdx & 7]
        : secFxMode === LightFxKind.EMERGENCY_RED
          ? this.alarmBoostLut[secAlarmPhase]
          : 0;
    const baseSectorLight = secAmbient + secFxBoost + this.curAmbientBias;
    const isEmergencyRed = secFxMode === LightFxKind.EMERGENCY_RED;
    const isLE = this.textures.isLittleEndian;
    const posX = this.curPosX;
    const posY = this.curPosY;
    const rayDirX = this.colRayDirX;
    const rayDirY = this.colRayDirY;
    const invDyTbl = this.invDyTable;
    const rowFlashTbl = this.rowFlashTable;
    const hasFlash = this.colHasFlash;
    const colFlashPeak = this.colFlashPeak;
    let maxColDepth = this.colMaxDepth;

    // 1. Indoor Ceiling span
    if (drawsIndoorCeil) {
      if (cEnd > yBot) cEnd = yBot;
      if (cEnd >= yTop) {
        const cTex = this.textures.byId[ceilId];
        const cFrame = cTex ? cTex.frames[0] : this.curFallbackFrame;
        const cShaded = cFrame.shaded;
        const ceilScale = (secCeilH - eyeZ) * projPlaneDist;
        const ceilBaseLight = baseSectorLight - 2;
        let pIdx = yTop * w + x;

        if (cellDynCount === 0 && !isEmergencyRed) {
          if (!hasFlash) {
            for (let y = yTop; y <= cEnd; y++) {
              const dist = ceilScale * invDyTbl[y];
              if (dist > maxColDepth) maxColDepth = dist;
              const tx = (((posX + rayDirX * dist) * TEX_SIZE) | 0) & TEX_MASK;
              const ty = (((posY + rayDirY * dist) * TEX_SIZE) | 0) & TEX_MASK;
              let light = ceilBaseLight - ((dist * FOG_DISTANCE_SCALE) | 0);
              if (light < 0) light = 0;
              else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;
              buf[pIdx] = cShaded[light][(ty << TEX_SHIFT) + tx];
              depthBuf[pIdx] = dist;
              pIdx += w;
            }
          } else {
            for (let y = yTop; y <= cEnd; y++) {
              const dist = ceilScale * invDyTbl[y];
              if (dist > maxColDepth) maxColDepth = dist;
              const tx = (((posX + rayDirX * dist) * TEX_SIZE) | 0) & TEX_MASK;
              const ty = (((posY + rayDirY * dist) * TEX_SIZE) | 0) & TEX_MASK;
              const fAtten = 1 - dist * FLASHLIGHT_INV_RANGE;
              const flashBoost =
                fAtten > 0
                  ? (colFlashPeak * rowFlashTbl[y] * fAtten * (0.45 + 0.55 * fAtten)) | 0
                  : 0;
              let light = ceilBaseLight + flashBoost - ((dist * FOG_DISTANCE_SCALE) | 0);
              if (light < 0) light = 0;
              else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;
              buf[pIdx] = cShaded[light][(ty << TEX_SHIFT) + tx];
              depthBuf[pIdx] = dist;
              pIdx += w;
            }
          }
        } else {
          for (let y = yTop; y <= cEnd; y++) {
            const dist = ceilScale * invDyTbl[y];
            if (dist > maxColDepth) maxColDepth = dist;
            const wx = posX + rayDirX * dist;
            const wy = posY + rayDirY * dist;
            const tx = ((wx * TEX_SIZE) | 0) & TEX_MASK;
            const ty = ((wy * TEX_SIZE) | 0) & TEX_MASK;

            const dynBoost =
              cellDynCount > 0 ? this.sampleCellLights(wx, wy, cellDynCount) : 0;
            const fAtten = 1 - dist * FLASHLIGHT_INV_RANGE;
            const flashBoost =
              hasFlash && fAtten > 0
                ? (colFlashPeak * rowFlashTbl[y] * fAtten * (0.45 + 0.55 * fAtten)) | 0
                : 0;
            let light = ceilBaseLight + flashBoost + dynBoost - ((dist * FOG_DISTANCE_SCALE) | 0);
            if (light < 0) light = 0;
            else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

            let col = cShaded[light][(ty << TEX_SHIFT) + tx];
            if (isEmergencyRed) {
              col = this.applyEmergencyRedTint(col, secAlarmPhase, isLE);
            }
            buf[pIdx] = col;
            depthBuf[pIdx] = dist;
            pIdx += w;
          }
        }
        yTop = cEnd + 1;
      }
    }

    // 2. Floor span
    if (secFloorH < eyeZ && yTop <= yBot) {
      if (fStart < yTop) fStart = yTop;
      if (fStart <= yBot) {
        const floorId = map.floorGrid[sectorIdx];
        const fFrame = this.resolveFrame(
          floorId,
          this.curLavaFrameIdx,
          this.curAcidFrameIdx,
          this.curPortalFrameIdx,
          this.curFallbackFrame
        );
        const fShaded = fFrame.shaded;
        const floorScale = (eyeZ - secFloorH) * projPlaneDist;
        let pIdx = fStart * w + x;

        if (cellDynCount === 0 && !isEmergencyRed) {
          if (!hasFlash) {
            for (let y = fStart; y <= yBot; y++) {
              const dist = floorScale * invDyTbl[y];
              if (dist > maxColDepth) maxColDepth = dist;
              const tx = (((posX + rayDirX * dist) * TEX_SIZE) | 0) & TEX_MASK;
              const ty = (((posY + rayDirY * dist) * TEX_SIZE) | 0) & TEX_MASK;
              const nearAura = dist < 1.95 ? ((1 - dist * 0.51) * 4) | 0 : 0;
              let light = baseSectorLight + nearAura - ((dist * FOG_DISTANCE_SCALE) | 0);
              if (light < 0) light = 0;
              else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;
              buf[pIdx] = fShaded[light][(ty << TEX_SHIFT) + tx];
              depthBuf[pIdx] = dist;
              pIdx += w;
            }
          } else {
            for (let y = fStart; y <= yBot; y++) {
              const dist = floorScale * invDyTbl[y];
              if (dist > maxColDepth) maxColDepth = dist;
              const tx = (((posX + rayDirX * dist) * TEX_SIZE) | 0) & TEX_MASK;
              const ty = (((posY + rayDirY * dist) * TEX_SIZE) | 0) & TEX_MASK;
              const fAtten = 1 - dist * FLASHLIGHT_INV_RANGE;
              const flashBoost =
                fAtten > 0
                  ? (colFlashPeak * rowFlashTbl[y] * fAtten * (0.45 + 0.55 * fAtten)) | 0
                  : 0;
              const nearAura = dist < 1.95 ? ((1 - dist * 0.51) * 4) | 0 : 0;
              let light =
                baseSectorLight + flashBoost + nearAura - ((dist * FOG_DISTANCE_SCALE) | 0);
              if (light < 0) light = 0;
              else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;
              buf[pIdx] = fShaded[light][(ty << TEX_SHIFT) + tx];
              depthBuf[pIdx] = dist;
              pIdx += w;
            }
          }
        } else {
          for (let y = fStart; y <= yBot; y++) {
            const dist = floorScale * invDyTbl[y];
            if (dist > maxColDepth) maxColDepth = dist;
            const wx = posX + rayDirX * dist;
            const wy = posY + rayDirY * dist;
            const tx = ((wx * TEX_SIZE) | 0) & TEX_MASK;
            const ty = ((wy * TEX_SIZE) | 0) & TEX_MASK;

            const dynBoost =
              cellDynCount > 0 ? this.sampleCellLights(wx, wy, cellDynCount) : 0;
            const fAtten = 1 - dist * FLASHLIGHT_INV_RANGE;
            const flashBoost =
              hasFlash && fAtten > 0
                ? (colFlashPeak * rowFlashTbl[y] * fAtten * (0.45 + 0.55 * fAtten)) | 0
                : 0;
            const nearAura = dist < 2.2 ? ((1 - dist * 0.45) * 5) | 0 : 0;
            let light =
              baseSectorLight +
              flashBoost +
              nearAura +
              dynBoost -
              ((dist * FOG_DISTANCE_SCALE) | 0);
            if (light < 0) light = 0;
            else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

            let col = fShaded[light][(ty << TEX_SHIFT) + tx];
            if (isEmergencyRed) {
              col = this.applyEmergencyRedTint(col, secAlarmPhase, isLE);
            }
            buf[pIdx] = col;
            depthBuf[pIdx] = dist;
            pIdx += w;
          }
        }
        yBot = fStart - 1;
      }
    }

    this.colYTop = yTop;
    this.colYBot = yBot;
    this.colMaxDepth = maxColDepth;
  }

  private drawVerticalWallSpan(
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
  ): void {
    if (y1 < y0) return;
    const map = this.curMap;
    const fallbackFrame = this.curFallbackFrame;
    const wallFrame = this.resolveFrame(
      texId,
      this.curLavaFrameIdx,
      this.curAcidFrameIdx,
      this.curPortalFrameIdx,
      fallbackFrame
    );
    const ambient = map.lightGrid[lightCellIdx];
    const fxMode = map.lightFxGrid[lightCellIdx];
    const alarmPhase = (lightCellIdx >> 2) & 3;
    const fxBoost =
      fxMode === LightFxKind.FLICKER
        ? this.flickerLut[lightCellIdx & 7]
        : fxMode === LightFxKind.EMERGENCY_RED
          ? this.alarmBoostLut[alarmPhase]
          : 0;
    const wAtten = 1 - perpDist * FLASHLIGHT_INV_RANGE;
    const flashBoost =
      wAtten > 0
        ? (colFlashVal * wAtten * (0.45 + 0.55 * wAtten) * FLASHLIGHT_PEAK_BOOST) | 0
        : 0;
    const nearAura = perpDist < 1.95 ? ((1 - perpDist * 0.51) * 4) | 0 : 0;
    const dirPenalty = hitSide === 1 ? 4 : 0;
    const fogPenalty = (perpDist * FOG_DISTANCE_SCALE) | 0;
    const dynBoost =
      this.packedLightCount > 0 ? this.samplePackedLightsAtPoint(wx, wy) : 0;

    let baseWallLight =
      ambient + fxBoost + nearAura - dirPenalty - fogPenalty + dynBoost + this.curAmbientBias;
    if (baseWallLight < 0) baseWallLight = 0;
    else if (baseWallLight >= LIGHT_LEVELS) baseWallLight = LIGHT_LEVELS - 1;

    const fullUnitPx = this.curProjPlaneDist / perpDist;
    const refTopExact = this.curHorizon - (worldRefTopZ - this.curEyeZ) * fullUnitPx;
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
          this.curLavaFrameIdx,
          this.curAcidFrameIdx,
          this.curPortalFrameIdx,
          fallbackFrame
        )
      : wallFrame;

    const w = this.width;
    const buf = this.buf32;
    const depthBuf = this.depthBuffer;
    const rowFlashFpTbl = this.rowFlashFpTable;
    const isLE = this.textures.isLittleEndian;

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
    projPlaneDist: number,
    horizon: number,
    grateCount: number,
    billboards: readonly BillboardSprite[],
    particles: readonly Particle25D[],
    flashlightPower: number,
    hasActiveParticles: boolean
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

    // 2. Enqueue visible 2.5D billboards (barrels, pickups, enemies, projectiles)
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

    // 3. Enqueue active 2.5D particles (skipped in O(1) when particle system is idle)
    if (hasActiveParticles) {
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
    }

    if (list.length === 0) return;

    // Sort back-to-front (largest depth first) with zero closure/slice allocations
    this.sortDepthListDescending(list);

    const w = this.width;
    const halfWScreen = w * 0.5;
    const h = this.height;
    const buf = this.buf32;
    const zBuf = this.zBuffer;
    const depthBuf = this.depthBuffer;
    const map = world.map;
    const lightGrid = map.lightGrid;
    const mapMaskX = map.width - 1;
    const mapMaskY = map.height - 1;
    const mapShift = map.widthShift;
    const pLightCount = this.packedLightCount;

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
        const screenCenterExact = halfWScreen * (1 + item.tx / ty) - 0.5;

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

        const halfSpriteW = spriteSize * 0.5;
        const hLeftExact = screenCenterExact - halfSpriteW;
        const drawStartX = Math.max(0, Math.floor(hLeftExact));
        const drawEndX = Math.min(w - 1, Math.floor(screenCenterExact + halfSpriteW));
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
          const sConeRaw = 1 - camX * camX * 2.1;
          const sCone =
            sConeRaw > 0 ? sConeRaw * (0.68 + 0.32 * sConeRaw) * flashlightPower : 0;
          const sAtten = 1 - ty * FLASHLIGHT_INV_RANGE;
          spriteFlashBoost =
            sAtten > 0
              ? (sCone * sAtten * (0.45 + 0.55 * sAtten) * FLASHLIGHT_PEAK_BOOST) | 0
              : 0;
          const nearAura = ty < 1.95 ? ((1 - ty * 0.51) * 4) | 0 : 0;
          const fog = (ty * FOG_DISTANCE_SCALE) | 0;
          const dyn =
            pLightCount > 0 ? this.samplePackedLightsAtPoint(sp.x, sp.y) : 0;
          baseLightLevel = ambient + fxBoost + nearAura - fog + dyn;
          if (baseLightLevel < 0) baseLightLevel = 0;
          else if (baseLightLevel >= LIGHT_LEVELS) baseLightLevel = LIGHT_LEVELS - 1;
        }

        const shadedArr = frame.shaded;
        const flatShaded = shadedArr[baseLightLevel];
        const rFpTbl = this.rowFlashFpTable;
        const stepFp = ((SPRITE_SIZE * 65536) / spriteSize) | 0;
        const tintColor =
          sp.tintMode === 'white'
            ? this.packedWhiteHit
            : sp.tintMode === 'red'
              ? this.packedRedHit
              : 0;

        const depthLimit = ty - 0.06;
        for (let stripe = drawStartX; stripe <= drawEndX; stripe++) {
          if (depthLimit >= zBuf[stripe]) continue;

          const texX = (((stripe - hLeftExact) * SPRITE_SIZE) / spriteSize) | 0;
          if (texX < 0 || texX >= SPRITE_SIZE) continue;

          let texPosFp = ((drawStartY - vTopExact) * stepFp) | 0;
          let pixIdx = drawStartY * w + stripe;

          if (tintColor !== 0) {
            for (let y = drawStartY; y <= drawEndY; y++) {
              const texY = (texPosFp >>> 16) & SPRITE_MASK;
              texPosFp += stepFp;
              if (depthLimit < depthBuf[pixIdx] && flatShaded[(texY << SPRITE_SHIFT) + texX] !== 0) {
                buf[pixIdx] = tintColor;
              }
              pixIdx += w;
            }
          } else if (spriteFlashBoost > 0) {
            for (let y = drawStartY; y <= drawEndY; y++) {
              const texY = (texPosFp >>> 16) & SPRITE_MASK;
              texPosFp += stepFp;
              if (depthLimit < depthBuf[pixIdx]) {
                let sl = baseLightLevel + ((spriteFlashBoost * rFpTbl[y]) >> 8);
                if (sl >= LIGHT_LEVELS) sl = LIGHT_LEVELS - 1;
                const col = shadedArr[sl][(texY << SPRITE_SHIFT) + texX];
                if (col !== 0) {
                  buf[pixIdx] = col;
                }
              }
              pixIdx += w;
            }
          } else {
            for (let y = drawStartY; y <= drawEndY; y++) {
              const texY = (texPosFp >>> 16) & SPRITE_MASK;
              texPosFp += stepFp;
              if (depthLimit < depthBuf[pixIdx]) {
                const col = flatShaded[(texY << SPRITE_SHIFT) + texX];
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
      const screenX = Math.round(halfWScreen * (1 + item.tx / ty) - 0.5);
      const fullUnitPx = projPlaneDist / ty;
      const screenY = Math.round(horizon + (eyeZ - pt.z) * fullUnitPx);

      const lifeRatio = pt.fullBright ? 1 : Math.max(0.25, pt.life / pt.maxLife);
      const pxSize = Math.max(1, Math.min(18, Math.round(fullUnitPx * pt.size * lifeRatio)));
      const half = pxSize >> 1;

      const x0 = Math.max(0, screenX - half);
      const x1 = Math.min(w - 1, screenX - half + pxSize - 1);
      const y0 = Math.max(0, screenY - half);
      const y1 = Math.min(h - 1, screenY - half + pxSize - 1);
      if (x1 < x0 || y1 < y0) continue;

      const color = pt.color;
      const ptDepthLimit = ty - 0.05;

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

  /**
   * Fast Math.sqrt-free dynamic light sampling over ONLY the lights overlapping the current 1x1 grid tile.
   */
  private sampleCellLights(wx: number, wy: number, cellDynCount: number): number {
    let totalBoost = 0;
    for (let k = 0; k < cellDynCount; k++) {
      const li = this.cellDynIdx[k];
      const dx = wx - this.dynX[li];
      const dy = wy - this.dynY[li];
      const dSq = dx * dx + dy * dy;
      const rSq = this.dynRSq[li];
      if (dSq < rSq) {
        const atten = 1 - dSq * this.dynInvRSq[li];
        totalBoost += atten * this.dynInt[li];
      }
    }
    return totalBoost | 0;
  }

  /**
   * Point-sample against all packed dynamic lights (called once per wall column or sprite, not per pixel).
   */
  private samplePackedLightsAtPoint(wx: number, wy: number): number {
    let totalBoost = 0;
    const count = this.packedLightCount;
    for (let li = 0; li < count; li++) {
      const dx = wx - this.dynX[li];
      const dy = wy - this.dynY[li];
      const dSq = dx * dx + dy * dy;
      const rSq = this.dynRSq[li];
      if (dSq < rSq) {
        const atten = 1 - dSq * this.dynInvRSq[li];
        totalBoost += atten * this.dynInt[li];
      }
    }
    return totalBoost | 0;
  }

  /**
   * In-place zero-allocation descending sort (back-to-front) using iterative QuickSort + InsertionSort.
   */
  private sortDepthListDescending(arr: DepthSortEntry[]): void {
    const n = arr.length;
    if (n <= 1) return;

    const stackLo = this.sortStackLo;
    const stackHi = this.sortStackHi;
    let top = 0;
    stackLo[0] = 0;
    stackHi[0] = n - 1;

    while (top >= 0) {
      let lo = stackLo[top];
      let hi = stackHi[top];
      top--;

      while (hi - lo > 14) {
        const mid = (lo + hi) >> 1;
        const pivot = arr[mid].depth;
        let i = lo;
        let j = hi;

        while (i <= j) {
          while (arr[i].depth > pivot) i++;
          while (arr[j].depth < pivot) j--;
          if (i <= j) {
            const tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
            i++;
            j--;
          }
        }

        if (j - lo < hi - i) {
          if (i < hi) {
            top++;
            stackLo[top] = i;
            stackHi[top] = hi;
          }
          hi = j;
        } else {
          if (lo < j) {
            top++;
            stackLo[top] = lo;
            stackHi[top] = j;
          }
          lo = i;
        }
      }

      for (let i = lo + 1; i <= hi; i++) {
        const item = arr[i];
        const d = item.depth;
        let j = i - 1;
        while (j >= lo && arr[j].depth < d) {
          arr[j + 1] = arr[j];
          j--;
        }
        arr[j + 1] = item;
      }
    }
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
