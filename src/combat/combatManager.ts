import { World } from '../engine/world';
import {
  BarrelEntity,
  BillboardSprite,
  DynamicLight,
  InputSnapshot,
  LevelMap,
  PickupEntity,
  PickupKind,
  PlayerState,
  ProjectileEntity,
  ScreenFxState,
  SpriteId,
  TextureId,
  WeaponId,
  WeaponRuntimeState
} from '../types';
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
const BARREL_SPLASH_RADIUS = 4.35;
const BARREL_MAX_DAMAGE = 96;
const BFG_CHARGE_DURATION = 0.38;

interface transientPointLight {
  x: number;
  y: number;
  radius: number;
  intensity: number;
  life: number;
  maxLife: number;
}

export class CombatManager {
  readonly weaponState: WeaponRuntimeState;
  readonly particles: ParticleSystem25D;
  readonly screenFx: ScreenFxState;

  private readonly pickups: PickupEntity[] = [];
  private readonly barrels: BarrelEntity[] = [];
  private readonly projectiles: ProjectileEntity[] = [];
  private readonly transientLights: transientPointLight[] = [];

  // Preallocated render outputs updated every frame
  private readonly frameBillboards: BillboardSprite[] = [];
  private readonly frameLights: DynamicLight[] = [];

  private nextProjId = 1;

