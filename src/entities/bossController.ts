import { EnemyArchetype, EnemyEntity, ProjectileKind } from '../types';
import { EnemyManager } from './enemyManager';

export type BossPhase = 1 | 2 | 3;

export interface BossHudInfo {
  visible: boolean;
  name: string;
  phase: BossPhase;
  phaseLabel: string;
  hp: number;
  maxHp: number;
  isDying: boolean;
  /** 0..1 pulsating crimson arena aura during Phase 3 Fury */
  furyPulse: number;
  /** Ambient sector light bias added during Phase 3 Fury */
  ambientBias: number;
}

export interface BossEventHooks {
  onFireProjectile: (
    boss: EnemyEntity,
    kind: ProjectileKind,
    angle: number,
    speed: number,
    damage: number
  ) => void;
  onBossExplosionFx: (x: number, y: number, z: number, isFinalBlast: boolean) => void;
  onBossPhaseRoar?: (phase: BossPhase) => void;
  onToast: (msg: string) => void;
  onBossDefeatedVictory: () => void;
}

const PORTAL_SUMMON_SPOTS: readonly [number, number][] = [
  [6.5, 12.5],
  [25.5, 12.5],
  [6.5, 22.5],
  [25.5, 22.5]
];

const PHASE_LABELS: Record<BossPhase, string> = {
  1: 'FASE I // SOBERANO DEL PORTAL',
  2: 'FASE II // INVOCADOR DIMENSIONAL',
  3: 'FASE III // FURIA ABISAL'
};

/**
 * Multi-Phase Controller for the Final Boss: OVERLORD MALAKOR
 * - Phase 1 (100%-65%): 5-orb infernal fan volleys while patrolling the obsidian cathedral.
 * - Phase 2 (65%-30%): Summons Imp/Spectre reinforcements, faster speed, concentrated lance volley with clear telegraph.
 * - Phase 3 (<30%): Fury Mode with pulsating crimson arena lighting & combined fan + lance barrages.
 * - Spectacular 3.3s multi-explosion death sequence leading to Campaign Victory!
 */
export class BossController {
  private currentPhase: BossPhase = 1;
  private announcedWake = false;
  private summonTimer = 0;
  private volleyCounter = 0;

  // Death sequence state
  private deathSequenceStarted = false;
  private deathElapsed = 0;
  private nextExplosionAt = 0;
  private victoryEmitted = false;

  reset(): void {
    this.currentPhase = 1;
    this.announcedWake = false;
    this.summonTimer = 0;
    this.volleyCounter = 0;
    this.deathSequenceStarted = false;
    this.deathElapsed = 0;
    this.nextExplosionAt = 0;
    this.victoryEmitted = false;
  }

  update(
    dt: number,
    elapsedSeconds: number,
    enemies: EnemyManager,
    playerX: number,
    playerY: number,
    hooks: BossEventHooks,
    sampleFloorZ?: (x: number, y: number) => number
  ): BossHudInfo {
    const boss = enemies.getBoss();
    if (!boss) {
      return {
        visible: false,
        name: 'OVERLORD MALAKOR',
        phase: 1,
        phaseLabel: PHASE_LABELS[1],
        hp: 0,
        maxHp: 1,
        isDying: false,
        furyPulse: 0,
        ambientBias: 0
      };
    }

    if (!this.announcedWake && boss.aiState !== 'IDLE') {
      this.announcedWake = true;
      hooks.onBossPhaseRoar?.(1);
      hooks.onToast('⚠ OVERLORD MALAKOR HA DESPERTADO ⚠');
    }

    // --- SPECTACULAR MULTI-EXPLOSION DEATH SEQUENCE ---
    if (boss.aiState === 'DEAD') {
      if (!this.deathSequenceStarted) {
        this.deathSequenceStarted = true;
        this.deathElapsed = 0;
        this.nextExplosionAt = 0.05;
        hooks.onToast('¡NÚCLEO DE MALAKOR FRACTURADO! COLAPSANDO PORTAL...');

        // Vaporize all remaining summoned minions as Malakor's link shatters!
        for (const minion of enemies.enemies) {
          if (minion.summoned && minion.aiState !== 'DEAD') {
            minion.hp = 0;
            minion.aiState = 'DEAD';
            minion.stateTimer = 0;
            hooks.onBossExplosionFx(minion.x, minion.y, minion.floorZ, false);
          }
        }
      }

      this.deathElapsed += dt;
      if (!this.victoryEmitted && this.deathElapsed >= this.nextExplosionAt && this.deathElapsed < 3.15) {
        this.nextExplosionAt += 0.24;
        const ox = boss.x + (Math.random() - 0.5) * 1.5;
        const oy = boss.y + (Math.random() - 0.5) * 1.5;
        const oz = sampleFloorZ ? sampleFloorZ(ox, oy) : boss.floorZ;
        hooks.onBossExplosionFx(ox, oy, oz, false);
      }

      if (!this.victoryEmitted && this.deathElapsed >= 3.3) {
        this.victoryEmitted = true;
        hooks.onBossExplosionFx(boss.x, boss.y, boss.floorZ, true);
        hooks.onBossDefeatedVictory();
      }

      return {
        visible: true,
        name: 'OVERLORD MALAKOR',
        phase: this.currentPhase,
        phaseLabel: 'COLAPSO DIMENSIONAL EN CURSO',
        hp: 0,
        maxHp: boss.maxHp,
        isDying: true,
        furyPulse: Math.max(0, 0.55 - this.deathElapsed * 0.16),
        ambientBias: Math.round(Math.sin(this.deathElapsed * 24) * 6)
      };
    }

    // --- PHASE TRANSITIONS (100%-65% -> 65%-30% -> <30%) ---
    const hpRatio = boss.hp / boss.maxHp;

    if (hpRatio < 0.65 && this.currentPhase === 1) {
      this.currentPhase = 2;
      boss.speedScale = 1.34;
      boss.cooldownScale = 0.8;
      boss.windupScale = 1.08;
      this.summonReinforcements(enemies, playerX, playerY, 2, hooks, sampleFloorZ);
      this.summonTimer = 11.5;
      hooks.onBossPhaseRoar?.(2);
      hooks.onToast('⚠ MALAKOR FASE II // INVOCANDO REFUERZOS DE LA BRECHA ⚠');
    }

    if (hpRatio < 0.3 && this.currentPhase < 3) {
      this.currentPhase = 3;
      boss.speedScale = 1.58;
      boss.cooldownScale = 0.62;
      boss.windupScale = 0.84;
      this.summonReinforcements(enemies, playerX, playerY, 3, hooks, sampleFloorZ);
      this.summonTimer = 10.0;
      hooks.onBossPhaseRoar?.(3);
      hooks.onToast('⚠ ¡ALERTA CRÍTICA! MALAKOR EN MODO FURIA ABISAL ⚠');
    }

    // Periodic reinforcement waves in Phases 2 & 3 (capped so arena stays fair & fast)
    if (this.currentPhase >= 2 && boss.aiState !== 'IDLE') {
      this.summonTimer -= dt;
      if (this.summonTimer <= 0) {
        this.summonTimer = this.currentPhase === 3 ? 10.5 : 13.0;
        if (enemies.getActiveSummonCount() < 4) {
          this.summonReinforcements(enemies, playerX, playerY, 2, hooks, sampleFloorZ);
        }
      }
    }

    // Phase 3 Fury pulsating red arena lighting
    let furyPulse = 0;
    let ambientBias = 0;
    if (this.currentPhase === 3 && boss.aiState !== 'IDLE') {
      const wave = 0.5 + 0.5 * Math.sin(elapsedSeconds * 5.6);
      furyPulse = 0.1 + wave * 0.22;
      ambientBias = Math.round(-3 + wave * 8);
    }

    return {
      visible: this.announcedWake,
      name: 'OVERLORD MALAKOR',
      phase: this.currentPhase,
      phaseLabel: PHASE_LABELS[this.currentPhase],
      hp: boss.hp,
      maxHp: boss.maxHp,
      isDying: false,
      furyPulse,
      ambientBias
    };
  }

