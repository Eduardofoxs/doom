# PHOBOS BREACH — `v1.0.0`

<p align="center">
  <img src="./public/icon.svg" alt="Phobos Breach Emblem" width="128" height="128" />
</p>

> **Shooter táctico 2.5D de terror sci-fi retro inspirado en el clásico DOOM (1993).**
> Motor Raycaster multi-altura por software escrito en TypeScript puro, con arte pixel-art y síntesis Web Audio **100% procedurales** (cero texturas, sprites ni archivos MP3/WAV externos), controles híbridos PC/Móvil y soporte **PWA instalable 100% offline** en Android y Windows.

---

## Sinopsis — Mundo 1: Estación Fobos

**Día 0 de la Brecha — Complejo Minero Stickney (UAC-Fobos).**
La perforadora profunda *Omega* ha fracturado una anomalía dimensional bajo el cráter Stickney. En cuestión de minutos, la guarnición cae poseída y los niveles inferiores quedan inundados de refrigerante radiactivo, oscuridad opresiva y entidades del umbral.

Eres el último ingeniero táctico operativo de la estación. Conectado por radio VHF (`114.8 MHz`) con tu compañero del Escuadrón Bravo, el **Cabo Mateo Reyes**, deberás abrirte paso a través de **4 sectores interconectados con verticalidad 2.5D**, recuperar tarjetas de seguridad y prototipos experimentales, descubrir secretos ocultos y descender hasta la catedral de obsidiana para destruir al soberano del portal: **Overlord Malakor**.

### Sectores del Mundo 1 (Campaña Jugable Completa)
1. **Sector 01 — Hangar de Contención:** Complejo industrial de superficie, sótanos a oscuras, plataformas exteriores bajo el cielo de Marte y el casillero secreto del Escuadrón Bravo.
2. **Sector 02 — Reactores de Plasma:** Laboratorios criogénicos, pasarelas elevadas sobre pozos de ácido radiactivo y el prototipo del Rifle de Plasma.
3. **Sector 03 — Catacumbas de Basalto:** Falla volcánica profunda con ríos de magma, emboscadas de Caballeros del Infierno, reliquias rúnicas ocultas y el cañón experimental **BFG-X**.
4. **Sector 04 — El Trono de la Brecha:** Cinemática guionizada de terror visceral en 4 actos y batalla final en 3 fases contra **Overlord Malakor**.

---

## La Saga de 6 Mundos y Evolución de Arsenal

`PHOBOS BREACH` está diseñado sobre una arquitectura modular de **6 Mundos** (`src/levels/worlds.ts`) con una cadena evolutiva de armamento en 4 etapas (**Humanas ➔ Experimentales ➔ Alienígenas ➔ Dimensionales**):

| Capítulo | Mundo | Ambientación | Jefe Final | Etapa de Arsenal | Estado |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Mundo 01** | **Estación Fobos** | Complejo Stickney y Umbral de Obsidiana | Overlord Malakor | `1. Humanas` (+ Prototipos Plasma/BFG-X) | **v1.0.0 Jugable Completo** |
| **Mundo 02** | **Fosas de Marte** | Abismo de Valles Marineris y Fundición | Vulkanor, Coloso de Hierro | `1. Humanas ➔ 2. Experimentales` | Expansión planificada |
| **Mundo 03** | **Velo Orbital** | Acorazado Fantasma UAC *«Acheron»* | Núcleo Parásito Acheron | `2. Experimentales` | Expansión planificada |
| **Mundo 04** | **Planeta Xel-Kar** | Jungla Petrificada y Sol Negro | Soberano Khar-Zul | `3. Alienígenas` | Expansión planificada |
| **Mundo 05** | **Ciudadela de Hueso** | Necrópolis de los Antiguos Caminantes | Arzobispo Morgath | `3. Alienígenas ➔ 4. Dimensionales` | Expansión planificada |
| **Mundo 06** | **El Corazón del Abismo** | Horizonte Primordial de las Seis Brechas | Azaroth, el Horizonte Nulo | `4. Dimensionales` | Expansión planificada |

---

## Características Principales (`v1.0.0`)

- **Motor Raycaster 2.5D Multi-Altura Optimizado (60+ FPS):**
  - Renderizado por software sobre `Uint32Array` con portales DDA front-to-back sin sobredibujado (`zero-overdraw`), escaleras, sótanos, balcones, dinteles superiores, rejillas metálicas transparentes y skyboxes abiertos.
  - Oclusión exacta por píxel (`depthBuffer` 2D) para enemigos, proyectiles, barriles y hasta 760 partículas físicas 2.5D con rebote en pisos y techos.
  - Iluminación dinámica con *AABB culling* por celda, luces estroboscópicas de emergencia, fluorescentes averiados y linterna táctica centrada en la mira con interferencia reactiva al peligro.
  - Pools de memoria preasignados sin *GC spikes* por frame y escalado de resolución (`Auto`, `Alta 380p`, `Media 270p`, `Baja 196p`) con alineación exacta de mira y cinemáticas en cualquier relación de aspecto (`16:9`, `20:9`, `21:9` y vertical).
