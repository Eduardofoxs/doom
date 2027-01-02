import { InputSnapshot, PlayerState, WeaponId } from '../types';
import { MAX_STEP_HEIGHT, PLAYER_BODY_HEIGHT, World } from './world';

const WALK_SPEED = 2.72;
const SPRINT_SPEED = 4.24;
const ACCELERATION = 17.2;
const FRICTION = 12.0;
const GRAVITY = 15.8;
const PLAYER_RADIUS = 0.27;
const BASE_EYE_Z = 0.5;
export const MAX_PITCH_SLOPE = 0.46;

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

  constructor(spawnX: number, spawnY: number, spawnAngle: number, spawnZ = 0) {
    this.state = this.createFreshState(spawnX, spawnY, spawnAngle, spawnZ);
  }

  reset(spawnX: number, spawnY: number, spawnAngle: number, spawnZ = 0): void {
    Object.assign(this.state, this.createFreshState(spawnX, spawnY, spawnAngle, spawnZ));
  }

  private createFreshState(
    spawnX: number,
    spawnY: number,
    spawnAngle: number,
    spawnZ = 0
  ): PlayerState {
    return {
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      vz: 0,
      viewZOffset: 0,
      eyeZ: spawnZ + BASE_EYE_Z,
      angle: spawnAngle,
      pitch: 0,
      velX: 0,
      velY: 0,
      radius: PLAYER_RADIUS,
      isSprinting: false,
      bobPhase: 0,
      bobAmplitude: 0,
      fovBoost: 0,
      health: 100,
      maxHealth: 100,
      armor: 25,
      maxArmor: 200,
      ammo: {
        bullets: 60,
        shells: 10,
        cells: 0,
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
      keys: {
        blue: false,
        yellow: false,
        red: false
      },
      muzzleFlash: 0,
      shakeAngleOffset: 0,
      shakeZOffset: 0,
      isDead: false,
      deathTimer: 0,
      deathTiltRad: 0,
      killerX: null,
      killerY: null,
      killedByText: ''
    };
  }

  update(
    dt: number,
    input: InputSnapshot,
    world: World,
    resolveExtraCollisions?: (state: PlayerState) => void,
    noclip = false,
    onLandImpact?: (intensity: number) => void
  ): void {
    const s = this.state;

    if (s.isDead) {
      s.deathTimer += dt;
      const drop = Math.max(0, 1 - FRICTION * dt);
      s.velX *= drop;
      s.velY *= drop;
      s.x += s.velX * dt;
      s.y += s.velY * dt;
      this.resolveSlidingCollisions(world);

      const bounds = world.sampleFootprintVerticalBounds(
        s.x,
        s.y,
        s.radius,
        s.z,
        MAX_STEP_HEIGHT,
        PLAYER_BODY_HEIGHT
      );
      if (s.z > bounds.floorZ + 0.002) {
        s.vz -= GRAVITY * dt;
        s.z += s.vz * dt;
        if (s.z <= bounds.floorZ) {
          s.z = bounds.floorZ;
          s.vz = 0;
        }
      } else {
        s.z = bounds.floorZ;
        s.vz = 0;
      }

      const deadEyeTarget = Math.min(bounds.ceilZ - 0.1, s.z + 0.13);
      s.eyeZ += (deadEyeTarget - s.eyeZ) * Math.min(1, dt * 5.2);
      s.pitch += (-0.12 - s.pitch) * Math.min(1, dt * 3.5);
      s.deathTiltRad += (0.225 - s.deathTiltRad) * Math.min(1, dt * 4.5);
      s.fovBoost *= Math.max(0, 1 - dt * 8);
      s.muzzleFlash = 0;

      if (s.killerX !== null && s.killerY !== null) {
        const targetAng = Math.atan2(s.killerY - s.y, s.killerX - s.x);
        let diff = targetAng - s.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        s.angle += diff * Math.min(1, dt * 3.8);
      }
      return;
    }

    // 1. Horizontal camera yaw & vertical Y-shearing pitch (Freelook)
    s.angle += input.lookDeltaX;
    if (s.angle > Math.PI) s.angle -= Math.PI * 2;
    else if (s.angle < -Math.PI) s.angle += Math.PI * 2;

    if (input.lookDeltaY !== 0) {
      s.pitch = Math.max(
        -MAX_PITCH_SLOPE,
        Math.min(MAX_PITCH_SLOPE, s.pitch + input.lookDeltaY)
      );
    }

    // 2. Wish velocity in world space
    const cosA = Math.cos(s.angle);
    const sinA = Math.sin(s.angle);
    const rightX = -sinA;
    const rightY = cosA;

    const inputMag = Math.hypot(input.moveForward, input.moveStrafe);
    s.isSprinting = input.sprint && inputMag > 0.25;
    const maxSpeed = s.isSprinting ? SPRINT_SPEED : WALK_SPEED;

    const wishVelX = (cosA * input.moveForward + rightX * input.moveStrafe) * maxSpeed;
    const wishVelY = (sinA * input.moveForward + rightY * input.moveStrafe) * maxSpeed;

    // 3. Light inertia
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

    // 4. Integrate position & solve smooth sliding wall + step/ledge collisions (bypassed when IDCLIP noclip is active)
    s.x += s.velX * dt;
    s.y += s.velY * dt;
    let ceilLimitZ = 10;

    if (noclip) {
      const margin = 0.45;
      s.x = Math.max(margin, Math.min(world.map.width - margin, s.x));
      s.y = Math.max(margin, Math.min(world.map.height - margin, s.y));
      const noclipFloor = world.getFloorHeight(s.x, s.y);
      s.z += (noclipFloor - s.z) * Math.min(1, dt * 12);
      s.vz = 0;
      s.viewZOffset = 0;
      ceilLimitZ = Math.max(s.z + 0.65, world.getCeilHeight(s.x, s.y));
    } else {
      resolveExtraCollisions?.(s);
      this.resolveSlidingCollisions(world);

      // 4.5 Vertical stair step-up interpolation & gravity fall into basements/pits
      const bounds = world.sampleFootprintVerticalBounds(
        s.x,
        s.y,
        s.radius,
        s.z,
        MAX_STEP_HEIGHT,
        PLAYER_BODY_HEIGHT
      );
      ceilLimitZ = bounds.ceilZ;

      if (bounds.floorZ > s.z && bounds.floorZ - s.z <= MAX_STEP_HEIGHT + 0.005) {
        const stepDelta = bounds.floorZ - s.z;
        s.z = bounds.floorZ;
        s.vz = 0;
        // Offset camera downward by -stepDelta and glide smoothly up to 0
        s.viewZOffset = Math.max(-0.42, s.viewZOffset - stepDelta);
      } else if (s.z > bounds.floorZ + 0.001) {
        s.vz -= GRAVITY * dt;
        s.z += s.vz * dt;
        if (s.z + PLAYER_BODY_HEIGHT > bounds.ceilZ) {
          s.z = Math.max(bounds.floorZ, bounds.ceilZ - PLAYER_BODY_HEIGHT);
          if (s.vz > 0) s.vz = 0;
        }
        if (s.z <= bounds.floorZ) {
          const impactSpeed = -s.vz;
          s.z = bounds.floorZ;
          s.vz = 0;
          if (impactSpeed > 1.95) {
            const normImpact = Math.min(1, (impactSpeed - 1.65) / 6.0);
            s.viewZOffset = Math.max(-0.22, s.viewZOffset - normImpact * 0.12);
            onLandImpact?.(normImpact);
          }
        }
      } else {
        s.z = bounds.floorZ;
        s.vz = 0;
      }

      s.viewZOffset *= Math.max(0, 1 - dt * 15.5);
      if (Math.abs(s.viewZOffset) < 0.0005) s.viewZOffset = 0;
    }

    // 5. Heavy tactical survival-horror head-bob, boot cadence & restrained sprint FOV
    const groundSpeed = Math.hypot(s.velX, s.velY);
    const isGrounded = Math.abs(s.vz) < 0.05;
    if (groundSpeed > 0.16 && isGrounded) {
      const freq = s.isSprinting ? 10.1 : 7.0;
      s.bobPhase = (s.bobPhase + dt * freq) % (Math.PI * 2);
      const stepWave = Math.min(1, groundSpeed / WALK_SPEED);
      const targetAmp = stepWave * (s.isSprinting ? 0.048 : 0.033);
      s.bobAmplitude += (targetAmp - s.bobAmplitude) * Math.min(1, dt * 11.5);
    } else {
      s.bobAmplitude *= Math.max(0, 1 - dt * 10.5);
      if (s.bobAmplitude < 0.0005) s.bobAmplitude = 0;
    }

    const stepDip = Math.sin(s.bobPhase) * s.bobAmplitude - Math.pow(Math.abs(Math.cos(s.bobPhase * 0.5)), 3) * (s.bobAmplitude * 0.18);
    const rawEyeZ = s.z + BASE_EYE_Z + s.viewZOffset + stepDip;
    s.eyeZ = Math.max(s.z + 0.14, Math.min(ceilLimitZ - 0.1, rawEyeZ));

    const targetFovBoost = s.isSprinting && groundSpeed > WALK_SPEED * 0.85 ? 0.046 : 0;
    s.fovBoost += (targetFovBoost - s.fovBoost) * Math.min(1, dt * 8.5);

    s.muzzleFlash = Math.max(0, s.muzzleFlash - dt * 11.0);
  }

  private resolveSlidingCollisions(world: World): void {
    const s = this.state;
    const r = s.radius;
    const rSq = r * r;

    for (let pass = 0; pass < 2; pass++) {
      const cellX = s.x | 0;
      const cellY = s.y | 0;

      if (world.isSolidForBody(cellX, cellY, s.z, MAX_STEP_HEIGHT, PLAYER_BODY_HEIGHT)) {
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

        if (!world.isSolidForBody(tx, ty, s.z, MAX_STEP_HEIGHT, PLAYER_BODY_HEIGHT)) continue;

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
