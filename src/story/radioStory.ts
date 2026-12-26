export type MateoMood =
  | 'relief'
  | 'shock'
  | 'uneasy'
  | 'distorted'
  | 'desperate';

export interface RadioSegment {
  text: string;
  durationSec: number;
  mood: MateoMood;
  /** Progressive sweat & facial strain tier (0 = dry/composed .. 3 = drenched/panicked) */
  sweatLevel: 0 | 1 | 2 | 3;
  /** Visual & audio VHF static interference intensity (0.0 .. 1.0) */
  staticLevel: number;
}

export interface RadioTransmission {
  id: string;
  channelLabel: string;
  signalLabel: string;
  distortion: number;
  segments: readonly RadioSegment[];
}

export const MATEO_RADIO_TRANSMISSIONS: Record<string, RadioTransmission> = {
  // -------------------------------------------------------------------------
  // NIVEL 1 — HANGAR DE CONTENCIÓN
  // -------------------------------------------------------------------------
  l1_alive_and_corpses: {
    id: 'l1_alive_and_corpses',
    channelLabel: 'CABO MATEO REYES // FREC. 114.8 MHz',
    signalLabel: 'SEÑAL 92%',
    distortion: 0.14,
    segments: [
      {
        text: '¿¡Me copias!? ¡Dios, tu baliza vital sigue activa! Pensé que me había quedado solo en esta roca...',
        durationSec: 4.9,
        mood: 'relief',
        sweatLevel: 0,
        staticLevel: 0.14
      },
      {
        text: 'Espera... recibo el vídeo de tu casco. ¿Ese en el suelo es Vargas? ¡Destrozaron a todo el Escuadrón Bravo! Sal de esa bahía ya.',
        durationSec: 5.5,
        mood: 'shock',
        sweatLevel: 1,
        staticLevel: 0.22
      }
    ]
  },

  l1_bloody_basement: {
    id: 'l1_bloody_basement',
    channelLabel: 'CABO MATEO REYES // SUBNIVEL HANGAR',
    signalLabel: 'SEÑAL 78%',
    distortion: 0.24,
    segments: [
      {
        text: '¿Acabas de bajar al sótano de mantenimiento? Mi escáner térmico marca charcos de sangre por todo ese corredor...',
        durationSec: 5.2,
        mood: 'shock',
        sweatLevel: 1,
        staticLevel: 0.28
      },
      {
        text: 'Las luces de ahí abajo están muertas. Encendí la linterna auxiliar de mi traje, no dejes que te acorralen en lo oscuro.',
        durationSec: 4.8,
        mood: 'uneasy',
        sweatLevel: 1,
        staticLevel: 0.22
      }
    ]
  },

  l1_mateo_locker: {
    id: 'l1_mateo_locker',
    channelLabel: 'CABO MATEO REYES // CANAL PRIVADO',
    signalLabel: 'SEÑAL 84%',
    distortion: 0.16,
    segments: [
      {
        text: '¿Encontraste mi casillero viejo detrás de las tuberías? Llévate la Chaingun y guarda esa foto... vamos a salir de Fobos, hermano.',
        durationSec: 5.4,
        mood: 'relief',
        sweatLevel: 1,
        staticLevel: 0.16
      }
    ]
  },

  // -------------------------------------------------------------------------
  // NIVEL 2 — REACTORES DE PLASMA
  // -------------------------------------------------------------------------
  l2_reactor_catwalks: {
    id: 'l2_reactor_catwalks',
    channelLabel: 'CABO MATEO REYES // DUCTO TÉCNICO B',
    signalLabel: 'SEÑAL 68%',
    distortion: 0.3,
    segments: [
      {
        text: 'Te veo cruzando las pasarelas sobre el ácido de los reactores... Espera. Baja la voz. Shh...',
        durationSec: 4.7,
        mood: 'uneasy',
        sweatLevel: 2,
        staticLevel: 0.28
      },
      {
        text: 'Hay algo enorme arrastrándose por los conductos justo encima de mi cabeza. Raspa el metal con garras... sigue avanzando, no dispares cerca del ducto.',
        durationSec: 5.8,
        mood: 'shock',
        sweatLevel: 2,
        staticLevel: 0.36
      }
    ]
  },

  l2_abyssal_shaft: {
    id: 'l2_abyssal_shaft',
    channelLabel: 'CABO MATEO REYES // POZO DE CARGA',
    signalLabel: 'SEÑAL 54%',
    distortion: 0.38,
    segments: [
      {
        text: 'Logré escabullirme por una escotilla de servicio... ¡esa cosa casi me arranca el casco! Bajo en paralelo hacia las catacumbas.',
        durationSec: 5.2,
        mood: 'uneasy',
        sweatLevel: 2,
        staticLevel: 0.38
      }
    ]
  },

  // -------------------------------------------------------------------------
  // NIVEL 3 — CATACUMBAS DE BASALTO
  // -------------------------------------------------------------------------
  l3_breach_distortion: {
    id: 'l3_breach_distortion',
    channelLabel: 'CABO MATEO REYES // INTERFERENCIA ANÓMALA',
    signalLabel: 'SEÑAL 31% ⚠',
    distortion: 0.68,
    segments: [
      {
        text: '—KZZZT— ¿Me... oyes? La brecha está friendo la radio... aquí abajo las paredes laten como si estuvieran vivas —KZZT—',
        durationSec: 5.1,
        mood: 'distorted',
        sweatLevel: 2,
        staticLevel: 0.68
      }
    ]
  },

  l3_throne_seal_promise: {
    id: 'l3_throne_seal_promise',
    channelLabel: 'CABO MATEO REYES // FALLA PROFUNDA',
    signalLabel: 'SEÑAL 24% ⚠',
    distortion: 0.62,
    segments: [
      {
        text: '¡Escúchame entre la estática! Veo un conducto de evacuación que da directo a la puerta del Sello del Trono...',
        durationSec: 5.0,
        mood: 'distorted',
        sweatLevel: 3,
        staticLevel: 0.6
      },
      {
        text: '¡Nos encontramos justo en esa puerta, hermano! Volamos el cerrojo y escapamos juntos de Fobos. ¡No tardes! —KZZZT—',
        durationSec: 5.3,
        mood: 'desperate',
        sweatLevel: 3,
        staticLevel: 0.66
      }
    ]
  },

  // -------------------------------------------------------------------------
  // NIVEL 4 — EL TRONO DE LA BRECHA (Antes de abrir la puerta de la cámara del jefe)
  // -------------------------------------------------------------------------
  l4_before_boss_door: {
    id: 'l4_before_boss_door',
    channelLabel: 'CABO MATEO REYES // OTRO LADO DEL SELLO',
    signalLabel: 'SEÑAL 19% ⚠',
    distortion: 0.56,
    segments: [
      {
        text: '¡Ya llegué! ¡Estoy justo al otro lado del sello blindado, oigo tus botas! El metal quema, estoy intentando forzar la salida desde aquí...',
        durationSec: 5.3,
        mood: 'desperate',
        sweatLevel: 3,
        staticLevel: 0.52
      },
      {
        text: '¡Abre la compuerta central! Espera... el aire se puso helado aquí adentro... ¿qué es esa sombra gigantesca detrás de—? —KZZZZT—',
        durationSec: 5.5,
        mood: 'desperate',
        sweatLevel: 3,
        staticLevel: 0.78
      }
    ]
  }
};

