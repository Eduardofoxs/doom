import { TerminalLog } from '../types';

export interface LevelNarrative {
  levelNumber: number;
  code: string;
  title: string;
  subtitle: string;
  introBanner: string;
  intermissionNextText: string;
  terminals: TerminalLog[];
}

export const CAMPAIGN_INTRO_TEXT =
  'ESTACIÓN MINERA UAC-FOBOS // DÍA 0 DE LA BRECHA. La perforadora profunda Omega fracturó una anomalía bajo el cráter Stickney. Eres el último ingeniero táctico operativo junto al Cabo Mateo Reyes en frecuencia de emergencia: atraviesa los 4 sectores, descarga los códigos de cierre y destruye al soberano del portal.';

export const CAMPAIGN_VICTORY_EPILOGUE =
  'Con la caída de OVERLORD MALAKOR, el núcleo gravitatorio del Trono de Obsidiana implosiona. Los escudos orbitales de Fobos vuelven a sellarse, pero el haz residual del portal no se extingue: se dispara en picado contra la corteza roja de Marte, abriendo una cicatriz incandescente sobre Valles Marineris.';

export const CAMPAIGN_VICTORY_CLIFFHANGER_TITLE =
  '⚠ BALIZA DE EMERGENCIA DETECTADA // RUMBO: MUNDO 2 — FOSAS DE MARTE';

export const CAMPAIGN_VICTORY_CLIFFHANGER_TEXT =
  'Entre las cenizas del sello exterior no hay rastro del Cabo Mateo Reyes... hasta que tu radio quemada capta un pulso cifrado cayendo hacia la atmósfera marciana: «ID: REYES, M. — CÁPSULA DE EVACUACIÓN ARRASTRADA AL CRÁTER DE HIERRO... NO VENGAS POR MÍ... HAY ALGO DESPERTANDO EN LAS FOSAS DE MARTE—». La cacería apenas comienza.';

/**
 * Easter Egg 1 (Nivel 1 — Sótano / Conducto Secreto):
 * Casillero personal oculto del Cabo Mateo Reyes con nota manuscrita y foto pixelada del Escuadrón Bravo.
 */
export const MATEO_SECRET_LOCKER_LOG: TerminalLog = {
  title: 'CASILLERO OCULTO // CABO MATEO REYES (#B-04)',
  body: 'Pegada con cinta aislante junto a una foto arrugada del Escuadrón Bravo hay una nota escrita a mano: «Si el turno en el cráter Stickney sale mal hoy, guardé la Chaingun calibrada y munición extra aquí abajo para ti. Prometimos volver juntos a casa y abrir ese taller en Tharsis. No te mueras antes que yo, hermano. — Mateo».',
  attachment: 'squad_photo',
  radioTriggerId: 'l1_mateo_locker'
};

/**
 * Easter Egg 2 (Nivel 3 — Cámara Rúnica Oculta en las Catacumbas de Basalto):
 * Altar de obsidiana con un casco táctico retro rodeado de runas y códice sobre otros mundos y arsenales.
 */
export const ANCIENT_CATACOMB_ALTAR_LOG: TerminalLog = {
  title: 'CÓDICE DEL ALTAR // RELIQUIA DEL CAMINANTE',
  body: 'Sobre el pedestal reposa un antiguo casco verde de combate cercado por runas ardientes. La traducción parcial vibra en tu visor: «Fobos es solo la primera cerradura. Seis umbrales sangran en la red: las Fosas de Marte, un Velo Orbital a la deriva, las junglas eclipsadas de Xel-Kar, la Ciudadela de Hueso y el Corazón del Abismo. Donde el plomo humano fracase, empuñarás rieles experimentales, bio-plasma xeno y reliquias que desgarran dimensiones».',
  attachment: 'runic_helmet'
};

