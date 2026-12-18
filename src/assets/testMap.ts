import {
  LevelMap,
  MapBarrelSpawn,
  MapEnemySpawn,
  MapPickupSpawn,
  TextureId
} from '../types';

/**
 * Builds the 32x32 "UAC PHOBOS ANOMALY - SECTOR B4" test map, populated with
 * all 6 weapons, ammo caches, medkits, armor vests, chain-reaction barrel clusters,
 * and 30 enemies across all 5 archetypes positioned for combat & infighting!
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

const TEST_MAP_PICKUPS: MapPickupSpawn[] = [
  // --- UAC Command Hub (Immediate Arsenal & Pickups around Spawn 6.5, 5.5) ---
  { x: 9.2, y: 5.5, kind: 'weapon_shotgun' },
  { x: 8.2, y: 4.3, kind: 'ammo_shells' },
  { x: 2.3, y: 2.2, kind: 'weapon_chaingun' },
  { x: 3.6, y: 2.2, kind: 'ammo_bullets' },
  { x: 10.6, y: 2.2, kind: 'weapon_plasma' },
  { x: 9.2, y: 2.2, kind: 'ammo_cells' },
  { x: 2.2, y: 4.8, kind: 'medkit_small' },
  { x: 2.2, y: 6.8, kind: 'armor_light' },
  { x: 5.4, y: 7.3, kind: 'ammo_bullets' },
  { x: 10.5, y: 7.3, kind: 'weapon_bfg' },
  { x: 9.2, y: 7.3, kind: 'ammo_cells' },

  // --- Toxic Processing Wing ---
  { x: 15.5, y: 1.7, kind: 'weapon_chaingun' },
  { x: 17.6, y: 2.4, kind: 'ammo_bullets' },
  { x: 13.7, y: 6.6, kind: 'medkit_small' },
  { x: 17.6, y: 7.2, kind: 'ammo_shells' },

  // --- Phobos Open-Air Courtyard ---
  { x: 7.5, y: 13.5, kind: 'weapon_plasma' },
  { x: 6.2, y: 13.5, kind: 'ammo_cells' },
  { x: 8.8, y: 13.5, kind: 'ammo_shells' },
  { x: 7.5, y: 20.4, kind: 'weapon_bfg' },
  { x: 9.4, y: 20.4, kind: 'ammo_cells' },
  { x: 11.8, y: 21.5, kind: 'armor_heavy' },
  { x: 2.4, y: 22.5, kind: 'medkit_large' },
  { x: 6.0, y: 11.5, kind: 'ammo_bullets' },
  { x: 12.5, y: 12.5, kind: 'medkit_small' },

  // --- Radioactive Waste Vault ---
  { x: 2.4, y: 27.6, kind: 'ammo_shells' },
  { x: 12.2, y: 27.6, kind: 'medkit_large' },
  { x: 7.5, y: 27.5, kind: 'ammo_cells' },

  // --- Central Containment Corridor ---
  { x: 15.8, y: 11.5, kind: 'ammo_bullets' },
  { x: 15.8, y: 25.5, kind: 'armor_light' },

  // --- Volcanic Breach & Infernal Hell Sanctum ---
  { x: 25.5, y: 2.5, kind: 'weapon_bfg' },
  { x: 23.5, y: 2.5, kind: 'ammo_cells' },
  { x: 27.5, y: 2.5, kind: 'ammo_cells' },
  { x: 25.5, y: 6.8, kind: 'armor_heavy' },
  { x: 23.5, y: 11.7, kind: 'medkit_large' },
  { x: 23.5, y: 15.6, kind: 'ammo_cells' },
  { x: 21.5, y: 27.2, kind: 'ammo_shells' },
  { x: 25.5, y: 27.2, kind: 'medkit_small' }
];

const TEST_MAP_BARRELS: MapBarrelSpawn[] = [
  // Command Hub pair near East Grate Window
  { x: 11.1, y: 3.6 },
  { x: 11.1, y: 6.4 },

  // Chain-reaction row behind the See-Through Steel Grate in Toxic Processing Canal
  { x: 13.9, y: 3.4 },
  { x: 13.9, y: 4.5 },
  { x: 13.9, y: 5.6 },
  { x: 17.2, y: 3.8 },
  { x: 17.2, y: 5.2 },

  // Phobos Open-Air Courtyard massive 7-barrel chain-reaction arc
  { x: 4.4, y: 18.4 },
  { x: 5.9, y: 18.3 },
  { x: 7.5, y: 18.2 },
  { x: 9.1, y: 18.3 },
  { x: 10.6, y: 18.5 },
  { x: 10.8, y: 20.0 },
  { x: 12.2, y: 23.2 },

  // Radioactive Waste Vault barrels flanking acid pit
  { x: 3.6, y: 28.2 },
  { x: 3.6, y: 29.3 },
  { x: 11.4, y: 28.2 },
  { x: 11.4, y: 29.3 },

  // Main Containment Corridor hazards
  { x: 15.6, y: 15.5 },
  { x: 16.4, y: 16.7 },

  // North Volcanic Cavern lava-bridge cluster
  { x: 22.2, y: 3.4 },
  { x: 25.5, y: 4.5 },
  { x: 28.4, y: 3.4 },
  { x: 28.4, y: 4.9 },

  // Hell Brick Sanctum ceremonial explosive cluster
  { x: 20.4, y: 13.4 },
  { x: 20.4, y: 14.9 },
  { x: 25.6, y: 13.4 },
  { x: 25.6, y: 14.9 },

  // South Volcanic Gorge row
  { x: 21.5, y: 18.6 },
  { x: 23.0, y: 18.6 },
  { x: 24.5, y: 18.6 },
  { x: 23.5, y: 25.5 }
];

const TEST_MAP_ENEMIES: MapEnemySpawn[] = [
  // 1. UAC Command Hub: Two Possessed Troopers guarding exits (facing away/angled initially so player isn't cheap-shot on frame 1!)
  { x: 7.5, y: 7.4, archetype: 'trooper', angle: Math.PI * 0.5 },
  { x: 10.6, y: 3.6, archetype: 'trooper', angle: Math.PI },

  // 2. Toxic Processing Wing (visible behind see-through steel grate G! Shoot barrels or bait Infighting between Troopers & Imps!)
  { x: 14.6, y: 2.5, archetype: 'trooper', angle: Math.PI },
  { x: 17.5, y: 3.1, archetype: 'imp', angle: Math.PI },
  { x: 14.7, y: 6.4, archetype: 'trooper', angle: Math.PI },
  { x: 17.5, y: 6.3, archetype: 'imp', angle: Math.PI },

  // 3. Upper Phobos Courtyard & Eastern Observation Bay
  { x: 5.8, y: 11.8, archetype: 'trooper', angle: -Math.PI * 0.5 },
  { x: 9.2, y: 12.2, archetype: 'imp', angle: -Math.PI * 0.5 },
  { x: 12.5, y: 13.5, archetype: 'demon', angle: Math.PI },

  // 4. Main Phobos Open-Air Courtyard Arena (All 5 Archetypes mixed for epic combat & Infighting!)
  { x: 4.2, y: 19.8, archetype: 'demon', angle: -Math.PI * 0.5 },
  { x: 10.8, y: 19.8, archetype: 'demon', angle: -Math.PI * 0.5 },
  { x: 5.2, y: 22.8, archetype: 'spectre', angle: -Math.PI * 0.5 },
  { x: 10.2, y: 22.6, archetype: 'spectre', angle: -Math.PI * 0.5 },
  { x: 2.5, y: 24.8, archetype: 'imp', angle: -Math.PI * 0.4 },
  { x: 12.2, y: 24.8, archetype: 'imp', angle: -Math.PI * 0.6 },
  { x: 7.5, y: 24.6, archetype: 'hellknight', angle: -Math.PI * 0.5 },

  // 5. Radioactive Waste Vault (South-West)
  { x: 3.2, y: 27.5, archetype: 'trooper', angle: 0 },
  { x: 11.8, y: 27.5, archetype: 'imp', angle: Math.PI },
  { x: 7.5, y: 27.4, archetype: 'demon', angle: -Math.PI * 0.5 },

  // 6. Central Containment Corridor
  { x: 15.8, y: 10.4, archetype: 'trooper', angle: Math.PI * 0.5 },
  { x: 16.2, y: 14.6, archetype: 'demon', angle: -Math.PI * 0.5 },
  { x: 15.8, y: 20.2, archetype: 'imp', angle: -Math.PI * 0.5 },

  // 7. North Volcanic Cavern (Open Sky Fissure)
  { x: 23.2, y: 2.8, archetype: 'imp', angle: Math.PI },
  { x: 27.8, y: 3.2, archetype: 'spectre', angle: Math.PI },
  { x: 25.5, y: 6.2, archetype: 'hellknight', angle: -Math.PI * 0.5 },

  // 8. Hell Brick Sanctum (Ceremonial Breach Chamber)
  { x: 21.2, y: 13.5, archetype: 'demon', angle: Math.PI },
  { x: 25.8, y: 12.5, archetype: 'imp', angle: Math.PI },
  { x: 24.2, y: 14.5, archetype: 'hellknight', angle: Math.PI },

  // 9. South Volcanic Gorge
  { x: 23.5, y: 20.2, archetype: 'spectre', angle: -Math.PI * 0.5 },
  { x: 23.5, y: 26.6, archetype: 'hellknight', angle: -Math.PI * 0.5 }
];

export function createPhobosTestMap(): LevelMap {
  const width = 32;
  const height = 32;
  const widthShift = 5;
  const size = width * height;

  const wallGrid = new Uint8Array(size);
  const floorGrid = new Uint8Array(size);
  const ceilGrid = new Uint8Array(size);
  const lightGrid = new Uint8Array(size);

  let spawnX = 6.5;
  let spawnY = 5.5;
  const spawnAngle = 0.0;

  for (let y = 0; y < height; y++) {
    const row = WALL_BLUEPRINT[y];
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? '#';
      const idx = (y << widthShift) + x;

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
          light = 29;
          break;
        case 'o':
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 30;
          break;
        case 'c':
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.NONE;
          light = 23;
          break;
        case 'h':
          floor = TextureId.FLOOR_STONE;
          ceil = TextureId.HELL_BRICK;
          light = 19;
          break;
        case '^':
          floor = TextureId.LAVA;
          ceil =
            x >= 18 && x <= 26 && y >= 11 && y <= 16
              ? TextureId.HELL_BRICK
              : TextureId.NONE;
          light = 31;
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
    spawnAngle,
    pickups: TEST_MAP_PICKUPS,
    barrels: TEST_MAP_BARRELS,
    enemies: TEST_MAP_ENEMIES
  };
}

export function getZoneNameAt(x: number, y: number): string {
  if (x < 13 && y < 9) return 'CENTRO DE MANDO UAC';
  if (x >= 13 && x < 19 && y < 9) return 'CANAL DE PROCESAMIENTO TÓXICO';
  if (x < 15 && y >= 9 && y < 26) return 'PATIO EXTERIOR DE FOBOS';
  if (x < 15 && y >= 26) return 'DEPÓSITO DE RESIDUOS RADIACTIVOS';
  if (x >= 18 && y >= 10 && y <= 17 && x <= 27) return 'SANTUARIO DE LA BRECHA';
  if (x >= 19) return 'FISURA VOLCÁNICA // ANOMALÍA';
  return 'CORREDOR DE CONTENCIÓN B-4';
}
