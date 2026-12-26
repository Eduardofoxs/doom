import { PlayerState, WeaponId, WeaponRuntimeState } from '../types';

const VM_W = 140;
const VM_H = 110;

interface PixelCanvas {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function createPixelCanvas(w = VM_W, h = VM_H): PixelCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function fillRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** Draws a classic jagged pixel-art DOOM muzzle flash star */
function drawMuzzleStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  outerColor: string,
  midColor: string,
  coreColor: string
): void {
  const spikes = 8;
  for (let i = 0; i < spikes; i++) {
    const ang = (i / spikes) * Math.PI * 2 + 0.25;
    const len = i % 2 === 0 ? radius : radius * 0.65;
    const steps = Math.ceil(len);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const px = cx + Math.cos(ang) * s;
      const py = cy + Math.sin(ang) * s * 0.78;
      const size = Math.max(2, Math.round((1 - t) * 7));
      fillRect(
        ctx,
        px - (size >> 1),
        py - (size >> 1),
        size,
        size,
        t < 0.35 ? coreColor : t < 0.7 ? midColor : outerColor
      );
    }
  }
  fillRect(ctx, cx - 6, cy - 5, 12, 10, midColor);
  fillRect(ctx, cx - 3, cy - 3, 6, 6, coreColor);
}

/** Draws gloved DOOM marine hand grip at base of centered weapon */
function drawGlovedHand(ctx: CanvasRenderingContext2D, cx: number, yTop: number, w = 24): void {
  // Armored brown-tan marine combat glove + dark wrist cuff
  fillRect(ctx, cx - (w >> 1), yTop, w, 16, '#5c3c28');
  fillRect(ctx, cx - (w >> 1) + 2, yTop + 1, w - 4, 4, '#7d543a');
  // Knuckle ridges
  for (let kx = cx - (w >> 1) + 3; kx < cx + (w >> 1) - 3; kx += 5) {
    fillRect(ctx, kx, yTop + 2, 3, 3, '#96684a');
  }
  // Armored UAC wrist gauntlet
  fillRect(ctx, cx - (w >> 1) - 2, yTop + 14, w + 4, 20, '#2b3038');
  fillRect(ctx, cx - (w >> 1), yTop + 15, w, 3, '#4e5663');
}

/**
 * First-Person Procedural Pixel-Art Viewmodel Renderer for all 6 Classic Weapons.
 * Pre-renders crisp 140x110 pixel-art animation frames at startup for zero-overhead 60+ FPS blitting.
 */
export class FirstPersonWeaponRenderer {
  private readonly chainsawFrames: HTMLCanvasElement[] = [];
  private readonly pistolIdle: HTMLCanvasElement;
  private readonly pistolFire: HTMLCanvasElement;
  private readonly shotgunIdle: HTMLCanvasElement;
  private readonly shotgunFire: HTMLCanvasElement;
  private readonly shotgunPump1: HTMLCanvasElement;
  private readonly shotgunPump2: HTMLCanvasElement;
  private readonly chaingunSpin: HTMLCanvasElement[] = [];
  private readonly chaingunFlash: HTMLCanvasElement[] = [];
  private readonly chaingunHeatOverlay: HTMLCanvasElement;
  private readonly plasmaIdle: HTMLCanvasElement[] = [];
  private readonly plasmaFire: HTMLCanvasElement;
  private readonly bfgIdle: HTMLCanvasElement;
  private readonly bfgCharge: HTMLCanvasElement;
  private readonly bfgFire: HTMLCanvasElement;