  /** Executes phase-specific projectile patterns when Overlord Malakor completes windup */
  executeBossVolley(
    boss: EnemyEntity,
    angleToTarget: number,
    hooks: Pick<BossEventHooks, 'onFireProjectile'>
  ): void {
    this.volleyCounter++;

    if (this.currentPhase === 1) {
      // Phase 1: 5-orb infernal fan volley
      for (const off of [-0.32, -0.16, 0, 0.16, 0.32]) {
        const kind: ProjectileKind = off === 0 ? 'boss_orb' : 'hell_bolt';
        hooks.onFireProjectile(boss, kind, angleToTarget + off, 10.6, 22);
      }
      return;
    }

    if (this.currentPhase === 2) {
      // Phase 2: Alternates concentrated high-velocity singularity lance & 5-orb wide fan
      if (this.volleyCounter % 2 === 1) {
        for (const off of [-0.045, 0, 0.045]) {
          hooks.onFireProjectile(boss, 'boss_orb', angleToTarget + off, 14.6, 25);
        }
      } else {
        for (const off of [-0.36, -0.18, 0, 0.18, 0.36]) {
          hooks.onFireProjectile(boss, 'hell_bolt', angleToTarget + off, 11.6, 22);
        }
      }
      return;
    }

    // Phase 3 (FURY): Combined wide 7-orb fan + high-speed twin singularity lance!
    for (const off of [-0.45, -0.3, -0.15, 0, 0.15, 0.3, 0.45]) {
      hooks.onFireProjectile(boss, 'hell_bolt', angleToTarget + off, 11.8, 22);
    }
    for (const off of [-0.035, 0.035]) {
      hooks.onFireProjectile(boss, 'boss_orb', angleToTarget + off, 15.2, 26);
    }
  }

  private summonReinforcements(
    enemies: EnemyManager,
    playerX: number,
    playerY: number,
    count: number,
    hooks: Pick<BossEventHooks, 'onBossExplosionFx'>,
    sampleFloorZ?: (x: number, y: number) => number
  ): void {
    for (let i = 0; i < count; i++) {
      const spot = PORTAL_SUMMON_SPOTS[(this.volleyCounter + i) % PORTAL_SUMMON_SPOTS.length];
      // Pick Imp or Floating Spectre
      const arch: EnemyArchetype = i % 2 === 0 ? 'imp' : 'spectre';
      const ang = Math.atan2(playerY - spot[1], playerX - spot[0]);
      const floorZ = sampleFloorZ ? sampleFloorZ(spot[0], spot[1]) : 0;
      enemies.spawnSummonedReinforcement(arch, spot[0], spot[1], ang, floorZ);
      hooks.onBossExplosionFx(spot[0], spot[1], floorZ, false);
    }
  }
}
