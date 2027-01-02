# ENGINE_INTERFACES.md
Contrato del motor 3D WebGL (`src/engine/threeRenderer.ts` + `src/engine/entityModels3d.ts` + `src/engine/glbModelRegistry.ts` + `src/engine/viewmodel3d.ts`) y compatibilidad con `src/engine/raycaster.ts`.

## 0. Contrato de `ThreeRenderer`, `EntityModels3D`, `GlbModelRegistry` y `Viewmodel3DRenderer` (Fases 3D-1, 3D-2, 3D-3 y 3D-4)
```ts
// src/engine/threeRenderer.ts
applyGraphicsSettings(settings: ControlSettings): void
setAutoResolutionScale(scale: number): void
resize(width: number, height: number): void
getWidth(): number; getHeight(): number; getRenderWidth(): number; getRenderHeight(): number
getGlbModelRegistry(): GlbModelRegistry
render(
  world: World, player: PlayerState, elapsedSeconds: number,
  billboards?: readonly BillboardSprite[], particles?: readonly Particle25D[],
  dynamicLights?: readonly DynamicLight[], ambientLightBias?: number,
  flashlightPower?: number, hasActiveParticles?: boolean,
  projectiles?: readonly ProjectileEntity[], weaponState?: WeaponRuntimeState, dt?: number,
  entities3d?: EntityRender3DSource
): void

// src/engine/entityModels3d.ts (rigs 3D articulados sin GC; suprime billboards 2D legados cuando está activo)
interface EntityRender3DSource {
  readonly enemies: readonly EnemyEntity[]; readonly showEnemies: boolean;
  readonly bossHudInfo: BossHudInfo; readonly barrels: readonly BarrelEntity[];
  readonly pickups: readonly PickupEntity[]; readonly props: readonly HorrorPropEntity[];
}
class EntityModels3D {
  readonly glbRegistry: GlbModelRegistry;
  applyGraphicsSettings(settings: ControlSettings): void;
  hideAll(): void;
  update(
    map: LevelMap, player: PlayerState, elapsedSeconds: number, dt: number,
    ambientLightBias: number, source: EntityRender3DSource, lightSampler: EntityWorldLightSampler
  ): void;
  dispose(): void;
}

// src/engine/glbModelRegistry.ts (reemplazo opcional .glb/.gltf en public/models/ + AnimationMixer)
class GlbModelRegistry {
  getVersion(): number; isEnabled(key: GlbModelKey): boolean; isReady(key: GlbModelKey): boolean;
  setModelEnabled(key: GlbModelKey, enabled: boolean, customPath?: string): void;
  tryCreateInstance(key: GlbModelKey, castShadows: boolean): GlbModelInstance | null;
  updateEnemyInstanceAnimation(inst: GlbModelInstance, id: number, aiState: EnemyAiState, dt: number, speedScale?: number): void;
  dispose(): void;
}

// src/engine/viewmodel3d.ts (renderizado tras webgl.clearDepth() sin canvas 2D puente)
class Viewmodel3DRenderer {
  applyGraphicsSettings(settings: ControlSettings): void;
  resize(width: number, height: number): void;
  render(
    webgl: THREE.WebGLRenderer, dt: number, elapsedSeconds: number,
    player: PlayerState, weaponState: WeaponRuntimeState, lightEnv: ViewmodelLightEnv
  ): void;
  dispose(): void;
}
```