  constructor() {
    // [1] Chainsaw / Plasma Saw (2 buzzing teeth phases + cutting spark frame)
    this.chainsawFrames.push(
      this.bakeChainsaw(0, false),
      this.bakeChainsaw(1, false),
      this.bakeChainsaw(0, true),
      this.bakeChainsaw(1, true)
    );

    // [2] Tactical Pistol
    this.pistolIdle = this.bakePistol(false);
    this.pistolFire = this.bakePistol(true);

    // [3] Combat Shotgun (idle, blast, pump-back, pump-forward)
    this.shotgunIdle = this.bakeShotgun('idle');
    this.shotgunFire = this.bakeShotgun('fire');
    this.shotgunPump1 = this.bakeShotgun('pump1');
    this.shotgunPump2 = this.bakeShotgun('pump2');

    // [4] Rotary Chaingun (3 barrel rotation phases + muzzle flash + thermal glow overlay)
    for (let p = 0; p < 3; p++) {
      this.chaingunSpin.push(this.bakeChaingun(p, false));
      this.chaingunFlash.push(this.bakeChaingun(p, true));
    }
    this.chaingunHeatOverlay = this.bakeChaingunHeat();

    // [5] Plasma Rifle (2 pulsing idle frames + blinding ion discharge)
    this.plasmaIdle.push(this.bakePlasma(0, false), this.bakePlasma(1, false));
    this.plasmaFire = this.bakePlasma(0, true);

    // [6] BFG-X Dreadnought Cannon (idle, reactor charge, catastrophic emerald discharge)
    this.bfgIdle = this.bakeBfg('idle');
    this.bfgCharge = this.bakeBfg('charge');
    this.bfgFire = this.bakeBfg('fire');
  }

  /** Renders the active first-person weapon viewmodel onto the main 2D canvas */
  render(
    ctx: CanvasRenderingContext2D,
    screenW: number,
    screenH: number,
    player: PlayerState,
    wpn: WeaponRuntimeState,
    elapsedSeconds: number
  ): void {
    const sprite = this.selectFrame(wpn, elapsedSeconds);

    // Scale viewmodel proportionally to shorter viewport axis across Baja/Media/Alta/Auto without aspect jump
    const shortAxis = Math.min(screenW, screenH);
    const scale = Math.max(0.75, (shortAxis / 110) * 0.62);
    const drawW = Math.round(VM_W * scale);
    const drawH = Math.round(VM_H * scale);

    // Classic DOOM figure-8 walking weapon bob
    const speedRatio = Math.min(1.25, Math.hypot(player.velX, player.velY) / 4.0);
    const bobX = Math.cos(player.bobPhase * 0.5) * speedRatio * 9 * scale * 0.45;
    const bobY = Math.abs(Math.sin(player.bobPhase * 0.5)) * speedRatio * 7 * scale * 0.45;

    // Chainsaw continuous melee vibration
    let vibX = 0;
    let vibY = 0;
    if (wpn.activeWeapon === WeaponId.CHAINSAW) {
      const amp = wpn.sawCutting ? 4.2 : 1.1;
      vibX = Math.sin(wpn.sawBuzzPhase * 47) * amp * scale * 0.4;
      vibY = Math.cos(wpn.sawBuzzPhase * 61) * amp * scale * 0.4;
    } else if (wpn.bfgCharging) {
      vibX = Math.sin(elapsedSeconds * 55) * 2.2 * scale * 0.4;
      vibY = Math.cos(elapsedSeconds * 63) * 1.8 * scale * 0.4;
    }

    // Recoil kick + smooth weapon lower/raise offset + subtle Freelook vertical pitch parallax
    const recoilPx = wpn.recoil * 16 * scale * 0.5;
    const switchDropPx = wpn.switchOffset * drawH * 0.95;
    const pitchSwayPx = Math.max(-6, Math.min(7, -player.pitch * 13)) * scale * 0.4;

    const destX = Math.round((screenW - drawW) * 0.5 + bobX + vibX);
    // Extra +15px bleed below bottom edge so recoil/bob/pitch never exposes floating bottom cutoff
    const destY = Math.round(
      screenH - drawH + 15 * scale * 0.4 + bobY + vibY + recoilPx + switchDropPx + pitchSwayPx
    );

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprite, destX, destY, drawW, drawH);