export const LEVEL_NARRATIVES: readonly LevelNarrative[] = [
  {
    levelNumber: 1,
    code: 'SECTOR 01',
    title: 'HANGAR DE CONTENCIÓN',
    subtitle: 'Complejo Industrial de Superficie // Fobos Norte',
    introBanner: 'OBJETIVO: OBTÉN ACCESO AZUL Y AMARILLO PARA ALCANZAR LA ESCLUSA DE TRÁNSITO',
    intermissionNextText:
      'Has cruzado la esclusa del hangar exterior. Debajo de la plataforma de aterrizaje aguardan los Reactores de Plasma: los sistemas de refrigeración han reventado inundando los laboratorios con lodo radiactivo. Mateo avanza en paralelo por los conductos técnicos.',
    terminals: [
      {
        title: 'REGISTRO 01-A // COMANDANTE REX',
        body: 'La guardia del hangar cayó poseída en minutos. Sellé la armería este con la Tarjeta Azul desde la plataforma exterior marciana. Si alguien sigue cuerdo, busque también el panel suelto del muro norte.'
      },
      {
        title: 'REGISTRO 01-B // ING. JEFE SATO',
        body: 'La Esclusa hacia los Reactores requiere la Tarjeta Amarilla custodiada en el ala de seguridad sur. No pisen los derrames verdes sin blindaje.'
      }
    ]
  },
  {
    levelNumber: 2,
    code: 'SECTOR 02',
    title: 'REACTORES DE PLASMA',
    subtitle: 'Laboratorios Criogénicos y Núcleo Energético',
    introBanner: 'OBJETIVO: RECUPERA EL RIFLE DE PLASMA Y DESBLOQUEA EL ASCENSOR ABISAL',
    intermissionNextText:
      'Los reactores ya no alimentan la base: su energía está siendo drenada hacia una caverna bajo la corteza de Fobos. El ascensor de carga desciende directo a las Catacumbas de Basalto, donde la señal de Mateo empieza a fracturarse por la radiación del portal.',
    terminals: [
      {
        title: 'REGISTRO 02-A // DRA. ELENA KORR',
        body: 'Las muestras biológicas despertaron cuando se abrió la grieta. La Tarjeta Azul quedó en el Laboratorio de Especímenes al oeste, cruzando las pasarelas sobre ácido.'
      },
      {
        title: 'REGISTRO 02-B // TELEMETRÍA DEL NÚCLEO',
        body: 'Prototipo de Rifle de Plasma almacenado junto al reactor central con la Tarjeta Roja. Advertencia: entidades flotantes detectadas sobre las cubas de refrigeración.'
      }
    ]
  },
  {
    levelNumber: 3,
    code: 'SECTOR 03',
    title: 'CATACUMBAS DE BASALTO',
    subtitle: 'Falla Volcánica Profunda // Umbral de la Brecha',
    introBanner: 'OBJETIVO: SOBREVIVE A LAS CATACUMBAS Y ABRE LA PUERTA CARMESÍ DEL TRONO',
    intermissionNextText:
      'Más allá de la compuerta carmesí se abre una catedral de obsidiana suspendida sobre el vacío dimensional. Mateo jura haber alcanzado el otro lado del sello de evacuación... pero las lecturas sísmicas convergen en una entidad colosal: OVERLORD MALAKOR.',
    terminals: [
      {
        title: 'REGISTRO 03-A // EXPEDICIÓN OMEGA',
        body: 'Aquí termina la roca de Fobos y empiezan muros tallados en sangre. Escondimos el prototipo BFG-X detrás de una pared de basalto hueco al noreste antes de que nos rodearan los Caballeros.'
      },
      {
        title: 'REGISTRO 03-B // TRANSMISIÓN INTERCEPTADA',
        body: 'Señal psiónica traducida: "MALAKOR SOSTIENE EL PORTAL CON SU PROPIO NÚCLEO". Sin la Tarjeta Roja del Santuario Sur nadie cruzará al Trono.'
      }
    ]
  },
  {
    levelNumber: 4,
    code: 'SECTOR 04',
    title: 'EL TRONO DE LA BRECHA',
    subtitle: 'Catedral Dimensional // Soberano del Portal',
    introBanner: 'OBJETIVO FINAL: DESTRUYE A OVERLORD MALAKOR Y CIERRA LA BRECHA DE FOBOS',
    intermissionNextText: '',
    terminals: [
      {
        title: 'REGISTRO FINAL // PROTOCOLO CERO',
        body: 'Suministros máximos desplegados en esta antecámara. Usa las cuatro columnas de obsidiana de la arena para cubrirte de las descargas de Malakor. Si entra en fase crítica, no dejes que sus invocaciones te acorralen.'
      }
    ]
  }
];
