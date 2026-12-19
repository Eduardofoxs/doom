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
  'ESTACIÓN MINERA UAC-FOBOS // DÍA 0 DE LA BRECHA. La perforadora profunda Omega fracturó una anomalía bajo el cráter Stickney. Eres el último ingeniero táctico con vida: atraviesa los 4 sectores, descarga los códigos de cierre y destruye al soberano del portal.';

export const CAMPAIGN_VICTORY_EPILOGUE =
  'Con la caída de OVERLORD MALAKOR, el núcleo gravitatorio del Trono de Obsidiana colapsa sobre sí mismo. Las ondas dimensionales cesan a lo largo del cráter Stickney y los escudos orbitales de Fobos vuelven a sellarse. Has cerrado la Brecha de Fobos y salvado la órbita marciana.';

export const LEVEL_NARRATIVES: readonly LevelNarrative[] = [
  {
    levelNumber: 1,
    code: 'SECTOR 01',
    title: 'HANGAR DE CONTENCIÓN',
    subtitle: 'Complejo Industrial de Superficie // Fobos Norte',
    introBanner: 'OBJETIVO: OBTÉN ACCESO AZUL Y AMARILLO PARA ALCANZAR LA ESCLUSA DE TRÁNSITO',
    intermissionNextText:
      'Has cruzado la esclusa del hangar exterior. Debajo de la plataforma de aterrizaje aguardan los Reactores de Plasma: los sistemas de refrigeración han reventado inundando los laboratorios con lodo radiactivo. Necesitarás armamento pesado.',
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
      'Los reactores ya no alimentan la base: su energía está siendo drenada hacia una caverna bajo la corteza de Fobos. El ascensor de carga desciende directo a las Catacumbas de Basalto, donde la roca marciana se funde con arquitectura infernal.',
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
      'Más allá de la compuerta carmesí se abre una catedral de obsidiana suspendida sobre el vacío dimensional. Las lecturas sísmicas convergen en una única entidad colosal: OVERLORD MALAKOR. Prepárate para la batalla final.',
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
