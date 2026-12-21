import {
  ENEMY_FRAMES_PER_ARCHETYPE,
  EnemyAnimOffset,
  EnemyArchetype,
  EnemyArchetypeSpec,
  EnemyEntity,
  SpriteId
} from '../types';

export const ENEMY_SPECS: Record<EnemyArchetype, EnemyArchetypeSpec> = {
  trooper: {
    archetype: 'trooper',
    displayName: 'SOLDADO POSEÍDO',
    spriteBlockIndex: 0,
    maxHp: 45,
    speed: 2.05,
    radius: 0.28,
    scale: 0.82,
    floating: false,
    painChance: 0.85,
    painDuration: 0.25,
    meleeRange: 0,
    meleeDamage: 0,
    attackRange: 16.5,
    rangedDamage: 11,
    windupSec: 0.36,
    recoverSec: 0.38,
    cooldownSec: 1.2,
    bloodColor: 'red',
    dropsPickup: 'ammo_bullets'
  },
  imp: {
    archetype: 'imp',
    displayName: 'DIABLILLO INFERNAL',
    spriteBlockIndex: 1,
    maxHp: 75,
    speed: 2.45,
    radius: 0.29,
    scale: 0.84,
    floating: false,
    painChance: 0.65,
    painDuration: 0.22,
    meleeRange: 1.48,
    meleeDamage: 14,
    attackRange: 18.0,
    rangedDamage: 16,
    windupSec: 0.35,
    recoverSec: 0.36,
    cooldownSec: 1.3,
    bloodColor: 'red',
    dropsPickup: null
  },
  demon: {
    archetype: 'demon',
    displayName: 'BESTIA DEMONÍACA',
    spriteBlockIndex: 2,
    maxHp: 165,
    speed: 4.15,
    radius: 0.34,
    scale: 0.86,
    floating: false,
    painChance: 0.42,
    painDuration: 0.18,
    meleeRange: 1.58,
    meleeDamage: 22,
    attackRange: 1.58,
    rangedDamage: 0,
    windupSec: 0.22,
    recoverSec: 0.28,
    cooldownSec: 0.55,
    bloodColor: 'red',
    dropsPickup: null
  },
  spectre: {
    archetype: 'spectre',
    displayName: 'ESPECTRO FLOTANTE',
    spriteBlockIndex: 3,
    maxHp: 250,
    speed: 2.3,
    radius: 0.35,
    scale: 0.9,
    floating: true,
    painChance: 0.32,
    painDuration: 0.2,
    meleeRange: 1.52,
    meleeDamage: 18,
    attackRange: 19.5,
    rangedDamage: 22,
    windupSec: 0.38,
    recoverSec: 0.4,
    cooldownSec: 1.4,
    bloodColor: 'violet',
    dropsPickup: null
  },
  hellknight: {
    archetype: 'hellknight',
    displayName: 'CABALLERO INFERNAL',
    spriteBlockIndex: 4,
    maxHp: 480,
    speed: 2.2,
    radius: 0.38,
    scale: 1.0,
    floating: false,
    painChance: 0.18,
    painDuration: 0.17,
    meleeRange: 1.72,
    meleeDamage: 32,
    attackRange: 21.5,
    rangedDamage: 24,
    windupSec: 0.45,
    recoverSec: 0.45,
    cooldownSec: 1.6,
    bloodColor: 'green',
    dropsPickup: null
  },
  overlord: {
    archetype: 'overlord',
    displayName: 'OVERLORD MALAKOR',
    spriteBlockIndex: 5,
    maxHp: 2200,
    speed: 2.35,
    radius: 0.52,
    scale: 1.68, // Colossal final boss towering over the arena
    floating: false,
    painChance: 0.07,
    painDuration: 0.14,
    meleeRange: 1.95,
    meleeDamage: 38,
    attackRange: 26.0,
    rangedDamage: 24,
    windupSec: 0.58,
    recoverSec: 0.42,
    cooldownSec: 1.55,
    bloodColor: 'red',
    dropsPickup: null
  }
};

export function getEnemySpriteId(archetype: EnemyArchetype, anim: EnemyAnimOffset): SpriteId {
  const block = ENEMY_SPECS[archetype].spriteBlockIndex;
  return (SpriteId.ENEMY_SPRITE_BASE + block * ENEMY_FRAMES_PER_ARCHETYPE + anim) as SpriteId;
}

export type EnemyHitZone = 'head' | 'torso' | 'legs' | 'miss';

/**
 * Zone damage multipliers:
 * - Head / Weakpoint: 2.2x critical damage (1.6x against Overlord Malakor)
 * - Torso: 1.0x standard damage
 * - Legs / Extremities: 0.85x reduced damage
 */
export function getHitZoneDamageMultiplier(
  zone: Exclude<EnemyHitZone, 'miss'>,
  isBoss: boolean
): number {
  switch (zone) {
    case 'head':
      return isBoss ? 1.6 : 2.2;
    case 'torso':
      return 1.0;
    case 'legs':
      return 0.85;
  }
}

