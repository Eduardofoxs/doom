import { World } from '../engine/world';
import {
  BarrelEntity,
  BillboardSprite,
  DynamicLight,
  EnemyAnimOffset,
  EnemyArchetype,
  EnemyEntity,
  MapEnemySpawn,
  PickupKind,
  PlayerState,
  ProjectileKind,
  TextureId
} from '../types';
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
  onSpawnBloodBurst: (
    x: number,
    y: number,
    z: number,
    color: 'red' | 'violet' | 'green',
    count: number
  ) => void;
  onDropPickup: (x: number, y: number, kind: PickupKind) => void;
}

export class EnemyManager {
  readonly enemies: EnemyEntity[] = [];
  private readonly byId = new Map<number, EnemyEntity>();
  private killedCount = 0;

  constructor(spawns: readonly MapEnemySpawn[]) {
    this.reset(spawns);
  }

  reset(spawns: readonly MapEnemySpawn[]): void {
    this.enemies.length = 0;
    this.byId.clear();
    this.killedCount = 0;

    for (let i = 0; i < spawns.length; i++) {
      const sp = spawns[i];
      const spec = ENEMY_SPECS[sp.archetype];
      const entity: EnemyEntity = {
        id: i + 1,
        archetype: sp.archetype,
        x: sp.x,
        y: sp.y,
        zOffset: spec.floating ? 0.15 : 0,
        velX: 0,
        velY: 0,
        angle: sp.angle ?? Math.PI,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        radius: spec.radius,
        aiState: 'IDLE',
        stateTimer: 0,
        attackCooldown: 0.35 + (i % 5) * 0.12,
        attackDidFire: false,
        walkCycle: 0,
        painFlashTimer: 0,
        painTint: 'white',
        targetEnemyId: null,
        losCheckCooldown: (i % 6) * 0.03,
        aiSeed: i * 1.73
      };
      this.enemies.push(entity);
      this.byId.set(entity.id, entity);
    }
  }

  getEnemyById(id: number): EnemyEntity | undefined {
    return this.byId.get(id);
  }

  getKilledCount(): number {
    return this.killedCount;
  }

