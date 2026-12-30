import { ProceduralSpriteBank } from './assets/sprites';
import { createProceduralTextureBank } from './assets/textures';
import { FirstPersonWeaponRenderer } from './assets/weaponSprites';
import { ProceduralSoundEngine } from './audio/soundEngine';
import { CombatManager } from './combat/combatManager';
import { DevModeController } from './debug/devMode';
import { AutomapOverlay } from './engine/automapRenderer';
import { GameLoop } from './engine/gameLoop';
import { Player } from './engine/player';
import { ThreeRenderer } from './engine/threeRenderer';
import { World } from './engine/world';
import { EnemyManager } from './entities/enemyManager';
import { InputManager } from './input/inputManager';
import { CampaignManager } from './levels/campaignManager';
import { CrtOverlay } from './ui/crtOverlay';
import { OrientationHintBanner } from './ui/fullscreen';
import { HudController } from './ui/hudController';
import { MainMenu } from './ui/mainMenu';
import { PauseMenu } from './ui/pauseMenu';
import { DIFFICULTY_PROFILES } from './ui/saveSystem';

function bootstrapPhobosBreach(): void {
  const appContainer = document.getElementById('app');
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;

  if (!appContainer || !canvas) {
    throw new Error('PHOBOS BREACH: Missing #app or #game-canvas mount elements.');
  }

  // Prevent browser pinch-zoom and elastic gestures on iOS/Android Safari & Chrome,
  // while allowing vertical scrolling inside scrollable UI modals on small screens
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener(
    'touchmove',
    (e) => {
      const target = e.target as HTMLElement | null;
      const inScrollableUi = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'SELECT' ||
            target.closest('.pb-dev-panel') ||
            target.closest('.pb-settings-view') ||
            target.closest('.pb-mm-stage') ||
            target.closest('.pb-inter-card'))
      );
      if (!inScrollableUi && e.cancelable) {
        e.preventDefault();
      }
    },
    { passive: false }
  );

  // 1. Synthesize all 30 procedural 64x64 textures, Mars/Hell Skyboxes, 81 sprites & 6 weapons
  const textureBank = createProceduralTextureBank();
  const spriteBank = new ProceduralSpriteBank(textureBank.isLittleEndian);
  const weaponRenderer = new FirstPersonWeaponRenderer();

  // 2. Initialize Hybrid PC/Mobile Input, 100% Procedural Web Audio Engine & CRT Filter
  const inputManager = new InputManager(canvas, appContainer);
  const initialSettings = inputManager.getSettings();
  const soundEngine = new ProceduralSoundEngine(
    initialSettings.musicVolume,
    initialSettings.sfxVolume
  );
  const crtOverlay = new CrtOverlay(appContainer, initialSettings.crtFilter);

  // 3. Build & BFS-validate all 4 Campaign Sectors
  const campaign = new CampaignManager();
  const firstMap = campaign.getCurrentMap();

  const world = new World(firstMap);
  world.setSoundEngine(soundEngine);

  const initialSpawnZ = world.getFloorHeight(firstMap.spawnX, firstMap.spawnY);
  const player = new Player(firstMap.spawnX, firstMap.spawnY, firstMap.spawnAngle, initialSpawnZ);
  const enemies = new EnemyManager(firstMap.enemies, firstMap);
  enemies.setSoundEngine(soundEngine);

  let gameLoop!: GameLoop;
  const combat = new CombatManager(
    firstMap,
    enemies,
    textureBank.isLittleEndian,
    () => gameLoop?.triggerCampaignVictory()
  );
  combat.setSoundEngine(soundEngine);

  const renderer = new ThreeRenderer(canvas, textureBank, spriteBank, initialSettings);
  const automap = new AutomapOverlay(appContainer);

  // 4. Wire GameLoop, Modernized Classic HUD, Pause Menu, Main Menu & Developer Mode
  let hud!: HudController;
  let pauseMenu!: PauseMenu;
  let mainMenu!: MainMenu;
  let devMode!: DevModeController;
  let lastPauseOpenedMs = 0;

  const openPauseMenu = (): void => {
    if (
      !gameLoop.isRunning() ||
      gameLoop.isPaused() ||
      gameLoop.isPausedForTransition() ||
      player.state.isDead ||
      mainMenu.isVisible()
    ) {
      return;
    }

    lastPauseOpenedMs = performance.now();
    automap.setOpen(false);
    devMode.closePanel(false);
    hud.setPausedState(true);
    inputManager.setGameplayActive(false);

    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    soundEngine.clearTransientSfxTimers();
    soundEngine.setMusicDucked(true);
    gameLoop.setPaused(true);

    const diffLabel = DIFFICULTY_PROFILES[gameLoop.getDifficulty()].label;
    pauseMenu.show(world.map.name, diffLabel);
  };

  const resumeFromPause = (fromUserClick: boolean): void => {
    if (!pauseMenu.isOpen()) return;
    pauseMenu.hide();
    hud.setPausedState(false);
    soundEngine.setMusicDucked(false);
    gameLoop.setPaused(false);
    inputManager.setGameplayActive(true);

    if (fromUserClick && inputManager.getMode() === 'pc' && !player.state.isDead) {
      inputManager.requestPointerLock();
    }
  };

  const returnToMainMenu = (): void => {
    if (gameLoop.isRunning()) {
      if (player.state.isDead) {
        gameLoop.recordPartialScoreIfEligible();
      } else if (!gameLoop.isPausedForTransition()) {
        gameLoop.persistCampaignSave();
      }
    }

    pauseMenu.hide();
    automap.setOpen(false);
    devMode.setEnabled(false);
    inputManager.setGameplayActive(false);

    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }

    gameLoop.stop();
    hud.setPausedState(false);
    hud.setVisible(false);
    soundEngine.clearTransientSfxTimers();

    mainMenu.show();
  };

  const enterGameplaySession = (launchFn: () => void): void => {
    mainMenu.hide();
    pauseMenu.hide();
    hud.setPausedState(false);
    hud.setVisible(true);
    inputManager.setGameplayActive(true);
    devMode.setEnabled(true);

    launchFn();

    if (inputManager.getMode() === 'pc') {
      inputManager.requestPointerLock();
    }
  };

  gameLoop = new GameLoop(
    canvas,
    campaign,
    world,
    player,
    enemies,
    combat,
    renderer,
    weaponRenderer,
    automap,
    inputManager,
    soundEngine,
    {
      onTelemetry: (telemetry) => hud?.updateTelemetry(telemetry),
      onFrameHudSync: (focus) => hud?.syncFrameHud(focus),
      onHudMessage: (msg) => hud?.showToast(msg),
      onTerminalLog: (log) => hud?.showTerminalLog(log),
      onRadioTransmission: (tx) => hud?.enqueueRadioTransmission(tx),
      onClearRadio: () => hud?.clearRadio(),
      onCinematicModeChange: (active) => hud?.setCinematicActive(active),
      onIntermission: (stats, nextBriefing, onContinue) =>
        hud?.showIntermission(stats, nextBriefing, onContinue),
      onCampaignVictory: (summary, finalScore, isNewRecord, onNewCampaign) =>
        hud?.showVictory(summary, finalScore, isNewRecord, onNewCampaign),
      onHideModals: () => {
        hud?.hideModals();
        pauseMenu?.hide();
        hud?.setPausedState(false);
        soundEngine.setMusicDucked(false);
      }
    }
  );

  hud = new HudController(
    appContainer,
    inputManager,
    gameLoop,
    player.state,
    combat,
    enemies,
    automap,
    soundEngine,
    {
      onRequestPause: () => openPauseMenu(),
      onReturnToMainMenu: () => returnToMainMenu()
    }
  );

  pauseMenu = new PauseMenu(
    appContainer,
    inputManager,
    soundEngine,
    gameLoop,
    crtOverlay,
    {
      onResume: () => resumeFromPause(true),
      onRestartLevel: () => {
        pauseMenu.hide();
        hud.setPausedState(false);
        soundEngine.setMusicDucked(false);
        gameLoop.restartMission();
      },
      onReturnToMainMenu: () => returnToMainMenu()
    }
  );

  mainMenu = new MainMenu(
    appContainer,
    inputManager,
    soundEngine,
    gameLoop,
    crtOverlay,
    {
      onStartNewCampaign: (difficulty) => {
        enterGameplaySession(() => gameLoop.launchNewCampaign(difficulty));
      },
      onContinueCampaign: (saved) => {
        enterGameplaySession(() => gameLoop.launchContinuedCampaign(saved));
      },
      onSelectLevel: (levelIndex, difficulty) => {
        enterGameplaySession(() => gameLoop.launchSelectedLevel(levelIndex, difficulty));
      },
      onDifficultyChanged: (difficulty) => {
        gameLoop.setDifficulty(difficulty);
      }
    }
  );

  // 5. Hidden Developer Mode & Classic DOOM Cheat Codes (enabled during gameplay sessions)
  devMode = new DevModeController({
    container: appContainer,
    cornerTapTarget: hud.getTopLeftElement(),
    playerState: player.state,
    combat,
    gameLoop,
    input: inputManager,
    onToast: (msg) => hud.showToast(msg),
    onPanelOpenChange: (open) => hud.setDevPanelOpen(open),
    onDevFlagsChange: (flags) => hud.updateDevFlags(flags),
    onSyncHud: () => hud.syncFrameHud(null),
    canLockPointer: () => !hud.hasBlockingOverlayOpen()
  });

  // 6. ESC Pause Handling (handles both browser Pointer Lock release AND unlocked Escape keypress)
  inputManager.onUnexpectedPointerUnlock(() => {
    if (!devMode.isPanelOpen() && !hud.hasBlockingOverlayOpen() && !player.state.isDead) {
      openPauseMenu();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.repeat) return;
    if (mainMenu.isVisible()) return;

    if (devMode.isPanelOpen()) {
      e.preventDefault();
      devMode.closePanel(false);
      return;
    }

    if (pauseMenu.isOpen()) {
      // Guard against same-keypress pointerlockchange + keydown double-trigger
      if (performance.now() - lastPauseOpenedMs < 180) return;
      e.preventDefault();
      soundEngine.playUiConfirm();
      resumeFromPause(false);
      return;
    }

    if (
      gameLoop.isRunning() &&
      !gameLoop.isPausedForTransition() &&
      !player.state.isDead
    ) {
      e.preventDefault();
      openPauseMenu();
    }
  });

  // 7. Discreet Non-Blocking Portrait Orientation Hint (Mobile Phones)
  new OrientationHintBanner(appContainer);

  // 8. Boot directly into the Cinematic Main Menu!
  mainMenu.show();
}

/**
 * Registers the offline-capable PWA Service Worker in production builds only,
 * and cleans up any previously registered SW during Vite dev (`npm run dev`) so HMR never breaks.
 */
function initPwaServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      const swUrl = `${import.meta.env.BASE_URL}sw.js`;
      navigator.serviceWorker.register(swUrl).catch(() => {
        // Ignore SW registration errors on restricted origins / file:// protocol
      });
    });
  } else if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const reg of registrations) {
          void reg.unregister();
        }
      })
      .catch(() => {});
  }
}

bootstrapPhobosBreach();
initPwaServiceWorker();