/**
 * Classifies a 3D impact at world height `impactZ` and lateral billboard offset `horizPerpOffset`
 * into an anatomical hit zone ('head' | 'torso' | 'legs' | 'miss') aligned 1:1 with the 64x64
 * procedural sprites rendered by Raycaster (`u = 0` at sprite bottom `zOffset`, `u = 1` at `zOffset + scale`).
 */
export function classifyEnemyHitZone(
  enemy: EnemyEntity,
  impactZ: number,
  horizPerpOffset = 0,
  generousRadius = false
): EnemyHitZone {
  const spec = ENEMY_SPECS[enemy.archetype];
  const u = (impactZ - enemy.zOffset) / spec.scale;
  const absPerp = Math.abs(horizPerpOffset);
  const vPad = generousRadius ? 0.13 : 0;
  const wPad = generousRadius ? 0.14 : 0;

  switch (enemy.archetype) {
    case 'spectre': {
      // Floating spherical horror: shots below u=0.12 fly cleanly underneath its dangling tendrils
      if (u < 0.12 - vPad || u > 0.88 + vPad) return 'miss';
      // Central glowing cyclops eye weakpoint (~center-upper bullseye)
      if (
        u >= 0.5 - vPad * 0.45 &&
        u <= 0.75 + vPad * 0.45 &&
        absPerp <= 0.19 + wPad * 0.5
      ) {
        return 'head';
      }
      if (u >= 0.29) {
        return absPerp <= 0.39 + wPad ? 'torso' : 'miss';
      }
      return absPerp <= 0.35 + wPad ? 'legs' : 'miss';
    }

    case 'trooper': {
      // Drawn height u in [0.00, 0.88]; top ~27% [0.64..0.88] is helmet & corrupted skull
      if (u < -0.02 - vPad || u > 0.89 + vPad) return 'miss';
      if (u >= 0.64) {
        if (absPerp <= 0.21 + wPad) return 'head';
        if (u < 0.68 && absPerp <= 0.33 + wPad) return 'torso';
        return 'miss';
      }
      if (u >= 0.32) {
        return absPerp <= 0.35 + wPad ? 'torso' : 'miss';
      }
      return absPerp <= 0.33 + wPad ? 'legs' : 'miss';
    }

    case 'imp': {
      // Drawn height u in [0.00, 0.89]; top ~27% [0.65..0.89] is horned cranium & glowing eyes
      if (u < -0.02 - vPad || u > 0.9 + vPad) return 'miss';
      if (u >= 0.65) {
        if (absPerp <= 0.22 + wPad) return 'head';
        if (u < 0.69 && absPerp <= 0.35 + wPad) return 'torso';
        return 'miss';
      }
      if (u >= 0.33) {
        return absPerp <= 0.36 + wPad ? 'torso' : 'miss';
      }
      return absPerp <= 0.34 + wPad ? 'legs' : 'miss';
    }

    case 'demon': {
      // Hunched muscular charger: drawn height u in [0.00, 0.79]; top ~28% [0.56..0.79] is horns, eyes & jaws
      if (u < -0.02 - vPad || u > 0.8 + vPad) return 'miss';
      if (u >= 0.56) {
        if (absPerp <= 0.25 + wPad) return 'head';
        if (u <= 0.7 && absPerp <= 0.4 + wPad) return 'torso';
        return 'miss';
      }
      if (u >= 0.27) {
        return absPerp <= 0.42 + wPad ? 'torso' : 'miss';
      }
      return absPerp <= 0.39 + wPad ? 'legs' : 'miss';
    }

    case 'hellknight': {
      // Heavy demon knight: drawn height u in [0.00, 0.96]; top ~26% [0.71..0.96] is horned skull
      if (u < -0.02 - vPad || u > 0.97 + vPad) return 'miss';
      if (u >= 0.71) {
        if (absPerp <= 0.26 + wPad) return 'head';
        if (u <= 0.76 && absPerp <= 0.44 + wPad) return 'torso';
        return 'miss';
      }
      if (u >= 0.35) {
        return absPerp <= 0.45 + wPad ? 'torso' : 'miss';
      }
      return absPerp <= 0.42 + wPad ? 'legs' : 'miss';
    }

    case 'overlord': {
      // Colossal Overlord Malakor (scale 1.68): top ~26.5% [0.72..0.98] is horned crown & 3 blazing eyes
      if (u < -0.02 - vPad || u > 0.99 + vPad) return 'miss';
      if (u >= 0.72) {
        if (absPerp <= 0.44 + wPad) return 'head';
        if (u <= 0.78 && absPerp <= 0.6 + wPad) return 'torso';
        return 'miss';
      }
      if (u >= 0.36) {
        return absPerp <= 0.6 + wPad ? 'torso' : 'miss';
      }
      return absPerp <= 0.56 + wPad ? 'legs' : 'miss';
    }
  }
}
