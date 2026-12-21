# Arquitectura de `src/`

- `src/main.ts` (321 L) — Arranque de la app que genera assets y conecta audio, input, CRT, mundo, entidades, combate, menús y pausa (`bootstrapPhobosBreach`).
- `src/assets/textures.ts` (1761 L) — Generador procedural de texturas 64×64 y skyboxes (`createProceduralTextureBank`).
- `src/assets/sprites.ts` (742 L) — Banco procedural de sprites para props, objetos y enemigos (`ProceduralSpriteBank`).
- `src/assets/enemySprites.ts` (709 L) — Generador pixel-art de animaciones y proyectiles enemigos (`EnemyPixelCanvas`, `generateAllEnemySprites`, `generateEnemyProjectileSprites`).
- `src/assets/weaponSprites.ts` (464 L) — Renderizador pixel-art de armas en primera persona y fogonazos (`FirstPersonWeaponRenderer`).
- `src/audio/soundEngine.ts` (1849 L) — Sintetizador Web Audio procedural para SFX y música de 64 pasos (`MusicTheme`, `ProceduralSoundEngine`).
- `src/combat/combatManager.ts` (2445 L) — Simulación central de combate: armas, proyectiles, pickups, barriles, luces dinámicas y zonas de impacto (`CombatManager`).
- `src/combat/weapons.ts` (177 L) — Especificaciones, estado inicial y consumo de munición de armas (`WEAPON_SPECS`, `ALL_WEAPON_IDS`, `createInitialWeaponRuntime`, `hasEnoughAmmo`, `consumeAmmo`, `getAmmoCountForWeapon`).
- `src/combat/particles.ts` (486 L) — Sistema de partículas 2.5D con pool de hasta 760 partículas (`ParticleSystem25D`).
- `src/debug/devMode.ts` (646 L) — Panel de desarrollador oculto (F9 / 5 toques) y trucos clásicos (`DevModeContext`, `DevModeController`).
- `src/engine/gameLoop.ts` (765 L) — Bucle principal: ticks, escala dinámica, transiciones de campaña, pausa, guardado y HUD (`GameLoopCallbacks`, `GameLoop`).
- `src/engine/raycaster.ts` (1301 L) — Raycaster DDA por software para muros, pisos/techos, sprites, partículas, iluminación y linterna (`Raycaster`).
- `src/engine/world.ts` (649 L) — Estado del nivel en ejecución: muros, puertas, alturas, terminales y descubrimiento del mapa (`MAX_STEP_HEIGHT`, `PLAYER_BODY_HEIGHT`, `World`).
- `src/engine/player.ts` (327 L) — Física de movimiento del jugador: fricción, gravedad, escalones, colisiones y cámara (`MAX_PITCH_SLOPE`, `Player`).
- `src/engine/automapRenderer.ts` (233 L) — Overlay táctico del automapa con niebla de guerra, puertas y objetivos (`AutomapOverlay`).
- `src/entities/enemyManager.ts` (1121 L) — Spawn, IA de navegación, actualización de estado y ataques enemigos (`EnemyAttackCallbacks`, `EnemyManager`).
- `src/entities/enemyDefs.ts` (271 L) — Estadísticas de arquetipos enemigos, mapeo de sprites y multiplicadores por zona (`ENEMY_SPECS`, `getEnemySpriteId`, `classifyEnemyHitZone`, `EnemyHitZone`, `getHitZoneDamageMultiplier`).
- `src/entities/bossController.ts` (270 L) — Controlador de jefe de 3 fases con invocaciones, furia y muerte (`BossPhase`, `BossHudInfo`, `BossEventHooks`, `BossController`).
- `src/input/inputManager.ts` (553 L) — Entrada unificada de PC (teclado/ratón) y táctil con persistencia de ajustes (`InputManager`).
- `src/input/touchControls.ts` (652 L) — Controles multitáctiles en pantalla: joystick, cámara y botones (`TouchOutput`, `TouchControlsOverlay`).
- `src/levels/campaignManager.ts` (417 L) — Progresión de 4 sectores, estadísticas y formato de tiempos (`SectorStatsSummary`, `CampaignVictorySummary`, `CampaignManager`, `formatTimeMMSS`).
- `src/levels/campaignLevels.ts` (594 L) — Planos ASCII 32×32 y spawns de los 4 niveles de campaña (`createCampaignLevels`).
- `src/levels/levelBuilder.ts` (535 L) — Compilador de planos ASCII a `LevelMap` con validador BFS de completabilidad (`LevelBlueprintSpec`, `buildAndValidateLevel`).
- `src/story/campaignStory.ts` (91 L) — Textos narrativos: intro, epílogo, títulos, briefings y logs (`LevelNarrative`, `CAMPAIGN_INTRO_TEXT`, `CAMPAIGN_VICTORY_EPILOGUE`, `LEVEL_NARRATIVES`).
- `src/types/index.ts` (647 L) — Constantes, enums e interfaces compartidas entre todos los módulos (`TEX_SIZE`, `TEX_SHIFT`, `TEX_MASK`, `LIGHT_LEVELS`, `TextureId`).
- `src/ui/hudController.ts` (1635 L) — Barra de estado estilo DOOM, toasts, logs, modales de intermisión/victoria y enlaces a pausa/dev (`HudActionCallbacks`, `HudController`).
- `src/ui/mainMenu.ts` (1183 L) — Menú principal con campaña, selección de nivel, dificultad, récords y ajustes (`MenuModeDescriptor`, `MainMenuCallbacks`, `MainMenu`).
- `src/ui/pauseMenu.ts` (222 L) — Modal de pausa con reanudar, reiniciar, ajustes y salir al menú (`PauseMenuCallbacks`, `PauseMenu`).
- `src/ui/settingsView.ts` (296 L) — Vista reutilizable de ajustes de audio, sensibilidad, escala, táctil y CRT (`SettingsViewOptions`, `buildSettingsViewElement`).
- `src/ui/saveSystem.ts` (313 L) — Persistencia en `localStorage` de partidas, progreso, récords y dificultades (`DIFFICULTY_PROFILES`, `DIFFICULTY_ORDER`, `SavedCampaignState`, `SaveSystem`).
- `src/ui/portraitRenderer.ts` (276 L) — Retrato pixel-art 32×36 del protagonista reactivo a salud y daño (`PortraitExpression`, `PortraitUpdateInput`, `PortraitRenderer`).
- `src/ui/crtOverlay.ts` (51 L) — Overlay CSS activable de scanlines y viñeta CRT (`CrtOverlay`).

> **Nota sobre archivos grandes (no leer innecesariamente):** NO leas `src/assets/textures.ts` (1761 L), `src/assets/sprites.ts` (742 L), `src/assets/enemySprites.ts` (709 L) ni `src/assets/weaponSprites.ts` (464 L) a menos que la tarea pida explícitamente crear nuevos sprites o texturas. Asimismo, evita leer completos los módulos extensos de lógica/UI (`src/audio/soundEngine.ts`, `src/combat/combatManager.ts`, `src/engine/raycaster.ts`, `src/ui/hudController.ts`, `src/ui/mainMenu.ts`, `src/entities/enemyManager.ts`) salvo que la tarea modifique directamente ese subsistema.
