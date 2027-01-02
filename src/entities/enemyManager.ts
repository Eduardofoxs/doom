import { ProceduralSoundEngine } from '../audio/soundEngine';
import { MAX_STEP_HEIGHT, World } from '../engine/world';
import {
  BarrelEntity,
  DifficultyProfile,
  EnemyAnimOffset,
  EnemyArchetype,
  EnemyArchetypeSpec,
  EnemyEntity,
  LevelMap,
  MapEnemySpawn,
  PickupKind,
  PlayerState,
  ProjectileKind,
  SpriteId,
  TextureId
} from '../types';
import { DIFFICULTY_PROFILES } from '../ui/saveSystem';
import { ENEMY_SPECS, getEnemySpriteId } from './enemyDefs';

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

const WHISKER_ANGLES = [0.68, -0.68, 1.32, -1.32, 2.0, -2.0];

export interface EnemyAttackCallbacks {
  onEnemyHitscan: (
    attacker: EnemyEntity,
    angle: number,
    damage: number,
    attackerName: string
  ) => void;
  onEnemyProjectile: (
    attacker: EnemyEntity,
    kind: ProjectileKind,
    angle: number,
    speed: number,
    damage: number
  ) => void;
  onEnemyMeleePlayer: (attacker: EnemyEntity, damage: number, attackerName: string) => void;
  onBossRangedAttack?: (attacker: EnemyEntity, angleToTarget: number) => void;
  onSpawnBloodBurst: (
    x: number,
    y: number,
    z: number,
    color: 'red' | 'violet' | 'green',
    count: number
  ) => void;
  onSpawnGibBurst?: (
    x: number,
    y: number,
    z: number,
    color: 'red' | 'violet' | 'green'
  ) => void;
  onDropPickup: (x: number, y: number, kind: PickupKind, floorZ?: number) => void;
}

export class EnemyManager {
  readonly enemies: EnemyEntity[] = [];
  private readonly byId = new Map<number, EnemyEntity>();
  private baseEnemyTotal = 0;
  private baseKilledCount = 0;
  private nextId = 1;
  private difficulty: DifficultyProfile = DIFFICULTY_PROFILES.veteran;
  private sound: ProceduralSoundEngine | null = null;
  private listenerX = 0;
  private listenerY = 0;
  private listenerZ = 0;
  private readonly horrorProximityOut: { nearestHeavyDist: number; bossDist: number | null } = {
    nearestHeavyDist: 999,
    bossDist: null
  };

  constructor(spawns: readonly MapEnemySpawn[], map?: LevelMap) {
    this.reset(spawns, map);
  }

