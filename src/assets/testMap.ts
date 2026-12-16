import { LevelMap, TextureId } from '../types';

/**
 * Builds the 32x32 "UAC PHOBOS ANOMALY - SECTOR B4" test map.
 * Showcases all 8+ procedural materials, interactive blast doors, glowing terminals,
 * see-through metal grates, toxic acid canals, open-air Martian skybox courtyard,
 * and a volcanic/infernal breach cavern with molten lava rivers.
 *
 * Legend for wall blueprint (32x32):
 * '#' = TECH_WALL (Industrial metal panels)
 * 'P' = TECH_PIPES (Industrial pipes bulkhead)
 * 'T' = TERMINAL_WALL (Glowing CRT computer console)
 * 'D' = ARMORED_DOOR (Interactive sliding blast door)
 * 'F' = DOOR_FRAME (Door jambs)
 * 'G' = GRATE_WALL (See-through metal bars/grate)
 * 'B' = HELL_BRICK (Infernal blood-stained brick)
 * 'V' = VOLCANIC_ROCK (Craggy basaltic volcanic rock)
 * '.' = Open walkable space (indoor tech floor)
 * ',' = Metal grate walkway (indoor)
 * '~' = Animated Acid trench (walkable hazard floor, open above)
 * 'o' = Open-air Martian courtyard (SKYBOX ceiling, stone floor)
 * 'c' = Open-air volcanic cavern (SKYBOX fissure, volcanic floor)
 * 'h' = Hell shrine interior (Hell brick ceiling/floor)
 * '^' = Animated Molten Lava pool/river (open sky or cavern)
 */
const WALL_BLUEPRINT: string[] = [
  //01234567890123456789012345678901
  '################################', // 0
  '#PPT..TT..PP#,,,,,,#VVVVVVVVVVV#', // 1
  '#...........#,,~~,,#VcccccccccV#', // 2
  '#..#.....#..G,,~~,,FVcccccccccV#', // 3
  'T...........G,,~~,,Dccc^^cc^^cV#', // 4
  'T.....S.....G,,~~,,FVcc^^cc^^cV#', // 5  <-- S = Player Spawn (6.5, 5.5)
  '#..#.....#..#,,~~,,#VccV...VccV#', // 6
  '#...........#,,,,,,#VccV...VccV#', // 7
  '#PPT..FDF.PP###FD###VVVFDFVVVVV#', // 8
  '#####..o..#####,,######ccc######', // 9
  '#PPP#ooooo#PPP#,,#BBBBccccccVVV#', // 10
  '#T.,GoooooG,.T#,,#FhhhhhhhhhccV#', // 11
  '#..,GoooooG,..F,,,DhhB...BhhccV#', // 12
  '#..,GoooooG,..D,,#Fhh.....hh^^V#', // 13
  '#T.,#ooooo#,.T#,,#Bhh..^..hh^^V#', // 14
  '#PPP#ooooo#PPP#,,#Bhh.....hh^^V#', // 15
  '#####FDoDF#####,,#BhhB...BhhccV#', // 16
  '#ooooooooooooo#,,#BBBBFDFBBBBVV#', // 17
  '#ooooooooooooo#,,#....ccc....VV#', // 18
  '#oo#ooooooo#ooG,,G.~~.ccc.~~.VV#', // 19
  '#oooooooooooooG,,G.~~.ccc.~~.VV#', // 20
  '#oo^^^^^oooooo#,,#....ccc....VV#', // 21
  '#oo^^^^^ooooooF,,F###VV.VV###VV#', // 22
  '#oooooooooooooD,,Dccc^^^^^cccVV#', // 23
  '#oo#ooooooo#ooF,,Fccc^^^^^cccVV#', // 24
  '#ooooooooooooo#,,#ccc.....cccVV#', // 25
  '######FDF######,,#VVV..T..VVVVV#', // 26
  '#PPT.......TPP#,,#VVV.....VVVVV#', // 27
  '#....~~~~~....D,,Dccc..^..cccVV#', // 28
  '#T...~~~~~...T#,,#ccc^^^^^cccVV#', // 29
  '#PPPPPPPPPPPPP#,,#VVVVVVVVVVVVV#', // 30
  '################################'  // 31
];

