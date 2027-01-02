import { World } from '../engine/world';
import { EnemyArchetype, EnemyEntity, PlayerState, ProjectileKind } from '../types';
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
  /** Ambient sector light bias added during Phase 3 Fury or negative blackout strobe during Penumbra */
  ambientBias: number;
  /** Optional 0..1 tactical flashlight multiplier during Phase 3 Penumbra Stalking */
  flashlightScale?: number;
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
  onSeismicTelegraph?: (duration: number, intensity: number) => void;
  onShockwaveUnleashed?: (x: number, y: number, z: number) => void;
  onPenumbraRepositionFx?: (
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number
  ) => void;
  onToast: (msg: string) => void;
  onBossDefeatedVictory: () => void;
}

const PORTAL_SUMMON_SPOTS: readonly [number, number][] = [
  [6.5, 12.5],
  [25.5, 12.5],
  [6.5, 22.5],
  [25.5, 22.5]
];

const PENUMBRA_AMBUSH_VANTAGES: readonly [number, number][] = [
  [16.0, 9.5],
  [16.0, 21.5],
  [12.5, 12.5],
  [19.5, 12.5],
  [12.5, 18.5],
  [19.5, 18.5],
  [16.0, 15.5]
];

const PHASE_LABELS: Record<BossPhase, string> = {
  1: 'FASE I // SOBERANO DE LA BRECHA',
  2: 'FASE II // ARQUITECTO DE OBSIDIANA',
  3: 'FASE III // PESADILLA ABISAL'
};

/**
 * Multi-Phase Survival-Horror Controller for Final Boss: OVERLORD MALAKOR
 * - Phase 1 (100%-65%): Slow, devastating 5-orb volleys + Seismic Fracture (`~1.72s` telegraph -> `-1.1` magma chasms).
 * - Phase 2 (65%-30%): Summons reinforcements, raises & detonates 3D Obsidian Monoliths, and unleashes
 *   Abyssal Shockwaves (`floorHeight <= 0.15`) forcing vertical combat on the Cathedral staircases & balconies.
 * - Phase 3 (<30%): Penumbra Stalking (stroboscopic blackout reposition with directional roar + lethal fan salvo
 *   + fresh floor fractures) alongside combined abyssal pressure.
 */
export class BossController {
  private currentPhase: BossPhase = 1;
  private announcedWake = false;
  private summonTimer = 0;
  private volleyCounter = 0;

