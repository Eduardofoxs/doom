import { World } from '../engine/world';
import { Particle25D, ParticleVisualKind, ProjectileKind, TextureId } from '../types';

const MAX_PARTICLES = 760;

export class ParticleSystem25D {
  readonly pool: Particle25D[] = [];
  private cursor = 0;
  private activeCount = 0;
  private readonly isLE: boolean;

  // Pre-packed 32-bit colors (DOOM 3 / Dead Space grounded dark horror & incandescent palette)
  private readonly colSparkHot: number;
  private readonly colSparkWarm: number;
  private readonly colSparkEmber: number;
  private readonly colBarrelLeak: number;
  private readonly colExpCoreWhite: number;
  private readonly colExpCoreAmber: number;
  private readonly colExpFireOrange: number;
  private readonly colExpEmberRed: number;
  private readonly colPlasma0: number;
  private readonly colPlasma1: number;
  private readonly colPlasmaSpark: number;
  private readonly colBfgCore: number;
  private readonly colBfgEmerald: number;
  private readonly colBfgSpark: number;

  // Deep dark wet arterial/venous blood & gore tones (zero bright neon confetti)
  private readonly colBloodArterial: number;
  private readonly colBloodVenous: number;
  private readonly colBloodCoagulated: number;
  private readonly colBloodMist: number;
  private readonly colBloodIchorViolet: number;
  private readonly colBloodIchorBile: number;
  private readonly colGibMeat0: number;
  private readonly colGibMeat1: number;
  private readonly colGibBone: number;

  // Hostile projectile embers & energy wisps
  private readonly colImp0: number;
  private readonly colImp1: number;
  private readonly colSpec0: number;
  private readonly colSpec1: number;
  private readonly colHell0: number;
  private readonly colHell1: number;

  constructor(isLittleEndian: boolean) {
    this.isLE = isLittleEndian;

    this.colSparkHot = this.pack(255, 240, 170);
    this.colSparkWarm = this.pack(255, 148, 42);
    this.colSparkEmber = this.pack(235, 78, 18);
    this.colBarrelLeak = this.pack(62, 118, 42);

    this.colExpCoreWhite = this.pack(255, 236, 175);
    this.colExpCoreAmber = this.pack(255, 152, 44);
    this.colExpFireOrange = this.pack(232, 84, 20);
    this.colExpEmberRed = this.pack(168, 32, 12);

    this.colPlasma0 = this.pack(58, 208, 255);
    this.colPlasma1 = this.pack(185, 246, 255);
    this.colPlasmaSpark = this.pack(96, 224, 255);

    this.colBfgCore = this.pack(205, 255, 220);
    this.colBfgEmerald = this.pack(42, 225, 88);
    this.colBfgSpark = this.pack(125, 255, 155);

    // Visceral dark arterial blood palette
    this.colBloodArterial = this.pack(104, 7, 10);
    this.colBloodVenous = this.pack(64, 3, 5);
    this.colBloodCoagulated = this.pack(36, 2, 3);
    this.colBloodMist = this.pack(76, 5, 8);
    this.colBloodIchorViolet = this.pack(54, 10, 38);
    this.colBloodIchorBile = this.pack(48, 18, 12);

    this.colGibMeat0 = this.pack(82, 7, 10);
    this.colGibMeat1 = this.pack(46, 3, 5);
    this.colGibBone = this.pack(148, 126, 112);

    this.colImp0 = this.pack(255, 138, 28);
    this.colImp1 = this.pack(255, 218, 120);
    this.colSpec0 = this.pack(152, 58, 240);
    this.colSpec1 = this.pack(88, 212, 248);
    this.colHell0 = this.pack(48, 228, 86);
    this.colHell1 = this.pack(182, 255, 185);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        active: false,
        kind: 'spark',
        x: 0,
        y: 0,
        z: 0.5,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        drag: 0,
        size: 0.03,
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

      if (p.drag && p.drag > 0) {
        const damp = Math.max(0, 1 - p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
        if (p.kind === 'blood_mist' || p.kind === 'fire_core' || p.kind === 'energy') {
          p.vz *= damp;
        }
      }

      p.vz -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      let floorLimit = 0.015;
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
            const bounce = p.kind === 'spark' ? 0.52 : 0.28;
            if (gx !== prevGx) p.vx = -p.vx * bounce;
            if (gy !== prevGy) p.vy = -p.vy * bounce;
            p.x = prevX;
            p.y = prevY;
            gx = prevGx;
            gy = prevGy;
            idx = (gy << mapShift) + gx;
          }
        }

