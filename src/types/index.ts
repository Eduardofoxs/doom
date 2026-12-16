/**
 * PHOBOS BREACH - Core Type Contracts
 * Strict modular types shared across engine, assets, and input subsystems.
 */

export const TEX_SIZE = 64;
export const TEX_SHIFT = 6; // 2^6 = 64
export const TEX_MASK = 63;
export const LIGHT_LEVELS = 32; // 0 (dark fog) .. 31 (full bright)

export enum TextureId {
  NONE = 0, // Empty wall / Open Skybox when used in ceilingGrid
  TECH_WALL = 1, // Paneles metálicos industriales UAC
  TECH_PIPES = 2, // Paneles metálicos con tuberías y válvulas
  HELL_BRICK = 3, // Ladrillos infernales con fisuras ígneas
  VOLCANIC_ROCK = 4, // Roca volcánica basáltica
  ARMORED_DOOR = 5, // Puerta blindada hidráulica interactiva
  DOOR_FRAME = 6, // Marco / riel lateral de puerta blindada
  TERMINAL_WALL = 7, // Terminal UAC con pantallas CRT brillantes
  GRATE_WALL = 8, // Reja metálica industrial (con transparencia)
  LAVA = 9, // Lava volcánica animada
  ACID = 10, // Ácido radiactivo animado
  FLOOR_METAL = 11, // Suelo industrial de placas metálicas
  FLOOR_GRATE = 12, // Suelo de rejilla industrial
  FLOOR_STONE = 13, // Suelo de piedra volcánica / losa infernal
  CEIL_TECH = 14 // Techo industrial con luminarias
}

export interface TextureFrame {
  /** Raw packed 32-bit pixels (64x64). 0 indicates transparent texel (for grates/sprites). */
  raw: Uint32Array;
  /** Per-texel emissive intensity (0..255) that resists distance fog & sector darkness. */
  emissive: Uint8Array;
  /** Precomputed 32 light/fog levels (each 64x64 Uint32Array) for O(1) inner-loop rendering. */
  shaded: Uint32Array[];
}

export interface ProceduralTexture {
  id: TextureId;
  name: string;
  /** If true, DDA rays pass through and render back-to-front with alpha masking. */
  transparent: boolean;
  /** Animation speed in frames per second (0 for static textures). */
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
  /** Fast direct array indexed by TextureId for hot raycasting loops. */
  byId: (ProceduralTexture | undefined)[];
  skybox: SkyboxTexture;
  fogColor: { r: number; g: number; b: number };
}

export type DoorStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DoorState {
  gridX: number;
  gridY: number;
  /** 0.0 = fully closed, 1.0 = fully open */
  openOffset: number;
  status: DoorStatus;
  /** Countdown in seconds before open door automatically closes */
  holdTimer: number;
}

export interface LevelMap {
  name: string;
  width: number;
  height: number;
  /** Bit shift for row indexing when width is power-of-two (e.g. 5 for 32x32) */
  widthShift: number;
  wallGrid: Uint8Array;
  floorGrid: Uint8Array;
  /** 0 (TextureId.NONE) means open skybox overhead */
  ceilGrid: Uint8Array;
  /** Sector ambient light level per tile (0..31) */
  lightGrid: Uint8Array;
  spawnX: number;
  spawnY: number;
  spawnAngle: number;
}

export interface PlayerState {
  x: number;
  y: number;
  /** Eye height in world units (0.0 floor .. 1.0 ceiling), modulated by head-bob */
  eyeZ: number;
  /** Horizontal yaw angle in radians */
  angle: number;
  velX: number;
  velY: number;
  radius: number;
  isSprinting: boolean;
  bobPhase: number;
  bobAmplitude: number;
  /** Dynamic FOV multiplier (widens slightly during sprint) */
  fovBoost: number;
  /** Current selected weapon slot (1..4) prepared for future phases */
  activeWeaponSlot: number;
  /** Brief dynamic flash intensity when firing (0..1) */
  muzzleFlash: number;
}

/** Prepared contract for Phase 2 billboard sprites and projectiles using the column Z-buffer */
export interface BillboardSprite {
  x: number;
  y: number;
  zOffset: number;
  scale: number;
  textureId: number;
  emissive: boolean;
}

export type DeviceInputMode = 'pc' | 'touch';

export interface InputSnapshot {
  /** Forward/backward movement (-1..1, analog-ready) */
  moveForward: number;
  /** Strafe right/left (-1..1, analog-ready) */
  moveStrafe: number;
  /** Horizontal yaw delta in radians for this frame */
  lookDeltaX: number;
  sprint: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  interactJustPressed: boolean;
  /** Weapon switch cycle (+1 / -1) or 0 */
  weaponCycleDelta: number;
  /** Direct weapon slot selection (1..4) or null */
  weaponSlotSelect: number | null;
}

export interface ControlSettings {
  mouseSensitivity: number; // Default ~1.0
  touchSensitivity: number; // Default ~1.0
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