- **100% Procedural (Cero Assets Externos):**
  - **36 texturas** `64×64` con tablas de sombreado precalculadas (32 niveles de luz) y texturas animadas (lava, ácido, portales).
  - **87 sprites** pixel-art en mundo (6 arquetipos enemigos con 9 cuadros de animación cada uno, proyectiles, llaves, botiquines, barriles explosivos y restos de marines) + **6 armas** en primera persona.
  - **Sintetizador Web Audio Procedural:** Bucle musical industrial/horror de 64 pasos (3 temas dinámicos), SFX espaciales para las 6 armas y enemigos, latido cardíaco acelerado a baja salud y radio VHF con clic PTT, estática y osciloscopio en vivo.
- **Combate Visceral y Narrativa Reactiva:**
  - Detección anatómica de impactos con **Headshots críticos** (multiplicador de daño, hitmarker dorado/carmesí y crujido craneal), desmembramiento en *gibs* y salpicaduras de sangre arterial persistentes sobre el visor.
  - Transmisiones reactivas por progreso espacial del **Cabo Mateo Reyes**, terminales con ilustraciones pixel-art de *Easter Eggs* y cinemática de jefe de ~13 segundos en 4 actos.
  - Guardado automático de campaña por sector, selección de dificultad (*Recluta*, *Veterano*, *Pesadilla*) y tabla local de récords en `localStorage`.

---

## Controles

### PC (Teclado y Ratón)
| Acción | Control |
| :--- | :--- |
| **Moverse / Strafe** | `W` `A` `S` `D` (o Flechas `↑` `↓`) |
| **Correr (Sprint)** | Mantener `Shift` |
| **Apuntar 3D (Giro + Mira Vertical)** | Ratón *(Pointer Lock al hacer clic; fallback con Clic Derecho / arrastre)* |
| **Disparar** | `Clic Izquierdo`, `F` o `Espacio` *(cuando no hay objeto interactuable enfrente)* |
| **Interactuar (Puertas, Terminales, Secretos)** | `E` o `Espacio` contextual |
| **Cambiar de Arma** | Teclas `1` – `6`, `Rueda del Ratón` o `Q` |
| **Automapa Táctico** | `Tab` o `M` |
| **Pausa / Ajustes / Pantalla Completa** | `ESC` |
| **Reintento Rápido al Morir** | `R` |

### Móvil y Pantallas Táctiles (Multitouch Simultáneo)
- **Mano Izquierda — Joystick Virtual Analógico:** Arrastra en la mitad izquierda para caminar y hacer *strafe* en 360°; empuja al borde exterior (o toca `RUN`) para esprintar.
- **Mano Derecha — Cámara Libre 3D + Botón `FUEGO`:** Desliza en la zona derecha para girar horizontal y verticalmente. El botón `FUEGO` soporta **disparo continuo y arrastre de puntería simultáneo** sin soltar el gatillo.
- **Acciones Rápidas:** Botón contextual `⚡ USAR` (puertas/terminales/secretos), `◀ ANT` / `▶ SIG` para cambiar de arma, `🗺 MAPA` y `⏸ PAUSA` en la barra superior sin solapamientos en pantallas horizontales compactas.

---

## Instalación como PWA 100% Offline (Android y Windows)

`PHOBOS BREACH` incluye Web App Manifest (`public/manifest.webmanifest`), iconos dedicados y un Service Worker offline-first (`public/sw.js`) que precachea automáticamente el motor compilado para jugar sin conexión a Internet.

### En Android (Chrome / Edge / Brave)
1. Abre la URL del juego compilado/desplegado (o en tu red local HTTPS / `localhost`).
2. Toca el menú del navegador (`⋮`) y selecciona **«Instalar aplicación»** o **«Añadir a pantalla de inicio»**.
3. Ábrela desde su icono **Phobos Breach**: arrancará a **pantalla completa en orientación horizontal** y funcionará **100% offline** (incluso en Modo Avión).

### En Windows 10 / 11 (Microsoft Edge / Google Chrome)
1. Abre el juego en Chrome o Edge.
2. Haz clic en el icono **Instalar Phobos Breach** (`⊕` / monitor con flecha) situado a la derecha de la barra de direcciones.
3. Confirma **Instalar**: el juego se ejecutará en su propia ventana nativa sin barras del navegador, con acceso directo en el Menú Inicio/Escritorio y soporte offline completo.

*(En iOS / iPadOS Safari: toca el botón **Compartir** ➔ **Añadir a pantalla de inicio**).*

---

## Comandos de Desarrollo y Producción

Requisitos previos: **Node.js 18+** y **npm**.

```bash
# 1. Instalar dependencias
npm install

# 2. Servidor de desarrollo con acceso en red local (para probar en PC y teléfono por Wi-Fi)
npm run dev -- --host

# 3. Verificación estricta de tipos TypeScript + compilación optimizada de producción en dist/
npm run build

# 4. Previsualizar localmente el build de producción (incluye prueba real de PWA y Service Worker offline)
npm run preview
```

> **Nota sobre el Service Worker en desarrollo:** El registro de `sw.js` se activa únicamente en builds de producción (`import.meta.env.PROD`) y desregistra cualquier Service Worker previo cuando corres `npm run dev`, garantizando recarga instantánea (HMR) sin cachés obsoletas durante el desarrollo.