## 1. Mundo, Grilla, Puertas, Luces y Texturas (`src/types/index.ts`, `src/engine/world.ts`)
```ts
TEX_SIZE=128; TEX_SHIFT=7; TEX_MASK=127; SPRITE_SIZE=64; SPRITE_SHIFT=6; LIGHT_LEVELS=32; MAX_TEXTURE_ID=36; TOTAL_SPRITE_COUNT=87
enum LightFxKind { NORMAL = 0, FLICKER = 1, EMERGENCY_RED = 2 }
const DOOR_CODE = { NONE:0, NORMAL:1, BLUE:2, YELLOW:3, RED:4, SECRET:5 } as const
type SkyTheme = 'mars' | 'hell'; type KeyColor = 'blue' | 'yellow' | 'red'
type DoorKind = 'normal' | 'blue' | 'yellow' | 'red' | 'secret'; type DoorStatus = 'closed' | 'opening' | 'open' | 'closing'
// TextureId: NONE=0 (vacío / cielo en ceilGrid), GRATE_WALL=8, LAVA=9, ACID=10, PORTAL_WALL=23, EXIT_SWITCH=24/25
interface DoorState { gridX: number; gridY: number; openOffset: number; status: DoorStatus; holdTimer: number; kind: DoorKind; texture: TextureId; frameTexture: TextureId; permanent: boolean }
interface LevelMap {
  name: string; width: number; height: number; widthShift: number;
  wallGrid: Uint8Array; floorGrid: Uint8Array; ceilGrid: Uint8Array; lightGrid: Uint8Array;
  floorHeightGrid: Float32Array; ceilHeightGrid: Float32Array;
  lowerWallGrid: Uint8Array; upperWallGrid: Uint8Array; stairGrid: Uint8Array;
  doorKindGrid: Uint8Array; lightFxGrid: Uint8Array;
  skyTheme: SkyTheme; spawnX: number; spawnY: number; spawnAngle: number;
  pickups: MapPickupSpawn[]; barrels: MapBarrelSpawn[]; enemies: MapEnemySpawn[]; props: MapPropSpawn[];
  terminalLogs: Map<number, TerminalLog>; zones: LevelZone[]; secretTotal: number;
}
interface TextureFrame { raw: Uint32Array; emissive: Uint8Array; shaded: Uint32Array[] }
interface ProceduralTexture { id: TextureId; name: string; transparent: boolean; fps: number; frames: TextureFrame[] }
interface SkyboxTexture { width: number; height: number; pixels: Uint32Array }
interface TextureBank {
  isLittleEndian: boolean; textures: Map<TextureId, ProceduralTexture>;
  byId: (ProceduralTexture | undefined)[]; skybox: SkyboxTexture;
  skyboxes: Record<SkyTheme, SkyboxTexture>; fogColor: { r: number; g: number; b: number };
}
class World { // src/engine/world.ts
  map: LevelMap; exploredGrid: Uint8Array;
  restoreBaseGeometry(): void; reset(): void;
  getBaseFloorHeight(cellIdx: number): number; getBaseFloorTexture(cellIdx: number): TextureId;
  getMutationVersion(): number; hasActiveArenaEffects(): boolean;
  getDynamicMutations(): readonly DynamicCellMutation[];
  getDynamicMutationAt(cellIdx: number): DynamicCellMutation | undefined;
  isDynamicFissureSunkenAt(gx: number, gy: number): boolean;
  getActiveShockwaves(): readonly BossShockwaveState[];
  telegraphSeismicFissure(
    cells: readonly [number, number][], playerX: number, playerY: number,
    bossX: number, bossY: number, telegraphSec?: number, maxActiveFissures?: number
  ): number;
  telegraphObsidianMonoliths(
    cells: readonly [number, number][], playerX: number, playerY: number,
    bossX: number, bossY: number, telegraphSec?: number, pillarHeight?: number, holdDuration?: number
  ): number;
  triggerMonolithDetonationTelegraph(telegraphSec?: number): number;
  spawnAbyssalShockwave(
    x: number, y: number, z: number, maxRadius?: number,
    expandSpeed?: number, damage?: number, maxAffectedFloorZ?: number
  ): void;
  updateDynamicMutations(
    dt: number, player: PlayerState, enemies: readonly EnemyEntity[], outEvents: WorldMutationEvent[]
  ): void;
  getDoorAtIndex(idx: number): DoorState | undefined; getAllDoors(): readonly DoorState[];
  getFloorHeight(x: number, y: number): number; getCeilHeight(x: number, y: number): number;
  sampleFloorHazard(x: number, y: number, actorZ?: number): 'lava' | 'acid' | null;
  getZoneName(x: number, y: number): string;
}
```
> Índice plano: `(y << map.widthShift) + x`. `openOffset`: `0.0` (cerrada) → `1.0` (abierta). Celdas dañinas: `floorGrid[idx]` = `LAVA (9)` o `ACID (10)`.

