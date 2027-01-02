import { ProceduralSoundEngine } from '../audio/soundEngine';
import {
  BarrelEntity,
  BossShockwaveState,
  DOOR_CODE,
  DoorKind,
  DoorState,
  DynamicCellMutation,
  EnemyEntity,
  InteractionFocus,
  InteractionResult,
  KeyColor,
  LevelMap,
  PlayerState,
  TerminalLog,
  TextureId,
  WorldMutationEvent
} from '../types';

const DOOR_SPEED = 2.2;
const SECRET_SLIDE_SPEED = 1.45;
const DOOR_HOLD_SECONDS = 4.2;

export const MAX_STEP_HEIGHT = 0.35;
export const PLAYER_BODY_HEIGHT = 0.72;

const KEY_NAMES_ES: Record<KeyColor, string> = {
  blue: 'AZUL',
  yellow: 'AMARILLA',
  red: 'ROJA'
};

const FALLBACK_TERMINAL_LOG: TerminalLog = {
  title: 'TERMINAL UAC // TELEMETRÍA LOCAL',
  body: 'Sistemas de soporte vital operando en modo de emergencia. Brecha dimensional activa en niveles inferiores.'
};

interface PristineMapSnapshot {
  wallGrid: Uint8Array;
  floorGrid: Uint8Array;
  floorHeightGrid: Float32Array;
  lowerWallGrid: Uint8Array;
}

const MAX_SHOCKWAVE_SLOTS = 3;
const BFS_DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

export class World {
  private static readonly pristineSnapshots = new WeakMap<LevelMap, PristineMapSnapshot>();

  map!: LevelMap;
  /** Original grid snapshots so switches, fissures & monoliths restore 100% cleanly on retry/menu */
  private baseWallGrid!: Uint8Array;
  private baseFloorGrid!: Uint8Array;
  private baseFloorHeightGrid!: Float32Array;
  private baseLowerWallGrid!: Uint8Array;
  /** Direct flat lookup table indexed by (y << widthShift) + x for O(1) DDA access */
  private doorGrid: (DoorState | undefined)[] = [];
  private readonly doors: DoorState[] = [];
  /** Fog-of-war exploration mask (1 = explored, 0 = unseen) for the Automap */
  exploredGrid!: Uint8Array;
  private readonly discoveredSecrets = new Set<number>();
  private sound: ProceduralSoundEngine | null = null;

  /** Live Level 4 arena dynamic cell mutations (seismic magma fissures & rising obsidian monoliths) */
  private readonly dynamicMutations: DynamicCellMutation[] = [];
  private dynamicLookup: (DynamicCellMutation | undefined)[] = [];
  private mutationVersion = 1;
  private nextShockwaveId = 1;
  private readonly shockwaves: BossShockwaveState[] = [];

  /** Zero-GC scratch buffers for Anti-Softlock BFS path verification */
  private readonly bfsBlockedMask = new Uint8Array(1024);
  private readonly bfsVisited = new Uint8Array(1024);
  private readonly bfsQueue = new Int16Array(1024);

  constructor(map: LevelMap) {
    for (let i = 0; i < MAX_SHOCKWAVE_SLOTS; i++) {
      this.shockwaves.push({
        active: false,
        id: 0,
        x: 0,
        y: 0,
        z: 0,
        currentRadius: 0,
        maxRadius: 1,
        expandSpeed: 4,
        ringThickness: 0.55,
        maxAffectedFloorZ: 0.15,
        damage: 45,
        hitPlayer: false
      });
    }
    this.loadMap(map);
  }

  setSoundEngine(sound: ProceduralSoundEngine): void {
    this.sound = sound;
  }

