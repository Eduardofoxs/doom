import { ProceduralSoundEngine } from '../audio/soundEngine';
import { PLAYER_BODY_HEIGHT, World } from '../engine/world';
import { BossController, BossHudInfo } from '../entities/bossController';
import {
  classifyEnemyHitZone,
  ENEMY_SPECS,
  EnemyHitZone,
  getHitZoneDamageMultiplier
} from '../entities/enemyDefs';
import { EnemyAttackCallbacks, EnemyManager } from '../entities/enemyManager';
import {
  BarrelEntity,
  BillboardSprite,
  DamageDirection,
  DevFlags,
  DifficultyProfile,
  DynamicLight,
  EnemyEntity,
  HorrorPropEntity,
  HorrorPropKind,
  InputSnapshot,
  LevelMap,
  PickupEntity,
  PickupKind,
  PlayerState,
  ProjectileEntity,
  ProjectileKind,
  ScreenFxState,
  SpriteId,
  TextureId,
  VisorBloodDrop,
  WeaponId,
  WeaponRuntimeState,
  WorldMutationEvent
} from '../types';
import { DIFFICULTY_PROFILES } from '../ui/saveSystem';
import { ParticleSystem25D } from './particles';
import {
  ALL_WEAPON_IDS,
  consumeAmmo,
  createInitialWeaponRuntime,
  hasEnoughAmmo,
  WEAPON_SPECS
} from './weapons';

const PICKUP_RADIUS = 0.68;
const BARREL_RADIUS = 0.31;
const BARREL_INITIAL_HP = 30;
const BARREL_SPLASH_RADIUS = 4.45;
const BARREL_MAX_ENEMY_DAMAGE = 120;
const BARREL_MAX_PLAYER_DAMAGE = 68;
const BFG_CHARGE_DURATION = 0.38;

interface TransientPointLight {
  x: number;
  y: number;
  radius: number;
  intensity: number;
  life: number;
  maxLife: number;
}

export class CombatManager {
  weaponState: WeaponRuntimeState;
  readonly particles: ParticleSystem25D;
  readonly screenFx: ScreenFxState;
  readonly bossController = new BossController();
  bossHudInfo: BossHudInfo = {
    visible: false,
    name: 'OVERLORD MALAKOR',
    phase: 1,
    phaseLabel: '',
    hp: 0,
    maxHp: 1,
    isDying: false,
    furyPulse: 0,
    ambientBias: 0
  };
  activeFloorHazard: 'lava' | 'acid' | null = null;

  private readonly enemies: EnemyManager;
  private currentMap: LevelMap;
  private readonly pickups: PickupEntity[] = [];
  private readonly barrels: BarrelEntity[] = [];
  private readonly projectiles: ProjectileEntity[] = [];
  private readonly transientLights: TransientPointLight[] = [];
  private mapProps: HorrorPropEntity[] = [];
  private nextPropId = 1;

  private readonly frameBillboards: BillboardSprite[] = [];
  private readonly frameLights: DynamicLight[] = [];
  private readonly billboardPool: BillboardSprite[] = [];
  private readonly lightPool: DynamicLight[] = [];
  private billboardCursor = 0;
  private lightCursor = 0;

  private readonly worldRayOut: {
    hit: boolean;
    surface: 'wall' | 'floor' | 'ceiling' | 'none';
    dist: number;
    x: number;
    y: number;
    z: number;
    normX: number;
    normY: number;
  } = {
    hit: false,
    surface: 'none',
    dist: 0,
    x: 0,
    y: 0,
    z: 0,
    normX: 0,
    normY: 0
  };
  private flatHitSurface: 'floor' | 'ceiling' = 'floor';
  private flatHitDist = 0;
  private flatHitZ = 0;

  private nextProjId = 1;
  private nextPickupId = 1;
  private mapItemsTotal = 0;
  private mapItemsCollected = 0;
  private hazardTickTimer = 0;
  private volcanicUpdraftCooldown = 0;
  private readonly mutationEvents: WorldMutationEvent[] = [];
  private sound: ProceduralSoundEngine | null = null;
  private difficulty: DifficultyProfile = DIFFICULTY_PROFILES.veteran;
  private devFlags: DevFlags = {
    godMode: false,
    infiniteAmmo: false,
    noclip: false
  };

  private onBossVictoryCallback?: () => void;

  constructor(
    map: LevelMap,
    enemies: EnemyManager,
    isLittleEndian: boolean,
    onBossVictory?: () => void
  ) {
    this.enemies = enemies;
    this.currentMap = map;
    this.onBossVictoryCallback = onBossVictory;
    this.weaponState = createInitialWeaponRuntime(WeaponId.PISTOL);
    this.particles = new ParticleSystem25D(isLittleEndian);
    this.screenFx = {
      shakeTimer: 0,
      shakeMagnitude: 0,
      pickupFlash: 0,
      damageFlash: 0,
      damageDir: 'none',
      bfgFlash: 0,
      hitmarkerTimer: 0,
      hitmarkerCrit: false,
      headshotBannerTimer: 0,
      weaponGrinTimer: 0,
      ouchTimer: 0,
      flashlightPower: 1.0,
      visorDrops: []
    };

    this.reset(map, WeaponId.PISTOL);
  }

  /** Resets level entities while optionally keeping the player's currently equipped weapon across sectors */
  reset(map: LevelMap, equippedWeapon: WeaponId = WeaponId.PISTOL): void {
    this.currentMap = map;
    this.weaponState = createInitialWeaponRuntime(equippedWeapon);
    this.bossController.reset();
    this.bossHudInfo = {
      visible: false,
      name: 'OVERLORD MALAKOR',
      phase: 1,
      phaseLabel: '',
      hp: 0,
      maxHp: 1,
      isDying: false,
      furyPulse: 0,
      ambientBias: 0
    };
    this.activeFloorHazard = null;
    this.hazardTickTimer = 0;
    this.volcanicUpdraftCooldown = 0;
    this.mutationEvents.length = 0;

    this.particles.clear();
    this.projectiles.length = 0;
    this.transientLights.length = 0;
    this.pickups.length = 0;
    this.barrels.length = 0;
    this.nextProjId = 1;
    this.nextPickupId = 1;
    this.mapItemsTotal = 0;
    this.mapItemsCollected = 0;

    this.screenFx.shakeTimer = 0;
    this.screenFx.shakeMagnitude = 0;
    this.screenFx.pickupFlash = 0;
    this.screenFx.damageFlash = 0;
    this.screenFx.damageDir = 'none';
    this.screenFx.bfgFlash = 0;
    this.screenFx.hitmarkerTimer = 0;
    this.screenFx.hitmarkerCrit = false;
    this.screenFx.headshotBannerTimer = 0;
    this.screenFx.weaponGrinTimer = 0;
    this.screenFx.ouchTimer = 0;
    this.screenFx.flashlightPower = 1.0;
    this.screenFx.visorDrops.length = 0;
    this.nextPropId = 1;
    this.mapProps = map.props
      ? map.props.map((mp, idx) => ({
          id: this.nextPropId++,
          x: mp.x,
          y: mp.y,
          z: this.sampleMapFloorZ(mp.x, mp.y),
          kind: mp.kind,
          angle: (idx * 2.39996 + mp.x * 1.17 + mp.y * 0.83) % (Math.PI * 2)
        }))
      : [];

    for (let i = 0; i < map.pickups.length; i++) {
      const p = map.pickups[i];
      this.spawnPickupEntity(p.x, p.y, p.kind, true, this.sampleMapFloorZ(p.x, p.y));
    }

    for (let i = 0; i < map.barrels.length; i++) {
      const b = map.barrels[i];
      this.barrels.push({
        id: i + 1,
        x: b.x,
        y: b.y,
        z: this.sampleMapFloorZ(b.x, b.y),
        radius: BARREL_RADIUS,
        hp: BARREL_INITIAL_HP,
        status: 'intact',
        timer: 0,
        hitFlashTimer: 0
      });
    }
  }

  private sampleMapFloorZ(x: number, y: number): number {
    const map = this.currentMap;
    if (!map || !map.floorHeightGrid) return 0;
    const gx = Math.max(0, Math.min(map.width - 1, x | 0));
    const gy = Math.max(0, Math.min(map.height - 1, y | 0));
    return map.floorHeightGrid[(gy << map.widthShift) + gx] ?? 0;
  }

  getMapItemsCollected(): number {
    return this.mapItemsCollected;
  }

  getMapItemsTotal(): number {
    return this.mapItemsTotal;
  }

  getBillboards(): readonly BillboardSprite[] {
    return this.frameBillboards;
  }

  getDynamicLights(): readonly DynamicLight[] {
    return this.frameLights;
  }

  getBarrels(): readonly BarrelEntity[] {
    return this.barrels;
  }

  getPickups(): readonly PickupEntity[] {
    return this.pickups;
  }

  getMapProps(): readonly HorrorPropEntity[] {
    return this.mapProps;
  }

  getProjectiles(): readonly ProjectileEntity[] {
    return this.projectiles;
  }

  /** Connects shared Developer Mode flags (default all false -> 100% standard gameplay) */
  setDevFlags(flags: DevFlags): void {
    this.devFlags = flags;
  }

  getDevFlags(): DevFlags {
    return this.devFlags;
  }

  setSoundEngine(sound: ProceduralSoundEngine): void {
    this.sound = sound;
  }

  setDifficulty(profile: DifficultyProfile): void {
    this.difficulty = profile;
  }

  /** Injects persistent arterial blood droplets directly onto the player's HUD visor (e.g. Boss Intro Cinematic) */
  injectVisorBloodDrops(drops: readonly VisorBloodDrop[]): void {
    for (let i = 0; i < drops.length; i++) {
      if (this.screenFx.visorDrops.length >= 22) {
        this.screenFx.visorDrops.shift();
      }
      this.screenFx.visorDrops.push({ ...drops[i] });
    }
  }

  /** Rebuilds 3D props/pickups/barrels during scripted cinematics while optionally hiding 3D enemies */
  refreshCinematicRenderQueues(elapsedSeconds: number, includeEnemies: boolean): void {
    this.rebuildRenderQueues(elapsedSeconds, includeEnemies);
  }

  /**
   * Stages Corporal Mateo Reyes's 3D severed remains on the Cathedral floor and positions/alerts
   * Overlord Malakor into active combat right as Act 4 transitions back to live 3D gameplay.
   */
  stageBossCinematicAftermath(world: World): void {
    const goreX = 16.0;
    const goreY = 10.35;
    const goreZ = world.getFloorHeight(goreX, goreY);

    this.mapProps.push(
      {
        id: this.nextPropId++,
        x: goreX,
        y: goreY,
        z: goreZ,
        kind: 'blood_pool',
        angle: 0.42,
        isMateoAftermath: true
      },
      {
        id: this.nextPropId++,
        x: goreX - 0.34,
        y: goreY + 0.14,
        z: goreZ,
        kind: 'gib_pile',
        angle: 1.85,
        isMateoAftermath: true
      },
      {
        id: this.nextPropId++,
        x: goreX + 0.32,
        y: goreY + 0.2,
        z: goreZ,
        kind: 'gib_pile',
        angle: -1.12,
        isMateoAftermath: true
      },
      {
        id: this.nextPropId++,
        x: goreX - 0.22,
        y: goreY - 0.14,
        z: goreZ,
        kind: 'marine_gear',
        angle: -Math.PI * 0.42,
        isMateoAftermath: true
      }
    );
    this.particles.spawnGoreGibs(goreX, goreY, goreZ + 0.36, 'red', 24);

    const boss = this.enemies.getBoss();
    if (boss && boss.aiState !== 'DEAD') {
      const bx = 16.0;
      const by = 14.35;
      const bz = world.getFloorHeight(bx, by);
      boss.x = bx;
      boss.y = by;
      boss.floorZ = bz;
      boss.zOffset = bz;
      boss.vz = 0;
      boss.velX = 0;
      boss.velY = 0;
      boss.angle = -Math.PI * 0.5;
      boss.aiState = 'CHASE';
      boss.stateTimer = 0;
      boss.attackCooldown = 0.85;
    }
  }

  getDifficulty(): DifficultyProfile {
    return this.difficulty;
  }

