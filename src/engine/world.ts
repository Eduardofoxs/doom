import { ProceduralSoundEngine } from '../audio/soundEngine';
import {
  BarrelEntity,
  DOOR_CODE,
  DoorKind,
  DoorState,
  EnemyEntity,
  InteractionFocus,
  InteractionResult,
  KeyColor,
  LevelMap,
  TerminalLog,
  TextureId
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

export class World {
  map!: LevelMap;
  /** Original wallGrid snapshot so flipped EXIT_SWITCH tiles restore on mission retry */
  private baseWallGrid!: Uint8Array;
  /** Direct flat lookup table indexed by (y << widthShift) + x for O(1) DDA access */
  private doorGrid: (DoorState | undefined)[] = [];
  private readonly doors: DoorState[] = [];
  /** Fog-of-war exploration mask (1 = explored, 0 = unseen) for the Automap */
  exploredGrid!: Uint8Array;
  private readonly discoveredSecrets = new Set<number>();
  private sound: ProceduralSoundEngine | null = null;

  constructor(map: LevelMap) {
    this.loadMap(map);
  }

  setSoundEngine(sound: ProceduralSoundEngine): void {
    this.sound = sound;
  }

  /** Loads a new campaign sector map and initializes all doors, secrets & fog of war */
  loadMap(map: LevelMap): void {
    this.map = map;
    this.baseWallGrid = new Uint8Array(map.wallGrid);
    this.exploredGrid = new Uint8Array(map.width * map.height);
    this.doorGrid = new Array(map.width * map.height);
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

  /** Resets all doors, secret walls, exit switches & fog-of-war on mission retry */
  reset(): void {
    this.map.wallGrid.set(this.baseWallGrid);
    this.exploredGrid.fill(0);
    this.discoveredSecrets.clear();

    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      d.openOffset = 0;
      d.status = 'closed';
      d.holdTimer = 0;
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
