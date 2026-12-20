import { LEVEL_NARRATIVES } from '../story/campaignStory';
import { LevelMap, TextureId } from '../types';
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
      '#PP....#......#ooooooo#........#', // 8
      '#.,~~,.#......#ooooooo#........#', // 9
      '#.,~~,.s......###FDF############', // 10 (Secret 2 's' at 7,10 -> Acid Conduit Armory)
      '#.,~~,.#......#.......b........#', // 11
      '#......#......#..#.#..1........#', // 12 ('1' = Blue Keycard Door at 22,12 -> Security Wing)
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
      { x: 18, y: 27, log: lore.terminals[1] }
    ],
    zones: [
      { x0: 1, y0: 1, x1: 7, y1: 7, name: 'BAHÍA DE MANTENIMIENTO' },
      { x0: 8, y0: 1, x1: 14, y1: 19, name: 'HANGAR DE CARGA CENTRAL' },
      { x0: 15, y0: 1, x1: 22, y1: 9, name: 'PLATAFORMA EXTERIOR NORTE' },
      { x0: 23, y0: 1, x1: 30, y1: 10, name: 'TORRE DE RADAR ESTE' },
      { x0: 1, y0: 8, x1: 7, y1: 13, name: 'SECRETO // CONDUCTO TÓXICO' },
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
      { x: 25.4, y: 2.4, kind: 'marine_flicker' },
      { x: 19.6, y: 11.6, kind: 'blood_pool' },
      // Security Wing & Final Airlock slaughter
      { x: 24.4, y: 15.5, kind: 'marine_slumped' },
      { x: 27.5, y: 22.4, kind: 'marine_flicker' },
      { x: 29.2, y: 28.6, kind: 'marine_gear' }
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
      'L::::::D:::::G~~~~G::::::L:::::L', // 3
      'L::::::F:::::,,,,,,::::::LLLLLLL', // 4  (Grate bridge ',' crosses the acid canal!)
      'LLLL:LLLLLL::,,,,,,::LLLLL:::::L', // 5
      'L:::::::::L::L~~~~L::L:::::::::L', // 6
      'L::~~:::::F::L~~~~L::F:::~~~:::L', // 7
      'L::~~:::::D::L~~~~L::D:::~~~:::L', // 8  (West Specimen Lab = Blue Key; East Lab = Chaingun)
      'L:::::::::F::,,,,,,::F:::::::::L', // 9  (Lower grate bridge ',' crosses the acid canal!)
      'L:::::::::L::L~~~~L::L:::::::::L', // 10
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
      '#VVVVVVVhhhhhhhhh...hhhhhhhhVVV#', // 18
      '#V.....Vhhhhhhhhh...hhhhhhhhV.V#', // 19
      '#V.....shhhhhhhhh...hhhhhhhhV.V#', // 20 (Secret 2 's' at 7,20 -> West Crypt cols 2..6!)
      '#VVVVVVVhhhhBBBBBr3rBBBBBhhhVVV#', // 21 ('3' = Red Keycard Door at 18,21)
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
      { x: 18, y: 13, log: lore.terminals[1] }
    ],
    zones: [
      { x0: 1, y0: 1, x1: 6, y1: 5, name: 'PUESTO MINERO COLAPSADO' },
      { x0: 7, y0: 1, x1: 22, y1: 10, name: 'GARGANTA DE MAGMA' },
      { x0: 24, y0: 2, x1: 30, y1: 3, name: 'SECRETO // RELICARIO BFG-X' },
      { x0: 24, y0: 5, x1: 30, y1: 10, name: 'BASTIÓN DE BASALTO ESTE' },
      { x0: 1, y0: 11, x1: 30, y1: 20, name: 'CATACUMBAS DE SANGRE (AMARILLA)' },
      { x0: 2, y0: 19, x1: 6, y1: 20, name: 'SECRETO // CRIPTA DE OBSIDIANA' },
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
      { x: 22.5, y: 27.5, kind: 'marine_gear' }
    ],
    wallOverrides: [
      { x: 6, y: 1, texture: TextureId.WALL_BLOOD_WARNING },
      { x: 5, y: 5, texture: TextureId.TECH_WALL_CLAWS }
    ],
    alarmZones: [
      { x0: 1, y0: 1, x1: 5, y1: 4 }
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
    ]
  });
}