  // Dynamic 3D Arena Special Attack Timers
  private seismicTimer = 4.6;
  private monolithTimer = 5.4;
  private shockwaveTimer = 8.8;
  private shockwaveChargeTimer = 0;
  private penumbraCooldown = 14.5;
  private penumbraTimer = 0;
  private penumbraActive = false;
  private penumbraDidTeleport = false;
  private specialGapTimer = 0;
  private readonly scratchCells: [number, number][] = [];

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
    this.seismicTimer = 4.6;
    this.monolithTimer = 5.4;
    this.shockwaveTimer = 8.8;
    this.shockwaveChargeTimer = 0;
    this.penumbraCooldown = 14.5;
    this.penumbraTimer = 0;
    this.penumbraActive = false;
    this.penumbraDidTeleport = false;
    this.specialGapTimer = 0;
    this.scratchCells.length = 0;
    this.deathSequenceStarted = false;
    this.deathElapsed = 0;
    this.nextExplosionAt = 0;
    this.victoryEmitted = false;
  }

  update(
    dt: number,
    elapsedSeconds: number,
    enemies: EnemyManager,
    player: PlayerState,
    world: World,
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
        ambientBias: 0,
        flashlightScale: 1
      };
    }

    const playerX = player.x;
    const playerY = player.y;

    if (!this.announcedWake && boss.aiState !== 'IDLE') {
      this.announcedWake = true;
      this.seismicTimer = 4.2;
      hooks.onBossPhaseRoar?.(1);
      hooks.onToast('⚠ OVERLORD MALAKOR HA DESPERTADO ⚠');
    }

    // --- SPECTACULAR MULTI-EXPLOSION DEATH SEQUENCE ---
    if (boss.aiState === 'DEAD') {
      if (!this.deathSequenceStarted) {
        this.deathSequenceStarted = true;
        this.deathElapsed = 0;
        this.nextExplosionAt = 0.05;
        this.shockwaveChargeTimer = 0;
        this.penumbraActive = false;
        world.triggerMonolithDetonationTelegraph(0.55);
        hooks.onToast('¡NÚCLEO DE MALAKOR FRACTURADO! COLAPSANDO PORTAL...');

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
        ambientBias: Math.round(Math.sin(this.deathElapsed * 24) * 6),
        flashlightScale: 1
      };
    }

    // --- PHASE TRANSITIONS (100%-65% -> 65%-30% -> <30%) ---
    const hpRatio = boss.hp / boss.maxHp;

    if (hpRatio < 0.65 && this.currentPhase === 1) {
      this.currentPhase = 2;
      boss.speedScale = 1.22;
      boss.cooldownScale = 0.85;
      boss.windupScale = 1.02;
      this.summonReinforcements(enemies, playerX, playerY, 2, hooks, sampleFloorZ);
      this.summonTimer = 14.5;
      this.monolithTimer = 1.8;
      this.shockwaveTimer = 5.6;
      hooks.onBossPhaseRoar?.(2);
      hooks.onToast('⚠ FASE II // MALAKOR ELEVA MONOLITOS DE OBSIDIANA ⚠');
    }

    if (hpRatio < 0.3 && this.currentPhase < 3) {
      this.currentPhase = 3;
      boss.speedScale = 1.38;
      boss.cooldownScale = 0.74;
      boss.windupScale = 0.9;
      if (enemies.getActiveSummonCount() < 2) {
        this.summonReinforcements(enemies, playerX, playerY, 2, hooks, sampleFloorZ);
      }
      this.summonTimer = 13.5;
      this.beginPenumbraStalking(hooks);
    }

    if (boss.aiState !== 'IDLE' && !player.isDead) {
      this.specialGapTimer = Math.max(0, this.specialGapTimer - dt);

      // 1. Phase 3 Penumbra Stalking Sequence (Stroboscopic Blackout + Reposition + Fan Barrage + Floor Rupture)
      if (this.penumbraActive) {
        this.updatePenumbraStalking(dt, boss, player, world, hooks);
      } else {
        // 2. Active Abyssal Shockwave Pre-Slam Charge (`1.85s` warning to climb staircases!)
        if (this.shockwaveChargeTimer > 0) {
          this.shockwaveChargeTimer -= dt;
          boss.velX *= Math.max(0, 1 - dt * 8);
          boss.velY *= Math.max(0, 1 - dt * 8);

          if (this.shockwaveChargeTimer <= 0) {
            this.shockwaveChargeTimer = 0;
            const originX = Math.max(12.2, Math.min(19.8, boss.x));
            const originY = Math.max(9.2, Math.min(21.8, boss.y));
            world.spawnAbyssalShockwave(originX, originY, 0.0, 16.5, 4.35, 48, 0.15);
            hooks.onShockwaveUnleashed?.(originX, originY, 0.0);
            this.specialGapTimer = 2.6;
          }
        } else {
          this.updateArenaSpecialAttacks(dt, boss, player, enemies, world, hooks, sampleFloorZ);
        }
      }
    }

    // Atmosphere & Lighting Modulation (Phase 3 Penumbra Blackout Strobe vs Crimson Fury Pulse)
    let furyPulse = 0;
    let ambientBias = 0;
    let flashlightScale = 1.0;

    if (this.penumbraActive) {
      const strobeWave =
        Math.sin(elapsedSeconds * 31.0) + 0.65 * Math.cos(elapsedSeconds * 53.0);
      const flashBeat = strobeWave > 0.78;
      ambientBias = flashBeat ? -7 : -19;
      furyPulse = flashBeat ? 0.36 : 0.06;
      flashlightScale = flashBeat ? 0.76 : 0.34;
    } else if (this.shockwaveChargeTimer > 0) {
      const chargeT = 1.0 - this.shockwaveChargeTimer / 1.85;
      furyPulse = 0.16 + chargeT * 0.28;
      ambientBias = Math.round(chargeT * 6);
    } else if (this.currentPhase === 3 && boss.aiState !== 'IDLE') {
      const wave = 0.5 + 0.5 * Math.sin(elapsedSeconds * 4.8);
      furyPulse = 0.12 + wave * 0.22;
      ambientBias = Math.round(-4 + wave * 8);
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
      ambientBias,
      flashlightScale
    };
  }

  private updateArenaSpecialAttacks(
    dt: number,
    boss: EnemyEntity,
    player: PlayerState,
    enemies: EnemyManager,
    world: World,
    hooks: BossEventHooks,
    sampleFloorZ?: (x: number, y: number) => number
  ): void {
    // Periodic reinforcement waves in Phases 2 & 3 (strictly capped at <= 3 so combat stays tactical)
    if (this.currentPhase >= 2) {
      this.summonTimer -= dt;
      if (this.summonTimer <= 0) {
        this.summonTimer = this.currentPhase === 3 ? 13.5 : 16.0;
        if (enemies.getActiveSummonCount() < 3) {
          this.summonReinforcements(enemies, player.x, player.y, 1, hooks, sampleFloorZ);
        }
      }
    }

    // Phase 3 Periodic Penumbra Stalking
    if (this.currentPhase === 3) {
      this.penumbraCooldown -= dt;
      if (this.penumbraCooldown <= 0 && this.specialGapTimer <= 0) {
        this.penumbraCooldown = 16.0;
        this.beginPenumbraStalking(hooks);
        return;
      }
    }

    // Attack 3: Abyssal Shockwave (Phase 2 & 3 — forces climbing staircases & elevated platforms)
    if (this.currentPhase >= 2) {
      this.shockwaveTimer -= dt;
      if (this.shockwaveTimer <= 0 && this.specialGapTimer <= 0) {
        this.shockwaveTimer = this.currentPhase === 3 ? 12.8 : 15.2;
        this.shockwaveChargeTimer = 1.85;
        this.specialGapTimer = 3.2;
        hooks.onBossPhaseRoar?.(this.currentPhase);
        hooks.onSeismicTelegraph?.(1.85, 1.0);
        hooks.onToast('⚠ ONDA ABISAL — ¡SUBE A LAS ESCALINATAS Y PLATAFORMAS! ⚠');
        return;
      }
    }

    // Attack 2: 3D Obsidian Monoliths (Phase 2 & 3 — line-of-sight blocking & shrapnel detonation)
    if (this.currentPhase >= 2) {
      this.monolithTimer -= dt;
      if (this.monolithTimer <= 0 && this.specialGapTimer <= 0) {
        const activeMonoliths = world.getActiveMonolithCount();
        if (activeMonoliths >= 2) {
          // Command active monoliths to overload and detonate into 3D obsidian shrapnel!
          const detCount = world.triggerMonolithDetonationTelegraph(1.32);
          if (detCount > 0) {
            this.monolithTimer = this.currentPhase === 3 ? 7.8 : 9.6;
            this.specialGapTimer = 2.0;
            hooks.onSeismicTelegraph?.(1.25, 0.78);
            hooks.onToast('⚠ ¡MONOLITOS DE OBSIDIANA EN SOBRECARGA! ⚠');
            return;
          }
        } else {
          const spawned = this.castObsidianMonoliths(boss, player, world);
          this.monolithTimer = spawned > 0 ? (this.currentPhase === 3 ? 8.2 : 10.2) : 3.5;
          if (spawned > 0) {
            this.specialGapTimer = 2.1;
            hooks.onSeismicTelegraph?.(1.48, 0.82);
            hooks.onToast('⚠ EMERGEN MONOLITOS DE OBSIDIANA ⚠');
            return;
          }
        }
      }
    }

    // Attack 1: Seismic Fracture (Phase 1, 2 & 3 — `~1.72s` telegraph -> `-1.1` magma chasms)
    this.seismicTimer -= dt;
    if (this.seismicTimer <= 0 && this.specialGapTimer <= 0) {
      const count = this.castSeismicFracture(boss, player, world);
      this.seismicTimer =
        count > 0
          ? this.currentPhase === 1
            ? 8.8
            : this.currentPhase === 2
              ? 9.4
              : 8.2
          : 2.8;
      if (count > 0) {
        this.specialGapTimer = 2.2;
        hooks.onSeismicTelegraph?.(1.72, 0.92);
        hooks.onToast('⚠ FRACTURA SÍSMICA — ¡EL SUELO SE QUIEBRA! ⚠');
      }
    }
  }

  private beginPenumbraStalking(hooks: BossEventHooks): void {
    this.penumbraActive = true;
    this.penumbraTimer = 0;
    this.penumbraDidTeleport = false;
    this.shockwaveChargeTimer = 0;
    this.penumbraCooldown = 16.5;
    this.specialGapTimer = 3.2;
    hooks.onBossPhaseRoar?.(3);
    hooks.onSeismicTelegraph?.(1.5, 0.85);
    hooks.onToast('⚠ ¡ACECHO EN PENUMBRA! MALAKOR SE OCULTA EN LA OSCURIDAD ⚠');
  }

  private updatePenumbraStalking(
    dt: number,
    boss: EnemyEntity,
    player: PlayerState,
    world: World,
    hooks: BossEventHooks
  ): void {
    this.penumbraTimer += dt;
    boss.velX *= Math.max(0, 1 - dt * 10);
    boss.velY *= Math.max(0, 1 - dt * 10);

    // Mid-blackout reposition + directional abyssal roar from new ambush angle!
    if (!this.penumbraDidTeleport && this.penumbraTimer >= 0.58) {
      this.penumbraDidTeleport = true;
      const prevX = boss.x;
      const prevY = boss.y;
      const prevZ = boss.floorZ;

      let bestSpot: [number, number] | null = null;
      let bestScore = -1e9;
      const shift = world.map.widthShift;

      for (let i = 0; i < PENUMBRA_AMBUSH_VANTAGES.length; i++) {
        const cand = PENUMBRA_AMBUSH_VANTAGES[i];
        const gx = cand[0] | 0;
        const gy = cand[1] | 0;
        const idx = (gy << shift) + gx;
        if (world.getDynamicMutationAt(idx) !== undefined) continue;
        if (world.isWallOrClosedDoor(gx, gy)) continue;

        const dToPlayer = Math.hypot(cand[0] - player.x, cand[1] - player.y);
        const dFromPrev = Math.hypot(cand[0] - prevX, cand[1] - prevY);
        if (dToPlayer < 5.4) continue;

        // Prefer a dramatic new flank ~7.5..12.5m from player and far from old spot
        const idealDistBias = -Math.abs(dToPlayer - 9.5) * 1.4;
        const score = dFromPrev * 1.25 + idealDistBias;
        if (score > bestScore) {
          bestScore = score;
          bestSpot = [cand[0], cand[1]];
        }
      }

      if (bestSpot) {
        const newZ = Math.max(0, world.getFloorHeight(bestSpot[0], bestSpot[1]));
        boss.x = bestSpot[0];
        boss.y = bestSpot[1];
        boss.floorZ = newZ;
        boss.zOffset = newZ;
        boss.vz = 0;
        boss.angle = Math.atan2(player.y - boss.y, player.x - boss.x);
        hooks.onPenumbraRepositionFx?.(prevX, prevY, prevZ, boss.x, boss.y, newZ);
      }
      hooks.onBossPhaseRoar?.(3);
    }

    // Climax: emerge from darkness unleashing slow, devastating wide fan volley + fresh seismic floor fracture!
    if (this.penumbraTimer >= 1.58) {
      this.penumbraActive = false;
      this.penumbraTimer = 0;
      const aimAngle = Math.atan2(player.y - boss.y, player.x - boss.x);
      boss.angle = aimAngle;
      boss.aiState = 'CHASE';
      boss.attackCooldown = 1.65;

      for (const off of [-0.52, -0.39, -0.26, -0.13, 0, 0.13, 0.26, 0.39, 0.52]) {
        hooks.onFireProjectile(boss, 'hell_bolt', aimAngle + off, 5.9, 44);
      }
      for (const off of [-0.07, 0.07]) {
        hooks.onFireProjectile(boss, 'boss_orb', aimAngle + off, 7.4, 52);
      }

      const fractured = this.castSeismicFracture(boss, player, world);
      if (fractured > 0) {
        hooks.onSeismicTelegraph?.(1.72, 0.95);
      }
    }
  }

  /** Builds phase-appropriate tectonic fault lines / crosses across the central 0.0 cathedral floor */
  private castSeismicFracture(boss: EnemyEntity, player: PlayerState, world: World): number {
    this.scratchCells.length = 0;

    // Anchor target inside the central lower pit [11..20] x [8..23] along the player's combat lane
    const targetX = Math.max(12, Math.min(19, Math.round(player.x)));
    const targetY = Math.max(8, Math.min(22, Math.round(player.y)));

    if (this.currentPhase === 1) {
      // Phase 1: 5-cell fault line extending from Malakor toward the player's lane
      const dx = player.x - boss.x;
      const dy = player.y - boss.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      for (let step = 2; step <= 8 && this.scratchCells.length < 5; step++) {
        const gx = Math.round(boss.x + ux * step - 0.5);
        const gy = Math.round(boss.y + uy * step - 0.5);
        this.pushUniqueScratchCell(gx, gy);
      }
      // Fallback horizontal/vertical fault across target lane if player is on high balcony
      if (this.scratchCells.length < 3) {
        for (let k = -2; k <= 2; k++) {
          this.pushUniqueScratchCell(targetX + k, targetY);
        }
      }
    } else if (this.currentPhase === 2) {
      // Phase 2: 7-cell Tectonic Cross (`+`) fracturing the central combat lane
      let cx = targetX;
      let cy = targetY;
      // Offset away from the raised 0.24 central dais [14..17, 14..17] onto 0.0 floor
      if (cx >= 14 && cx <= 17 && cy >= 14 && cy <= 17) {
        cy = player.y < 15.5 ? 11 : 20;
      }
      this.pushUniqueScratchCell(cx, cy);
      this.pushUniqueScratchCell(cx - 1, cy);
      this.pushUniqueScratchCell(cx + 1, cy);
      this.pushUniqueScratchCell(cx - 2, cy);
      this.pushUniqueScratchCell(cx + 2, cy);
      this.pushUniqueScratchCell(cx, cy - 1);
      this.pushUniqueScratchCell(cx, cy + 1);
    } else {
      // Phase 3: 8-cell Abyssal X / Twin Fault Line tearing across the arena
      let cy = targetY;
      if (cy >= 14 && cy <= 17) {
        cy = player.y < 15.5 ? 10 : 21;
      }
      for (let gx = 12; gx <= 19; gx++) {
        if (gx === 15 || gx === 16) continue; // Leave a narrow tactical gap to reward reading!
        this.pushUniqueScratchCell(gx, cy);
      }
      this.pushUniqueScratchCell(targetX, cy - 1);
      this.pushUniqueScratchCell(targetX, cy + 1);
    }

    const maxActive = this.currentPhase === 1 ? 14 : this.currentPhase === 2 ? 17 : 20;
    return world.telegraphSeismicFissure(
      this.scratchCells,
      player.x,
      player.y,
      boss.x,
      boss.y,
      1.72,
      maxActive
    );
  }

  /** Selects 2–3 tactical positions to raise 3D Obsidian Monoliths cutting firing lanes */
  private castObsidianMonoliths(boss: EnemyEntity, player: PlayerState, world: World): number {
    this.scratchCells.length = 0;

    const midX = boss.x + (player.x - boss.x) * 0.52;
    const midY = boss.y + (player.y - boss.y) * 0.52;
    const cx = Math.max(12, Math.min(19, midX | 0));
    const cy = Math.max(8, Math.min(22, midY | 0));

    const dx = player.x - boss.x;
    const dy = player.y - boss.y;
    const len = Math.hypot(dx, dy) || 1;
    const perpX = Math.round(-dy / len);
    const perpY = Math.round(dx / len);

    this.pushUniqueScratchCell(cx, cy);
    this.pushUniqueScratchCell(cx + perpX * 2, cy + perpY * 2);
    this.pushUniqueScratchCell(cx - perpX * 2, cy - perpY * 2);
    if (this.currentPhase === 3) {
      this.pushUniqueScratchCell(
        Math.max(12, Math.min(19, (player.x | 0) + perpX)),
        Math.max(8, Math.min(22, (player.y | 0) + perpY))
      );
    }

    // Cap batch to 3 monoliths max
    if (this.scratchCells.length > 3) {
      this.scratchCells.length = 3;
    }

    return world.telegraphObsidianMonoliths(
      this.scratchCells,
      player.x,
      player.y,
      boss.x,
      boss.y,
      1.48,
      1.58,
      this.currentPhase === 3 ? 6.8 : 8.2
    );
  }

  private pushUniqueScratchCell(gx: number, gy: number): void {
    if (gx < 11 || gx > 20 || gy < 7 || gy > 23) return;
    for (let i = 0; i < this.scratchCells.length; i++) {
      if (this.scratchCells[i][0] === gx && this.scratchCells[i][1] === gy) return;
    }
    this.scratchCells.push([gx, gy]);
  }

  /**
   * Executes phase-specific projectile patterns when Overlord Malakor completes windup.
   * Projectiles travel at slow, legible survival-horror speeds (illuminating 3D hallways)
   * while hitting with devastating lethality!
   */
  executeBossVolley(
    boss: EnemyEntity,
    angleToTarget: number,
    hooks: Pick<BossEventHooks, 'onFireProjectile'>
  ): void {
    this.volleyCounter++;

    if (this.currentPhase === 1) {
      // Phase 1: Slow, readable, high-lethality 5-orb infernal fan volley
      for (const off of [-0.34, -0.17, 0, 0.17, 0.34]) {
        const kind: ProjectileKind = off === 0 ? 'boss_orb' : 'hell_bolt';
        hooks.onFireProjectile(boss, kind, angleToTarget + off, 6.05, off === 0 ? 48 : 42);
      }
      return;
    }

    if (this.currentPhase === 2) {
      // Phase 2: Alternates heavy 3-orb singularity lance & wide 5-orb fan
      if (this.volleyCounter % 2 === 1) {
        for (const off of [-0.055, 0, 0.055]) {
          hooks.onFireProjectile(boss, 'boss_orb', angleToTarget + off, 8.15, 50);
        }
      } else {
        for (const off of [-0.38, -0.19, 0, 0.19, 0.38]) {
          hooks.onFireProjectile(boss, 'hell_bolt', angleToTarget + off, 6.45, 44);
        }
      }
      return;
    }

    // Phase 3 (NIGHTMARE FURY): Wide 7-orb fan + twin heavy singularity orbs (still legible & dodgeable!)
    for (const off of [-0.46, -0.31, -0.16, 0, 0.16, 0.31, 0.46]) {
      hooks.onFireProjectile(boss, 'hell_bolt', angleToTarget + off, 6.65, 44);
    }
    for (const off of [-0.045, 0.045]) {
      hooks.onFireProjectile(boss, 'boss_orb', angleToTarget + off, 8.45, 52);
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
      const arch: EnemyArchetype = i % 2 === 0 ? 'imp' : 'spectre';
      const ang = Math.atan2(playerY - spot[1], playerX - spot[0]);
      const floorZ = sampleFloorZ ? sampleFloorZ(spot[0], spot[1]) : 0;
      enemies.spawnSummonedReinforcement(arch, spot[0], spot[1], ang, floorZ);
      hooks.onBossExplosionFx(spot[0], spot[1], floorZ, false);
    }
  }
}
