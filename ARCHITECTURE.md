# Arquitectura de `src/`

- `src/main.ts` (323 L) — Arranque de la app que genera assets y conecta audio, input, CRT, mundo, entidades, combate, radio táctica, menús y pausa (`bootstrapPhobosBreach`).
- `src/assets/textures.ts` (1761 L) — Generador procedural de texturas 64×64 y skyboxes (`createProceduralTextureBank`).
- `src/assets/sprites.ts` (742 L) — Banco procedural de sprites para props, objetos y enemigos (`ProceduralSpriteBank`).
- `src/assets/enemySprites.ts` (709 L) — Generador pixel-art de animaciones y proyectiles enemigos (`EnemyPixelCanvas`, `generateAllEnemySprites`, `generateEnemyProjectileSprites`).
- `src/assets/weaponSprites.ts` (464 L) — Renderizador pixel-art de armas en primera persona y fogonazos (`FirstPersonWeaponRenderer`).
- `src/audio/soundEngine.ts` (1977 L) — Sintetizador Web Audio procedural para SFX, radio táctica VHF (clic PTT y estática) y música de 64 pasos (`MusicTheme`, `ProceduralSoundEngine`).
- `src/combat/combatManager.ts` (2445 L) — Simulación central de combate: armas, proyectiles, pickups, barriles, luces dinámicas y zonas de impacto (`CombatManager`).
- `src/combat/weapons.ts` (177 L) — Especificaciones, estado inicial y consumo de munición de armas (`WEAPON_SPECS`, `ALL_WEAPON_IDS`, `createInitialWeaponRuntime`, `hasEnoughAmmo`, `consumeAmmo`, `getAmmoCountForWeapon`).
- `src/combat/particles.ts` (486 L) — Sistema de partículas 2.5D con pool de hasta 760 partículas (`ParticleSystem25D`).
- `src/debug/devMode.ts` (646 L) — Panel de desarrollador oculto (F9 / 5 toques) y trucos clásicos (`DevModeContext`, `DevModeController`).
- `src/engine/gameLoop.ts` (806 L) — Bucle principal: ticks, escala dinámica, disparadores de radio táctica, transiciones de campaña, pausa, guardado y HUD (`GameLoopCallbacks`, `GameLoop`).
- `src/engine/raycaster.ts` (1301 L) — Raycaster DDA por software para muros, pisos/techos, sprites, partículas, iluminación y linterna (`Raycaster`).
- `src/engine/world.ts` (649 L) — Estado del nivel en ejecución: muros, puertas, alturas, terminales y descubrimiento del mapa (`MAX_STEP_HEIGHT`, `PLAYER_BODY_HEIGHT`, `World`).
- `src/engine/player.ts` (327 L) — Física de movimiento del jugador: fricción, gravedad, escalones, colisiones y cámara (`MAX_PITCH_SLOPE`, `Player`).
- `src/engine/automapRenderer.ts` (233 L) — Overlay táctico del automapa con niebla de guerra, puertas y objetivos (`AutomapOverlay`).
- `src/entities/enemyManager.ts` (1121 L) — Spawn, IA de navegación, actualización de estado y ataques enemigos (`EnemyAttackCallbacks`, `EnemyManager`).
- `src/entities/enemyDefs.ts` (271 L) — Estadísticas de arquetipos enemigos, mapeo de sprites y multiplicadores por zona (`ENEMY_SPECS`, `getEnemySpriteId`, `classifyEnemyHitZone`, `EnemyHitZone`, `getHitZoneDamageMultiplier`).
- `src/entities/bossController.ts` (270 L) — Controlador de jefe de 3 fases con invocaciones, furia y muerte (`BossPhase`, `BossHudInfo`, `BossEventHooks`, `BossController`).
- `src/input/inputManager.ts` (553 L) — Entrada unificada de PC (teclado/ratón) y táctil con persistencia de ajustes (`InputManager`).
- `src/input/touchControls.ts` (652 L) — Controles multitáctiles en pantalla: joystick, cámara y botones (`TouchOutput`, `TouchControlsOverlay`).
- `src/levels/campaignManager.ts` (448 L) — Progresión de campaña conectada a módulos de mundo, estadísticas, epílogo y cliffhanger (`SectorStatsSummary`, `CampaignVictorySummary`, `CampaignManager`, `formatTimeMMSS`).
- `src/levels/campaignLevels.ts` (1473 L) — Planos ASCII 32×32, verticalidad 2.5D, Easter Eggs secretos y spawns de los 4 niveles del Mundo 1 (`createCampaignLevels`).
- `src/levels/levelBuilder.ts` (828 L) — Compilador de planos ASCII a `LevelMap` con validador BFS de completabilidad (`LevelBlueprintSpec`, `buildAndValidateLevel`).
- `src/levels/worlds.ts` (243 L) — Arquitectura modular de la saga de 6 Mundos, progresión evolutiva de armas y cargadores independientes (`CampaignWorldId`, `WorldModulePayload`, `CampaignWorldDescriptor`, `CAMPAIGN_WORLDS`, `registerWorldModule`, `resolveWorldModule`).
- `src/story/campaignStory.ts` (118 L) — Textos narrativos del Mundo 1: intro, epílogo, cliffhanger a Fosas de Marte, registros y logs de Easter Eggs (`LevelNarrative`, `CAMPAIGN_INTRO_TEXT`, `CAMPAIGN_VICTORY_EPILOGUE`, `MATEO_SECRET_LOCKER_LOG`, `ANCIENT_CATACOMB_ALTAR_LOG`, `LEVEL_NARRATIVES`).
- `src/story/radioStory.ts` (346 L) — Diálogos y director reactivo por progreso espacial/vertical de la radio táctica del Cabo Mateo Reyes (`MateoMood`, `RadioTransmission`, `MATEO_RADIO_TRANSMISSIONS`, `MateoRadioDirector`).
- `src/types/index.ts` (653 L) — Constantes, enums e interfaces compartidas entre todos los módulos (`TEX_SIZE`, `TEX_SHIFT`, `TEX_MASK`, `LIGHT_LEVELS`, `TextureId`).
- `src/ui/hudController.ts` (1741 L) — Barra de estado estilo DOOM, radio táctica, ilustraciones de Easter Eggs, toasts, logs y modales de intermisión/victoria (`HudActionCallbacks`, `HudController`).
- `src/ui/mateoRadioPanel.ts` (742 L) — Panel superior derecho de transmisión VHF con retrato pixel-art 32×36 animado de Mateo (estática, sudor, tensión) y osciloscopio de audio reactivo (`MateoRadioPanel`).
- `src/ui/easterEggRenderer.ts` (226 L) — Ilustraciones pixel-art procedurales 128×72 para la foto del Escuadrón Bravo y el casco retro rúnico (`renderEasterEggAttachment`).
- `src/ui/mainMenu.ts` (1456 L) — Menú principal con Selección de Campaña (6 Mundos y cadena de armas), selección de sector, dificultad, récords y ajustes (`MenuModeDescriptor`, `MainMenuCallbacks`, `MainMenu`).
- `src/ui/pauseMenu.ts` (222 L) — Modal de pausa con reanudar, reiniciar, ajustes y salir al menú (`PauseMenuCallbacks`, `PauseMenu`).
- `src/ui/settingsView.ts` (296 L) — Vista reutilizable de ajustes de audio, sensibilidad, escala, táctil y CRT (`SettingsViewOptions`, `buildSettingsViewElement`).
- `src/ui/saveSystem.ts` (313 L) — Persistencia en `localStorage` de partidas, progreso, récords y dificultades (`DIFFICULTY_PROFILES`, `DIFFICULTY_ORDER`, `SavedCampaignState`, `SaveSystem`).
- `src/ui/portraitRenderer.ts` (276 L) — Retrato pixel-art 32×36 del protagonista reactivo a salud y daño (`PortraitExpression`, `PortraitUpdateInput`, `PortraitRenderer`).
- `src/ui/crtOverlay.ts` (51 L) — Overlay CSS activable de scanlines y viñeta CRT (`CrtOverlay`).

> **Nota sobre archivos grandes (no leer innecesariamente):** NO leas `src/assets/textures.ts` (1761 L), `src/assets/sprites.ts` (742 L), `src/assets/enemySprites.ts` (709 L) ni `src/assets/weaponSprites.ts` (464 L) a menos que la tarea pida explícitamente crear nuevos sprites o texturas. Asimismo, evita leer completos los módulos extensos de lógica/UI (`src/audio/soundEngine.ts`, `src/combat/combatManager.ts`, `src/engine/raycaster.ts`, `src/ui/hudController.ts`, `src/ui/mainMenu.ts`, `src/entities/enemyManager.ts`) salvo que la tarea modifique directamente ese subsistema.