  constructor(map: LevelMap, isLittleEndian: boolean) {
    this.weaponState = createInitialWeaponRuntime(WeaponId.PISTOL);
    this.particles = new ParticleSystem25D(isLittleEndian);
    this.screenFx = {
      shakeTimer: 0,
      shakeMagnitude: 0,
      pickupFlash: 0,
      damageFlash: 0,
      bfgFlash: 0,
      hitmarkerTimer: 0
    };

    for (let i = 0; i < map.pickups.length; i++) {
      const p = map.pickups[i];
      this.pickups.push({
        id: i + 1,
        x: p.x,
        y: p.y,
        kind: p.kind,
        spriteId: this.pickupKindToSprite(p.kind),
        collected: false,
        bobSeed: i * 1.37
      });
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

  getBillboards(): readonly BillboardSprite[] {
    return this.frameBillboards;
  }

  getDynamicLights(): readonly DynamicLight[] {
    return this.frameLights;
  }

  /** Prevents player from walking through intact toxic barrels */
  resolveBarrelCollisions(player: PlayerState): void {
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
  }

  /** Main combat tick: weapons, firing, projectiles, pickups, barrels, particles & screen FX */
  update(
    dt: number,
    elapsedSeconds: number,
    input: InputSnapshot,
    player: PlayerState,
    world: World
  ): string | null {
    let toastMessage: string | null = null;

    // 1. Collect floating pickups
    const pickupMsg = this.updatePickups(player);
    if (pickupMsg) toastMessage = pickupMsg;

    // 2. Weapon selection & lower/raise animation
    const switchMsg = this.updateWeaponSelection(dt, input, player);
    if (switchMsg && !toastMessage) toastMessage = switchMsg;

    // 3. Weapon firing, cooldowns, recoil, pump, chaingun heat & BFG charge
    const fireMsg = this.updateWeaponFiring(dt, input, player, world);
    if (fireMsg && !toastMessage) toastMessage = fireMsg;

    // 4. Advance flying 2.5D projectiles (Plasma & BFG-X)
    this.updateProjectiles(dt, player, world);

    // 5. Advance barrels & chain-reaction explosions
    const barrelMsg = this.updateBarrels(dt, player, world);
    if (barrelMsg) toastMessage = barrelMsg;

    // 6. Advance 2.5D particles & transient dynamic lights
    this.particles.update(dt);
    this.updateScreenFxAndLights(dt, elapsedSeconds, player);

    // 7. Assemble visible billboards & active dynamic lights for Raycaster
    this.rebuildRenderQueues(elapsedSeconds, player);

    return toastMessage;
  }

  private updateWeaponSelection(
    dt: number,
    input: InputSnapshot,
    player: PlayerState
  ): string | null {
    const ws = this.weaponState;
    let msg: string | null = null;

    // Direct slot request (Keys 1..6 or HUD tap)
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
      // Cycle through unlocked weapons (Mouse wheel / Q / Mobile Prev & Next buttons)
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

    // Smooth lower -> swap -> raise transition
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
    if (ws.switchPhase === 'raising') {
      ws.switchPhase = 'lowering';
    } else if (ws.switchPhase === 'ready') {
      ws.switchPhase = 'lowering';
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

    // Shotgun pump progress animation between 0.55s and 0.12s of cooldown
    if (ws.activeWeapon === WeaponId.SHOTGUN && ws.cooldownTimer > 0.08 && ws.muzzleTimer <= 0) {
      ws.pumpProgress = Math.min(1, ws.cooldownTimer / (spec.fireInterval * 0.72));
    } else {
      ws.pumpProgress = 0;
    }

    // Chainsaw ambient motor hum
    if (ws.activeWeapon === WeaponId.CHAINSAW) {
      ws.sawBuzzPhase += dt * (input.fireHeld ? 2.6 : 1.0);
      if (!input.fireHeld) ws.sawCutting = false;
    } else {
      ws.sawCutting = false;
    }

    // Chaingun passive thermal cooling when not firing
    const wantFire = input.fireJustPressed || (spec.automatic && input.fireHeld);
    if (ws.activeWeapon !== WeaponId.CHAINGUN || !wantFire) {
      ws.heat = Math.max(0, ws.heat - dt * 0.42);
    }

    if (ws.switchPhase !== 'ready') return null;

    // Handle BFG-X reactor pre-fire charge sequence
    if (ws.bfgCharging) {
      ws.bfgChargeTimer -= dt;
      this.addShake(0.18, 0.05);
      if (ws.bfgChargeTimer <= 0) {
        ws.bfgCharging = false;
        this.dischargeBfg(player);
      }
      return null;
    }

    if (!wantFire || ws.cooldownTimer > 0) return null;

    if (!hasEnoughAmmo(spec, player.ammo)) {
      if (input.fireJustPressed) {
        return this.autoSwitchOnEmptyAmmo(player);
      }
      return null;
    }

    // Start BFG-X charge before consuming & firing
    if (spec.id === WeaponId.BFG) {
      consumeAmmo(spec, player.ammo);
      ws.bfgCharging = true;
      ws.bfgChargeTimer = BFG_CHARGE_DURATION;
      ws.cooldownTimer = spec.fireInterval;
      return null;
    }

    // Standard fire execution
    consumeAmmo(spec, player.ammo);
    ws.cooldownTimer = spec.fireInterval;
    ws.muzzleTimer = spec.id === WeaponId.CHAINSAW ? 0.05 : 0.075;
    ws.recoil = Math.min(1.25, spec.recoilKick);
    player.muzzleFlash = 1.0;

    if (spec.id === WeaponId.CHAINGUN) {
      ws.spinPhase = (ws.spinPhase + 0.34) % 1;
      ws.heat = Math.min(1, ws.heat + 0.085);
    }

    let madeChainsawContact = false;

    if (spec.id === WeaponId.PLASMA) {
      this.spawnProjectile('plasma', player, spec.spreadRad);
      this.spawnTransientLight(
        player.x + Math.cos(player.angle) * 0.4,
        player.y + Math.sin(player.angle) * 0.4,
        spec.flashLightRadius,
        spec.flashLightIntensity,
        0.09
      );
    } else {
      // Hitscan weapons: Chainsaw melee, Pistol, 7-pellet Shotgun, Rotary Chaingun
      for (let p = 0; p < spec.pellets; p++) {
        const heatSpread = spec.id === WeaponId.CHAINGUN ? ws.heat * 0.025 : 0;
        const yawOffset = (Math.random() - 0.5) * 2 * (spec.spreadRad + heatSpread);
        const hitZOffset = (Math.random() - 0.5) * (spec.pellets > 1 ? 0.14 : 0.03);
        const hitSomething = this.fireHitscanRay(
          player.x,
          player.y,
          player.angle + yawOffset,
          0.48 + hitZOffset,
          spec.range,
          spec.damage,
          world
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

    if (spec.id === WeaponId.CHAINSAW) {
      ws.sawCutting = madeChainsawContact;
      this.addShake(madeChainsawContact ? 0.48 : 0.16, 0.09);
    } else {
      this.addShake(spec.screenShake, 0.11);
    }

    return null;
  }

  private dischargeBfg(player: PlayerState): void {
    const spec = WEAPON_SPECS[WeaponId.BFG];
    const ws = this.weaponState;
    ws.muzzleTimer = 0.18;
    ws.recoil = spec.recoilKick;
    player.muzzleFlash = 1.0;
    this.screenFx.bfgFlash = 0.45;
    this.addShake(spec.screenShake, 0.28);

    this.spawnProjectile('bfg', player, 0);
    this.spawnTransientLight(
      player.x + Math.cos(player.angle) * 0.5,
      player.y + Math.sin(player.angle) * 0.5,
      spec.flashLightRadius,
      spec.flashLightIntensity,
      0.22
    );
  }

  private spawnProjectile(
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
      x: player.x + cosA * 0.38,
      y: player.y + sinA * 0.38,
      z: 0.45,
      vx: cosA * speed,
      vy: sinA * speed,
      radius: kind === 'plasma' ? 0.14 : 0.32,
      directDamage: kind === 'plasma' ? 36 : 320,
      splashRadius: kind === 'plasma' ? 0 : 7.8,
      splashDamage: kind === 'plasma' ? 0 : 240,
      trailTimer: 0,
      alive: true
    });
  }

  /**
   * Traces a single hitscan ray against solid walls/doors (passing through GRATE_WALL!)
   * and intact explosive barrels. Returns true if anything within range was struck.
   */
  private fireHitscanRay(
    startX: number,
    startY: number,
    angle: number,
    impactZ: number,
    maxRange: number,
    damage: number,
    world: World
  ): boolean {
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);

    // 1. Find closest solid wall / closed door distance via DDA
    const wallHit = this.traceWallRay(startX, startY, dirX, dirY, maxRange, world);

    // 2. Check ray-circle intersection against all intact barrels closer than wallHit.dist
    let bestBarrel: BarrelEntity | null = null;
    let bestBarrelDist = wallHit.hit ? wallHit.dist : maxRange;

    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.status !== 'intact' && b.status !== 'detonating') continue;

      const toX = b.x - startX;
      const toY = b.y - startY;
      const proj = toX * dirX + toY * dirY;
      if (proj < 0 || proj > bestBarrelDist) continue;

      const perpSq = toX * toX + toY * toY - proj * proj;
      const hitR = b.radius + 0.08;
      if (perpSq <= hitR * hitR) {
        const hitDist = Math.max(0.05, proj - Math.sqrt(hitR * hitR - perpSq));
        if (hitDist < bestBarrelDist) {
          bestBarrelDist = hitDist;
          bestBarrel = b;
        }
      }
    }

    if (bestBarrel) {
      const hx = startX + dirX * bestBarrelDist;
      const hy = startY + dirY * bestBarrelDist;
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
      // Bullets & plasma pass through empty cells AND see-through steel grates!
      if (wallId === TextureId.NONE || wallId === TextureId.GRATE_WALL) continue;

      if (wallId === TextureId.ARMORED_DOOR) {
        const door = world.getDoorAtIndex(idx);
        const openOffset = door ? door.openOffset : 0;
        if (openOffset >= 0.98) continue;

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

  private updateProjectiles(dt: number, player: PlayerState, world: World): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.alive) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Sub-step movement to prevent high-speed tunneling through walls or barrels
      const subSteps = 3;
      const subDt = dt / subSteps;
      let impacted = false;

      for (let s = 0; s < subSteps; s++) {
        p.x += p.vx * subDt;
        p.y += p.vy * subDt;

        // Check barrel collision
        for (let bIdx = 0; bIdx < this.barrels.length; bIdx++) {
          const b = this.barrels[bIdx];
          if (b.status !== 'intact' && b.status !== 'detonating') continue;
          const dx = p.x - b.x;
          const dy = p.y - b.y;
          const hitR = p.radius + b.radius;
          if (dx * dx + dy * dy <= hitR * hitR) {
            this.damageBarrel(b, p.directDamage, false);
            this.screenFx.hitmarkerTimer = 0.16;
            impacted = true;
            break;
          }
        }
        if (impacted) break;

        // Check solid wall collision (projectiles pass through GRATE_WALL bars!)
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
        } else {
          // Catastrophic BFG-X detonation + emerald ambient flash + area devastation
          this.particles.spawnBfgNova(p.x, p.y, p.z);
          this.spawnTransientLight(p.x, p.y, 13.0, 20, 0.45);
          this.screenFx.bfgFlash = 0.85;

          const distToPlayer = Math.hypot(player.x - p.x, player.y - p.y);
          const shake = Math.max(0.45, 1.35 * (1 - Math.min(1, distToPlayer / 18)));
          this.addShake(shake, 0.42);

          // Devastating BFG-X splash damage across all barrels in blast zone
          for (let bIdx = 0; bIdx < this.barrels.length; bIdx++) {
            const b = this.barrels[bIdx];
            if (b.status !== 'intact') continue;
            const d = Math.hypot(b.x - p.x, b.y - p.y);
            if (d <= p.splashRadius) {
              const dmg = p.splashDamage * (1 - (d / p.splashRadius) * 0.65);
              this.damageBarrel(b, dmg, true, d * 0.015);
              this.screenFx.hitmarkerTimer = 0.22;
            }
          }
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      // Emit luminous 2.5D energy trail motes
      p.trailTimer -= dt;
      if (p.trailTimer <= 0) {
        if (p.kind === 'plasma') {
          p.trailTimer = 0.016;
          this.particles.spawnPlasmaTrail(p.x, p.y, p.z);
        } else {
          p.trailTimer = 0.022;
          this.particles.spawnBfgTrail(p.x, p.y, p.z);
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
    if (wall === TextureId.ARMORED_DOOR) {
      const door = world.getDoorAtIndex(idx);
      return !door || door.openOffset < 0.72;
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

  private updateBarrels(dt: number, player: PlayerState, world: World): string | null {
    let playerResetMsg: string | null = null;

    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (b.hitFlashTimer > 0) {
        b.hitFlashTimer = Math.max(0, b.hitFlashTimer - dt);
      }

      if (b.status === 'detonating') {
        b.timer -= dt;
        if (b.timer <= 0) {
          // BOOM! Detonate barrel & trigger shockwave chain reaction!
          b.status = 'exploding';
          b.timer = 0;
          this.particles.spawnBarrelExplosion(b.x, b.y);
          this.spawnTransientLight(b.x, b.y, 9.2, 16, 0.36);

          // Screen shake proportional to proximity
          const playerDist = Math.hypot(player.x - b.x, player.y - b.y);
          if (playerDist < 14) {
            const prox = 1 - playerDist / 14;
            this.addShake(0.3 + prox * 0.95, 0.32);
          }

          // Splash damage & knockback to Player
          if (playerDist < BARREL_SPLASH_RADIUS) {
            const falloff = 1 - playerDist / BARREL_SPLASH_RADIUS;
            const rawDmg = Math.round(BARREL_MAX_DAMAGE * falloff * 0.72);
            if (rawDmg > 0) {
              const diedMsg = this.applyPlayerDamage(
                player,
                rawDmg,
                b.x,
                b.y,
                falloff * 3.8,
                world
              );
              if (diedMsg) playerResetMsg = diedMsg;
            }
          }

          // Chain-reaction splash damage to neighboring barrels!
          for (let j = 0; j < this.barrels.length; j++) {
            if (i === j) continue;
            const other = this.barrels[j];
            if (other.status !== 'intact') continue;
            const dist = Math.hypot(other.x - b.x, other.y - b.y);
            if (dist < BARREL_SPLASH_RADIUS) {
              const falloff = 1 - dist / BARREL_SPLASH_RADIUS;
              const splashDmg = BARREL_MAX_DAMAGE * falloff * 1.15;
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

    return playerResetMsg;
  }

  private applyPlayerDamage(
    player: PlayerState,
    amount: number,
    srcX: number,
    srcY: number,
    knockback: number,
    world: World
  ): string | null {
    // Classic DOOM Armor absorption: armor absorbs 50% of incoming damage
    let healthDmg = amount;
    if (player.armor > 0) {
      const absorbed = Math.min(player.armor, Math.ceil(amount * 0.5));
      player.armor -= absorbed;
      healthDmg -= absorbed;
    }

    player.health -= healthDmg;
    this.screenFx.damageFlash = Math.min(1, this.screenFx.damageFlash + 0.35 + amount * 0.012);

    // Physical shockwave pushback
    const dx = player.x - srcX;
    const dy = player.y - srcY;
    const d = Math.hypot(dx, dy);
    if (d > 0.01) {
      player.velX += (dx / d) * knockback;
      player.velY += (dy / d) * knockback;
    }

    // Emergency UAC combat revival if player blows themselves up testing barrels
    if (player.health <= 0) {
      player.health = 100;
      player.armor = 50;
      player.x = world.map.spawnX;
      player.y = world.map.spawnY;
      player.velX = 0;
      player.velY = 0;
      this.screenFx.damageFlash = 0.95;
      return 'TRAUMA CRÍTICO // REANIMACIÓN MÉDICA UAC ACTIVADA';
    }
    return null;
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
        this.screenFx.pickupFlash = Math.min(0.85, this.screenFx.pickupFlash + 0.5);
        return result;
      }
    }
    return null;
  }

  private tryApplyPickup(kind: PickupKind, player: PlayerState): string | null {
    const ammo = player.ammo;

    switch (kind) {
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
        ammo.bullets = Math.min(ammo.maxBullets, ammo.bullets + 25);
        return 'CAJA DE MUNICIÓN (+25 BALAS)';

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
    fx.damageFlash = Math.max(0, fx.damageFlash - dt * 1.9);
    fx.bfgFlash = Math.max(0, fx.bfgFlash - dt * 1.6);
    fx.hitmarkerTimer = Math.max(0, fx.hitmarkerTimer - dt);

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

  private rebuildRenderQueues(elapsedSeconds: number, _player: PlayerState): void {
    this.frameBillboards.length = 0;
    this.frameLights.length = 0;

    // 1. Floating & glowing pickups
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.collected) continue;
      const isWeapon = p.kind.startsWith('weapon_');
      const bob = Math.sin(elapsedSeconds * 3.4 + p.bobSeed) * 0.045 + 0.055;
      this.frameBillboards.push({
        x: p.x,
        y: p.y,
        zOffset: bob,
        scale: isWeapon ? 0.72 : 0.58,
        spriteId: p.spriteId,
        fullBright: isWeapon,
        tintWhite: false
      });
    }

    // 2. Intact, detonating & exploding toxic barrels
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
          tintWhite: false
        });
      } else {
        this.frameBillboards.push({
          x: b.x,
          y: b.y,
          zOffset: 0,
          scale: 0.78,
          spriteId: idleBarrelSprite,
          fullBright: false,
          tintWhite: b.hitFlashTimer > 0 || b.status === 'detonating'
        });
      }
    }

    // 3. Flying 2.5D Energy Projectiles + dynamic traveling corridor lights!
    for (let i = 0; i < this.projectiles.length; i++) {
      const pr = this.projectiles[i];
      if (!pr.alive) continue;
      const isBfg = pr.kind === 'bfg';
      this.frameBillboards.push({
        x: pr.x,
        y: pr.y,
        zOffset: isBfg ? 0.14 : 0.25,
        scale: isBfg ? 0.72 : 0.42,
        spriteId: isBfg ? SpriteId.PROJ_BFG : SpriteId.PROJ_PLASMA,
        fullBright: true,
        tintWhite: false
      });

      this.frameLights.push({
        x: pr.x,
        y: pr.y,
        radius: isBfg ? 8.5 : 4.2,
        intensity: isBfg ? 14 : 7
      });
    }

    // 4. Transient muzzle flash & barrel explosion dynamic lights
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