  setDifficulty(profile: DifficultyProfile): void {
    this.difficulty = profile;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.aiState === 'DEAD') continue;
      const newMax = this.computeScaledMaxHp(e.archetype);
      const ratio = e.maxHp > 0 ? e.hp / e.maxHp : 1;
      e.maxHp = newMax;
      e.hp = Math.max(1, Math.round(newMax * ratio));
    }
  }

  private computeScaledMaxHp(archetype: EnemyArchetype): number {
    const spec = ENEMY_SPECS[archetype];
    const hpMult = this.difficulty.enemyHealthMult ?? 1.0;
    const bossNightmareBoost =
      archetype === 'overlord' && this.difficulty.id === 'nightmare' ? 1.12 : 1.0;
    return Math.max(10, Math.round(spec.maxHp * hpMult * bossNightmareBoost));
  }

  setSoundEngine(sound: ProceduralSoundEngine): void {
    this.sound = sound;
  }

  reset(spawns: readonly MapEnemySpawn[], map?: LevelMap): void {
    this.enemies.length = 0;
    this.byId.clear();
    this.baseEnemyTotal = spawns.length;
    this.baseKilledCount = 0;
    this.nextId = 1;

    for (let i = 0; i < spawns.length; i++) {
      const sp = spawns[i];
      let floorZ = 0;
      if (map && map.floorHeightGrid) {
        const gx = Math.max(0, Math.min(map.width - 1, sp.x | 0));
        const gy = Math.max(0, Math.min(map.height - 1, sp.y | 0));
        floorZ = map.floorHeightGrid[(gy << map.widthShift) + gx] ?? 0;
      }
      this.createEnemyEntity(sp.archetype, sp.x, sp.y, sp.angle ?? Math.PI, false, floorZ);
    }
  }

  /** Spawns a reinforcement enemy summoned by Overlord Malakor (alerted immediately!) */
  spawnSummonedReinforcement(
    archetype: EnemyArchetype,
    x: number,
    y: number,
    angle: number,
    floorZ = 0
  ): EnemyEntity {
    const entity = this.createEnemyEntity(archetype, x, y, angle, true, floorZ);
    entity.aiState = 'CHASE';
    entity.attackCooldown = 0.45;
    return entity;
  }

  private createEnemyEntity(
    archetype: EnemyArchetype,
    x: number,
    y: number,
    angle: number,
    summoned: boolean,
    floorZ = 0
  ): EnemyEntity {
    const id = this.nextId++;
    const spec = ENEMY_SPECS[archetype];
    const scaledMaxHp = this.computeScaledMaxHp(archetype);
    const entity: EnemyEntity = {
      id,
      archetype,
      x,
      y,
      zOffset: floorZ + (spec.floating ? 0.15 : 0),
      floorZ,
      vz: 0,
      velX: 0,
      velY: 0,
      angle,
      hp: scaledMaxHp,
      maxHp: scaledMaxHp,
      radius: spec.radius,
      aiState: 'IDLE',
      stateTimer: 0,
      attackCooldown: 0.35 + (id % 5) * 0.12,
      attackDidFire: false,
      walkCycle: 0,
      painFlashTimer: 0,
      painTint: 'white',
      targetEnemyId: null,
      losCheckCooldown: (id % 6) * 0.03,
      aiSeed: id * 1.73,
      summoned,
      isBoss: archetype === 'overlord',
      speedScale: 1,
      cooldownScale: 1,
      windupScale: 1,
      gibbed: false
    };
    this.enemies.push(entity);
    this.byId.set(id, entity);
    return entity;
  }

  getEnemyById(id: number): EnemyEntity | undefined {
    return this.byId.get(id);
  }

  getBoss(): EnemyEntity | null {
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].isBoss) return this.enemies[i];
    }
    return null;
  }

  getActiveSummonCount(): number {
    let count = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.summoned && e.aiState !== 'DEAD') count++;
    }
    return count;
  }

  getKilledCount(): number {
    return this.baseKilledCount;
  }

  getTotalCount(): number {
    return this.baseEnemyTotal;
  }

  /** Computes proximity to living heavy monsters & Overlord Malakor for flashlight flicker and heartbeat */
  getHorrorProximity(px: number, py: number): {
    nearestHeavyDist: number;
    bossDist: number | null;
  } {
    let nearestHeavyDist = 999;
    let bossDist: number | null = null;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.aiState === 'DEAD') continue;
      if (
        e.archetype === 'demon' ||
        e.archetype === 'spectre' ||
        e.archetype === 'hellknight' ||
        e.isBoss
      ) {
        const d = Math.hypot(e.x - px, e.y - py);
        if (d < nearestHeavyDist) nearestHeavyDist = d;
        if (e.isBoss) bossDist = d;
      }
    }
    this.horrorProximityOut.nearestHeavyDist = nearestHeavyDist;
    this.horrorProximityOut.bossDist = bossDist;
    return this.horrorProximityOut;
  }

  /** Wakes up IDLE enemies within hearing distance when player shoots or a barrel explodes */
  alertBySound(srcX: number, srcY: number, radius: number, world: World): void {
    const rSq = radius * radius;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.aiState !== 'IDLE') continue;

      const dx = e.x - srcX;
      const dy = e.y - srcY;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq) continue;

      // Never wake enemies locked behind closed doors unless line-of-sight or open-corner earshot is clear!
      const canHear =
        this.hasLineOfSight(srcX, srcY, e.x, e.y, world) ||
        (dSq <= 74.0 && this.hasShortOpenCornerEarshot(srcX, srcY, e.x, e.y, world));
      if (canHear) {
        e.aiState = 'ALERT';
        e.stateTimer = 0.18 + Math.random() * 0.12;
        e.angle = Math.atan2(srcY - e.y, srcX - e.x);
        this.sound?.playEnemyAlert(
          e.archetype,
          Math.hypot(e.x - this.listenerX, e.y - this.listenerY)
        );
      }
    }
  }

  /** Checks 1-corner acoustic propagation through open doorways/corridors (blocked by closed doors & walls) */
  private hasShortOpenCornerEarshot(
    srcX: number,
    srcY: number,
    dstX: number,
    dstY: number,
    world: World
  ): boolean {
    const c1x = (srcX | 0) + 0.5;
    const c1y = (dstY | 0) + 0.5;
    if (
      !world.isWallOrClosedDoor(c1x | 0, c1y | 0) &&
      this.hasLineOfSight(srcX, srcY, c1x, c1y, world) &&
      this.hasLineOfSight(c1x, c1y, dstX, dstY, world)
    ) {
      return true;
    }
    const c2x = (dstX | 0) + 0.5;
    const c2y = (srcY | 0) + 0.5;
    if (
      !world.isWallOrClosedDoor(c2x | 0, c2y | 0) &&
      this.hasLineOfSight(srcX, srcY, c2x, c2y, world) &&
      this.hasLineOfSight(c2x, c2y, dstX, dstY, world)
    ) {
      return true;
    }
    return false;
  }

  damageEnemy(
    enemy: EnemyEntity,
    damage: number,
    knockDirX: number,
    knockDirY: number,
    knockForce: number,
    attacker: 'player' | EnemyEntity | 'barrel',
    callbacks: Pick<
      EnemyAttackCallbacks,
      'onSpawnBloodBurst' | 'onSpawnGibBurst' | 'onDropPickup'
    >,
    forceGib = false
  ): boolean {
    if (enemy.aiState === 'DEAD') return false;

    const spec = ENEMY_SPECS[enemy.archetype];

    // Projectiles from the exact same demon species or boss -> summon don't hurt each other
    if (typeof attacker === 'object') {
      if (
        (attacker.archetype === enemy.archetype && attacker.archetype !== 'trooper') ||
        attacker.isBoss ||
        enemy.isBoss
      ) {
        if (attacker.isBoss || enemy.isBoss) {
          // Boss doesn't get distracted infighting minions, and minions remain loyal to Malakor
          if (enemy.isBoss) return false;
        } else {
          return false;
        }
      }
    }

    enemy.hp -= damage;
    enemy.painFlashTimer = 0.11;
    enemy.painTint = damage >= 30 ? 'white' : enemy.painTint === 'white' ? 'red' : 'white';

    const massFactor = enemy.isBoss
      ? 0.12
      : spec.maxHp >= 400
        ? 0.32
        : spec.maxHp >= 160
          ? 0.58
          : 1.0;
    enemy.velX += knockDirX * knockForce * massFactor;
    enemy.velY += knockDirY * knockForce * massFactor;

    if (enemy.aiState === 'IDLE') {
      enemy.aiState = 'CHASE';
      enemy.stateTimer = 0;
      if (Math.abs(knockDirX) > 1e-4 || Math.abs(knockDirY) > 1e-4) {
        enemy.angle = Math.atan2(-knockDirY, -knockDirX);
      } else {
        enemy.angle = Math.atan2(this.listenerY - enemy.y, this.listenerX - enemy.x);
      }
      this.sound?.playEnemyAlert(
        enemy.archetype,
        Math.hypot(enemy.x - this.listenerX, enemy.y - this.listenerY)
      );
    }

    // Classic Infighting between different non-boss species
    if (
      !enemy.isBoss &&
      typeof attacker === 'object' &&
      !attacker.isBoss &&
      attacker.id !== enemy.id &&
      attacker.aiState !== 'DEAD' &&
      attacker.archetype !== enemy.archetype
    ) {
      enemy.targetEnemyId = attacker.id;
    } else if (attacker === 'player' && enemy.targetEnemyId !== null) {
      if (Math.random() < 0.45) {
        enemy.targetEnemyId = null;
      }
    }

    if (enemy.hp <= 0) {
      const overkill = enemy.hp <= -28;
      enemy.hp = 0;
      enemy.aiState = 'DEAD';
      enemy.stateTimer = 0;
      enemy.targetEnemyId = null;
      enemy.gibbed =
        !enemy.isBoss && (forceGib || attacker === 'barrel' || overkill);
      if (!enemy.summoned) {
        this.baseKilledCount++;
      }

      if (enemy.gibbed && callbacks.onSpawnGibBurst) {
        callbacks.onSpawnGibBurst(
          enemy.x,
          enemy.y,
          0.42 + enemy.zOffset,
          spec.bloodColor
        );
      } else {
        callbacks.onSpawnBloodBurst(
          enemy.x,
          enemy.y,
          0.42 + enemy.zOffset,
          spec.bloodColor,
          enemy.isBoss ? 52 : 30
        );
      }

      if (spec.dropsPickup) {
        callbacks.onDropPickup(enemy.x, enemy.y, spec.dropsPickup, enemy.floorZ);
      }
      const deathDist = Math.hypot(enemy.x - this.listenerX, enemy.y - this.listenerY);
      this.sound?.playEnemyDeath(enemy.archetype, deathDist, Boolean(enemy.gibbed));
      return true;
    }

    const effectivePainChance = enemy.isBoss
      ? spec.painChance
      : damage >= 60
        ? Math.min(1, spec.painChance + 0.35)
        : spec.painChance;

    if (Math.random() < effectivePainChance) {
      enemy.aiState = 'PAIN';
      enemy.stateTimer = spec.painDuration;
      enemy.attackDidFire = false;
      this.sound?.playEnemyPain(
        enemy.archetype,
        Math.hypot(enemy.x - this.listenerX, enemy.y - this.listenerY)
      );
    }

    return false;
  }

  resolvePlayerEnemyCollisions(player: PlayerState): void {
    if (player.isDead) return;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.aiState === 'DEAD') continue;

      const spec = ENEMY_SPECS[e.archetype];
      if (player.z > e.zOffset + spec.scale - 0.06 || e.zOffset > player.z + 0.72) {
        continue;
      }

      const minDist = player.radius + e.radius;
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const dSq = dx * dx + dy * dy;

      if (dSq < minDist * minDist && dSq > 1e-8) {
        const d = Math.sqrt(dSq);
        const overlap = minDist - d;
        const nx = dx / d;
        const ny = dy / d;

        const playerShare = e.isBoss ? 0.92 : 0.75;
        player.x += nx * overlap * playerShare;
        player.y += ny * overlap * playerShare;
        e.x -= nx * overlap * (1 - playerShare);
        e.y -= ny * overlap * (1 - playerShare);

        const vn = player.velX * nx + player.velY * ny;
        if (vn < 0) {
          player.velX -= nx * vn;
          player.velY -= ny * vn;
        }
      }
    }
  }

  update(
    dt: number,
    elapsedSeconds: number,
    player: PlayerState,
    barrels: readonly BarrelEntity[],
    world: World,
    callbacks: EnemyAttackCallbacks
  ): void {
    this.listenerX = player.x;
    this.listenerY = player.y;
    this.listenerZ = player.z;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const spec = ENEMY_SPECS[e.archetype];
      const effSpeed = spec.speed * e.speedScale * this.difficulty.enemySpeedMult;
      const effWindup = spec.windupSec * e.windupScale * this.difficulty.enemyWindupMult;
      const effCooldown = spec.cooldownSec * e.cooldownScale * this.difficulty.enemyCooldownMult;

      if (e.painFlashTimer > 0) {
        e.painFlashTimer = Math.max(0, e.painFlashTimer - dt);
      }
      if (e.attackCooldown > 0) {
        e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      }

      if (e.aiState === 'DEAD') {
        e.stateTimer += dt;
        if (Math.abs(e.velX) > 0.01 || Math.abs(e.velY) > 0.01) {
          e.x += e.velX * dt;
          e.y += e.velY * dt;
          const damp = Math.max(0, 1 - dt * 9);
          e.velX *= damp;
          e.velY *= damp;
          this.resolveEnemyWallCollisions(e, world);
        }
        this.syncEnemyVerticalState(e, spec, dt, elapsedSeconds, world);
        continue;
      }

      if (e.aiState === 'PAIN') {
        e.stateTimer -= dt;
        this.applyKnockbackAndSlide(e, dt, player, barrels, world);
        this.syncEnemyVerticalState(e, spec, dt, elapsedSeconds, world);
        if (e.stateTimer <= 0) {
          e.aiState = 'CHASE';
          e.stateTimer = 0;
          e.attackCooldown = Math.min(e.attackCooldown, 0.28);
        }
        continue;
      }

      const target = this.resolveTarget(e, player);

      if (e.aiState === 'IDLE') {
        this.applyKnockbackAndSlide(e, dt, player, barrels, world);
        this.syncEnemyVerticalState(e, spec, dt, elapsedSeconds, world);
        if (player.isDead) continue;

        e.losCheckCooldown -= dt;
        if (e.losCheckCooldown <= 0) {
          e.losCheckCooldown = 0.16;
          const dx = player.x - e.x;
          const dy = player.y - e.y;
          const distSq = dx * dx + dy * dy;

          // Match visual sight range to what the player can genuinely see through 3D horror fog & flashlight!
          let maxSightDist = 10.4;
          if (e.isBoss) {
            maxSightDist = 17.2;
          } else {
            const map = world.map;
            const eGx = Math.max(0, Math.min(map.width - 1, e.x | 0));
            const eGy = Math.max(0, Math.min(map.height - 1, e.y | 0));
            const pGx = Math.max(0, Math.min(map.width - 1, player.x | 0));
            const pGy = Math.max(0, Math.min(map.height - 1, player.y | 0));
            const eLight = map.lightGrid[(eGy << map.widthShift) + eGx];
            const pLight = map.lightGrid[(pGy << map.widthShift) + pGx];

            // Check if player's tactical flashlight cone is shining directly toward this enemy
            const invDist = distSq > 1e-6 ? 1 / Math.sqrt(distSq) : 0;
            const playerAimDot = (-dx * Math.cos(player.angle) - dy * Math.sin(player.angle)) * invDist;
            const inFlashlightBeam = playerAimDot >= 0.78 && distSq <= 125.44; // <= 11.2m

            if (inFlashlightBeam) {
              maxSightDist = 11.2;
            } else if (Math.max(eLight, pLight) < 11) {
              maxSightDist = 8.4;
            } else {
              maxSightDist = 10.4;
            }
          }

          if (distSq <= maxSightDist * maxSightDist) {
            const toPlayerAngle = Math.atan2(dy, dx);
            const angleDiff = Math.abs(this.normalizeAngle(toPlayerAngle - e.angle));
            if (e.isBoss || distSq < 4.41 || angleDiff < 1.38) {
              const myEyeZ = e.zOffset + spec.scale * 0.72;
              if (this.hasLineOfSight(e.x, e.y, player.x, player.y, world, myEyeZ, player.eyeZ)) {
                e.aiState = 'ALERT';
                e.stateTimer = e.isBoss ? 0.32 : 0.24;
                e.angle = toPlayerAngle;
                this.sound?.playEnemyAlert(e.archetype, Math.sqrt(distSq));
              }
            }
          }
        }
        continue;
      }

      if (e.aiState === 'ALERT') {
        e.stateTimer -= dt;
        this.syncEnemyVerticalState(e, spec, dt, elapsedSeconds, world);
        if (target) {
          e.angle = Math.atan2(target.y - e.y, target.x - e.x);
        }
        if (e.stateTimer <= 0) {
          e.aiState = 'CHASE';
          e.stateTimer = 0;
          this.wakeNearbySquadmates(e, world);
        }
        continue;
      }

      if (!target) {
        e.aiState = 'IDLE';
        this.syncEnemyVerticalState(e, spec, dt, elapsedSeconds, world);
        continue;
      }

      const toX = target.x - e.x;
      const toY = target.y - e.y;
      const dist = Math.hypot(toX, toY);
      const angleToTarget = Math.atan2(toY, toX);

      if (e.aiState === 'ATTACK') {
        e.stateTimer += dt;
        e.angle = angleToTarget;

        if (e.archetype === 'demon' && !e.attackDidFire) {
          e.velX = Math.cos(angleToTarget) * effSpeed * 1.15;
          e.velY = Math.sin(angleToTarget) * effSpeed * 1.15;
        } else {
          e.velX *= Math.max(0, 1 - dt * 10);
          e.velY *= Math.max(0, 1 - dt * 10);
        }
        this.applyKnockbackAndSlide(e, dt, player, barrels, world);
        this.syncEnemyVerticalState(e, spec, dt, elapsedSeconds, world);

        if (!e.attackDidFire && e.stateTimer >= effWindup) {
          e.attackDidFire = true;
          this.executeAttackStrike(e, spec, target, dist, angleToTarget, callbacks);
        }

        if (e.stateTimer >= effWindup + spec.recoverSec) {
          e.aiState = 'CHASE';
          e.stateTimer = 0;
          e.attackDidFire = false;
          e.attackCooldown = effCooldown * (0.82 + Math.random() * 0.36);
        }
        continue;
      }

      const targetMidZ =
        target.kind === 'player'
          ? player.z + 0.38
          : target.enemy.zOffset + ENEMY_SPECS[target.enemy.archetype].scale * 0.5;
      const myMidZ = e.zOffset + spec.scale * 0.5;
      const verticalReachOk = Math.abs(targetMidZ - myMidZ) <= (e.isBoss ? 1.2 : 0.65);

      // --- STATE: CHASE ---
      e.angle = angleToTarget;

      const inMelee = spec.meleeRange > 0 && dist <= spec.meleeRange && verticalReachOk;
      const inRanged = spec.attackRange > spec.meleeRange && dist <= spec.attackRange && e.attackCooldown <= 0;

      if (
        (inMelee || inRanged) &&
        this.hasLineOfSight(
          e.x,
          e.y,
          target.x,
          target.y,
          world,
          e.zOffset + spec.scale * 0.68,
          targetMidZ
        )
      ) {
        if (inMelee || e.isBoss || Math.random() < 0.85) {
          e.aiState = 'ATTACK';
          e.stateTimer = 0;
          e.attackDidFire = false;
          // Terrifying pre-attack shriek/roar from heavy monsters & Malakor right before they strike!
          if (
            e.archetype === 'demon' ||
            e.archetype === 'spectre' ||
            e.archetype === 'hellknight' ||
            e.isBoss
          ) {
            this.sound?.playEnemyPreAttackScream(
              e.archetype,
              Math.hypot(e.x - this.listenerX, e.y - this.listenerY)
            );
          }
          continue;
        } else {
          e.attackCooldown = 0.25;
        }
      }

      let moveAngle = this.steerAroundCorners(e, angleToTarget, world);
      if (e.isBoss && dist > 4.5) {
        // Boss stalks deliberately left/right across the throne arena!
        moveAngle += Math.sin(elapsedSeconds * 0.95 + e.aiSeed) * 0.48;
      } else if (e.archetype !== 'demon' && dist > 2.6) {
        moveAngle += Math.sin(elapsedSeconds * 1.38 + e.aiSeed) * 0.25;
      }

      const speedMult = e.archetype === 'trooper' && dist < 2.3 ? 0.35 : 1.0;
      let wishVX = Math.cos(moveAngle) * effSpeed * speedMult;
      let wishVY = Math.sin(moveAngle) * effSpeed * speedMult;

      // Soft separation force
      let sepX = 0;
      let sepY = 0;
      for (let j = 0; j < this.enemies.length; j++) {
        if (i === j) continue;
        const other = this.enemies[j];
        if (other.aiState === 'DEAD') continue;

        const sdx = e.x - other.x;
        const sdy = e.y - other.y;
        const minSep = e.radius + other.radius + 0.38;
        const dSq = sdx * sdx + sdy * sdy;
        if (dSq < minSep * minSep) {
          if (dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const push = ((minSep - d) / minSep) * 3.6;
            sepX += (sdx / d) * push;
            sepY += (sdy / d) * push;
          } else {
            const fallbackAng = (i - j) * 1.7;
            sepX += Math.cos(fallbackAng) * 2.0;
            sepY += Math.sin(fallbackAng) * 2.0;
          }
        }
      }

      wishVX += sepX;
      wishVY += sepY;

      const blend = Math.min(1, dt * 10);
      e.velX += (wishVX - e.velX) * blend;
      e.velY += (wishVY - e.velY) * blend;

      this.applyKnockbackAndSlide(e, dt, player, barrels, world);
      this.syncEnemyVerticalState(e, spec, dt, elapsedSeconds, world);
      e.walkCycle = (e.walkCycle + dt * effSpeed * 2.4) % 1;
    }
  }

  private syncEnemyVerticalState(
    e: EnemyEntity,
    spec: EnemyArchetypeSpec,
    dt: number,
    elapsedSeconds: number,
    world: World
  ): void {
    const maxStep = spec.floating ? 1.65 : MAX_STEP_HEIGHT;
    const clearance = Math.min(0.75, spec.scale * 0.82);
    const bounds = world.sampleFootprintVerticalBounds(
      e.x,
      e.y,
      e.radius * 0.72,
      e.floorZ,
      maxStep,
      clearance
    );
    const cellFloor = bounds.floorZ;
    const cellCeil = bounds.ceilZ;

    if (spec.floating) {
      e.floorZ = cellFloor;
      if (e.aiState === 'DEAD') {
        e.vz -= 12.5 * dt;
        e.zOffset = Math.max(cellFloor, e.zOffset + e.vz * dt);
        if (e.zOffset <= cellFloor) e.vz = 0;
      } else {
        const desiredHover = Math.min(
          cellCeil - spec.scale - 0.04,
          cellFloor + 0.14 + Math.sin(elapsedSeconds * 2.6 + e.aiSeed) * 0.065
        );
        const clampedHover = Math.max(cellFloor + 0.04, desiredHover);
        e.zOffset += (clampedHover - e.zOffset) * Math.min(1, dt * 8.5);
        e.vz = 0;
      }
      return;
    }

    if (cellFloor > e.floorZ && cellFloor - e.floorZ <= MAX_STEP_HEIGHT + 0.008) {
      e.floorZ += (cellFloor - e.floorZ) * Math.min(1, dt * 16);
      if (cellFloor - e.floorZ < 0.002) e.floorZ = cellFloor;
      e.vz = 0;
    } else if (e.floorZ > cellFloor + 0.001) {
      e.vz -= 15.8 * dt;
      e.floorZ += e.vz * dt;
      if (e.floorZ <= cellFloor) {
        e.floorZ = cellFloor;
        e.vz = 0;
      }
    } else {
      e.floorZ = cellFloor;
      e.vz = 0;
    }
    e.zOffset = e.floorZ;
  }

  appendRenderEntities(
    emitBillboard: (
      x: number,
      y: number,
      zOffset: number,
      scale: number,
      spriteId: SpriteId,
      fullBright: boolean,
      tintMode: 'none' | 'white' | 'red'
    ) => void,
    emitLight: (x: number, y: number, radius: number, intensity: number) => void
  ): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const spec = ENEMY_SPECS[e.archetype];

      let anim = EnemyAnimOffset.IDLE;
      let fullBright = false;

      switch (e.aiState) {
        case 'IDLE':
        case 'ALERT':
          anim = EnemyAnimOffset.IDLE;
          break;
        case 'CHASE':
          anim = e.walkCycle < 0.5 ? EnemyAnimOffset.WALK_0 : EnemyAnimOffset.WALK_1;
          break;
        case 'ATTACK':
          if (!e.attackDidFire) {
            anim = EnemyAnimOffset.ATK_WINDUP;
            emitLight(
              e.x,
              e.y,
              e.isBoss ? 8.5 : e.archetype === 'hellknight' ? 4.8 : 3.4,
              e.isBoss ? 14 : 7
            );
          } else {
            anim = EnemyAnimOffset.ATK_FIRE;
            fullBright = e.archetype !== 'demon';
          }
          break;
        case 'PAIN':
          anim = EnemyAnimOffset.PAIN;
          break;
        case 'DEAD':
          if (e.isBoss) {
            // Keep boss upright shaking during multi-explosion death sequence before final collapse!
            if (e.stateTimer < 1.8) anim = EnemyAnimOffset.DEATH_0;
            else if (e.stateTimer < 3.0) anim = EnemyAnimOffset.DEATH_1;
            else anim = EnemyAnimOffset.CORPSE;
          } else {
            if (e.stateTimer < 0.16) anim = EnemyAnimOffset.DEATH_0;
            else if (e.stateTimer < 0.34) anim = EnemyAnimOffset.DEATH_1;
            else anim = EnemyAnimOffset.CORPSE;
          }
          break;
      }

      const tintMode =
        e.painFlashTimer > 0 && e.aiState !== 'DEAD' ? e.painTint : 'none';

      // Persistent expanding blood pool underneath every slain enemy corpse
      if (e.aiState === 'DEAD') {
        const poolGrow = Math.min(1, 0.32 + e.stateTimer * 1.5);
        const toCamX = this.listenerX - e.x;
        const toCamY = this.listenerY - e.y;
        const camD = Math.hypot(toCamX, toCamY) || 1;
        // Nudge pool 0.025 units behind corpse relative to viewer so corpse always sorts in front
        emitBillboard(
          e.x - (toCamX / camD) * 0.025,
          e.y - (toCamY / camD) * 0.025,
          e.floorZ,
          poolGrow * (e.isBoss ? 1.55 : e.gibbed ? 1.08 : 0.88),
          SpriteId.GORE_BLOOD_POOL,
          false,
          'none'
        );
      }

      const useGibSprite = e.aiState === 'DEAD' && e.gibbed && !e.isBoss && e.stateTimer >= 0.08;
      emitBillboard(
        e.x,
        e.y,
        useGibSprite ? e.floorZ : e.zOffset,
        useGibSprite ? spec.scale * 0.88 : spec.scale,
        useGibSprite
          ? SpriteId.GORE_GIB_PILE
          : getEnemySpriteId(e.archetype, anim),
        fullBright,
        tintMode
      );
    }
  }

  /** Fast 3D DDA line-of-sight check respecting doors, raised floor ledges, and ceiling lintels */
  hasLineOfSight(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    world: World,
    z0?: number,
    z1?: number
  ): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const maxDist = Math.hypot(dx, dy);
    if (maxDist < 0.05) return true;

    const startZ = z0 ?? world.getFloorHeight(x0, y0) + 0.52;
    const endZ = z1 ?? world.getFloorHeight(x1, y1) + 0.48;

    const rayDirX = dx / maxDist;
    const rayDirY = dy / maxDist;
    const map = world.map;

    let mapX = x0 | 0;
    let mapY = y0 | 0;
    const targetMapX = x1 | 0;
    const targetMapY = y1 | 0;

    const deltaDistX = Math.abs(rayDirX) < 1e-8 ? 1e30 : Math.abs(1 / rayDirX);
    const deltaDistY = Math.abs(rayDirY) < 1e-8 ? 1e30 : Math.abs(1 / rayDirY);

    const stepX = rayDirX < 0 ? -1 : 1;
    let sideDistX = (rayDirX < 0 ? x0 - mapX : mapX + 1.0 - x0) * deltaDistX;

    const stepY = rayDirY < 0 ? -1 : 1;
    let sideDistY = (rayDirY < 0 ? y0 - mapY : mapY + 1.0 - y0) * deltaDistY;

    let prevIdx =
      ((mapY < 0 ? 0 : mapY >= map.height ? map.height - 1 : mapY) << map.widthShift) +
      (mapX < 0 ? 0 : mapX >= map.width ? map.width - 1 : mapX);

    for (let step = 0; step < 56; step++) {
      if (mapX === targetMapX && mapY === targetMapY) return true;

      let side = 0;
      if (sideDistX < sideDistY) {
        sideDistX += deltaDistX;
        mapX += stepX;
        side = 0;
      } else {
        sideDistY += deltaDistY;
        mapY += stepY;
        side = 1;
      }

      const dist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
      if (dist >= maxDist) return true;

      if (mapX < 0 || mapX >= map.width || mapY < 0 || mapY >= map.height) {
        return false;
      }

      const idx = (mapY << map.widthShift) + mapX;

      // Check 3D vertical portal aperture between prevIdx and idx
      const frac = dist / maxDist;
      const rayZ = startZ + (endZ - startZ) * frac;
      const openBottom = Math.max(map.floorHeightGrid[prevIdx], map.floorHeightGrid[idx]);
      const bothSky =
        map.ceilGrid[prevIdx] === TextureId.NONE && map.ceilGrid[idx] === TextureId.NONE;
      const openTop = bothSky
        ? 99
        : Math.min(map.ceilHeightGrid[prevIdx], map.ceilHeightGrid[idx]);
      if (rayZ <= openBottom + 0.02 || rayZ >= openTop - 0.02) {
        return false;
      }

      prevIdx = idx;
      const wall = map.wallGrid[idx];
      if (wall === TextureId.NONE || wall === TextureId.GRATE_WALL) continue;

      const door = world.getDoorAtIndex(idx);
      if (door && door.openOffset >= 0.55) continue;

      return false;
    }

    return true;
  }

  private executeAttackStrike(
    e: EnemyEntity,
    spec: (typeof ENEMY_SPECS)[EnemyArchetype],
    target:
      | { kind: 'player'; x: number; y: number }
      | { kind: 'enemy'; enemy: EnemyEntity; x: number; y: number },
    dist: number,
    angleToTarget: number,
    callbacks: EnemyAttackCallbacks
  ): void {
    const dmgMult = this.difficulty.enemyDamageMult;
    // Keep enemy projectiles deliberately slow and readable across dark 3D corridors (including on Nightmare)
    const projSpeedMult = this.difficulty.id === 'recruit' ? 0.94 : 1.0;
    const distToListener = Math.hypot(e.x - this.listenerX, e.y - this.listenerY);

    const targetZ =
      target.kind === 'player'
        ? this.listenerZ + 0.38
        : target.enemy.zOffset + ENEMY_SPECS[target.enemy.archetype].scale * 0.5;
    const myZ = e.zOffset + spec.scale * 0.5;
    const canMeleeZ = Math.abs(targetZ - myZ) <= (e.isBoss ? 1.2 : 0.68);

    if (spec.meleeRange > 0 && dist <= spec.meleeRange + 0.32 && canMeleeZ) {
      this.sound?.playEnemyAttack(e.archetype, distToListener, true);
      const meleeDmg = Math.max(1, Math.round(spec.meleeDamage * dmgMult));
      if (target.kind === 'player') {
        callbacks.onEnemyMeleePlayer(e, meleeDmg, spec.displayName);
      } else {
        const kx = Math.cos(angleToTarget);
        const ky = Math.sin(angleToTarget);
        this.damageEnemy(target.enemy, meleeDmg, kx, ky, 3.2, e, callbacks);
      }
      return;
    }

    this.sound?.playEnemyAttack(e.archetype, distToListener, false);
    const rangedDmg = Math.max(1, Math.round(spec.rangedDamage * dmgMult));

    switch (e.archetype) {
      case 'trooper': {
        const spread = (Math.random() - 0.5) * 0.11;
        callbacks.onEnemyHitscan(e, angleToTarget + spread, rangedDmg, spec.displayName);
        break;
      }
      case 'imp': {
        callbacks.onEnemyProjectile(
          e,
          'imp_fireball',
          angleToTarget,
          4.85 * projSpeedMult,
          rangedDmg
        );
        break;
      }
      case 'spectre': {
        callbacks.onEnemyProjectile(
          e,
          'spectre_orb',
          angleToTarget,
          5.65 * projSpeedMult,
          rangedDmg
        );
        break;
      }
      case 'hellknight': {
        for (const offset of [-0.14, 0, 0.14]) {
          callbacks.onEnemyProjectile(
            e,
            'hell_bolt',
            angleToTarget + offset,
            6.15 * projSpeedMult,
            rangedDmg
          );
        }
        break;
      }
      case 'overlord': {
        callbacks.onBossRangedAttack?.(e, angleToTarget);
        break;
      }
      case 'demon':
        break;
    }
  }

  private resolveTarget(
    e: EnemyEntity,
    player: PlayerState
  ):
    | { kind: 'player'; x: number; y: number }
    | { kind: 'enemy'; enemy: EnemyEntity; x: number; y: number }
    | null {
    if (e.targetEnemyId !== null) {
      const rival = this.byId.get(e.targetEnemyId);
      if (rival && rival.aiState !== 'DEAD' && rival.id !== e.id) {
        return { kind: 'enemy', enemy: rival, x: rival.x, y: rival.y };
      }
      e.targetEnemyId = null;
    }

    if (player.isDead) return null;
    return { kind: 'player', x: player.x, y: player.y };
  }

  private wakeNearbySquadmates(leader: EnemyEntity, world: World): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const ally = this.enemies[i];
      if (ally.aiState !== 'IDLE') continue;
      const dSq = (ally.x - leader.x) ** 2 + (ally.y - leader.y) ** 2;
      if (dSq <= 16.0 && this.hasLineOfSight(leader.x, leader.y, ally.x, ally.y, world)) {
        ally.aiState = 'ALERT';
        ally.stateTimer = 0.12 + Math.random() * 0.12;
      }
    }
  }

  private isBlockedForEnemy(e: EnemyEntity, gx: number, gy: number, world: World): boolean {
    const spec = ENEMY_SPECS[e.archetype];
    const maxStep = spec.floating ? 1.65 : 0.35;
    const maxDrop =
      spec.floating || e.aiState === 'PAIN' || e.aiState === 'DEAD' ? 99 : 0.56;
    const clearance = Math.min(0.75, spec.scale * 0.82);
    return world.isSolidForBody(gx, gy, e.floorZ, maxStep, clearance, maxDrop);
  }

  private steerAroundCorners(e: EnemyEntity, desiredAngle: number, world: World): number {
    const probeDist = e.radius + 0.62;
    const fx = e.x + Math.cos(desiredAngle) * probeDist;
    const fy = e.y + Math.sin(desiredAngle) * probeDist;

    if (!this.isBlockedForEnemy(e, fx | 0, fy | 0, world)) {
      return desiredAngle;
    }

    for (let i = 0; i < WHISKER_ANGLES.length; i++) {
      const candidate = desiredAngle + WHISKER_ANGLES[i];
      const wx = e.x + Math.cos(candidate) * probeDist;
      const wy = e.y + Math.sin(candidate) * probeDist;
      if (!this.isBlockedForEnemy(e, wx | 0, wy | 0, world)) {
        return candidate;
      }
    }

    return desiredAngle;
  }

  private applyKnockbackAndSlide(
    e: EnemyEntity,
    dt: number,
    player: PlayerState,
    barrels: readonly BarrelEntity[],
    world: World
  ): void {
    e.x += e.velX * dt;
    e.y += e.velY * dt;

    const enemyHeight = ENEMY_SPECS[e.archetype].scale;
    for (let i = 0; i < barrels.length; i++) {
      const b = barrels[i];
      if (b.status !== 'intact' && b.status !== 'detonating') continue;
      if (e.zOffset > b.z + 0.76 || b.z > e.zOffset + enemyHeight) continue;
      const minDist = e.radius + b.radius;
      const dx = e.x - b.x;
      const dy = e.y - b.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < minDist * minDist && dSq > 1e-8) {
        const d = Math.sqrt(dSq);
        const overlap = minDist - d;
        e.x += (dx / d) * overlap;
        e.y += (dy / d) * overlap;
      }
    }

    if (!player.isDead && Math.abs(player.z - e.zOffset) <= 0.72) {
      const minP = e.radius + player.radius;
      const pdx = e.x - player.x;
      const pdy = e.y - player.y;
      const pdSq = pdx * pdx + pdy * pdy;
      if (pdSq < minP * minP && pdSq > 1e-8) {
        const pd = Math.sqrt(pdSq);
        const overlap = minP - pd;
        e.x += (pdx / pd) * overlap;
        e.y += (pdy / pd) * overlap;
      }
    }

    this.resolveEnemyWallCollisions(e, world);
  }

  private resolveEnemyWallCollisions(e: EnemyEntity, world: World): void {
    const r = e.radius;
    const rSq = r * r;

    for (let pass = 0; pass < 2; pass++) {
      const cellX = e.x | 0;
      const cellY = e.y | 0;

      if (this.isBlockedForEnemy(e, cellX, cellY, world)) {
        const dx = e.x - (cellX + 0.5);
        const dy = e.y - (cellY + 0.5);
        if (Math.abs(dx) > Math.abs(dy)) {
          e.x = dx > 0 ? cellX + 1 + r : cellX - r;
          e.velX = 0;
        } else {
          e.y = dy > 0 ? cellY + 1 + r : cellY - r;
          e.velY = 0;
        }
      }

      for (let i = 0; i < COLLISION_NEIGHBORS.length; i++) {
        const tx = cellX + COLLISION_NEIGHBORS[i][0];
        const ty = cellY + COLLISION_NEIGHBORS[i][1];
        if (!this.isBlockedForEnemy(e, tx, ty, world)) continue;

        const closestX = e.x < tx ? tx : e.x > tx + 1 ? tx + 1 : e.x;
        const closestY = e.y < ty ? ty : e.y > ty + 1 ? ty + 1 : e.y;

        const dx = e.x - closestX;
        const dy = e.y - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < rSq && distSq > 1e-10) {
          const dist = Math.sqrt(distSq);
          const overlap = r - dist;
          const nx = dx / dist;
          const ny = dy / dist;

          e.x += nx * overlap;
          e.y += ny * overlap;

          const vn = e.velX * nx + e.velY * ny;
          if (vn < 0) {
            e.velX -= nx * vn;
            e.velY -= ny * vn;
          }
        }
      }
    }
  }

  private normalizeAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
}
