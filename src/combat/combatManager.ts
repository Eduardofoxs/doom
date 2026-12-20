import { ProceduralSoundEngine } from '../audio/soundEngine';
import { World } from '../engine/world';
import { BossController, BossHudInfo } from '../entities/bossController';
import { ENEMY_SPECS } from '../entities/enemyDefs';
import { EnemyAttackCallbacks, EnemyManager } from '../entities/enemyManager';
import {
  BarrelEntity,
  BillboardSprite,
  DamageDirection,
  DevFlags,
  DifficultyProfile,
  DynamicLight,
  EnemyEntity,
  InputSnapshot,
  LevelMap,
  MapPropSpawn,
  PickupEntity,
  PickupKind,
  PlayerState,
  ProjectileEntity,
  ProjectileKind,
  ScreenFxState,
  SpriteId,
  TextureId,
  WeaponId,
  WeaponRuntimeState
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
  private readonly pickups: PickupEntity[] = [];
  private readonly barrels: BarrelEntity[] = [];
  private readonly projectiles: ProjectileEntity[] = [];
  private readonly transientLights: TransientPointLight[] = [];
  private mapProps: MapPropSpawn[] = [];

  private readonly frameBillboards: BillboardSprite[] = [];
  private readonly frameLights: DynamicLight[] = [];

  private nextProjId = 1;
  private nextPickupId = 1;
  private mapItemsTotal = 0;
  private mapItemsCollected = 0;
  private hazardTickTimer = 0;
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
      weaponGrinTimer: 0,
      ouchTimer: 0,
      flashlightPower: 1.0,
      visorDrops: []
    };

    this.reset(map, WeaponId.PISTOL);
  }

  /** Resets level entities while optionally keeping the player's currently equipped weapon across sectors */
  reset(map: LevelMap, equippedWeapon: WeaponId = WeaponId.PISTOL): void {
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
    this.screenFx.weaponGrinTimer = 0;
    this.screenFx.ouchTimer = 0;
    this.screenFx.flashlightPower = 1.0;
    this.screenFx.visorDrops.length = 0;
    this.mapProps = map.props ? [...map.props] : [];

    for (let i = 0; i < map.pickups.length; i++) {
      const p = map.pickups[i];
      this.spawnPickupEntity(p.x, p.y, p.kind, true);
    }

    for (let i = 0; i < map.barrels.length; i++) {
      const b = map.barrels[i];
      this.barrels.push({
        id: i + 1,
        x: b.x,
        y: b.y,
        radius: BARREL_RADIUS,
        hp: BARREL_INITIAL_HP,
        status: 'intact',
        timer: 0,
        hitFlashTimer: 0
      });
    }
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
      onDropPickup: (x: number, y: number, kind: PickupKind) => {
        this.spawnPickupEntity(x, y, kind, false);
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
      onDropPickup: (x: number, y: number, kind: PickupKind) => {
        this.spawnPickupEntity(x, y, kind, false);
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
        this.spawnEnemyProjectile(attacker, kind, angle, speed, damage);
      },
      onEnemyMeleePlayer: (attacker, damage, attackerName) => {
        this.applyPlayerDamage(player, damage, attacker.x, attacker.y, 2.8, attackerName);
      },
      onBossRangedAttack: (boss, angleToTarget) => {
        this.bossController.executeBossVolley(boss, angleToTarget, {
          onFireProjectile: (b, kind, ang, spd, dmg) => {
            const scaledDmg = Math.max(1, Math.round(dmg * this.difficulty.enemyDamageMult));
            this.spawnEnemyProjectile(b, kind, ang, spd, scaledDmg);
          }
        });
      },
      onSpawnBloodBurst: (x, y, z, color, count) => {
        this.particles.spawnBloodSplatter(x, y, z, color, count);
      },
      onSpawnGibBurst: (x, y, z, color) => {
        this.particles.spawnGoreGibs(x, y, z, color, 20);
      },
      onDropPickup: (x, y, kind) => {
        this.spawnPickupEntity(x, y, kind, false);
      }
    };

    this.enemies.update(dt, elapsedSeconds, player, this.barrels, world, enemyCallbacks);

    this.bossHudInfo = this.bossController.update(
      dt,
      elapsedSeconds,
      this.enemies,
      player.x,
      player.y,
      {
        onFireProjectile: (b, kind, ang, spd, dmg) => {
          const scaledDmg = Math.max(1, Math.round(dmg * this.difficulty.enemyDamageMult));
          this.spawnEnemyProjectile(b, kind, ang, spd, scaledDmg);
        },
        onBossExplosionFx: (bx, by, isFinal) => {
          this.sound?.playBossExplosion(isFinal);
          this.particles.spawnBarrelExplosion(bx, by);
          if (isFinal) {
            this.particles.spawnBfgNova(bx, by, 0.5);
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
        onToast: (msg) => {
          toastMessage = msg;
        },
        onBossDefeatedVictory: () => {
          this.onBossVictoryCallback?.();
        }
      }
    );

    // 6. Advance flying 2.5D projectiles
    this.updateProjectiles(dt, player, world, enemyCallbacks);

    // 7. Advance barrels & chain-reaction explosions
    this.updateBarrels(dt, player, world, enemyCallbacks);

    // 8. Advance 2.5D particles & transient dynamic lights
    this.particles.update(dt);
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

    const hazard = world.sampleFloorHazard(player.x, player.y);
    this.activeFloorHazard = hazard;
    if (!hazard) {
      this.hazardTickTimer = Math.max(0, this.hazardTickTimer - dt * 2);
      return null;
    }

    this.hazardTickTimer += dt;
    const interval = hazard === 'lava' ? 0.5 : 0.58;
    if (this.hazardTickTimer >= interval) {
      this.hazardTickTimer = 0;
      const baseDmg = hazard === 'lava' ? 10 : 6;
      const dmg = Math.max(1, Math.round(baseDmg * this.difficulty.enemyDamageMult));
      const label =
        hazard === 'lava' ? 'MAGMA INCANDESCENTE' : 'LODO ÁCIDO RADIACTIVO';
      this.applyPlayerDamage(player, dmg, player.x, player.y, 0, label);
      return `⚠ PELIGRO AMBIENTAL: ${label} ⚠`;
    }
    return null;
  }

  private spawnPickupEntity(
    x: number,
    y: number,
    kind: PickupKind,
    fromMap: boolean
  ): void {
    const id = this.nextPickupId++;
    if (fromMap) {
      this.mapItemsTotal++;
    }
    this.pickups.push({
      id,
      x,
      y,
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
          msg = `ARMA [${target}] NO DESBLOQUEADA AÚN`;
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
        return `SIN MUNICIÓN // CAMBIANDO A ${WEAPON_SPECS[wid].shortName}`;
      }
    }
    return 'SIN MUNICIÓN';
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
      spec.id === WeaponId.CHAINSAW ? 7.5 : 16.5,
      world
    );

    if (spec.id === WeaponId.CHAINGUN) {
      ws.spinPhase = (ws.spinPhase + 0.34) % 1;
      ws.heat = Math.min(1, ws.heat + 0.085);
    }

    let madeChainsawContact = false;

    if (spec.id === WeaponId.PLASMA) {
      this.spawnPlayerProjectile('plasma', player, spec.spreadRad);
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

      for (let p = 0; p < spec.pellets; p++) {
        const heatSpread = spec.id === WeaponId.CHAINGUN ? ws.heat * 0.025 : 0;
        const yawOffset = (Math.random() - 0.5) * 2 * (spec.spreadRad + heatSpread);
        const hitZOffset = (Math.random() - 0.5) * (spec.pellets > 1 ? 0.14 : 0.03);
        const hitSomething = this.firePlayerHitscanRay(
          player.x,
          player.y,
          player.angle + yawOffset,
          0.48 + hitZOffset,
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
    this.spawnPlayerProjectile('bfg', player, 0);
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
    spreadRad: number
  ): void {
    const ang = player.angle + (Math.random() - 0.5) * 2 * spreadRad;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const speed = kind === 'plasma' ? 18.5 : 10.5;

    this.projectiles.push({
      id: this.nextProjId++,
      kind,
      owner: 'player',
      x: player.x + cosA * 0.38,
      y: player.y + sinA * 0.38,
      z: 0.45,
      vx: cosA * speed,
      vy: sinA * speed,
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
    damage: number
  ): void {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    this.projectiles.push({
      id: this.nextProjId++,
      kind,
      owner: attacker.id,
      ownerArchetype: attacker.archetype,
      x: attacker.x + cosA * (attacker.radius + 0.16),
      y: attacker.y + sinA * (attacker.radius + 0.16),
      z: (attacker.isBoss ? 0.56 : 0.44) + attacker.zOffset,
      vx: cosA * speed,
      vy: sinA * speed,
      radius: kind === 'boss_orb' ? 0.22 : 0.16,
      directDamage: damage,
      splashRadius: 0,
      splashDamage: 0,
      trailTimer: 0,
      alive: true
    });
  }

  private firePlayerHitscanRay(
    startX: number,
    startY: number,
    angle: number,
    impactZ: number,
    maxRange: number,
    damage: number,
    knockForce: number,
    world: World,
    weaponId: WeaponId = WeaponId.PISTOL
  ): boolean {
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);

    const wallHit = this.traceWallRay(startX, startY, dirX, dirY, maxRange, world);
    let bestDist = wallHit.hit ? wallHit.dist : maxRange;

    let bestBarrel: BarrelEntity | null = null;
    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.status !== 'intact' && b.status !== 'detonating') continue;

      const toX = b.x - startX;
      const toY = b.y - startY;
      const proj = toX * dirX + toY * dirY;
      if (proj < 0 || proj > bestDist) continue;

      const perpSq = toX * toX + toY * toY - proj * proj;
      const hitR = b.radius + 0.08;
      if (perpSq <= hitR * hitR) {
        const hitDist = Math.max(0.05, proj - Math.sqrt(hitR * hitR - perpSq));
        if (hitDist < bestDist) {
          bestDist = hitDist;
          bestBarrel = b;
        }
      }
    }

    let bestEnemy: EnemyEntity | null = null;
    const enemyList = this.enemies.enemies;
    for (let i = 0; i < enemyList.length; i++) {
      const e = enemyList[i];
      if (e.aiState === 'DEAD') continue;

      const toX = e.x - startX;
      const toY = e.y - startY;
      const proj = toX * dirX + toY * dirY;
      if (proj < 0 || proj > bestDist) continue;

      const perpSq = toX * toX + toY * toY - proj * proj;
      const hitR = e.radius + 0.1;
      if (perpSq <= hitR * hitR) {
        const hitDist = Math.max(0.05, proj - Math.sqrt(hitR * hitR - perpSq));
        if (hitDist < bestDist) {
          bestDist = hitDist;
          bestEnemy = e;
          bestBarrel = null;
        }
      }
    }

    if (bestEnemy) {
      const hx = startX + dirX * bestDist;
      const hy = startY + dirY * bestDist;
      const spec = ENEMY_SPECS[bestEnemy.archetype];
      this.particles.spawnBloodSplatter(hx, hy, impactZ + bestEnemy.zOffset, spec.bloodColor, 14);

      const closeGoreKillCandidate =
        weaponId === WeaponId.CHAINSAW ||
        (weaponId === WeaponId.SHOTGUN && bestDist <= 3.6);

      const killed = this.enemies.damageEnemy(
        bestEnemy,
        damage,
        dirX,
        dirY,
        knockForce,
        'player',
        {
          onSpawnBloodBurst: (x, y, z, col, cnt) =>
            this.particles.spawnBloodSplatter(x, y, z, col, cnt),
          onSpawnGibBurst: (x, y, z, col) =>
            this.particles.spawnGoreGibs(x, y, z, col, 18),
          onDropPickup: (x, y, kind) => this.spawnPickupEntity(x, y, kind, false)
        },
        closeGoreKillCandidate
      );

      // Visceral blood droplets splattered across player's visor on close-range chainsaw/shotgun carnage
      if (
        (weaponId === WeaponId.CHAINSAW && bestDist <= 2.3 && Math.random() < 0.45) ||
        (killed && bestDist <= 3.6 && (weaponId === WeaponId.SHOTGUN || weaponId === WeaponId.CHAINSAW))
      ) {
        this.addVisorBloodSplatter(killed ? 4 : 1);
      }

      this.screenFx.hitmarkerTimer = 0.14;
      return true;
    }

    if (bestBarrel) {
      const hx = startX + dirX * bestDist;
      const hy = startY + dirY * bestDist;
      this.particles.spawnBarrelHit(hx, hy, impactZ);
      this.damageBarrel(bestBarrel, damage, false);
      this.screenFx.hitmarkerTimer = 0.14;
      return true;
    }

    if (wallHit.hit) {
      this.particles.spawnWallImpact(
        wallHit.x,
        wallHit.y,
        Math.max(0.08, Math.min(0.92, impactZ)),
        wallHit.normX,
        wallHit.normY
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
    const maxRange = 22;

    this.spawnTransientLight(
      attacker.x + dirX * 0.25,
      attacker.y + dirY * 0.25,
      4.5,
      8,
      0.08
    );

    const wallHit = this.traceWallRay(attacker.x, attacker.y, dirX, dirY, maxRange, world);
    let bestDist = wallHit.hit ? wallHit.dist : maxRange;
    let hitType: 'wall' | 'player' | 'enemy' | 'barrel' = 'wall';
    let hitEnemy: EnemyEntity | null = null;
    let hitBarrel: BarrelEntity | null = null;

    if (!player.isDead) {
      const toPX = player.x - attacker.x;
      const toPY = player.y - attacker.y;
      const proj = toPX * dirX + toPY * dirY;
      if (proj > 0 && proj < bestDist) {
        const perpSq = toPX * toPX + toPY * toPY - proj * proj;
        const pRad = player.radius + 0.08;
        if (perpSq <= pRad * pRad) {
          bestDist = Math.max(0.05, proj - Math.sqrt(pRad * pRad - perpSq));
          hitType = 'player';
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
          bestDist = Math.max(0.05, proj - Math.sqrt(eRad * eRad - perpSq));
          hitType = 'enemy';
          hitEnemy = other;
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
          bestDist = Math.max(0.05, proj - Math.sqrt(b.radius * b.radius - perpSq));
          hitType = 'barrel';
          hitBarrel = b;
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
        0.45,
        spec.bloodColor,
        8
      );
      this.enemies.damageEnemy(hitEnemy, damage, dirX, dirY, 1.8, attacker, {
        onSpawnBloodBurst: (x, y, z, col, cnt) =>
          this.particles.spawnBloodSplatter(x, y, z, col, cnt),
        onDropPickup: (x, y, kind) => this.spawnPickupEntity(x, y, kind, false)
      });
    } else if (hitType === 'barrel' && hitBarrel) {
      this.particles.spawnBarrelHit(hitBarrel.x, hitBarrel.y, 0.42);
      this.damageBarrel(hitBarrel, damage, false);
    } else if (wallHit.hit) {
      this.particles.spawnWallImpact(
        wallHit.x,
        wallHit.y,
        0.48,
        wallHit.normX,
        wallHit.normY
      );
    }
  }

  private traceWallRay(
    posX: number,
    posY: number,
    rayDirX: number,
    rayDirY: number,
    maxDist: number,
    world: World
  ): { hit: boolean; dist: number; x: number; y: number; normX: number; normY: number } {
    const map = world.map;
    let mapX = posX | 0;
    let mapY = posY | 0;

    const deltaDistX = Math.abs(rayDirX) < 1e-8 ? 1e30 : Math.abs(1 / rayDirX);
    const deltaDistY = Math.abs(rayDirY) < 1e-8 ? 1e30 : Math.abs(1 / rayDirY);

    const stepX = rayDirX < 0 ? -1 : 1;
    let sideDistX = (rayDirX < 0 ? posX - mapX : mapX + 1.0 - posX) * deltaDistX;

    const stepY = rayDirY < 0 ? -1 : 1;
    let sideDistY = (rayDirY < 0 ? posY - mapY : mapY + 1.0 - posY) * deltaDistY;

    let side = 0;

    for (let step = 0; step < 64; step++) {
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
      if (dist > maxDist) {
        return { hit: false, dist: maxDist, x: 0, y: 0, normX: 0, normY: 0 };
      }

      if (mapX < 0 || mapX >= map.width || mapY < 0 || mapY >= map.height) {
        return {
          hit: true,
          dist,
          x: posX + rayDirX * dist,
          y: posY + rayDirY * dist,
          normX: side === 0 ? -stepX : 0,
          normY: side === 1 ? -stepY : 0
        };
      }

      const idx = (mapY << map.widthShift) + mapX;
      const wallId = map.wallGrid[idx];
      if (wallId === TextureId.NONE || wallId === TextureId.GRATE_WALL) continue;

      const door = world.getDoorAtIndex(idx);
      if (door !== undefined) {
        const openOffset = door.openOffset;
        if (openOffset >= 0.98) continue;

        if (door.kind === 'secret') {
          const hitCoord = side === 0 ? posY + rayDirY * dist : posX + rayDirX * dist;
          if (hitCoord - Math.floor(hitCoord) < openOffset) continue;
          return {
            hit: true,
            dist,
            x: posX + rayDirX * dist,
            y: posY + rayDirY * dist,
            normX: side === 0 ? -stepX : 0,
            normY: side === 1 ? -stepY : 0
          };
        }

        const doorDist =
          side === 0 ? sideDistX - deltaDistX * 0.5 : sideDistY - deltaDistY * 0.5;
        if (doorDist > maxDist) {
          return { hit: false, dist: maxDist, x: 0, y: 0, normX: 0, normY: 0 };
        }
        const hitCoord = side === 0 ? posY + rayDirY * doorDist : posX + rayDirX * doorDist;
        const cellStart = side === 0 ? mapY : mapX;
        if (hitCoord < cellStart || hitCoord >= cellStart + 1) continue;
        if (hitCoord - cellStart < openOffset) continue;

        return {
          hit: true,
          dist: doorDist,
          x: posX + rayDirX * doorDist,
          y: posY + rayDirY * doorDist,
          normX: side === 0 ? -stepX : 0,
          normY: side === 1 ? -stepY : 0
        };
      }

      return {
        hit: true,
        dist,
        x: posX + rayDirX * dist,
        y: posY + rayDirY * dist,
        normX: side === 0 ? -stepX : 0,
        normY: side === 1 ? -stepY : 0
      };
    }

    return { hit: false, dist: maxDist, x: 0, y: 0, normX: 0, normY: 0 };
  }

  private updateProjectiles(
    dt: number,
    player: PlayerState,
    world: World,
    enemyCb: Pick<EnemyAttackCallbacks, 'onSpawnBloodBurst' | 'onDropPickup'>
  ): void {
    const enemyList = this.enemies.enemies;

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

        if (p.owner !== 'player' && !player.isDead) {
          const dx = p.x - player.x;
          const dy = p.y - player.y;
          const hitR = p.radius + player.radius;
          if (dx * dx + dy * dy <= hitR * hitR) {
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

        for (let eIdx = 0; eIdx < enemyList.length; eIdx++) {
          const e = enemyList[eIdx];
          if (e.aiState === 'DEAD') continue;
          if (p.owner === e.id) continue;

          const dx = p.x - e.x;
          const dy = p.y - e.y;
          const hitR = p.radius + e.radius;
          if (dx * dx + dy * dy <= hitR * hitR) {
            const attacker =
              p.owner === 'player' ? 'player' : (this.enemies.getEnemyById(p.owner) ?? 'barrel');

            const spec = ENEMY_SPECS[e.archetype];
            this.particles.spawnBloodSplatter(p.x, p.y, p.z, spec.bloodColor, 11);
            this.enemies.damageEnemy(
              e,
              p.directDamage,
              dirX,
              dirY,
              p.kind === 'bfg' ? 7.5 : 2.6,
              attacker,
              enemyCb,
              p.kind === 'bfg'
            );

            if (p.owner === 'player') {
              this.screenFx.hitmarkerTimer = 0.16;
            }
            impacted = true;
            break;
          }
        }
        if (impacted) break;

        for (let bIdx = 0; bIdx < this.barrels.length; bIdx++) {
          const b = this.barrels[bIdx];
          if (b.status !== 'intact' && b.status !== 'detonating') continue;
          const dx = p.x - b.x;
          const dy = p.y - b.y;
          const hitR = p.radius + b.radius;
          if (dx * dx + dy * dy <= hitR * hitR) {
            this.damageBarrel(b, p.directDamage, false);
            if (p.owner === 'player') {
              this.screenFx.hitmarkerTimer = 0.16;
            }
            impacted = true;
            break;
          }
        }
        if (impacted) break;

        if (this.isSolidForProjectile(p.x, p.y, world)) {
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
            const d = Math.hypot(e.x - p.x, e.y - p.y);
            if (d <= p.splashRadius) {
              const falloff = 1 - (d / p.splashRadius) * 0.6;
              const dmg = p.splashDamage * falloff;
              const kx = d > 0.01 ? (e.x - p.x) / d : dirX;
              const ky = d > 0.01 ? (e.y - p.y) / d : dirY;
              this.enemies.damageEnemy(e, dmg, kx, ky, 8.5 * falloff, 'player', enemyCb, true);
              this.screenFx.hitmarkerTimer = 0.24;
            }
          }

          for (let bIdx = 0; bIdx < this.barrels.length; bIdx++) {
            const b = this.barrels[bIdx];
            if (b.status !== 'intact') continue;
            const d = Math.hypot(b.x - p.x, b.y - p.y);
            if (d <= p.splashRadius) {
              const dmg = p.splashDamage * (1 - (d / p.splashRadius) * 0.65);
              this.damageBarrel(b, dmg, true, d * 0.015);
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
          this.particles.spawnBarrelExplosion(b.x, b.y);
          this.spawnTransientLight(b.x, b.y, 9.4, 16, 0.36);
          this.enemies.alertBySound(b.x, b.y, 19.5, world);

          const playerDist = Math.hypot(player.x - b.x, player.y - b.y);
          this.sound?.playBarrelExplosion(playerDist);
          if (playerDist < 14) {
            const prox = 1 - playerDist / 14;
            this.addShake(0.32 + prox * 0.95, 0.32);
          }

          if (!player.isDead && playerDist < BARREL_SPLASH_RADIUS) {
            const falloff = 1 - playerDist / BARREL_SPLASH_RADIUS;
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
            const ed = Math.hypot(e.x - b.x, e.y - b.y);
            if (ed < BARREL_SPLASH_RADIUS) {
              const falloff = 1 - ed / BARREL_SPLASH_RADIUS;
              const dmg = BARREL_MAX_ENEMY_DAMAGE * falloff;
              const kx = ed > 0.01 ? (e.x - b.x) / ed : 1;
              const ky = ed > 0.01 ? (e.y - b.y) / ed : 0;
              this.enemies.damageEnemy(e, dmg, kx, ky, 7.6 * falloff, 'barrel', enemyCb);
              this.screenFx.hitmarkerTimer = 0.2;
            }
          }

          for (let j = 0; j < this.barrels.length; j++) {
            if (i === j) continue;
            const other = this.barrels[j];
            if (other.status !== 'intact') continue;
            const dist = Math.hypot(other.x - b.x, other.y - b.y);
            if (dist < BARREL_SPLASH_RADIUS) {
              const falloff = 1 - dist / BARREL_SPLASH_RADIUS;
              const splashDmg = BARREL_MAX_ENEMY_DAMAGE * falloff;
              this.damageBarrel(other, splashDmg, true, 0.08 + dist * 0.028);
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
        return '🔑 ¡TARJETA DE ACCESO AZUL ADQUIRIDA!';

      case 'key_yellow':
        if (player.keys.yellow) return null;
        player.keys.yellow = true;
        return '🔑 ¡TARJETA DE ACCESO AMARILLA ADQUIRIDA!';

      case 'key_red':
        if (player.keys.red) return null;
        player.keys.red = true;
        return '🔑 ¡TARJETA DE ACCESO ROJA ADQUIRIDA!';

      case 'medkit_small':
        if (player.health >= player.maxHealth) return null;
        player.health = Math.min(player.maxHealth, player.health + 25);
        return 'BOTIQUÍN DE CAMPO (+25 SALUD)';

      case 'medkit_large':
        if (player.health >= player.maxHealth) return null;
        player.health = Math.min(player.maxHealth, player.health + 50);
        return 'UNIDAD MÉDICA UAC (+50 SALUD)';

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
        return 'MUNICIÓN RECOGIDA (+18 BALAS)';

      case 'ammo_shells':
        if (ammo.shells >= ammo.maxShells) return null;
        ammo.shells = Math.min(ammo.maxShells, ammo.shells + 8);
        return 'CAJA DE CARTUCHOS (+8 CARTUCHOS)';

      case 'ammo_cells':
        if (ammo.cells >= ammo.maxCells) return null;
        ammo.cells = Math.min(ammo.maxCells, ammo.cells + 40);
        return 'BATERÍA DE ENERGÍA (+40 CÉLULAS)';

      case 'weapon_chainsaw': {
        const wasNew = !player.unlockedWeapons[WeaponId.CHAINSAW];
        player.unlockedWeapons[WeaponId.CHAINSAW] = true;
        if (wasNew) {
          this.requestWeaponSwitch(WeaponId.CHAINSAW, player);
          return '¡MOTOSIERRA DE PLASMA ADQUIRIDA!';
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
          return '¡ESCOPETA DE COMBATE ADQUIRIDA! (+8 CARTUCHOS)';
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
          return '¡AMETRALLADORA ROTATORIA ADQUIRIDA! (+30 BALAS)';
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
          return '¡RIFLE DE PLASMA UAC ADQUIRIDO! (+40 CÉLULAS)';
        }
        return 'RIFLE DE PLASMA (+40 CÉLULAS)';
      }

      case 'weapon_bfg': {
        const wasNew = !player.unlockedWeapons[WeaponId.BFG];
        if (!wasNew && ammo.cells >= ammo.maxCells) return null;
        player.unlockedWeapons[WeaponId.BFG] = true;
        ammo.cells = Math.min(ammo.maxCells, ammo.cells + 60);
        if (wasNew) {
          this.requestWeaponSwitch(WeaponId.BFG, player);
          return '¡CAÑÓN BFG-X 9000 DESBLOQUEADO! (+60 CÉLULAS)';
        }
        return 'CÉLULA DE NÚCLEO BFG-X (+60 CÉLULAS)';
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

  private rebuildRenderQueues(elapsedSeconds: number): void {
    this.frameBillboards.length = 0;
    this.frameLights.length = 0;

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
            this.frameLights.push({
              x: mp.x,
              y: mp.y,
              radius: 2.3,
              intensity: 4.5
            });
          }
          break;
        }
        case 'marine_gear':
          spriteId = SpriteId.MARINE_GEAR_SCATTER;
          scale = 0.76;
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

      this.frameBillboards.push({
        x: mp.x,
        y: mp.y,
        zOffset: 0,
        scale,
        spriteId,
        fullBright: false,
        tintMode: 'none'
      });
    }

    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.collected) continue;
      const isSpecial = p.kind.startsWith('weapon_') || p.kind.startsWith('key_');
      const bob = Math.sin(elapsedSeconds * 3.4 + p.bobSeed) * 0.045 + 0.055;
      this.frameBillboards.push({
        x: p.x,
        y: p.y,
        zOffset: bob,
        scale: p.kind.startsWith('weapon_') ? 0.72 : 0.58,
        spriteId: p.spriteId,
        fullBright: isSpecial,
        tintMode: 'none'
      });
    }

    const idleBarrelSprite =
      ((elapsedSeconds * 3.2) | 0) % 2 === 0
        ? SpriteId.BARREL_IDLE_0
        : SpriteId.BARREL_IDLE_1;

    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.status === 'destroyed') continue;

      if (b.status === 'exploding') {
        const stage = Math.min(3, Math.floor((b.timer / 0.44) * 4));
        const expSprite = (SpriteId.BARREL_EXP_0 + stage) as SpriteId;
        this.frameBillboards.push({
          x: b.x,
          y: b.y,
          zOffset: 0.02,
          scale: 1.05 + stage * 0.14,
          spriteId: expSprite,
          fullBright: true,
          tintMode: 'none'
        });
      } else {
        this.frameBillboards.push({
          x: b.x,
          y: b.y,
          zOffset: 0,
          scale: 0.78,
          spriteId: idleBarrelSprite,
          fullBright: false,
          tintMode: b.hitFlashTimer > 0 || b.status === 'detonating' ? 'white' : 'none'
        });
      }
    }

    this.enemies.appendRenderEntities(this.frameBillboards, this.frameLights);

    for (let i = 0; i < this.projectiles.length; i++) {
      const pr = this.projectiles[i];
      if (!pr.alive) continue;

      let spriteId = SpriteId.PROJ_PLASMA;
      let scale = 0.42;
      let lightRad = 4.2;
      let lightInt = 7;

      switch (pr.kind) {
        case 'bfg':
          spriteId = SpriteId.PROJ_BFG;
          scale = 0.74;
          lightRad = 8.8;
          lightInt = 14;
          break;
        case 'imp_fireball':
          spriteId = SpriteId.PROJ_IMP_FIREBALL;
          scale = 0.46;
          lightRad = 4.5;
          lightInt = 8;
          break;
        case 'spectre_orb':
          spriteId = SpriteId.PROJ_SPECTRE_ORB;
          scale = 0.5;
          lightRad = 4.8;
          lightInt = 9;
          break;
        case 'hell_bolt':
          spriteId = SpriteId.PROJ_HELL_BOLT;
          scale = 0.52;
          lightRad = 5.2;
          lightInt = 10;
          break;
        case 'boss_orb':
          spriteId = SpriteId.PROJ_BOSS_ORB;
          scale = 0.66;
          lightRad = 6.8;
          lightInt = 13;
          break;
        case 'plasma':
          break;
      }

      this.frameBillboards.push({
        x: pr.x,
        y: pr.y,
        zOffset: Math.max(0.08, pr.z - scale * 0.42),
        scale,
        spriteId,
        fullBright: true,
        tintMode: 'none'
      });

      this.frameLights.push({
        x: pr.x,
        y: pr.y,
        radius: lightRad,
        intensity: lightInt
      });
    }

    for (let i = 0; i < this.transientLights.length; i++) {
      const l = this.transientLights[i];
      const fade = Math.max(0, l.life / l.maxLife);
      this.frameLights.push({
        x: l.x,
        y: l.y,
        radius: l.radius,
        intensity: l.intensity * fade
      });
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
}
