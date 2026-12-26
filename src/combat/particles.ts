import { World } from '../engine/world';
import { Particle25D, ProjectileKind, TextureId } from '../types';

const MAX_PARTICLES = 760;

export class ParticleSystem25D {
  readonly pool: Particle25D[] = [];
  private cursor = 0;
  private activeCount = 0;
  private readonly isLE: boolean;

  // Pre-packed 32-bit colors to avoid repeated per-particle bit-packing during heavy combat
  private readonly colSparkHot: number;
  private readonly colSparkWarm: number;
  private readonly colAcidBright: number;
  private readonly colAcidGold: number;
  private readonly colExpCore: number;
  private readonly colExpOrange: number;
  private readonly colExpCrimson: number;
  private readonly colExpAcid: number;
  private readonly colPlasma0: number;
  private readonly colPlasma1: number;
  private readonly colPlasmaImp1: number;
  private readonly colBfg0: number;
  private readonly colBfg1: number;
  private readonly colBfgNova0: number;
  private readonly colBfgNova1: number;
  private readonly colBloodRed0: number;
  private readonly colBloodRed1: number;
  private readonly colBloodRed2: number;
  private readonly colBloodViolet0: number;
  private readonly colBloodViolet1: number;
  private readonly colBloodViolet2: number;
  private readonly colBloodGreen0: number;
  private readonly colBloodGreen1: number;
  private readonly colBloodGreen2: number;
  private readonly colGibBone: number;
  private readonly colGibViolet0: number;
  private readonly colGibViolet1: number;
  private readonly colGibGreen0: number;
  private readonly colGibGreen1: number;
  private readonly colGibRed0: number;
  private readonly colGibRed1: number;
  private readonly colImp0: number;
  private readonly colImp1: number;
  private readonly colImpImpact: number;
  private readonly colSpec0: number;
  private readonly colSpec1: number;
  private readonly colSpecImpact: number;
  private readonly colHell0: number;
  private readonly colHell1: number;
  private readonly colHellImpact: number;

