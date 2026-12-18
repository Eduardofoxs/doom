import { FirstPersonWeaponRenderer } from '../assets/weaponSprites';
import { CombatManager } from '../combat/combatManager';
import { EnemyManager } from '../entities/enemyManager';
import { InputManager } from '../input/inputManager';
import { RenderTelemetry, ResolutionMode } from '../types';
import { Player } from './player';
import { Raycaster } from './raycaster';
import { World } from './world';

const SHORT_AXIS_TARGETS: Record<Exclude<ResolutionMode, 'auto'>, number> = {
  high: 380,
  retro: 270,
  performance: 196
};

const AUTO_BASE_SHORT_AXIS = 288;

export interface GameLoopCallbacks {
  onTelemetry?: (telemetry: RenderTelemetry) => void;
  onFrameHudSync?: () => void;
  onHudMessage?: (message: string) => void;
}

export class GameLoop {
  private readonly canvas: HTMLCanvasElement;
  private readonly world: World;
  private readonly player: Player;
  private readonly enemies: EnemyManager;
  private readonly combat: CombatManager;
  private readonly raycaster: Raycaster;
  private readonly weaponRenderer: FirstPersonWeaponRenderer;
  private readonly input: InputManager;
  private readonly callbacks: GameLoopCallbacks;

  private running = false;
  private rafId = 0;
  private lastTimestamp = 0;
  private elapsedSeconds = 0;

  // Dynamic resolution & telemetry state
  private resolutionMode: ResolutionMode;
  private autoScale = 1.0;
  private frameCounter = 0;
  private fpsAccumTime = 0;
  private currentFps = 60;
  private smoothFrameMs = 16.6;
  private cooldownFrames = 0;