  /** Loads a new campaign sector map and initializes all doors, secrets & pristine geometry baselines */
  loadMap(map: LevelMap): void {
    if (this.map && this.baseFloorHeightGrid) {
      this.restoreBaseGeometry();
    }

    let snap = World.pristineSnapshots.get(map);
    if (!snap) {
      snap = {
        wallGrid: new Uint8Array(map.wallGrid),
        floorGrid: new Uint8Array(map.floorGrid),
        floorHeightGrid: new Float32Array(map.floorHeightGrid),
        lowerWallGrid: new Uint8Array(map.lowerWallGrid)
      };
      World.pristineSnapshots.set(map, snap);
    } else {
      map.wallGrid.set(snap.wallGrid);
      map.floorGrid.set(snap.floorGrid);
      map.floorHeightGrid.set(snap.floorHeightGrid);
      map.lowerWallGrid.set(snap.lowerWallGrid);
    }

    this.map = map;
    this.baseWallGrid = new Uint8Array(snap.wallGrid);
    this.baseFloorGrid = new Uint8Array(snap.floorGrid);
    this.baseFloorHeightGrid = new Float32Array(snap.floorHeightGrid);
    this.baseLowerWallGrid = new Uint8Array(snap.lowerWallGrid);

    const cellTotal = map.width * map.height;
    this.exploredGrid = new Uint8Array(cellTotal);
    this.doorGrid = new Array(cellTotal);
    this.dynamicLookup = new Array(cellTotal);
    this.dynamicMutations.length = 0;
    this.clearShockwaves();
    this.mutationVersion++;
    this.doors.length = 0;
    this.discoveredSecrets.clear();

    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const idx = (y << map.widthShift) + x;
        const wall = map.wallGrid[idx];
        const code = map.doorKindGrid[idx];

        const doorSpec = this.resolveDoorSpec(wall, code);
        if (!doorSpec) continue;

        const door: DoorState = {
          gridX: x,
          gridY: y,
          openOffset: 0,
          status: 'closed',
          holdTimer: 0,
          kind: doorSpec.kind,
          texture: doorSpec.texture,
          frameTexture: doorSpec.frameTexture,
          permanent: doorSpec.permanent
        };
        this.doorGrid[idx] = door;
        this.doors.push(door);
      }
    }
  }

  /** Restores original level floor heights, floor textures, lower walls & switches cleanly */
  restoreBaseGeometry(): void {
    if (!this.map || !this.baseWallGrid) return;
    this.map.wallGrid.set(this.baseWallGrid);
    this.map.floorGrid.set(this.baseFloorGrid);
    this.map.floorHeightGrid.set(this.baseFloorHeightGrid);
    this.map.lowerWallGrid.set(this.baseLowerWallGrid);

    if (this.dynamicMutations.length > 0) {
      for (let i = 0; i < this.dynamicMutations.length; i++) {
        this.dynamicLookup[this.dynamicMutations[i].cellIdx] = undefined;
      }
      this.dynamicMutations.length = 0;
    }
    this.clearShockwaves();
    this.mutationVersion++;
  }

  /** Resets all doors, secret walls, exit switches, dynamic boss mutations & fog-of-war on mission retry */
  reset(): void {
    this.restoreBaseGeometry();
    this.exploredGrid.fill(0);
    this.discoveredSecrets.clear();

    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      d.openOffset = 0;
      d.status = 'closed';
      d.holdTimer = 0;
    }
  }

  getBaseFloorHeight(cellIdx: number): number {
    return this.baseFloorHeightGrid[cellIdx] ?? 0;
  }

  getBaseFloorTexture(cellIdx: number): TextureId {
    return (this.baseFloorGrid[cellIdx] ?? TextureId.FLOOR_METAL) as TextureId;
  }

  getMutationVersion(): number {
    return this.mutationVersion;
  }

  getDynamicMutations(): readonly DynamicCellMutation[] {
    return this.dynamicMutations;
  }

  getDynamicMutationAt(cellIdx: number): DynamicCellMutation | undefined {
    return this.dynamicLookup[cellIdx];
  }

  /** True when `(gx, gy)` has broken open into a sunken magma chasm (`fissure_sinking` or `fissure_active`) */
  isDynamicFissureSunkenAt(gx: number, gy: number): boolean {
    if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) return false;
    const m = this.dynamicLookup[(gy << this.map.widthShift) + gx];
    return Boolean(m && (m.kind === 'fissure_sinking' || m.kind === 'fissure_active'));
  }

  getActiveShockwaves(): readonly BossShockwaveState[] {
    return this.shockwaves;
  }

  hasActiveArenaEffects(): boolean {
    if (this.dynamicMutations.length > 0) return true;
    for (let i = 0; i < this.shockwaves.length; i++) {
      if (this.shockwaves[i].active) return true;
    }
    return false;
  }

  getActiveFissureCount(): number {
    let count = 0;
    for (let i = 0; i < this.dynamicMutations.length; i++) {
      const k = this.dynamicMutations[i].kind;
      if (k === 'telegraph_fissure' || k === 'fissure_sinking' || k === 'fissure_active') {
        count++;
      }
    }
    return count;
  }

  getActiveMonolithCount(): number {
    let count = 0;
    for (let i = 0; i < this.dynamicMutations.length; i++) {
      const k = this.dynamicMutations[i].kind;
      if (
        k === 'telegraph_monolith' ||
        k === 'monolith_rising' ||
        k === 'monolith_active' ||
        k === 'monolith_telegraph_detonate'
      ) {
        count++;
      }
    }
    return count;
  }

  private clearShockwaves(): void {
    for (let i = 0; i < this.shockwaves.length; i++) {
      this.shockwaves[i].active = false;
    }
  }

  getDoorAtIndex(idx: number): DoorState | undefined {
    return this.doorGrid[idx];
  }

  /** Opens a specific door tile immediately (used by developer teleport shortcuts like IDBOSS) */
  forceOpenDoor(gx: number, gy: number): void {
    if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) return;
    const door = this.doorGrid[(gy << this.map.widthShift) + gx];
    if (!door) return;
    door.openOffset = 1;
    door.status = 'open';
    door.holdTimer = 8.0;
  }

  getAllDoors(): readonly DoorState[] {
    return this.doors;
  }

  getSecretsFound(): number {
    return this.discoveredSecrets.size;
  }

  getSecretsTotal(): number {
    return this.map.secretTotal;
  }

  getZoneName(x: number, y: number): string {
    const zones = this.map.zones;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1) {
        return z.name;
      }
    }
    return this.map.name;
  }

  /** Returns floor elevation in world units at world coordinates (x, y) */
  getFloorHeight(x: number, y: number): number {
    const gx = x | 0;
    const gy = y | 0;
    if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) return 0;
    return this.map.floorHeightGrid[(gy << this.map.widthShift) + gx];
  }

  /** Returns ceiling elevation in world units at world coordinates (x, y); open skybox sectors grant sky-high clearance */
  getCeilHeight(x: number, y: number): number {
    const gx = x | 0;
    const gy = y | 0;
    if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) return 1.0;
    const idx = (gy << this.map.widthShift) + gx;
    const cH = this.map.ceilHeightGrid[idx];
    if (this.map.ceilGrid[idx] === TextureId.NONE) {
      return Math.max(cH, this.map.floorHeightGrid[idx] + 4.0);
    }
    return cH;
  }

  /** Returns active environmental floor hazard at world coordinates, if any */
  sampleFloorHazard(x: number, y: number, actorZ?: number): 'lava' | 'acid' | null {
    const gx = x | 0;
    const gy = y | 0;
    if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) return null;
    const idx = (gy << this.map.widthShift) + gx;
    if (actorZ !== undefined && actorZ > this.map.floorHeightGrid[idx] + 0.14) {
      return null;
    }
    const floor = this.map.floorGrid[idx];
    if (floor === TextureId.LAVA) return 'lava';
    if (floor === TextureId.ACID) return 'acid';
    return null;
  }

  /** Reveals Automap Fog-of-War within immediate proximity & forward line of sight */
  revealFogOfWar(playerX: number, playerY: number, angle: number): void {
    const w = this.map.width;
    const h = this.map.height;
    const shift = this.map.widthShift;
    const px = playerX | 0;
    const py = playerY | 0;

    // Immediate 1-tile radius around player (without revealing behind closed secret walls)
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = px + dx;
        const cy = py + dy;
        if (cx >= 0 && cx < w && cy >= 0 && cy < h) {
          this.exploredGrid[(cy << shift) + cx] = 1;
        }
      }
    }

    // 19-ray vision fan up to 9.5 units, stopped by solid walls and closed doors/secrets
    const rays = 19;
    const halfFov = 0.82;
    for (let r = 0; r < rays; r++) {
      const a = angle - halfFov + (r / (rays - 1)) * (halfFov * 2);
      const dirX = Math.cos(a);
      const dirY = Math.sin(a);

      for (let dist = 0.4; dist <= 9.5; dist += 0.42) {
        const gx = (playerX + dirX * dist) | 0;
        const gy = (playerY + dirY * dist) | 0;
        if (gx < 0 || gx >= w || gy < 0 || gy >= h) break;

        const idx = (gy << shift) + gx;
        this.exploredGrid[idx] = 1;

        const wall = this.map.wallGrid[idx];
        if (wall === TextureId.NONE || wall === TextureId.GRATE_WALL) continue;

        const door = this.doorGrid[idx];
        if (door && door.openOffset >= 0.65) continue;

        // Hit opaque wall or closed door/secret -> stop revealing beyond it
        break;
      }
    }
  }

  /**
   * Updates all sliding doors & secret walls, preventing auto-close whenever the player,
   * a living enemy, or an intact barrel occupies the doorway threshold.
   */
  update(
    dt: number,
    playerX: number,
    playerY: number,
    enemies: readonly EnemyEntity[] = [],
    barrels: readonly BarrelEntity[] = []
  ): void {
    for (let i = 0; i < this.doors.length; i++) {
      const door = this.doors[i];
      const speed = door.kind === 'secret' ? SECRET_SLIDE_SPEED : DOOR_SPEED;

      switch (door.status) {
        case 'opening': {
          door.openOffset += speed * dt;
          if (door.openOffset >= 1) {
            door.openOffset = 1;
            door.status = 'open';
            door.holdTimer = DOOR_HOLD_SECONDS;
          }
          break;
        }
        case 'open': {
          if (door.permanent) break; // Secret walls stay permanently open!
          door.holdTimer -= dt;
          if (door.holdTimer <= 0) {
            if (!this.isThresholdBlocked(door, playerX, playerY, enemies, barrels, 0.96)) {
              door.status = 'closing';
              const dist = Math.hypot(
                playerX - (door.gridX + 0.5),
                playerY - (door.gridY + 0.5)
              );
              this.sound?.playDoorClose(dist);
            } else {
              door.holdTimer = 0.65;
            }
          }
          break;
        }
        case 'closing': {
          if (this.isThresholdBlocked(door, playerX, playerY, enemies, barrels, 0.86)) {
            door.status = 'opening';
            const dist = Math.hypot(
              playerX - (door.gridX + 0.5),
              playerY - (door.gridY + 0.5)
            );
            this.sound?.playDoorOpen(dist);
            break;
          }
          door.openOffset -= speed * dt;
          if (door.openOffset <= 0) {
            door.openOffset = 0;
            door.status = 'closed';
          }
          break;
        }
        case 'closed':
          break;
      }
    }
  }

  /** Checks only wall / closed-door solidity regardless of floor/ceiling step difference */
  isWallOrClosedDoor(gx: number, gy: number): boolean {
    if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) {
      return true;
    }
    const idx = (gy << this.map.widthShift) + gx;
    const wall = this.map.wallGrid[idx];
    if (wall === TextureId.NONE) return false;

    const door = this.doorGrid[idx];
    if (door) {
      return door.openOffset < 0.76;
    }
    return true;
  }

  /**
   * Used by Player & Enemy circle-vs-AABB collision solvers.
   * When `actorZ` is supplied, also enforces max climbable step height (`<= 0.35`),
   * optional max drop height (so ground enemies patrol balconies cleanly), and vertical headroom!
   */
  isSolidForBody(
    gx: number,
    gy: number,
    actorZ?: number,
    maxStep = MAX_STEP_HEIGHT,
    clearance = PLAYER_BODY_HEIGHT,
    maxDrop = 99
  ): boolean {
    if (this.isWallOrClosedDoor(gx, gy)) return true;
    if (actorZ === undefined) return false;

    const idx = (gy << this.map.widthShift) + gx;
    const fH = this.map.floorHeightGrid[idx];
    const rawCeil = this.map.ceilHeightGrid[idx];
    const cH =
      this.map.ceilGrid[idx] === TextureId.NONE ? Math.max(rawCeil, fH + 4.0) : rawCeil;

    // 1. Block ledges/walls strictly higher than step tolerance (0.35)
    if (fH - actorZ > maxStep + 0.002) return true;
    // 2. Optional drop limit for patrolling non-flying enemies
    if (actorZ - fH > maxDrop + 0.005) return true;
    // 3. Enforce vertical clearance between floor/actor and ceiling
    const highestFoot = actorZ > fH ? actorZ : fH;
    if (cH - fH < clearance || cH - highestFoot < clearance * 0.78) return true;

    return false;
  }

  /**
   * Samples the highest supporting floor and lowest ceiling across an actor's circular footprint
   * (excluding walls and ledges higher than `actorZ + maxStep`), preventing slipping between stair treads.
   */
  sampleFootprintVerticalBounds(
    x: number,
    y: number,
    radius: number,
    actorZ: number,
    maxStep = MAX_STEP_HEIGHT,
    clearance = PLAYER_BODY_HEIGHT
  ): { floorZ: number; ceilZ: number } {
    const w = this.map.width;
    const h = this.map.height;
    const shift = this.map.widthShift;
    const fGrid = this.map.floorHeightGrid;
    const cGrid = this.map.ceilHeightGrid;
    const ceilTexGrid = this.map.ceilGrid;

    const cx = Math.max(0, Math.min(w - 1, x | 0));
    const cy = Math.max(0, Math.min(h - 1, y | 0));
    const cIdx = (cy << shift) + cx;

    const cFloor = fGrid[cIdx];
    const cRawCeil = cGrid[cIdx];
    let bestFloor = cFloor;
    let bestCeil =
      ceilTexGrid[cIdx] === TextureId.NONE ? Math.max(cRawCeil, cFloor + 4.0) : cRawCeil;
    const inset = radius * 0.68;

    const offsets: readonly [number, number][] = [
      [inset, inset],
      [inset, -inset],
      [-inset, inset],
      [-inset, -inset]
    ];

    for (let i = 0; i < 4; i++) {
      const gx = (x + offsets[i][0]) | 0;
      const gy = (y + offsets[i][1]) | 0;
      if (gx < 0 || gx >= w || gy < 0 || gy >= h) continue;
      if (this.isWallOrClosedDoor(gx, gy)) continue;

      const idx = (gy << shift) + gx;
      const fH = fGrid[idx];
      const rawCeil = cGrid[idx];
      const cH = ceilTexGrid[idx] === TextureId.NONE ? Math.max(rawCeil, fH + 4.0) : rawCeil;
      if (fH - actorZ > maxStep + 0.004) continue;
      if (cH - fH < clearance) continue;

      if (fH > bestFloor) bestFloor = fH;
      if (cH < bestCeil) bestCeil = cH;
    }

    return { floorZ: bestFloor, ceilZ: bestCeil };
  }

  /**
   * Probes directly ahead of player (up to 1.85 units) to show contextual HUD prompt
   * (e.g. "[E] Abrir puerta", "Requiere Tarjeta Azul", "[E] Leer terminal", "[E] Activar salida").
   */
  probeFocus(
    playerX: number,
    playerY: number,
    angle: number,
    keys: Record<KeyColor, boolean>,
    playerZ?: number
  ): InteractionFocus | null {
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const maxReach = 1.85;
    const step = 0.08;
    const baseZ = playerZ ?? this.getFloorHeight(playerX, playerY);

    let lastCheckedIdx = -1;
    for (let d = 0.2; d <= maxReach; d += step) {
      const gx = (playerX + dirX * d) | 0;
      const gy = (playerY + dirY * d) | 0;
      if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) {
        return null;
      }

      const idx = (gy << this.map.widthShift) + gx;
      if (idx === lastCheckedIdx) continue;
      lastCheckedIdx = idx;

      const cellFloor = this.map.floorHeightGrid[idx];
      const wall = this.map.wallGrid[idx];
      if (wall === TextureId.NONE) {
        // High cliff wall (> 0.95m above feet) blocks reach beyond it
        if (cellFloor - baseZ > 0.95) return null;
        continue;
      }

      // Prevent triggering a switch/door on an unreachable upper balcony or deep pit
      if (Math.abs(cellFloor - baseZ) > 0.85) {
        return null;
      }

      const door = this.doorGrid[idx];
      if (door) {
        if (door.openOffset >= 0.88) {
          // Door is wide open: allow looking straight through to terminals/enemies beyond
          continue;
        }
        if (door.kind === 'secret') {
          if (d <= 1.65) {
            return { kind: 'secret', gx, gy, cellIdx: idx, dist: d };
          }
          return null;
        }
        if (door.kind === 'normal') {
          return { kind: 'door', gx, gy, cellIdx: idx, dist: d };
        }
        const keyColor = door.kind as KeyColor;
        if (keys[keyColor]) {
          return { kind: 'key_door', gx, gy, cellIdx: idx, dist: d, keyColor };
        }
        return { kind: 'locked_door', gx, gy, cellIdx: idx, dist: d, keyColor };
      }

      if (wall === TextureId.TERMINAL_WALL) {
        return { kind: 'terminal', gx, gy, cellIdx: idx, dist: d };
      }

      if (wall === TextureId.EXIT_SWITCH) {
        return { kind: 'exit', gx, gy, cellIdx: idx, dist: d };
      }

      // Blocked by solid non-interactive wall
      return null;
    }

    return null;
  }

  /** Executes interaction on whatever door, keycard lock, terminal, secret wall or exit lever is focused */
  interact(
    playerX: number,
    playerY: number,
    angle: number,
    keys: Record<KeyColor, boolean>,
    playerZ?: number
  ): InteractionResult {
    const focus = this.probeFocus(playerX, playerY, angle, keys, playerZ);
    if (!focus) {
      return { type: 'none' };
    }

    switch (focus.kind) {
      case 'door': {
        const door = this.doorGrid[focus.cellIdx];
        if (!door) return { type: 'none' };
        if (door.status !== 'opening' && door.status !== 'open') {
          this.sound?.playDoorOpen(focus.dist);
        }
        door.status = 'opening';
        return { type: 'door_opened', message: 'COMPUERTA BLINDADA // ABRIENDO' };
      }
      case 'key_door': {
        const door = this.doorGrid[focus.cellIdx];
        if (!door || !focus.keyColor) return { type: 'none' };
        if (door.status !== 'opening' && door.status !== 'open') {
          this.sound?.playDoorOpen(focus.dist);
        }
        door.status = 'opening';
        return {
          type: 'door_opened',
          message: `TARJETA ${KEY_NAMES_ES[focus.keyColor]} ACEPTADA // COMPUERTA ABIERTA`
        };
      }
      case 'locked_door': {
        this.sound?.playDoorLocked();
        const colorName = focus.keyColor ? KEY_NAMES_ES[focus.keyColor] : 'DE SEGURIDAD';
        return {
          type: 'locked',
          message: `ACCESO BLOQUEADO // REQUIERE TARJETA ${colorName}`
        };
      }
      case 'secret': {
        const door = this.doorGrid[focus.cellIdx];
        if (!door) return { type: 'none' };
        if (door.status !== 'opening' && door.status !== 'open') {
          this.sound?.playDoorOpen(focus.dist);
        }
        door.status = 'opening';
        const isFirstTime = !this.discoveredSecrets.has(focus.cellIdx);
        this.discoveredSecrets.add(focus.cellIdx);
        if (isFirstTime) {
          this.sound?.playSecretFound();
        }
        return {
          type: 'secret',
          message: isFirstTime
            ? `★ ¡SECRETO DESCUBIERTO! (${this.discoveredSecrets.size}/${Math.max(1, this.map.secretTotal)}) ★`
            : 'COMPARTIMENTO OCULTO ABIERTO'
        };
      }
      case 'terminal': {
        this.sound?.playTerminalRead();
        const log = this.map.terminalLogs.get(focus.cellIdx) ?? FALLBACK_TERMINAL_LOG;
        return {
          type: 'terminal',
          log,
          message: `REGISTRO UAC // ${log.title}`
        };
      }
      case 'exit': {
        this.sound?.playExitSwitch();
        this.map.wallGrid[focus.cellIdx] = TextureId.EXIT_SWITCH_ON;
        return {
          type: 'exit',
          message: 'ESCLUSA DE SALIDA ACTIVADA // SELLANDO SECTOR'
        };
      }
    }
  }

  // =========================================================================
  // LEVEL 4 DYNAMIC 3D ARENA MUTATIONS & ANTI-SOFTLOCK SAFETY
  // =========================================================================

  /**
   * Hard geometric protection mask for Level 4 ("El Trono de la Brecha"):
   * Protects player spawn, antechamber, Grand Blast Door entry apron, north/south cross-routes,
   * ALL 6 Grand Staircases + their landing cells, both Elevated Battle Balconies, and map pickup cells.
   */
  private isArenaCellEligibleForMutation(gx: number, gy: number): boolean {
    const map = this.map;
    if (gx < 11 || gx > 20 || gy < 7 || gy > 23) return false;

    // Protect Grand Blast Door (16,5) entry apron (rows 6..7, cols 15..17)
    if (gx >= 15 && gx <= 17 && gy <= 7) return false;

    // Protect staircase landing cells for NW, W-Center, SW, NE, E-Center, and SE staircases
    if ((gx === 11 || gx === 20) && (gy === 7 || gy === 15 || gy === 23)) {
      return false;
    }

    const idx = (gy << map.widthShift) + gx;
    if (this.dynamicLookup[idx] !== undefined) return false;
    if (this.baseWallGrid[idx] !== TextureId.NONE) return false;
    if (map.doorKindGrid[idx] !== DOOR_CODE.NONE) return false;
    if (map.stairGrid[idx] !== 0) return false;
    if (this.baseFloorGrid[idx] === TextureId.LAVA || this.baseFloorGrid[idx] === TextureId.ACID) {
      return false;
    }

    // Never sink or block cells containing map-placed pickups so 100% Item completion stays reachable
    for (let i = 0; i < map.pickups.length; i++) {
      const p = map.pickups[i];
      if ((p.x | 0) === gx && (p.y | 0) === gy) return false;
    }

    return true;
  }

  /**
   * Zero-GC BFS connectivity check guaranteeing that even if `extraBlockedCellIdx` is mutated,
   * there remains a continuous walkable non-hazard path from the arena threshold `(16, 6)`
   * to BOTH the West Elevated Balcony `(7, 15)` AND the East Elevated Balcony `(24, 15)`,
   * AND that the player's current cell is never walled off from that escape network!
   */
  private verifyArenaEscapePaths(
    extraBlockedCellIdx: number,
    playerX: number,
    playerY: number
  ): boolean {
    const map = this.map;
    const w = map.width;
    const h = map.height;
    const shift = map.widthShift;
    const total = w * h;
    if (total > 1024) return true;

    const blocked = this.bfsBlockedMask;
    const visited = this.bfsVisited;
    const queue = this.bfsQueue;
    blocked.fill(0);
    visited.fill(0);

    for (let i = 0; i < this.dynamicMutations.length; i++) {
      blocked[this.dynamicMutations[i].cellIdx] = 1;
    }
    if (extraBlockedCellIdx >= 0 && extraBlockedCellIdx < total) {
      blocked[extraBlockedCellIdx] = 1;
    }

    const startIdx = (6 << shift) + 16; // Inside Grand Blast Door threshold
    if (this.baseWallGrid[startIdx] !== TextureId.NONE) return true;

    let head = 0;
    let tail = 0;
    visited[startIdx] = 1;
    queue[tail++] = startIdx;

    while (head < tail) {
      const curr = queue[head++];
      const cx = curr & (w - 1);
      const cy = curr >> shift;
      const currH = this.baseFloorHeightGrid[curr];

      for (let d = 0; d < 4; d++) {
        const nx = cx + BFS_DIRS[d][0];
        const ny = cy + BFS_DIRS[d][1];
        if (nx < 1 || nx >= w - 1 || ny < 6 || ny > 28) continue;

        const nIdx = (ny << shift) + nx;
        if (visited[nIdx] || blocked[nIdx]) continue;
        if (this.baseWallGrid[nIdx] !== TextureId.NONE && map.doorKindGrid[nIdx] === DOOR_CODE.NONE) {
          continue;
        }
        if (this.baseFloorGrid[nIdx] === TextureId.LAVA || this.baseFloorGrid[nIdx] === TextureId.ACID) {
          continue;
        }
        const nextH = this.baseFloorHeightGrid[nIdx];
        if (Math.abs(nextH - currH) > MAX_STEP_HEIGHT + 0.02) continue;

        visited[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }

    const westBalconyIdx = (15 << shift) + 7;
    const eastBalconyIdx = (15 << shift) + 24;
    if (!visited[westBalconyIdx] || !visited[eastBalconyIdx]) {
      return false;
    }

    // If the player is inside the arena on a walkable non-blocked tile, ensure they stay connected!
    const pgx = playerX | 0;
    const pgy = playerY | 0;
    if (pgx >= 2 && pgx <= 29 && pgy >= 6 && pgy <= 28) {
      const pIdx = (pgy << shift) + pgx;
      if (
        !blocked[pIdx] &&
        this.baseWallGrid[pIdx] === TextureId.NONE &&
        this.baseFloorGrid[pIdx] !== TextureId.LAVA &&
        !visited[pIdx]
      ) {
        return false;
      }
    }

    return true;
  }

  /** Heals the oldest active magma fissures when creating new fractures beyond `maxActive` */
  private recycleOldestFissuresIfNeeded(incomingCount: number, maxActive: number): void {
    let activeFissures = this.getActiveFissureCount();
    if (activeFissures + incomingCount <= maxActive) return;

    let restoredAny = false;
    for (let i = 0; i < this.dynamicMutations.length && activeFissures + incomingCount > maxActive; ) {
      const m = this.dynamicMutations[i];
      if (m.kind === 'fissure_active') {
        this.map.floorHeightGrid[m.cellIdx] = m.baseFloorH;
        this.map.floorGrid[m.cellIdx] = m.baseFloorTex;
        this.map.lowerWallGrid[m.cellIdx] = this.baseLowerWallGrid[m.cellIdx];
        this.dynamicLookup[m.cellIdx] = undefined;
        this.dynamicMutations.splice(i, 1);
        activeFissures--;
        restoredAny = true;
        continue;
      }
      i++;
    }
    if (restoredAny) {
      this.mutationVersion++;
    }
  }

  /**
   * Telegraphs a batch of Seismic Fracture cells (`~1.7s` glowing cracks before shattering to `-1.1` LAVA).
   * Enforces Anti-Softlock protection & live BFS escape path verification for every accepted cell.
   */
  telegraphSeismicFissure(
    cells: readonly [number, number][],
    playerX: number,
    playerY: number,
    bossX: number,
    bossY: number,
    telegraphSec = 1.72,
    maxActiveFissures = 18
  ): number {
    this.recycleOldestFissuresIfNeeded(cells.length, maxActiveFissures);

    const shift = this.map.widthShift;
    const bossGx = bossX | 0;
    const bossGy = bossY | 0;
    let accepted = 0;

    for (let i = 0; i < cells.length; i++) {
      const [gx, gy] = cells[i];
      if (Math.abs(gx - bossGx) <= 0 && Math.abs(gy - bossGy) <= 0) continue;
      if (!this.isArenaCellEligibleForMutation(gx, gy)) continue;

      const idx = (gy << shift) + gx;
      const baseH = this.baseFloorHeightGrid[idx];
      // Restrict sinking chasms to the main 0.0 cathedral floor so raised 0.24 dais moldings never float
      if (Math.abs(baseH) > 0.03) continue;
      if (!this.verifyArenaEscapePaths(idx, playerX, playerY)) continue;
      const baseTex = this.baseFloorGrid[idx] as TextureId;
      const mut: DynamicCellMutation = {
        cellIdx: idx,
        gx,
        gy,
        kind: 'telegraph_fissure',
        baseFloorH: baseH,
        baseFloorTex: baseTex,
        targetFloorH: -1.1,
        currentFloorH: baseH,
        progress: 0,
        stageTimer: 0,
        stageDuration: Math.max(0.5, telegraphSec),
        holdTimer: 0,
        seed: ((gx * 73856093) ^ (gy * 19349663)) & 0x7fffffff
      };
      this.dynamicMutations.push(mut);
      this.dynamicLookup[idx] = mut;
      accepted++;
    }

    if (accepted > 0) {
      this.mutationVersion++;
    }
    return accepted;
  }

  /**
   * Telegraphs rising 3D Obsidian Monoliths that physically elevate `floorHeightGrid` to block sightlines,
   * partition the arena, and later detonate into telegraphed 3D obsidian shrapnel.
   */
  telegraphObsidianMonoliths(
    cells: readonly [number, number][],
    playerX: number,
    playerY: number,
    bossX: number,
    bossY: number,
    telegraphSec = 1.48,
    pillarHeight = 1.58,
    holdDuration = 8.4
  ): number {
    const shift = this.map.widthShift;
    let accepted = 0;

    for (let i = 0; i < cells.length; i++) {
      const [gx, gy] = cells[i];
      const cx = gx + 0.5;
      const cy = gy + 0.5;
      // Avoid spawning directly underneath Malakor or on the exact tile center of the player
      if (Math.hypot(cx - bossX, cy - bossY) < 1.25) continue;
      if (Math.hypot(cx - playerX, cy - playerY) < 0.85) continue;
      if (!this.isArenaCellEligibleForMutation(gx, gy)) continue;

      const idx = (gy << shift) + gx;
      if (!this.verifyArenaEscapePaths(idx, playerX, playerY)) continue;

      const baseH = this.baseFloorHeightGrid[idx];
      const baseTex = this.baseFloorGrid[idx] as TextureId;
      const mut: DynamicCellMutation = {
        cellIdx: idx,
        gx,
        gy,
        kind: 'telegraph_monolith',
        baseFloorH: baseH,
        baseFloorTex: baseTex,
        targetFloorH: baseH + pillarHeight,
        currentFloorH: baseH,
        progress: 0,
        stageTimer: 0,
        stageDuration: Math.max(0.5, telegraphSec),
        holdTimer: holdDuration,
        seed: ((gx * 83492791) ^ (gy * 2971215073)) & 0x7fffffff
      };
      this.dynamicMutations.push(mut);
      this.dynamicLookup[idx] = mut;
      accepted++;
    }

    if (accepted > 0) {
      this.mutationVersion++;
    }
    return accepted;
  }

  /** Commands all currently risen Obsidian Monoliths to enter their pre-explosion telegraph state */
  triggerMonolithDetonationTelegraph(telegraphSec = 1.32): number {
    let triggered = 0;
    for (let i = 0; i < this.dynamicMutations.length; i++) {
      const m = this.dynamicMutations[i];
      if (m.kind === 'monolith_active') {
        m.kind = 'monolith_telegraph_detonate';
        m.stageTimer = 0;
        m.stageDuration = Math.max(0.45, telegraphSec);
        m.progress = 0;
        triggered++;
      }
    }
    if (triggered > 0) {
      this.mutationVersion++;
    }
    return triggered;
  }

  /** Spawns an expanding 3D crimson fire shockwave ring sweeping across low ground (`floorHeight <= 0.15`) */
  spawnAbyssalShockwave(
    x: number,
    y: number,
    z: number,
    maxRadius = 15.6,
    expandSpeed = 4.4,
    damage = 48,
    maxAffectedFloorZ = 0.15
  ): void {
    let slot = this.shockwaves[0];
    for (let i = 0; i < this.shockwaves.length; i++) {
      if (!this.shockwaves[i].active) {
        slot = this.shockwaves[i];
        break;
      }
    }
    slot.active = true;
    slot.id = this.nextShockwaveId++;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.currentRadius = 0.72;
    slot.maxRadius = maxRadius;
    slot.expandSpeed = expandSpeed;
    slot.ringThickness = 0.56;
    slot.maxAffectedFloorZ = maxAffectedFloorZ;
    slot.damage = damage;
    slot.hitPlayer = false;
  }

  /**
   * Advances all dynamic Level 4 floor fractures, rising/exploding obsidian monoliths & abyssal shockwaves,
   * updating `floorHeightGrid` & `floorGrid` smoothly in real time without per-frame GC.
   */
  updateDynamicMutations(
    dt: number,
    player: PlayerState,
    enemies: readonly EnemyEntity[],
    outEvents: WorldMutationEvent[]
  ): void {
    outEvents.length = 0;

    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) continue;
      sw.currentRadius += sw.expandSpeed * dt;
      if (sw.currentRadius >= sw.maxRadius) {
        sw.active = false;
      }
    }

    if (this.dynamicMutations.length === 0) return;

    const fHGrid = this.map.floorHeightGrid;
    const fTexGrid = this.map.floorGrid;

    for (let i = this.dynamicMutations.length - 1; i >= 0; i--) {
      const m = this.dynamicMutations[i];

      switch (m.kind) {
        case 'telegraph_fissure': {
          m.stageTimer += dt;
          m.progress = Math.min(1, m.stageTimer / m.stageDuration);
          if (m.stageTimer >= m.stageDuration) {
            m.kind = 'fissure_sinking';
            m.stageTimer = 0;
            m.stageDuration = 0.36;
            m.progress = 0;
            fTexGrid[m.cellIdx] = TextureId.LAVA;
            this.map.lowerWallGrid[m.cellIdx] = TextureId.OBSIDIAN;
            this.mutationVersion++;
            outEvents.push({
              type: 'fissure_detonated',
              gx: m.gx,
              gy: m.gy,
              cellIdx: m.cellIdx,
              floorZ: m.baseFloorH
            });
          }
          break;
        }

        case 'fissure_sinking': {
          m.stageTimer += dt;
          const p = Math.min(1, m.stageTimer / m.stageDuration);
          m.progress = p;
          const dropEase = p * p;
          m.currentFloorH = m.baseFloorH + (m.targetFloorH - m.baseFloorH) * dropEase;
          fHGrid[m.cellIdx] = m.currentFloorH;
          if (p >= 1) {
            m.currentFloorH = m.targetFloorH;
            fHGrid[m.cellIdx] = m.targetFloorH;
            m.kind = 'fissure_active';
            m.stageTimer = 0;
            m.progress = 1;
            this.mutationVersion++;
          }
          break;
        }

        case 'fissure_active': {
          m.stageTimer += dt;
          fHGrid[m.cellIdx] = m.targetFloorH;
          fTexGrid[m.cellIdx] = TextureId.LAVA;
          break;
        }

        case 'telegraph_monolith': {
          m.stageTimer += dt;
          m.progress = Math.min(1, m.stageTimer / m.stageDuration);
          if (m.stageTimer >= m.stageDuration) {
            m.kind = 'monolith_rising';
            m.stageTimer = 0;
            m.stageDuration = 0.52;
            m.progress = 0;
            this.map.lowerWallGrid[m.cellIdx] = TextureId.OBSIDIAN;
            this.ejectActorsFromMonolithFootprint(m.gx, m.gy, player, enemies);
            this.mutationVersion++;
            outEvents.push({
              type: 'monolith_risen',
              gx: m.gx,
              gy: m.gy,
              cellIdx: m.cellIdx,
              floorZ: m.baseFloorH
            });
          }
          break;
        }

        case 'monolith_rising': {
          m.stageTimer += dt;
          const p = Math.min(1, m.stageTimer / m.stageDuration);
          m.progress = p;
          const riseEase = 1 - Math.pow(1 - p, 3);
          m.currentFloorH = m.baseFloorH + (m.targetFloorH - m.baseFloorH) * riseEase;
          this.ejectActorsFromMonolithFootprint(m.gx, m.gy, player, enemies);
          fHGrid[m.cellIdx] = m.currentFloorH;
          if (p >= 1) {
            m.currentFloorH = m.targetFloorH;
            fHGrid[m.cellIdx] = m.targetFloorH;
            m.kind = 'monolith_active';
            m.stageTimer = 0;
            m.progress = 1;
            this.mutationVersion++;
          }
          break;
        }

        case 'monolith_active': {
          m.stageTimer += dt;
          m.holdTimer -= dt;
          fHGrid[m.cellIdx] = m.targetFloorH;
          if (m.holdTimer <= 0) {
            m.kind = 'monolith_telegraph_detonate';
            m.stageTimer = 0;
            m.stageDuration = 1.32;
            m.progress = 0;
            this.mutationVersion++;
          }
          break;
        }

        case 'monolith_telegraph_detonate': {
          m.stageTimer += dt;
          m.progress = Math.min(1, m.stageTimer / m.stageDuration);
          if (m.stageTimer >= m.stageDuration) {
            m.kind = 'monolith_collapsing';
            m.stageTimer = 0;
            m.stageDuration = 0.26;
            m.progress = 0;
            this.mutationVersion++;
            outEvents.push({
              type: 'monolith_exploded',
              gx: m.gx,
              gy: m.gy,
              cellIdx: m.cellIdx,
              floorZ: m.baseFloorH
            });
          }
          break;
        }

        case 'monolith_collapsing': {
          m.stageTimer += dt;
          const p = Math.min(1, m.stageTimer / m.stageDuration);
          m.progress = p;
          m.currentFloorH = m.targetFloorH + (m.baseFloorH - m.targetFloorH) * (p * p);
          fHGrid[m.cellIdx] = m.currentFloorH;
          if (p >= 1) {
            fHGrid[m.cellIdx] = m.baseFloorH;
            fTexGrid[m.cellIdx] = m.baseFloorTex;
            this.map.lowerWallGrid[m.cellIdx] = this.baseLowerWallGrid[m.cellIdx];
            this.dynamicLookup[m.cellIdx] = undefined;
            this.dynamicMutations.splice(i, 1);
            this.mutationVersion++;
          }
          break;
        }
      }
    }
  }

  /** Pushes overlapping ground actors out of a rising monolith footprint so nobody gets wedged or lifted onto the spire */
  private ejectActorsFromMonolithFootprint(
    gx: number,
    gy: number,
    player: PlayerState,
    enemies: readonly EnemyEntity[]
  ): void {
    const cx = gx + 0.5;
    const cy = gy + 0.5;

    const pushOut = (
      x: number,
      y: number,
      rad: number,
      applyPos: (nx: number, ny: number, dirX: number, dirY: number) => void
    ): void => {
      if (x <= gx - rad || x >= gx + 1 + rad || y <= gy - rad || y >= gy + 1 + rad) {
        return;
      }
      const dx = x - cx;
      const dy = y - cy;

      // Prefer pushing toward an unobstructed adjacent cell
      let bestDirX = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 1 : -1) : 0;
      let bestDirY = bestDirX === 0 ? (dy >= 0 ? 1 : -1) : 0;
      const testIdx = ((gy + bestDirY) << this.map.widthShift) + (gx + bestDirX);
      if (
        this.isWallOrClosedDoor(gx + bestDirX, gy + bestDirY) ||
        this.dynamicLookup[testIdx] !== undefined
      ) {
        for (let d = 0; d < 4; d++) {
          const cdx = BFS_DIRS[d][0];
          const cdy = BFS_DIRS[d][1];
          const cIdx = ((gy + cdy) << this.map.widthShift) + (gx + cdx);
          if (
            !this.isWallOrClosedDoor(gx + cdx, gy + cdy) &&
            this.dynamicLookup[cIdx] === undefined
          ) {
            bestDirX = cdx;
            bestDirY = cdy;
            break;
          }
        }
      }

      let nx = x;
      let ny = y;
      if (bestDirX !== 0) {
        nx = bestDirX > 0 ? gx + 1 + rad + 0.03 : gx - rad - 0.03;
      } else {
        ny = bestDirY > 0 ? gy + 1 + rad + 0.03 : gy - rad - 0.03;
      }
      applyPos(nx, ny, bestDirX, bestDirY);
    };

    if (!player.isDead) {
      pushOut(player.x, player.y, player.radius, (nx, ny, dirX, dirY) => {
        player.x = nx;
        player.y = ny;
        player.velX += dirX * 2.2;
        player.velY += dirY * 2.2;
      });
    }

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.aiState === 'DEAD') continue;
      pushOut(e.x, e.y, e.radius, (nx, ny, dirX, dirY) => {
        e.x = nx;
        e.y = ny;
        e.velX += dirX * 1.8;
        e.velY += dirY * 1.8;
      });
    }
  }

  private isThresholdBlocked(
    door: DoorState,
    playerX: number,
    playerY: number,
    enemies: readonly EnemyEntity[],
    barrels: readonly BarrelEntity[],
    clearance: number
  ): boolean {
    const cx = door.gridX + 0.5;
    const cy = door.gridY + 0.5;
    const clearSq = clearance * clearance;

    const pdx = playerX - cx;
    const pdy = playerY - cy;
    if (pdx * pdx + pdy * pdy < clearSq) return true;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.aiState === 'DEAD') continue;
      const edx = e.x - cx;
      const edy = e.y - cy;
      const r = clearance + Math.max(0, e.radius - 0.28);
      if (edx * edx + edy * edy < r * r) return true;
    }

    for (let i = 0; i < barrels.length; i++) {
      const b = barrels[i];
      if (b.status !== 'intact' && b.status !== 'detonating') continue;
      const bdx = b.x - cx;
      const bdy = b.y - cy;
      if (bdx * bdx + bdy * bdy < 0.72 * 0.72) return true;
    }

    return false;
  }

  private resolveDoorSpec(
    wall: TextureId,
    code: number
  ): {
    kind: DoorKind;
    texture: TextureId;
    frameTexture: TextureId;
    permanent: boolean;
  } | null {
    if (code === DOOR_CODE.NORMAL || wall === TextureId.ARMORED_DOOR) {
      return {
        kind: 'normal',
        texture: TextureId.ARMORED_DOOR,
        frameTexture: TextureId.DOOR_FRAME,
        permanent: false
      };
    }
    if (code === DOOR_CODE.BLUE || wall === TextureId.DOOR_BLUE) {
      return {
        kind: 'blue',
        texture: TextureId.DOOR_BLUE,
        frameTexture: TextureId.FRAME_BLUE,
        permanent: false
      };
    }
    if (code === DOOR_CODE.YELLOW || wall === TextureId.DOOR_YELLOW) {
      return {
        kind: 'yellow',
        texture: TextureId.DOOR_YELLOW,
        frameTexture: TextureId.FRAME_YELLOW,
        permanent: false
      };
    }
    if (code === DOOR_CODE.RED || wall === TextureId.DOOR_RED) {
      return {
        kind: 'red',
        texture: TextureId.DOOR_RED,
        frameTexture: TextureId.FRAME_RED,
        permanent: false
      };
    }
    if (
      code === DOOR_CODE.SECRET ||
      wall === TextureId.SECRET_TECH ||
      wall === TextureId.SECRET_LAB ||
      wall === TextureId.SECRET_ROCK ||
      wall === TextureId.SECRET_BRICK ||
      wall === TextureId.SECRET_OBSIDIAN
    ) {
      return {
        kind: 'secret',
        texture: wall,
        frameTexture: TextureId.NONE,
        permanent: true
      };
    }
    return null;
  }
}