  /** Instantly eliminates all living standard enemies in the current sector (leaves Overlord Malakor intact) */
  killAllNonBossEnemies(): { killed: number; bossAlive: boolean } {
    let killed = 0;
    let bossAlive = false;

    const cb = {
      onSpawnBloodBurst: (
        x: number,
        y: number,
        z: number,
        color: 'red' | 'violet' | 'green',
        count: number
      ) => {
        this.particles.spawnBloodSplatter(x, y, z, color, count);
      },
      onDropPickup: (x: number, y: number, kind: PickupKind, floorZ?: number) => {
        this.spawnPickupEntity(x, y, kind, false, floorZ);
      }
    };

    const list = this.enemies.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.aiState === 'DEAD') continue;
      if (e.isBoss) {
        bossAlive = true;
        continue;
      }
      this.enemies.damageEnemy(e, e.hp + 9999, 0, 0, 0, 'player', cb);
      killed++;
    }

    if (killed > 0) {
      this.screenFx.hitmarkerTimer = 0.22;
    }

    return { killed, bossAlive };
  }

  /** Deals a percentage chunk of max HP directly to Overlord Malakor to test multi-phase transitions */
  damageBossByFraction(fraction: number): {
    status: 'no_boss' | 'already_dead' | 'damaged';
    hp?: number;
    maxHp?: number;
    killed?: boolean;
  } {
    const boss = this.enemies.getBoss();
    if (!boss) return { status: 'no_boss' };
    if (boss.aiState === 'DEAD') return { status: 'already_dead' };

    const dmg = Math.max(1, Math.ceil(boss.maxHp * fraction));
    const cb = {
      onSpawnBloodBurst: (
        x: number,
        y: number,
        z: number,
        color: 'red' | 'violet' | 'green',
        count: number
      ) => {
        this.particles.spawnBloodSplatter(x, y, z, color, count);
      },
      onDropPickup: (x: number, y: number, kind: PickupKind, floorZ?: number) => {
        this.spawnPickupEntity(x, y, kind, false, floorZ);
      }
    };

    this.enemies.damageEnemy(boss, dmg, 0, 0, 0, 'player', cb);
    this.screenFx.hitmarkerTimer = 0.22;
    this.addShake(0.28, 0.16);

    return {
      status: 'damaged',
      hp: Math.max(0, Math.ceil(boss.hp)),
      maxHp: boss.maxHp,
      killed: boss.hp <= 0
    };
  }

  resolveEntityCollisions(player: PlayerState): void {
    if (player.isDead) return;

    const minDist = player.radius + BARREL_RADIUS;
    const minDistSq = minDist * minDist;

    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.status !== 'intact' && b.status !== 'detonating') continue;
      if (player.z > b.z + 0.74 || b.z > player.z + PLAYER_BODY_HEIGHT) continue;

      const dx = player.x - b.x;
      const dy = player.y - b.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < minDistSq && dSq > 1e-8) {
        const d = Math.sqrt(dSq);
        const overlap = minDist - d;
        const nx = dx / d;
        const ny = dy / d;
        player.x += nx * overlap;
        player.y += ny * overlap;

        const vn = player.velX * nx + player.velY * ny;
        if (vn < 0) {
          player.velX -= nx * vn;
          player.velY -= ny * vn;
        }
      }
    }

    this.enemies.resolvePlayerEnemyCollisions(player);
  }

  update(
    dt: number,
    elapsedSeconds: number,
    input: InputSnapshot,
    player: PlayerState,
    world: World
  ): string | null {
    let toastMessage: string | null = null;

    if (!player.isDead) {
      // 1. Collect floating pickups (weapons, medkits, armor, ammo, keycards)
      const pickupMsg = this.updatePickups(player);
      if (pickupMsg) toastMessage = pickupMsg;

      // 2. Periodic environmental floor hazard check (Lava & Radioactive Acid)
      const hazardMsg = this.updateEnvironmentalHazards(dt, player, world);
      if (hazardMsg && !toastMessage) toastMessage = hazardMsg;

      // 3. Weapon selection & lower/raise animation
      const switchMsg = this.updateWeaponSelection(dt, input, player);
      if (switchMsg && !toastMessage) toastMessage = switchMsg;

      // 4. Weapon firing
      const fireMsg = this.updateWeaponFiring(dt, input, player, world);
      if (fireMsg && !toastMessage) toastMessage = fireMsg;
    } else {
      this.activeFloorHazard = null;
      this.weaponState.switchOffset = Math.min(1, this.weaponState.switchOffset + dt * 4.5);
      this.weaponState.muzzleTimer = 0;
      this.weaponState.sawCutting = false;
      this.weaponState.bfgCharging = false;
    }

    // 5. Advance Enemy AI & Multi-Phase Overlord Malakor Boss Controller
    const enemyCallbacks: EnemyAttackCallbacks = {
      onEnemyHitscan: (attacker, angle, damage, attackerName) => {
        this.fireEnemyHitscan(attacker, angle, damage, attackerName, player, world);
      },
      onEnemyProjectile: (attacker, kind, angle, speed, damage) => {
        this.spawnEnemyProjectile(attacker, kind, angle, speed, damage, player);
      },
      onEnemyMeleePlayer: (attacker, damage, attackerName) => {
        this.applyPlayerDamage(player, damage, attacker.x, attacker.y, 2.8, attackerName);
      },
      onBossRangedAttack: (boss, angleToTarget) => {
        this.bossController.executeBossVolley(boss, angleToTarget, {
          onFireProjectile: (b, kind, ang, spd, dmg) => {
            const scaledDmg = Math.max(1, Math.round(dmg * this.difficulty.enemyDamageMult));
            this.spawnEnemyProjectile(b, kind, ang, spd, scaledDmg, player);
          }
        });
      },
      onSpawnBloodBurst: (x, y, z, color, count) => {
        this.particles.spawnBloodSplatter(x, y, z, color, count);
      },
      onSpawnGibBurst: (x, y, z, color) => {
        this.particles.spawnGoreGibs(x, y, z, color, 20);
      },
      onDropPickup: (x, y, kind, floorZ) => {
        this.spawnPickupEntity(x, y, kind, false, floorZ);
      }
    };

    this.enemies.update(dt, elapsedSeconds, player, this.barrels, world, enemyCallbacks);

    this.bossHudInfo = this.bossController.update(
      dt,
      elapsedSeconds,
      this.enemies,
      player,
      world,
      {
        onFireProjectile: (b, kind, ang, spd, dmg) => {
          const scaledDmg = Math.max(1, Math.round(dmg * this.difficulty.enemyDamageMult));
          this.spawnEnemyProjectile(b, kind, ang, spd, scaledDmg, player);
        },
        onBossExplosionFx: (bx, by, bz, isFinal) => {
          this.sound?.playBossExplosion(isFinal);
          this.particles.spawnBarrelExplosion(bx, by, bz);
          if (isFinal) {
            this.particles.spawnBfgNova(bx, by, bz + 0.5);
            this.screenFx.bfgFlash = 0.95;
            this.addShake(1.4, 0.6);
            this.spawnTransientLight(bx, by, 16, 22, 0.7);
          } else {
            this.addShake(0.65, 0.24);
            this.spawnTransientLight(bx, by, 9.5, 16, 0.28);
          }
        },
        onBossPhaseRoar: (phase) => {
          this.sound?.playBossRoar(phase);
        },
        onSeismicTelegraph: (duration, intensity) => {
          this.sound?.playSeismicRumble(duration, intensity);
          this.addShake(0.22 * intensity, Math.min(0.45, duration * 0.35));
        },
        onShockwaveUnleashed: (sx, sy, sz) => {
          this.sound?.playAbyssalShockwavePulse();
          this.addShake(0.82, 0.48);
          this.spawnTransientLight(sx, sy, 14.5, 20, 0.42);
          this.particles.spawnObsidianShatter(sx, sy, sz + 0.12, false);
        },
        onPenumbraRepositionFx: (fromX, fromY, fromZ, toX, toY, toZ) => {
          this.particles.spawnObsidianShatter(fromX, fromY, fromZ + 0.55, false);
          this.particles.spawnArenaCrackSparks(toX, toY, toZ + 0.35, true);
          this.spawnTransientLight(toX, toY, 7.5, 14, 0.32);
          this.addShake(0.32, 0.22);
        },
        onToast: (msg) => {
          toastMessage = msg;
        },
        onBossDefeatedVictory: () => {
          this.onBossVictoryCallback?.();
        }
      },
      (sx, sy) => world.getFloorHeight(sx, sy)
    );

    // 5.5 Advance real-time Level 4 dynamic 3D arena mutations, monolith detonations & abyssal shockwaves
    this.updateDynamicArenaCombat(dt, player, world, enemyCallbacks);

    // 6. Advance flying 2.5D projectiles
    this.updateProjectiles(dt, player, world, enemyCallbacks);

    // 7. Advance barrels & chain-reaction explosions
    this.updateBarrels(dt, player, world, enemyCallbacks);

    // 8. Advance 2.5D particles & transient dynamic lights
    this.particles.update(dt, world);
    this.updateScreenFxAndLights(dt, elapsedSeconds, player);

    // 9. Assemble visible billboards & active dynamic lights
    this.rebuildRenderQueues(elapsedSeconds);

    return toastMessage;
  }

  private updateEnvironmentalHazards(
    dt: number,
    player: PlayerState,
    world: World
  ): string | null {
    if (this.devFlags.godMode) {
      this.activeFloorHazard = null;
      this.hazardTickTimer = 0;
      return null;
    }

    const hazard = world.sampleFloorHazard(player.x, player.y, player.z);
    this.activeFloorHazard = hazard;
    if (!hazard) {
      this.hazardTickTimer = Math.max(0, this.hazardTickTimer - dt * 2);
      return null;
    }

    this.hazardTickTimer += dt;
    const interval = hazard === 'lava' ? 0.48 : 0.58;
    if (this.hazardTickTimer >= interval) {
      this.hazardTickTimer = 0;
      const baseDmg = hazard === 'lava' ? 15 : 8;
      const dmg = Math.max(1, Math.round(baseDmg * this.difficulty.enemyDamageMult));
      const label =
        hazard === 'lava' ? 'MAGMA INCANDESCENTE' : 'LODO ÃCIDO RADIACTIVO';
      this.applyPlayerDamage(player, dmg, player.x, player.y, 0, label);
      return `âš  PELIGRO AMBIENTAL: ${label} âš `;
    }
    return null;
  }

  private spawnPickupEntity(
    x: number,
    y: number,
    kind: PickupKind,
    fromMap: boolean,
    baseZ?: number
  ): void {
    const id = this.nextPickupId++;
    if (fromMap) {
      this.mapItemsTotal++;
    }
    this.pickups.push({
      id,
      x,
      y,
      baseZ: baseZ ?? this.sampleMapFloorZ(x, y),
      kind,
      spriteId: this.pickupKindToSprite(kind),
      collected: false,
      bobSeed: id * 1.37,
      fromMap
    });
  }

  private updateWeaponSelection(
    dt: number,
    input: InputSnapshot,
    player: PlayerState
  ): string | null {
    const ws = this.weaponState;
    let msg: string | null = null;

    if (input.weaponSlotSelect !== null) {
      const target = input.weaponSlotSelect as WeaponId;
      if (ALL_WEAPON_IDS.includes(target)) {
        if (player.unlockedWeapons[target]) {
          this.requestWeaponSwitch(target, player);
        } else {
          msg = `ARMA [${target}] NO DESBLOQUEADA AÃšN`;
        }
      }
    } else if (input.weaponCycleDelta !== 0) {
      const dir = input.weaponCycleDelta > 0 ? 1 : -1;
      const baseWeapon = ws.pendingWeapon ?? ws.activeWeapon;
      let idx = ALL_WEAPON_IDS.indexOf(baseWeapon);
      for (let step = 0; step < ALL_WEAPON_IDS.length; step++) {
        idx = (idx + dir + ALL_WEAPON_IDS.length) % ALL_WEAPON_IDS.length;
        const candidate = ALL_WEAPON_IDS[idx];
        if (player.unlockedWeapons[candidate]) {
          this.requestWeaponSwitch(candidate, player);
          break;
        }
      }
    }

    const switchSpeed = 5.4;
    if (ws.switchPhase === 'lowering') {
      ws.switchOffset += switchSpeed * dt;
      ws.bfgCharging = false;
      ws.bfgChargeTimer = 0;
      ws.sawCutting = false;
      if (ws.switchOffset >= 1) {
        ws.switchOffset = 1;
        if (ws.pendingWeapon !== null) {
          ws.activeWeapon = ws.pendingWeapon;
          player.activeWeaponSlot = ws.activeWeapon;
          ws.pendingWeapon = null;
          msg = `${WEAPON_SPECS[ws.activeWeapon].name} EQUIPADA`;
        }
        ws.switchPhase = 'raising';
      }
    } else if (ws.switchPhase === 'raising') {
      ws.switchOffset -= switchSpeed * dt;
      if (ws.switchOffset <= 0) {
        ws.switchOffset = 0;
        ws.switchPhase = 'ready';
      }
    }

    return msg;
  }

  private requestWeaponSwitch(target: WeaponId, player: PlayerState): void {
    const ws = this.weaponState;
    if (target === (ws.pendingWeapon ?? ws.activeWeapon)) return;
    if (!player.unlockedWeapons[target]) return;

    ws.pendingWeapon = target;
    if (ws.switchPhase === 'ready' || ws.switchPhase === 'raising') {
      ws.switchPhase = 'lowering';
      this.sound?.playWeaponSwitch();
    }
  }

  private autoSwitchOnEmptyAmmo(player: PlayerState): string | null {
    const preference: WeaponId[] = [
      WeaponId.PLASMA,
      WeaponId.CHAINGUN,
      WeaponId.SHOTGUN,
      WeaponId.PISTOL,
      WeaponId.CHAINSAW
    ];
    for (const wid of preference) {
      if (player.unlockedWeapons[wid] && hasEnoughAmmo(WEAPON_SPECS[wid], player.ammo)) {
        this.requestWeaponSwitch(wid, player);
        return `SIN MUNICIÃ“N // CAMBIANDO A ${WEAPON_SPECS[wid].shortName}`;
      }
    }
    return 'SIN MUNICIÃ“N';
  }

  private updateWeaponFiring(
    dt: number,
    input: InputSnapshot,
    player: PlayerState,
    world: World
  ): string | null {
    const ws = this.weaponState;
    const spec = WEAPON_SPECS[ws.activeWeapon];

    ws.cooldownTimer = Math.max(0, ws.cooldownTimer - dt);
    ws.muzzleTimer = Math.max(0, ws.muzzleTimer - dt);
    ws.recoil = Math.max(0, ws.recoil - dt * 4.5);

    if (ws.activeWeapon === WeaponId.SHOTGUN && ws.cooldownTimer > 0.08 && ws.muzzleTimer <= 0) {
      ws.pumpProgress = Math.min(1, ws.cooldownTimer / (spec.fireInterval * 0.72));
    } else {
      ws.pumpProgress = 0;
    }

    if (ws.activeWeapon === WeaponId.CHAINSAW) {
      ws.sawBuzzPhase += dt * (input.fireHeld ? 2.6 : 1.0);
      if (!input.fireHeld) ws.sawCutting = false;
    } else {
      ws.sawCutting = false;
    }

    const wantFire = input.fireJustPressed || (spec.automatic && input.fireHeld);
    if (ws.activeWeapon !== WeaponId.CHAINGUN || !wantFire) {
      ws.heat = Math.max(0, ws.heat - dt * 0.42);
    }

    if (ws.switchPhase !== 'ready') return null;

    if (ws.bfgCharging) {
      ws.bfgChargeTimer -= dt;
      this.addShake(0.18, 0.05);
      if (ws.bfgChargeTimer <= 0) {
        ws.bfgCharging = false;
        this.dischargeBfg(player, world);
      }
      return null;
    }

    if (!wantFire || ws.cooldownTimer > 0) return null;

    if (!this.devFlags.infiniteAmmo && !hasEnoughAmmo(spec, player.ammo)) {
      if (input.fireJustPressed) {
        return this.autoSwitchOnEmptyAmmo(player);
      }
      return null;
    }

    if (spec.id === WeaponId.BFG) {
      if (!this.devFlags.infiniteAmmo) {
        consumeAmmo(spec, player.ammo);
      }
      ws.bfgCharging = true;
      ws.bfgChargeTimer = BFG_CHARGE_DURATION;
      ws.cooldownTimer = spec.fireInterval;
      this.sound?.playBfgCharge();
      this.enemies.alertBySound(player.x, player.y, 12, world);
      return null;
    }

    if (!this.devFlags.infiniteAmmo) {
      consumeAmmo(spec, player.ammo);
    }
    ws.cooldownTimer = spec.fireInterval;
    ws.muzzleTimer = spec.id === WeaponId.CHAINSAW ? 0.05 : 0.075;
    ws.recoil = Math.min(1.25, spec.recoilKick);
    player.muzzleFlash = 1.0;

    this.enemies.alertBySound(
      player.x,
      player.y,
      spec.id === WeaponId.CHAINSAW ? 6.5 : 13.2,
      world
    );

    if (spec.id === WeaponId.CHAINGUN) {
      ws.spinPhase = (ws.spinPhase + 0.34) % 1;
      ws.heat = Math.min(1, ws.heat + 0.085);
    }

    let madeChainsawContact = false;

    if (spec.id === WeaponId.PLASMA) {
      this.spawnPlayerProjectile('plasma', player, spec.spreadRad, world);
      this.spawnTransientLight(
        player.x + Math.cos(player.angle) * 0.4,
        player.y + Math.sin(player.angle) * 0.4,
        spec.flashLightRadius,
        spec.flashLightIntensity,
        0.09
      );
    } else {
      const knockForce =
        spec.id === WeaponId.SHOTGUN
          ? 2.2
          : spec.id === WeaponId.PISTOL
            ? 2.5
            : spec.id === WeaponId.CHAINGUN
              ? 1.75
              : 1.35;

      const localFloorZ = Math.min(player.z, world.getFloorHeight(player.x, player.y));
      const localCeilZ = world.getCeilHeight(player.x, player.y);
      const eyeZ = Math.max(
        localFloorZ + 0.14,
        Math.min(localCeilZ - 0.08, player.eyeZ + player.shakeZOffset)
      );
      const viewAngle = player.angle + player.shakeAngleOffset;

      for (let p = 0; p < spec.pellets; p++) {
        const heatSpread = spec.id === WeaponId.CHAINGUN ? ws.heat * 0.025 : 0;
        const totalSpread = spec.spreadRad + heatSpread;
        const yawOffset = (Math.random() - 0.5) * 2 * totalSpread;
        const pitchOffset = (Math.random() - 0.5) * 2 * (totalSpread * 0.65);
        // Scale vertical slope by cos(yawOffset) so off-center pellets match camera perpendicular depth ty
        const raySlopeZ = (player.pitch + pitchOffset) * Math.cos(yawOffset);

        const hitSomething = this.firePlayerHitscanRay(
          player.x,
          player.y,
          eyeZ,
          viewAngle + yawOffset,
          raySlopeZ,
          spec.range,
          spec.damage * this.difficulty.playerDamageMult,
          knockForce,
          world,
          spec.id
        );
        if (hitSomething) madeChainsawContact = true;
      }

      if (spec.id !== WeaponId.CHAINSAW || madeChainsawContact) {
        this.spawnTransientLight(
          player.x + Math.cos(player.angle) * 0.35,
          player.y + Math.sin(player.angle) * 0.35,
          spec.flashLightRadius,
          spec.flashLightIntensity,
          0.08
        );
      }
    }

    this.sound?.playWeaponFire(spec.id, madeChainsawContact);

    if (spec.id === WeaponId.CHAINSAW) {
      ws.sawCutting = madeChainsawContact;
      this.addShake(madeChainsawContact ? 0.48 : 0.16, 0.09);
    } else {
      this.addShake(spec.screenShake, 0.11);
    }

    return null;
  }

  private dischargeBfg(player: PlayerState, world: World): void {
    const spec = WEAPON_SPECS[WeaponId.BFG];
    const ws = this.weaponState;
    ws.muzzleTimer = 0.18;
    ws.recoil = spec.recoilKick;
    player.muzzleFlash = 1.0;
    this.screenFx.bfgFlash = 0.45;
    this.addShake(spec.screenShake, 0.28);

    this.sound?.playWeaponFire(WeaponId.BFG);
    this.enemies.alertBySound(player.x, player.y, 22, world);
    this.spawnPlayerProjectile('bfg', player, 0, world);
    this.spawnTransientLight(
      player.x + Math.cos(player.angle) * 0.5,
      player.y + Math.sin(player.angle) * 0.5,
      spec.flashLightRadius,
      spec.flashLightIntensity,
      0.22
    );
  }

  private spawnPlayerProjectile(
    kind: 'plasma' | 'bfg',
    player: PlayerState,
    spreadRad: number,
    world: World
  ): void {
    const yawJitter = (Math.random() - 0.5) * 2 * spreadRad;
    const pitchJitter = (Math.random() - 0.5) * 2 * (spreadRad * 0.65);
    const ang = player.angle + player.shakeAngleOffset + yawJitter;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const speed = kind === 'plasma' ? 18.5 : 10.5;
    const localFloorZ = Math.min(player.z, world.getFloorHeight(player.x, player.y));
    const localCeilZ = world.getCeilHeight(player.x, player.y);
    const eyeZ = Math.max(
      localFloorZ + 0.14,
      Math.min(localCeilZ - 0.08, player.eyeZ + player.shakeZOffset)
    );
    const slopeZ = (player.pitch + pitchJitter) * Math.cos(yawJitter);
    const muzzleDist = 0.38;
    const spawnX = player.x + cosA * muzzleDist;
    const spawnY = player.y + sinA * muzzleDist;
    const muzzleFloorZ = Math.min(localFloorZ, world.getFloorHeight(spawnX, spawnY));
    const muzzleCeilZ = Math.max(localCeilZ, world.getCeilHeight(spawnX, spawnY));
    const spawnZ = Math.max(
      muzzleFloorZ + 0.08,
      Math.min(muzzleCeilZ - 0.08, eyeZ + slopeZ * muzzleDist)
    );

    this.projectiles.push({
      id: this.nextProjId++,
      kind,
      owner: 'player',
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      vx: cosA * speed,
      vy: sinA * speed,
      vz: slopeZ * speed,
      radius: kind === 'plasma' ? 0.15 : 0.34,
      directDamage:
        (kind === 'plasma' ? 36 : 320) * this.difficulty.playerDamageMult,
      splashRadius: kind === 'plasma' ? 0 : 8.4,
      splashDamage:
        (kind === 'plasma' ? 0 : 280) * this.difficulty.playerDamageMult,
      trailTimer: 0,
      alive: true
    });
  }

  private spawnEnemyProjectile(
    attacker: EnemyEntity,
    kind: ProjectileKind,
    angle: number,
    speed: number,
    damage: number,
    player: PlayerState
  ): void {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const muzzleOffset = attacker.radius + 0.16;
    const spawnX = attacker.x + cosA * muzzleOffset;
    const spawnY = attacker.y + sinA * muzzleOffset;
    const spawnZ =
      (attacker.isBoss ? 1.02 : attacker.archetype === 'hellknight' ? 0.6 : 0.46) +
      attacker.zOffset;

    let targetX = player.x;
    let targetY = player.y;
    let targetZ = Math.max(player.z + 0.24, Math.min(player.z + 0.64, player.eyeZ - 0.08));
    if (attacker.targetEnemyId !== null) {
      const rival = this.enemies.getEnemyById(attacker.targetEnemyId);
      if (rival && rival.aiState !== 'DEAD') {
        targetX = rival.x;
        targetY = rival.y;
        targetZ = rival.zOffset + ENEMY_SPECS[rival.archetype].scale * 0.52;
      }
    }

    const horizDist = Math.max(0.45, Math.hypot(targetX - spawnX, targetY - spawnY));
    const vz = Math.max(
      -speed * 0.95,
      Math.min(speed * 0.95, ((targetZ - spawnZ) / horizDist) * speed)
    );

    this.projectiles.push({
      id: this.nextProjId++,
      kind,
      owner: attacker.id,
      ownerArchetype: attacker.archetype,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      vx: cosA * speed,
      vy: sinA * speed,
      vz,
      radius: kind === 'boss_orb' ? 0.22 : 0.16,
      directDamage: damage,
      splashRadius: 0,
      splashDamage: 0,
      trailTimer: 0,
      alive: true
    });
  }

  private triggerHeadshotFeedback(killed: boolean, dist: number): void {
    this.screenFx.hitmarkerCrit = true;
    this.screenFx.hitmarkerTimer = Math.max(this.screenFx.hitmarkerTimer, 0.24);
    this.screenFx.headshotBannerTimer = 0.75;
    this.sound?.playHeadshotCrunch();
    if (dist <= 4.2) {
      this.addVisorBloodSplatter(killed ? 4 : 2);
    }
  }

  private firePlayerHitscanRay(
    startX: number,
    startY: number,
    startZ: number,
    angle: number,
    slopeZ: number,
    maxRange: number,
    damage: number,
    knockForce: number,
    world: World,
    weaponId: WeaponId = WeaponId.PISTOL
  ): boolean {
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);

    // 1. Trace 3D multi-height world geometry (walls, doors, step risers, ceiling lintels & sector flats)
    const worldHit = this.traceWorldRay3D(
      startX,
      startY,
      startZ,
      dirX,
      dirY,
      slopeZ,
      maxRange,
      world
    );
    let bestDist = worldHit.hit ? worldHit.dist : maxRange;
    const surfaceHit = worldHit.surface;

    // 2. Check 3D Barrels aligned to their sector floor `b.z` (height [b.z..b.z + 0.76])
    let bestBarrel: BarrelEntity | null = null;
    let bestBarrelZ = 0.42;
    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.status !== 'intact' && b.status !== 'detonating') continue;

      const toX = b.x - startX;
      const toY = b.y - startY;
      const proj = toX * dirX + toY * dirY;
      if (proj < 0.05 || proj > bestDist + b.radius) continue;

      const perpSq = toX * toX + toY * toY - proj * proj;
      const hitR = b.radius + 0.08;
      if (perpSq <= hitR * hitR) {
        const rayZAtBarrel = startZ + slopeZ * proj;
        if (rayZAtBarrel < b.z - 0.04 || rayZAtBarrel > b.z + 0.76) continue;
        const hitDist = Math.max(0.05, proj - Math.sqrt(hitR * hitR - perpSq));
        if (hitDist < bestDist) {
          bestDist = hitDist;
          bestBarrel = b;
          bestBarrelZ = Math.max(b.z + 0.06, Math.min(b.z + 0.74, rayZAtBarrel));
        }
      }
    }

    // 3. Check 3D Enemies & Anatomical Hit Zones on their exact 2.5D billboard plane (`proj`)
    const isChainsaw = weaponId === WeaponId.CHAINSAW;
    let bestEnemy: EnemyEntity | null = null;
    let bestZone: Exclude<EnemyHitZone, 'miss'> = 'torso';
    let bestImpactZ = startZ;

    const enemyList = this.enemies.enemies;
    for (let i = 0; i < enemyList.length; i++) {
      const e = enemyList[i];
      if (e.aiState === 'DEAD') continue;

      const toX = e.x - startX;
      const toY = e.y - startY;
      const proj = toX * dirX + toY * dirY;
      if (proj < 0.06) continue;
      if (worldHit.hit && proj > worldHit.dist + 0.1) continue;

      const perpSq = toX * toX + toY * toY - proj * proj;
      const maxCheckR = e.radius + (isChainsaw ? 0.24 : 0.14);
      if (perpSq > maxCheckR * maxCheckR) continue;

      const hitDist = Math.max(0.05, proj - Math.sqrt(maxCheckR * maxCheckR - perpSq));
      if (hitDist >= bestDist) continue;

      const rayZAtBillboard = startZ + slopeZ * proj;
      const perpOffset = Math.sqrt(Math.max(0, perpSq));
      const zone = classifyEnemyHitZone(e, rayZAtBillboard, perpOffset, isChainsaw);
      if (zone === 'miss') continue;

      bestDist = hitDist;
      bestEnemy = e;
      bestZone = zone;
      bestImpactZ = rayZAtBillboard;
      bestBarrel = null;
    }

    if (bestEnemy) {
      const isHeadshot = bestZone === 'head';
      const zoneMult = getHitZoneDamageMultiplier(bestZone, bestEnemy.isBoss);
      const finalDamage = damage * zoneMult;

      const hx = startX + dirX * bestDist;
      const hy = startY + dirY * bestDist;
      const bloodZ = Math.max(bestEnemy.floorZ + 0.05, bestImpactZ);
      const spec = ENEMY_SPECS[bestEnemy.archetype];

      // Extra dark arterial blood burst & bone/tissue chunks on headshots
      this.particles.spawnBloodSplatter(hx, hy, bloodZ, spec.bloodColor, isHeadshot ? 26 : 14);
      if (isHeadshot) {
        this.particles.spawnGoreGibs(hx, hy, bloodZ, spec.bloodColor, 5);
      }

      const closeGoreKillCandidate =
        isHeadshot ||
        weaponId === WeaponId.CHAINSAW ||
        (weaponId === WeaponId.SHOTGUN && bestDist <= 3.6);

      const killed = this.enemies.damageEnemy(
        bestEnemy,
        finalDamage,
        dirX,
        dirY,
        isHeadshot ? knockForce * 1.25 : knockForce,
        'player',
        {
          onSpawnBloodBurst: (x, y, z, col, cnt) =>
            this.particles.spawnBloodSplatter(x, y, z, col, isHeadshot ? cnt + 10 : cnt),
          onSpawnGibBurst: (x, y, z, col) =>
            this.particles.spawnGoreGibs(x, y, z, col, isHeadshot ? 22 : 18),
          onDropPickup: (x, y, kind, floorZ) => this.spawnPickupEntity(x, y, kind, false, floorZ)
        },
        closeGoreKillCandidate
      );

      if (isHeadshot) {
        this.triggerHeadshotFeedback(killed, bestDist);
      } else {
        // Visceral blood droplets splattered across player's visor on close-range chainsaw/shotgun carnage
        if (
          (weaponId === WeaponId.CHAINSAW && bestDist <= 2.3 && Math.random() < 0.45) ||
          (killed && bestDist <= 3.6 && (weaponId === WeaponId.SHOTGUN || weaponId === WeaponId.CHAINSAW))
        ) {
          this.addVisorBloodSplatter(killed ? 4 : 1);
        }
        this.screenFx.hitmarkerTimer = Math.max(this.screenFx.hitmarkerTimer, 0.14);
      }
      return true;
    }

    if (bestBarrel) {
      const hx = startX + dirX * bestDist;
      const hy = startY + dirY * bestDist;
      this.particles.spawnBarrelHit(hx, hy, bestBarrelZ);
      this.damageBarrel(bestBarrel, damage, false);
      this.screenFx.hitmarkerTimer = Math.max(this.screenFx.hitmarkerTimer, 0.14);
      return true;
    }

    if (surfaceHit === 'wall' && worldHit.hit) {
      this.particles.spawnWallImpact(
        worldHit.x,
        worldHit.y,
        worldHit.z,
        worldHit.normX,
        worldHit.normY
      );
      return true;
    }

    if ((surfaceHit === 'floor' || surfaceHit === 'ceiling') && worldHit.hit) {
      this.particles.spawnWallImpact(
        worldHit.x,
        worldHit.y,
        worldHit.z,
        -dirX * 0.35,
        -dirY * 0.35
      );
      return true;
    }

    return false;
  }

  private fireEnemyHitscan(
    attacker: EnemyEntity,
    angle: number,
    damage: number,
    attackerName: string,
    player: PlayerState,
    world: World
  ): void {
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const maxRange = 13.2;
    const attackerSpec = ENEMY_SPECS[attacker.archetype];
    const startZ = attacker.zOffset + attackerSpec.scale * 0.66;

    let aimX = player.x;
    let aimY = player.y;
    let aimZ = Math.max(player.z + 0.24, Math.min(player.z + 0.64, player.eyeZ - 0.08));
    if (attacker.targetEnemyId !== null) {
      const rival = this.enemies.getEnemyById(attacker.targetEnemyId);
      if (rival && rival.aiState !== 'DEAD') {
        aimX = rival.x;
        aimY = rival.y;
        aimZ = rival.zOffset + ENEMY_SPECS[rival.archetype].scale * 0.52;
      }
    }
    const aimHoriz = Math.max(0.45, Math.hypot(aimX - attacker.x, aimY - attacker.y));
    const slopeZ = Math.max(
      -0.95,
      Math.min(0.95, (aimZ - startZ) / aimHoriz + (Math.random() - 0.5) * 0.045)
    );

    this.spawnTransientLight(
      attacker.x + dirX * 0.25,
      attacker.y + dirY * 0.25,
      4.5,
      8,
      0.08
    );

    const worldHit = this.traceWorldRay3D(
      attacker.x,
      attacker.y,
      startZ,
      dirX,
      dirY,
      slopeZ,
      maxRange,
      world
    );
    let bestDist = worldHit.hit ? worldHit.dist : maxRange;
    let hitType: 'world' | 'player' | 'enemy' | 'barrel' = 'world';
    let hitEnemy: EnemyEntity | null = null;
    let hitBarrel: BarrelEntity | null = null;
    let hitZ = worldHit.z;

    if (!player.isDead) {
      const toPX = player.x - attacker.x;
      const toPY = player.y - attacker.y;
      const proj = toPX * dirX + toPY * dirY;
      if (proj > 0 && proj < bestDist) {
        const perpSq = toPX * toPX + toPY * toPY - proj * proj;
        const pRad = player.radius + 0.08;
        if (perpSq <= pRad * pRad) {
          const rayZ = startZ + slopeZ * proj;
          if (rayZ >= player.z - 0.05 && rayZ <= player.z + PLAYER_BODY_HEIGHT + 0.06) {
            bestDist = Math.max(0.05, proj - Math.sqrt(pRad * pRad - perpSq));
            hitType = 'player';
            hitZ = rayZ;
          }
        }
      }
    }

    const list = this.enemies.enemies;
    for (let i = 0; i < list.length; i++) {
      const other = list[i];
      if (other.id === attacker.id || other.aiState === 'DEAD') continue;
      const toX = other.x - attacker.x;
      const toY = other.y - attacker.y;
      const proj = toX * dirX + toY * dirY;
      if (proj > 0 && proj < bestDist) {
        const perpSq = toX * toX + toY * toY - proj * proj;
        const eRad = other.radius + 0.06;
        if (perpSq <= eRad * eRad) {
          const rayZ = startZ + slopeZ * proj;
          const otherTop = other.zOffset + ENEMY_SPECS[other.archetype].scale;
          if (rayZ >= other.zOffset - 0.04 && rayZ <= otherTop) {
            bestDist = Math.max(0.05, proj - Math.sqrt(eRad * eRad - perpSq));
            hitType = 'enemy';
            hitEnemy = other;
            hitZ = rayZ;
          }
        }
      }
    }

    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.status !== 'intact') continue;
      const toX = b.x - attacker.x;
      const toY = b.y - attacker.y;
      const proj = toX * dirX + toY * dirY;
      if (proj > 0 && proj < bestDist) {
        const perpSq = toX * toX + toY * toY - proj * proj;
        if (perpSq <= b.radius * b.radius) {
          const rayZ = startZ + slopeZ * proj;
          if (rayZ >= b.z - 0.04 && rayZ <= b.z + 0.76) {
            bestDist = Math.max(0.05, proj - Math.sqrt(b.radius * b.radius - perpSq));
            hitType = 'barrel';
            hitBarrel = b;
            hitZ = Math.max(b.z + 0.06, Math.min(b.z + 0.74, rayZ));
          }
        }
      }
    }

    if (hitType === 'player') {
      this.applyPlayerDamage(player, damage, attacker.x, attacker.y, 1.5, attackerName);
    } else if (hitType === 'enemy' && hitEnemy) {
      const spec = ENEMY_SPECS[hitEnemy.archetype];
      this.particles.spawnBloodSplatter(
        attacker.x + dirX * bestDist,
        attacker.y + dirY * bestDist,
        Math.max(hitEnemy.floorZ + 0.06, hitZ),
        spec.bloodColor,
        8
      );
      this.enemies.damageEnemy(hitEnemy, damage, dirX, dirY, 1.8, attacker, {
        onSpawnBloodBurst: (x, y, z, col, cnt) =>
          this.particles.spawnBloodSplatter(x, y, z, col, cnt),
        onDropPickup: (x, y, kind, floorZ) => this.spawnPickupEntity(x, y, kind, false, floorZ)
      });
    } else if (hitType === 'barrel' && hitBarrel) {
      this.particles.spawnBarrelHit(hitBarrel.x, hitBarrel.y, hitZ);
      this.damageBarrel(hitBarrel, damage, false);
    } else if (worldHit.hit) {
      this.particles.spawnWallImpact(
        worldHit.x,
        worldHit.y,
        worldHit.z,
        worldHit.surface === 'wall' ? worldHit.normX : -dirX * 0.35,
        worldHit.surface === 'wall' ? worldHit.normY : -dirY * 0.35
      );
    }
  }

  private checkSectorFlatsInline(
    startZ: number,
    slopeZ: number,
    d0: number,
    d1: number,
    secFloorH: number,
    secCeilH: number,
    secIsSky: boolean
  ): boolean {
    const minD = d0 > 0.03 ? d0 : 0.03;
    let found = false;
    let bestDist = 1e30;
    let bestSurface: 'floor' | 'ceiling' = 'floor';
    let bestZ = 0;

    if (slopeZ < -1e-5) {
      const dFloor = (secFloorH - startZ) / slopeZ;
      if (dFloor >= minD && dFloor <= d1) {
        found = true;
        bestDist = dFloor;
        bestSurface = 'floor';
        bestZ = secFloorH + 0.03;
      }
    }

    if (slopeZ > 1e-5 && !secIsSky) {
      const dCeil = (secCeilH - startZ) / slopeZ;
      if (dCeil >= minD && dCeil <= d1 && (!found || dCeil < bestDist)) {
        found = true;
        bestDist = dCeil;
        bestSurface = 'ceiling';
        bestZ = secCeilH - 0.03;
      }
    }

    if (found) {
      this.flatHitSurface = bestSurface;
      this.flatHitDist = bestDist;
      this.flatHitZ = bestZ;
    }
    return found;
  }

  private writeWorldRayOut(
    hit: boolean,
    surface: 'wall' | 'floor' | 'ceiling' | 'none',
    dist: number,
    x: number,
    y: number,
    z: number,
    normX: number,
    normY: number
  ): {
    hit: boolean;
    surface: 'wall' | 'floor' | 'ceiling' | 'none';
    dist: number;
    x: number;
    y: number;
    z: number;
    normX: number;
    normY: number;
  } {
    const out = this.worldRayOut;
    out.hit = hit;
    out.surface = surface;
    out.dist = dist;
    out.x = x;
    out.y = y;
    out.z = z;
    out.normX = normX;
    out.normY = normY;
    return out;
  }

  /**
   * Unified 3D Multi-Height DDA Raycast:
   * Accurately intersects solid walls, recessed sliding doors, secret walls, step risers,
   * overhanging ceiling lintels, and per-sector floor/ceiling heights (respecting open skyboxes).
   */
  private traceWorldRay3D(
    posX: number,
    posY: number,
    startZ: number,
    rayDirX: number,
    rayDirY: number,
    slopeZ: number,
    maxDist: number,
    world: World
  ): {
    hit: boolean;
    surface: 'wall' | 'floor' | 'ceiling' | 'none';
    dist: number;
    x: number;
    y: number;
    z: number;
    normX: number;
    normY: number;
  } {
    const map = world.map;
    let mapX = posX | 0;
    let mapY = posY | 0;

    const deltaDistX = Math.abs(rayDirX) < 1e-8 ? 1e30 : Math.abs(1 / rayDirX);
    const deltaDistY = Math.abs(rayDirY) < 1e-8 ? 1e30 : Math.abs(1 / rayDirY);

    const stepX = rayDirX < 0 ? -1 : 1;
    let sideDistX = (rayDirX < 0 ? posX - mapX : mapX + 1.0 - posX) * deltaDistX;

    const stepY = rayDirY < 0 ? -1 : 1;
    let sideDistY = (rayDirY < 0 ? posY - mapY : mapY + 1.0 - posY) * deltaDistY;

    const clampedStartX = Math.max(0, Math.min(map.width - 1, mapX));
    const clampedStartY = Math.max(0, Math.min(map.height - 1, mapY));
    let currIdx = (clampedStartY << map.widthShift) + clampedStartX;
    let currFloorH = map.floorHeightGrid[currIdx];
    let currCeilH = map.ceilHeightGrid[currIdx];
    let currIsSky = map.ceilGrid[currIdx] === TextureId.NONE;
    let currDist = 0;

    for (let step = 0; step < 64; step++) {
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

      const nextDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
      const segEnd = nextDist < maxDist ? nextDist : maxDist;

      // 1. Check floor / indoor ceiling intersection while traversing `currIdx`
      if (
        this.checkSectorFlatsInline(
          startZ,
          slopeZ,
          currDist,
          segEnd,
          currFloorH,
          currCeilH,
          currIsSky
        )
      ) {
        const fd = this.flatHitDist;
        return this.writeWorldRayOut(
          true,
          this.flatHitSurface,
          fd,
          posX + rayDirX * fd,
          posY + rayDirY * fd,
          this.flatHitZ,
          0,
          0
        );
      }

      if (nextDist > maxDist) {
        return this.writeWorldRayOut(
          false,
          'none',
          maxDist,
          posX + rayDirX * maxDist,
          posY + rayDirY * maxDist,
          startZ + slopeZ * maxDist,
          0,
          0
        );
      }

      const normX = side === 0 ? -stepX : 0;
      const normY = side === 1 ? -stepY : 0;
      const zAtBoundary = startZ + slopeZ * nextDist;

      if (mapX < 0 || mapX >= map.width || mapY < 0 || mapY >= map.height) {
        return this.writeWorldRayOut(
          true,
          'wall',
          nextDist,
          posX + rayDirX * nextDist,
          posY + rayDirY * nextDist,
          zAtBoundary,
          normX,
          normY
        );
      }

      const nextIdx = (mapY << map.widthShift) + mapX;
      const wallId = map.wallGrid[nextIdx];
      const door = wallId !== TextureId.NONE ? world.getDoorAtIndex(nextIdx) : undefined;
      const isPortal =
        wallId === TextureId.NONE || wallId === TextureId.GRATE_WALL || door !== undefined;

      // 2. Opaque solid wall hit
      if (!isPortal) {
        return this.writeWorldRayOut(
          true,
          'wall',
          nextDist,
          posX + rayDirX * nextDist,
          posY + rayDirY * nextDist,
          zAtBoundary,
          normX,
          normY
        );
      }

      const nextFloorH = map.floorHeightGrid[nextIdx];
      const nextCeilH = map.ceilHeightGrid[nextIdx];
      const nextIsSky = map.ceilGrid[nextIdx] === TextureId.NONE;
      const bothSky = currIsSky && nextIsSky;

      // 3. Step riser / cliff lower-wall hit or ceiling lintel upper-wall hit
      if (zAtBoundary < nextFloorH || (!bothSky && !nextIsSky && zAtBoundary > nextCeilH)) {
        return this.writeWorldRayOut(
          true,
          'wall',
          nextDist,
          posX + rayDirX * nextDist,
          posY + rayDirY * nextDist,
          zAtBoundary,
          normX,
          normY
        );
      }

      // 4. Sliding blast/keycard door or secret wall inside `nextIdx`
      if (door !== undefined && door.openOffset < 0.98) {
        const openOffset = door.openOffset;

        if (door.kind === 'secret') {
          const hitCoord = side === 0 ? posY + rayDirY * nextDist : posX + rayDirX * nextDist;
          if (hitCoord - Math.floor(hitCoord) >= openOffset) {
            return this.writeWorldRayOut(
              true,
              'wall',
              nextDist,
              posX + rayDirX * nextDist,
              posY + rayDirY * nextDist,
              zAtBoundary,
              normX,
              normY
            );
          }
        } else {
          const doorDist =
            side === 0 ? sideDistX - deltaDistX * 0.5 : sideDistY - deltaDistY * 0.5;
          const doorSegEnd = doorDist < maxDist ? doorDist : maxDist;

          if (
            this.checkSectorFlatsInline(
              startZ,
              slopeZ,
              nextDist,
              doorSegEnd,
              nextFloorH,
              nextCeilH,
              nextIsSky
            )
          ) {
            const fd = this.flatHitDist;
            return this.writeWorldRayOut(
              true,
              this.flatHitSurface,
              fd,
              posX + rayDirX * fd,
              posY + rayDirY * fd,
              this.flatHitZ,
              0,
              0
            );
          }

          if (doorDist <= maxDist) {
            const hitCoord = side === 0 ? posY + rayDirY * doorDist : posX + rayDirX * doorDist;
            const cellStart = side === 0 ? mapY : mapX;
            if (
              hitCoord >= cellStart &&
              hitCoord < cellStart + 1 &&
              hitCoord - cellStart >= openOffset
            ) {
              return this.writeWorldRayOut(
                true,
                'wall',
                doorDist,
                posX + rayDirX * doorDist,
                posY + rayDirY * doorDist,
                startZ + slopeZ * doorDist,
                normX,
                normY
              );
            }
          } else {
            return this.writeWorldRayOut(
              false,
              'none',
              maxDist,
              posX + rayDirX * maxDist,
              posY + rayDirY * maxDist,
              startZ + slopeZ * maxDist,
              0,
              0
            );
          }
        }
      }

      // Advance sector tracking into `nextIdx`
      currIdx = nextIdx;
      currFloorH = nextFloorH;
      currCeilH = nextCeilH;
      currIsSky = nextIsSky;
      currDist = nextDist;
    }

    return this.writeWorldRayOut(
      false,
      'none',
      maxDist,
      posX + rayDirX * maxDist,
      posY + rayDirY * maxDist,
      startZ + slopeZ * maxDist,
      0,
      0
    );
  }

  private updateProjectiles(
    dt: number,
    player: PlayerState,
    world: World,
    enemyCb: Pick<EnemyAttackCallbacks, 'onSpawnBloodBurst' | 'onSpawnGibBurst' | 'onDropPickup'>
  ): void {
    const enemyList = this.enemies.enemies;
    const map = world.map;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.alive) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const speed = Math.hypot(p.vx, p.vy) || 1;
      const dirX = p.vx / speed;
      const dirY = p.vy / speed;

      const subSteps = 3;
      const subDt = dt / subSteps;
      let impacted = false;

      for (let s = 0; s < subSteps; s++) {
        p.x += p.vx * subDt;
        p.y += p.vy * subDt;
        p.z += p.vz * subDt;

        // 1. Multi-height Floor, Step Riser, Indoor Ceiling & Upper Lintel 3D impact
        const gx = p.x | 0;
        const gy = p.y | 0;
        if (gx < 0 || gx >= map.width || gy < 0 || gy >= map.height) {
          p.x -= p.vx * subDt;
          p.y -= p.vy * subDt;
          impacted = true;
          break;
        }
        const cellIdx = (gy << map.widthShift) + gx;
        const cellFloor = map.floorHeightGrid[cellIdx];
        const cellCeil = map.ceilHeightGrid[cellIdx];
        const cellIsSky = map.ceilGrid[cellIdx] === TextureId.NONE;
        const prevX = p.x - p.vx * subDt;
        const prevY = p.y - p.vy * subDt;
        const prevZ = p.z - p.vz * subDt;
        const crossedCell = (prevX | 0) !== gx || (prevY | 0) !== gy;

        if (p.z <= cellFloor + 0.035) {
          if (crossedCell && prevZ < cellFloor) {
            p.x = prevX;
            p.y = prevY;
          } else {
            p.z = cellFloor + 0.035;
          }
          impacted = true;
          break;
        }
        if (!cellIsSky && p.z >= cellCeil - 0.035) {
          if (crossedCell && prevZ > cellCeil) {
            p.x = prevX;
            p.y = prevY;
          } else {
            p.z = cellCeil - 0.035;
          }
          impacted = true;
          break;
        }

        // 2. Hostile projectile vs 3D Player volume
        if (p.owner !== 'player' && !player.isDead) {
          const dx = p.x - player.x;
          const dy = p.y - player.y;
          const hitR = p.radius + player.radius;
          if (
            dx * dx + dy * dy <= hitR * hitR &&
            p.z >= player.z - p.radius &&
            p.z <= player.z + PLAYER_BODY_HEIGHT + p.radius
          ) {
            const srcEnemy = this.enemies.getEnemyById(p.owner);
            const killerName = srcEnemy
              ? ENEMY_SPECS[srcEnemy.archetype].displayName
              : 'PROYECTIL HOSTIL';
            this.applyPlayerDamage(
              player,
              p.directDamage,
              srcEnemy ? srcEnemy.x : p.x - dirX,
              srcEnemy ? srcEnemy.y : p.y - dirY,
              2.6,
              killerName
            );
            impacted = true;
            break;
          }
        }

        // 3. Projectile vs 3D Enemy Anatomical Hit Zones
        for (let eIdx = 0; eIdx < enemyList.length; eIdx++) {
          const e = enemyList[eIdx];
          if (e.aiState === 'DEAD') continue;
          if (p.owner === e.id) continue;

          const dx = p.x - e.x;
          const dy = p.y - e.y;
          const hitR = p.radius + e.radius;
          if (dx * dx + dy * dy <= hitR * hitR) {
            const perp = Math.abs(-dx * dirY + dy * dirX);
            const zone = classifyEnemyHitZone(
              e,
              p.z,
              perp,
              p.kind === 'bfg' || p.radius > 0.14
            );
            if (zone === 'miss') continue;

            const attacker =
              p.owner === 'player' ? 'player' : (this.enemies.getEnemyById(p.owner) ?? 'barrel');

            const isPlayerHeadshot = p.owner === 'player' && zone === 'head';
            const zoneMult =
              p.owner === 'player' ? getHitZoneDamageMultiplier(zone, e.isBoss) : 1.0;

            const spec = ENEMY_SPECS[e.archetype];
            this.particles.spawnBloodSplatter(
              p.x,
              p.y,
              p.z,
              spec.bloodColor,
              isPlayerHeadshot ? 24 : 11
            );
            if (isPlayerHeadshot) {
              this.particles.spawnGoreGibs(p.x, p.y, p.z, spec.bloodColor, 5);
            }

            const killed = this.enemies.damageEnemy(
              e,
              p.directDamage * zoneMult,
              dirX,
              dirY,
              p.kind === 'bfg' ? 7.5 : isPlayerHeadshot ? 3.4 : 2.6,
              attacker,
              enemyCb,
              p.kind === 'bfg' || isPlayerHeadshot
            );

            if (p.owner === 'player') {
              if (isPlayerHeadshot) {
                const distToPlayer = Math.hypot(player.x - e.x, player.y - e.y);
                this.triggerHeadshotFeedback(killed, distToPlayer);
              } else {
                this.screenFx.hitmarkerTimer = Math.max(this.screenFx.hitmarkerTimer, 0.16);
              }
            }
            impacted = true;
            break;
          }
        }
        if (impacted) break;

        // 4. Projectile vs 3D Barrels
        for (let bIdx = 0; bIdx < this.barrels.length; bIdx++) {
          const b = this.barrels[bIdx];
          if (b.status !== 'intact' && b.status !== 'detonating') continue;
          const dx = p.x - b.x;
          const dy = p.y - b.y;
          const hitR = p.radius + b.radius;
          if (
            dx * dx + dy * dy <= hitR * hitR &&
            p.z >= b.z - p.radius &&
            p.z <= b.z + 0.76 + p.radius
          ) {
            this.damageBarrel(b, p.directDamage, false);
            if (p.owner === 'player') {
              this.screenFx.hitmarkerTimer = Math.max(this.screenFx.hitmarkerTimer, 0.16);
            }
            impacted = true;
            break;
          }
        }
        if (impacted) break;

        if (this.isSolidForProjectile(p.x, p.y, world)) {
          p.x -= p.vx * subDt;
          p.y -= p.vy * subDt;
          impacted = true;
          break;
        }
      }

      if (impacted) {
        p.alive = false;
        if (p.kind === 'plasma') {
          this.particles.spawnPlasmaImpact(p.x, p.y, p.z);
          this.spawnTransientLight(p.x, p.y, 4.2, 10, 0.14);
        } else if (p.kind === 'bfg') {
          this.particles.spawnBfgNova(p.x, p.y, p.z);
          this.spawnTransientLight(p.x, p.y, 13.5, 20, 0.45);
          this.screenFx.bfgFlash = 0.85;

          const distToPlayer = Math.hypot(player.x - p.x, player.y - p.y);
          this.sound?.playBfgDetonate(distToPlayer);
          const shake = Math.max(0.45, 1.35 * (1 - Math.min(1, distToPlayer / 18)));
          this.addShake(shake, 0.42);

          for (let eIdx = 0; eIdx < enemyList.length; eIdx++) {
            const e = enemyList[eIdx];
            if (e.aiState === 'DEAD') continue;
            const eMidZ = e.zOffset + ENEMY_SPECS[e.archetype].scale * 0.5;
            const horizD = Math.hypot(e.x - p.x, e.y - p.y);
            const d3 = Math.hypot(horizD, (eMidZ - p.z) * 0.85);
            if (d3 <= p.splashRadius) {
              const falloff = 1 - (d3 / p.splashRadius) * 0.6;
              const dmg = p.splashDamage * falloff;
              const kx = horizD > 0.01 ? (e.x - p.x) / horizD : dirX;
              const ky = horizD > 0.01 ? (e.y - p.y) / horizD : dirY;
              this.enemies.damageEnemy(e, dmg, kx, ky, 8.5 * falloff, 'player', enemyCb, true);
              this.screenFx.hitmarkerTimer = 0.24;
            }
          }

          for (let bIdx = 0; bIdx < this.barrels.length; bIdx++) {
            const b = this.barrels[bIdx];
            if (b.status !== 'intact') continue;
            const d3 = Math.hypot(b.x - p.x, b.y - p.y, (b.z + 0.38 - p.z) * 0.85);
            if (d3 <= p.splashRadius) {
              const dmg = p.splashDamage * (1 - (d3 / p.splashRadius) * 0.65);
              this.damageBarrel(b, dmg, true, d3 * 0.015);
              this.screenFx.hitmarkerTimer = 0.24;
            }
          }
        } else {
          this.particles.spawnEnemyProjImpact(
            p.x,
            p.y,
            p.z,
            p.kind === 'boss_orb' ? 'imp_fireball' : p.kind
          );
          this.spawnTransientLight(p.x, p.y, p.kind === 'boss_orb' ? 5.6 : 3.8, 11, 0.16);
        }

        this.projectiles.splice(i, 1);
        continue;
      }

      p.trailTimer -= dt;
      if (p.trailTimer <= 0) {
        if (p.kind === 'plasma') {
          p.trailTimer = 0.016;
          this.particles.spawnPlasmaTrail(p.x, p.y, p.z);
        } else if (p.kind === 'bfg') {
          p.trailTimer = 0.022;
          this.particles.spawnBfgTrail(p.x, p.y, p.z);
        } else {
          p.trailTimer = 0.022;
          this.particles.spawnEnemyProjTrail(
            p.x,
            p.y,
            p.z,
            p.kind === 'boss_orb' ? 'imp_fireball' : p.kind
          );
        }
      }
    }
  }

  private isSolidForProjectile(x: number, y: number, world: World): boolean {
    const map = world.map;
    const gx = x | 0;
    const gy = y | 0;
    if (gx < 0 || gx >= map.width || gy < 0 || gy >= map.height) return true;
    const idx = (gy << map.widthShift) + gx;
    const wall = map.wallGrid[idx];
    if (wall === TextureId.NONE || wall === TextureId.GRATE_WALL) return false;
    const door = world.getDoorAtIndex(idx);
    if (door) {
      return door.openOffset < 0.72;
    }
    return true;
  }

  private damageBarrel(
    barrel: BarrelEntity,
    damage: number,
    fromChainSplash: boolean,
    chainDelay = 0.1
  ): void {
    if (barrel.status === 'exploding' || barrel.status === 'destroyed') return;
    barrel.hp -= damage;
    barrel.hitFlashTimer = 0.075;

    if (barrel.hp <= 0 && barrel.status === 'intact') {
      barrel.status = 'detonating';
      barrel.timer = fromChainSplash ? Math.max(0.06, chainDelay) : 0.015;
    }
  }

  private updateBarrels(
    dt: number,
    player: PlayerState,
    world: World,
    enemyCb: Pick<EnemyAttackCallbacks, 'onSpawnBloodBurst' | 'onDropPickup'>
  ): void {
    const enemyList = this.enemies.enemies;

    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.hitFlashTimer > 0) {
        b.hitFlashTimer = Math.max(0, b.hitFlashTimer - dt);
      }

      if (b.status === 'detonating') {
        b.timer -= dt;
        if (b.timer <= 0) {
          b.status = 'exploding';
          b.timer = 0;
          this.particles.spawnBarrelExplosion(b.x, b.y, b.z);
          this.spawnTransientLight(b.x, b.y, 9.4, 16, 0.36);
          this.enemies.alertBySound(b.x, b.y, 19.5, world);

          const playerDist3D = Math.hypot(
            player.x - b.x,
            player.y - b.y,
            (player.z - b.z) * 1.1
          );
          this.sound?.playBarrelExplosion(playerDist3D);
          if (playerDist3D < 14) {
            const prox = 1 - playerDist3D / 14;
            this.addShake(0.32 + prox * 0.95, 0.32);
          }

          if (!player.isDead && playerDist3D < BARREL_SPLASH_RADIUS) {
            const falloff = 1 - playerDist3D / BARREL_SPLASH_RADIUS;
            const rawDmg = Math.round(BARREL_MAX_PLAYER_DAMAGE * falloff);
            if (rawDmg > 0) {
              this.applyPlayerDamage(
                player,
                rawDmg,
                b.x,
                b.y,
                falloff * 4.0,
                'BARRIL RADIACTIVO'
              );
            }
          }

          for (let eIdx = 0; eIdx < enemyList.length; eIdx++) {
            const e = enemyList[eIdx];
            if (e.aiState === 'DEAD') continue;
            const horizEd = Math.hypot(e.x - b.x, e.y - b.y);
            const ed3D = Math.hypot(horizEd, (e.zOffset - b.z) * 1.1);
            if (ed3D < BARREL_SPLASH_RADIUS) {
              const falloff = 1 - ed3D / BARREL_SPLASH_RADIUS;
              const dmg = BARREL_MAX_ENEMY_DAMAGE * falloff;
              const kx = horizEd > 0.01 ? (e.x - b.x) / horizEd : 1;
              const ky = horizEd > 0.01 ? (e.y - b.y) / horizEd : 0;
              this.enemies.damageEnemy(e, dmg, kx, ky, 7.6 * falloff, 'barrel', enemyCb);
              this.screenFx.hitmarkerTimer = 0.2;
            }
          }

          for (let j = 0; j < this.barrels.length; j++) {
            if (i === j) continue;
            const other = this.barrels[j];
            if (other.status !== 'intact') continue;
            const dist3D = Math.hypot(other.x - b.x, other.y - b.y, (other.z - b.z) * 1.1);
            if (dist3D < BARREL_SPLASH_RADIUS) {
              const falloff = 1 - dist3D / BARREL_SPLASH_RADIUS;
              const splashDmg = BARREL_MAX_ENEMY_DAMAGE * falloff;
              this.damageBarrel(other, splashDmg, true, 0.08 + dist3D * 0.028);
            }
          }
        }
      } else if (b.status === 'exploding') {
        b.timer += dt;
        if (b.timer >= 0.44) {
          b.status = 'destroyed';
        }
      }
    }
  }

  applyPlayerDamage(
    player: PlayerState,
    amount: number,
    srcX: number,
    srcY: number,
    knockback: number,
    killerName: string
  ): void {
    if (this.devFlags.godMode || player.isDead || amount <= 0) return;

    let healthDmg = amount;
    if (player.armor > 0) {
      const absorbRatio = player.armor > 100 ? 0.64 : 0.55;
      const absorbed = Math.min(player.armor, Math.ceil(amount * absorbRatio));
      player.armor -= absorbed;
      healthDmg = Math.max(1, amount - absorbed);
    }

    player.health = Math.max(0, player.health - healthDmg);

    const dx = player.x - srcX;
    const dy = player.y - srcY;
    const d = Math.hypot(dx, dy);

    let dir: DamageDirection = 'front';
    if (d > 0.05) {
      const toSrcAngle = Math.atan2(srcY - player.y, srcX - player.x);
      let rel = toSrcAngle - player.angle;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;

      if (Math.abs(rel) <= 0.78) dir = 'front';
      else if (rel > 0.78 && rel < 2.35) dir = 'right';
      else if (rel < -0.78 && rel > -2.35) dir = 'left';
      else dir = 'back';
    }

    this.screenFx.damageDir = dir;
    this.screenFx.damageFlash = Math.min(1, this.screenFx.damageFlash + 0.42 + amount * 0.015);
    if (amount >= 20) {
      this.screenFx.ouchTimer = 0.55;
    }
    this.addShake(Math.min(0.95, 0.2 + amount * 0.018), 0.22);

    if (d > 0.01 && knockback > 0) {
      player.velX += (dx / d) * knockback;
      player.velY += (dy / d) * knockback;
    }

    if (player.health <= 0) {
      player.health = 0;
      player.isDead = true;
      player.deathTimer = 0;
      player.killerX = d > 0.05 ? srcX : null;
      player.killerY = d > 0.05 ? srcY : null;
      player.killedByText = killerName;
      this.screenFx.damageFlash = 1.0;
      this.addShake(0.85, 0.35);
      this.sound?.playPlayerDeath();
    } else {
      this.sound?.playPlayerHurt(amount);
    }
  }

  private updatePickups(player: PlayerState): string | null {
    const rSq = PICKUP_RADIUS * PICKUP_RADIUS;

    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.collected) continue;
      if (player.z > p.baseZ + 0.65 || p.baseZ > player.z + PLAYER_BODY_HEIGHT + 0.15) {
        continue;
      }

      const dx = player.x - p.x;
      const dy = player.y - p.y;
      if (dx * dx + dy * dy > rSq) continue;

      const result = this.tryApplyPickup(p.kind, player);
      if (result) {
        p.collected = true;
        if (p.fromMap) {
          this.mapItemsCollected++;
        }
        if (p.kind.startsWith('key_')) {
          this.sound?.playPickup('key');
        } else if (p.kind.startsWith('weapon_')) {
          this.sound?.playPickup('weapon');
          this.screenFx.weaponGrinTimer = 1.65;
        } else {
          this.sound?.playPickup('item');
        }
        this.screenFx.pickupFlash = Math.min(0.85, this.screenFx.pickupFlash + 0.5);
        return result;
      }
    }
    return null;
  }

  private tryApplyPickup(kind: PickupKind, player: PlayerState): string | null {
    const ammo = player.ammo;

    switch (kind) {
      case 'key_blue':
        if (player.keys.blue) return null;
        player.keys.blue = true;
        return 'ðŸ”‘ Â¡TARJETA DE ACCESO AZUL ADQUIRIDA!';

      case 'key_yellow':
        if (player.keys.yellow) return null;
        player.keys.yellow = true;
        return 'ðŸ”‘ Â¡TARJETA DE ACCESO AMARILLA ADQUIRIDA!';

      case 'key_red':
        if (player.keys.red) return null;
        player.keys.red = true;
        return 'ðŸ”‘ Â¡TARJETA DE ACCESO ROJA ADQUIRIDA!';

      case 'medkit_small':
        if (player.health >= player.maxHealth) return null;
        player.health = Math.min(player.maxHealth, player.health + 25);
        return 'BOTIQUÃN DE CAMPO (+25 SALUD)';

      case 'medkit_large':
        if (player.health >= player.maxHealth) return null;
        player.health = Math.min(player.maxHealth, player.health + 50);
        return 'UNIDAD MÃ‰DICA UAC (+50 SALUD)';

      case 'armor_light':
        if (player.armor >= 100) return null;
        player.armor = Math.max(player.armor, Math.min(100, player.armor + 50));
        return 'CHALECO DE COMBATE UAC (+50 ARMADURA)';

      case 'armor_heavy':
        if (player.armor >= player.maxArmor) return null;
        player.armor = Math.min(player.maxArmor, player.armor + 100);
        return 'BLINDAJE PESADO MEGA-ARMOR (+100 ARMADURA)';

      case 'ammo_bullets':
        if (ammo.bullets >= ammo.maxBullets) return null;
        ammo.bullets = Math.min(ammo.maxBullets, ammo.bullets + 18);
        return 'MUNICIÃ“N RECOGIDA (+18 BALAS)';

      case 'ammo_shells':
        if (ammo.shells >= ammo.maxShells) return null;
        ammo.shells = Math.min(ammo.maxShells, ammo.shells + 8);
        return 'CAJA DE CARTUCHOS (+8 CARTUCHOS)';

      case 'ammo_cells':
        if (ammo.cells >= ammo.maxCells) return null;
        ammo.cells = Math.min(ammo.maxCells, ammo.cells + 40);
        return 'BATERÃA DE ENERGÃA (+40 CÃ‰LULAS)';

      case 'weapon_chainsaw': {
        const wasNew = !player.unlockedWeapons[WeaponId.CHAINSAW];
        player.unlockedWeapons[WeaponId.CHAINSAW] = true;
        if (wasNew) {
          this.requestWeaponSwitch(WeaponId.CHAINSAW, player);
          return 'Â¡MOTOSIERRA DE PLASMA ADQUIRIDA!';
        }
        return null;
      }

      case 'weapon_shotgun': {
        const wasNew = !player.unlockedWeapons[WeaponId.SHOTGUN];
        if (!wasNew && ammo.shells >= ammo.maxShells) return null;
        player.unlockedWeapons[WeaponId.SHOTGUN] = true;
        ammo.shells = Math.min(ammo.maxShells, ammo.shells + 8);
        if (wasNew) {
          this.requestWeaponSwitch(WeaponId.SHOTGUN, player);
          return 'Â¡ESCOPETA DE COMBATE ADQUIRIDA! (+8 CARTUCHOS)';
        }
        return 'ESCOPETA RECOGIDA (+8 CARTUCHOS)';
      }

      case 'weapon_chaingun': {
        const wasNew = !player.unlockedWeapons[WeaponId.CHAINGUN];
        if (!wasNew && ammo.bullets >= ammo.maxBullets) return null;
        player.unlockedWeapons[WeaponId.CHAINGUN] = true;
        ammo.bullets = Math.min(ammo.maxBullets, ammo.bullets + 30);
        if (wasNew) {
          this.requestWeaponSwitch(WeaponId.CHAINGUN, player);
          return 'Â¡AMETRALLADORA ROTATORIA ADQUIRIDA! (+30 BALAS)';
        }
        return 'CHAINGUN RECOGIDA (+30 BALAS)';
      }

      case 'weapon_plasma': {
        const wasNew = !player.unlockedWeapons[WeaponId.PLASMA];
        if (!wasNew && ammo.cells >= ammo.maxCells) return null;
        player.unlockedWeapons[WeaponId.PLASMA] = true;
        ammo.cells = Math.min(ammo.maxCells, ammo.cells + 40);
        if (wasNew) {
          this.requestWeaponSwitch(WeaponId.PLASMA, player);
          return 'Â¡RIFLE DE PLASMA UAC ADQUIRIDO! (+40 CÃ‰LULAS)';
        }
        return 'RIFLE DE PLASMA (+40 CÃ‰LULAS)';
      }

      case 'weapon_bfg': {
        const wasNew = !player.unlockedWeapons[WeaponId.BFG];
        if (!wasNew && ammo.cells >= ammo.maxCells) return null;
        player.unlockedWeapons[WeaponId.BFG] = true;
        ammo.cells = Math.min(ammo.maxCells, ammo.cells + 60);
        if (wasNew) {
          this.requestWeaponSwitch(WeaponId.BFG, player);
          return 'Â¡CAÃ‘Ã“N BFG-X 9000 DESBLOQUEADO! (+60 CÃ‰LULAS)';
        }
        return 'CÃ‰LULA DE NÃšCLEO BFG-X (+60 CÃ‰LULAS)';
      }
    }
  }

  private addShake(magnitude: number, duration: number): void {
    this.screenFx.shakeMagnitude = Math.max(this.screenFx.shakeMagnitude, magnitude);
    this.screenFx.shakeTimer = Math.max(this.screenFx.shakeTimer, duration);
  }

  private spawnTransientLight(
    x: number,
    y: number,
    radius: number,
    intensity: number,
    duration: number
  ): void {
    this.transientLights.push({
      x,
      y,
      radius,
      intensity,
      life: duration,
      maxLife: duration
    });
  }

  private updateScreenFxAndLights(
    dt: number,
    elapsedSeconds: number,
    player: PlayerState
  ): void {
    const fx = this.screenFx;
    fx.pickupFlash = Math.max(0, fx.pickupFlash - dt * 2.1);
    if (!player.isDead) {
      fx.damageFlash = Math.max(0, fx.damageFlash - dt * 1.9);
    } else {
      fx.damageFlash = Math.max(0.55, fx.damageFlash - dt * 0.4);
    }
    fx.bfgFlash = Math.max(0, fx.bfgFlash - dt * 1.6);
    fx.hitmarkerTimer = Math.max(0, fx.hitmarkerTimer - dt);
    if (fx.hitmarkerTimer <= 0) {
      fx.hitmarkerCrit = false;
    }
    fx.headshotBannerTimer = Math.max(0, fx.headshotBannerTimer - dt);
    fx.weaponGrinTimer = Math.max(0, fx.weaponGrinTimer - dt);
    fx.ouchTimer = Math.max(0, fx.ouchTimer - dt);

    // Tactical Flashlight interference flicker when heavy monsters lurk nearby or health is critical (<35%)
    const prox = this.enemies.getHorrorProximity(player.x, player.y);
    const heavyStress = prox.nearestHeavyDist < 8.8 ? 1 - prox.nearestHeavyDist / 8.8 : 0;
    const lowHpStress = !player.isDead && player.health < 35 ? (35 - player.health) / 35 : 0;
    const flickerStress = Math.max(heavyStress, lowHpStress * 0.9);

    if (flickerStress > 0.04) {
      const n =
        Math.sin(elapsedSeconds * 19.3) * 0.45 +
        Math.sin(elapsedSeconds * 43.7) * 0.35 +
        Math.cos(elapsedSeconds * 67.1) * 0.2;
      if (n > 0.52 - flickerStress * 0.28) {
        fx.flashlightPower = Math.max(0.28, 1 - flickerStress * (0.45 + n * 0.3));
      } else {
        fx.flashlightPower = Math.min(1, fx.flashlightPower + dt * 5.5);
      }
    } else {
      fx.flashlightPower = Math.min(1, fx.flashlightPower + dt * 4.5);
    }

    const penumbraScale = this.bossHudInfo.flashlightScale ?? 1.0;
    if (penumbraScale < 0.99) {
      fx.flashlightPower = Math.min(fx.flashlightPower, penumbraScale);
    }

    // Decay & slowly drip visor blood droplets
    for (let i = fx.visorDrops.length - 1; i >= 0; i--) {
      const d = fx.visorDrops[i];
      d.alpha -= d.decay * dt;
      d.yPct = Math.min(98, d.yPct + dt * (1.2 + d.sizePx * 0.05));
      d.dripPx = Math.min(44, d.dripPx + dt * 5.5);
      if (d.alpha <= 0.01) {
        fx.visorDrops.splice(i, 1);
      }
    }

    if (fx.shakeTimer > 0) {
      fx.shakeTimer = Math.max(0, fx.shakeTimer - dt);
      fx.shakeMagnitude *= Math.max(0, 1 - dt * 6.5);
      const s = fx.shakeMagnitude;
      player.shakeAngleOffset = Math.sin(elapsedSeconds * 73) * s * 0.022;
      player.shakeZOffset = Math.cos(elapsedSeconds * 89) * s * 0.036;
    } else {
      fx.shakeMagnitude = 0;
      player.shakeAngleOffset = 0;
      player.shakeZOffset = 0;
    }

    for (let i = this.transientLights.length - 1; i >= 0; i--) {
      const l = this.transientLights[i];
      l.life -= dt;
      if (l.life <= 0) {
        this.transientLights.splice(i, 1);
      }
    }
  }

  private addVisorBloodSplatter(dropCount: number): void {
    const drops = this.screenFx.visorDrops;
    for (let i = 0; i < dropCount; i++) {
      // Keep center crosshair area clear enough to aim while splattering visor perimeter & mid-zones
      let xPct = 8 + Math.random() * 84;
      let yPct = 10 + Math.random() * 76;
      if (Math.abs(xPct - 50) < 11 && Math.abs(yPct - 50) < 11) {
        xPct += xPct < 50 ? -14 : 14;
      }
      if (drops.length >= 16) {
        drops.shift();
      }
      drops.push({
        xPct,
        yPct,
        sizePx: 9 + Math.random() * 19,
        dripPx: 2 + Math.random() * 8,
        alpha: 0.72 + Math.random() * 0.22,
        decay: 0.16 + Math.random() * 0.08
      });
    }
  }

  private readonly emitBillboard = (
    x: number,
    y: number,
    zOffset: number,
    scale: number,
    spriteId: SpriteId,
    fullBright: boolean,
    tintMode: 'none' | 'white' | 'red'
  ): void => {
    const idx = this.billboardCursor++;
    let slot = this.billboardPool[idx];
    if (!slot) {
      slot = { x, y, zOffset, scale, spriteId, fullBright, tintMode };
      this.billboardPool[idx] = slot;
    } else {
      slot.x = x;
      slot.y = y;
      slot.zOffset = zOffset;
      slot.scale = scale;
      slot.spriteId = spriteId;
      slot.fullBright = fullBright;
      slot.tintMode = tintMode;
    }
    this.frameBillboards.push(slot);
  };

  private readonly emitLight = (
    x: number,
    y: number,
    radius: number,
    intensity: number
  ): void => {
    const idx = this.lightCursor++;
    let slot = this.lightPool[idx];
    if (!slot) {
      slot = { x, y, radius, intensity };
      this.lightPool[idx] = slot;
    } else {
      slot.x = x;
      slot.y = y;
      slot.radius = radius;
      slot.intensity = intensity;
    }
    this.frameLights.push(slot);
  };

  private rebuildRenderQueues(elapsedSeconds: number, includeEnemies = true): void {
    this.frameBillboards.length = 0;
    this.frameLights.length = 0;
    this.billboardCursor = 0;
    this.lightCursor = 0;

    // 0. Horror Storytelling Props (Fallen Marine comrades, sparking cracked visors, scattered gear & blood)
    for (let i = 0; i < this.mapProps.length; i++) {
      const mp = this.mapProps[i];
      let spriteId = SpriteId.MARINE_CORPSE_SLUMPED;
      let scale = 0.82;

      switch (mp.kind) {
        case 'marine_slumped':
          spriteId = SpriteId.MARINE_CORPSE_SLUMPED;
          scale = 0.82;
          break;
        case 'marine_flicker': {
          const sparkWave =
            Math.sin(elapsedSeconds * 11.4 + i * 3.1) +
            0.7 * Math.cos(elapsedSeconds * 27.9 + i * 1.7);
          const visorSparkOn = sparkWave > 0.58;
          spriteId = visorSparkOn
            ? SpriteId.MARINE_CORPSE_FALLEN_0
            : SpriteId.MARINE_CORPSE_FALLEN_1;
          scale = 0.84;
          if (visorSparkOn) {
            this.emitLight(mp.x, mp.y, 2.3, 4.5);
          }
          break;
        }
        case 'marine_gear':
          spriteId = SpriteId.MARINE_GEAR_SCATTER;
          scale = 0.76;
          if (mp.isMateoAftermath) {
            const mateoSpark =
              Math.sin(elapsedSeconds * 8.2 + i * 2.3) +
              0.75 * Math.cos(elapsedSeconds * 21.4 + i * 1.9);
            if (mateoSpark > 0.78) {
              this.emitLight(mp.x, mp.y, 1.95, 2.9);
            }
          }
          break;
        case 'blood_pool':
          spriteId = SpriteId.GORE_BLOOD_POOL;
          scale = 0.94;
          break;
        case 'gib_pile':
          spriteId = SpriteId.GORE_GIB_PILE;
          scale = 0.84;
          break;
      }

      this.emitBillboard(mp.x, mp.y, mp.z, scale, spriteId, false, 'none');
    }

    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.collected) continue;
      const isKey = p.kind.startsWith('key_');
      const isSpecial = p.kind.startsWith('weapon_') || isKey;
      const bob = Math.sin(elapsedSeconds * 3.4 + p.bobSeed) * 0.045 + 0.055;
      if (isKey) {
        this.emitLight(p.x, p.y, 2.1, 2.5);
      }
      this.emitBillboard(
        p.x,
        p.y,
        p.baseZ + bob,
        p.kind.startsWith('weapon_') ? 0.72 : 0.58,
        p.spriteId,
        isSpecial,
        'none'
      );
    }

    const idleBarrelSprite =
      ((elapsedSeconds * 3.2) | 0) % 2 === 0
        ? SpriteId.BARREL_IDLE_0
        : SpriteId.BARREL_IDLE_1;

    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.status === 'destroyed' || b.status === 'exploding') continue;
      if (b.status === 'detonating') {
        this.emitLight(b.x, b.y, 3.8, 7.2);
      }

      this.emitBillboard(
        b.x,
        b.y,
        b.z,
        0.78,
        idleBarrelSprite,
        false,
        b.hitFlashTimer > 0 || b.status === 'detonating' ? 'white' : 'none'
      );
    }

    if (includeEnemies) {
      this.enemies.appendRenderEntities(this.emitBillboard, this.emitLight);
    }

    // Active projectiles are rendered as true 3D volumetric geometries by ThreeRenderer;
    // only emit their dynamic world lights here (avoiding legacy 2D projectile billboards).
    for (let i = 0; i < this.projectiles.length; i++) {
      const pr = this.projectiles[i];
      if (!pr.alive) continue;

      let lightRad = 4.2;
      let lightInt = 7;

      switch (pr.kind) {
        case 'bfg':
          lightRad = 9.0;
          lightInt = 14.5;
          break;
        case 'imp_fireball':
          lightRad = 5.4;
          lightInt = 9.5;
          break;
        case 'spectre_orb':
          lightRad = 5.6;
          lightInt = 10.5;
          break;
        case 'hell_bolt':
          lightRad = 6.0;
          lightInt = 11.8;
          break;
        case 'boss_orb':
          lightRad = 7.6;
          lightInt = 15.0;
          break;
        case 'plasma':
          break;
      }

      this.emitLight(pr.x, pr.y, lightRad, lightInt);
    }

    for (let i = 0; i < this.transientLights.length; i++) {
      const l = this.transientLights[i];
      const fade = Math.max(0, l.life / l.maxLife);
      this.emitLight(l.x, l.y, l.radius, l.intensity * fade);
    }
  }

  private pickupKindToSprite(kind: PickupKind): SpriteId {
    switch (kind) {
      case 'key_blue':
        return SpriteId.KEY_BLUE;
      case 'key_yellow':
        return SpriteId.KEY_YELLOW;
      case 'key_red':
        return SpriteId.KEY_RED;
      case 'medkit_small':
        return SpriteId.MEDKIT_SMALL;
      case 'medkit_large':
        return SpriteId.MEDKIT_LARGE;
      case 'armor_light':
        return SpriteId.ARMOR_LIGHT;
      case 'armor_heavy':
        return SpriteId.ARMOR_HEAVY;
      case 'ammo_bullets':
        return SpriteId.AMMO_BULLETS;
      case 'ammo_shells':
        return SpriteId.AMMO_SHELLS;
      case 'ammo_cells':
        return SpriteId.AMMO_CELLS;
      case 'weapon_chainsaw':
        return SpriteId.WPN_CHAINSAW;
      case 'weapon_shotgun':
        return SpriteId.WPN_SHOTGUN;
      case 'weapon_chaingun':
        return SpriteId.WPN_CHAINGUN;
      case 'weapon_plasma':
        return SpriteId.WPN_PLASMA;
      case 'weapon_bfg':
        return SpriteId.WPN_BFG;
    }
  }

  /**
   * Coordinates real-time Level 4 dynamic arena mutations (`World`) with 3D particles, audio,
   * obsidian monolith shrapnel AoE, Abyssal Shockwave verticality checks (`floorHeight <= 0.15`),
   * and volcanic thermal geyser ejection so `-1.1` magma chasms can never softlock the player.
   */
  private updateDynamicArenaCombat(
    dt: number,
    player: PlayerState,
    world: World,
    enemyCb: Pick<EnemyAttackCallbacks, 'onSpawnBloodBurst' | 'onSpawnGibBurst' | 'onDropPickup'>
  ): void {
    if (this.volcanicUpdraftCooldown > 0) {
      this.volcanicUpdraftCooldown = Math.max(0, this.volcanicUpdraftCooldown - dt);
    }

    world.updateDynamicMutations(dt, player, this.enemies.enemies, this.mutationEvents);

    // 1. Discrete Mutation Transition Events (Fracture Collapse, Monolith Emergence, Monolith Explosion)
    if (this.mutationEvents.length > 0) {
      let playedFractureSfx = false;
      let playedRiseSfx = false;
      let playedExplodeSfx = false;

      for (let i = 0; i < this.mutationEvents.length; i++) {
        const ev = this.mutationEvents[i];
        const cx = ev.gx + 0.5;
        const cy = ev.gy + 0.5;
        const distToPlayer = Math.hypot(player.x - cx, player.y - cy);

        // Detonate any intact barrel sitting on a fracturing or rising cell
        for (let bIdx = 0; bIdx < this.barrels.length; bIdx++) {
          const b = this.barrels[bIdx];
          if (b.status === 'intact' && (b.x | 0) === ev.gx && (b.y | 0) === ev.gy) {
            this.damageBarrel(b, 999, false);
          }
        }

        if (ev.type === 'fissure_detonated') {
          if (!playedFractureSfx) {
            playedFractureSfx = true;
            this.sound?.playRockFractureCollapse(distToPlayer);
            this.addShake(0.62, 0.36);
          }
          this.particles.spawnObsidianShatter(cx, cy, ev.floorZ + 0.06, false);
          this.spawnTransientLight(cx, cy, 6.2, 14, 0.28);

          // Heavy seismic shatter damage if player ignored the 1.72s crack telegraph!
          if (
            !player.isDead &&
            Math.abs(player.x - cx) <= 0.64 &&
            Math.abs(player.y - cy) <= 0.64 &&
            Math.abs(player.z - ev.floorZ) <= 0.42
          ) {
            const dmg = Math.max(1, Math.round(38 * this.difficulty.enemyDamageMult));
            this.applyPlayerDamage(player, dmg, cx, cy, 3.4, 'FRACTURA SÍSMICA');
          }
        } else if (ev.type === 'monolith_risen') {
          if (!playedRiseSfx) {
            playedRiseSfx = true;
            this.sound?.playObsidianMonolithRise(false, distToPlayer);
            this.addShake(0.38, 0.26);
          }
          this.particles.spawnArenaCrackSparks(cx, cy, ev.floorZ + 0.1, true);
        } else if (ev.type === 'monolith_exploded') {
          if (!playedExplodeSfx) {
            playedExplodeSfx = true;
            this.sound?.playObsidianMonolithRise(true, distToPlayer);
            this.addShake(0.68, 0.34);
          }
          this.particles.spawnObsidianShatter(cx, cy, ev.floorZ + 0.68, true);
          this.spawnTransientLight(cx, cy, 7.8, 16, 0.3);

          // Telegraphed 3D Obsidian Shrapnel AoE (blocked by permanent cover walls)
          const shrapnelRadius = 3.25;
          if (!player.isDead && distToPlayer < shrapnelRadius) {
            if (
              this.enemies.hasLineOfSight(
                cx,
                cy,
                player.x,
                player.y,
                world,
                ev.floorZ + 0.78,
                player.eyeZ
              )
            ) {
              const falloff = 1.0 - (distToPlayer / shrapnelRadius) * 0.65;
              const dmg = Math.max(1, Math.round(44 * falloff * this.difficulty.enemyDamageMult));
              this.applyPlayerDamage(
                player,
                dmg,
                cx,
                cy,
                3.8 * falloff,
                'ESCOMBROS DE OBSIDIANA'
              );
            }
          }

          for (let eIdx = 0; eIdx < this.enemies.enemies.length; eIdx++) {
            const e = this.enemies.enemies[eIdx];
            if (e.aiState === 'DEAD' || e.isBoss) continue;
            const ed = Math.hypot(e.x - cx, e.y - cy);
            if (ed < shrapnelRadius) {
              const falloff = 1.0 - ed / shrapnelRadius;
              const kx = ed > 0.01 ? (e.x - cx) / ed : 1;
              const ky = ed > 0.01 ? (e.y - cy) / ed : 0;
              this.enemies.damageEnemy(e, 95 * falloff, kx, ky, 5.2 * falloff, 'barrel', enemyCb);
            }
          }
        }
      }
    }

    if (!world.hasActiveArenaEffects()) return;

    // 2. Continuous Telegraph Sparks,Tremors & Magma Fissure Embers
    const muts = world.getDynamicMutations();
    let anyTelegraphActive = false;
    for (let i = 0; i < muts.length; i++) {
      const m = muts[i];
      const cx = m.gx + 0.5;
      const cy = m.gy + 0.5;

      if (m.kind === 'telegraph_fissure' || m.kind === 'telegraph_monolith') {
        anyTelegraphActive = true;
        if (Math.random() < dt * (3.5 + m.progress * 9.5)) {
          this.particles.spawnArenaCrackSparks(cx, cy, m.baseFloorH, m.progress > 0.65);
        }
      } else if (m.kind === 'monolith_telegraph_detonate') {
        anyTelegraphActive = true;
        if (Math.random() < dt * (5.5 + m.progress * 11)) {
          this.particles.spawnArenaCrackSparks(cx, cy, m.baseFloorH + 0.85, true);
        }
      } else if (m.kind === 'fissure_active') {
        if (Math.random() < dt * 1.8) {
          this.particles.spawnArenaCrackSparks(cx, cy, m.targetFloorH + 0.08, false);
        }
      }
    }

    if (anyTelegraphActive) {
      this.addShake(0.11, 0.08);
    }

    // 3. Expanding 3D Abyssal Shockwave Ring vs Low Floor (`floorHeight <= 0.15`)
    const shockwaves = world.getActiveShockwaves();
    for (let i = 0; i < shockwaves.length; i++) {
      const sw = shockwaves[i];
      if (!sw.active) continue;

      if (Math.random() < dt * 26) {
        const ang = Math.random() * Math.PI * 2;
        this.particles.spawnArenaCrackSparks(
          sw.x + Math.cos(ang) * sw.currentRadius,
          sw.y + Math.sin(ang) * sw.currentRadius,
          sw.z + 0.05,
          true
        );
      }

      if (!sw.hitPlayer && !player.isDead) {
        const horizDist = Math.hypot(player.x - sw.x, player.y - sw.y);
        if (Math.abs(horizDist - sw.currentRadius) <= sw.ringThickness * 0.56) {
          // Mandatory Verticality: climbing staircases (z >= 0.36) or elevated balconies (z = 0.72) dodges cleanly!
          if (player.z <= sw.maxAffectedFloorZ) {
            sw.hitPlayer = true;
            const dmg = Math.max(1, Math.round(sw.damage * this.difficulty.enemyDamageMult));
            this.applyPlayerDamage(
              player,
              dmg,
              sw.x,
              sw.y,
              4.2,
              'ONDA DE CHOQUE ABISAL'
            );
            player.vz = Math.max(player.vz, 3.1);
          }
        }
      }
    }

    // 4. Anti-Softlock Volcanic Magma Updraft: if player falls into a `-1.1` fissure, scorch & blast back out!
    const pgx = player.x | 0;
    const pgy = player.y | 0;
    if (
      !player.isDead &&
      this.volcanicUpdraftCooldown <= 0 &&
      player.z <= -0.68 &&
      world.isDynamicFissureSunkenAt(pgx, pgy)
    ) {
      this.volcanicUpdraftCooldown = 0.55;
      const burnDmg = Math.max(1, Math.round(22 * this.difficulty.enemyDamageMult));
      this.applyPlayerDamage(player, burnDmg, pgx + 0.5, pgy + 0.5, 0, 'FOSA DE MAGMA ABISAL');

      // Launch upward above 0.0 floor and nudge toward nearest intact non-fissure tile
      player.vz = 6.8;
      const escapeDirs: readonly [number, number][] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
      ];
      for (let d = 0; d < 4; d++) {
        const nx = pgx + escapeDirs[d][0];
        const ny = pgy + escapeDirs[d][1];
        if (!world.isWallOrClosedDoor(nx, ny) && !world.isDynamicFissureSunkenAt(nx, ny)) {
          player.velX = escapeDirs[d][0] * 3.2;
          player.velY = escapeDirs[d][1] * 3.2;
          break;
        }
      }
      this.particles.spawnObsidianShatter(player.x, player.y, -0.95, false);
      this.sound?.playLandingThud(0.95);
    }

    // 5. Incinerate non-boss ground enemies knocked into `-1.1` magma chasms; keep Malakor on solid footing
    for (let i = 0; i < this.enemies.enemies.length; i++) {
      const e = this.enemies.enemies[i];
      if (e.aiState === 'DEAD') continue;
      const egx = e.x | 0;
      const egy = e.y | 0;
      if (!world.isDynamicFissureSunkenAt(egx, egy)) continue;

      if (e.isBoss && e.floorZ < -0.15) {
        e.floorZ = 0;
        e.zOffset = 0;
        e.vz = 0;
      } else if (!e.isBoss && !ENEMY_SPECS[e.archetype].floating && e.floorZ <= -0.82) {
        this.particles.spawnObsidianShatter(e.x, e.y, e.floorZ + 0.2, false);
        this.enemies.damageEnemy(e, e.hp + 999, 0, 0, 0, 'barrel', enemyCb, true);
      }
    }
  }
}
