import {
  DOOR_CODE,
  KeyColor,
  LevelMap,
  LevelZone,
  MapBarrelSpawn,
  MapEnemySpawn,
  MapPickupSpawn,
  SkyTheme,
  TerminalLog,
  TextureId
} from '../types';

export interface LevelBlueprintSpec {
  name: string;
  skyTheme: SkyTheme;
  /** Texture used for 's' secret sliding walls so they match surrounding architecture */
  secretWallTexture: TextureId;
  /** Default ceiling texture for indoor rooms */
  defaultIndoorCeiling: TextureId;
  isBossArena?: boolean;
  rows: string[];
  pickups: MapPickupSpawn[];
  barrels: MapBarrelSpawn[];
  enemies: MapEnemySpawn[];
  terminals: { x: number; y: number; log: TerminalLog }[];
  zones: LevelZone[];
}

/**
 * Compiles a 32x32 ASCII blueprint + entity list into a binary LevelMap,
 * and runs an automated stateful BFS validator guaranteeing 100% completability!
 */
export function buildAndValidateLevel(spec: LevelBlueprintSpec): LevelMap {
  const width = 32;
  const height = 32;
  const widthShift = 5;
  const size = width * height;

  if (spec.rows.length !== height) {
    throw new Error(`Level "${spec.name}" must have 32 rows, got ${spec.rows.length}`);
  }

  const wallGrid = new Uint8Array(size);
  const floorGrid = new Uint8Array(size);
  const ceilGrid = new Uint8Array(size);
  const lightGrid = new Uint8Array(size);
  const doorKindGrid = new Uint8Array(size);

  let spawnX = 2.5;
  let spawnY = 2.5;
  let foundSpawn = false;
  let secretTotal = 0;
  const exitCells: number[] = [];

  for (let y = 0; y < height; y++) {
    const row = spec.rows[y];
    if (row.length !== width) {
      throw new Error(
        `Level "${spec.name}" row ${y} must be 32 chars, got ${row.length}: "${row}"`
      );
    }

    for (let x = 0; x < width; x++) {
      const ch = row[x];
      const idx = (y << widthShift) + x;

      let wall = TextureId.NONE;
      let floor = TextureId.FLOOR_METAL;
      let ceil = spec.defaultIndoorCeiling;
      let light = 25;
      let doorCode: number = DOOR_CODE.NONE;

      switch (ch) {
        case '#':
          wall = TextureId.TECH_WALL;
          break;
        case 'P':
          wall = TextureId.TECH_PIPES;
          break;
        case 'L':
          wall = TextureId.LAB_WALL;
          break;
        case 'B':
          wall = TextureId.HELL_BRICK;
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.HELL_BRICK;
          light = 20;
          break;
        case 'V':
          wall = TextureId.VOLCANIC_ROCK;
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 22;
          break;
        case 'O':
          wall = TextureId.OBSIDIAN;
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.OBSIDIAN;
          light = 21;
          break;
        case 'W':
          wall = TextureId.PORTAL_WALL;
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 30;
          break;
        case 'G':
          wall = TextureId.GRATE_WALL;
          floor = TextureId.FLOOR_GRATE;
          light = 23;
          break;
        case 'T':
          wall = TextureId.TERMINAL_WALL;
          light = 29;
          break;
        case 'X':
          wall = TextureId.EXIT_SWITCH;
          light = 30;
          exitCells.push(idx);
          break;
        case 'F':
          wall = TextureId.DOOR_FRAME;
          break;
        case 'b':
          wall = TextureId.FRAME_BLUE;
          light = 28;
          break;
        case 'y':
          wall = TextureId.FRAME_YELLOW;
          light = 28;
          break;
        case 'r':
          wall = TextureId.FRAME_RED;
          light = 28;
          break;
        case 'D':
          wall = TextureId.ARMORED_DOOR;
          floor = TextureId.FLOOR_GRATE;
          light = 26;
          doorCode = DOOR_CODE.NORMAL;
          break;
        case '1':
          wall = TextureId.DOOR_BLUE;
          floor = TextureId.FLOOR_GRATE;
          light = 28;
          doorCode = DOOR_CODE.BLUE;
          break;
        case '2':
          wall = TextureId.DOOR_YELLOW;
          floor = TextureId.FLOOR_GRATE;
          light = 28;
          doorCode = DOOR_CODE.YELLOW;
          break;
        case '3':
          wall = TextureId.DOOR_RED;
          floor = TextureId.FLOOR_GRATE;
          light = 28;
          doorCode = DOOR_CODE.RED;
          break;
        case 's':
          wall = spec.secretWallTexture;
          floor =
            spec.defaultIndoorCeiling === TextureId.CEIL_TECH
              ? TextureId.FLOOR_METAL
              : TextureId.FLOOR_STONE;
          light = 23;
          doorCode = DOOR_CODE.SECRET;
          secretTotal++;
          break;
        case 'S':
          spawnX = x + 0.5;
          spawnY = y + 0.5;
          foundSpawn = true;
          light = 28;
          break;
        case '.':
          floor = TextureId.FLOOR_METAL;
          light = 25;
          break;
        case ',':
          floor = TextureId.FLOOR_GRATE;
          light = 22;
          break;
        case ':':
          floor = TextureId.FLOOR_METAL;
          light = 17; // Moody dark lab corridor
          break;
        case 'h':
          floor = TextureId.FLOOR_STONE;
          ceil =
            spec.secretWallTexture === TextureId.SECRET_OBSIDIAN
              ? TextureId.OBSIDIAN
              : TextureId.HELL_BRICK;
          light = 19;
          break;
        case 'o':
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 29;
          break;
        case 'c':
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 23;
          break;
        case '~':
          floor = TextureId.ACID;
          light = 28;
          break;
        case '^':
          floor = TextureId.LAVA;
          ceil = TextureId.NONE;
          light = 31;
          break;
        default:
          throw new Error(
            `Level "${spec.name}" unknown char '${ch}' at (${x}, ${y})`
          );
      }

      wallGrid[idx] = wall;
      floorGrid[idx] = floor;
      ceilGrid[idx] = ceil;
      lightGrid[idx] = light;
      doorKindGrid[idx] = doorCode;
    }
  }

  if (!foundSpawn) {
    throw new Error(`Level "${spec.name}" is missing player spawn 'S'`);
  }

  const terminalLogs = new Map<number, TerminalLog>();
  for (const t of spec.terminals) {
    const idx = (t.y << widthShift) + t.x;
    if (wallGrid[idx] !== TextureId.TERMINAL_WALL) {
      throw new Error(
        `Level "${spec.name}" terminal log at (${t.x}, ${t.y}) does not match a 'T' tile`
      );
    }
    terminalLogs.set(idx, t.log);
  }

  const map: LevelMap = {
    name: spec.name,
    width,
    height,
    widthShift,
    wallGrid,
    floorGrid,
    ceilGrid,
    lightGrid,
    spawnX,
    spawnY,
    spawnAngle: 0,
    pickups: spec.pickups,
    barrels: spec.barrels,
    enemies: spec.enemies,
    skyTheme: spec.skyTheme,
    doorKindGrid,
    terminalLogs,
    zones: spec.zones,
    secretTotal
  };

  validateLevelCompletability(map, exitCells, Boolean(spec.isBossArena));
  return map;
}

