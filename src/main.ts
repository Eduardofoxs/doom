import { ProceduralSpriteBank } from './assets/sprites';
import { createProceduralTextureBank } from './assets/textures';
import { FirstPersonWeaponRenderer } from './assets/weaponSprites';
import { CombatManager } from './combat/combatManager';
import { DevModeController } from './debug/devMode';
import { AutomapOverlay } from './engine/automapRenderer';
import { GameLoop } from './engine/gameLoop';
import { HudOverlay } from './engine/hudOverlay';
import { Player } from './engine/player';
import { Raycaster } from './engine/raycaster';
import { World } from './engine/world';
import { EnemyManager } from './entities/enemyManager';
import { InputManager } from './input/inputManager';
import { CampaignManager } from './levels/campaignManager';

function bootstrapPhobosBreach(): void {
  const appContainer = document.getElementById('app');
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;

  if (!appContainer || !canvas) {
    throw new Error('PHOBOS BREACH: Missing #app or #game-canvas mount elements.');
  }

  // Prevent browser pinch-zoom and elastic gestures on iOS/Android Safari & Chrome
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener(
    'touchmove',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        (target.tagName !== 'INPUT' &&
          target.tagName !== 'SELECT' &&
          !target.closest('.pb-dev-panel'))
      ) {
        if (e.cancelable) e.preventDefault();
      }
    },
    { passive: false }
  );

  // 1. Synthesize all 30 procedural 64x64 textures, Mars/Hell Skyboxes, 81 sprites & 6 weapons
  const textureBank = createProceduralTextureBank();
  const spriteBank = new ProceduralSpriteBank(textureBank.isLittleEndian);
  const weaponRenderer = new FirstPersonWeaponRenderer();

  // 2. Build & BFS-validate all 4 Campaign Sectors (Hangar, Plasma Reactors, Basalt Catacombs, Breach Throne)
  const campaign = new CampaignManager();
  const firstMap = campaign.getCurrentMap();

  const world = new World(firstMap);
  const player = new Player(firstMap.spawnX, firstMap.spawnY, firstMap.spawnAngle);
  const enemies = new EnemyManager(firstMap.enemies);

  let gameLoop!: GameLoop;
  const combat = new CombatManager(
    firstMap,
    enemies,
    textureBank.isLittleEndian,
    () => gameLoop?.triggerCampaignVictory()
  );

  // 3. Initialize ImageData Uint32Array 2.5D Raycaster + Automap + Hybrid PC/Mobile Input
  const raycaster = new Raycaster(canvas, textureBank, spriteBank);
  const automap = new AutomapOverlay(appContainer);
  const inputManager = new InputManager(canvas, appContainer);

  // 4. Wire decoupled deltaTime GameLoop + Campaign Intermission/Victory + Tactical HUD
  let hud!: HudOverlay;
  gameLoop = new GameLoop(
    canvas,
    campaign,
    world,
    player,
    enemies,
    combat,
    raycaster,
    weaponRenderer,
    automap,
    inputManager,
    {
      onTelemetry: (telemetry) => hud?.updateTelemetry(telemetry),
      onFrameHudSync: (focus) => hud?.syncFrameHud(focus),
      onHudMessage: (msg) => hud?.showToast(msg),
      onTerminalLog: (log) => hud?.showTerminalLog(log),
      onIntermission: (stats, nextBriefing, onContinue) =>
        hud?.showIntermission(stats, nextBriefing, onContinue),
      onCampaignVictory: (summary, onNewCampaign) =>
        hud?.showVictory(summary, onNewCampaign),
      onHideModals: () => hud?.hideModals()
    }
  );

  hud = new HudOverlay(
    appContainer,
    inputManager,
    gameLoop,
    player.state,
    combat,
    enemies,
    automap
  );

  // 5. Hidden Developer Mode & Classic DOOM Cheat Codes (zero footprint when unused)
  new DevModeController({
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

  // Show brief opening story transmission on Sector 01 launch
  hud.showTerminalLog({
    title: 'PROTOCOLO DE EMERGENCIA // BRECHA DE FOBOS',
    body: campaign.getIntroText()
  });

  gameLoop.start();
}

bootstrapPhobosBreach();
