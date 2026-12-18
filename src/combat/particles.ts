import { Particle25D } from '../types';

const MAX_PARTICLES = 420;

export class ParticleSystem25D {
  readonly pool: Particle25D[] = [];
  private cursor = 0;
  private readonly isLE: boolean;

  constructor(isLittleEndian: boolean) {
    this.isLE = isLittleEndian;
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

  update(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }

      p.vz -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Floor bounce for metallic sparks & droplets
      if (p.z < 0.02) {
        p.z = 0.02;
        p.vz = -p.vz * 0.42;
        p.vx *= 0.7;
        p.vy *= 0.7;
      } else if (p.z > 0.98) {
        p.z = 0.98;
        p.vz = -Math.abs(p.vz) * 0.3;
      }
    }
  }

  /** Metallic sparks + gunsmoke puff when hitscan impacts walls or blast doors */
  spawnWallImpact(x: number, y: number, z: number, normX: number, normY: number): void {
    // Hot yellow-orange ricochet sparks
    for (let i = 0; i < 7; i++) {
      const spreadX = normX * (1.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 2.4;
      const spreadY = normY * (1.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 2.4;
      const hot = i % 2 === 0;
      this.emit(
        x + normX * 0.04,
        y + normY * 0.04,
        z,
        spreadX,
        spreadY,
        0.8 + Math.random() * 1.8,
        5.5,
        0.028 + Math.random() * 0.02,
        hot ? this.pack(255, 235, 130) : this.pack(255, 140, 35),
        true,
        0.18 + Math.random() * 0.18
      );
    }

    // Rising gunsmoke puffs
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
        isAcid ? this.pack(105, 255, 65) : this.pack(255, 210, 90),
        true,
        0.24 + Math.random() * 0.2
      );
    }
  }

  /** Massive fireball + flying embers + toxic droplets + dark smoke on barrel detonation */
  spawnBarrelExplosion(x: number, y: number): void {
    // 1. Blazing fireball embers & shrapnel
    for (let i = 0; i < 34; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 5.2;
      const roll = i % 4;
      const col =
        roll === 0
          ? this.pack(255, 250, 175)
          : roll === 1
            ? this.pack(255, 145, 30)
            : roll === 2
              ? this.pack(235, 60, 22)
              : this.pack(125, 255, 70);
      this.emit(
        x + (Math.random() - 0.5) * 0.25,
        y + (Math.random() - 0.5) * 0.25,
        0.25 + Math.random() * 0.35,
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

    // 2. Billowing dark smoke cloud
    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.4 + Math.random() * 1.6;
      const s = 44 + ((Math.random() * 36) | 0);
      this.emit(
        x + (Math.random() - 0.5) * 0.3,
        y + (Math.random() - 0.5) * 0.3,
        0.35 + Math.random() * 0.3,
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
      Math.random() > 0.4 ? this.pack(75, 225, 255) : this.pack(200, 250, 255),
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
        i % 2 === 0 ? this.pack(195, 250, 255) : this.pack(45, 175, 255),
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
        i === 0 ? this.pack(90, 255, 120) : this.pack(220, 255, 225),
        true,
        0.24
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
        i % 3 === 0 ? this.pack(230, 255, 235) : this.pack(65, 255, 105),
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