    // Overlay progressive thermal barrel glow on Chaingun when hot
    if (wpn.activeWeapon === WeaponId.CHAINGUN && wpn.heat > 0.08) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.88, wpn.heat * 0.92);
      ctx.drawImage(this.chaingunHeatOverlay, destX, destY, drawW, drawH);
      ctx.restore();
    }
  }

  private selectFrame(wpn: WeaponRuntimeState, elapsed: number): HTMLCanvasElement {
    const flashing = wpn.muzzleTimer > 0;
    switch (wpn.activeWeapon) {
      case WeaponId.CHAINSAW: {
        const toothPhase = ((wpn.sawBuzzPhase * 18) | 0) & 1;
        return this.chainsawFrames[(wpn.sawCutting ? 2 : 0) + toothPhase];
      }
      case WeaponId.PISTOL:
        return flashing ? this.pistolFire : this.pistolIdle;

      case WeaponId.SHOTGUN: {
        if (flashing) return this.shotgunFire;
        if (wpn.pumpProgress > 0.5) return this.shotgunPump1;
        if (wpn.pumpProgress > 0.05) return this.shotgunPump2;
        return this.shotgunIdle;
      }

      case WeaponId.CHAINGUN: {
        const phase = ((wpn.spinPhase * 3) | 0) % 3;
        return flashing ? this.chaingunFlash[phase] : this.chaingunSpin[phase];
      }

      case WeaponId.PLASMA: {
        if (flashing) return this.plasmaFire;
        const pulse = ((elapsed * 4) | 0) & 1;
        return this.plasmaIdle[pulse];
      }

      case WeaponId.BFG: {
        if (flashing) return this.bfgFire;
        if (wpn.bfgCharging) return this.bfgCharge;
        return this.bfgIdle;
      }
    }
  }

  private bakeChainsaw(toothPhase: number, cutting: boolean): HTMLCanvasElement {
    const { canvas, ctx } = createPixelCanvas();

    if (cutting) {
      drawMuzzleStar(ctx, 72, 34, 22, '#ff6a00', '#ffcf40', '#ffffff');
    }

    // Angled heavy plasma-saw guide bar extending forward-center
    for (let i = 0; i < 42; i++) {
      const bx = 78 - Math.round(i * 0.22);
      const by = 68 - i;
      fillRect(ctx, bx - 9, by, 18, 2, '#5a6370');
      fillRect(ctx, bx - 6, by, 12, 2, '#8b95a6');
      fillRect(ctx, bx - 2, by, 4, 2, '#28303b');

      // Alternating energized plasma chain teeth along left & right edges
      if (((i + toothPhase * 2) & 3) < 2) {
        fillRect(ctx, bx - 12, by, 3, 2, cutting ? '#fff2a6' : '#52f2ff');
        fillRect(ctx, bx + 9, by, 3, 2, cutting ? '#fff2a6' : '#52f2ff');
      }
    }
    // Rounded blade tip
    fillRect(ctx, 62, 24, 14, 4, '#7c8696');
    fillRect(ctx, 60, 22, 18, 2, cutting ? '#ffae38' : '#52f2ff');

    // Heavy industrial hazard-yellow motor cowling
    fillRect(ctx, 48, 66, 52, 28, '#2b2e36');
    fillRect(ctx, 51, 68, 46, 22, '#cc7b19');
    fillRect(ctx, 53, 70, 42, 5, '#f0a630');
    // Black cooling vents
    for (let vy = 77; vy <= 85; vy += 3) {
      fillRect(ctx, 58, vy, 24, 2, '#1d2026');
    }
    // Tubular top roll-bar handle + left marine hand
    fillRect(ctx, 40, 62, 56, 4, '#434954');
    drawGlovedHand(ctx, 52, 58, 20);
    drawGlovedHand(ctx, 88, 86, 24);

    return canvas;
  }

  private bakePistol(firing: boolean): HTMLCanvasElement {
    const { canvas, ctx } = createPixelCanvas();
    const cx = 70;
    const kickY = firing ? 5 : 0;

    if (firing) {
      drawMuzzleStar(ctx, cx, 42, 21, '#e8521a', '#ffbe3b', '#ffffe0');
    }

    // Gunmetal slide in perspective
    fillRect(ctx, cx - 8, 48 + kickY, 16, 28, '#2b303a');
    fillRect(ctx, cx - 6, 48 + kickY, 12, 24, '#4b5362');
    fillRect(ctx, cx - 3, 46 + kickY, 6, 18, '#6e798c');
    // Muzzle bore & glowing tritium iron sights
    fillRect(ctx, cx - 2, 45 + kickY, 4, 3, '#12151a');
    fillRect(ctx, cx - 5, 68 + kickY, 2, 2, '#5eff8a');
    fillRect(ctx, cx + 3, 68 + kickY, 2, 2, '#5eff8a');
    fillRect(ctx, cx - 1, 47 + kickY, 2, 2, '#ff6e4a');

    // Slide blowback chamber port when firing
    if (firing) {
      fillRect(ctx, cx - 2, 55 + kickY, 4, 6, '#ffb84d');
    }

    drawGlovedHand(ctx, cx, 74 + kickY, 26);
    return canvas;
  }

  private bakeShotgun(mode: 'idle' | 'fire' | 'pump1' | 'pump2'): HTMLCanvasElement {
    const { canvas, ctx } = createPixelCanvas();
    const cx = 70;

    if (mode === 'fire') {
      drawMuzzleStar(ctx, cx, 35, 29, '#ff4d14', '#ffcc38', '#ffffff');
    }

    if (mode === 'pump1' || mode === 'pump2') {
      // Angled pump-action reload pose!
      const shift = mode === 'pump1' ? 8 : 3;
      // Diagonal steel barrel & receiver
      for (let i = 0; i < 44; i++) {
        const bx = 54 + Math.round(i * 0.65);
        const by = 34 + i;
        fillRect(ctx, bx, by, 13, 3, '#333945');
        fillRect(ctx, bx + 2, by, 8, 2, '#626c7d');
      }
      // Ribbed walnut/polymer pump forend racked back by left hand
      const px = 58 + Math.round((14 + shift) * 0.65);
      const py = 46 + shift;
      fillRect(ctx, px - 2, py, 18, 14, '#6e4226');
      for (let ry = py + 2; ry < py + 12; ry += 3) {
        fillRect(ctx, px, ry, 14, 2, '#4a2a16');
      }
      drawGlovedHand(ctx, px + 4, py + 8, 22);
      drawGlovedHand(ctx, 90, 82, 24);
      return canvas;
    }

    const kickY = mode === 'fire' ? 6 : 0;
    // Perspective centered Combat Shotgun barrel & heatshield
    fillRect(ctx, cx - 7, 42 + kickY, 14, 38, '#262b33');
    fillRect(ctx, cx - 5, 40 + kickY, 10, 34, '#4c5563');
    fillRect(ctx, cx - 2, 39 + kickY, 4, 30, '#788496');
    // Dark twin bore / under-barrel magazine tube
    fillRect(ctx, cx - 2, 39 + kickY, 4, 4, '#111317');
    // Ventilated heatshield ports
    for (let vy = 47 + kickY; vy <= 63 + kickY; vy += 4) {
      fillRect(ctx, cx - 4, vy, 2, 2, '#1d2129');
      fillRect(ctx, cx + 2, vy, 2, 2, '#1d2129');
    }
    // Ribbed dark-wood / polymer pump grip base
    fillRect(ctx, cx - 10, 68 + kickY, 20, 16, '#5e3820');
    fillRect(ctx, cx - 8, 70 + kickY, 16, 3, '#7d4d2f');
    fillRect(ctx, cx - 8, 76 + kickY, 16, 3, '#3d2211');

    drawGlovedHand(ctx, cx, 82 + kickY, 28);
    return canvas;
  }

  private bakeChaingun(spinPhase: number, firing: boolean): HTMLCanvasElement {
    const { canvas, ctx } = createPixelCanvas();
    const cx = 70;
    const kickY = firing ? 3 : 0;

    if (firing) {
      drawMuzzleStar(ctx, cx - 10 + spinPhase * 10, 40, 24, '#ff551a', '#ffd24d', '#ffffff');
      drawMuzzleStar(ctx, cx + 8 - spinPhase * 8, 42, 18, '#ff551a', '#ffd24d', '#ffffff');
    }

    // 4 Rotating Gatling Barrels in perspective cluster
    const offsets = [
      [-12, -5, 2, 9],
      [-9, -2, 5, 11],
      [-11, -3, 4, 10]
    ][spinPhase];

    for (const ox of offsets) {
      fillRect(ctx, cx + ox - 2, 43 + kickY, 5, 34, '#323842');
      fillRect(ctx, cx + ox - 1, 43 + kickY, 3, 34, '#6d7787');
      fillRect(ctx, cx + ox, 43 + kickY, 1, 34, '#9aa5b8');
    }

    // Heavy perforated barrel clamp discs
    fillRect(ctx, cx - 16, 48 + kickY, 32, 5, '#252a33');
    fillRect(ctx, cx - 15, 49 + kickY, 30, 2, '#5a6373');
    fillRect(ctx, cx - 17, 63 + kickY, 34, 6, '#252a33');
    fillRect(ctx, cx - 16, 64 + kickY, 32, 3, '#5a6373');

    // Heavy armored rotary motor housing & brass ammo belt feed on right
    fillRect(ctx, cx - 22, 73 + kickY, 44, 38, '#2d323b');
    fillRect(ctx, cx - 19, 75 + kickY, 38, 8, '#4a5261');
    for (let by = 77 + kickY; by <= 98 + kickY; by += 4) {
      fillRect(ctx, cx + 21, by, 8, 2, '#d9a738');
    }

    return canvas;
  }

  private bakeChaingunHeat(): HTMLCanvasElement {
    const { canvas, ctx } = createPixelCanvas();
    const cx = 70;
    fillRect(ctx, cx - 14, 43, 28, 26, 'rgba(255, 75, 20, 0.55)');
    fillRect(ctx, cx - 11, 43, 22, 16, 'rgba(255, 165, 45, 0.72)');
    fillRect(ctx, cx - 8, 43, 16, 8, 'rgba(255, 230, 130, 0.85)');
    return canvas;
  }

  private bakePlasma(pulsePhase: number, firing: boolean): HTMLCanvasElement {
    const { canvas, ctx } = createPixelCanvas();
    const cx = 70;
    const kickY = firing ? 5 : 0;

    if (firing) {
      drawMuzzleStar(ctx, cx, 38, 28, '#1a75ff', '#52ecff', '#ffffff');
    }

    // Wide UAC futuristic energy accelerator cowling
    fillRect(ctx, cx - 18, 52 + kickY, 36, 48, '#363d4a');
    fillRect(ctx, cx - 14, 45 + kickY, 28, 46, '#566073');
    fillRect(ctx, cx - 8, 41 + kickY, 16, 14, '#272d38');

    // Glowing cyan magnetic containment coils down the top spine
    const coilCore = firing ? '#ffffff' : pulsePhase === 0 ? '#75f6ff' : '#33ccff';
    const coilEdge = '#1488e0';
    for (let cy = 48 + kickY; cy <= 74 + kickY; cy += 6) {
      fillRect(ctx, cx - 10, cy, 20, 4, coilEdge);
      fillRect(ctx, cx - 8, cy + 1, 16, 2, coilCore);
    }

    // Copper heat-sink side fins
    for (let fy = 58 + kickY; fy <= 82 + kickY; fy += 5) {
      fillRect(ctx, cx - 20, fy, 4, 3, '#b56e3c');
      fillRect(ctx, cx + 16, fy, 4, 3, '#b56e3c');
    }

    drawGlovedHand(ctx, cx, 88 + kickY, 30);
    return canvas;
  }

  private bakeBfg(state: 'idle' | 'charge' | 'fire'): HTMLCanvasElement {
    const { canvas, ctx } = createPixelCanvas();
    const cx = 70;
    const kickY = state === 'fire' ? 9 : 0;

    if (state === 'fire') {
      drawMuzzleStar(ctx, cx, 34, 40, '#1fbf48', '#7dff96', '#ffffff');
    } else if (state === 'charge') {
      drawMuzzleStar(ctx, cx, 42, 22, '#149936', '#5eff82', '#e0ffe8');
    }

    // Massive dreadnought twin-jaw BFG-X barrel chassis
    fillRect(ctx, cx - 32, 54 + kickY, 64, 54, '#272c33');
    fillRect(ctx, cx - 28, 48 + kickY, 56, 48, '#464f5c');
    fillRect(ctx, cx - 22, 43 + kickY, 44, 14, '#677385');

    // Open central magnetic plasma aperture
    fillRect(ctx, cx - 12, 42 + kickY, 24, 30, '#131a16');

    // Glowing emerald BFG-X reactor core inside aperture
    const coreColor =
      state === 'fire' ? '#ffffff' : state === 'charge' ? '#b8ffc8' : '#3be868';
    const auraColor = state === 'idle' ? '#198c38' : '#4dff79';
    fillRect(ctx, cx - 10, 45 + kickY, 20, 22, auraColor);
    fillRect(ctx, cx - 6, 49 + kickY, 12, 14, coreColor);

    // Caution stripes on heavy side stabilizer pods
    for (let sx = -28; sx <= -18; sx += 4) {
      fillRect(ctx, cx + sx, 76 + kickY, 2, 8, '#e0a826');
      fillRect(ctx, cx - sx - 2, 76 + kickY, 2, 8, '#e0a826');
    }

    return canvas;
  }
}