  constructor(isLittleEndian: boolean) {
    this.isLE = isLittleEndian;

    this.colSparkHot = this.pack(255, 235, 130);
    this.colSparkWarm = this.pack(255, 140, 35);
    this.colAcidBright = this.pack(105, 255, 65);
    this.colAcidGold = this.pack(255, 210, 90);
    this.colExpCore = this.pack(255, 250, 175);
    this.colExpOrange = this.pack(255, 145, 30);
    this.colExpCrimson = this.pack(235, 60, 22);
    this.colExpAcid = this.pack(125, 255, 70);
    this.colPlasma0 = this.pack(75, 225, 255);
    this.colPlasma1 = this.pack(200, 250, 255);
    this.colPlasmaImp1 = this.pack(45, 175, 255);
    this.colBfg0 = this.pack(90, 255, 120);
    this.colBfg1 = this.pack(220, 255, 225);
    this.colBfgNova0 = this.pack(230, 255, 235);
    this.colBfgNova1 = this.pack(65, 255, 105);
    this.colBloodRed0 = this.pack(205, 16, 20);
    this.colBloodRed1 = this.pack(132, 7, 11);
    this.colBloodRed2 = this.pack(74, 3, 6);
    this.colBloodViolet0 = this.pack(145, 70, 245);
    this.colBloodViolet1 = this.pack(85, 24, 175);
    this.colBloodViolet2 = this.pack(48, 10, 96);
    this.colBloodGreen0 = this.pack(78, 235, 96);
    this.colBloodGreen1 = this.pack(34, 148, 48);
    this.colBloodGreen2 = this.pack(18, 82, 26);
    this.colGibBone = this.pack(212, 192, 172);
    this.colGibViolet0 = this.pack(112, 22, 155);
    this.colGibViolet1 = this.pack(68, 10, 96);
    this.colGibGreen0 = this.pack(44, 138, 42);
    this.colGibGreen1 = this.pack(96, 26, 28);
    this.colGibRed0 = this.pack(158, 14, 18);
    this.colGibRed1 = this.pack(92, 6, 9);
    this.colImp0 = this.pack(255, 145, 28);
    this.colImp1 = this.pack(255, 230, 120);
    this.colImpImpact = this.pack(255, 130, 25);
    this.colSpec0 = this.pack(185, 65, 255);
    this.colSpec1 = this.pack(95, 235, 255);
    this.colSpecImpact = this.pack(175, 75, 255);
    this.colHell0 = this.pack(55, 245, 95);
    this.colHell1 = this.pack(200, 255, 195);
    this.colHellImpact = this.pack(65, 255, 100);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0.5,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        size: 0.05,
        color: 0xffffffff,
        fullBright: true,
        life: 0,
        maxLife: 1
      });
    }
  }

  getActiveCount(): number {
    return this.activeCount;
  }

  update(dt: number, world?: World): void {
    if (this.activeCount <= 0) return;

    const map = world?.map;
    const mapMaxX = map ? map.width - 1 : 0;
    const mapMaxY = map ? map.height - 1 : 0;
    const mapShift = map ? map.widthShift : 0;
    const floorHGrid = map?.floorHeightGrid;
    const ceilHGrid = map?.ceilHeightGrid;
    const ceilGrid = map?.ceilGrid;
    const wallGrid = map?.wallGrid;

    let remainingActive = 0;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }

      remainingActive++;

      const prevX = p.x;
      const prevY = p.y;
      const prevZ = p.z;

      p.vz -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      let floorLimit = 0.02;
      let ceilLimit = 2.6;
      if (map && floorHGrid && ceilHGrid && ceilGrid && wallGrid) {
        let gx = p.x | 0;
        if (gx < 0) gx = 0;
        else if (gx > mapMaxX) gx = mapMaxX;

        let gy = p.y | 0;
        if (gy < 0) gy = 0;
        else if (gy > mapMaxY) gy = mapMaxY;

        let idx = (gy << mapShift) + gx;

        let prevGx = prevX | 0;
        if (prevGx < 0) prevGx = 0;
        else if (prevGx > mapMaxX) prevGx = mapMaxX;

        let prevGy = prevY | 0;
        if (prevGy < 0) prevGy = 0;
        else if (prevGy > mapMaxY) prevGy = mapMaxY;

        if (gx !== prevGx || gy !== prevGy) {
          const hitWall = world
            ? world.isWallOrClosedDoor(gx, gy)
            : wallGrid[idx] !== TextureId.NONE;
          const hitStepRiser = floorHGrid[idx] > prevZ + 0.04;
          const hitCeilLintel =
            ceilGrid[idx] !== TextureId.NONE && ceilHGrid[idx] < prevZ - 0.04;
          if (hitWall || hitStepRiser || hitCeilLintel) {
            if (gx !== prevGx) p.vx = -p.vx * 0.42;
            if (gy !== prevGy) p.vy = -p.vy * 0.42;
            p.x = prevX;
            p.y = prevY;
            gx = prevGx;
            gy = prevGy;
            idx = (gy << mapShift) + gx;
          }
        }

        const fH = floorHGrid[idx];
        floorLimit = fH + 0.02;
        if (ceilGrid[idx] !== TextureId.NONE) {
          ceilLimit = ceilHGrid[idx] - 0.02;
        } else {
          const cH = ceilHGrid[idx];
          ceilLimit = cH > fH + 4.0 ? cH : fH + 4.0;
        }
      }

      // Multi-height floor & indoor ceiling bounce for blood droplets, gibs & sparks
      if (p.z < floorLimit) {
        p.z = floorLimit;
        p.vz = -p.vz * 0.42;
        p.vx *= 0.7;
        p.vy *= 0.7;
      } else if (p.z > ceilLimit) {
        p.z = ceilLimit;
        p.vz = -Math.abs(p.vz) * 0.3;
      }
    }

    this.activeCount = remainingActive;
  }

  /** Metallic sparks + gunsmoke puff when hitscan impacts walls or blast doors */
  spawnWallImpact(x: number, y: number, z: number, normX: number, normY: number): void {
    for (let i = 0; i < 7; i++) {
      const spreadX = normX * (1.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 2.4;
      const spreadY = normY * (1.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 2.4;
      this.emit(
        x + normX * 0.04,
        y + normY * 0.04,
        z,
        spreadX,
        spreadY,
        0.8 + Math.random() * 1.8,
        5.5,
        0.028 + Math.random() * 0.02,
        (i & 1) === 0 ? this.colSparkHot : this.colSparkWarm,
        true,
        0.18 + Math.random() * 0.18
      );
    }

    for (let i = 0; i < 3; i++) {
      const shade = 115 + ((Math.random() * 45) | 0);
      this.emit(
        x + normX * 0.06,
        y + normY * 0.06,
        z,
        normX * 0.35 + (Math.random() - 0.5) * 0.5,
        normY * 0.35 + (Math.random() - 0.5) * 0.5,
        0.35 + Math.random() * 0.45,
        -0.3,
        0.065 + Math.random() * 0.04,
        this.pack(shade, shade, shade + 6),
        false,
        0.32 + Math.random() * 0.22
      );
    }
  }

  /** Toxic green splatter + metal sparks when hitting an explosive barrel */
  spawnBarrelHit(x: number, y: number, z: number): void {
    for (let i = 0; i < 9; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.4;
      const isAcid = i < 6;
      this.emit(
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.6 + Math.random() * 1.6,
        4.8,
        isAcid ? 0.045 : 0.03,
        isAcid ? this.colAcidBright : this.colAcidGold,
        true,
        0.24 + Math.random() * 0.2
      );
    }
  }

  /** Massive fireball + flying embers + toxic droplets + dark smoke on barrel detonation */
  spawnBarrelExplosion(x: number, y: number, baseZ = 0): void {
    for (let i = 0; i < 34; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 5.2;
      const roll = i & 3;
      const col =
        roll === 0
          ? this.colExpCore
          : roll === 1
            ? this.colExpOrange
            : roll === 2
              ? this.colExpCrimson
              : this.colExpAcid;
      this.emit(
        x + (Math.random() - 0.5) * 0.25,
        y + (Math.random() - 0.5) * 0.25,
        baseZ + 0.25 + Math.random() * 0.35,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1.2 + Math.random() * 3.2,
        5.2,
        0.055 + Math.random() * 0.055,
        col,
        true,
        0.35 + Math.random() * 0.45
      );
    }

    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.4 + Math.random() * 1.6;
      const s = 44 + ((Math.random() * 36) | 0);
      this.emit(
        x + (Math.random() - 0.5) * 0.3,
        y + (Math.random() - 0.5) * 0.3,
        baseZ + 0.35 + Math.random() * 0.3,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.6 + Math.random() * 1.1,
        -0.4,
        0.11 + Math.random() * 0.07,
        this.pack(s + 8, s, s),
        false,
        0.55 + Math.random() * 0.45
      );
    }
  }

  /** Luminous cyan ion trail behind flying Plasma bolts */
  spawnPlasmaTrail(x: number, y: number, z: number): void {
    this.emit(
      x + (Math.random() - 0.5) * 0.06,
      y + (Math.random() - 0.5) * 0.06,
      z + (Math.random() - 0.5) * 0.05,
      (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 0.4,
      0,
      0.048,
      Math.random() > 0.4 ? this.colPlasma0 : this.colPlasma1,
      true,
      0.16
    );
  }

  spawnPlasmaImpact(x: number, y: number, z: number): void {
    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 3.2;
      this.emit(
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (Math.random() - 0.35) * 2.4,
        2.0,
        0.048 + Math.random() * 0.03,
        (i & 1) === 0 ? this.colPlasma1 : this.colPlasmaImp1,
        true,
        0.22 + Math.random() * 0.16
      );
    }
  }

  spawnBfgTrail(x: number, y: number, z: number): void {
    for (let i = 0; i < 2; i++) {
      this.emit(
        x + (Math.random() - 0.5) * 0.22,
        y + (Math.random() - 0.5) * 0.22,
        z + (Math.random() - 0.5) * 0.18,
        (Math.random() - 0.5) * 0.9,
        (Math.random() - 0.5) * 0.9,
        (Math.random() - 0.5) * 0.8,
        0,
        0.075,
        i === 0 ? this.colBfg0 : this.colBfg1,
        true,
        0.24
      );
    }
  }

  /** Resets all active particles on instant mission retry */
  clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool[i].active = false;
    }
    this.cursor = 0;
    this.activeCount = 0;
  }

  /** Visceral multi-tone arterial & coagulated blood burst when weapons strike an enemy */
  spawnBloodSplatter(
    x: number,
    y: number,
    z: number,
    colorKind: 'red' | 'violet' | 'green',
    count = 14
  ): void {
    const actualCount = Math.round(count * 1.45);
    for (let i = 0; i < actualCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.7 + Math.random() * 3.3;
      const tone = i % 3;

      let col: number;
      let fullBright = false;
      if (colorKind === 'red') {
        col =
          tone === 0
            ? this.colBloodRed0
            : tone === 1
              ? this.colBloodRed1
              : this.colBloodRed2;
      } else if (colorKind === 'violet') {
        col =
          tone === 0
            ? this.colBloodViolet0
            : tone === 1
              ? this.colBloodViolet1
              : this.colBloodViolet2;
        fullBright = tone === 0;
      } else {
        col =
          tone === 0
            ? this.colBloodGreen0
            : tone === 1
              ? this.colBloodGreen1
              : this.colBloodGreen2;
        fullBright = tone === 0;
      }

      this.emit(
        x + (Math.random() - 0.5) * 0.16,
        y + (Math.random() - 0.5) * 0.16,
        z + (Math.random() - 0.5) * 0.14,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.45 + Math.random() * 2.1,
        5.8,
        0.044 + Math.random() * 0.042,
        col,
        fullBright,
        0.3 + Math.random() * 0.36
      );
    }
  }

  /** Heavy organic flesh chunks & bone shards when an enemy is gibbed by shotgun, chainsaw, barrel or BFG */
  spawnGoreGibs(
    x: number,
    y: number,
    z: number,
    colorKind: 'red' | 'violet' | 'green',
    chunkCount = 18
  ): void {
    this.spawnBloodSplatter(x, y, z, colorKind, 28);

    for (let i = 0; i < chunkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 4.4;
      const isBone = i % 5 === 0;

      let col: number;
      if (isBone) {
        col = this.colGibBone;
      } else if (colorKind === 'violet') {
        col = i & 1 ? this.colGibViolet0 : this.colGibViolet1;
      } else if (colorKind === 'green') {
        col = i & 1 ? this.colGibGreen0 : this.colGibGreen1;
      } else {
        col = i & 1 ? this.colGibRed0 : this.colGibRed1;
      }

      this.emit(
        x + (Math.random() - 0.5) * 0.22,
        y + (Math.random() - 0.5) * 0.22,
        z + (Math.random() - 0.5) * 0.18,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1.4 + Math.random() * 3.1,
        6.4,
        isBone ? 0.068 : 0.085 + Math.random() * 0.048,
        col,
        false,
        0.75 + Math.random() * 0.55
      );
    }
  }

  /** Trail & impact particles for Enemy 2.5D Projectiles (Imp Fireball, Spectre Orb, Hell Bolt) */
  spawnEnemyProjTrail(x: number, y: number, z: number, kind: ProjectileKind): void {
    let col: number;
    if (kind === 'imp_fireball') {
      col = Math.random() > 0.4 ? this.colImp0 : this.colImp1;
    } else if (kind === 'spectre_orb') {
      col = Math.random() > 0.4 ? this.colSpec0 : this.colSpec1;
    } else {
      col = Math.random() > 0.4 ? this.colHell0 : this.colHell1;
    }

    this.emit(
      x + (Math.random() - 0.5) * 0.08,
      y + (Math.random() - 0.5) * 0.08,
      z + (Math.random() - 0.5) * 0.06,
      (Math.random() - 0.5) * 0.5,
      (Math.random() - 0.5) * 0.5,
      0.15 + Math.random() * 0.35,
      0,
      0.048,
      col,
      true,
      0.17
    );
  }

  spawnEnemyProjImpact(x: number, y: number, z: number, kind: ProjectileKind): void {
    const col =
      kind === 'imp_fireball'
        ? this.colImpImpact
        : kind === 'spectre_orb'
          ? this.colSpecImpact
          : this.colHellImpact;
    for (let i = 0; i < 12; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.8;
      this.emit(
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (Math.random() - 0.3) * 2.2,
        2.6,
        0.052,
        col,
        true,
        0.24 + Math.random() * 0.16
      );
    }
  }

  /** Devastating emerald plasma shockwave ring on BFG-X detonation */
  spawnBfgNova(x: number, y: number, z: number): void {
    for (let i = 0; i < 56; i++) {
      const ang = (i / 56) * Math.PI * 2 + (Math.random() - 0.5) * 0.1;
      const spd = 2.5 + Math.random() * 6.5;
      this.emit(
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (Math.random() - 0.45) * 3.4,
        1.2,
        0.08 + Math.random() * 0.06,
        i % 3 === 0 ? this.colBfgNova0 : this.colBfgNova1,
        true,
        0.42 + Math.random() * 0.35
      );
    }
  }

  private emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    gravity: number,
    size: number,
    color: number,
    fullBright: boolean,
    life: number
  ): void {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;

    if (!p.active) {
      this.activeCount++;
    }
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.gravity = gravity;
    p.size = size;
    p.color = color;
    p.fullBright = fullBright;
    p.life = life;
    p.maxLife = life;
  }

  private pack(r: number, g: number, b: number): number {
    return this.isLE
      ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
  }
}