        const fH = floorHGrid[idx];
        floorLimit = fH + 0.015;
        if (ceilGrid[idx] !== TextureId.NONE) {
          ceilLimit = ceilHGrid[idx] - 0.02;
        } else {
          const cH = ceilHGrid[idx];
          ceilLimit = cH > fH + 4.0 ? cH : fH + 4.0;
        }
      }

      // Multi-height floor & indoor ceiling bounce / settle
      if (p.z < floorLimit) {
        p.z = floorLimit;
        if (p.kind === 'blood_drop') {
          // Wet droplets splatter low rather than bouncing like rubber balls
          p.vz = -p.vz * 0.16;
          p.vx *= 0.42;
          p.vy *= 0.42;
        } else if (p.kind === 'spark') {
          p.vz = -p.vz * 0.48;
          p.vx *= 0.76;
          p.vy *= 0.76;
        } else {
          p.vz = -p.vz * 0.34;
          p.vx *= 0.62;
          p.vy *= 0.62;
        }
      } else if (p.z > ceilLimit) {
        p.z = ceilLimit;
        p.vz = -Math.abs(p.vz) * 0.25;
      }
    }

    this.activeCount = remainingActive;
  }

  /** Thin incandescent metallic sparks + small grey dust/gunsmoke puffs on wall/rock/door impacts */
  spawnWallImpact(x: number, y: number, z: number, normX: number, normY: number): void {
    for (let i = 0; i < 8; i++) {
      const spreadX = normX * (1.5 + Math.random() * 2.4) + (Math.random() - 0.5) * 2.8;
      const spreadY = normY * (1.5 + Math.random() * 2.4) + (Math.random() - 0.5) * 2.8;
      this.emit(
        'spark',
        x + normX * 0.035,
        y + normY * 0.035,
        z,
        spreadX,
        spreadY,
        0.7 + Math.random() * 2.1,
        6.4,
        1.2,
        0.02 + Math.random() * 0.015,
        (i & 1) === 0 ? this.colSparkHot : this.colSparkWarm,
        true,
        0.14 + Math.random() * 0.16
      );
    }

    for (let i = 0; i < 4; i++) {
      const shade = 74 + ((Math.random() * 36) | 0);
      this.emit(
        'smoke',
        x + normX * 0.05 + (Math.random() - 0.5) * 0.04,
        y + normY * 0.05 + (Math.random() - 0.5) * 0.04,
        z + (Math.random() - 0.5) * 0.03,
        normX * 0.45 + (Math.random() - 0.5) * 0.55,
        normY * 0.45 + (Math.random() - 0.5) * 0.55,
        0.22 + Math.random() * 0.38,
        -0.38,
        5.4,
        0.048 + Math.random() * 0.032,
        this.pack(shade + 4, shade + 2, shade),
        false,
        0.32 + Math.random() * 0.24
      );
    }
  }

  /** Metallic sparks + pressurized dark toxic leak mist when hitting an intact barrel */
  spawnBarrelHit(x: number, y: number, z: number): void {
    for (let i = 0; i < 7; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 2.8;
      this.emit(
        'spark',
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.8 + Math.random() * 1.8,
        6.2,
        1.1,
        0.022 + Math.random() * 0.012,
        (i & 1) === 0 ? this.colSparkHot : this.colSparkWarm,
        true,
        0.16 + Math.random() * 0.15
      );
    }

    for (let i = 0; i < 3; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 0.9;
      this.emit(
        'smoke',
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.25 + Math.random() * 0.45,
        -0.25,
        5.2,
        0.052 + Math.random() * 0.028,
        this.colBarrelLeak,
        false,
        0.28 + Math.random() * 0.18
      );
    }
  }

  /**
   * Layered 3D Industrial Explosion:
   * 1) Brief incandescent thermal core, 2) Thick dark smoke/ash plume billowing upward, 3) Fast thin sparks.
   */
  spawnBarrelExplosion(x: number, y: number, baseZ = 0): void {
    // 1. Brief warm thermal flash core
    for (let i = 0; i < 11; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 2.4;
      const col =
        i < 3
          ? this.colExpCoreWhite
          : i < 7
            ? this.colExpCoreAmber
            : i < 9
              ? this.colExpFireOrange
              : this.colExpEmberRed;
      this.emit(
        'fire_core',
        x + (Math.random() - 0.5) * 0.22,
        y + (Math.random() - 0.5) * 0.22,
        baseZ + 0.24 + Math.random() * 0.34,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.5 + Math.random() * 1.6,
        -0.4,
        6.5,
        0.13 + Math.random() * 0.11,
        col,
        true,
        0.15 + Math.random() * 0.15
      );
    }

    // 2. Layered dark smoke & soot/ash expanding upward
    for (let i = 0; i < 22; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.45 + Math.random() * 2.1;
      const s = 24 + ((Math.random() * 28) | 0);
      this.emit(
        'smoke',
        x + (Math.random() - 0.5) * 0.32,
        y + (Math.random() - 0.5) * 0.32,
        baseZ + 0.22 + Math.random() * 0.42,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.65 + Math.random() * 1.55,
        -0.78,
        3.4,
        0.12 + Math.random() * 0.11,
        this.pack(s + 6, s + 2, s),
        false,
        0.62 + Math.random() * 0.52
      );
    }

    // 3. Fast razor-thin incandescent shrapnel sparks
    for (let i = 0; i < 24; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.6 + Math.random() * 5.6;
      this.emit(
        'spark',
        x + (Math.random() - 0.5) * 0.18,
        y + (Math.random() - 0.5) * 0.18,
        baseZ + 0.28 + Math.random() * 0.3,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1.4 + Math.random() * 3.6,
        6.6,
        1.1,
        0.026 + Math.random() * 0.018,
        i % 3 === 0 ? this.colSparkHot : i % 3 === 1 ? this.colSparkWarm : this.colSparkEmber,
        true,
        0.24 + Math.random() * 0.28
      );
    }
  }

  /** Soft luminous cyan ion wake behind flying 3D Plasma bolts */
  spawnPlasmaTrail(x: number, y: number, z: number): void {
    this.emit(
      'energy',
      x + (Math.random() - 0.5) * 0.04,
      y + (Math.random() - 0.5) * 0.04,
      z + (Math.random() - 0.5) * 0.04,
      (Math.random() - 0.5) * 0.32,
      (Math.random() - 0.5) * 0.32,
      (Math.random() - 0.5) * 0.32,
      0,
      5.0,
      0.036,
      Math.random() > 0.35 ? this.colPlasma0 : this.colPlasma1,
      true,
      0.13
    );
  }

  spawnPlasmaImpact(x: number, y: number, z: number): void {
    // Brief ion flash core
    for (let i = 0; i < 3; i++) {
      this.emit(
        'fire_core',
        x,
        y,
        z,
        (Math.random() - 0.5) * 0.7,
        (Math.random() - 0.5) * 0.7,
        (Math.random() - 0.5) * 0.7,
        0,
        6.5,
        0.075 + Math.random() * 0.04,
        i === 0 ? this.colPlasma1 : this.colPlasma0,
        true,
        0.13 + Math.random() * 0.07
      );
    }

    // Thin electric arc sparks
    for (let i = 0; i < 12; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 3.6;
      this.emit(
        'spark',
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (Math.random() - 0.32) * 2.8,
        3.4,
        1.8,
        0.024 + Math.random() * 0.014,
        (i & 1) === 0 ? this.colPlasma1 : this.colPlasmaSpark,
        true,
        0.16 + Math.random() * 0.14
      );
    }

    // Subtle scorched grey smoke wisp
    for (let i = 0; i < 3; i++) {
      const s = 46 + ((Math.random() * 24) | 0);
      this.emit(
        'smoke',
        x,
        y,
        z,
        (Math.random() - 0.5) * 0.65,
        (Math.random() - 0.5) * 0.65,
        0.25 + Math.random() * 0.45,
        -0.45,
        4.8,
        0.055 + Math.random() * 0.03,
        this.pack(s, s + 4, s + 8),
        false,
        0.3 + Math.random() * 0.2
      );
    }
  }

  spawnBfgTrail(x: number, y: number, z: number): void {
    this.emit(
      'energy',
      x + (Math.random() - 0.5) * 0.14,
      y + (Math.random() - 0.5) * 0.14,
      z + (Math.random() - 0.5) * 0.12,
      (Math.random() - 0.5) * 0.75,
      (Math.random() - 0.5) * 0.75,
      (Math.random() - 0.5) * 0.65,
      0,
      4.2,
      0.062,
      Math.random() > 0.35 ? this.colBfgEmerald : this.colBfgCore,
      true,
      0.2
    );
  }

  /** Resets all active particles on instant mission retry */
  clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool[i].active = false;
    }
    this.cursor = 0;
    this.activeCount = 0;
  }

  /**
   * Dark wet arterial blood droplets + brief micro-aerosol crimson mist (credible scale, zero giant confetti).
   */
  spawnBloodSplatter(
    x: number,
    y: number,
    z: number,
    colorKind: 'red' | 'violet' | 'green',
    count = 14
  ): void {
    const dropCount = Math.min(36, Math.round(count * 1.15));
    for (let i = 0; i < dropCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.65 + Math.random() * 2.85;
      const tone = i % 3;

      let col: number;
      if (tone === 0) {
        col = this.colBloodArterial;
      } else if (tone === 1) {
        col =
          colorKind === 'violet'
            ? this.colBloodIchorViolet
            : colorKind === 'green'
              ? this.colBloodIchorBile
              : this.colBloodVenous;
      } else {
        col = this.colBloodCoagulated;
      }

      this.emit(
        'blood_drop',
        x + (Math.random() - 0.5) * 0.12,
        y + (Math.random() - 0.5) * 0.12,
        z + (Math.random() - 0.5) * 0.11,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.35 + Math.random() * 1.75,
        6.8,
        0.8,
        0.016 + Math.random() * 0.017,
        col,
        false,
        0.28 + Math.random() * 0.34
      );
    }

    // Brief fine arterial blood micro-aerosol cloud
    const mistCount = Math.max(2, Math.min(6, Math.round(count * 0.25)));
    for (let m = 0; m < mistCount; m++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.35 + Math.random() * 1.1;
      this.emit(
        'blood_mist',
        x + (Math.random() - 0.5) * 0.08,
        y + (Math.random() - 0.5) * 0.08,
        z + (Math.random() - 0.5) * 0.08,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.15 + Math.random() * 0.55,
        0.65,
        8.2,
        0.048 + Math.random() * 0.032,
        m & 1 ? this.colBloodMist : this.colBloodVenous,
        false,
        0.16 + Math.random() * 0.12
      );
    }
  }

  /** Heavy 3D tumbling dark flesh chunks & bone shards when an enemy is gibbed */
  spawnGoreGibs(
    x: number,
    y: number,
    z: number,
    colorKind: 'red' | 'violet' | 'green',
    chunkCount = 18
  ): void {
    this.spawnBloodSplatter(x, y, z, colorKind, 24);

    for (let i = 0; i < chunkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.3 + Math.random() * 3.8;
      const isBone = i % 5 === 0;
      const col = isBone
        ? this.colGibBone
        : i & 1
          ? this.colGibMeat0
          : this.colGibMeat1;

      this.emit(
        'gib_chunk',
        x + (Math.random() - 0.5) * 0.18,
        y + (Math.random() - 0.5) * 0.18,
        z + (Math.random() - 0.5) * 0.15,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1.35 + Math.random() * 2.8,
        7.0,
        0.4,
        isBone ? 0.028 : 0.036 + Math.random() * 0.022,
        col,
        false,
        0.72 + Math.random() * 0.52
      );
    }
  }

  /** Soft ember/energy trail behind flying 3D hostile projectiles */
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
      'energy',
      x + (Math.random() - 0.5) * 0.05,
      y + (Math.random() - 0.5) * 0.05,
      z + (Math.random() - 0.5) * 0.05,
      (Math.random() - 0.5) * 0.42,
      (Math.random() - 0.5) * 0.42,
      0.12 + Math.random() * 0.3,
      0,
      4.5,
      0.038,
      col,
      true,
      0.15
    );

    if (kind === 'imp_fireball' && Math.random() < 0.45) {
      const s = 34 + ((Math.random() * 20) | 0);
      this.emit(
        'smoke',
        x,
        y,
        z,
        (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 0.3,
        0.22 + Math.random() * 0.3,
        -0.4,
        4.2,
        0.046,
        this.pack(s + 8, s + 2, s),
        false,
        0.28
      );
    }
  }

  spawnEnemyProjImpact(x: number, y: number, z: number, kind: ProjectileKind): void {
    const coreCol =
      kind === 'imp_fireball'
        ? this.colImp1
        : kind === 'spectre_orb'
          ? this.colSpec1
          : this.colHell1;
    const sparkCol =
      kind === 'imp_fireball'
        ? this.colImp0
        : kind === 'spectre_orb'
          ? this.colSpec0
          : this.colHell0;

    for (let i = 0; i < 4; i++) {
      this.emit(
        'fire_core',
        x,
        y,
        z,
        (Math.random() - 0.5) * 0.9,
        (Math.random() - 0.5) * 0.9,
        (Math.random() - 0.5) * 0.8,
        0,
        6.0,
        0.08 + Math.random() * 0.045,
        i === 0 ? coreCol : sparkCol,
        true,
        0.14 + Math.random() * 0.09
      );
    }

    for (let i = 0; i < 12; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.4;
      this.emit(
        'spark',
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (Math.random() - 0.25) * 2.5,
        4.2,
        1.5,
        0.024 + Math.random() * 0.014,
        i & 1 ? coreCol : sparkCol,
        true,
        0.18 + Math.random() * 0.16
      );
    }

    for (let i = 0; i < 5; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.35 + Math.random() * 0.95;
      const s = 32 + ((Math.random() * 24) | 0);
      this.emit(
        'smoke',
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.3 + Math.random() * 0.65,
        -0.55,
        4.0,
        0.068 + Math.random() * 0.04,
        this.pack(s + 6, s + 2, s + 2),
        false,
        0.38 + Math.random() * 0.25
      );
    }
  }

  /** Concentrated BFG-X detonation: brief emerald-white core, rising dark ash smoke, fast thin plasma sparks */
  spawnBfgNova(x: number, y: number, z: number): void {
    // 1. Brief singularity core burst (soft radial glow, zero giant blocks)
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 2.6;
      this.emit(
        'fire_core',
        x + (Math.random() - 0.5) * 0.2,
        y + (Math.random() - 0.5) * 0.2,
        z + (Math.random() - 0.5) * 0.16,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (Math.random() - 0.35) * 1.8,
        0,
        5.8,
        0.14 + Math.random() * 0.1,
        i < 4 ? this.colBfgCore : this.colBfgEmerald,
        true,
        0.16 + Math.random() * 0.15
      );
    }

    // 2. Scorched dark ionized ash & smoke expanding upward
    for (let i = 0; i < 18; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.7 + Math.random() * 2.4;
      const s = 26 + ((Math.random() * 24) | 0);
      this.emit(
        'smoke',
        x + (Math.random() - 0.5) * 0.28,
        y + (Math.random() - 0.5) * 0.28,
        z + (Math.random() - 0.5) * 0.2,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.6 + Math.random() * 1.5,
        -0.75,
        3.2,
        0.13 + Math.random() * 0.1,
        this.pack(s, s + 8, s + 3),
        false,
        0.58 + Math.random() * 0.45
      );
    }

    // 3. Fast thin shockwave needle sparks
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
      const spd = 3.2 + Math.random() * 6.8;
      this.emit(
        'spark',
        x,
        y,
        z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (Math.random() - 0.42) * 3.6,
        2.2,
        1.4,
        0.028 + Math.random() * 0.018,
        i % 3 === 0 ? this.colBfgCore : this.colBfgSpark,
        true,
        0.25 + Math.random() * 0.26
      );
    }
  }

  /** Rising crimson-amber sparks & dark volcanic smoke wisps emerging from telegraphing cracks or magma fissures */
  spawnArenaCrackSparks(x: number, y: number, baseZ: number, intense = false): void {
    const sparkN = intense ? 5 : 2;
    for (let i = 0; i < sparkN; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.35 + Math.random() * (intense ? 1.8 : 0.9);
      this.emit(
        'spark',
        x + (Math.random() - 0.5) * 0.72,
        y + (Math.random() - 0.5) * 0.72,
        baseZ + 0.04,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1.1 + Math.random() * (intense ? 2.6 : 1.6),
        4.2,
        1.3,
        0.022 + Math.random() * 0.014,
        (i & 1) === 0 ? this.colSparkWarm : this.colSparkEmber,
        true,
        0.18 + Math.random() * 0.18
      );
    }

    if (Math.random() < (intense ? 0.75 : 0.4)) {
      const s = 26 + ((Math.random() * 20) | 0);
      this.emit(
        'smoke',
        x + (Math.random() - 0.5) * 0.55,
        y + (Math.random() - 0.5) * 0.55,
        baseZ + 0.06,
        (Math.random() - 0.5) * 0.45,
        (Math.random() - 0.5) * 0.45,
        0.55 + Math.random() * 0.85,
        -0.5,
        3.5,
        0.085 + Math.random() * 0.055,
        this.pack(s + 14, s + 2, s),
        false,
        0.48 + Math.random() * 0.34
      );
    }
  }

  /** Tumbling 3D obsidian/basalt rock debris, crimson sparks & volcanic smoke when floor slabs or monoliths shatter */
  spawnObsidianShatter(x: number, y: number, baseZ: number, isMonolithBlast: boolean): void {
    const colObsidianDark = this.pack(34, 30, 42);
    const colObsidianSlate = this.pack(56, 50, 64);
    const colMagmaVein = this.pack(212, 42, 22);

    const chunkCount = isMonolithBlast ? 20 : 11;
    for (let i = 0; i < chunkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (isMonolithBlast ? 2.1 : 1.1) + Math.random() * (isMonolithBlast ? 4.4 : 2.5);
      const col =
        i % 4 === 0 ? colMagmaVein : (i & 1) === 0 ? colObsidianDark : colObsidianSlate;
      this.emit(
        'gib_chunk',
        x + (Math.random() - 0.5) * 0.45,
        y + (Math.random() - 0.5) * 0.45,
        baseZ + Math.random() * (isMonolithBlast ? 0.85 : 0.18),
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1.5 + Math.random() * (isMonolithBlast ? 3.4 : 2.2),
        7.6,
        0.35,
        0.038 + Math.random() * 0.028,
        col,
        i % 4 === 0,
        0.65 + Math.random() * 0.5
      );
    }

    const coreCount = isMonolithBlast ? 8 : 4;
    for (let i = 0; i < coreCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 1.8;
      this.emit(
        'fire_core',
        x + (Math.random() - 0.5) * 0.35,
        y + (Math.random() - 0.5) * 0.35,
        baseZ + Math.random() * (isMonolithBlast ? 0.6 : 0.15),
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.4 + Math.random() * 1.4,
        -0.3,
        6.0,
        0.11 + Math.random() * 0.09,
        (i & 1) === 0 ? this.colExpFireOrange : this.colExpEmberRed,
        true,
        0.16 + Math.random() * 0.14
      );
    }

    const sparkCount = isMonolithBlast ? 24 : 14;
    for (let i = 0; i < sparkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * (isMonolithBlast ? 5.4 : 3.6);
      this.emit(
        'spark',
        x + (Math.random() - 0.5) * 0.35,
        y + (Math.random() - 0.5) * 0.35,
        baseZ + 0.1 + Math.random() * (isMonolithBlast ? 0.6 : 0.15),
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1.2 + Math.random() * 3.0,
        6.2,
        1.15,
        0.024 + Math.random() * 0.016,
        i % 3 === 0 ? this.colSparkHot : this.colSparkEmber,
        true,
        0.22 + Math.random() * 0.24
      );
    }

    const smokeCount = isMonolithBlast ? 12 : 7;
    for (let i = 0; i < smokeCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.4 + Math.random() * 1.6;
      const s = 22 + ((Math.random() * 22) | 0);
      this.emit(
        'smoke',
        x + (Math.random() - 0.5) * 0.45,
        y + (Math.random() - 0.5) * 0.45,
        baseZ + 0.1 + Math.random() * (isMonolithBlast ? 0.55 : 0.15),
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.6 + Math.random() * 1.3,
        -0.7,
        3.4,
        0.11 + Math.random() * 0.09,
        this.pack(s + 10, s + 2, s + 2),
        false,
        0.55 + Math.random() * 0.45
      );
    }
  }

  private emit(
    kind: ParticleVisualKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    gravity: number,
    drag: number,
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
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.gravity = gravity;
    p.drag = drag;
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
