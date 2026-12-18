import {
  ENEMY_FRAMES_PER_ARCHETYPE,
  EnemyAnimOffset,
  EnemyArchetype,
  EnemyArchetypeSpec,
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
    windupSec: 0.36, // Clear visual red-orange laser telegraph before hitscan shot!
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
    speed: 4.15, // Fast aggressive melee charger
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
  }
};

export function getEnemySpriteId(archetype: EnemyArchetype, anim: EnemyAnimOffset): SpriteId {
  const block = ENEMY_SPECS[archetype].spriteBlockIndex;
  return (SpriteId.ENEMY_SPRITE_BASE + block * ENEMY_FRAMES_PER_ARCHETYPE + anim) as SpriteId;
}