export function createPhobosTestMap(): LevelMap {
  const width = 32;
  const height = 32;
  const widthShift = 5; // 2^5 = 32
  const size = width * height;

  const wallGrid = new Uint8Array(size);
  const floorGrid = new Uint8Array(size);
  const ceilGrid = new Uint8Array(size);
  const lightGrid = new Uint8Array(size);

  let spawnX = 6.5;
  let spawnY = 5.5;
  const spawnAngle = 0.0; // Facing East towards grate window & corridor

  for (let y = 0; y < height; y++) {
    const row = WALL_BLUEPRINT[y];
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? '#';
      const idx = (y << widthShift) + x;

      // Defaults: indoor UAC metal base
      let wall = TextureId.NONE;
      let floor = TextureId.FLOOR_METAL;
      let ceil = TextureId.CEIL_TECH;
      let light = 25;

      switch (ch) {
        case '#':
          wall = TextureId.TECH_WALL;
          break;
        case 'P':
          wall = TextureId.TECH_PIPES;
          break;
        case 'T':
          wall = TextureId.TERMINAL_WALL;
          light = 29;
          break;
        case 'D':
          wall = TextureId.ARMORED_DOOR;
          floor = TextureId.FLOOR_GRATE;
          ceil = TextureId.CEIL_TECH;
          light = 27;
          break;
        case 'F':
          wall = TextureId.DOOR_FRAME;
          break;
        case 'G':
          wall = TextureId.GRATE_WALL;
          floor = TextureId.FLOOR_GRATE;
          ceil = TextureId.CEIL_TECH;
          light = 24;
          break;
        case 'B':
          wall = TextureId.HELL_BRICK;
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.HELL_BRICK;
          light = 21;
          break;
        case 'V':
          wall = TextureId.VOLCANIC_ROCK;
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 22;
          break;
        case 'S':
          spawnX = x + 0.5;
          spawnY = y + 0.5;
          floor = TextureId.FLOOR_METAL;
          ceil = TextureId.CEIL_TECH;
          light = 28;
          break;
        case '.':
          floor = TextureId.FLOOR_METAL;
          ceil = TextureId.CEIL_TECH;
          light = 25;
          break;
        case ',':
          floor = TextureId.FLOOR_GRATE;
          ceil = TextureId.CEIL_TECH;
          light = 22;
          break;
        case '~':
          floor = TextureId.ACID;
          ceil = TextureId.CEIL_TECH;
          light = 29; // Acid illuminates nearby chamber
          break;
        case 'o':
          // Open-air Phobos Courtyard: SKYBOX overhead!
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 30;
          break;
        case 'c':
          // Open-air Volcanic Breach fissure: SKYBOX overhead!
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 23;
          break;
        case 'h':
          // Infernal Hell Brick Sanctum
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.HELL_BRICK;
          light = 19;
          break;
        case '^':
          // Molten Lava Pool / River
          floor = TextureId.LAVA;
          // Keep indoor ceiling inside the Hell Sanctum, open sky elsewhere
          ceil = x >= 18 && x <= 26 && y >= 11 && y <= 16 ? TextureId.HELL_BRICK : TextureId.NONE;
          light = 31; // Lava glows intensely
          break;
        default:
          wall = TextureId.TECH_WALL;
          break;
      }

      wallGrid[idx] = wall;
      floorGrid[idx] = floor;
      ceilGrid[idx] = ceil;
      lightGrid[idx] = light;
    }
  }

  return {
    name: 'UAC PHOBOS BASE // SECTOR B-4',
    width,
    height,
    widthShift,
    wallGrid,
    floorGrid,
    ceilGrid,
    lightGrid,
    spawnX,
    spawnY,
    spawnAngle
  };
}

/** Returns atmospheric HUD zone name for player coordinates */
export function getZoneNameAt(x: number, y: number): string {
  if (x < 13 && y < 9) return 'CENTRO DE MANDO UAC';
  if (x >= 13 && x < 19 && y < 9) return 'CANAL DE PROCESAMIENTO TÓXICO';
  if (x < 15 && y >= 9 && y < 26) return 'PATIO EXTERIOR DE FOBOS';
  if (x < 15 && y >= 26) return 'DEPÓSITO DE RESIDUOS RADIACTIVOS';
  if (x >= 18 && y >= 10 && y <= 17 && x <= 27) return 'SANTUARIO DE LA BRECHA';
  if (x >= 19) return 'FISURA VOLCÁNICA // ANOMALÍA';
  return 'CORREDOR DE CONTENCIÓN B-4';
}
