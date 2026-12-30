# Arquitectura de `src/` y PWA (`public/`)

## Módulos de `src/`

- `src/main.ts` (356 L) — Arranque de la app que genera assets, conecta audio, input, CRT, mundo, entidades, combate, radio táctica, cinemáticas, menús, pausa, aviso móvil de orientación y registro seguro del Service Worker PWA en producción (`bootstrapPhobosBreach`).
- `src/assets/textures.ts` (2983 L) — Generador procedural de texturas de terror `128×128` (con respuesta especular y desaturación escotópica en 32 niveles de luz) y skyboxes atmosféricos `1024×320` (`createProceduralTextureBank`).
- `src/assets/sprites.ts` (751 L) — Banco procedural de sprites `64×64` para props, objetos y enemigos (`ProceduralSpriteBank`).
- `src/assets/enemySprites.ts` (718 L) — Generador pixel-art `64×64` de animaciones y proyectiles enemigos (`EnemyPixelCanvas`, `generateAllEnemySprites`, `generateEnemyProjectileSprites`).
- `src/assets/weaponSprites.ts` (464 L) — Renderizador pixel-art de armas en primera persona y fogonazos con proporción consistente en todas las escalas de resolución (`FirstPersonWeaponRenderer`).
- `src/audio/soundEngine.ts` (2044 L) — Sintetizador Web Audio procedural con bus de voces SFX descartable sin fugas al pausar/reiniciar, radio táctica VHF (clic PTT y estática), bus de cinemáticas y música de 64 pasos (`CinematicAudioGraph`, `MusicTheme`, `ProceduralSoundEngine`).
- `src/combat/combatManager.ts` (2611 L) — Simulación central de combate con pools reutilizables sin GC para billboards/luces/rayos 3D, armas, proyectiles, pickups, barriles, restos post-cinemática y headshots (`CombatManager`).
- `src/combat/weapons.ts` (177 L) — Especificaciones, estado inicial y consumo de munición de armas (`WEAPON_SPECS`, `ALL_WEAPON_IDS`, `createInitialWeaponRuntime`, `hasEnoughAmmo`, `consumeAmmo`, `getAmmoCountForWeapon`).
- `src/combat/particles.ts` (596 L) — Sistema de partículas 2.5D con pool de 760 partículas, colores preempaquetados y conteo activo `O(1)` (`ParticleSystem25D`).
- `src/debug/devMode.ts` (660 L) — Panel de desarrollador oculto (F9 / 5 toques), botón de prueba `"Ver Cinemática Jefe"` y trucos clásicos (`DevModeContext`, `DevModeController`).
- `src/engine/gameLoop.ts` (987 L) — Bucle principal: ticks, escala de resolución interna (`260p`/`380p`/`540p`/`Auto` adaptativo) con preservación exacta de aspecto, disparadores de radio, cinemática del jefe del Nivel 4, transiciones limpias de campaña, pausa, guardado y HUD (`GameLoopCallbacks`, `GameLoop`).
- `src/engine/raycaster.ts` (1623 L) — Raycaster DDA multi-altura `128×128` sin asignaciones por frame, culling AABB de luces dinámicas por celda, ordenamiento in-place sin clausuras, pisos/techos, sprites `64×64`, partículas y linterna focalizada (`Raycaster`).
- `src/engine/world.ts` (649 L) — Estado del nivel en ejecución: muros, puertas, alturas, terminales y descubrimiento del mapa (`MAX_STEP_HEIGHT`, `PLAYER_BODY_HEIGHT`, `World`).
- `src/engine/player.ts` (327 L) — Física de movimiento del jugador: fricción, gravedad, escalones, colisiones y cámara (`MAX_PITCH_SLOPE`, `Player`).
- `src/engine/automapRenderer.ts` (233 L) — Overlay táctico del automapa con niebla de guerra, puertas y objetivos (`AutomapOverlay`).
- `src/entities/enemyManager.ts` (1133 L) — Spawn, IA de navegación, actualización de estado, emisión sin GC a colas de render y ataques enemigos (`EnemyAttackCallbacks`, `EnemyManager`).
- `src/entities/enemyDefs.ts` (271 L) — Estadísticas de arquetipos enemigos, mapeo de sprites y multiplicadores por zona (`ENEMY_SPECS`, `getEnemySpriteId`, `classifyEnemyHitZone`, `EnemyHitZone`, `getHitZoneDamageMultiplier`).
- `src/entities/bossController.ts` (270 L) — Controlador de jefe de 3 fases con invocaciones, furia y muerte (`BossPhase`, `BossHudInfo`, `BossEventHooks`, `BossController`).
- `src/input/inputManager.ts` (570 L) — Entrada unificada de PC (teclado/ratón) y táctil con limpieza de inercia en transiciones y persistencia de ajustes (`InputManager`).
- `src/input/touchControls.ts` (752 L) — Controles multitáctiles simultáneos en pantalla con selección aislada de toques por zona y layout adaptable para móviles horizontales compactos (`TouchOutput`, `TouchControlsOverlay`).
- `src/levels/campaignManager.ts` (448 L) — Progresión de campaña conectada a módulos de mundo, estadísticas, epílogo y cliffhanger (`SectorStatsSummary`, `CampaignVictorySummary`, `CampaignManager`, `formatTimeMMSS`).
- `src/levels/campaignLevels.ts` (1473 L) — Planos ASCII 32×32, verticalidad 2.5D, Easter Eggs secretos y spawns de los 4 niveles del Mundo 1 (`createCampaignLevels`).
- `src/levels/levelBuilder.ts` (828 L) — Compilador de planos ASCII a `LevelMap` con validador BFS de completabilidad (`LevelBlueprintSpec`, `buildAndValidateLevel`).
- `src/levels/worlds.ts` (243 L) — Arquitectura modular de la saga de 6 Mundos, progresión evolutiva de armas y cargadores independientes (`CampaignWorldId`, `WorldModulePayload`, `CampaignWorldDescriptor`, `CAMPAIGN_WORLDS`, `registerWorldModule`, `resolveWorldModule`).
- `src/story/bossCinematic.ts` (2696 L) — Cinemática guionizada de terror visceral en 4 actos (~13 s) en la cámara de Overlord Malakor con restauración limpia de `pitch`/sacudida/tono al saltar, pausar o abortar (`BOSS_CINEMATIC_DURATION_SEC`, `BossCinematicStartOptions`, `BossCinematicCallbacks`, `BossCinematicDirector`).
- `src/story/campaignStory.ts` (118 L) — Textos narrativos del Mundo 1: intro, epílogo, cliffhanger a Fosas de Marte, registros y logs de Easter Eggs (`LevelNarrative`, `CAMPAIGN_INTRO_TEXT`, `CAMPAIGN_VICTORY_EPILOGUE`, `MATEO_SECRET_LOCKER_LOG`, `ANCIENT_CATACOMB_ALTAR_LOG`, `LEVEL_NARRATIVES`).
- `src/story/radioStory.ts` (346 L) — Diálogos y director reactivo por progreso espacial/vertical de la radio táctica del Cabo Mateo Reyes (`MateoMood`, `RadioTransmission`, `MATEO_RADIO_TRANSMISSIONS`, `MateoRadioDirector`).
- `src/types/index.ts` (657 L) — Constantes, enums e interfaces compartidas entre todos los módulos, incluyendo `ControlSettings.showFps` (`TEX_SIZE`, `TEX_SHIFT`, `TEX_MASK`, `SPRITE_SIZE`, `SPRITE_SHIFT`, `SPRITE_MASK`, `LIGHT_LEVELS`, `TextureId`).
- `src/ui/hudController.ts` (1898 L) — Barra de estado estilo DOOM, contador de FPS mostrable/ocultable, radio táctica, ilustraciones de Easter Eggs, layout sin solapamientos en móvil horizontal y modales de muerte/intermisión/victoria (`HudActionCallbacks`, `HudController`).
- `src/ui/mateoRadioPanel.ts` (781 L) — Panel superior derecho de transmisión VHF con retrato pixel-art 32×36 animado de Mateo, osciloscopio reactivo y modo compacto horizontal (`MateoRadioPanel`).
- `src/ui/easterEggRenderer.ts` (226 L) — Ilustraciones pixel-art procedurales 128×72 para la foto del Escuadrón Bravo y el casco retro rúnico (`renderEasterEggAttachment`).
- `src/ui/fullscreen.ts` (226 L) — Helper multiplataforma de Fullscreen API (con bloqueo suave a horizontal en móviles) y banner discreto no bloqueante de sugerencia de giro en orientación vertical (`isFullscreenActive`, `toggleFullscreen`, `onFullscreenChange`, `OrientationHintBanner`).
- `src/ui/mainMenu.ts` (1507 L) — Menú principal `v1.0.0` con botón de Pantalla Completa, Selección de Campaña (6 Mundos y cadena de armas), selección de sector, dificultad, récords y ajustes (`MenuModeDescriptor`, `MainMenuCallbacks`, `MainMenu`).
- `src/ui/pauseMenu.ts` (263 L) — Modal de pausa con reanudar, botón de Pantalla Completa, reiniciar nivel, ajustes y salir al menú (`PauseMenuCallbacks`, `PauseMenu`).
- `src/ui/settingsView.ts` (313 L) — Vista reutilizable de ajustes de audio, sensibilidad, escala de resolución, controles táctiles, eje Y, contador de FPS y filtro CRT (`SettingsViewOptions`, `buildSettingsViewElement`).
- `src/ui/saveSystem.ts` (313 L) — Persistencia en `localStorage` de partidas, progreso, récords y dificultades (`DIFFICULTY_PROFILES`, `DIFFICULTY_ORDER`, `SavedCampaignState`, `SaveSystem`).
- `src/ui/portraitRenderer.ts` (276 L) — Retrato pixel-art 32×36 del protagonista reactivo a salud y daño (`PortraitExpression`, `PortraitUpdateInput`, `PortraitRenderer`).
- `src/ui/crtOverlay.ts` (146 L) — Capa GPU de grano fílmico analógico y viñeta periférica de terror sin coste de CPU por frame, más overlay CSS activable de scanlines CRT (`CrtOverlay`).

