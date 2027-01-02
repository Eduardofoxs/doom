import { ProceduralSoundEngine } from '../audio/soundEngine';
import { CombatManager } from '../combat/combatManager';
import { EnemyManager } from '../entities/enemyManager';
import {
  InputManager,
  mapPixelRatioToLegacyResolutionMode
} from '../input/inputManager';
import {
  CampaignManager,
  CampaignVictorySummary,
  SectorStatsSummary
} from '../levels/campaignManager';
import { BossCinematicDirector } from '../story/bossCinematic';
import { MateoRadioDirector, RadioTransmission } from '../story/radioStory';
import {
  ControlSettings,
  DifficultyLevel,
  InteractionFocus,
  LevelMap,
  PixelRatioScaleMode,
  RenderTelemetry,
  ResolutionMode,
  TerminalLog,
  WeaponId
} from '../types';
import { DIFFICULTY_PROFILES, SavedCampaignState, SaveSystem } from '../ui/saveSystem';
import { AutomapOverlay } from './automapRenderer';
import { EntityRender3DSource } from './entityModels3d';
import { Player } from './player';
import { ThreeRenderer } from './threeRenderer';
import { World } from './world';

export interface GameLoopCallbacks {
  onTelemetry?: (telemetry: RenderTelemetry) => void;
  onFrameHudSync?: (focus: InteractionFocus | null) => void;
  onHudMessage?: (message: string) => void;
  onTerminalLog?: (log: TerminalLog) => void;
  onRadioTransmission?: (tx: RadioTransmission) => void;
  onClearRadio?: () => void;
  onCinematicModeChange?: (active: boolean) => void;
  onIntermission?: (
    stats: SectorStatsSummary,
    nextBriefing: string,
    onContinue: () => void
  ) => void;
  onCampaignVictory?: (
    summary: CampaignVictorySummary,
    finalScore: number,
    isNewRecord: boolean,
    onNewCampaign: () => void
  ) => void;
  onHideModals?: () => void;
}

export class GameLoop {
  private readonly canvas: HTMLCanvasElement;
  private readonly campaign: CampaignManager;
  private readonly world: World;
  private readonly player: Player;
  private readonly enemies: EnemyManager;
  private readonly combat: CombatManager;
  private readonly renderer: ThreeRenderer;
  private readonly automap: AutomapOverlay;
  private readonly input: InputManager;
  private readonly sound: ProceduralSoundEngine;
  private readonly callbacks: GameLoopCallbacks;
  private readonly radioDirector = new MateoRadioDirector();
  private readonly bossCinematic: BossCinematicDirector;

  private running = false;
  private paused = false;
  private pausedForTransition = false;
  private pendingNextSectorAction: (() => void) | null = null;
  private difficulty: DifficultyLevel;
  private bossCinematicTriggeredThisRun = false;
  private hasSeenBossCinematicEver = false;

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
  private entityRenderSource!: {
    enemies: EnemyManager['enemies'];
    showEnemies: boolean;
    bossHudInfo: CombatManager['bossHudInfo'];
    barrels: ReturnType<CombatManager['getBarrels']>;
    pickups: ReturnType<CombatManager['getPickups']>;
    props: ReturnType<CombatManager['getMapProps']>;
  };

