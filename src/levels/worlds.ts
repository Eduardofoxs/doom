import {
  CAMPAIGN_INTRO_TEXT,
  CAMPAIGN_VICTORY_CLIFFHANGER_TEXT,
  CAMPAIGN_VICTORY_CLIFFHANGER_TITLE,
  CAMPAIGN_VICTORY_EPILOGUE,
  LEVEL_NARRATIVES,
  LevelNarrative
} from '../story/campaignStory';
import { LevelMap, SkyTheme } from '../types';
import { createCampaignLevels } from './campaignLevels';

export type CampaignWorldId =
  | 'world_1_phobos'
  | 'world_2_mars_pits'
  | 'world_3_orbital_veil'
  | 'world_4_xel_kar'
  | 'world_5_bone_citadel'
  | 'world_6_abyss_heart';

export type WeaponEvolutionStage =
  | 'human'
  | 'experimental'
  | 'alien'
  | 'dimensional';

/**
 * Self-contained world module contract.
 * Future expansion worlds (Worlds 2..6) implement and register a `WorldModuleLoader`
 * to plug directly into `CampaignManager` without rewriting raycaster, physics or combat core.
 */
export interface WorldModulePayload {
  worldId: CampaignWorldId;
  createLevels: () => LevelMap[];
  narratives: readonly LevelNarrative[];
  introText: string;
  victoryEpilogue: string;
  cliffhangerTitle?: string;
  cliffhangerText?: string;
}

export type WorldModuleLoader = () => WorldModulePayload;

export interface CampaignWorldDescriptor {
  worldNumber: 1 | 2 | 3 | 4 | 5 | 6;
  id: CampaignWorldId;
  code: string;
  title: string;
  subtitle: string;
  sectorSummary: string;
  bossName: string;
  skyTheme: SkyTheme;
  accentColor: string;
  aestheticDesc: string;
  weaponStage: WeaponEvolutionStage;
  weaponTierLabel: string;
  arsenalPreview: readonly string[];
  expansionStatusLabel: string;
  defaultLoader?: WorldModuleLoader;
}

export const WEAPON_EVOLUTION_CHAIN: readonly {
  stage: WeaponEvolutionStage;
  label: string;
  color: string;
}[] = [
  { stage: 'human', label: '1. HUMANAS', color: '#78ffaa' },
  { stage: 'experimental', label: '2. EXPERIMENTALES', color: '#5cd6ff' },
  { stage: 'alien', label: '3. ALIENÍGENAS', color: '#c875ff' },
  { stage: 'dimensional', label: '4. DIMENSIONALES', color: '#ff5c77' }
];

const registeredLoaders = new Map<CampaignWorldId, WorldModuleLoader>();

/**
 * Registers an expansion world module at boot or via dynamic import so the engine
 * can mount Worlds 2..6 cleanly without altering core loop or menu logic.
 */
export function registerWorldModule(
  worldId: CampaignWorldId,
  loader: WorldModuleLoader
): void {
  registeredLoaders.set(worldId, loader);
}

