/**
 * PHOBOS BREACH - Core Type Contracts
 * Phase 1 Engine + Phase 2 Combat + Phase 3 Enemies & AI + Phase 4 Campaign, Doors & Boss.
 */

export const TEX_SIZE = 128;
export const TEX_SHIFT = 7; // 2^7 = 128
export const TEX_MASK = 127;
export const SPRITE_SIZE = 64;
export const SPRITE_SHIFT = 6; // 2^6 = 64
export const SPRITE_MASK = 63;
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
  CEIL_TECH = 14,
  // Phase 4: Keycard doors, color-coded jambs, campaign walls, switches & secrets
  DOOR_BLUE = 15,
  DOOR_YELLOW = 16,
  DOOR_RED = 17,
  FRAME_BLUE = 18,
  FRAME_YELLOW = 19,
  FRAME_RED = 20,
  LAB_WALL = 21,
  OBSIDIAN = 22,
  PORTAL_WALL = 23,
  EXIT_SWITCH = 24,
  EXIT_SWITCH_ON = 25,
  SECRET_TECH = 26,
  SECRET_LAB = 27,
  SECRET_ROCK = 28,
  SECRET_BRICK = 29,
  SECRET_OBSIDIAN = 30,
  // Horror Overhaul: Bloody walls, claw gouges, blood-written warnings & blood-stained floors
  TECH_WALL_BLOOD = 31,
  TECH_WALL_CLAWS = 32,
  WALL_BLOOD_WARNING = 33,
  LAB_WALL_BLOOD = 34,
  LAB_WALL_CLAWS = 35,
  FLOOR_METAL_BLOOD = 36
}

export const MAX_TEXTURE_ID = 36;

export const enum LightFxKind {
  NORMAL = 0,
  FLICKER = 1,
  EMERGENCY_RED = 2
}

/**
 * 2.5D World Sprite IDs:
 * 0..19: Environment, Pickups & Player Projectiles
 * 20..22: Enemy Projectiles
 * 23..26: Keycards & Boss projectile
 * 27..: 6 Enemy Archetypes x 9 animation frames each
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
  PROJ_IMP_FIREBALL = 20,
  PROJ_SPECTRE_ORB = 21,
  PROJ_HELL_BOLT = 22,
  KEY_BLUE = 23,
  KEY_YELLOW = 24,
  KEY_RED = 25,
  PROJ_BOSS_ORB = 26,
  ENEMY_SPRITE_BASE = 27,
  // Horror Overhaul: Fallen Marine comrades, flickering visors, scattered gear, blood pools & gibs (27 + 6*9 = 81..)
  MARINE_CORPSE_SLUMPED = 81,
  MARINE_CORPSE_FALLEN_0 = 82,
  MARINE_CORPSE_FALLEN_1 = 83,
  MARINE_GEAR_SCATTER = 84,
  GORE_BLOOD_POOL = 85,
  GORE_GIB_PILE = 86
}

export const TOTAL_SPRITE_COUNT = 87;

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
export const ENEMY_ARCHETYPE_COUNT = 6;

export type EnemyArchetype = 'trooper' | 'imp' | 'demon' | 'spectre' | 'hellknight' | 'overlord';

export type EnemyAiState = 'IDLE' | 'ALERT' | 'CHASE' | 'ATTACK' | 'PAIN' | 'DEAD';

export interface EnemyArchetypeSpec {
  archetype: EnemyArchetype;
  displayName: string;
  spriteBlockIndex: number;
  maxHp: number;
  speed: number;
  radius: number;
  scale: number;
  floating: boolean;
  painChance: number;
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
  /** World Z base height of the rendered enemy billboard (equals floorZ for ground enemies, floorZ + hover for floating) */
  zOffset: number;
  /** Physical supporting floor height under this enemy */
  floorZ: number;
  /** Vertical fall velocity when stepping off ledges or stairs */
  vz: number;
  velX: number;
  velY: number;
  angle: number;
  hp: number;
  maxHp: number;
  radius: number;
  aiState: EnemyAiState;
  stateTimer: number;
  attackCooldown: number;
  attackDidFire: boolean;
  walkCycle: number;
  painFlashTimer: number;
  painTint: 'white' | 'red';
  targetEnemyId: number | null;
  losCheckCooldown: number;
  aiSeed: number;
  /** Summoned by the boss: not counted in kill statistics */
  summoned: boolean;
  isBoss: boolean;
  /** Runtime multipliers driven by the boss phase controller (1 = default) */
  speedScale: number;
  cooldownScale: number;
  windupScale: number;
  /** True when obliterated into organic chunks by close shotgun, chainsaw, barrel or BFG-X */
  gibbed?: boolean;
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

export type SkyTheme = 'mars' | 'hell';

export interface TextureBank {
  isLittleEndian: boolean;
  textures: Map<TextureId, ProceduralTexture>;
  byId: (ProceduralTexture | undefined)[];
  /** Default (Mars) skybox, kept for backwards compatibility */
  skybox: SkyboxTexture;
  skyboxes: Record<SkyTheme, SkyboxTexture>;
  fogColor: { r: number; g: number; b: number };
}