  getTotalCount(): number {
    return this.enemies.length;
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

      // Immediate room wakes unconditionally; farther rooms wake if sound has corridor line-of-sight
      if (dSq < 42 || this.hasLineOfSight(srcX, srcY, e.x, e.y, world)) {
        e.aiState = 'ALERT';
        e.stateTimer = 0.15 + Math.random() * 0.1;
        e.angle = Math.atan2(srcY - e.y, srcX - e.x);
      }
    }
  }

  /**
   * Applies damage, knockback, hitstun/PAIN chance, death transition & Infighting target switch!
   * Returns true if the hit killed the enemy.
   */
  damageEnemy(
    enemy: EnemyEntity,
    damage: number,
    knockDirX: number,
    knockDirY: number,
    knockForce: number,
    attacker: 'player' | EnemyEntity | 'barrel',
    callbacks: Pick<EnemyAttackCallbacks, 'onSpawnBloodBurst' | 'onDropPickup'>
  ): boolean {
    if (enemy.aiState === 'DEAD') return false;

    const spec = ENEMY_SPECS[enemy.archetype];

    // Classic DOOM rule: projectiles from the exact same demon species don't hurt each other (except Trooper bullets!)
    if (
      typeof attacker === 'object' &&
      attacker.archetype === enemy.archetype &&
      attacker.archetype !== 'trooper'
    ) {
      return false;
    }

    enemy.hp -= damage;
    enemy.painFlashTimer = 0.11;
    enemy.painTint = damage >= 30 ? 'white' : enemy.painTint === 'white' ? 'red' : 'white';

    // Apply physical knockback impulse (heavier tanks resist knockback)
    const massFactor = spec.maxHp >= 400 ? 0.32 : spec.maxHp >= 160 ? 0.58 : 1.0;
    enemy.velX += knockDirX * knockForce * massFactor;
    enemy.velY += knockDirY * knockForce * massFactor;

    // Wake up immediately if idle
    if (enemy.aiState === 'IDLE') {
      enemy.aiState = 'CHASE';
      enemy.stateTimer = 0;
    }

    // Classic Infighting: if hit by another enemy of a DIFFERENT archetype, turn and fight them!
    if (typeof attacker === 'object' && attacker.id !== enemy.id && attacker.aiState !== 'DEAD') {
      if (attacker.archetype !== enemy.archetype) {
        enemy.targetEnemyId = attacker.id;
      }
    } else if (attacker === 'player' && enemy.targetEnemyId !== null) {
      // Player aggro override chance if player shoots an infighting monster heavily
      if (Math.random() < 0.45) {
        enemy.targetEnemyId = null;
      }
    }

    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.aiState = 'DEAD';
      enemy.stateTimer = 0;
      enemy.targetEnemyId = null;
      this.killedCount++;

      callbacks.onSpawnBloodBurst(
        enemy.x,
        enemy.y,
        0.42 + enemy.zOffset,
        spec.bloodColor,
        24
      );

      if (spec.dropsPickup) {
        callbacks.onDropPickup(enemy.x, enemy.y, spec.dropsPickup);
      }
      return true;
    }

    // Probabilistic Pain/Hitstun state (interrupts enemy attack windup!)
    const effectivePainChance = damage >= 60 ? Math.min(1, spec.painChance + 0.35) : spec.painChance;
    if (Math.random() < effectivePainChance) {
      enemy.aiState = 'PAIN';
      enemy.stateTimer = spec.painDuration;
      enemy.attackDidFire = false;
    }

    return false;
  }

  /** Prevents the living player from walking through living enemies */
  resolvePlayerEnemyCollisions(player: PlayerState): void {
    if (player.isDead) return;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.aiState === 'DEAD') continue;

      const minDist = player.radius + e.radius;
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const dSq = dx * dx + dy * dy;

      if (dSq < minDist * minDist && dSq > 1e-8) {
        const d = Math.sqrt(dSq);
        const overlap = minDist - d;
        const nx = dx / d;
        const ny = dy / d;

        player.x += nx * overlap * 0.75;
        player.y += ny * overlap * 0.75;
        e.x -= nx * overlap * 0.25;
        e.y -= ny * overlap * 0.25;

        const vn = player.velX * nx + player.velY * ny;
        if (vn < 0) {
          player.velX -= nx * vn;
          player.velY -= ny * vn;
        }
      }
    }
  }

  /** Updates all enemy AI state machines, navigation, separation, attacks & animations */
  update(
    dt: number,
    elapsedSeconds: number,
    player: PlayerState,
    barrels: readonly BarrelEntity[],
    world: World,
    callbacks: EnemyAttackCallbacks
  ): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const spec = ENEMY_SPECS[e.archetype];

      if (e.painFlashTimer > 0) {
        e.painFlashTimer = Math.max(0, e.painFlashTimer - dt);
      }
      if (e.attackCooldown > 0) {
        e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      }

      // Floating vertical hover for Spectre, smooth fall to floor when DEAD
      if (spec.floating) {
        if (e.aiState === 'DEAD') {
          e.zOffset = Math.max(0, e.zOffset - dt * 0.55);
        } else {
          e.zOffset = 0.14 + Math.sin(elapsedSeconds * 2.6 + e.aiSeed) * 0.065;
        }
      }

      // --- STATE: DEAD ---
      if (e.aiState === 'DEAD') {
        e.stateTimer += dt;
        // Slide corpse momentum briefly to rest
        if (Math.abs(e.velX) > 0.01 || Math.abs(e.velY) > 0.01) {
          e.x += e.velX * dt;
          e.y += e.velY * dt;
          const damp = Math.max(0, 1 - dt * 9);
          e.velX *= damp;
          e.velY *= damp;
          this.resolveEnemyWallCollisions(e, world);
        }
        continue;
      }

      // --- STATE: PAIN (Hitstun) ---
      if (e.aiState === 'PAIN') {
        e.stateTimer -= dt;
        this.applyKnockbackAndSlide(e, dt, player, barrels, world);
        if (e.stateTimer <= 0) {
          e.aiState = 'CHASE';
          e.stateTimer = 0;
          e.attackCooldown = Math.min(e.attackCooldown, 0.28);
        }
        continue;
      }

      // Resolve current combat target (Rival Enemy for Infighting, or Player)
      const target = this.resolveTarget(e, player);

      // --- STATE: IDLE ---
      if (e.aiState === 'IDLE') {
        this.applyKnockbackAndSlide(e, dt, player, barrels, world);
        if (player.isDead) continue;

        e.losCheckCooldown -= dt;
        if (e.losCheckCooldown <= 0) {
          e.losCheckCooldown = 0.18;
          const dx = player.x - e.x;
          const dy = player.y - e.y;
          const distSq = dx * dx + dy * dy;

          if (distSq <= 380) {
            const toPlayerAngle = Math.atan2(dy, dx);
            const angleDiff = Math.abs(this.normalizeAngle(toPlayerAngle - e.angle));
            // 210-degree vision cone OR 3.0u 360-degree proximity sense
            if (distSq < 9.0 || angleDiff < 1.85) {
              if (this.hasLineOfSight(e.x, e.y, player.x, player.y, world)) {
                e.aiState = 'ALERT';
                e.stateTimer = 0.18;
                e.angle = toPlayerAngle;
              }
            }
          }
        }
        continue;
      }

      // --- STATE: ALERT ---
      if (e.aiState === 'ALERT') {
        e.stateTimer -= dt;
        if (target) {
          e.angle = Math.atan2(target.y - e.y, target.x - e.x);
        }
        if (e.stateTimer <= 0) {
          e.aiState = 'CHASE';
          e.stateTimer = 0;
          this.wakeNearbySquadmates(e);
        }
        continue;
      }

      // If no valid living target (e.g. player died and no infighting rival), return to idle stance
      if (!target) {
        e.aiState = 'IDLE';
        continue;
      }

      const toX = target.x - e.x;
      const toY = target.y - e.y;
      const dist = Math.hypot(toX, toY);
      const angleToTarget = Math.atan2(toY, toX);

      // --- STATE: ATTACK ---
      if (e.aiState === 'ATTACK') {
        e.stateTimer += dt;
        e.angle = angleToTarget;

        // Apply slight lunge momentum for Demon Beast during bite
        if (e.archetype === 'demon' && !e.attackDidFire) {
          e.velX = Math.cos(angleToTarget) * spec.speed * 1.15;
          e.velY = Math.sin(angleToTarget) * spec.speed * 1.15;
        } else {
          e.velX *= Math.max(0, 1 - dt * 10);
          e.velY *= Math.max(0, 1 - dt * 10);
        }
        this.applyKnockbackAndSlide(e, dt, player, barrels, world);

        if (!e.attackDidFire && e.stateTimer >= spec.windupSec) {
          e.attackDidFire = true;
          this.executeAttackStrike(e, spec, target, dist, angleToTarget, callbacks);
        }

        if (e.stateTimer >= spec.windupSec + spec.recoverSec) {
          e.aiState = 'CHASE';
          e.stateTimer = 0;
          e.attackDidFire = false;
          e.attackCooldown = spec.cooldownSec * (0.82 + Math.random() * 0.38);
        }
        continue;
      }

      // --- STATE: CHASE ---
      e.angle = angleToTarget;

      // Check if ready to enter ATTACK state
      const inMelee = spec.meleeRange > 0 && dist <= spec.meleeRange;
      const inRanged = dist <= spec.attackRange && e.attackCooldown <= 0;

      if ((inMelee || inRanged) && this.hasLineOfSight(e.x, e.y, target.x, target.y, world)) {
        // Ranged monsters keep moving occasionally at medium-far range instead of turret-locking
        if (inMelee || Math.random() < 0.85) {
          e.aiState = 'ATTACK';
          e.stateTimer = 0;
          e.attackDidFire = false;
          continue;
        } else {
          e.attackCooldown = 0.25;
        }
      }

      // Compute obstacle-avoiding chase direction + tactical weave + soft enemy separation
      let moveAngle = this.steerAroundCorners(e, angleToTarget, world);

      // Ranged enemies weave slightly left/right so firefights feel dynamic
      if (e.archetype !== 'demon' && dist > 2.6) {
        moveAngle += Math.sin(elapsedSeconds * 2.1 + e.aiSeed) * 0.34;
      }

      // Maintain comfortable firing distance if Trooper is already very close
      const speedMult = e.archetype === 'trooper' && dist < 2.3 ? 0.35 : 1.0;

      let wishVX = Math.cos(moveAngle) * spec.speed * speedMult;
      let wishVY = Math.sin(moveAngle) * spec.speed * speedMult;

      // Soft separation spring force so enemies never stack on top of each other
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
      e.walkCycle = (e.walkCycle + dt * spec.speed * 2.4) % 1;
    }
  }

  /** Appends all living enemies and persistent floor corpses + telegraph dynamic lights */
  appendRenderEntities(
    outBillboards: BillboardSprite[],
    outLights: DynamicLight[]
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
            // Emit warning glow light around monster charging its attack!
            outLights.push({
              x: e.x,
              y: e.y,
              radius: e.archetype === 'hellknight' ? 4.8 : 3.4,
              intensity: 7
            });
          } else {
            anim = EnemyAnimOffset.ATK_FIRE;
            fullBright = e.archetype !== 'demon';
          }
          break;
        case 'PAIN':
          anim = EnemyAnimOffset.PAIN;
          break;
        case 'DEAD':
          if (e.stateTimer < 0.16) anim = EnemyAnimOffset.DEATH_0;
          else if (e.stateTimer < 0.34) anim = EnemyAnimOffset.DEATH_1;
          else anim = EnemyAnimOffset.CORPSE;
          break;
      }

      const tintMode =
        e.painFlashTimer > 0 && e.aiState !== 'DEAD' ? e.painTint : 'none';

      outBillboards.push({
        x: e.x,
        y: e.y,
        zOffset: e.zOffset,
        scale: spec.scale,
        spriteId: getEnemySpriteId(e.archetype, anim),
        fullBright,
        tintMode
      });
    }
  }

  /** Fast DDA line-of-sight check (passes through see-through GRATE_WALL, blocked by walls/closed doors) */
  hasLineOfSight(x0: number, y0: number, x1: number, y1: number, world: World): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const maxDist = Math.hypot(dx, dy);
    if (maxDist < 0.05) return true;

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

    for (let step = 0; step < 48; step++) {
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
      const wall = map.wallGrid[idx];
      if (wall === TextureId.NONE || wall === TextureId.GRATE_WALL) continue;

      if (wall === TextureId.ARMORED_DOOR) {
        const door = world.getDoorAtIndex(idx);
        if (door && door.openOffset >= 0.55) continue;
      }
      return false;
    }

    return true;
  }

  private executeAttackStrike(
    e: EnemyEntity,
    spec: (typeof ENEMY_SPECS)[EnemyArchetype],
    target: { kind: 'player'; x: number; y: number } | { kind: 'enemy'; enemy: EnemyEntity; x: number; y: number },
    dist: number,
    angleToTarget: number,
    callbacks: EnemyAttackCallbacks
  ): void {
    // 1. Check close-quarters melee strike first (Imp claw, Demon bite, Spectre bite, Hell Knight slam)
    if (spec.meleeRange > 0 && dist <= spec.meleeRange + 0.32) {
      if (target.kind === 'player') {
        callbacks.onEnemyMeleePlayer(e, spec.meleeDamage, spec.displayName);
      } else {
        const kx = Math.cos(angleToTarget);
        const ky = Math.sin(angleToTarget);
        this.damageEnemy(target.enemy, spec.meleeDamage, kx, ky, 3.2, e, callbacks);
      }
      return;
    }

    // 2. Ranged attacks by archetype
    switch (e.archetype) {
      case 'trooper': {
        const spread = (Math.random() - 0.5) * 0.11;
        callbacks.onEnemyHitscan(e, angleToTarget + spread, spec.rangedDamage, spec.displayName);
        break;
      }
      case 'imp': {
        callbacks.onEnemyProjectile(e, 'imp_fireball', angleToTarget, 8.2, spec.rangedDamage);
        break;
      }
      case 'spectre': {
        callbacks.onEnemyProjectile(e, 'spectre_orb', angleToTarget, 9.8, spec.rangedDamage);
        break;
      }
      case 'hellknight': {
        // Devastating 3-bolt emerald hellfire fan burst!
        for (const offset of [-0.13, 0, 0.13]) {
          callbacks.onEnemyProjectile(
            e,
            'hell_bolt',
            angleToTarget + offset,
            10.6,
            spec.rangedDamage
          );
        }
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

  private wakeNearbySquadmates(leader: EnemyEntity): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const ally = this.enemies[i];
      if (ally.aiState !== 'IDLE') continue;
      const dSq = (ally.x - leader.x) ** 2 + (ally.y - leader.y) ** 2;
      if (dSq <= 14.0) {
        ally.aiState = 'ALERT';
        ally.stateTimer = 0.12 + Math.random() * 0.12;
      }
    }
  }

  /** Probes whiskers ahead when direct path hits a wall/grate so enemies steer smoothly around corners */
  private steerAroundCorners(e: EnemyEntity, desiredAngle: number, world: World): number {
    const probeDist = e.radius + 0.62;
    const fx = e.x + Math.cos(desiredAngle) * probeDist;
    const fy = e.y + Math.sin(desiredAngle) * probeDist;

    if (!world.isSolidForBody(fx | 0, fy | 0)) {
      return desiredAngle;
    }

    for (let i = 0; i < WHISKER_ANGLES.length; i++) {
      const candidate = desiredAngle + WHISKER_ANGLES[i];
      const wx = e.x + Math.cos(candidate) * probeDist;
      const wy = e.y + Math.sin(candidate) * probeDist;
      if (!world.isSolidForBody(wx | 0, wy | 0)) {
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

    // Collide against intact barrels
    for (let i = 0; i < barrels.length; i++) {
      const b = barrels[i];
      if (b.status !== 'intact' && b.status !== 'detonating') continue;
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

    // Collide against living player
    if (!player.isDead) {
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

      for (let i = 0; i < COLLISION_NEIGHBORS.length; i++) {
        const tx = cellX + COLLISION_NEIGHBORS[i][0];
        const ty = cellY + COLLISION_NEIGHBORS[i][1];
        if (!world.isSolidForBody(tx, ty)) continue;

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