  constructor(
    canvas: HTMLCanvasElement,
    world: World,
    player: Player,
    enemies: EnemyManager,
    combat: CombatManager,
    raycaster: Raycaster,
    weaponRenderer: FirstPersonWeaponRenderer,
    input: InputManager,
    callbacks: GameLoopCallbacks = {}
  ) {
    this.canvas = canvas;
    this.world = world;
    this.player = player;
    this.enemies = enemies;
    this.combat = combat;
    this.raycaster = raycaster;
    this.weaponRenderer = weaponRenderer;
    this.input = input;
    this.callbacks = callbacks;
    this.resolutionMode = input.getSettings().resolutionScaleMode;

    this.applyViewportResolution();
    window.addEventListener('resize', () => this.applyViewportResolution());
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.applyViewportResolution(), 60);
    });

    // Quick instant retry hotkey [R] on PC when player is dead (zero touch/mouse interference!)
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyR' && !e.repeat && this.player.state.isDead) {
        e.preventDefault();
        this.restartMission();
      }
    });
  }

  /** Resets player, doors, pickups, barrels, weapons & all 30 enemies instantaneously without page reload */
  restartMission(): void {
    const map = this.world.map;
    this.world.reset();
    this.player.reset(map.spawnX, map.spawnY, map.spawnAngle);
    this.enemies.reset(map.enemies);
    this.combat.reset(map);
    this.callbacks.onFrameHudSync?.();
    this.callbacks.onHudMessage?.('MISIÓN REINICIADA // SECTOR B-4');

    if (this.input.getMode() === 'pc') {
      this.input.requestPointerLock();
    }
  }

  setResolutionMode(mode: ResolutionMode): void {
    this.resolutionMode = mode;
    this.autoScale = 1.0;
    this.input.updateSettings({ resolutionScaleMode: mode });
    this.applyViewportResolution();
  }

  getResolutionMode(): ResolutionMode {
    return this.resolutionMode;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;

    const rawDtMs = now - this.lastTimestamp;
    this.lastTimestamp = now;

    const dt = Math.min(0.05, Math.max(0.0001, rawDtMs * 0.001));
    this.elapsedSeconds += dt;

    const frameStart = performance.now();

    // 1. Poll dual PC/Mobile controls
    const inputSnap = this.input.poll(dt);

    // 2. Update Player physics, sliding wall + barrel + enemy collision & death camera collapse
    const worldMsg = this.player.update(dt, inputSnap, this.world, (state) =>
      this.combat.resolveEntityCollisions(state)
    );
    if (worldMsg) {
      this.callbacks.onHudMessage?.(worldMsg);
    }

    // 3. Update Combat & Enemy AI State Machines
    const combatMsg = this.combat.update(
      dt,
      this.elapsedSeconds,
      inputSnap,
      this.player.state,
      this.world
    );
    if (combatMsg) {
      this.callbacks.onHudMessage?.(combatMsg);
    }

    // 4. Update World sliding doors
    this.world.update(dt, this.player.state.x, this.player.state.y);

    // 5. Render 2.5D scene + dynamic lights + Z-buffered enemies, corpses, barrels, pickups & particles
    this.raycaster.render(
      this.world,
      this.player.state,
      this.elapsedSeconds,
      this.combat.getBillboards(),
      this.combat.particles.pool,
      this.combat.getDynamicLights()
    );

    // 6. Render crisp procedural first-person weapon viewmodel (lowers smoothly on death)
    if (this.combat.weaponState.switchOffset < 0.99) {
      this.weaponRenderer.render(
        this.raycaster.getContext(),
        this.raycaster.getWidth(),
        this.raycaster.getHeight(),
        this.player.state,
        this.combat.weaponState,
        this.elapsedSeconds
      );
    }

    // 7. Sync HUD counters, directional damage flashes & death screen
    this.callbacks.onFrameHudSync?.();

    const workMs = performance.now() - frameStart;
    this.updateTelemetryAndDynamicScale(rawDtMs, workMs);

    this.rafId = requestAnimationFrame(this.tick);
  };

  private updateTelemetryAndDynamicScale(rawDtMs: number, workMs: number): void {
    if (rawDtMs > 0 && rawDtMs < 250) {
      this.smoothFrameMs = this.smoothFrameMs * 0.9 + rawDtMs * 0.1;
    }

    this.frameCounter++;
    this.fpsAccumTime += rawDtMs;

    if (this.resolutionMode === 'auto') {
      if (this.cooldownFrames > 0) {
        this.cooldownFrames--;
      } else if (this.smoothFrameMs > 18.4 && this.autoScale > 0.6) {
        this.autoScale = Math.max(0.6, +(this.autoScale - 0.1).toFixed(2));
        this.applyViewportResolution();
        this.cooldownFrames = 45;
      } else if (this.smoothFrameMs < 14.5 && workMs < 7.5 && this.autoScale < 1.05) {
        this.autoScale = Math.min(1.05, +(this.autoScale + 0.08).toFixed(2));
        this.applyViewportResolution();
        this.cooldownFrames = 90;
      }
    }

    if (this.fpsAccumTime >= 250) {
      this.currentFps = Math.round((this.frameCounter * 1000) / this.fpsAccumTime);
      this.frameCounter = 0;
      this.fpsAccumTime = 0;

      this.callbacks.onTelemetry?.({
        fps: this.currentFps,
        frameTimeMs: this.smoothFrameMs,
        internalWidth: this.raycaster.getWidth(),
        internalHeight: this.raycaster.getHeight(),
        resolutionScale: this.autoScale,
        resolutionMode: this.resolutionMode,
        zoneName: this.world.getZoneName(this.player.state.x, this.player.state.y),
        enemiesKilled: this.enemies.getKilledCount(),
        enemiesTotal: this.enemies.getTotalCount()
      });
    }
  }

  private applyViewportResolution(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(240, rect.width || window.innerWidth);
    const cssH = Math.max(240, rect.height || window.innerHeight);
    const aspect = cssW / cssH;

    const targetShortAxis =
      this.resolutionMode === 'auto'
        ? Math.round(AUTO_BASE_SHORT_AXIS * this.autoScale)
        : SHORT_AXIS_TARGETS[this.resolutionMode];

    let internalW: number;
    let internalH: number;

    if (aspect >= 1) {
      internalH = targetShortAxis;
      internalW = Math.round(targetShortAxis * aspect);
    } else {
      internalW = targetShortAxis;
      internalH = Math.round(targetShortAxis / aspect);
    }

    internalW = (internalW >> 1) << 1;
    internalH = (internalH >> 1) << 1;

    this.raycaster.resize(internalW, internalH);
  }
}
