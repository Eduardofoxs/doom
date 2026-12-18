import { InputSnapshot, PlayerState, WeaponId } from '../types';
import { World } from './world';

const WALK_SPEED = 3.85;
const SPRINT_SPEED = 6.15;
const ACCELERATION = 22.0;
const FRICTION = 13.5;
const PLAYER_RADIUS = 0.27;
const BASE_EYE_Z = 0.5;

// Cardinal offsets first, then diagonal offsets to eliminate internal wall-seam snagging
const COLLISION_NEIGHBORS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1]
];

export class Player {
  readonly state: PlayerState;

  constructor(spawnX: number, spawnY: number, spawnAngle: number) {
    this.state = {
      x: spawnX,
      y: spawnY,
      eyeZ: BASE_EYE_Z,
      angle: spawnAngle,
      velX: 0,
      velY: 0,
      radius: PLAYER_RADIUS,
      isSprinting: false,
      bobPhase: 0,
      bobAmplitude: 0,
      fovBoost: 0,
      health: 85, // Starts at 85 so medkits near spawn can be tested immediately!
      maxHealth: 100,
      armor: 25,
      maxArmor: 200,
      ammo: {
        bullets: 60,
        shells: 12,
        cells: 40,
        maxBullets: 200,
        maxShells: 50,
        maxCells: 300
      },
      unlockedWeapons: {
        [WeaponId.CHAINSAW]: true,
        [WeaponId.PISTOL]: true,
        [WeaponId.SHOTGUN]: false,
        [WeaponId.CHAINGUN]: false,
        [WeaponId.PLASMA]: false,
        [WeaponId.BFG]: false
      },
      activeWeaponSlot: WeaponId.PISTOL,
      muzzleFlash: 0,
      shakeAngleOffset: 0,
      shakeZOffset: 0
    };
  }

  /**
   * Advances player movement, inertia, circle-vs-grid sliding collision, head-bob,
   * and world door/terminal interaction.
   */
  update(
    dt: number,
    input: InputSnapshot,
    world: World,
    resolveExtraCollisions?: (state: PlayerState) => void
  ): string | null {
    const s = this.state;
    let hudMessage: string | null = null;

    // 1. Horizontal camera yaw rotation
    s.angle += input.lookDeltaX;
    if (s.angle > Math.PI) s.angle -= Math.PI * 2;
    else if (s.angle < -Math.PI) s.angle += Math.PI * 2;

    // 2. Wish velocity in world space from forward + strafe input
    const cosA = Math.cos(s.angle);
    const sinA = Math.sin(s.angle);
    const rightX = -sinA;
    const rightY = cosA;

    const inputMag = Math.hypot(input.moveForward, input.moveStrafe);
    s.isSprinting = input.sprint && inputMag > 0.25;
    const maxSpeed = s.isSprinting ? SPRINT_SPEED : WALK_SPEED;

    const wishVelX = (cosA * input.moveForward + rightX * input.moveStrafe) * maxSpeed;
    const wishVelY = (sinA * input.moveForward + rightY * input.moveStrafe) * maxSpeed;

    // 3. Light inertia: accelerate toward wish velocity or apply ground friction
    if (inputMag > 0.01) {
      const accelBlend = Math.min(1, ACCELERATION * dt);
      s.velX += (wishVelX - s.velX) * accelBlend;
      s.velY += (wishVelY - s.velY) * accelBlend;
    } else {
      const drop = Math.max(0, 1 - FRICTION * dt);
      s.velX *= drop;
      s.velY *= drop;
      if (Math.hypot(s.velX, s.velY) < 0.02) {
        s.velX = 0;
        s.velY = 0;
      }
    }

    // 4. Integrate position and solve smooth circle-vs-AABB sliding collision (+ barrel collision)
    s.x += s.velX * dt;
    s.y += s.velY * dt;
    resolveExtraCollisions?.(s);
    this.resolveSlidingCollisions(world);

    // 5. Head-bob & dynamic sprint FOV feedback
    const groundSpeed = Math.hypot(s.velX, s.velY);
    if (groundSpeed > 0.22) {
      const freq = s.isSprinting ? 13.6 : 9.8;
      s.bobPhase = (s.bobPhase + dt * freq) % (Math.PI * 2);
      const targetAmp =
        Math.min(1, groundSpeed / WALK_SPEED) * (s.isSprinting ? 0.044 : 0.028);
      s.bobAmplitude += (targetAmp - s.bobAmplitude) * Math.min(1, dt * 14);
    } else {
      s.bobAmplitude *= Math.max(0, 1 - dt * 12);
      if (s.bobAmplitude < 0.0005) s.bobAmplitude = 0;
    }
    s.eyeZ = BASE_EYE_Z + Math.sin(s.bobPhase) * s.bobAmplitude;

    const targetFovBoost = s.isSprinting && groundSpeed > WALK_SPEED * 0.85 ? 0.065 : 0;
    s.fovBoost += (targetFovBoost - s.fovBoost) * Math.min(1, dt * 10);

    // 6. Decay muzzle flash intensity
    s.muzzleFlash = Math.max(0, s.muzzleFlash - dt * 11.0);

    // 7. Interactive environment trigger ([E] on PC / [USAR] on Mobile)
    if (input.interactJustPressed) {
      const interactMsg = world.interact(s.x, s.y, s.angle);
      if (interactMsg) {
        hudMessage = interactMsg;
      }
    }

    return hudMessage;
  }

  private resolveSlidingCollisions(world: World): void {
    const s = this.state;
    const r = s.radius;
    const rSq = r * r;

    for (let pass = 0; pass < 2; pass++) {
      const cellX = s.x | 0;
      const cellY = s.y | 0;

      if (world.isSolidForBody(cellX, cellY)) {
        const dx = s.x - (cellX + 0.5);
        const dy = s.y - (cellY + 0.5);
        if (Math.abs(dx) > Math.abs(dy)) {
          s.x = dx > 0 ? cellX + 1 + r : cellX - r;
          s.velX = 0;
        } else {
          s.y = dy > 0 ? cellY + 1 + r : cellY - r;
          s.velY = 0;
        }
      }

      for (let i = 0; i < COLLISION_NEIGHBORS.length; i++) {
        const tx = cellX + COLLISION_NEIGHBORS[i][0];
        const ty = cellY + COLLISION_NEIGHBORS[i][1];

        if (!world.isSolidForBody(tx, ty)) continue;

        const closestX = s.x < tx ? tx : s.x > tx + 1 ? tx + 1 : s.x;
        const closestY = s.y < ty ? ty : s.y > ty + 1 ? ty + 1 : s.y;

        const dx = s.x - closestX;
        const dy = s.y - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < rSq && distSq > 1e-10) {
          const dist = Math.sqrt(distSq);
          const overlap = r - dist;
          const normX = dx / dist;
          const normY = dy / dist;

          s.x += normX * overlap;
          s.y += normY * overlap;

          const velDotNorm = s.velX * normX + s.velY * normY;
          if (velDotNorm < 0) {
            s.velX -= normX * velDotNorm;
            s.velY -= normY * velDotNorm;
          }
        }
      }
    }
  }
}