export const CAMPAIGN_WORLDS: readonly CampaignWorldDescriptor[] = [
  {
    worldNumber: 1,
    id: 'world_1_phobos',
    code: 'MUNDO 01',
    title: 'ESTACIÓN FOBOS',
    subtitle: 'Complejo Minero Stickney & Umbral de Obsidiana',
    sectorSummary: '4 Niveles + Jefe Overlord Malakor',
    bossName: 'OVERLORD MALAKOR',
    skyTheme: 'mars',
    accentColor: '#78ffaa',
    aestheticDesc:
      'Hangares industriales UAC teñidos de sangre, sótanos a oscuras, pasarelas sobre refrigerante radiactivo y catacumbas de basalto volcánico.',
    weaponStage: 'human',
    weaponTierLabel: 'ARMAS HUMANAS',
    arsenalPreview: [
      'Motosierra UAC',
      'Pistola Táctica',
      'Escopeta Cal. 12',
      'Chaingun Rotativa',
      'Prototipos Plasma / BFG-X'
    ],
    expansionStatusLabel: 'JUGABLE COMPLETO',
    defaultLoader: () => ({
      worldId: 'world_1_phobos',
      createLevels: createCampaignLevels,
      narratives: LEVEL_NARRATIVES,
      introText: CAMPAIGN_INTRO_TEXT,
      victoryEpilogue: CAMPAIGN_VICTORY_EPILOGUE,
      cliffhangerTitle: CAMPAIGN_VICTORY_CLIFFHANGER_TITLE,
      cliffhangerText: CAMPAIGN_VICTORY_CLIFFHANGER_TEXT
    })
  },
  {
    worldNumber: 2,
    id: 'world_2_mars_pits',
    code: 'MUNDO 02',
    title: 'FOSAS DE MARTE',
    subtitle: 'Abismo de Valles Marineris & Fundición Subterránea',
    sectorSummary: '4 Niveles + Jefe Coloso de Escoria',
    bossName: 'VULKANOR, COLOSO DE HIERRO',
    skyTheme: 'mars',
    accentColor: '#ff7b47',
    aestheticDesc:
      'Tormentas de óxido rojo a cielo abierto, perforadoras geotérmicas colapsadas, búnkeres de emergencia y grietas sísmicas tras la baliza de Mateo.',
    weaponStage: 'experimental',
    weaponTierLabel: 'HUMANAS → EXPERIMENTALES',
    arsenalPreview: [
      'Rifle Gauss de Riel',
      'Lanzador de Termita',
      'Cañón Sísmico UAC-X'
    ],
    expansionStatusLabel: 'PRÓXIMAMENTE — EXPANSIÓN'
  },
  {
    worldNumber: 3,
    id: 'world_3_orbital_veil',
    code: 'MUNDO 03',
    title: 'VELO ORBITAL / NAVE DERELICTA',
    subtitle: 'Acorazado Fantasma UAC «Acheron» en Órbita Baja',
    sectorSummary: '4 Niveles + Jefe Heraldo del Vacío',
    bossName: 'NÚCLEO PARÁSITO ACHERON',
    skyTheme: 'mars',
    accentColor: '#5cd6ff',
    aestheticDesc:
      'Cubiertas criogénicas despresurizadas frente al vacío estelar, gravedad fracturada, pasillos invadidos por biomasa luminiscente y esclusas al espacio.',
    weaponStage: 'experimental',
    weaponTierLabel: 'ARMAS EXPERIMENTALES',
    arsenalPreview: [
      'Carabina Cero-G',
      'Arco Voltaico Tesliano',
      'Cortador de Singularidad Fría'
    ],
    expansionStatusLabel: 'PRÓXIMAMENTE — EXPANSIÓN'
  },
  {
    worldNumber: 4,
    id: 'world_4_xel_kar',
    code: 'MUNDO 04',
    title: 'PLANETA XEL-KAR',
    subtitle: 'Jungla Petrificada & Monolitos del Sol Negro',
    sectorSummary: '4 Niveles + Jefe Arconte Xeno',
    bossName: ' SOBERANO KHAR-ZUL',
    skyTheme: 'hell',
    accentColor: '#c875ff',
    aestheticDesc:
      'Primer mundo más allá de la brecha: florestas fosilizadas bajo dos soles eclipsados, pantanos de icor ácido y templos alienígenas no-euclidianos.',
    weaponStage: 'alien',
    weaponTierLabel: 'ARMAS ALIENÍGENAS',
    arsenalPreview: [
      'Aguijón de Quitina Viva',
      'Fusil Bio-Plasma Xel',
      'Mortero de Esporas Ácidas'
    ],
    expansionStatusLabel: 'PRÓXIMAMENTE — EXPANSIÓN'
  },
  {
    worldNumber: 5,
    id: 'world_5_bone_citadel',
    code: 'MUNDO 05',
    title: 'CIUDADELA DE HUESO',
    subtitle: 'Necrópolis de los Antiguos Caminantes',
    sectorSummary: '4 Niveles + Jefe Inquisidor Óseo',
    bossName: 'ARZOBISPO MORGATH',
    skyTheme: 'hell',
    accentColor: '#f0c46c',
    aestheticDesc:
      'Murallas colosales esculpidas en marfil titánico y acero rúnico, acueductos de sangre ardiente, osarios góticos y relicarios ancestrales.',
    weaponStage: 'alien',
    weaponTierLabel: 'ALIENÍGENAS → DIMENSIONALES',
    arsenalPreview: [
      'Segadora de Marfil Rúnico',
      'Lanza de Sangre Astral',
      'Cañón de Resonancia Coral'
    ],
    expansionStatusLabel: 'PRÓXIMAMENTE — EXPANSIÓN'
  },
  {
    worldNumber: 6,
    id: 'world_6_abyss_heart',
    code: 'MUNDO 06',
    title: 'EL CORAZÓN DEL ABISMO',
    subtitle: 'Horizonte Primordial // Origen de las Seis Brechas',
    sectorSummary: '4 Niveles + Jefe Dios del Umbral',
    bossName: 'AZAROTH, EL HORIZONTE NULO',
    skyTheme: 'hell',
    accentColor: '#ff4d6d',
    aestheticDesc:
      'Realidad fragmentada flotando sobre una tormenta púrpura infinita, catedrales invertidas de cristal negro y el núcleo viviente de la invasión.',
    weaponStage: 'dimensional',
    weaponTierLabel: 'ARMAS DIMENSIONALES',
    arsenalPreview: [
      'Desgarrador de Horizonte',
      'Cetro del Vacío Nulo',
      'Catalizador Dimensional Omega'
    ],
    expansionStatusLabel: 'PRÓXIMAMENTE — EXPANSIÓN'
  }
];

export function getWorldDescriptor(worldId: CampaignWorldId): CampaignWorldDescriptor {
  const found = CAMPAIGN_WORLDS.find((w) => w.id === worldId);
  return found ?? CAMPAIGN_WORLDS[0];
}

export function isWorldPlayable(world: CampaignWorldDescriptor): boolean {
  return Boolean(registeredLoaders.has(world.id) || world.defaultLoader);
}

export function resolveWorldModule(worldId: CampaignWorldId): WorldModulePayload {
  const world = getWorldDescriptor(worldId);
  const loader = registeredLoaders.get(world.id) ?? world.defaultLoader;
  if (!loader) {
    throw new Error(
      `PHOBOS BREACH: World "${world.code} — ${world.title}" expansion module is not installed.`
    );
  }
  return loader();
}
