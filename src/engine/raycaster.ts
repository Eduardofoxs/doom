import {
  LIGHT_LEVELS,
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
const MAX_TRANSPARENT_HITS = 6;
const FOG_DISTANCE_SCALE = 1.55;

export class Raycaster {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly textures: TextureBank;
  private readonly packedFogColor: number;

  private width = 0;
  private height = 0;
  private imageData!: ImageData;
  private buf32!: Uint32Array;

  /** Per-column corrected perpendicular wall distance ready for Phase 2 sprites & projectiles */
  private zBuffer!: Float32Array;

  // Preallocated per-row projection LUTs (zero GC allocation per frame)
  private floorDistTable!: Float32Array;
  private ceilDistTable!: Float32Array;
  private floorFogTable!: Int32Array;
  private ceilFogTable!: Int32Array;

  // Preallocated stack for see-through walls (GRATE_WALL) encountered along a single ray
  private readonly transDist = new Float32Array(MAX_TRANSPARENT_HITS);
  private readonly transTexX = new Int32Array(MAX_TRANSPARENT_HITS);
  private readonly transLight = new Int32Array(MAX_TRANSPARENT_HITS);
  private readonly transTexId = new Int32Array(MAX_TRANSPARENT_HITS);

  constructor(canvas: HTMLCanvasElement, textures: TextureBank, initialW = 480, initialH = 270) {
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) {
      throw new Error('PHOBOS BREACH: Failed to initialize 2D Canvas context.');
    }
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;
    this.textures = textures;
    const fc = textures.fogColor;
    this.packedFogColor = textures.isLittleEndian
      ? ((255 << 24) | (fc.b << 16) | (fc.g << 8) | fc.r) >>> 0
      : ((fc.r << 24) | (fc.g << 16) | (fc.b << 8) | 255) >>> 0;
    this.resize(initialW, initialH);
  }

  /** Resizes internal pixel buffer & column Z-Buffer (decoupled from CSS display size) */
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
  }

  getWidth(): number {
    return this.width;
  }

  getHeight(): number {
    return this.height;
  }

  /** Exposes per-column perpendicular distance buffer for Phase 2 billboard sprites & projectiles */
  getZBuffer(): Float32Array {
    return this.zBuffer;
  }

  /** Exposes raw 32-bit pixel buffer for post-pass sprite/HUD rendering */
  getPixelBuffer(): Uint32Array {
    return this.buf32;
  }

  /**
   * Renders a full 2.5D frame into the ImageData Uint32Array pixel buffer:
   * - Fisheye-corrected DDA walls with recessed sliding doors & door tracks
   * - Zero-overdraw textured floors, textured ceilings, and 360° Martian Skybox
   * - Pre-baked DOOM-style 32-level distance fog, sector lighting, directional N/S shading & emissive glow
   * - Back-to-front transparent grate walls
   */
  render(world: World, player: PlayerState, elapsedSeconds: number): void {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const zBuf = this.zBuffer;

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

    const texById = this.textures.byId;
    const fallbackFrame = texById[TextureId.TECH_WALL]!.frames[0];

    const sky = this.textures.skybox;
    const skyW = sky.width;
    const skyMaskX = skyW - 1;
    const skyH = sky.height;
    const skyPixels = sky.pixels;

    const posX = player.x;
    const posY = player.y;
    const eyeZ = player.eyeZ;
    const flash = player.muzzleFlash;

    // Compute square-pixel aspect-accurate camera plane for both Landscape & Portrait
    const aspect = w / h;
    // Base vertical half-FOV tan (~32 deg -> 64 deg vFOV in landscape; clamped horizontal FOV in portrait)
    const baseTanHalfVFov = 0.58 + player.fovBoost;
    const planeLen = Math.max(0.64 + player.fovBoost, baseTanHalfVFov * aspect);
    const projPlaneDist = (w * 0.5) / planeLen;

    const dirX = Math.cos(player.angle);
    const dirY = Math.sin(player.angle);
    const planeX = -dirY * planeLen;
    const planeY = dirX * planeLen;

    const horizon = h >> 1;

    // Precompute vertical scanline perpendicular distances & fog attenuation once per frame
    const floorDistTbl = this.floorDistTable;
    const ceilDistTbl = this.ceilDistTable;
    const floorFogTbl = this.floorFogTable;
    const ceilFogTbl = this.ceilFogTable;

    const floorCamScale = eyeZ * projPlaneDist;
    const ceilCamScale = (1.0 - eyeZ) * projPlaneDist;

    for (let y = 0; y < h; y++) {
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

    // Resolve active animation frame indices once per frame
    const lavaTex = texById[TextureId.LAVA]!;
    const acidTex = texById[TextureId.ACID]!;
    const lavaFrameIdx = ((elapsedSeconds * lavaTex.fps) | 0) % lavaTex.frames.length;
    const acidFrameIdx = ((elapsedSeconds * acidTex.fps) | 0) % acidTex.frames.length;

    const invTwoPi = 1 / (Math.PI * 2);
    // Horizon mapping scale for panoramic skybox so vertical FOV stays consistent on rotate/resize
    const skyVScale = (skyH * 0.78) / Math.max(80, projPlaneDist * 0.62);

    // Column-by-column zero-overdraw DDA pass
    for (let x = 0; x < w; x++) {
      const cameraX = (2 * x) / w - 1;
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

      let side = 0; // 0 = E/W face, 1 = N/S face
      let hitWallId = TextureId.TECH_WALL;
      let perpWallDist = 32.0;
      let wallTexX = 0;
      let prevCellIdx = ((mapY & mapMaskY) << mapShift) + (mapX & mapMaskX);
      let prevWasDoor = false;
      let transCount = 0;

      for (let step = 0; step < MAX_DDA_STEPS; step++) {
        prevCellIdx = ((mapY & mapMaskY) << mapShift) + (mapX & mapMaskX);
        prevWasDoor = wallGrid[prevCellIdx] === TextureId.ARMORED_DOOR;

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
          break;
        }

        const cellIdx = (mapY << mapShift) + mapX;
        const wallId = wallGrid[cellIdx];
        if (wallId === TextureId.NONE) continue;

        // 1. Recessed Sliding Blast Door check
        if (wallId === TextureId.ARMORED_DOOR) {
          const door = world.getDoorAtIndex(cellIdx);
          const openOffset = door ? door.openOffset : 0;
          if (openOffset >= 0.99) continue;

          const doorDist =
            side === 0 ? sideDistX - deltaDistX * 0.5 : sideDistY - deltaDistY * 0.5;
          if (doorDist <= 0.03) continue;

          const hitCoord =
            side === 0 ? posY + rayDirY * doorDist : posX + rayDirX * doorDist;
          const cellStart = side === 0 ? mapY : mapX;

          // If ray misses recessed center plane, let DDA advance into adjacent door-jamb wall
          if (hitCoord < cellStart || hitCoord >= cellStart + 1) {
            continue;
          }

          const localU = hitCoord - cellStart;
          if (localU < openOffset) {
            // Ray slips through open doorway gap!
            continue;
          }

          perpWallDist = doorDist;
          hitWallId = TextureId.ARMORED_DOOR;
          wallTexX = ((localU - openOffset) * TEX_SIZE) | 0;
          if (wallTexX < 0) wallTexX = 0;
          else if (wallTexX > TEX_MASK) wallTexX = TEX_MASK;
          break;
        }

        // 2. Transparent See-Through Steel Grate check
        const texObj = texById[wallId];
        if (texObj && texObj.transparent) {
          if (transCount < MAX_TRANSPARENT_HITS) {
            const d = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
            if (d > 0.05) {
              let wx = side === 0 ? posY + rayDirY * d : posX + rayDirX * d;
              wx -= Math.floor(wx);
              let tx = (wx * TEX_SIZE) | 0;
              if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) {
                tx = TEX_MASK - tx;
              }

              const ambient = lightGrid[prevCellIdx];
              const dirPenalty = side === 1 ? 4 : 0;
              const fogPenalty = (d * FOG_DISTANCE_SCALE) | 0;
              const flashBoost =
                flash > 0 && d < 6.5 ? (((1 - d / 6.5) * flash * 9) | 0) : 0;
              let light = ambient - dirPenalty - fogPenalty + flashBoost;
              if (light < 0) light = 0;
              else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

              this.transDist[transCount] = d;
              this.transTexX[transCount] = tx & TEX_MASK;
              this.transLight[transCount] = light;
              this.transTexId[transCount] = wallId;
              transCount++;
            }
          }
          continue;
        }

        // 3. Solid Wall hit
        perpWallDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
        if (perpWallDist < 0.04) perpWallDist = 0.04;

        // Automatically render recessed doorway side jambs with hydraulic DOOR_FRAME texture
        hitWallId = prevWasDoor ? TextureId.DOOR_FRAME : wallId;

        let wallX = side === 0 ? posY + rayDirY * perpWallDist : posX + rayDirX * perpWallDist;
        wallX -= Math.floor(wallX);
        wallTexX = (wallX * TEX_SIZE) | 0;
        if ((side === 0 && rayDirX < 0) || (side === 1 && rayDirY > 0)) {
          wallTexX = TEX_MASK - wallTexX;
        }
        wallTexX &= TEX_MASK;
        break;
      }

      // Store fisheye-corrected perpendicular distance in Z-Buffer for Phase 2 sprites/projectiles
      zBuf[x] = perpWallDist;

      // Project solid wall vertical span
      const lineHeight = projPlaneDist / perpWallDist;
      const wallTopExact = horizon - (1.0 - eyeZ) * lineHeight;
      const wallBotExact = horizon + eyeZ * lineHeight;

      const drawStart = wallTopExact < 0 ? 0 : wallTopExact > h ? h : Math.ceil(wallTopExact);
      const drawEnd =
        wallBotExact < -1 ? -1 : wallBotExact >= h ? h - 1 : Math.floor(wallBotExact);

      // Compute panoramic skybox horizontal column for this ray
      let normAngle = Math.atan2(rayDirY, rayDirX) * invTwoPi;
      if (normAngle < 0) normAngle += 1;
      const skyX = ((normAngle * skyW) | 0) & skyMaskX;

      // --- PASS A: CEILING & OPEN SKYBOX (y = 0 .. drawStart - 1) ---
      let pixIdx = x;
      for (let y = 0; y < drawStart; y++) {
        if (y >= horizon) {
          // Above wallTop can only exceed horizon in extreme eyeZ, guard cleanly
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
          // Open Skybox zone!
          let skyY = (skyH - 22 - (horizon - y) * skyVScale) | 0;
          if (skyY < 0) skyY = 0;
          else if (skyY >= skyH) skyY = skyH - 1;
          buf[pixIdx] = skyPixels[skyY * skyW + skyX];
        } else {
          const tx = ((wx * TEX_SIZE) | 0) & TEX_MASK;
          const ty = ((wy * TEX_SIZE) | 0) & TEX_MASK;
          const cTex = texById[ceilId];
          const cFrame = cTex ? cTex.frames[0] : fallbackFrame;

          const flashBoost =
            flash > 0 && dist < 6.0 ? (((1 - dist / 6.0) * flash * 8) | 0) : 0;
          let light = lightGrid[mIdx] - ceilFogTbl[y] - 2 + flashBoost;
          if (light < 0) light = 0;
          else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

          buf[pixIdx] = cFrame.shaded[light][(ty << TEX_SHIFT) + tx];
        }
        pixIdx += w;
      }

      // --- PASS B: SOLID WALL VERTICAL STRIPE (y = drawStart .. drawEnd) ---
      if (drawEnd >= drawStart) {
        const wallFrame = this.resolveFrame(hitWallId, lavaFrameIdx, acidFrameIdx, fallbackFrame);
        const ambient = lightGrid[prevCellIdx];
        const dirPenalty = side === 1 ? 4 : 0; // Directional N/S vs E/W shading
        const fogPenalty = (perpWallDist * FOG_DISTANCE_SCALE) | 0;
        const flashBoost =
          flash > 0 && perpWallDist < 6.5
            ? (((1 - perpWallDist / 6.5) * flash * 9) | 0)
            : 0;

        let wallLight = ambient - dirPenalty - fogPenalty + flashBoost;
        if (wallLight < 0) wallLight = 0;
        else if (wallLight >= LIGHT_LEVELS) wallLight = LIGHT_LEVELS - 1;

        const shadedTex = wallFrame.shaded[wallLight];

        // 16.16 fixed-point vertical texture stepping
        const stepFp = ((TEX_SIZE * 65536) / lineHeight) | 0;
        let texPosFp = ((drawStart - wallTopExact) * stepFp) | 0;

        pixIdx = drawStart * w + x;
        for (let y = drawStart; y <= drawEnd; y++) {
          const texY = (texPosFp >>> 16) & TEX_MASK;
          texPosFp += stepFp;
          buf[pixIdx] = shadedTex[(texY << TEX_SHIFT) + wallTexX];
          pixIdx += w;
        }
      }

      // --- PASS C: TEXTURED & ANIMATED FLOOR (y = drawEnd + 1 .. h - 1) ---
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

        const fFrame = this.resolveFrame(floorId, lavaFrameIdx, acidFrameIdx, fallbackFrame);
        const tx = ((wx * TEX_SIZE) | 0) & TEX_MASK;
        const ty = ((wy * TEX_SIZE) | 0) & TEX_MASK;

        const flashBoost =
          flash > 0 && dist < 6.0 ? (((1 - dist / 6.0) * flash * 8) | 0) : 0;
        let light = lightGrid[mIdx] - floorFogTbl[y] + flashBoost;
        if (light < 0) light = 0;
        else if (light >= LIGHT_LEVELS) light = LIGHT_LEVELS - 1;

        buf[pixIdx] = fFrame.shaded[light][(ty << TEX_SHIFT) + tx];
        pixIdx += w;
      }

      // --- PASS D: TRANSPARENT GRATES (Back-to-Front Alpha-Masked) ---
      for (let t = transCount - 1; t >= 0; t--) {
        const tDist = this.transDist[t];
        if (tDist >= perpWallDist) continue;

        const tLineH = projPlaneDist / tDist;
        const tTopExact = horizon - (1.0 - eyeZ) * tLineH;
        const tBotExact = horizon + eyeZ * tLineH;

        const tStart = tTopExact < 0 ? 0 : tTopExact > h ? h : Math.ceil(tTopExact);
        const tEnd = tBotExact < -1 ? -1 : tBotExact >= h ? h - 1 : Math.floor(tBotExact);
        if (tEnd < tStart) continue;

        const tTex = texById[this.transTexId[t]];
        if (!tTex) continue;
        const shadedTex = tTex.frames[0].shaded[this.transLight[t]];
        const tx = this.transTexX[t];

        const stepFp = ((TEX_SIZE * 65536) / tLineH) | 0;
        let texPosFp = ((tStart - tTopExact) * stepFp) | 0;

        let tPixIdx = tStart * w + x;
        for (let y = tStart; y <= tEnd; y++) {
          const texY = (texPosFp >>> 16) & TEX_MASK;
          texPosFp += stepFp;
          const color = shadedTex[(texY << TEX_SHIFT) + tx];
          if (color !== 0) {
            buf[tPixIdx] = color;
          }
          tPixIdx += w;
        }
      }
    }

    // Flush entire pixel buffer to GPU canvas in a single blit
    this.ctx.putImageData(this.imageData, 0, 0);
  }

  private resolveFrame(
    id: number,
    lavaFrameIdx: number,
    acidFrameIdx: number,
    fallback: TextureFrame
  ): TextureFrame {
    if (id === TextureId.LAVA) {
      return this.textures.byId[TextureId.LAVA]!.frames[lavaFrameIdx];
    }
    if (id === TextureId.ACID) {
      return this.textures.byId[TextureId.ACID]!.frames[acidFrameIdx];
    }
    const tex = this.textures.byId[id];
    return tex ? tex.frames[0] : fallback;
  }
}