## Activos Estáticos y Soporte PWA (`public/`)

- `public/manifest.webmanifest` — Web App Manifest configurado con nombre `Phobos Breach`, `display: "fullscreen"`, `orientation: "landscape"` y tema oscuro `#09070b`.
- `public/sw.js` — Service Worker offline-first compatible con el build `dist/` de Vite (descubre y precachea bundles con hash desde `index.html`, ignora rutas de HMR en desarrollo y sirve la app 100% offline).
- `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png` y `public/icon.svg` — Iconos temáticos pixel-art de *Phobos Breach* para Android, Windows e iOS.

> **Nota sobre archivos grandes (no leer innecesariamente):** NO leas `src/assets/textures.ts` (2983 L), `src/assets/sprites.ts` (751 L), `src/assets/enemySprites.ts` (718 L) ni `src/assets/weaponSprites.ts` (464 L) a menos que la tarea pida explícitamente crear nuevos sprites o texturas. Asimismo, evita leer completos los módulos extensos de lógica/UI (`src/story/bossCinematic.ts`, `src/audio/soundEngine.ts`, `src/combat/combatManager.ts`, `src/engine/raycaster.ts`, `src/ui/hudController.ts`, `src/ui/mainMenu.ts`, `src/entities/enemyManager.ts`) salvo que la tarea modifique directamente ese subsistema.