/**
 * Automated Stateful Progression BFS Validator:
 * 1. Verifies every pickup, barrel, and enemy sits in a walkable non-wall tile.
 * 2. Simulates keycard acquisition waves WITHOUT opening any secret wall ('s') to guarantee
 *    the exit switch (or Boss in Sector 4) is 100% reachable without secrets!
 * 3. Simulates full exploration WITH secrets ('s') to guarantee every secret room & pickup is reachable!
 */
function validateLevelCompletability(
  map: LevelMap,
  exitCells: number[],
  isBossArena: boolean
): void {
  const { width, height, widthShift, wallGrid, doorKindGrid } = map;

  // Verify entities are not placed inside solid non-door walls
  const checkEntityTile = (label: string, x: number, y: number): void => {
    const gx = Math.floor(x);
    const gy = Math.floor(y);
    if (gx <= 0 || gx >= width - 1 || gy <= 0 || gy >= height - 1) {
      throw new Error(`[${map.name}] ${label} at (${x}, ${y}) is out of interior bounds`);
    }
    const idx = (gy << widthShift) + gx;
    if (wallGrid[idx] !== TextureId.NONE) {
      throw new Error(
        `[${map.name}] ${label} at (${x}, ${y}) overlaps wall tile ${wallGrid[idx]}`
      );
    }
  };

  for (const p of map.pickups) checkEntityTile(`Pickup(${p.kind})`, p.x, p.y);
  for (const b of map.barrels) checkEntityTile('Barrel', b.x, b.y);
  for (const e of map.enemies) checkEntityTile(`Enemy(${e.archetype})`, e.x, e.y);

  const runProgressionBfs = (
    allowSecrets: boolean
  ): { visited: Uint8Array; keys: Record<KeyColor, boolean> } => {
    const keys: Record<KeyColor, boolean> = { blue: false, yellow: false, red: false };
    let visited = new Uint8Array(width * height);
    let progressed = true;

    while (progressed) {
      progressed = false;
      visited = new Uint8Array(width * height);
      const queue: number[] = [];
      const startIdx = ((map.spawnY | 0) << widthShift) + (map.spawnX | 0);
      visited[startIdx] = 1;
      queue.push(startIdx);

      while (queue.length > 0) {
        const curr = queue.shift()!;
        const cx = curr & (width - 1);
        const cy = curr >> widthShift;

        const neighbors = [
          [cx + 1, cy],
          [cx - 1, cy],
          [cx, cy + 1],
          [cx, cy - 1]
        ];

        for (let i = 0; i < 4; i++) {
          const nx = neighbors[i][0];
          const ny = neighbors[i][1];
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nIdx = (ny << widthShift) + nx;
          if (visited[nIdx]) continue;

          const w = wallGrid[nIdx];
          const dCode = doorKindGrid[nIdx];

          let passable = false;
          if (w === TextureId.NONE) {
            passable = true;
          } else if (dCode === DOOR_CODE.NORMAL) {
            passable = true;
          } else if (dCode === DOOR_CODE.BLUE && keys.blue) {
            passable = true;
          } else if (dCode === DOOR_CODE.YELLOW && keys.yellow) {
            passable = true;
          } else if (dCode === DOOR_CODE.RED && keys.red) {
            passable = true;
          } else if (dCode === DOOR_CODE.SECRET && allowSecrets) {
            passable = true;
          }

          if (passable) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }

      // Check if any newly reached keycard pickups unlock another BFS wave
      for (const p of map.pickups) {
        const pIdx = ((p.y | 0) << widthShift) + (p.x | 0);
        if (!visited[pIdx]) continue;
        if (p.kind === 'key_blue' && !keys.blue) {
          keys.blue = true;
          progressed = true;
        } else if (p.kind === 'key_yellow' && !keys.yellow) {
          keys.yellow = true;
          progressed = true;
        } else if (p.kind === 'key_red' && !keys.red) {
          keys.red = true;
          progressed = true;
        }
      }
    }

    return { visited, keys };
  };

  // 1. Validate mandatory path WITHOUT secrets
  const { visited: mainReachable, keys: mainKeys } = runProgressionBfs(false);

  if (!isBossArena) {
    if (exitCells.length === 0) {
      throw new Error(`[${map.name}] Non-boss level has no EXIT_SWITCH ('X')!`);
    }
    const canReachExit = exitCells.some((eIdx) => {
      const ex = eIdx & (width - 1);
      const ey = eIdx >> widthShift;
      return (
        mainReachable[((ey - 1) << widthShift) + ex] === 1 ||
        mainReachable[((ey + 1) << widthShift) + ex] === 1 ||
        mainReachable[(ey << widthShift) + (ex - 1)] === 1 ||
        mainReachable[(ey << widthShift) + (ex + 1)] === 1
      );
    });
    if (!canReachExit) {
      throw new Error(
        `[${map.name}] EXIT_SWITCH is UNREACHABLE via normal keycard progression! (visited=${mainReachable.reduce((a, b) => a + b, 0)}, keys=${JSON.stringify(mainKeys)})`
      );
    }
  } else {
    const boss = map.enemies.find((e) => e.archetype === 'overlord');
    if (!boss) {
      throw new Error(`[${map.name}] Boss arena is missing 'overlord' spawn!`);
    }
    const bossIdx = ((boss.y | 0) << widthShift) + (boss.x | 0);
    if (!mainReachable[bossIdx]) {
      throw new Error(`[${map.name}] Overlord Malakor arena is UNREACHABLE from spawn!`);
    }
  }

  // 2. Validate 100% of pickups & enemies are reachable WITH secrets unlocked
  const { visited: fullReachable } = runProgressionBfs(true);
  for (const p of map.pickups) {
    const pIdx = ((p.y | 0) << widthShift) + (p.x | 0);
    if (!fullReachable[pIdx]) {
      throw new Error(`[${map.name}] Pickup ${p.kind} at (${p.x}, ${p.y}) is UNREACHABLE!`);
    }
  }
  for (const e of map.enemies) {
    const eIdx = ((e.y | 0) << widthShift) + (e.x | 0);
    if (!fullReachable[eIdx]) {
      throw new Error(`[${map.name}] Enemy ${e.archetype} at (${e.x}, ${e.y}) is UNREACHABLE!`);
    }
  }
}
