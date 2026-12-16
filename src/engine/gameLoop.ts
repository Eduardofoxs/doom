import { RenderTelemetry, ResolutionMode } from '../types';
import { InputManager } from '../input/inputManager';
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
  onHudMessage?: (message: string) => void;
}

export class GameLoop {
  private readonly canvas: HTMLCanvasElement;
  private readonly world: World;
  private readonly player: Player;
  private readonly raycaster: Raycaster;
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
    raycaster: Raycaster,
    input: InputManager,
    callbacks: GameLoopCallbacks = {}
  ) {
    this.canvas = canvas;
    this.world = world;
    this.player = player;
    this.raycaster = raycaster;
    this.input = input;
    this.callbacks = callbacks;
    this.resolutionMode = input.getSettings().resolutionScaleMode;

    this.applyViewportResolution();
    window.addEventListener('resize', () => this.applyViewportResolution());
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.applyViewportResolution(), 60);
    });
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

    // Clamp deltaTime to max 50ms (20 FPS floor) so tab switching never causes tunneling
    const dt = Math.min(0.05, Math.max(0.0001, rawDtMs * 0.001));
    this.elapsedSeconds += dt;

    const frameStart = performance.now();

    // 1. Poll dual PC/Mobile controls
    const inputSnap = this.input.poll(dt);

    // 2. Update Player physics, sliding collision, sprint & interactions
    const hudMsg = this.player.update(dt, inputSnap, this.world);
    if (hudMsg && this.callbacks.onHudMessage) {
      this.callbacks.onHudMessage(hudMsg);
    }

    // 3. Update World state (sliding blast doors)
    this.world.update(dt, this.player.state.x, this.player.state.y);

    // 4. Render 2.5D raycasted scene to pixel buffer
    this.raycaster.render(this.world, this.player.state, this.elapsedSeconds);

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

    // Evaluate dynamic resolution adjustment in AUTO mode
    if (this.resolutionMode === 'auto') {
      if (this.cooldownFrames > 0) {
        this.cooldownFrames--;
      } else if (this.smoothFrameMs > 18.4 && this.autoScale > 0.6) {
        // Frame rate dipping under ~54 FPS -> reduce internal resolution to lock 60 FPS
        this.autoScale = Math.max(0.6, +(this.autoScale - 0.1).toFixed(2));
        this.applyViewportResolution();
        this.cooldownFrames = 45;
      } else if (this.smoothFrameMs < 14.5 && workMs < 7.5 && this.autoScale < 1.05) {
        // Plenty of CPU/GPU headroom -> restore crispness smoothly
        this.autoScale = Math.min(1.05, +(this.autoScale + 0.08).toFixed(2));
        this.applyViewportResolution();
        this.cooldownFrames = 90;
      }
    }

    // Emit HUD telemetry 4 times per second to avoid DOM overhead
    if (this.fpsAccumTime >= 250) {
      this.currentFps = Math.round((this.frameCounter * 1000) / this.fpsAccumTime);
      this.frameCounter = 0;
      this.fpsAccumTime = 0;

      if (this.callbacks.onTelemetry) {
        this.callbacks.onTelemetry({
          fps: this.currentFps,
          frameTimeMs: this.smoothFrameMs,
          internalWidth: this.raycaster.getWidth(),
          internalHeight: this.raycaster.getHeight(),
          resolutionScale: this.autoScale,
          resolutionMode: this.resolutionMode,
          zoneName: this.world.getZoneName(this.player.state.x, this.player.state.y)
        });
      }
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
      // Landscape (PC or rotated Mobile)
      internalH = targetShortAxis;
      internalW = Math.round(targetShortAxis * aspect);
    } else {
      // Portrait Mobile
      internalW = targetShortAxis;
      internalH = Math.round(targetShortAxis / aspect);
    }

    // Align width to even integer for crisp center crosshair alignment
    internalW = (internalW >> 1) << 1;
    internalH = (internalH >> 1) << 1;

    this.raycaster.resize(internalW, internalH);
  }
}
