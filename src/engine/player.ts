import { InputSnapshot, PlayerState } from '../types';
import { World } from './world';

const WALK_SPEED = 3.85; // World units / sec
const SPRINT_SPEED = 6.15; // World units / sec
const ACCELERATION = 22.0; // Snappy DOOM-like responsiveness with light inertia
const FRICTION = 13.5; // Smooth glide-stop deceleration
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
      activeWeaponSlot: 1,
      muzzleFlash: 0
    };
  }

  /**
   * Advances player movement, inertia, circle-vs-grid sliding collision, head-bob,
   * weapon slot cycling, and world interaction.
   * Returns an optional HUD notification message if an interaction occurred.
   */
  update(dt: number, input: InputSnapshot, world: World): string | null {
    const s = this.state;
    let hudMessage: string | null = null;

    // 1. Horizontal camera yaw rotation (wrapped cleanly to [-PI, PI])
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

    // 4. Integrate position and solve smooth circle-vs-AABB sliding collision
    s.x += s.velX * dt;
    s.y += s.velY * dt;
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

    // 6. Weapon slot switching & muzzle flash decay (foundations ready for Phase 2 combat)
    if (input.weaponSlotSelect !== null) {
      if (s.activeWeaponSlot !== input.weaponSlotSelect) {
        s.activeWeaponSlot = input.weaponSlotSelect;
        hudMessage = `RANURA DE ARMA [${s.activeWeaponSlot}] SELECCIONADA`;
      }
    } else if (input.weaponCycleDelta !== 0) {
      const dir = input.weaponCycleDelta > 0 ? 1 : -1;
      s.activeWeaponSlot = ((((s.activeWeaponSlot - 1 + dir) % 4) + 4) % 4) + 1;
      hudMessage = `RANURA DE ARMA [${s.activeWeaponSlot}] SELECCIONADA`;
    }

    if (input.fireJustPressed || (input.fireHeld && s.muzzleFlash <= 0.05)) {
      s.muzzleFlash = 1.0;
    } else {
      s.muzzleFlash = Math.max(0, s.muzzleFlash - dt * 11.0);
    }

    // 7. Interactive environment trigger (Space / E / Mobile USE)
    if (input.interactJustPressed) {
      const interactMsg = world.interact(s.x, s.y, s.angle);
      if (interactMsg) {
        hudMessage = interactMsg;
      }
    }

    return hudMessage;
  }

  /**
   * Two-pass Circle vs Grid-Tile AABB solver:
   * Preserves 100% tangential velocity along walls while gliding smoothly around pillar corners.
   */
  private resolveSlidingCollisions(world: World): void {
    const s = this.state;
    const r = s.radius;
    const rSq = r * r;

    for (let pass = 0; pass < 2; pass++) {
      const cellX = s.x | 0;
      const cellY = s.y | 0;

      // If somehow inside a closing door cell, push out gracefully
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
        const nxOff = COLLISION_NEIGHBORS[i][0];
        const nyOff = COLLISION_NEIGHBORS[i][1];
        const tx = cellX + nxOff;
        const ty = cellY + nyOff;

        if (!world.isSolidForBody(tx, ty)) continue;

        // Closest point on tile [tx, tx + 1] x [ty, ty + 1] to player circle center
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

          // Push player out of wall penetration
          s.x += normX * overlap;
          s.y += normY * overlap;

          // Cancel only inward normal velocity so player slides smoothly parallel to wall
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
