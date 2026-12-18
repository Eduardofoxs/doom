import { ProceduralSpriteBank } from './assets/sprites';
import { createPhobosTestMap } from './assets/testMap';
import { createProceduralTextureBank } from './assets/textures';
import { FirstPersonWeaponRenderer } from './assets/weaponSprites';
import { CombatManager } from './combat/combatManager';
import { GameLoop } from './engine/gameLoop';
import { HudOverlay } from './engine/hudOverlay';
import { Player } from './engine/player';
import { Raycaster } from './engine/raycaster';
import { World } from './engine/world';
import { InputManager } from './input/inputManager';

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
      if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'SELECT')) {
        if (e.cancelable) e.preventDefault();
      }
    },
    { passive: false }
  );

  // 1. Synthesize all 64x64 pixel-art wall/floor textures, 2.5D billboards, & 6 first-person weapons
  const textureBank = createProceduralTextureBank();
  const spriteBank = new ProceduralSpriteBank(textureBank.isLittleEndian);
  const weaponRenderer = new FirstPersonWeaponRenderer();

  // 2. Initialize 32x32 Phobos Facility test map, World doors, Player physics & Combat subsystem
  const levelMap = createPhobosTestMap();
  const world = new World(levelMap);
  const player = new Player(levelMap.spawnX, levelMap.spawnY, levelMap.spawnAngle);
  const combat = new CombatManager(levelMap, textureBank.isLittleEndian);

  // 3. Initialize ImageData Uint32Array 2.5D Raycaster + column Z-Buffer + depth-sorted sprites
  const raycaster = new Raycaster(canvas, textureBank, spriteBank);

  // 4. Initialize hybrid PC (Pointer Lock + Drag Fallback + WASD) & Mobile (Multi-touch) input
  const inputManager = new InputManager(canvas, appContainer);

  // 5. Wire decoupled deltaTime GameLoop + dynamic resolution scaler + tactical Combat HUD
  let hud!: HudOverlay;
  const gameLoop = new GameLoop(
    canvas,
    world,
    player,
    combat,
    raycaster,
    weaponRenderer,
    inputManager,
    {
      onTelemetry: (telemetry) => hud?.updateTelemetry(telemetry),
      onFrameHudSync: () => hud?.syncFrameHud(),
      onHudMessage: (msg) => hud?.showToast(msg)
    }
  );

  hud = new HudOverlay(appContainer, inputManager, gameLoop, player.state, combat);

  gameLoop.start();
}

bootstrapPhobosBreach();
