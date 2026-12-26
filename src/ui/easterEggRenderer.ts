import { EasterEggAttachment } from '../types';

/**
 * Renders 100% procedural pixel-art attachments (128x72) for World 1 narrative Easter Eggs:
 * 1. 'squad_photo'  — Creased, taped Polaroid of Bravo Squad (Vargas, Protagonist, Mateo Reyes & Ríos)
 *                     in front of the Stickney Crater drilling tower before Day 0.
 * 2. 'runic_helmet' — Ancient obsidian altar in the Basalt Catacombs bearing a battle-scarred retro
 *                     green combat helmet encircled by glowing alien & dimensional runes.
 */
export function renderEasterEggAttachment(
  canvas: HTMLCanvasElement,
  kind: EasterEggAttachment
): void {
  canvas.width = 128;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;

  if (kind === 'squad_photo') {
    drawSquadPhoto(ctx);
  } else {
    drawRunicHelmetAltar(ctx);
  }
}

function r(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function drawSquadPhoto(ctx: CanvasRenderingContext2D): void {
  // Dark locker metal backing behind taped Polaroid
  r(ctx, 0, 0, 128, 72, '#101619');
  r(ctx, 2, 2, 124, 68, '#172026');

  // Off-white aged Polaroid paper frame
  r(ctx, 10, 4, 108, 64, '#dfd6c5');
  r(ctx, 11, 5, 106, 62, '#ebe3d3');

  // Photo inner viewport (14,7 -> 100x49)
  // Martian dusk sky gradient bands
  r(ctx, 14, 7, 100, 14, '#3d1c24');
  r(ctx, 14, 21, 100, 12, '#6e2d28');
  r(ctx, 14, 33, 100, 10, '#9c4830');

  // Looming Mars crescent in sky
  r(ctx, 22, 11, 10, 10, '#b84b31');
  r(ctx, 24, 10, 6, 12, '#c95b3c');
  r(ctx, 28, 12, 4, 8, '#7a2b24');

  // Distant Omega Drilling Derrick silhouette on Stickney ridge
  r(ctx, 90, 14, 2, 24, '#261419');
  r(ctx, 96, 14, 2, 24, '#261419');
  r(ctx, 89, 14, 10, 2, '#261419');
  r(ctx, 90, 20, 8, 2, '#261419');
  r(ctx, 90, 26, 8, 2, '#261419');
  r(ctx, 93, 10, 2, 5, '#ff6a4d'); // Beacon

  // Jagged Phobos crater ground
  r(ctx, 14, 41, 100, 15, '#3b2824');
  r(ctx, 14, 40, 32, 2, '#523831');
  r(ctx, 76, 39, 38, 3, '#523831');

  // --- SQUADMATE 1 (Left): SGT. VARGAS (heavy armor, mustache) ---
  r(ctx, 24, 36, 16, 20, '#364637'); // Torso armor
  r(ctx, 26, 35, 12, 3, '#4c624d');
  r(ctx, 28, 25, 8, 10, '#ba7f58'); // Head
  r(ctx, 27, 23, 10, 3, '#2d332e'); // Beret
  r(ctx, 29, 28, 2, 1, '#1c1815'); // Eyes
  r(ctx, 33, 28, 2, 1, '#1c1815');
  r(ctx, 29, 31, 6, 2, '#2b1d16'); // Mustache

  // --- SQUADMATE 2 (Center-Left): PROTAGONIST (green UAC tactical helmet) ---
  r(ctx, 43, 35, 18, 21, '#2f3e30'); // Armor
  r(ctx, 45, 34, 14, 3, '#4a5f4b');
  r(ctx, 47, 22, 10, 5, '#3e5240'); // Helmet dome
  r(ctx, 50, 23, 4, 1, '#f0b254'); // Gold UAC stripe
  r(ctx, 48, 27, 8, 8, '#cf9269'); // Face
  r(ctx, 49, 29, 2, 1, '#1b2024');
  r(ctx, 53, 29, 2, 1, '#1b2024');
  r(ctx, 50, 32, 4, 1, '#f2ece1'); // Smile

  // --- SQUADMATE 3 (Center-Right): CABO MATEO REYES (arm slung over protagonist, cyan goggles!) ---
  // Mateo's friendly arm around protagonist's shoulder
  r(ctx, 44, 34, 22, 3, '#2b3e4d');
  r(ctx, 42, 35, 3, 4, '#c98a61'); // Mateo's hand on shoulder

  r(ctx, 62, 35, 18, 21, '#253746'); // Mateo UAC comms jacket
  r(ctx, 65, 38, 3, 2, '#f0b254'); // Badge
  r(ctx, 66, 26, 9, 9, '#c98a61'); // Face
  r(ctx, 65, 22, 11, 4, '#273642'); // Field cap
  r(ctx, 66, 23, 4, 2, '#4ef2c2'); // Raised cyan goggles L
  r(ctx, 71, 23, 4, 2, '#4ef2c2'); // Raised cyan goggles R
  r(ctx, 67, 29, 2, 1, '#182026'); // Eyes
  r(ctx, 72, 29, 2, 1, '#182026');
  r(ctx, 68, 32, 5, 2, '#fff6ea'); // Big warm grin!
  // Peace / V-sign hand raised by Mateo
  r(ctx, 79, 30, 3, 5, '#c98a61');
  r(ctx, 79, 27, 1, 3, '#dfaa84');
  r(ctx, 81, 27, 1, 3, '#dfaa84');

  // --- SQUADMATE 4 (Right): ESP. RÍOS ---
  r(ctx, 84, 37, 15, 19, '#35433a');
  r(ctx, 87, 27, 8, 9, '#a86e4c');
  r(ctx, 86, 25, 10, 3, '#221a17'); // Hair
  r(ctx, 88, 30, 2, 1, '#181818');
  r(ctx, 92, 30, 2, 1, '#181818');
  r(ctx, 89, 33, 4, 1, '#efe7dc');

  // Worn diagonal photo crease & sepia dust specks
  ctx.fillStyle = 'rgba(255, 245, 225, 0.28)';
  for (let i = 0; i < 36; i++) {
    ctx.fillRect(46 + i, 10 + Math.floor(i * 1.25), 1, 1);
  }

  // Handwritten marker scribble on Polaroid bottom margin ("BRAVO - FOBOS")
  const ink = '#2b2623';
  const glyphs = [28, 33, 38, 43, 48, 57, 63, 68, 73, 78, 84, 90];
  for (let i = 0; i < glyphs.length; i++) {
    const gx = glyphs[i];
    r(ctx, gx, 60, 3, 1, ink);
    r(ctx, gx, 61, 1, 3, ink);
    r(ctx, gx + 2, 62, 2, 2, ink);
  }
  // Tiny red heart / star drawn next to Stickney note
  r(ctx, 99, 60, 3, 3, '#b8322a');

  // Two strips of yellow-gray UAC duct tape holding the photo to the locker door
  ctx.fillStyle = 'rgba(218, 194, 118, 0.82)';
  for (let i = 0; i < 12; i++) {
    ctx.fillRect(6 + i, 10 - (i >> 1), 4, 3);
    ctx.fillRect(108 + i, 5 + (i >> 1), 4, 3);
  }
}

function drawRunicHelmetAltar(ctx: CanvasRenderingContext2D): void {
  // Abyssal volcanic cavern void backdrop
  r(ctx, 0, 0, 128, 72, '#09050d');
  r(ctx, 2, 2, 124, 68, '#13081a');

  // Swirling dimensional rift aura behind the altar
  r(ctx, 26, 8, 76, 44, '#1e0b29');
  r(ctx, 36, 12, 56, 36, '#2d0f38');
  r(ctx, 46, 16, 36, 28, '#42133d');

  // Stepped Carved Obsidian Altar Pedestal
  r(ctx, 20, 60, 88, 10, '#121018');
  r(ctx, 20, 60, 88, 2, '#2d263b');
  r(ctx, 30, 53, 68, 7, '#171421');
  r(ctx, 30, 53, 68, 2, '#3d2f52');
  // Crimson rune engravings carved into the obsidian altar front
  const altarRunesX = [38, 50, 62, 74, 86];
  for (const rx of altarRunesX) {
    r(ctx, rx, 56, 3, 1, '#ff3b5c');
    r(ctx, rx + 1, 57, 1, 3, '#ff884d');
    r(ctx, rx - 1, 58, 2, 1, '#d946ef');
  }

  // Ring of 8 Floating Glowing Alien Runes encircling the Retro Helmet
  const runeCoords: readonly [number, number, string][] = [
    [22, 38, '#ff425b'],
    [26, 22, '#c048ff'],
    [40, 11, '#ff7b3b'],
    [62, 7, '#ff3b6b'],
    [84, 11, '#c048ff'],
    [98, 22, '#ff7b3b'],
    [102, 38, '#ff425b'],
    [62, 49, '#ffb03b']
  ];
  for (let i = 0; i < runeCoords.length; i++) {
    const [rx, ry, col] = runeCoords[i];
    // Outer rune glow
    ctx.fillStyle = 'rgba(255, 65, 115, 0.25)';
    ctx.fillRect(rx - 2, ry - 2, 8, 9);
    // Crisp alien glyph strokes
    r(ctx, rx, ry, 4, 1, col);
    r(ctx, rx + 1, ry + 1, 2, 4, '#ffd6e6');
    r(ctx, rx - 1, ry + 2, 2, 1, col);
    r(ctx, rx + 3, ry + 3, 2, 1, col);
  }

  // --- ICONIC RETRO GREEN PRAETOR / COMBAT HELMET ON THE ALTAR ---
  // Drop shadow on pedestal
  r(ctx, 46, 51, 36, 2, '#09060d');

  // Outer helmet shell (classic olive-emerald marine armor)
  r(ctx, 48, 22, 32, 26, '#2f5233');
  r(ctx, 51, 19, 26, 4, '#3f6e44'); // Top crown
  r(ctx, 55, 18, 18, 2, '#588f5d'); // Specular ridge
  r(ctx, 61, 18, 6, 6, '#254028'); // Central forehead vent crest

  // Heavy brow plate
  r(ctx, 47, 26, 34, 4, '#223b25');
  r(ctx, 49, 26, 30, 1, '#66a36c');

  // Iconic angular T-Visor (reflecting crimson/amber dimensional fire!)
  r(ctx, 51, 30, 26, 8, '#101417');
  r(ctx, 53, 31, 22, 6, '#2a121c');
  r(ctx, 54, 32, 9, 3, '#ff4d5e'); // Left breach reflection
  r(ctx, 56, 32, 4, 2, '#ffd166'); // Hot core glint
  r(ctx, 66, 33, 7, 2, '#b83dff'); // Right violet rift reflection

  // Helmet respirator chin guard & cheek pods
  r(ctx, 46, 36, 7, 13, '#38613c'); // Left cheek pod
  r(ctx, 75, 36, 7, 13, '#264529'); // Right cheek pod
  r(ctx, 53, 39, 22, 11, '#2a4a2d'); // Mouthplate
  r(ctx, 58, 41, 12, 8, '#1c2621'); // Silver-dark breather grille
  r(ctx, 60, 42, 2, 6, '#5c6e64');
  r(ctx, 63, 42, 2, 6, '#5c6e64');
  r(ctx, 66, 42, 2, 6, '#5c6e64');

  // Ancient claw battle-scar gouged across left helmet brow
  r(ctx, 51, 21, 2, 5, '#131c14');
  r(ctx, 54, 22, 1, 4, '#131c14');

  // Crimson under-lighting rim on lower helmet edges
  r(ctx, 47, 49, 34, 2, '#b82547');
}