  constructor(
    canvas: HTMLCanvasElement,
    campaign: CampaignManager,
    world: World,
    player: Player,
    enemies: EnemyManager,
    combat: CombatManager,
    renderer: ThreeRenderer,
    automap: AutomapOverlay,
    input: InputManager,
    sound: ProceduralSoundEngine,
    callbacks: GameLoopCallbacks = {}
  ) {
    this.canvas = canvas;
    this.campaign = campaign;
    this.world = world;
    this.player = player;
    this.enemies = enemies;
    this.combat = combat;
    this.renderer = renderer;
    this.automap = automap;
    this.input = input;
    this.sound = sound;
    this.callbacks = callbacks;
    this.entityRenderSource = {
      enemies: enemies.enemies,
      showEnemies: true,
      bossHudInfo: combat.bossHudInfo,
      barrels: combat.getBarrels(),
      pickups: combat.getPickups(),
      props: combat.getMapProps()
    };
    const initSettings = input.getSettings();
    this.resolutionMode = initSettings.resolutionScaleMode;
    this.difficulty = SaveSystem.getPreferredDifficulty();
    this.applyDifficultyProfile(this.difficulty);

    this.input.onSettingsChange((settings) => {
      this.resolutionMode = settings.resolutionScaleMode;
      this.renderer.applyGraphicsSettings(settings);
      this.applyViewportResolution();
      if (this.running && this.paused && !this.bossCinematic.isActive()) {
        this.renderPausedPreviewFrame();
      }
    });

    this.bossCinematic = new BossCinematicDirector(
      canvas.parentElement ?? document.body,
      this.sound,
      {
        onInjectVisorBlood: (drops) => this.combat.injectVisorBloodDrops(drops),
        onStageArenaAftermath: () => this.combat.stageBossCinematicAftermath(this.world),
        onRequestPointerLock: () => {
          if (this.input.getMode() === 'pc' && !this.player.state.isDead) {
            this.input.requestPointerLock();
          }
        },
        onComplete: () => {
          this.combat.weaponState.switchOffset = 0;
          this.input.setCinematicSuspended(false);
          this.callbacks.onCinematicModeChange?.(false);
          this.callbacks.onFrameHudSync?.(null);
        }
      }
    );

    this.applyViewportResolution();
    window.addEventListener('resize', () => this.applyViewportResolution());
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.applyViewportResolution(), 60);
    });

    // Global tactical hotkeys (active ONLY while gameplay session is running and unpaused)
    window.addEventListener('keydown', (e) => {
      if (!this.running || this.paused) return;

      if (e.code === 'Tab' || e.code === 'KeyM') {
        e.preventDefault();
        if (
          !this.pausedForTransition &&
          !this.player.state.isDead &&
          !this.bossCinematic.isActive()
        ) {
          this.automap.toggle();
        }
        return;
      }

      if (e.code === 'KeyR' && !e.repeat && this.player.state.isDead && !this.pausedForTransition) {
        e.preventDefault();
        this.restartMission();
        return;
      }

      if (
        (e.code === 'Enter' || e.code === 'Space') &&
        !e.repeat &&
        this.pausedForTransition &&
        this.pendingNextSectorAction
      ) {
        e.preventDefault();
        const fn = this.pendingNextSectorAction;
        this.pendingNextSectorAction = null;
        fn();
      }
    });
  }

  setDifficulty(diff: DifficultyLevel): void {
    this.difficulty = diff;
    this.applyDifficultyProfile(diff);
  }

  getDifficulty(): DifficultyLevel {
    return this.difficulty;
  }

  private applyDifficultyProfile(diff: DifficultyLevel): void {
    const profile = DIFFICULTY_PROFILES[diff] ?? DIFFICULTY_PROFILES.veteran;
    this.enemies.setDifficulty(profile);
    this.combat.setDifficulty(profile);
  }

  isRunning(): boolean {
    return this.running;
  }

  isPaused(): boolean {
    return this.paused;
  }

  isPausedForTransition(): boolean {
    return this.pausedForTransition;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.bossCinematic.setPaused(paused);
    this.lastTimestamp = performance.now();
  }

  private abortBossCinematicIfActive(): void {
    if (!this.bossCinematic.isActive()) return;
    this.bossCinematic.abortCleanly();
    this.input.setCinematicSuspended(false);
    this.callbacks.onCinematicModeChange?.(false);
  }

  private startBossCinematic(allowInstantSkip: boolean): void {
    this.bossCinematicTriggeredThisRun = true;
    this.hasSeenBossCinematicEver = true;
    this.world.forceOpenDoor(16, 5);
    this.automap.setOpen(false);
    this.callbacks.onClearRadio?.();
    this.callbacks.onCinematicModeChange?.(true);
    this.input.setCinematicSuspended(true);

    const thresholdZ = this.world.getFloorHeight(16.0, 6.25);
    this.bossCinematic.start({
      allowInstantSkip,
      playerState: this.player.state,
      thresholdFloorZ: thresholdZ,
      inputMode: this.input.getMode()
    });
  }

  /** Launches Level 4 and immediately plays the scripted 13s Boss Horror Cinematic (Dev Mode test trigger) */
  launchBossCinematicPreview(): void {
    this.abortBossCinematicIfActive();
    this.jumpToLevel(3, {
      toBossArena: false,
      grantFullLoadout: true
    });

    const p = this.player.state;
    p.x = 16.0;
    p.y = 4.65;
    p.z = this.world.getFloorHeight(p.x, p.y);
    p.vz = 0;
    p.viewZOffset = 0;
    p.eyeZ = p.z + 0.5;
    p.angle = Math.PI * 0.5;
    p.pitch = 0;
    p.velX = 0;
    p.velY = 0;

    this.world.forceOpenDoor(16, 5);
    this.ensureLoopRunning();
    this.startBossCinematic(true);
  }

  /** Launches a brand-new 4-sector campaign from Sector 01 */
  launchNewCampaign(difficulty: DifficultyLevel): void {
    this.abortBossCinematicIfActive();
    this.bossCinematicTriggeredThisRun = false;
    this.setDifficulty(difficulty);
    this.paused = false;
    this.pausedForTransition = false;
    this.pendingNextSectorAction = null;
    this.automap.setOpen(false);
    this.sound.clearTransientSfxTimers();

    const firstMap = this.campaign.resetWholeCampaign();
    this.radioDirector.resetForLevel(this.campaign.getCurrentIndex());
    this.callbacks.onClearRadio?.();
    this.world.loadMap(firstMap);
    const spawnZ = this.world.getFloorHeight(firstMap.spawnX, firstMap.spawnY);
    this.player.reset(firstMap.spawnX, firstMap.spawnY, firstMap.spawnAngle, spawnZ);
    this.campaign.saveSectorCheckpoint(this.player.state);
    this.enemies.reset(firstMap.enemies, firstMap);
    this.combat.reset(firstMap, this.player.state.activeWeaponSlot);

    this.persistCampaignSave();
    this.syncSectorMusic();
    this.ensureLoopRunning();

    this.callbacks.onFrameHudSync?.(null);
    this.callbacks.onHudMessage?.(this.campaign.getCurrentNarrative().introBanner);
    this.callbacks.onTerminalLog?.({
      title: 'PROTOCOLO DE EMERGENCIA // BRECHA DE FOBOS',
      body: this.campaign.getIntroText()
    });
  }

  /** Resumes a saved campaign from localStorage */
  launchContinuedCampaign(saved: SavedCampaignState): void {
    this.abortBossCinematicIfActive();
    this.bossCinematicTriggeredThisRun = false;
    this.setDifficulty(saved.difficulty);
    this.paused = false;
    this.pausedForTransition = false;
    this.pendingNextSectorAction = null;
    this.automap.setOpen(false);
    this.sound.clearTransientSfxTimers();

    const targetMap = this.campaign.restoreSavedCampaign(saved, this.player.state);
    this.radioDirector.resetForLevel(this.campaign.getCurrentIndex());
    this.callbacks.onClearRadio?.();
    this.world.loadMap(targetMap);
    this.enemies.reset(targetMap.enemies, targetMap);
    this.combat.reset(targetMap, this.player.state.activeWeaponSlot);

    this.syncSectorMusic();
    this.ensureLoopRunning();

    this.callbacks.onFrameHudSync?.(null);
    this.callbacks.onHudMessage?.(
      `REANUDANDO ${this.campaign.getCurrentNarrative().code} — ${this.campaign.getCurrentNarrative().title}`
    );
  }

  /** Launches any unlocked sector directly from Main Menu Level Select */
  launchSelectedLevel(levelIndex: number, difficulty: DifficultyLevel): void {
    this.abortBossCinematicIfActive();
    this.bossCinematicTriggeredThisRun = false;
    this.setDifficulty(difficulty);
    this.paused = false;
    this.pausedForTransition = false;
    this.pendingNextSectorAction = null;
    this.automap.setOpen(false);
    this.sound.clearTransientSfxTimers();

    const targetMap = this.campaign.prepareLevelSelectStart(levelIndex, this.player.state);
    this.radioDirector.resetForLevel(this.campaign.getCurrentIndex());
    this.callbacks.onClearRadio?.();
    this.world.loadMap(targetMap);
    this.enemies.reset(targetMap.enemies, targetMap);
    this.combat.reset(targetMap, this.player.state.activeWeaponSlot);

    this.persistCampaignSave();
    this.syncSectorMusic();
    this.ensureLoopRunning();

    this.callbacks.onFrameHudSync?.(null);
    this.callbacks.onHudMessage?.(this.campaign.getCurrentNarrative().introBanner);
  }

  /** Saves current sector entry checkpoint to localStorage for "Continuar" */
  persistCampaignSave(): void {
    const snap = this.campaign.getCheckpointForSave(this.player.state);
    SaveSystem.saveCampaign({
      levelIndex: this.campaign.getCurrentIndex(),
      difficulty: this.difficulty,
      health: snap.health,
      armor: snap.armor,
      ammo: snap.ammo,
      unlockedWeapons: snap.unlockedWeapons,
      activeWeaponSlot: snap.activeWeaponSlot,
      completedStats: this.campaign.getCompletedStats()
    });
  }

  /** Records a partial KIA run to local High Scores if the player died after making progress */
  recordPartialScoreIfEligible(): void {
    const completed = this.campaign.getCompletedStats();
    const curKills = this.enemies.getKilledCount();
    const curTotal = this.enemies.getTotalCount();

    let sumKills = curKills;
    let sumEnemies = curTotal;
    let sumSecrets = this.world.getSecretsFound();
    let sumMaxSecrets = this.world.getSecretsTotal();
    let sumItems = this.combat.getMapItemsCollected();
    let sumTime = this.campaign.getSectorElapsedSec();

    for (const s of completed) {
      sumKills += s.kills;
      sumEnemies += s.totalEnemies;
      sumSecrets += s.secrets;
      sumMaxSecrets += s.totalSecrets;
      sumItems += s.items;
      sumTime += s.timeSec;
    }

    if (sumKills <= 0 && completed.length === 0) return;

    const score = SaveSystem.computeCampaignScore({
      sectorsCompleted: completed.length,
      victory: false,
      totalKills: sumKills,
      totalSecrets: sumSecrets,
      totalItems: sumItems,
      totalTimeSec: sumTime,
      difficulty: this.difficulty
    });

    const killPct = sumEnemies > 0 ? Math.round((sumKills / sumEnemies) * 100) : 0;
    const secretPct = sumMaxSecrets > 0 ? Math.round((sumSecrets / sumMaxSecrets) * 100) : 0;

    SaveSystem.recordHighScore({
      score,
      difficulty: this.difficulty,
      outcomeLabel: `S0${this.campaign.getCurrentIndex() + 1}`,
      killPct,
      secretPct,
      totalTimeSec: sumTime
    });
  }

  /** Triggered when Overlord Malakor's death sequence finishes */
  triggerCampaignVictory(): void {
    if (this.pausedForTransition) return;
    this.pausedForTransition = true;
    this.input.setGameplayActive(false);

    const summary = this.campaign.buildVictorySummary(
      this.enemies.getKilledCount(),
      this.enemies.getTotalCount(),
      this.combat.getMapItemsCollected(),
      this.combat.getMapItemsTotal(),
      this.world.getSecretsFound(),
      this.world.getSecretsTotal()
    );

    // Unlock all 4 levels, clear finished active save, and record local High Score!
    SaveSystem.unlockLevel(3);
    SaveSystem.clearSavedCampaign();

    const finalScore = SaveSystem.computeCampaignScore({
      sectorsCompleted: 4,
      victory: true,
      totalKills: summary.totalKills,
      totalSecrets: summary.totalSecrets,
      totalItems: summary.totalItems,
      totalTimeSec: summary.totalTimeSec,
      difficulty: this.difficulty
    });

    const { isNewRecord } = SaveSystem.recordHighScore({
      score: finalScore,
      difficulty: this.difficulty,
      outcomeLabel: 'VICTORIA',
      killPct: summary.killPct,
      secretPct: summary.secretPct,
      totalTimeSec: summary.totalTimeSec
    });

    const startNewCampaign = (): void => {
      this.input.setGameplayActive(true);
      this.launchNewCampaign(this.difficulty);
      if (this.input.getMode() === 'pc') {
        this.input.requestPointerLock();
      }
    };

    this.pendingNextSectorAction = null;
    this.callbacks.onCampaignVictory?.(summary, finalScore, isNewRecord, startNewCampaign);
  }

  /** Restarts current sector instantaneously, restoring player's sector-entry arsenal checkpoint */
  restartMission(): void {
    this.abortBossCinematicIfActive();
    this.bossCinematicTriggeredThisRun = false;
    this.callbacks.onHideModals?.();
    const map = this.world.map;
    this.paused = false;
    this.pausedForTransition = false;
    this.pendingNextSectorAction = null;
    this.automap.setOpen(false);
    this.sound.clearTransientSfxTimers();
    this.radioDirector.resetForLevel(this.campaign.getCurrentIndex());
    this.callbacks.onClearRadio?.();

    this.world.reset();
    const spawnZ = this.world.getFloorHeight(map.spawnX, map.spawnY);
    this.player.reset(map.spawnX, map.spawnY, map.spawnAngle, spawnZ);
    this.campaign.applyCheckpointToPlayer(this.player.state);
    this.enemies.reset(map.enemies, map);
    this.combat.reset(map, this.player.state.activeWeaponSlot);

    this.input.setGameplayActive(true);
    this.syncSectorMusic();

    this.callbacks.onFrameHudSync?.(null);
    this.callbacks.onHudMessage?.(`REINTENTANDO ${map.name}`);

    if (this.input.getMode() === 'pc') {
      this.input.requestPointerLock();
    }
  }

  /**
   * Developer Mode instant sector jump (IDLV1-IDLV4 / IDBOSS).
   */
  jumpToLevel(
    levelIndex: number,
    options?: { toBossArena?: boolean; grantFullLoadout?: boolean }
  ): LevelMap {
    this.abortBossCinematicIfActive();
    this.bossCinematicTriggeredThisRun = Boolean(options?.toBossArena && levelIndex === 3);
    this.callbacks.onHideModals?.();
    this.paused = false;
    this.pausedForTransition = false;
    this.pendingNextSectorAction = null;
    this.automap.setOpen(false);
    this.sound.clearTransientSfxTimers();

    const p = this.player.state;
    const targetMap = this.campaign.jumpToSector(levelIndex, p);
    this.radioDirector.resetForLevel(this.campaign.getCurrentIndex());
    this.callbacks.onClearRadio?.();

    if (options?.grantFullLoadout) {
      p.unlockedWeapons[WeaponId.CHAINSAW] = true;
      p.unlockedWeapons[WeaponId.PISTOL] = true;
      p.unlockedWeapons[WeaponId.SHOTGUN] = true;
      p.unlockedWeapons[WeaponId.CHAINGUN] = true;
      p.unlockedWeapons[WeaponId.PLASMA] = true;
      p.unlockedWeapons[WeaponId.BFG] = true;
      p.ammo.bullets = p.ammo.maxBullets;
      p.ammo.shells = p.ammo.maxShells;
      p.ammo.cells = p.ammo.maxCells;
      p.health = Math.max(100, p.health);
      p.armor = Math.max(100, p.armor);
      p.keys = { blue: true, yellow: true, red: true };
      p.activeWeaponSlot = WeaponId.PLASMA;
    }

    this.world.loadMap(targetMap);

    if (options?.toBossArena && levelIndex === 3) {
      p.x = 16.0;
      p.y = 9.5;
      p.z = this.world.getFloorHeight(p.x, p.y);
      p.vz = 0;
      p.viewZOffset = 0;
      p.eyeZ = p.z + 0.5;
      p.angle = Math.PI * 0.5;
      p.pitch = 0;
      p.shakeAngleOffset = 0;
      p.shakeZOffset = 0;
      p.velX = 0;
      p.velY = 0;
      this.world.forceOpenDoor(16, 5);
    }

    this.campaign.saveSectorCheckpoint(p);
    this.enemies.reset(targetMap.enemies, targetMap);
    this.combat.reset(targetMap, p.activeWeaponSlot);

    this.input.setGameplayActive(true);
    this.persistCampaignSave();
    this.syncSectorMusic();
    this.callbacks.onFrameHudSync?.(null);

    return targetMap;
  }

  setResolutionMode(mode: ResolutionMode): void {
    this.resolutionMode = mode;
    this.autoScale = 1.0;
    const pixelRatioMode: PixelRatioScaleMode =
      mode === 'performance'
        ? 'low'
        : mode === 'retro'
          ? 'medium'
          : mode === 'high'
            ? 'high'
            : 'auto';
    this.input.updateSettings({
      resolutionScaleMode: mode,
      pixelRatioMode
    });
  }

  getResolutionMode(): ResolutionMode {
    return this.resolutionMode;
  }

  /** Applies one or more 3D graphics settings live without restarting gameplay */
  applyGraphicsSettings(partial: Partial<ControlSettings>): void {
    const merged: Partial<ControlSettings> = { ...partial };
    if (partial.pixelRatioMode) {
      merged.resolutionScaleMode = mapPixelRatioToLegacyResolutionMode(partial.pixelRatioMode);
      if (partial.pixelRatioMode === 'auto') {
        this.autoScale = 1.0;
      }
    }
    this.input.updateSettings(merged);
  }

  private syncEntityRenderSource(showEnemies: boolean): EntityRender3DSource {
    const src = this.entityRenderSource;
    src.enemies = this.enemies.enemies;
    src.showEnemies = showEnemies;
    src.bossHudInfo = this.combat.bossHudInfo;
    src.barrels = this.combat.getBarrels();
    src.pickups = this.combat.getPickups();
    src.props = this.combat.getMapProps();
    return src;
  }

  private renderPausedPreviewFrame(): void {
    const showEnemies =
      !this.bossCinematic.isActive() || !this.bossCinematic.shouldHide3dBossAndEnemies();
    this.renderer.render(
      this.world,
      this.player.state,
      this.elapsedSeconds,
      this.combat.getBillboards(),
      this.combat.particles.pool,
      this.combat.getDynamicLights(),
      this.combat.bossHudInfo.ambientBias,
      this.combat.screenFx.flashlightPower,
      this.combat.particles.getActiveCount() > 0,
      this.combat.getProjectiles(),
      this.combat.weaponState,
      0,
      this.syncEntityRenderSource(showEnemies)
    );
  }

  private syncSectorMusic(): void {
    this.sound.setMusicDucked(false);
    const hasBoss = this.enemies.getBoss() !== null;
    this.sound.setMusicTheme(hasBoss ? 'boss' : 'combat');
  }

  private ensureLoopRunning(): void {
    this.lastTimestamp = performance.now();
    if (this.running) return;
    this.running = true;
    this.rafId = requestAnimationFrame(this.tick);
  }

  start(): void {
    this.ensureLoopRunning();
  }

  stop(): void {
    this.abortBossCinematicIfActive();
    this.world.restoreBaseGeometry();
    this.running = false;
    this.paused = false;
    this.pausedForTransition = false;
    this.pendingNextSectorAction = null;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;

    const rawDtMs = now - this.lastTimestamp;
    this.lastTimestamp = now;

    if (this.paused || this.pausedForTransition) {
      this.input.poll(0.016);
      this.rafId = requestAnimationFrame(this.tick);
      return;
    }

    const dt = Math.min(0.05, Math.max(0.0001, rawDtMs * 0.001));
    this.elapsedSeconds += dt;
    if (!this.player.state.isDead) {
      this.campaign.tickSectorTime(dt);
    }

    const frameStart = performance.now();

    // 0. Scripted Level 4 Visceral Horror Boss Intro Cinematic (~13s)
    if (this.bossCinematic.isActive()) {
      this.input.poll(dt);
      this.world.revealFogOfWar(
        this.player.state.x,
        this.player.state.y,
        this.player.state.angle
      );
      this.world.update(
        dt,
        this.player.state.x,
        this.player.state.y,
        this.enemies.enemies,
        this.combat.getBarrels()
      );
      this.combat.particles.update(dt, this.world);
      this.bossCinematic.update(dt, this.player.state, this.input.getMode());

      if (this.bossCinematic.isActive()) {
        const showEnemies = !this.bossCinematic.shouldHide3dBossAndEnemies();
        this.combat.refreshCinematicRenderQueues(this.elapsedSeconds, showEnemies);
        this.combat.weaponState.switchOffset = this.bossCinematic.getWeaponSwitchOffset();

        this.renderer.render(
          this.world,
          this.player.state,
          this.elapsedSeconds,
          this.combat.getBillboards(),
          this.combat.particles.pool,
          this.combat.getDynamicLights(),
          this.bossCinematic.getAmbientBias(),
          this.bossCinematic.getFlashlightPower(),
          this.combat.particles.getActiveCount() > 0,
          this.combat.getProjectiles(),
          this.combat.weaponState,
          dt,
          this.syncEntityRenderSource(showEnemies)
        );

        this.callbacks.onFrameHudSync?.(null);
        const cineWorkMs = performance.now() - frameStart;
        this.updateTelemetryAndDynamicScale(rawDtMs, cineWorkMs);
        this.rafId = requestAnimationFrame(this.tick);
        return;
      }
    }

    // 1. Poll dual PC/Mobile controls
    const inputSnap = this.input.poll(dt);

    // 2. Probe interactive object ahead
    const preFocus = !this.player.state.isDead
      ? this.world.probeFocus(
          this.player.state.x,
          this.player.state.y,
          this.player.state.angle,
          this.player.state.keys,
          this.player.state.z
        )
      : null;

    if (preFocus !== null) {
      if (inputSnap.spaceJustPressed) {
        inputSnap.interactJustPressed = true;
      }
    } else {
      if (inputSnap.spaceJustPressed) inputSnap.fireJustPressed = true;
      if (inputSnap.spaceHeld) inputSnap.fireHeld = true;
    }

    // 3. Update Player physics, stairs/gravity, sliding collision & death camera collapse
    this.player.update(
      dt,
      inputSnap,
      this.world,
      (state) => this.combat.resolveEntityCollisions(state),
      this.combat.getDevFlags().noclip,
      (intensity) => this.sound.playLandingThud(intensity)
    );

    // 3.5 Evaluate Cabo Mateo Reyes tactical radio triggers based on live spatial/vertical progress
    if (!this.player.state.isDead) {
      const lvlIdx = this.campaign.getCurrentIndex();
      let bossDoorOpened = false;
      if (lvlIdx === 3) {
        const bossDoor = this.world.getDoorAtIndex((5 << this.world.map.widthShift) + 16);
        bossDoorOpened = Boolean(bossDoor && bossDoor.status !== 'closed');
      }
      const tx = this.radioDirector.update(dt, {
        levelIndex: lvlIdx,
        sectorElapsedSec: this.campaign.getSectorElapsedSec(),
        playerX: this.player.state.x,
        playerY: this.player.state.y,
        playerZ: this.player.state.z,
        isDead: this.player.state.isDead,
        bossDoorOpened
      });
      if (tx) {
        this.callbacks.onRadioTransmission?.(tx);
      }
    }

    // 4. Execute interaction if requested ([E], context [Space], or Mobile [USAR])
    if (!this.player.state.isDead && inputSnap.interactJustPressed) {
      const res = this.world.interact(
        this.player.state.x,
        this.player.state.y,
        this.player.state.angle,
        this.player.state.keys,
        this.player.state.z
      );

      if (res.message) {
        this.callbacks.onHudMessage?.(res.message);
      }
      if (res.type === 'terminal' && res.log) {
        this.callbacks.onTerminalLog?.(res.log);
        if (res.log.radioTriggerId) {
          this.radioDirector.scheduleReaction(res.log.radioTriggerId, 1.25);
        }
      } else if (res.type === 'exit') {
        this.handleSectorExitTriggered();
      }
    }

    // 5. Reveal Automap Fog-of-War & update World sliding doors
    this.world.revealFogOfWar(
      this.player.state.x,
      this.player.state.y,
      this.player.state.angle
    );
    this.world.update(
      dt,
      this.player.state.x,
      this.player.state.y,
      this.enemies.enemies,
      this.combat.getBarrels()
    );

    // 5.5 Check Level 4 ("El Trono de la Brecha") Boss Chamber threshold / Grand Blast Door (16,5)
    if (
      !this.player.state.isDead &&
      !this.bossCinematicTriggeredThisRun &&
      this.campaign.getCurrentIndex() === 3
    ) {
      const bossDoor = this.world.getDoorAtIndex((5 << this.world.map.widthShift) + 16);
      const sealOpening = Boolean(
        bossDoor && bossDoor.status !== 'closed' && bossDoor.openOffset >= 0.18
      );
      const crossedThreshold = this.player.state.y >= 5.25;
      if (sealOpening || crossedThreshold) {
        this.startBossCinematic(this.hasSeenBossCinematicEver);
      }
    }

    // 6. Update Combat, Weapons, Pickups, Hazards, Enemies & Overlord Malakor Boss
    const wasAlive = !this.player.state.isDead;
    const combatMsg = this.combat.update(
      dt,
      this.elapsedSeconds,
      inputSnap,
      this.player.state,
      this.world
    );
    if (wasAlive && this.player.state.isDead) {
      this.sound.clearTransientSfxTimers();
      this.input.clearTransientInputs();
    }
    if (combatMsg) {
      this.callbacks.onHudMessage?.(combatMsg);
    }

    // 6.5 Update horror audio tension (accelerated low-HP/boss heartbeat + random metallic/breathing dread)
    const prox = this.enemies.getHorrorProximity(this.player.state.x, this.player.state.y);
    this.sound.updateHorrorTension(
      dt,
      this.player.state.health,
      this.player.state.isDead,
      prox.nearestHeavyDist,
      prox.bossDist,
      !this.combat.getDevFlags().godMode
    );

    // 7. Render real-time 3D WebGL scene + articulated 3D entities + volumetric projectiles/particles + 3D weapon viewmodel
    this.renderer.render(
      this.world,
      this.player.state,
      this.elapsedSeconds,
      this.combat.getBillboards(),
      this.combat.particles.pool,
      this.combat.getDynamicLights(),
      this.combat.bossHudInfo.ambientBias,
      this.combat.screenFx.flashlightPower,
      this.combat.particles.getActiveCount() > 0,
      this.combat.getProjectiles(),
      this.combat.weaponState,
      dt,
      this.syncEntityRenderSource(true)
    );

    // 9. Render Automap (if open) & sync HUD prompts/bars/portrait
    this.automap.render(this.world, this.player.state);
    const postFocus = !this.player.state.isDead
      ? this.world.probeFocus(
          this.player.state.x,
          this.player.state.y,
          this.player.state.angle,
          this.player.state.keys,
          this.player.state.z
        )
      : null;
    this.callbacks.onFrameHudSync?.(postFocus);

    const workMs = performance.now() - frameStart;
    this.updateTelemetryAndDynamicScale(rawDtMs, workMs);

    this.rafId = requestAnimationFrame(this.tick);
  };

  private handleSectorExitTriggered(): void {
    this.pausedForTransition = true;
    this.input.setGameplayActive(false);

    const { stats, nextBriefing, hasNextSector } = this.campaign.completeCurrentSector(
      this.enemies.getKilledCount(),
      this.enemies.getTotalCount(),
      this.combat.getMapItemsCollected(),
      this.combat.getMapItemsTotal(),
      this.world.getSecretsFound(),
      this.world.getSecretsTotal()
    );

    if (!hasNextSector) {
      this.pausedForTransition = false;
      this.triggerCampaignVictory();
      return;
    }

    // Unlock the upcoming sector immediately so progress is never lost
    SaveSystem.unlockLevel(this.campaign.getCurrentIndex() + 1);

    const proceedToNext = (): void => {
      this.bossCinematicTriggeredThisRun = false;
      const nextMap = this.campaign.advanceToNextSector(this.player.state);
      this.radioDirector.resetForLevel(this.campaign.getCurrentIndex());
      this.callbacks.onClearRadio?.();
      this.world.loadMap(nextMap);
      this.enemies.reset(nextMap.enemies, nextMap);
      this.combat.reset(nextMap, this.player.state.activeWeaponSlot);
      this.pausedForTransition = false;
      this.pendingNextSectorAction = null;

      this.persistCampaignSave();
      this.syncSectorMusic();
      this.input.setGameplayActive(true);

      this.callbacks.onHudMessage?.(this.campaign.getCurrentNarrative().introBanner);
      if (this.input.getMode() === 'pc') {
        this.input.requestPointerLock();
      }
    };

    this.pendingNextSectorAction = () => {
      this.callbacks.onFrameHudSync?.(null);
      document.getElementById('pb-next-lvl-btn')?.click();
    };

    this.callbacks.onIntermission?.(stats, nextBriefing, proceedToNext);
  }

  private updateTelemetryAndDynamicScale(rawDtMs: number, workMs: number): void {
    if (rawDtMs > 0 && rawDtMs < 250) {
      this.smoothFrameMs = this.smoothFrameMs * 0.9 + rawDtMs * 0.1;
    }

    this.frameCounter++;
    this.fpsAccumTime += rawDtMs;

    const autoPixelRatio = this.input.getSettings().pixelRatioMode === 'auto';
    if (autoPixelRatio) {
      if (this.cooldownFrames > 0) {
        this.cooldownFrames--;
      } else if (this.smoothFrameMs > 18.5 && this.autoScale > 0.65) {
        this.autoScale = Math.max(0.65, +(this.autoScale - 0.08).toFixed(2));
        this.renderer.setAutoResolutionScale(this.autoScale);
        this.cooldownFrames = 50;
      } else if (this.smoothFrameMs < 14.8 && workMs < 8.5 && this.autoScale < 1.15) {
        this.autoScale = Math.min(1.15, +(this.autoScale + 0.06).toFixed(2));
        this.renderer.setAutoResolutionScale(this.autoScale);
        this.cooldownFrames = 95;
      }
    }

    if (this.fpsAccumTime >= 250) {
      this.currentFps = Math.round((this.frameCounter * 1000) / this.fpsAccumTime);
      this.frameCounter = 0;
      this.fpsAccumTime = 0;

      this.callbacks.onTelemetry?.({
        fps: this.currentFps,
        frameTimeMs: this.smoothFrameMs,
        internalWidth: this.renderer.getRenderWidth(),
        internalHeight: this.renderer.getRenderHeight(),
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
    const cssW = Math.max(120, Math.round(rect.width || window.innerWidth));
    const cssH = Math.max(120, Math.round(rect.height || window.innerHeight));
    this.renderer.setAutoResolutionScale(this.autoScale);
    this.renderer.resize(cssW, cssH);
  }
}