export interface RadioProgressSnapshot {
  levelIndex: number;
  sectorElapsedSec: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  isDead: boolean;
  bossDoorOpened: boolean;
}

/**
 * Evaluates real player coordinates, vertical elevation (basements / reactor catwalks)
 * and door progress across the 4 sectors of World 1 to fire Cabo Mateo Reyes's tactical radio cues.
 */
export class MateoRadioDirector {
  private currentLevelIndex = 0;
  private readonly firedIds = new Set<string>();
  private pendingDelayedId: string | null = null;
  private pendingDelaySec = 0;

  resetForLevel(levelIndex: number): void {
    this.currentLevelIndex = levelIndex;
    this.firedIds.clear();
    this.pendingDelayedId = null;
    this.pendingDelaySec = 0;
  }

  /** Queues an explicit narrative reaction (e.g. shortly after inspecting Mateo's secret locker) */
  scheduleReaction(transmissionId: string, delaySec = 1.1): void {
    if (this.firedIds.has(transmissionId)) return;
    if (!MATEO_RADIO_TRANSMISSIONS[transmissionId]) return;
    this.pendingDelayedId = transmissionId;
    this.pendingDelaySec = Math.max(0.1, delaySec);
  }

  update(dt: number, snap: RadioProgressSnapshot): RadioTransmission | null {
    if (snap.isDead) return null;

    if (snap.levelIndex !== this.currentLevelIndex) {
      this.resetForLevel(snap.levelIndex);
    }

    if (this.pendingDelayedId) {
      this.pendingDelaySec -= dt;
      if (this.pendingDelaySec <= 0) {
        const id = this.pendingDelayedId;
        this.pendingDelayedId = null;
        return this.fireOnce(id);
      }
    }

    const { levelIndex, sectorElapsedSec, playerX, playerY, playerZ, bossDoorOpened } = snap;

    // NIVEL 1: Hangar de Contención
    if (levelIndex === 0) {
      // 1A: Relief at seeing player alive + shock at Bravo Squad corpses in maintenance bay
      if (
        !this.firedIds.has('l1_alive_and_corpses') &&
        (sectorElapsedSec >= 1.35 || playerX >= 4.6 || playerY >= 3.7)
      ) {
        return this.fireOnce('l1_alive_and_corpses');
      }

      // 1B: Player physically descends into the dark, blood-soaked maintenance basement (z <= -0.35)
      if (
        !this.firedIds.has('l1_bloody_basement') &&
        playerZ <= -0.35 &&
        playerX >= 7.5 &&
        playerX <= 14.0 &&
        playerY >= 11.0 &&
        playerY <= 14.2
      ) {
        return this.fireOnce('l1_bloody_basement');
      }
    }

    // NIVEL 2: Reactores de Plasma
    if (levelIndex === 1) {
      // 2A: Player steps onto the elevated reactor cooling grate catwalks (z >= 0.22 in cooling hall)
      if (
        !this.firedIds.has('l2_reactor_catwalks') &&
        playerX >= 11.0 &&
        playerX <= 21.0 &&
        playerY >= 3.5 &&
        playerY <= 10.5 &&
        playerZ >= 0.2
      ) {
        return this.fireOnce('l2_reactor_catwalks');
      }

      // 2B: Player reaches the south Abyssal Elevator sector after reactor core
      if (
        !this.firedIds.has('l2_abyssal_shaft') &&
        this.firedIds.has('l2_reactor_catwalks') &&
        playerX >= 14.0 &&
        playerY >= 23.0
      ) {
        return this.fireOnce('l2_abyssal_shaft');
      }
    }

    // NIVEL 3: Catacumbas de Basalto
    if (levelIndex === 2) {
      // 3A: Crossing from collapsed mining outpost into the Magma Gorge — breach static hits
      if (
        !this.firedIds.has('l3_breach_distortion') &&
        playerX >= 7.2 &&
        playerY <= 10.5
      ) {
        return this.fireOnce('l3_breach_distortion');
      }

      // 3B: Descending past the Yellow Door into the Blood Catacombs — promise to meet at Throne Seal
      if (
        !this.firedIds.has('l3_throne_seal_promise') &&
        playerY >= 11.6
      ) {
        return this.fireOnce('l3_throne_seal_promise');
      }
    }

    // NIVEL 4: El Trono de la Brecha (Antechamber BEFORE opening the grand boss blast door at 16,5)
    if (levelIndex === 3) {
      if (
        !this.firedIds.has('l4_before_boss_door') &&
        !bossDoorOpened &&
        playerY <= 5.2 &&
        (sectorElapsedSec >= 0.9 || playerY >= 3.0)
      ) {
        return this.fireOnce('l4_before_boss_door');
      }
    }

    return null;
  }

  private fireOnce(id: string): RadioTransmission | null {
    if (this.firedIds.has(id)) return null;
    const tx = MATEO_RADIO_TRANSMISSIONS[id];
    if (!tx) return null;
    this.firedIds.add(id);
    return tx;
  }
}
