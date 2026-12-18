/**
 * PHOBOS BREACH - Core Type Contracts (Phase 1 + Phase 2 Combat + Phase 3 Enemies & AI)
 * Strict modular types shared across engine, assets, combat, entities, and input subsystems.
 */

export const TEX_SIZE = 64;
export const TEX_SHIFT = 6; // 2^6 = 64
export const TEX_MASK = 63;
export const LIGHT_LEVELS = 32; // 0 (dark fog) .. 31 (full bright)

export enum TextureId {
  NONE = 0, // Empty wall / Open Skybox when used in ceilingGrid
  TECH_WALL = 1,
  TECH_PIPES = 2,
  HELL_BRICK = 3,
  VOLCANIC_ROCK = 4,
  ARMORED_DOOR = 5,
  DOOR_FRAME = 6,
  TERMINAL_WALL = 7,
  GRATE_WALL = 8,
  LAVA = 9,
  ACID = 10,
  FLOOR_METAL = 11,
  FLOOR_GRATE = 12,
  FLOOR_STONE = 13,
  CEIL_TECH = 14
}

/**
 * 2.5D World Sprite IDs:
 * 0..19: Environment, Pickups & Player Projectiles
 * 20..22: Enemy Projectiles (Fireball, Astral Plasma, Hellfire Bolt)
 * 23..67: 5 Enemy Archetypes x 9 animation frames each (45 frames)
 */
export enum SpriteId {
  BARREL_IDLE_0 = 0,
  BARREL_IDLE_1 = 1,
  BARREL_EXP_0 = 2,
  BARREL_EXP_1 = 3,
  BARREL_EXP_2 = 4,
  BARREL_EXP_3 = 5,
  MEDKIT_SMALL = 6,
  MEDKIT_LARGE = 7,
  ARMOR_LIGHT = 8,
  ARMOR_HEAVY = 9,
  AMMO_BULLETS = 10,
  AMMO_SHELLS = 11,
  AMMO_CELLS = 12,
  WPN_CHAINSAW = 13,
  WPN_SHOTGUN = 14,
  WPN_CHAINGUN = 15,
  WPN_PLASMA = 16,
  WPN_BFG = 17,
  PROJ_PLASMA = 18,
  PROJ_BFG = 19,

  // Enemy 2.5D Projectiles
  PROJ_IMP_FIREBALL = 20,
  PROJ_SPECTRE_ORB = 21,
  PROJ_HELL_BOLT = 22,

  // Base index for procedural enemy sprite blocks (9 frames per archetype)
  ENEMY_SPRITE_BASE = 23
}

export const enum EnemyAnimOffset {
  IDLE = 0,
  WALK_0 = 1,
  WALK_1 = 2,
  ATK_WINDUP = 3,
  ATK_FIRE = 4,
  PAIN = 5,
  DEATH_0 = 6,
  DEATH_1 = 7,
  CORPSE = 8
}

export const ENEMY_FRAMES_PER_ARCHETYPE = 9;

export type EnemyArchetype = 'trooper' | 'imp' | 'demon' | 'spectre' | 'hellknight';

export type EnemyAiState = 'IDLE' | 'ALERT' | 'CHASE' | 'ATTACK' | 'PAIN' | 'DEAD';

export interface EnemyArchetypeSpec {
  archetype: EnemyArchetype;
  displayName: string;
  spriteBlockIndex: number; // 0..4
  maxHp: number;
  speed: number;
  radius: number;
  scale: number;
  floating: boolean;
  painChance: number; // 0..1 probability of entering PAIN state on hit
  painDuration: number;
  meleeRange: number;
  meleeDamage: number;
  attackRange: number;
  rangedDamage: number;
  windupSec: number;
  recoverSec: number;
  cooldownSec: number;
  bloodColor: 'red' | 'violet' | 'green';
  dropsPickup: PickupKind | null;
}

export interface MapEnemySpawn {
  x: number;
  y: number;
  archetype: EnemyArchetype;
  angle?: number;
}

export interface EnemyEntity {
  id: number;
  archetype: EnemyArchetype;
  x: number;
  y: number;
  /** Vertical world offset (used by floating Spectre / Cacodemon) */
  zOffset: number;
  velX: number;
  velY: number;
  angle: number;
  hp: number;
  maxHp: number;
  radius: number;
  aiState: EnemyAiState;
  stateTimer: number;
  attackCooldown: number;
  /** Tracks whether the strike has already been emitted during current ATTACK state */
  attackDidFire: boolean;
  walkCycle: number;
  painFlashTimer: number;
  painTint: 'white' | 'red';
  /** If non-null, this enemy is infighting against another enemy ID instead of the player! */
  targetEnemyId: number | null;
  losCheckCooldown: number;
  aiSeed: number;
}

export enum WeaponId {
  CHAINSAW = 1,
  PISTOL = 2,
  SHOTGUN = 3,
  CHAINGUN = 4,
  PLASMA = 5,
  BFG = 6
}

export type AmmoType = 'none' | 'bullets' | 'shells' | 'cells';

export interface AmmoPool {
  bullets: number;
  shells: number;
  cells: number;
  maxBullets: number;
  maxShells: number;
  maxCells: number;
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  ammoType: AmmoType;
  ammoPerShot: number;
  fireInterval: number;
  automatic: boolean;
  damage: number;
  pellets: number;
  spreadRad: number;
  range: number;
  recoilKick: number;
  screenShake: number;
  flashLightRadius: number;
  flashLightIntensity: number;
}

export type WeaponSwitchPhase = 'ready' | 'lowering' | 'raising';