## 2. Jugador y Cámara (`src/engine/player.ts`, `src/types/index.ts`)
```ts
export const MAX_PITCH_SLOPE = 0.46;
class Player { readonly state: PlayerState }
interface PlayerState {
  x: number; y: number; z: number; vz: number; viewZOffset: number; eyeZ: number; // z + 0.5 + viewZOffset + headBob
  angle: number; pitch: number; bobPhase: number; bobAmplitude: number; fovBoost: number;
  muzzleFlash: number; shakeAngleOffset: number; shakeZOffset: number;
  isSprinting: boolean; isDead: boolean; deathTimer: number; deathTiltRad: number;
}
// Linterna: se pasa como flashlightPower = combat.screenFx.flashlightPower (0..1) a render()
```

## 3. Enemigos y Jefe (`src/entities/enemyManager.ts`, `enemyDefs.ts`, `bossController.ts`)
```ts
type EnemyArchetype = 'trooper' | 'imp' | 'demon' | 'spectre' | 'hellknight' | 'overlord'
type EnemyAiState = 'IDLE' | 'ALERT' | 'CHASE' | 'ATTACK' | 'PAIN' | 'DEAD'
enum EnemyAnimOffset { IDLE=0, WALK_0=1, WALK_1=2, ATK_WINDUP=3, ATK_FIRE=4, PAIN=5, DEATH_0=6, DEATH_1=7, CORPSE=8 }
interface EnemyEntity {
  id: number; archetype: EnemyArchetype; x: number; y: number; zOffset: number; floorZ: number;
  angle: number; hp: number; maxHp: number; radius: number; aiState: EnemyAiState;
  stateTimer: number; walkCycle: number; attackDidFire: boolean;
  painFlashTimer: number; painTint: 'white' | 'red'; isBoss: boolean; gibbed?: boolean;
}
interface EnemyArchetypeSpec { scale: number; radius: number; floating: boolean; spriteBlockIndex: number; bloodColor: 'red'|'violet'|'green' }
ENEMY_SPECS: Record<EnemyArchetype, EnemyArchetypeSpec>
getEnemySpriteId(archetype: EnemyArchetype, anim: EnemyAnimOffset): SpriteId
class EnemyManager {
  readonly enemies: EnemyEntity[]; getBoss(): EnemyEntity | null;
  appendRenderEntities(
    emitBillboard: (x: number, y: number, zOffset: number, scale: number, spriteId: SpriteId, fullBright: boolean, tintMode: 'none'|'white'|'red') => void,
    emitLight: (x: number, y: number, radius: number, intensity: number) => void
  ): void; // Incluye charco SpriteId.GORE_BLOOD_POOL y gibs SpriteId.GORE_GIB_PILE al morir
}
interface BossHudInfo {
  visible: boolean; name: string; phase: 1|2|3; phaseLabel: string;
  hp: number; maxHp: number; isDying: boolean; furyPulse: number; ambientBias: number;
  flashlightScale?: number;
}
```

