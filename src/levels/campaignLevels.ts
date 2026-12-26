import {
  ANCIENT_CATACOMB_ALTAR_LOG,
  LEVEL_NARRATIVES,
  MATEO_SECRET_LOCKER_LOG
} from '../story/campaignStory';
import { LevelMap, LightFxKind, TextureId } from '../types';
import { buildAndValidateLevel } from './levelBuilder';

/**
 * Builds all 4 handcrafted campaign levels of PHOBOS BREACH.
 * Every level is verified at boot time by the stateful BFS completability validator.
 */
export function createCampaignLevels(): LevelMap[] {
  return [
    buildLevel1Hangar(),
    buildLevel2PlasmaReactors(),
    buildLevel3BasaltCatacombs(),
    buildLevel4BreachThrone()
  ];
}

/**
 * NIVEL 1 — HANGAR DE CONTENCIÓN
 * Industrial UAC surface hangar, Martian landing pad (open skybox), Blue & Yellow Keycards, 2 Secrets.
 */
function buildLevel1Hangar(): LevelMap {
  const lore = LEVEL_NARRATIVES[0];
  return buildAndValidateLevel({
    name: `${lore.code} // ${lore.title}`,
    skyTheme: 'mars',
    secretWallTexture: TextureId.SECRET_TECH,
    defaultIndoorCeiling: TextureId.CEIL_TECH,
    //01234567890123456789012345678901
    rows: [
      '################################', // 0
      '#PP....#...#PP#ooooooo#PPPPPPPP#', // 1  (Secret 1 chamber at cols 8..10, rows 1..2)
      '#..S...#...#..#ooooooo#........#', // 2  (Spawn at 3.5, 2.5)
      '#......###s####ooo#ooo#..#..#..#', // 3  (Secret 1 's' at 10,3)
      '#..T...F......Gooo#oooF........#', // 4  (Terminal 1 at 3,4)
      '#......D......GoooooooD........#', // 5  (Hangar doors at 7,5 & 22,5)
      '#......F......GoooooooF........#', // 6
      '########..#...#ooooooo#..#..#..#', // 7
      '#PT....#......#ooooooo#........#', // 8  (Easter Egg 1: Mateo's Secret Locker Terminal 'T' at 2,8)
      '#.,~~,.#......#ooooooo#........#', // 9
      '#.,~~,.#......###FDF############', // 10
      '#.,~~,.#......#.......b........#', // 11
      '#......s......#..#.#..1........#', // 12 (Secret 2 's' at 7,12 from dark basement; '1' = Blue Door at 22,12)
      '########..##..#.......b........#', // 13
      '########......###FDF###..#..#..#', // 14
      '########......#.......#........#', // 15
      '#oooooooooooooG.......#........#', // 16
      '#oooooooooooooG.......#...##...#', // 17
      '#oo#ooooooo#ooF.......#...##...#', // 18
      '#oooooooooooooD.......#........#', // 19
      '#oooooooooooooF.......##########', // 20
      '#oo#ooooooo#oo#.......#PPPPPPPP#', // 21
      '#ooooooooooooo#.......#........#', // 22
      '###############.......#..#..#..#', // 23
      '###############.......y........#', // 24
      '###############.......2........#', // 25 ('2' = Yellow Keycard Door at 22,25 -> Transit Airlock!)
      '###############.......y..####..#', // 26
      '###############...T...#........#', // 27 (Terminal 2 at 18,27)
      '###############.......#...,,...#', // 28
      '###############.......#..,..,.X#', // 29 ('X' = Sector 1 Exit Switch at 30,29!)
      '################################', // 30
      '################################'  // 31
    ],
    terminals: [
      { x: 3, y: 4, log: lore.terminals[0] },
      { x: 18, y: 27, log: lore.terminals[1] },
      { x: 2, y: 8, log: MATEO_SECRET_LOCKER_LOG }
    ],
    zones: [
      { x0: 1, y0: 1, x1: 7, y1: 7, name: 'BAHÍA DE MANTENIMIENTO' },
      { x0: 8, y0: 1, x1: 14, y1: 19, name: 'HANGAR DE CARGA CENTRAL' },
      { x0: 15, y0: 1, x1: 22, y1: 9, name: 'PLATAFORMA EXTERIOR NORTE' },
      { x0: 23, y0: 1, x1: 30, y1: 10, name: 'TORRE DE RADAR ESTE' },
      { x0: 1, y0: 8, x1: 7, y1: 13, name: 'SECRETO // CASILLERO DE MATEO' },
      { x0: 1, y0: 16, x1: 14, y1: 23, name: 'PISTA DE ATERRIZAJE MARCIANA' },
      { x0: 23, y0: 11, x1: 30, y1: 20, name: 'ALA DE SEGURIDAD (AZUL)' },
      { x0: 23, y0: 21, x1: 30, y1: 30, name: 'ESCLUSA DE TRÁNSITO (AMARILLA)' }
    ],
    pickups: [
      // Start bay & Cargo Hangar: Shotgun introduction
      { x: 5.5, y: 2.5, kind: 'ammo_bullets' },
      { x: 11.5, y: 5.5, kind: 'weapon_shotgun' },
      { x: 11.5, y: 7.5, kind: 'ammo_shells' },
      { x: 9.5, y: 11.5, kind: 'medkit_small' },

      // Secret 1 (North Loose Panel -> cols 8..10, rows 1..2): Mega-Armor!
      { x: 9.5, y: 1.5, kind: 'armor_heavy' },
      { x: 8.5, y: 2.2, kind: 'ammo_shells' },

      // North Pad & East Radar Tower: BLUE KEYCARD!
      { x: 18.5, y: 5.5, kind: 'armor_light' },
      { x: 26.5, y: 2.5, kind: 'key_blue' },
      { x: 28.5, y: 5.5, kind: 'medkit_small' },
      { x: 26.5, y: 8.5, kind: 'ammo_shells' },

      // Secret 2 (West Acid Conduit -> cols 1..6, rows 8..12): Early Chaingun!
      { x: 4.5, y: 8.5, kind: 'weapon_chaingun' },
      { x: 5.5, y: 12.2, kind: 'ammo_bullets' },

      // South Hub & Martian Landing Pad
      { x: 18.5, y: 12.5, kind: 'ammo_bullets' },
      { x: 4.5, y: 19.5, kind: 'medkit_large' },
      { x: 8.5, y: 17.5, kind: 'ammo_shells' },
      { x: 18.5, y: 23.5, kind: 'medkit_small' },

      // Blue Security Wing (cols 23..30, rows 11..19): YELLOW KEYCARD!
      { x: 26.5, y: 15.5, kind: 'key_yellow' },
      { x: 29.2, y: 17.5, kind: 'medkit_small' },
      { x: 24.2, y: 17.5, kind: 'ammo_shells' },

      // Yellow Exit Wing (cols 23..30, rows 22..29)
      { x: 26.5, y: 22.5, kind: 'armor_light' },
      { x: 25.5, y: 28.5, kind: 'medkit_large' }
    ],
    barrels: [
      { x: 13.2, y: 4.5 },
      { x: 13.2, y: 6.5 },
      { x: 17.5, y: 3.5 },
      { x: 25.5, y: 5.5 },
      { x: 27.5, y: 5.5 },
      { x: 7.5, y: 18.5 },
      { x: 7.5, y: 20.5 },
      { x: 18.5, y: 17.5 },
      { x: 26.5, y: 13.5 },
      { x: 26.5, y: 24.5 }
    ],
    enemies: [
      { x: 12.5, y: 4.5, archetype: 'trooper', angle: Math.PI },
      { x: 12.5, y: 8.5, archetype: 'trooper', angle: -Math.PI * 0.5 },
      { x: 18.5, y: 2.5, archetype: 'trooper', angle: Math.PI * 0.5 },
      { x: 18.5, y: 7.5, archetype: 'imp', angle: Math.PI },
      { x: 24.5, y: 3.5, archetype: 'trooper', angle: Math.PI },
      { x: 29.5, y: 7.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 18.5, y: 16.5, archetype: 'trooper', angle: -Math.PI * 0.5 },
      { x: 10.5, y: 19.5, archetype: 'imp', angle: 0 },
      { x: 5.5, y: 17.5, archetype: 'demon', angle: 0 },
      { x: 5.5, y: 21.5, archetype: 'trooper', angle: 0 },
      { x: 18.5, y: 25.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 25.5, y: 12.5, archetype: 'trooper', angle: Math.PI },
      { x: 29.5, y: 14.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 26.5, y: 19.2, archetype: 'demon', angle: -Math.PI * 0.5 },
      { x: 24.5, y: 23.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 28.5, y: 27.5, archetype: 'demon', angle: -Math.PI * 0.5 },
      { x: 25.5, y: 27.5, archetype: 'trooper', angle: 0 }
    ],
    props: [
      // ROOM 1 MASSACRE (right in front of player spawn at 3.5, 2.5!):
      { x: 5.8, y: 4.8, kind: 'marine_flicker' },
      { x: 1.7, y: 5.8, kind: 'marine_slumped' },
      { x: 4.6, y: 5.6, kind: 'marine_gear' },
      // Central Cargo Hangar & Radar Tower carnage
      { x: 9.2, y: 6.4, kind: 'marine_gear' },
      { x: 12.4, y: 13.5, kind: 'marine_slumped' },
      { x: 9.2, y: 13.5, kind: 'blood_pool' },
      { x: 25.4, y: 2.4, kind: 'marine_flicker' },
      { x: 19.6, y: 11.6, kind: 'blood_pool' },
      // Security Wing & Final Airlock slaughter
      { x: 24.4, y: 15.5, kind: 'marine_slumped' },
      { x: 27.5, y: 22.4, kind: 'marine_flicker' },
      { x: 29.2, y: 28.6, kind: 'marine_gear' },
      // Mateo's secret locker gear stash inside the sunken basement conduit
      { x: 1.5, y: 11.5, kind: 'marine_gear' }
    ],
    wallOverrides: [
      { x: 7, y: 2, texture: TextureId.WALL_BLOOD_WARNING },
      { x: 4, y: 7, texture: TextureId.TECH_WALL_CLAWS },
      { x: 14, y: 8, texture: TextureId.WALL_BLOOD_WARNING },
      { x: 23, y: 15, texture: TextureId.TECH_WALL_CLAWS },
      { x: 27, y: 26, texture: TextureId.WALL_BLOOD_WARNING }
    ],
    alarmZones: [
      { x0: 5, y0: 4, x1: 9, y1: 6 },
      { x0: 24, y0: 27, x1: 30, y1: 29 }
    ],
    heightZones: [
      // Entry maintenance bay — slightly tall industrial frame
      { x0: 1, y0: 1, x1: 6, y1: 6, ceilHeight: 1.45, upperWall: TextureId.TECH_WALL },
      // Central Cargo Hangar — soaring industrial roof
      { x0: 8, y0: 4, x1: 13, y1: 10, ceilHeight: 2.15, upperWall: TextureId.TECH_WALL },
      // Elevated Control Catwalk overlooking the hangar & Martian landing pad
      {
        x0: 11,
        y0: 4,
        x1: 13,
        y1: 6,
        floorHeight: 0.72,
        ceilHeight: 2.15,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.TECH_WALL
      },
      // Dark, bloody maintenance basement under the cargo hangar
      {
        x0: 8,
        y0: 12,
        x1: 13,
        y1: 13,
        floorHeight: -0.6,
        ceilHeight: 0.8,
        light: 5,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES,
        upperWall: TextureId.TECH_WALL
      },
      // Secret 2: sunken toxic conduit basement linked to the maintenance cellar
      {
        x0: 1,
        y0: 8,
        x1: 7,
        y1: 12,
        floorHeight: -0.6,
        ceilHeight: 0.92,
        light: 5,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES,
        includeDoors: true
      },
      // Recessed toxic acid pool inside Secret 2 (climbable back out: 0.28 <= 0.35)
      {
        x0: 3,
        y0: 9,
        x1: 4,
        y1: 11,
        floorHeight: -0.88,
        ceilHeight: 0.92,
        light: 19,
        lowerWall: TextureId.TECH_PIPES
      },
      // Secret 1 loft
      { x0: 8, y0: 1, x1: 10, y1: 2, ceilHeight: 1.25 },
      // South central corridor
      { x0: 15, y0: 11, x1: 21, y1: 29, ceilHeight: 1.55, upperWall: TextureId.TECH_WALL },
      // East Radar Tower with elevated Blue Keycard control deck
      { x0: 23, y0: 1, x1: 30, y1: 9, ceilHeight: 1.75, upperWall: TextureId.TECH_WALL },
      {
        x0: 23,
        y0: 1,
        x1: 30,
        y1: 2,
        floorHeight: 0.45,
        ceilHeight: 1.75,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.TECH_WALL
      },
      // Blue Security Wing & subtle raised keycard dais
      { x0: 23, y0: 11, x1: 30, y1: 19, ceilHeight: 1.55, upperWall: TextureId.TECH_WALL },
      {
        x0: 25,
        y0: 15,
        x1: 28,
        y1: 16,
        floorHeight: 0.24,
        ceilHeight: 1.55,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.TECH_WALL
      },
      // Yellow Transit Airlock & raised exit switch dais
      { x0: 23, y0: 21, x1: 30, y1: 29, ceilHeight: 1.6, upperWall: TextureId.TECH_WALL },
      {
        x0: 26,
        y0: 28,
        x1: 29,
        y1: 29,
        floorHeight: 0.24,
        ceilHeight: 1.6,
        lowerWall: TextureId.TECH_WALL
      }
    ],
    stairs: [
      // Metallic stair ascending to the Hangar Control Catwalk
      {
        x0: 11,
        y0: 7,
        x1: 13,
        y1: 9,
        dir: 'north',
        startHeight: 0.0,
        endHeight: 0.72,
        ceilHeight: 2.15,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.TECH_WALL
      },
      // Descent into dark bloody maintenance basement
      {
        x0: 8,
        y0: 11,
        x1: 13,
        y1: 11,
        dir: 'south',
        startHeight: 0.0,
        endHeight: -0.6,
        ceilHeight: 1.05,
        light: 7,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Ascent out of maintenance basement toward Martian Landing Pad
      {
        x0: 8,
        y0: 14,
        x1: 13,
        y1: 14,
        dir: 'south',
        startHeight: -0.6,
        endHeight: 0.0,
        ceilHeight: 1.1,
        light: 8,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Three archway stairs rising to the East Radar Tower deck
      {
        x0: 24,
        y0: 3,
        x1: 24,
        y1: 3,
        dir: 'north',
        startHeight: 0.0,
        endHeight: 0.45,
        ceilHeight: 1.75,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.TECH_WALL
      },
      {
        x0: 26,
        y0: 3,
        x1: 27,
        y1: 3,
        dir: 'north',
        startHeight: 0.0,
        endHeight: 0.45,
        ceilHeight: 1.75,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.TECH_WALL
      },
      {
        x0: 29,
        y0: 3,
        x1: 29,
        y1: 3,
        dir: 'north',
        startHeight: 0.0,
        endHeight: 0.45,
        ceilHeight: 1.75,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.TECH_WALL
      }
    ]
  });
}

/**
 * NIVEL 2 — REACTORES DE PLASMA
 * Dark sterile plasma laboratories, narrow corridors, toxic radioactive acid trenches,
 * acquisition of Chaingun & Plasma Rifle, Blue & Red Keycards, 2 Secrets.
 */
function buildLevel2PlasmaReactors(): LevelMap {
  const lore = LEVEL_NARRATIVES[1];
  return buildAndValidateLevel({
    name: `${lore.code} // ${lore.title}`,
    skyTheme: 'mars',
    secretWallTexture: TextureId.SECRET_LAB,
    defaultIndoorCeiling: TextureId.CEIL_TECH,
    //01234567890123456789012345678901
    rows: [
      'LLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLL', // 0
      'L:::T::L:::::L~~~~L::::::L:::::L', // 1  (Terminal 1 at 4,1; Secret 1 at cols 26..30, rows 1..3)
      'L:S::::F:::::G~~~~G::::::s:::::L', // 2  (Spawn at 2.5, 2.5; Secret 1 's' at 25,2)
      'L::::::D:::::GGGGGG::::::L:::::L', // 3  (Transparent grate railing over deep acid canal)
      'L::::::F:::::,,,,,,::::::LLLLLLL', // 4  (Elevated grate bridge 1 crosses acid canal!)
      'LLLL:LLLLLL::,,,,,,::LLLLL:::::L', // 5
      'L:::::::::L::LGGGGL::L:::::::::L', // 6  (Grate safety rails over sunken coolant canal)
      'L::~~:::::F::L~~~~L::F:::~~~:::L', // 7
      'L::~~:::::D::LGGGGL::D:::~~~:::L', // 8  (West Specimen Lab = Blue Key; East Lab = armor/medkit)
      'L:::::::::F::,,,,,,::F:::::::::L', // 9  (Elevated grate bridge 2 crosses acid canal!)
      'L:::::::::L::LGGGGL::L:::::::::L', // 10 (Grate safety rail overlooking south coolant trench)
      'LLLLLLLLLLL::L~~~~L::LLLLLb1bLLL', // 11 ('1' = Blue Keycard Door at 27,11)
      'L:::::::::L::,,,,,,::::::L:::::L', // 12
      'L:::::::::s::LLLLLL::::::L:::::L', // 13 (Secret 2 's' at 10,13 -> Cryo Vault cols 1..9!)
      'LLLLLLLLLLL::::::L:::::::L::L::L', // 14
      'LoooooooooG::::::F:::::::F:::::L', // 15
      'LoooooooooG::::::D:::::::D:::::L', // 16 (Central Reactor Core at cols 18..24, rows 14..21)
      'LooLoooLooL::::::F:::::::F:::::L', // 17
      'LoooooooooL::LLLLL::~~~::L::L::L', // 18
      'LoooooooooF::T:::L::~~~::L:::::L', // 19 (Terminal 2 at 13,19 facing col 12!)
      'LoooooooooD::L:::L::~~~::LLLLLLL', // 20
      'LoooooooooF::L:::L:::::::L:::::L', // 21
      'LLLLLLLLLLL::LLLLLLLLr3rLL:::::L', // 22 ('3' = Red Keycard Door at 22,22)
      'L::::::::::::F:::::::::::F:::::L', // 23
      'L:::~~~~:::::D:::::::::::D:::::L', // 24
      'L:::~~~~:::::F:::::::::::F:::::L', // 25
      'L::::::::::::LLLLLLLLLLLLL:::::L', // 26
      'LLLLLLLLLLLLLL:::::::::::L:::::L', // 27
      'L::::::::::::::::::::::::F:,,::L', // 28
      'L::::::::::::::::::::::::D:,,:XL', // 29 ('X' = Exit Switch at 30,29!)
      'L::::::::::::::::::::::::F:::::L', // 30
      'LLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLL'  // 31
    ],
    terminals: [
      { x: 4, y: 1, log: lore.terminals[0] },
      { x: 13, y: 19, log: lore.terminals[1] }
    ],
    zones: [
      { x0: 1, y0: 1, x1: 7, y1: 5, name: 'RECEPCIÓN CRIOGÉNICA' },
      { x0: 8, y0: 1, x1: 24, y1: 12, name: 'PASARELAS DE REFRIGERACIÓN' },
      { x0: 1, y0: 6, x1: 10, y1: 11, name: 'LABORATORIO DE ESPECÍMENES' },
      { x0: 26, y0: 1, x1: 30, y1: 3, name: 'SECRETO // CÁMARA DE CÉLULAS' },
      { x0: 1, y0: 12, x1: 9, y1: 13, name: 'SECRETO // BÓVEDA MÉDICA' },
      { x0: 25, y0: 5, x1: 30, y1: 21, name: 'CONDUCTO DE CONTENCIÓN AZUL' },
      { x0: 17, y0: 14, x1: 25, y1: 21, name: 'NÚCLEO DEL REACTOR DE PLASMA' },
      { x0: 1, y0: 15, x1: 10, y1: 22, name: 'POZO DE VENTILACIÓN MARCIANO' },
      { x0: 14, y0: 23, x1: 30, y1: 30, name: 'ASCENSOR ABISAL (ROJA)' }
    ],
    pickups: [
      { x: 5.5, y: 3.5, kind: 'ammo_shells' },
      { x: 21.5, y: 2.5, kind: 'weapon_chaingun' },
      { x: 20.5, y: 2.5, kind: 'ammo_bullets' },
      { x: 28.5, y: 8.5, kind: 'medkit_small' },
      { x: 28.5, y: 6.5, kind: 'armor_light' },

      // Secret 1 (cols 26..30, rows 1..3)
      { x: 28.5, y: 2.5, kind: 'ammo_cells' },
      { x: 29.5, y: 2.5, kind: 'medkit_large' },

      // West Specimen Lab: BLUE KEYCARD
      { x: 2.5, y: 9.5, kind: 'key_blue' },
      { x: 6.5, y: 9.5, kind: 'ammo_bullets' },
      { x: 8.5, y: 6.8, kind: 'medkit_small' },

      // Secret 2 (cols 1..9, rows 12..13)
      { x: 2.5, y: 12.8, kind: 'armor_heavy' },
      { x: 6.5, y: 12.8, kind: 'ammo_shells' },

      // Blue Wing & Central Plasma Reactor Core: PLASMA RIFLE + RED KEYCARD
      { x: 28.5, y: 13.5, kind: 'ammo_bullets' },
      { x: 28.5, y: 19.5, kind: 'medkit_small' },
      { x: 21.0, y: 16.5, kind: 'weapon_plasma' },
      { x: 23.2, y: 16.5, kind: 'ammo_cells' },
      { x: 21.0, y: 21.3, kind: 'key_red' },

      // Martian Ventilation Courtyard & South Labs
      { x: 4.5, y: 18.5, kind: 'medkit_large' },
      { x: 4.5, y: 20.5, kind: 'ammo_cells' },
      { x: 2.5, y: 25.5, kind: 'ammo_shells' },
      { x: 8.5, y: 29.5, kind: 'ammo_bullets' },

      // Red Abyssal Elevator Wing
      { x: 20.5, y: 24.5, kind: 'ammo_cells' },
      { x: 28.5, y: 24.5, kind: 'medkit_large' }
    ],
    barrels: [
      { x: 11.5, y: 3.5 },
      { x: 11.5, y: 7.5 },
      { x: 7.5, y: 8.5 },
      { x: 23.5, y: 8.5 },
      { x: 28.5, y: 15.5 },
      { x: 19.2, y: 19.5 },
      { x: 23.8, y: 19.5 },
      { x: 7.5, y: 19.5 },
      { x: 9.5, y: 24.5 },
      { x: 20.5, y: 28.5 }
    ],
    enemies: [
      { x: 10.5, y: 2.5, archetype: 'trooper', angle: Math.PI },
      { x: 19.5, y: 3.5, archetype: 'trooper', angle: Math.PI },
      { x: 27.5, y: 7.5, archetype: 'imp', angle: Math.PI },
      { x: 29.5, y: 9.5, archetype: 'trooper', angle: -Math.PI * 0.5 },
      { x: 5.5, y: 6.8, archetype: 'imp', angle: 0 },
      { x: 4.5, y: 10.2, archetype: 'demon', angle: 0 },
      { x: 8.2, y: 10.2, archetype: 'trooper', angle: -Math.PI * 0.5 },
      { x: 27.5, y: 13.5, archetype: 'demon', angle: -Math.PI * 0.5 },
      { x: 29.5, y: 17.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 21.0, y: 19.5, archetype: 'spectre', angle: 0 },
      { x: 18.8, y: 15.5, archetype: 'imp', angle: 0 },
      { x: 23.5, y: 21.3, archetype: 'spectre', angle: -Math.PI * 0.5 },
      { x: 14.5, y: 16.5, archetype: 'trooper', angle: 0 },
      { x: 6.5, y: 16.5, archetype: 'spectre', angle: 0 },
      { x: 6.5, y: 21.2, archetype: 'imp', angle: 0 },
      { x: 8.5, y: 25.5, archetype: 'demon', angle: 0 },
      { x: 12.5, y: 29.5, archetype: 'trooper', angle: Math.PI },
      { x: 21.5, y: 24.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 28.5, y: 26.5, archetype: 'hellknight', angle: -Math.PI * 0.5 },
      { x: 27.5, y: 29.5, archetype: 'demon', angle: -Math.PI * 0.5 }
    ],
    props: [
      // Cryo Reception & Specimen Lab massacre
      { x: 5.4, y: 2.2, kind: 'marine_flicker' },
      { x: 2.2, y: 4.4, kind: 'marine_gear' },
      { x: 9.2, y: 2.5, kind: 'marine_slumped' },
      { x: 2.4, y: 6.6, kind: 'marine_flicker' },
      { x: 8.5, y: 9.5, kind: 'gib_pile' },
      // Plasma Reactor Core & Abyssal Elevator carnage
      { x: 18.4, y: 17.5, kind: 'marine_slumped' },
      { x: 23.6, y: 14.6, kind: 'marine_gear' },
      { x: 16.5, y: 24.5, kind: 'marine_flicker' },
      { x: 26.4, y: 28.5, kind: 'gib_pile' }
    ],
    wallOverrides: [
      { x: 7, y: 1, texture: TextureId.LAB_WALL_BLOOD },
      { x: 10, y: 6, texture: TextureId.LAB_WALL_CLAWS },
      { x: 17, y: 18, texture: TextureId.LAB_WALL_BLOOD },
      { x: 25, y: 27, texture: TextureId.LAB_WALL_CLAWS }
    ],
    alarmZones: [
      { x0: 18, y0: 14, x1: 24, y1: 21 },
      { x0: 26, y0: 28, x1: 30, y1: 30 }
    ],
    heightZones: [
      // Soaring cooling hall ceiling above the elevated grate catwalks
      { x0: 8, y0: 1, x1: 24, y1: 13, ceilHeight: 1.85, upperWall: TextureId.LAB_WALL },
      // Deep sunken coolant/acid canals framed behind industrial grate railings
      { x0: 14, y0: 1, x1: 17, y1: 2, floorHeight: -0.85, ceilHeight: 1.85, lowerWall: TextureId.TECH_PIPES },
      { x0: 14, y0: 7, x1: 17, y1: 7, floorHeight: -0.85, ceilHeight: 1.85, lowerWall: TextureId.TECH_PIPES },
      // Recessed climbable acid basins
      { x0: 14, y0: 11, x1: 17, y1: 11, floorHeight: -0.32, ceilHeight: 1.85, lowerWall: TextureId.TECH_PIPES },
      { x0: 3, y0: 7, x1: 4, y1: 8, floorHeight: -0.32, lowerWall: TextureId.TECH_PIPES },
      { x0: 25, y0: 7, x1: 27, y1: 8, floorHeight: -0.32, lowerWall: TextureId.TECH_PIPES },
      // Elevated grate bridges spanning over the glowing acid trenches
      {
        x0: 13,
        y0: 4,
        x1: 18,
        y1: 5,
        floorHeight: 0.48,
        ceilHeight: 1.85,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.GRATE_WALL
      },
      {
        x0: 13,
        y0: 9,
        x1: 18,
        y1: 9,
        floorHeight: 0.48,
        ceilHeight: 1.85,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.GRATE_WALL
      },
      // Secret 1: sunken plasma cell conduit vault
      {
        x0: 28,
        y0: 1,
        x1: 30,
        y1: 3,
        floorHeight: -0.6,
        ceilHeight: 0.95,
        light: 6,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Secret 2: low, oppressive sunken cryo-vault duct
      {
        x0: 1,
        y0: 12,
        x1: 7,
        y1: 13,
        floorHeight: -0.65,
        ceilHeight: 0.78,
        light: 5,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Blue Containment Conduit & high Plasma Reactor Core
      { x0: 25, y0: 5, x1: 30, y1: 21, ceilHeight: 1.45, upperWall: TextureId.LAB_WALL },
      { x0: 18, y0: 14, x1: 24, y1: 21, ceilHeight: 2.15, upperWall: TextureId.LAB_WALL },
      {
        x0: 20,
        y0: 18,
        x1: 22,
        y1: 20,
        floorHeight: -0.32,
        ceilHeight: 2.15,
        lowerWall: TextureId.TECH_PIPES
      },
      // Flickering technical sub-basement beneath the coolant wing
      {
        x0: 1,
        y0: 23,
        x1: 10,
        y1: 26,
        floorHeight: -0.6,
        ceilHeight: 1.02,
        light: 5,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      {
        x0: 11,
        y0: 24,
        x1: 11,
        y1: 26,
        floorHeight: -0.6,
        ceilHeight: 1.02,
        light: 5,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      {
        x0: 12,
        y0: 25,
        x1: 12,
        y1: 26,
        floorHeight: -0.6,
        ceilHeight: 1.02,
        light: 5,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Recessed acid vat inside the technical sub-basement (0.30 climbable)
      {
        x0: 4,
        y0: 24,
        x1: 7,
        y1: 25,
        floorHeight: -0.9,
        ceilHeight: 1.02,
        light: 18,
        lowerWall: TextureId.TECH_PIPES
      },
      // Sunken lower ambush corridor leading to the exit chamber
      {
        x0: 1,
        y0: 28,
        x1: 12,
        y1: 30,
        floorHeight: -0.32,
        ceilHeight: 1.15,
        light: 6,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Red Abyssal Elevator Wing & raised exit grate platform
      { x0: 14, y0: 23, x1: 24, y1: 25, ceilHeight: 1.75, upperWall: TextureId.LAB_WALL },
      { x0: 26, y0: 28, x1: 30, y1: 30, ceilHeight: 1.55, upperWall: TextureId.LAB_WALL },
      {
        x0: 27,
        y0: 28,
        x1: 28,
        y1: 29,
        floorHeight: 0.22,
        ceilHeight: 1.55,
        lowerWall: TextureId.GRATE_WALL
      }
    ],
    stairs: [
      // Bridge 1 west & east ramps
      {
        x0: 11,
        y0: 4,
        x1: 12,
        y1: 5,
        dir: 'east',
        startHeight: 0.0,
        endHeight: 0.48,
        ceilHeight: 1.85,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.GRATE_WALL
      },
      {
        x0: 19,
        y0: 4,
        x1: 20,
        y1: 5,
        dir: 'east',
        startHeight: 0.48,
        endHeight: 0.0,
        ceilHeight: 1.85,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.GRATE_WALL
      },
      // Bridge 2 west & east ramps
      {
        x0: 11,
        y0: 9,
        x1: 12,
        y1: 9,
        dir: 'east',
        startHeight: 0.0,
        endHeight: 0.48,
        ceilHeight: 1.85,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.GRATE_WALL
      },
      {
        x0: 19,
        y0: 9,
        x1: 20,
        y1: 9,
        dir: 'east',
        startHeight: 0.48,
        endHeight: 0.0,
        ceilHeight: 1.85,
        floorTexture: TextureId.FLOOR_GRATE,
        lowerWall: TextureId.GRATE_WALL
      },
      // Secret 1 descending duct stairs
      {
        x0: 26,
        y0: 1,
        x1: 27,
        y1: 3,
        dir: 'east',
        startHeight: 0.0,
        endHeight: -0.6,
        ceilHeight: 0.95,
        light: 7,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Secret 2 descending duct stairs
      {
        x0: 8,
        y0: 12,
        x1: 9,
        y1: 13,
        dir: 'west',
        startHeight: 0.0,
        endHeight: -0.65,
        ceilHeight: 0.78,
        light: 6,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Stairs descending into the flickering technical sub-basement
      {
        x0: 11,
        y0: 22,
        x1: 12,
        y1: 23,
        dir: 'south',
        startHeight: 0.0,
        endHeight: -0.6,
        ceilHeight: 1.15,
        light: 7,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      },
      // Step rising from the technical sub-basement into the Red Wing doorway
      {
        x0: 12,
        y0: 24,
        x1: 12,
        y1: 24,
        dir: 'east',
        startHeight: -0.6,
        endHeight: 0.0,
        ceilHeight: 1.1,
        light: 8,
        lightFx: LightFxKind.FLICKER,
        lowerWall: TextureId.TECH_PIPES
      }
    ]
  });
}

/**
 * NIVEL 3 — CATACUMBAS DE BASALTO
 * Volcanic rock & Hell brick architecture under crimson breach sky, molten lava rivers,
 * ambushes, Yellow & Red Keycards, and hidden BFG-X discovery (2 Secrets).
 */
function buildLevel3BasaltCatacombs(): LevelMap {
  const lore = LEVEL_NARRATIVES[2];
  return buildAndValidateLevel({
    name: `${lore.code} // ${lore.title}`,
    skyTheme: 'hell',
    secretWallTexture: TextureId.SECRET_ROCK,
    defaultIndoorCeiling: TextureId.HELL_BRICK,
    //01234567890123456789012345678901
    rows: [
      '################################', // 0
      '#..T..#VVVVVVVVVVVVVVVV#VVVVVVV#', // 1  (Terminal 1 at 3,1; Secret 1 BFG-X Shrine cols 24..30, rows 2..3)
      '#.S...Fccccccccccccccccsccccccc#', // 2  (Spawn at 2.5, 2.5; Secret 1 's' at 23,2)
      '#.....Dccc^^^cccc^^^cccVccccccc#', // 3
      '#.....Fccc^^^cccc^^^cccVVVVVVVV#', // 4
      '#######ccccccccccccccccVhhhhhhh#', // 5
      '#VVVVVVccccccVVVVccccccFhhhhhhh#', // 6
      '#VcccccccccccV..VccccccDhhB.Bhh#', // 7  (East Basalt Bastion = Yellow Keycard)
      '#Vccc^^^^ccccV..VccccccFhhhhhhh#', // 8
      '#Vccc^^^^ccccccccccccccVhhhhhhh#', // 9
      '#VcccccccccccVVVVy2yVVVVhhhhhhh#', // 10 ('2' = Yellow Keycard Door at 18,10)
      '#VVVVVVVVVVVVVhhhhhhhhhhhhhhhhh#', // 11
      '#hhhhhhhhhhhhBhhhhhhhhhBhhhhhhh#', // 12
      '#hhhhhhhhhhhhBhh..T..hhBhhhhhhh#', // 13 (Terminal 2 at 18,13)
      '#hhhhhhhhhhhhBhh.....hhBhh^^^hh#', // 14
      '#hhBhhhhhhBhhD.........Dhh^^^hh#', // 15
      '#hhhhhhhhhhhhBhh.....hhBhhhhhhh#', // 16
      '#hhhhhhhhhhhhBBBB...BBBBhhhhhhh#', // 17
      '#OWOWOWVhhhhhhhhh...hhhhhhhhVVV#', // 18 (Easter Egg 2: Hidden Runic Obsidian Altar cols 1..6)
      '#ThhhhhVhhhhhhhhh...hhhhhhhhV.V#', // 19 (Runic Codex Terminal 'T' at 1,19 + retro helmet dais at 2,19)
      '#Whhhhhshhhhhhhhh...hhhhhhhhV.V#', // 20 (Secret 2 's' at 7,20 -> Runic Altar Chamber cols 2..6!)
      '#OWOWOWVhhhhBBBBBr3rBBBBBhhhVVV#', // 21 ('3' = Red Keycard Door at 18,21)
      '#VccccccccccBhhhhhhhhhhhBcccccV#', // 22
      '#Vccc^^^^cccBhhhBhhhBhhhBcccccV#', // 23
      '#Vccc^^^^cccFhhhhhhhhhhhFcc^ccV#', // 24
      '#VccccccccccDhhhhhhhhhhhDcc^ccV#', // 25
      '#VccccccccccFhhhhhhhhhhhFcccccV#', // 26
      '#VccccccccccBhhhBhhhBhhhBcccccV#', // 27
      '#VccccccccccBhhhh,,,hhhhBcccccV#', // 28
      '#VVVVVVVVVVVVhhhh,X,hhhhVVVVVVV#', // 29 ('X' = Exit Switch at 18,29!)
      '################################', // 30
      '################################'  // 31
    ],
    terminals: [
      { x: 3, y: 1, log: lore.terminals[0] },
      { x: 18, y: 13, log: lore.terminals[1] },
      { x: 1, y: 19, log: ANCIENT_CATACOMB_ALTAR_LOG }
    ],
    zones: [
      { x0: 1, y0: 1, x1: 6, y1: 5, name: 'PUESTO MINERO COLAPSADO' },
      { x0: 7, y0: 1, x1: 22, y1: 10, name: 'GARGANTA DE MAGMA' },
      { x0: 24, y0: 2, x1: 30, y1: 3, name: 'SECRETO // RELICARIO BFG-X' },
      { x0: 24, y0: 5, x1: 30, y1: 10, name: 'BASTIÓN DE BASALTO ESTE' },
      { x0: 1, y0: 11, x1: 30, y1: 20, name: 'CATACUMBAS DE SANGRE (AMARILLA)' },
      { x0: 1, y0: 18, x1: 6, y1: 21, name: 'SECRETO // ALTAR DEL CAMINANTE' },
      { x0: 1, y0: 22, x1: 12, y1: 29, name: 'CALDERA VOLCÁNICA OESTE' },
      { x0: 13, y0: 22, x1: 24, y1: 29, name: 'UMBRAL DEL TRONO (ROJA)' }
    ],
    pickups: [
      { x: 4.5, y: 3.5, kind: 'ammo_shells' },
      { x: 4.5, y: 4.5, kind: 'armor_light' },
      { x: 13.5, y: 2.5, kind: 'ammo_cells' },
      { x: 10.5, y: 7.5, kind: 'medkit_small' },

      // Secret 1 (cols 24..30, rows 2..3): THE BFG-X 9000!
      { x: 27.5, y: 2.5, kind: 'weapon_bfg' },
      { x: 25.5, y: 2.5, kind: 'ammo_cells' },
      { x: 29.5, y: 2.5, kind: 'ammo_cells' },

      // East Basalt Bastion: YELLOW KEYCARD
      { x: 29.5, y: 7.5, kind: 'key_yellow' },
      { x: 26.5, y: 5.8, kind: 'medkit_large' },
      { x: 26.5, y: 9.2, kind: 'ammo_bullets' },

      // Blood Catacombs + RED KEYCARD
      { x: 18.5, y: 15.5, kind: 'weapon_plasma' },
      { x: 16.5, y: 15.5, kind: 'ammo_cells' },
      { x: 20.5, y: 15.5, kind: 'ammo_shells' },
      { x: 6.5, y: 15.5, kind: 'medkit_small' },
      { x: 27.5, y: 18.5, kind: 'medkit_large' },
      { x: 28.5, y: 12.5, kind: 'key_red' },

      // Secret 2 (cols 2..6, rows 19..20)
      { x: 3.5, y: 19.8, kind: 'armor_heavy' },
      { x: 5.2, y: 19.8, kind: 'ammo_cells' },

      // Red Threshold & West Caldera
      { x: 5.5, y: 26.5, kind: 'ammo_cells' },
      { x: 9.5, y: 22.8, kind: 'medkit_large' },
      { x: 15.5, y: 23.5, kind: 'ammo_shells' },
      { x: 21.5, y: 23.5, kind: 'ammo_bullets' },
      { x: 27.5, y: 27.5, kind: 'medkit_small' }
    ],
    barrels: [
      { x: 9.5, y: 5.5 },
      { x: 16.5, y: 5.5 },
      { x: 25.5, y: 7.5 },
      { x: 9.5, y: 14.5 },
      { x: 9.5, y: 16.5 },
      { x: 25.5, y: 15.5 },
      { x: 15.5, y: 19.5 },
      { x: 21.5, y: 19.5 },
      { x: 10.5, y: 25.5 },
      { x: 18.5, y: 25.5 }
    ],
    enemies: [
      { x: 11.5, y: 2.5, archetype: 'imp', angle: Math.PI },
      { x: 15.5, y: 5.5, archetype: 'demon', angle: Math.PI },
      { x: 20.5, y: 2.5, archetype: 'spectre', angle: Math.PI },
      { x: 10.5, y: 9.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 27.5, y: 7.5, archetype: 'hellknight', angle: Math.PI },
      { x: 29.2, y: 5.8, archetype: 'imp', angle: Math.PI },
      { x: 29.2, y: 9.2, archetype: 'imp', angle: Math.PI },
      { x: 18.5, y: 11.8, archetype: 'demon', angle: -Math.PI * 0.5 },
      { x: 10.5, y: 13.5, archetype: 'imp', angle: 0 },
      { x: 4.5, y: 13.5, archetype: 'spectre', angle: 0 },
      { x: 4.5, y: 17.2, archetype: 'demon', angle: -Math.PI * 0.5 },
      { x: 26.5, y: 12.5, archetype: 'hellknight', angle: Math.PI },
      { x: 28.5, y: 16.5, archetype: 'spectre', angle: -Math.PI * 0.5 },
      { x: 18.5, y: 19.5, archetype: 'demon', angle: -Math.PI * 0.5 },
      { x: 16.5, y: 24.5, archetype: 'hellknight', angle: -Math.PI * 0.5 },
      { x: 20.5, y: 24.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 8.5, y: 25.5, archetype: 'spectre', angle: 0 },
      { x: 27.5, y: 22.8, archetype: 'imp', angle: Math.PI },
      { x: 18.5, y: 27.5, archetype: 'demon', angle: -Math.PI * 0.5 }
    ],
    props: [
      // Collapsed Mining Outpost Omega Squad remains
      { x: 4.8, y: 2.2, kind: 'marine_slumped' },
      { x: 2.4, y: 4.3, kind: 'marine_flicker' },
      { x: 8.6, y: 2.4, kind: 'marine_gear' },
      // Basalt Bastion & Blood Catacombs
      { x: 27.4, y: 8.6, kind: 'marine_flicker' },
      { x: 15.6, y: 13.6, kind: 'marine_slumped' },
      { x: 21.4, y: 13.6, kind: 'gib_pile' },
      { x: 14.5, y: 27.5, kind: 'marine_flicker' },
      { x: 22.5, y: 27.5, kind: 'marine_gear' },
      // Ancient Walker's retro combat helmet & gear resting on the raised obsidian altar dais
      { x: 2.45, y: 19.5, kind: 'marine_gear' }
    ],
    wallOverrides: [
      { x: 6, y: 1, texture: TextureId.WALL_BLOOD_WARNING },
      { x: 5, y: 5, texture: TextureId.TECH_WALL_CLAWS }
    ],
    alarmZones: [
      { x0: 1, y0: 1, x1: 5, y1: 4 }
    ],
    heightZones: [
      // Elevated collapsed mining outpost overlooking the magma gorge
      { x0: 1, y0: 1, x1: 5, y1: 4, floorHeight: 0.35, ceilHeight: 1.45, lowerWall: TextureId.VOLCANIC_ROCK },
      // Recessed magma rivers in the gorge (climbable back out)
      { x0: 10, y0: 3, x1: 12, y1: 4, floorHeight: -0.34, lowerWall: TextureId.VOLCANIC_ROCK },
      { x0: 17, y0: 3, x1: 19, y1: 4, floorHeight: -0.34, lowerWall: TextureId.VOLCANIC_ROCK },
      { x0: 5, y0: 8, x1: 8, y1: 9, floorHeight: -0.34, lowerWall: TextureId.VOLCANIC_ROCK },
      // Elevated East Basalt Bastion (Yellow Keycard fortress) — door at 23,7 stays level at 0.0
      {
        x0: 24,
        y0: 5,
        x1: 30,
        y1: 10,
        floorHeight: 0.6,
        ceilHeight: 1.75,
        lowerWall: TextureId.VOLCANIC_ROCK,
        upperWall: TextureId.HELL_BRICK
      },
      // Secret 1: deep sunken obsidian/basalt relic chamber housing the BFG-X!
      {
        x0: 27,
        y0: 2,
        x1: 30,
        y1: 3,
        floorHeight: -0.96,
        ceilHeight: 1.05,
        light: 7,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN,
        upperWall: TextureId.VOLCANIC_ROCK
      },
      // Elevated West & East ambush balconies flanking the deep central Blood Catacombs
      {
        x0: 1,
        y0: 12,
        x1: 12,
        y1: 20,
        floorHeight: -0.2,
        ceilHeight: 1.65,
        lowerWall: TextureId.HELL_BRICK,
        upperWall: TextureId.HELL_BRICK
      },
      {
        x0: 7,
        y0: 20,
        x1: 7,
        y1: 20,
        floorHeight: -0.2,
        lowerWall: TextureId.HELL_BRICK,
        includeDoors: true
      },
      {
        x0: 13,
        y0: 15,
        x1: 13,
        y1: 15,
        floorHeight: -0.2,
        lowerWall: TextureId.HELL_BRICK,
        includeDoors: true
      },
      {
        x0: 13,
        y0: 18,
        x1: 16,
        y1: 20,
        floorHeight: -0.2,
        ceilHeight: 1.65,
        lowerWall: TextureId.HELL_BRICK
      },
      {
        x0: 24,
        y0: 11,
        x1: 30,
        y1: 20,
        floorHeight: -0.2,
        ceilHeight: 1.65,
        lowerWall: TextureId.HELL_BRICK,
        upperWall: TextureId.HELL_BRICK
      },
      {
        x0: 23,
        y0: 15,
        x1: 23,
        y1: 15,
        floorHeight: -0.2,
        lowerWall: TextureId.HELL_BRICK,
        includeDoors: true
      },
      {
        x0: 20,
        y0: 18,
        x1: 23,
        y1: 20,
        floorHeight: -0.2,
        ceilHeight: 1.65,
        lowerWall: TextureId.HELL_BRICK
      },
      // East Balcony sunken magma basin
      {
        x0: 26,
        y0: 14,
        x1: 28,
        y1: 15,
        floorHeight: -0.5,
        ceilHeight: 1.65,
        lowerWall: TextureId.HELL_BRICK
      },
      // Deep central Blood Catacomb crypt pit
      {
        x0: 14,
        y0: 13,
        x1: 22,
        y1: 16,
        floorHeight: -0.84,
        ceilHeight: 1.95,
        light: 8,
        lowerWall: TextureId.HELL_BRICK,
        upperWall: TextureId.HELL_BRICK
      },
      // Secret 2: sunken obsidian & runic altar chamber (Easter Egg 2)
      {
        x0: 1,
        y0: 19,
        x1: 5,
        y1: 20,
        floorHeight: -0.7,
        ceilHeight: 1.05,
        light: 9,
        ceilTexture: TextureId.OBSIDIAN,
        lowerWall: TextureId.OBSIDIAN,
        upperWall: TextureId.OBSIDIAN
      },
      // Raised obsidian ritual pedestal holding the retro helmet before the rune codex
      {
        x0: 1,
        y0: 19,
        x1: 2,
        y1: 19,
        floorHeight: -0.46,
        ceilHeight: 1.05,
        light: 16,
        ceilTexture: TextureId.OBSIDIAN,
        lowerWall: TextureId.OBSIDIAN
      },
      // South Red Threshold high ceiling & Exit Altar dais
      { x0: 13, y0: 22, x1: 23, y1: 29, ceilHeight: 1.85, upperWall: TextureId.HELL_BRICK },
      {
        x0: 17,
        y0: 28,
        x1: 19,
        y1: 29,
        floorHeight: 0.24,
        ceilHeight: 1.85,
        lowerWall: TextureId.HELL_BRICK
      },
      // Sunken West Volcanic Caldera & recessed lava pool
      {
        x0: 1,
        y0: 22,
        x1: 11,
        y1: 29,
        floorHeight: -0.3,
        lowerWall: TextureId.VOLCANIC_ROCK
      },
      {
        x0: 5,
        y0: 23,
        x1: 8,
        y1: 24,
        floorHeight: -0.6,
        lowerWall: TextureId.VOLCANIC_ROCK
      },
      // Elevated East volcanic ambush overlook & recessed lava pool
      {
        x0: 25,
        y0: 22,
        x1: 30,
        y1: 29,
        floorHeight: 0.3,
        ceilHeight: 1.65,
        lowerWall: TextureId.VOLCANIC_ROCK
      },
      {
        x0: 27,
        y0: 24,
        x1: 27,
        y1: 25,
        floorHeight: 0.0,
        lowerWall: TextureId.VOLCANIC_ROCK
      }
    ],
    stairs: [
      // Stone stairs ascending inside the East Basalt Bastion gateway
      {
        x0: 24,
        y0: 7,
        x1: 25,
        y1: 7,
        dir: 'east',
        startHeight: 0.0,
        endHeight: 0.6,
        ceilHeight: 1.75,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.VOLCANIC_ROCK
      },
      // Secret 1: rough basalt stairs descending deep to the BFG-X shrine
      {
        x0: 24,
        y0: 2,
        x1: 26,
        y1: 3,
        dir: 'east',
        startHeight: 0.0,
        endHeight: -0.96,
        ceilHeight: 1.05,
        light: 8,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.VOLCANIC_ROCK
      },
      // Grand stone stairs plunging south from the Yellow Door into the deep Blood Catacombs
      {
        x0: 14,
        y0: 11,
        x1: 22,
        y1: 12,
        dir: 'south',
        startHeight: 0.0,
        endHeight: -0.84,
        ceilHeight: 1.85,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.HELL_BRICK
      },
      // Lateral crypt stairs connecting the pit floor to West & East elevated balconies
      {
        x0: 14,
        y0: 15,
        x1: 14,
        y1: 15,
        dir: 'west',
        startHeight: -0.84,
        endHeight: -0.2,
        ceilHeight: 1.95,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.HELL_BRICK
      },
      {
        x0: 22,
        y0: 15,
        x1: 22,
        y1: 15,
        dir: 'east',
        startHeight: -0.84,
        endHeight: -0.2,
        ceilHeight: 1.95,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.HELL_BRICK
      },
      // Stone stairs climbing out of the deep crypt pit toward the Red Door
      {
        x0: 17,
        y0: 17,
        x1: 19,
        y1: 18,
        dir: 'south',
        startHeight: -0.84,
        endHeight: 0.0,
        ceilHeight: 1.65,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.HELL_BRICK
      },
      // Secret 2 stone step descending into the Runic Obsidian Altar
      {
        x0: 6,
        y0: 19,
        x1: 6,
        y1: 20,
        dir: 'west',
        startHeight: -0.2,
        endHeight: -0.7,
        ceilHeight: 1.05,
        light: 7,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      }
    ]
  });
}

/**
 * NIVEL 4 — EL TRONO DE LA BRECHA
 * Monumental Final Boss Cathedral of Obsidian & Swirling Dimensional Portals!
 */
function buildLevel4BreachThrone(): LevelMap {
  const lore = LEVEL_NARRATIVES[3];
  return buildAndValidateLevel({
    name: `${lore.code} // ${lore.title}`,
    skyTheme: 'hell',
    secretWallTexture: TextureId.SECRET_OBSIDIAN,
    defaultIndoorCeiling: TextureId.OBSIDIAN,
    isBossArena: true,
    //01234567890123456789012345678901
    rows: [
      'OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO', // 0
      'OWWWOOOOOOOhhhhThhhhOOOOOOOOWWWO', // 1  (Terminal Final at 15,1)
      'OWccccccOOOhhhhShhhhOhhhOcccWWWO', // 2  (Spawn at 15.5, 2.5; Secret Reserve cols 21..23)
      'OWcc^^ccOOOhhhhhhhhhOhhhOcc^WWWO', // 3
      'OOccccccOOOhhhhhhhhhshhhOcccccOO', // 4  (Secret 's' at 20,4 -> cols 21..23, rows 2..4!)
      'OOOOOOOOOOOOOOOFDFOOOOOOOOOOOOOO', // 5  (Grand Blast Door 'D' at 16,5)
      'OWccccccccccccccccccccccccccccWO', // 6
      'OWccccccccccccccccccccccccccccWO', // 7
      'OOcc^^cccccccccccccccccccc^^ccOO', // 8
      'OOcc^^ccOOOccccccccccOOOcc^^ccOO', // 9  (NW & NE Obsidian Cover Pillars)
      'OOccccccOWOccccccccccOWOccccccOO', // 10
      'OWccccccOOOccccccccccOOOccccccWO', // 11
      'OWccccccccccccccccccccccccccccWO', // 12
      'OOccccccccccccccccccccccccccccOO', // 13
      'OOhhhccccccccccccccccccccccchhhO', // 14 (West & East Supply Shrines)
      'OOhhhccccccccccccccccccccccchhhO', // 15
      'OOhhhccccccccccccccccccccccchhhO', // 16
      'OOccccccccccccccccccccccccccccOO', // 17
      'OWccccccccccccccccccccccccccccWO', // 18
      'OWccccccOOOccccccccccOOOccccccWO', // 19 (SW & SE Obsidian Cover Pillars)
      'OOccccccOWOccccccccccOWOccccccOO', // 20
      'OOcc^^ccOOOccccccccccOOOcc^^ccOO', // 21
      'OOcc^^cccccccccccccccccccc^^ccOO', // 22
      'OWccccccccccccccccccccccccccccWO', // 23
      'OWccccccccccccccccccccccccccccWO', // 24
      'OOccccccOOOWWWWWWWWWWOOOccccccOO', // 25 (Dimensional Portal Throne Backdrop)
      'OOccccccOhhhhhhhhhhhhhhOccccccOO', // 26
      'OWcc^^ccOhhhhhhhhhhhhhhOcc^^ccWO', // 27
      'OWccccccOhhhhhWWWWWhhhhOccccccWO', // 28
      'OWWWOOOOOhhhhhhhhhhhhhhOOOOOWWWO', // 29
      'OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO', // 30
      'OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO'  // 31
    ],
    terminals: [{ x: 15, y: 1, log: lore.terminals[0] }],
    zones: [
      { x0: 10, y0: 1, x1: 20, y1: 5, name: 'ANTECÁMARA DEL PROTOCOLO CERO' },
      { x0: 21, y0: 2, x1: 24, y1: 4, name: 'SECRETO // RESERVA OMEGA' },
      { x0: 1, y0: 6, x1: 30, y1: 24, name: 'CATEDRAL DE LA BRECHA // ARENA' },
      { x0: 8, y0: 25, x1: 23, y1: 29, name: 'ALTAR DE OVERLORD MALAKOR' }
    ],
    pickups: [
      { x: 12.5, y: 2.5, kind: 'weapon_shotgun' },
      { x: 12.5, y: 3.8, kind: 'weapon_chaingun' },
      { x: 18.5, y: 2.5, kind: 'weapon_plasma' },
      { x: 18.5, y: 3.8, kind: 'weapon_bfg' },
      { x: 14.0, y: 4.2, kind: 'armor_light' },
      { x: 17.5, y: 4.2, kind: 'ammo_cells' },

      // Secret Reserve (cols 21..23, rows 2..4)
      { x: 22.2, y: 2.5, kind: 'armor_heavy' },
      { x: 22.2, y: 3.8, kind: 'ammo_cells' },

      // Arena Shrines
      { x: 3.2, y: 15.5, kind: 'medkit_large' },
      { x: 3.2, y: 14.2, kind: 'ammo_cells' },
      { x: 3.2, y: 16.8, kind: 'ammo_shells' },

      { x: 28.8, y: 15.5, kind: 'medkit_large' },
      { x: 28.8, y: 14.2, kind: 'ammo_cells' },
      { x: 28.8, y: 16.8, kind: 'ammo_bullets' },

      { x: 6.5, y: 7.2, kind: 'ammo_bullets' },
      { x: 25.5, y: 7.2, kind: 'ammo_shells' },
      { x: 6.5, y: 23.5, kind: 'medkit_small' },
      { x: 25.5, y: 23.5, kind: 'medkit_small' },
      { x: 15.5, y: 23.5, kind: 'ammo_cells' },
      { x: 15.5, y: 15.5, kind: 'ammo_cells' }
    ],
    barrels: [
      { x: 11.8, y: 10.5 },
      { x: 20.2, y: 10.5 },
      { x: 11.8, y: 20.5 },
      { x: 20.2, y: 20.5 },
      { x: 15.5, y: 12.5 },
      { x: 8.5, y: 15.5 },
      { x: 23.5, y: 15.5 }
    ],
    enemies: [
      { x: 7.5, y: 15.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 24.5, y: 15.5, archetype: 'imp', angle: -Math.PI * 0.5 },
      { x: 16.0, y: 18.5, archetype: 'overlord', angle: -Math.PI * 0.5 }
    ],
    props: [
      // Fallen Protocol Zero Vanguard before Malakor's Blast Door & inside the Cathedral
      { x: 13.6, y: 2.4, kind: 'marine_slumped' },
      { x: 17.6, y: 2.4, kind: 'marine_flicker' },
      { x: 15.8, y: 4.4, kind: 'marine_gear' },
      { x: 13.5, y: 8.5, kind: 'gib_pile' },
      { x: 18.5, y: 8.5, kind: 'marine_flicker' },
      { x: 10.5, y: 15.5, kind: 'gib_pile' },
      { x: 21.5, y: 15.5, kind: 'gib_pile' }
    ],
    alarmZones: [
      { x0: 11, y0: 1, x1: 19, y1: 4 }
    ],
    heightZones: [
      // Pre-arena Protocol Zero antechamber — tall obsidian vault
      { x0: 11, y0: 1, x1: 19, y1: 4, ceilHeight: 1.75, upperWall: TextureId.OBSIDIAN },
      // Secret Reserve: sunken obsidian supply chamber
      {
        x0: 21,
        y0: 2,
        x1: 23,
        y1: 3,
        floorHeight: -0.44,
        ceilHeight: 1.15,
        light: 8,
        lowerWall: TextureId.OBSIDIAN
      },
      // Towering oppressive Cathedral ceiling across the arena & supply shrines
      {
        x0: 1,
        y0: 6,
        x1: 30,
        y1: 24,
        ceilHeight: 2.45,
        upperWall: TextureId.OBSIDIAN,
        lowerWall: TextureId.OBSIDIAN
      },
      // Central low ritual dais in the main Malakor pit
      {
        x0: 14,
        y0: 14,
        x1: 17,
        y1: 17,
        floorHeight: 0.24,
        ceilHeight: 2.45,
        lowerWall: TextureId.OBSIDIAN
      },
      // Elevated West Battle Balcony (supplies, cover & high ground against Malakor)
      {
        x0: 2,
        y0: 6,
        x1: 7,
        y1: 28,
        floorHeight: 0.72,
        ceilHeight: 2.45,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      },
      // Recessed glowing magma braziers along the West Balcony (climbable: 0.32 <= 0.35)
      { x0: 4, y0: 8, x1: 5, y1: 9, floorHeight: 0.4, ceilHeight: 2.45, lowerWall: TextureId.OBSIDIAN },
      { x0: 4, y0: 21, x1: 5, y1: 22, floorHeight: 0.4, ceilHeight: 2.45, lowerWall: TextureId.OBSIDIAN },
      { x0: 4, y0: 27, x1: 5, y1: 27, floorHeight: 0.4, ceilHeight: 2.45, lowerWall: TextureId.OBSIDIAN },
      // Elevated East Battle Balcony (supplies, cover & high ground against Malakor)
      {
        x0: 24,
        y0: 6,
        x1: 30,
        y1: 28,
        floorHeight: 0.72,
        ceilHeight: 2.45,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      },
      // Recessed glowing magma braziers along the East Balcony (climbable: 0.32 <= 0.35)
      { x0: 26, y0: 8, x1: 27, y1: 9, floorHeight: 0.4, ceilHeight: 2.45, lowerWall: TextureId.OBSIDIAN },
      { x0: 26, y0: 21, x1: 27, y1: 22, floorHeight: 0.4, ceilHeight: 2.45, lowerWall: TextureId.OBSIDIAN },
      { x0: 26, y0: 27, x1: 27, y1: 27, floorHeight: 0.4, ceilHeight: 2.45, lowerWall: TextureId.OBSIDIAN },
      // Altar of Overlord Malakor scenic backdrop — monumental cathedral height
      {
        x0: 8,
        y0: 25,
        x1: 23,
        y1: 29,
        floorHeight: 0.6,
        ceilHeight: 2.5,
        lowerWall: TextureId.OBSIDIAN,
        upperWall: TextureId.OBSIDIAN
      }
    ],
    stairs: [
      // Secret Reserve descending step
      {
        x0: 21,
        y0: 4,
        x1: 23,
        y1: 4,
        dir: 'north',
        startHeight: 0.0,
        endHeight: -0.44,
        ceilHeight: 1.15,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      },
      // West Perimeter Grand Staircases (NW, Center Shrine, SW)
      {
        x0: 8,
        y0: 6,
        x1: 10,
        y1: 8,
        dir: 'west',
        startHeight: 0.0,
        endHeight: 0.72,
        ceilHeight: 2.45,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      },
      {
        x0: 8,
        y0: 14,
        x1: 10,
        y1: 16,
        dir: 'west',
        startHeight: 0.0,
        endHeight: 0.72,
        ceilHeight: 2.45,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      },
      {
        x0: 8,
        y0: 22,
        x1: 10,
        y1: 24,
        dir: 'west',
        startHeight: 0.0,
        endHeight: 0.72,
        ceilHeight: 2.45,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      },
      // East Perimeter Grand Staircases (NE, Center Shrine, SE)
      {
        x0: 21,
        y0: 6,
        x1: 23,
        y1: 8,
        dir: 'east',
        startHeight: 0.0,
        endHeight: 0.72,
        ceilHeight: 2.45,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      },
      {
        x0: 21,
        y0: 14,
        x1: 23,
        y1: 16,
        dir: 'east',
        startHeight: 0.0,
        endHeight: 0.72,
        ceilHeight: 2.45,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      },
      {
        x0: 21,
        y0: 22,
        x1: 23,
        y1: 24,
        dir: 'east',
        startHeight: 0.0,
        endHeight: 0.72,
        ceilHeight: 2.45,
        floorTexture: TextureId.FLOOR_STONE,
        lowerWall: TextureId.OBSIDIAN
      }
    ]
  });
}