export type KeyColor = 'blue' | 'yellow' | 'red';
export type DoorKind = 'normal' | 'blue' | 'yellow' | 'red' | 'secret';
export type DoorStatus = 'closed' | 'opening' | 'open' | 'closing';

/** Door kind codes stored in LevelMap.doorKindGrid */
export const DOOR_CODE = {
  NONE: 0,
  NORMAL: 1,
  BLUE: 2,
  YELLOW: 3,
  RED: 4,
  SECRET: 5
} as const;

export interface DoorState {
  gridX: number;
  gridY: number;
  /** 0.0 = fully closed, 1.0 = fully open */
  openOffset: number;
  status: DoorStatus;
  holdTimer: number;
  kind: DoorKind;
  /** Texture used for the sliding slab */
  texture: TextureId;
  /** Texture used for the jambs (0 for secret walls) */
  frameTexture: TextureId;
  /** Secret walls stay open forever once discovered */
  permanent: boolean;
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
  | 'weapon_bfg'
  | 'key_blue'
  | 'key_yellow'
  | 'key_red';

export interface MapPickupSpawn {
  x: number;
  y: number;
  kind: PickupKind;
}

export interface MapBarrelSpawn {
  x: number;
  y: number;
}

export type HorrorPropKind =
  | 'marine_slumped'
  | 'marine_flicker'
  | 'marine_gear'
  | 'blood_pool'
  | 'gib_pile';

export interface MapPropSpawn {
  x: number;
  y: number;
  kind: HorrorPropKind;
}

export interface HorrorPropEntity {
  id: number;
  x: number;
  y: number;
  z: number;
  kind: HorrorPropKind;
  /** Deterministic world-space orientation angle in radians */
  angle: number;
  /** True for Corporal Mateo Reyes's severed remains staged after the Level 4 Boss Intro Cinematic */
  isMateoAftermath?: boolean;
}

export interface VisorBloodDrop {
  xPct: number;
  yPct: number;
  sizePx: number;
  dripPx: number;
  alpha: number;
  decay: number;
}

export interface PickupEntity {
  id: number;
  x: number;
  y: number;
  baseZ: number;
  kind: PickupKind;
  spriteId: SpriteId;
  collected: boolean;
  bobSeed: number;
  /** Placed by the level designer (counts towards item %), not dropped by enemies */
  fromMap: boolean;
}

export type BarrelStatus = 'intact' | 'detonating' | 'exploding' | 'destroyed';

export interface BarrelEntity {
  id: number;
  x: number;
  y: number;
  z: number;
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
  | 'hell_bolt'
  | 'boss_orb';

export interface ProjectileEntity {
  id: number;
  kind: ProjectileKind;
  owner: 'player' | number;
  ownerArchetype?: EnemyArchetype;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  directDamage: number;
  splashRadius: number;
  splashDamage: number;
  trailTimer: number;
  alive: boolean;
}

export type ParticleVisualKind =
  | 'blood_drop'
  | 'blood_mist'
  | 'gib_chunk'
  | 'spark'
  | 'smoke'
  | 'fire_core'
  | 'energy';

export interface Particle25D {
  active: boolean;
  kind?: ParticleVisualKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag?: number;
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
  hitmarkerCrit: boolean;
  headshotBannerTimer: number;
  weaponGrinTimer: number;
  ouchTimer: number;
  flashlightPower: number;
  visorDrops: VisorBloodDrop[];
}

export type EasterEggAttachment = 'squad_photo' | 'runic_helmet';

export interface TerminalLog {
  title: string;
  body: string;
  /** Optional procedural pixel-art illustration rendered alongside Easter Egg logs */
  attachment?: EasterEggAttachment;
  /** Optional tactical radio reaction ID triggered shortly after reading this terminal */
  radioTriggerId?: string;
}

export interface LevelZone {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  name: string;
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
  /** Per-cell floor height in world units (default 0.0; negative for basements/trenches, positive for stairs/catwalks) */
  floorHeightGrid: Float32Array;
  /** Per-cell ceiling height in world units (default 1.0; up to 1.8..2.5 in hangars and Boss Cathedral) */
  ceilHeightGrid: Float32Array;
  /** Texture used for step risers / lower walls entering each cell */
  lowerWallGrid: Uint8Array;
  /** Texture used for ceiling lintels / upper walls entering each cell */
  upperWallGrid: Uint8Array;
  /** Automap stair indicator (0 = none, 1 = E/W treads, 2 = N/S treads) */
  stairGrid: Uint8Array;
  spawnX: number;
  spawnY: number;
  spawnAngle: number;
  pickups: MapPickupSpawn[];
  barrels: MapBarrelSpawn[];
  enemies: MapEnemySpawn[];
  skyTheme: SkyTheme;
  /** Door kind code per cell (see DOOR_CODE) */
  doorKindGrid: Uint8Array;
  /** Per-cell damaged lighting FX (0 = normal, 1 = broken fluorescent flicker, 2 = red emergency alarm) */
  lightFxGrid: Uint8Array;
  /** Static horror storytelling props (fallen Marine comrades, flickering visors, blood pools) */
  props: MapPropSpawn[];
  /** Story logs keyed by terminal cell index */
  terminalLogs: Map<number, TerminalLog>;
  zones: LevelZone[];
  secretTotal: number;
}

export interface PlayerState {
  x: number;
  y: number;
  /** Physical foot elevation in world units */
  z: number;
  /** Vertical velocity in world units/sec (gravity on drops & stairs) */
  vz: number;
  /** Smooth camera offset absorbing discrete stair step-ups and landing knee-dip */
  viewZOffset: number;
  /** World-space camera eye Z height (z + 0.5 + viewZOffset + headBob) */
  eyeZ: number;
  angle: number;
  /** Vertical aim slope (dz per 1.0 horizontal distance; 0 = level horizon, clamped ±0.46 ≈ ±40% screen height) */
  pitch: number;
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
  keys: Record<KeyColor, boolean>;
  muzzleFlash: number;
  shakeAngleOffset: number;
  shakeZOffset: number;
  isDead: boolean;
  deathTimer: number;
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
  lookDeltaY: number;
  sprint: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  interactJustPressed: boolean;
  weaponCycleDelta: number;
  weaponSlotSelect: number | null;
  /** Space bar is context-sensitive: interacts when focusing a door/terminal, fires otherwise */
  spaceHeld: boolean;
  spaceJustPressed: boolean;
}

export type GraphicsPreset = 'auto' | 'low' | 'medium' | 'high';

export type PixelRatioScaleMode = 'auto' | 'low' | 'medium' | 'high' | 'native';

export type FlashlightShadowMode = 'off' | 'medium' | 'high';

export type MaterialLightQuality = 'basic' | 'full';

export type ParticleDensityMode = 'low' | 'normal' | 'high';

export interface ControlSettings {
  mouseSensitivity: number;
  touchSensitivity: number;
  resolutionScaleMode: ResolutionMode;
  graphicsPreset: GraphicsPreset;
  pixelRatioMode: PixelRatioScaleMode;
  flashlightShadows: FlashlightShadowMode;
  materialQuality: MaterialLightQuality;
  particleDensity: ParticleDensityMode;
  musicVolume: number;
  sfxVolume: number;
  touchControlsScale: number;
  crtFilter: boolean;
  invertY: boolean;
  showFps: boolean;
}

export type DifficultyLevel = 'recruit' | 'veteran' | 'nightmare';

export interface DifficultyProfile {
  id: DifficultyLevel;
  label: string;
  tagline: string;
  enemyDamageMult: number;
  enemyHealthMult: number;
  enemySpeedMult: number;
  enemyCooldownMult: number;
  enemyWindupMult: number;
  playerDamageMult: number;
  scoreMult: number;
}

export type DynamicCellKind =
  | 'telegraph_fissure'
  | 'fissure_sinking'
  | 'fissure_active'
  | 'telegraph_monolith'
  | 'monolith_rising'
  | 'monolith_active'
  | 'monolith_telegraph_detonate'
  | 'monolith_collapsing';

export interface DynamicCellMutation {
  cellIdx: number;
  gx: number;
  gy: number;
  kind: DynamicCellKind;
  baseFloorH: number;
  baseFloorTex: TextureId;
  targetFloorH: number;
  currentFloorH: number;
  /** Normalized 0..1 progress within current stage */
  progress: number;
  stageTimer: number;
  stageDuration: number;
  /** Remaining active lifetime for temporary structures such as obsidian monoliths */
  holdTimer: number;
  seed: number;
}

export interface BossShockwaveState {
  active: boolean;
  id: number;
  x: number;
  y: number;
  z: number;
  currentRadius: number;
  maxRadius: number;
  expandSpeed: number;
  ringThickness: number;
  /** Maximum floor elevation affected by this low-sweeping shockwave (`<= 0.15`) */
  maxAffectedFloorZ: number;
  damage: number;
  hitPlayer: boolean;
}

export interface WorldMutationEvent {
  type: 'fissure_detonated' | 'monolith_risen' | 'monolith_exploded';
  gx: number;
  gy: number;
  cellIdx: number;
  floorZ: number;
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

export type InteractionKind =
  | 'door'
  | 'key_door'
  | 'locked_door'
  | 'terminal'
  | 'exit'
  | 'secret';

export interface InteractionFocus {
  kind: InteractionKind;
  gx: number;
  gy: number;
  cellIdx: number;
  dist: number;
  keyColor?: KeyColor;
}

export type InteractionResultType = 'door_opened' | 'locked' | 'terminal' | 'exit' | 'secret' | 'none';

export interface InteractionResult {
  type: InteractionResultType;
  message?: string;
  log?: TerminalLog;
}

export interface DevFlags {
  godMode: boolean;
  infiniteAmmo: boolean;
  noclip: boolean;
}