## 4. Combate, Billboards, Armas y Partículas (`src/combat/combatManager.ts`, `src/combat/particles.ts`)
```ts
type SpriteTintMode = 'none' | 'white' | 'red'
interface BillboardSprite { x: number; y: number; zOffset: number; scale: number; spriteId: SpriteId; fullBright: boolean; tintMode: SpriteTintMode }
interface DynamicLight { x: number; y: number; radius: number; intensity: number }
interface BarrelEntity { id: number; x: number; y: number; z: number; radius: number; hp: number; status: 'intact'|'detonating'|'exploding'|'destroyed'; timer: number; hitFlashTimer: number }
interface PickupEntity { id: number; x: number; y: number; baseZ: number; kind: PickupKind; spriteId: SpriteId; collected: boolean; bobSeed: number; fromMap: boolean }
interface HorrorPropEntity { id: number; x: number; y: number; z: number; kind: HorrorPropKind; angle: number; isMateoAftermath?: boolean }
interface ProjectileEntity { id: number; kind: ProjectileKind; x: number; y: number; z: number; vx: number; vy: number; vz: number; radius: number; alive: boolean }
interface WeaponRuntimeState {
  activeWeapon: WeaponId; pendingWeapon: WeaponId | null; switchPhase: 'ready'|'lowering'|'raising';
  switchOffset: number; cooldownTimer: number; muzzleTimer: number; recoil: number;
  pumpProgress: number; spinPhase: number; heat: number; sawBuzzPhase: number; sawCutting: boolean;
  bfgChargeTimer: number; bfgCharging: boolean;
}
interface ScreenFxState { shakeTimer: number; shakeMagnitude: number; pickupFlash: number; damageFlash: number; bfgFlash: number; flashlightPower: number; visorDrops: VisorBloodDrop[] }
class CombatManager {
  weaponState: WeaponRuntimeState; readonly particles: ParticleSystem25D;
  readonly screenFx: ScreenFxState; bossHudInfo: BossHudInfo; activeFloorHazard: 'lava' | 'acid' | null;
  getBillboards(): readonly BillboardSprite[]; getDynamicLights(): readonly DynamicLight[];
  getBarrels(): readonly BarrelEntity[]; getPickups(): readonly PickupEntity[];
  getMapProps(): readonly HorrorPropEntity[]; getProjectiles(): readonly ProjectileEntity[];
  refreshCinematicRenderQueues(elapsedSeconds: number, includeEnemies: boolean): void;
  stageBossCinematicAftermath(world: World): void;
}
type ParticleVisualKind = 'blood_drop' | 'blood_mist' | 'gib_chunk' | 'spark' | 'smoke' | 'fire_core' | 'energy'
interface Particle25D { active: boolean; kind?: ParticleVisualKind; x: number; y: number; z: number; vx: number; vy: number; vz: number; gravity: number; drag?: number; size: number; color: number; fullBright: boolean; life: number; maxLife: number }
class ParticleSystem25D { readonly pool: Particle25D[]; getActiveCount(): number }
```

## 5. GameLoop y Cinemática del Nivel 4 (`src/engine/gameLoop.ts`, `src/story/bossCinematic.ts`)
- **Canvas WebGL único**: `GameLoop` recibe `canvas: HTMLCanvasElement` y `renderer: ThreeRenderer` (sin canvas 2D puente para el arma); `applyViewportResolution()` ajusta `renderer.resize(cssW, cssH)` y `PixelRatio` adaptativo.
- **Frame normal**: `combat.update(...)` → `renderer.render(world, player.state, elapsedSeconds, combat.getBillboards(), combat.particles.pool, combat.getDynamicLights(), combat.bossHudInfo.ambientBias, combat.screenFx.flashlightPower, combat.particles.getActiveCount() > 0, combat.getProjectiles(), combat.weaponState, dt, syncEntityRenderSource(true))` (renderiza enemigos, jefe, cadáveres, barriles y pickups en 3D articulado suprimiendo los billboards 2D legados, limpia el depth buffer tras la escena principal y dibuja las manos y el arma 3D si `switchOffset < 0.99`).
- **Cinemática Nivel 4**: `BossCinematicDirector` monta su overlay DOM (`stageCanvas`, `visorFxCanvas`, barras letterbox, radio/subtítulos) sobre `canvas.parentElement ?? document.body`. Si `bossCinematic.isActive()`, `GameLoop` calcula `showEnemies = !bossCinematic.shouldHide3dBossAndEnemies()`, llama `combat.refreshCinematicRenderQueues(elapsedSeconds, showEnemies)`, fija `weaponState.switchOffset = bossCinematic.getWeaponSwitchOffset()` (ocultando limpiamente el viewmodel 3D) y ejecuta `renderer.render(..., syncEntityRenderSource(showEnemies))` con `bossCinematic.getAmbientBias()` y `bossCinematic.getFlashlightPower()`.