export interface WeaponRuntimeState {
  activeWeapon: WeaponId;
  pendingWeapon: WeaponId | null;
  switchPhase: WeaponSwitchPhase;
  switchOffset: number;
  cooldownTimer: number;
  muzzleTimer: number;
  recoil: number;
  pumpProgress: number;
  spinPhase: number;
  heat: number;
  sawBuzzPhase: number;
  sawCutting: boolean;
  bfgChargeTimer: number;
  bfgCharging: boolean;
}

export interface TextureFrame {
  raw: Uint32Array;
  emissive: Uint8Array;
  shaded: Uint32Array[];
}

export interface ProceduralTexture {
  id: TextureId;
  name: string;
  transparent: boolean;
  fps: number;
  frames: TextureFrame[];
}

export interface SkyboxTexture {
  width: number;
  height: number;
  pixels: Uint32Array;
}

export interface TextureBank {
  isLittleEndian: boolean;
  textures: Map<TextureId, ProceduralTexture>;
  byId: (ProceduralTexture | undefined)[];
  skybox: SkyboxTexture;
  fogColor: { r: number; g: number; b: number };
}

export type DoorStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DoorState {
  gridX: number;
  gridY: number;
  openOffset: number;
  status: DoorStatus;
  holdTimer: number;
}

export type PickupKind =
  | 'medkit_small'
  | 'medkit_large'
  | 'armor_light'
  | 'armor_heavy'
  | 'ammo_bullets'
  | 'ammo_shells'
  | 'ammo_cells'
  | 'weapon_chainsaw'
  | 'weapon_shotgun'
  | 'weapon_chaingun'
  | 'weapon_plasma'
  | 'weapon_bfg';

export interface MapPickupSpawn {
  x: number;
  y: number;
  kind: PickupKind;
}

export interface MapBarrelSpawn {
  x: number;
  y: number;
}

export interface PickupEntity {
  id: number;
  x: number;
  y: number;
  kind: PickupKind;
  spriteId: SpriteId;
  collected: boolean;
  bobSeed: number;
}

export type BarrelStatus = 'intact' | 'detonating' | 'exploding' | 'destroyed';

export interface BarrelEntity {
  id: number;
  x: number;
  y: number;
  radius: number;
  hp: number;
  status: BarrelStatus;
  timer: number;
  hitFlashTimer: number;
}

export type ProjectileKind =
  | 'plasma'
  | 'bfg'
  | 'imp_fireball'
  | 'spectre_orb'
  | 'hell_bolt';

export interface ProjectileEntity {
  id: number;
  kind: ProjectileKind;
  /** 'player' or numeric EnemyEntity.id (enables Infighting between different archetypes!) */
  owner: 'player' | number;
  ownerArchetype?: EnemyArchetype;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  directDamage: number;
  splashRadius: number;
  splashDamage: number;
  trailTimer: number;
  alive: boolean;
}

export interface Particle25D {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  size: number;
  color: number;
  fullBright: boolean;
  life: number;
  maxLife: number;
}

export interface DynamicLight {
  x: number;
  y: number;
  radius: number;
  intensity: number;
}

export type SpriteTintMode = 'none' | 'white' | 'red';

export interface BillboardSprite {
  x: number;
  y: number;
  zOffset: number;
  scale: number;
  spriteId: SpriteId;
  fullBright: boolean;
  tintMode: SpriteTintMode;
}

export type DamageDirection = 'none' | 'front' | 'left' | 'right' | 'back';

export interface ScreenFxState {
  shakeTimer: number;
  shakeMagnitude: number;
  pickupFlash: number;
  damageFlash: number;
  damageDir: DamageDirection;
  bfgFlash: number;
  hitmarkerTimer: number;
}

export interface LevelMap {
  name: string;
  width: number;
  height: number;
  widthShift: number;
  wallGrid: Uint8Array;
  floorGrid: Uint8Array;
  ceilGrid: Uint8Array;
  lightGrid: Uint8Array;
  spawnX: number;
  spawnY: number;
  spawnAngle: number;
  pickups: MapPickupSpawn[];
  barrels: MapBarrelSpawn[];
  enemies: MapEnemySpawn[];
}

export interface PlayerState {
  x: number;
  y: number;
  eyeZ: number;
  angle: number;
  velX: number;
  velY: number;
  radius: number;
  isSprinting: boolean;
  bobPhase: number;
  bobAmplitude: number;
  fovBoost: number;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  ammo: AmmoPool;
  unlockedWeapons: Record<WeaponId, boolean>;
  activeWeaponSlot: WeaponId;
  muzzleFlash: number;
  shakeAngleOffset: number;
  shakeZOffset: number;
  /** Dramatic 0 HP death state */
  isDead: boolean;
  deathTimer: number;
  /** Roll tilt angle in radians during death collapse */
  deathTiltRad: number;
  killerX: number | null;
  killerY: number | null;
  killedByText: string;
}

export type DeviceInputMode = 'pc' | 'touch';

export interface InputSnapshot {
  moveForward: number;
  moveStrafe: number;
  lookDeltaX: number;
  sprint: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  interactJustPressed: boolean;
  weaponCycleDelta: number;
  weaponSlotSelect: number | null;
}

export interface ControlSettings {
  mouseSensitivity: number;
  touchSensitivity: number;
  resolutionScaleMode: ResolutionMode;
}

export type ResolutionMode = 'auto' | 'high' | 'retro' | 'performance';

export interface RenderTelemetry {
  fps: number;
  frameTimeMs: number;
  internalWidth: number;
  internalHeight: number;
  resolutionScale: number;
  resolutionMode: ResolutionMode;
  zoneName: string;
  enemiesKilled: number;
  enemiesTotal: number;
}
