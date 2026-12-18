/**
 * PHOBOS BREACH - Core Type Contracts (Phase 1 + Phase 2 Combat & VFX)
 * Strict modular types shared across engine, assets, combat, and input subsystems.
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
  PROJ_BFG = 19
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
  /** Minimum seconds between shots */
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
  /** 0.0 = raised & ready, 1.0 = fully lowered off-screen */
  switchOffset: number;
  cooldownTimer: number;
  /** Visual muzzle flash timer in seconds */
  muzzleTimer: number;
  /** Visual recoil kick (0..1) */
  recoil: number;
  /** Shotgun pump animation timer (0..1) */
  pumpProgress: number;
  /** Chaingun barrel rotation phase & thermal heat (0..1) */
  spinPhase: number;
  heat: number;
  /** Chainsaw melee buzz vibration & active contact flag */
  sawBuzzPhase: number;
  sawCutting: boolean;
  /** BFG-X pre-fire charge progress (0 = idle, >0 charging up to discharge) */
  bfgChargeTimer: number;
  bfgCharging: boolean;
}

export interface TextureFrame {
  /** Raw packed 32-bit pixels (64x64). 0 indicates transparent texel. */
  raw: Uint32Array;
  /** Per-texel emissive intensity (0..255) that resists distance fog & sector darkness. */
  emissive: Uint8Array;
  /** Precomputed 32 light/fog levels (each 64x64 Uint32Array) for O(1) inner-loop rendering. */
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
  /** Used for chain-reaction delay or explosion animation progress */
  timer: number;
  hitFlashTimer: number;
}

export type ProjectileKind = 'plasma' | 'bfg';

export interface ProjectileEntity {
  id: number;
  kind: ProjectileKind;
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
  /** Vertical world height (0.0 floor .. 1.0 ceiling) */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  /** Apparent world size (e.g. 0.03 .. 0.16) */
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
  /** Extra light levels added at center (0..18) */
  intensity: number;
}

export interface BillboardSprite {
  x: number;
  y: number;
  /** Vertical offset in world units (0 = resting on floor, >0 floating/centered) */
  zOffset: number;
  scale: number;
  spriteId: SpriteId;
  fullBright: boolean;
  /** White impact flash highlight when damaged */
  tintWhite: boolean;
}

export interface ScreenFxState {
  shakeTimer: number;
  shakeMagnitude: number;
  pickupFlash: number; // 0..1 golden flash
  damageFlash: number; // 0..1 red flash
  bfgFlash: number; // 0..1 emerald ambient flash
  hitmarkerTimer: number; // >0 shows crosshair hitmarker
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
  /** Camera screen-shake offsets computed each frame */
  shakeAngleOffset: number;
  shakeZOffset: number;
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
}
