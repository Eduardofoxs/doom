import { DamageDirection } from '../types';

export type PortraitExpression =
  | 'idle'
  | 'rampage'
  | 'pain'
  | 'ouch'
  | 'grin'
  | 'dead';

export interface PortraitUpdateInput {
  dt: number;
  health: number;
  isDead: boolean;
  godMode: boolean;
  damageFlash: number;
  damageDir: DamageDirection;
  ouchTimer: number;
  weaponGrinTimer: number;
  isFiring: boolean;
}

/**
 * 100% Procedural Pixel-Art Protagonist Portrait (Classic DOOM Status Bar Homage).
 * Renders a 32x36 pixel-art UAC Tactical Engineer portrait that reflects 5 health/wound tiers,
 * glances left/center/right, turns toward incoming damage, winces on heavy hits, flashes
 * an evil grin when picking up weapons, and glows with golden eyes in God Mode.
 */
export class PortraitRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private glanceDir: -1 | 0 | 1 = 0;
  private glanceTimer = 1.1;
  private rampageHold = 0;
  private lastRenderKey = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 32;
    this.canvas.height = 36;
    this.canvas.className = 'pb-portrait-canvas';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('PHOBOS BREACH: Unable to create 2D context for PortraitRenderer');
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
  }

  update(state: PortraitUpdateInput): void {
    if (state.isFiring && !state.isDead) {
      this.rampageHold = Math.min(2.0, this.rampageHold + state.dt);
    } else {
      this.rampageHold = Math.max(0, this.rampageHold - state.dt * 3.5);
    }

    this.glanceTimer -= state.dt;
    if (this.glanceTimer <= 0) {
      this.glanceTimer = 0.85 + Math.random() * 1.25;
      const r = Math.random();
      this.glanceDir = r < 0.28 ? -1 : r < 0.56 ? 1 : 0;
    }

    // Determine health damage tier (0 = healthy 80-100%, 4 = critical <20%, 5 = dead)
    let damageTier = 0;
    if (state.isDead || state.health <= 0) {
      damageTier = 5;
    } else if (state.health < 20) {
      damageTier = 4;
    } else if (state.health < 40) {
      damageTier = 3;
    } else if (state.health < 60) {
      damageTier = 2;
    } else if (state.health < 80) {
      damageTier = 1;
    }

    // Priority expression & eye gaze
    let expr: PortraitExpression = 'idle';
    let eyeOffset: -1 | 0 | 1 = this.glanceDir;

    if (state.isDead || state.health <= 0) {
      expr = 'dead';
      eyeOffset = 0;
    } else if (state.ouchTimer > 0.05) {
      expr = 'ouch';
      eyeOffset = 0;
    } else if (state.damageFlash > 0.16) {
      expr = 'pain';
      if (state.damageDir === 'left') eyeOffset = -1;
      else if (state.damageDir === 'right') eyeOffset = 1;
      else eyeOffset = 0;
    } else if (state.weaponGrinTimer > 0.05) {
      expr = 'grin';
      eyeOffset = 0;
    } else if (this.rampageHold > 0.22) {
      expr = 'rampage';
      eyeOffset = 0;
    }

    const key = `${damageTier}|${expr}|${eyeOffset}|${state.godMode ? 1 : 0}`;
    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    this.drawPortrait(damageTier, expr, eyeOffset, state.godMode);
  }

  private rect(x: number, y: number, w: number, h: number, color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }

  private drawPortrait(
    tier: number,
    expr: PortraitExpression,
    eyeOffset: -1 | 0 | 1,
    godMode: boolean
  ): void {
    const c = this.ctx;
    c.clearRect(0, 0, 32, 36);

    // Subtle dark CRT monitor backdrop inside bezel
    this.rect(0, 0, 32, 36, expr === 'pain' || expr === 'ouch' ? '#2c0b0e' : '#12151c');
    this.rect(1, 1, 30, 34, expr === 'pain' || expr === 'ouch' ? '#3b1014' : '#181d26');

    const yDrop = expr === 'dead' ? 3 : 0;

    // Shoulders / UAC armor collar
    this.rect(3, 30, 26, 6, '#2d3a2e');
    this.rect(5, 29, 22, 2, '#435744');
    this.rect(11, 31, 10, 5, '#1f2622');

    // Tactical helmet dome & earpieces
    this.rect(6, 3 + yDrop, 20, 6, '#394a3a');
    this.rect(8, 2 + yDrop, 16, 2, '#516852');
    this.rect(5, 8 + yDrop, 22, 3, '#283329'); // Helmet brow rim
    this.rect(13, 4 + yDrop, 6, 2, '#f0b254'); // UAC gold badge stripe
    this.rect(4, 11 + yDrop, 3, 10, '#2c3539'); // Left comms pod
    this.rect(25, 11 + yDrop, 3, 10, '#2c3539'); // Right comms pod

    // Head & Jaw skin base
    const skinHi = '#e4ad86';
    const skinMid = '#c98c63';
    const skinShd = '#9b6342';
    const skinDeep = '#6f422a';

    this.rect(7, 10 + yDrop, 18, 14, skinMid);
    this.rect(9, 24 + yDrop, 14, 4, skinMid);
    this.rect(11, 28 + yDrop, 10, 2, skinShd); // Chin

    // Cheekbone & forehead shading
    this.rect(7, 10 + yDrop, 2, 13, skinShd);
    this.rect(23, 10 + yDrop, 2, 13, skinShd);
    this.rect(10, 10 + yDrop, 12, 3, skinHi);
    this.rect(9, 20 + yDrop, 2, 5, skinDeep);
    this.rect(21, 20 + yDrop, 2, 5, skinDeep);

    // Hair / Crew-cut sideburns peeking beneath helmet
    this.rect(7, 10 + yDrop, 2, 4, '#3a261a');
    this.rect(23, 10 + yDrop, 2, 4, '#3a261a');

    // Eyebrows
    if (expr === 'grin' || expr === 'rampage') {
      // Fierce V-slanted brows
      this.rect(9, 12 + yDrop, 3, 1, '#2b1b12');
      this.rect(12, 13 + yDrop, 2, 1, '#2b1b12');
      this.rect(20, 12 + yDrop, 3, 1, '#2b1b12');
      this.rect(18, 13 + yDrop, 2, 1, '#2b1b12');
    } else if (expr === 'ouch') {
      this.rect(9, 11 + yDrop, 5, 1, '#2b1b12');
      this.rect(18, 11 + yDrop, 5, 1, '#2b1b12');
    } else {
      this.rect(9, 13 + yDrop, 5, 1, '#2b1b12');
      this.rect(18, 13 + yDrop, 5, 1, '#2b1b12');
    }

    // Eyes
    if (expr === 'dead') {
      this.rect(9, 15 + yDrop, 5, 1, '#3b2319');
      this.rect(18, 15 + yDrop, 5, 1, '#3b2319');
    } else if (godMode) {
      // Classic IDDQD glowing golden eyes!
      this.rect(9, 14 + yDrop, 5, 3, '#ffae19');
      this.rect(18, 14 + yDrop, 5, 3, '#ffae19');
      this.rect(10, 14 + yDrop, 3, 2, '#fff59e');
      this.rect(19, 14 + yDrop, 3, 2, '#fff59e');
    } else {
      const eyeH = expr === 'ouch' ? 3 : 2;
      this.rect(9, 14 + yDrop, 5, eyeH, '#f2ede4');
      this.rect(18, 14 + yDrop, 5, eyeH, '#f2ede4');

      const pxL = 11 + eyeOffset;
      const pxR = 20 + eyeOffset;
      this.rect(pxL, 14 + yDrop, 2, eyeH, '#1d242b');
      this.rect(pxR, 14 + yDrop, 2, eyeH, '#1d242b');
      if (tier >= 3) {
        // Bloodshot tint at low HP
        this.rect(9, 15 + yDrop, 1, 1, '#d93829');
        this.rect(22, 15 + yDrop, 1, 1, '#d93829');
      }
    }

    // Nose bridge & nostrils
    this.rect(15, 14 + yDrop, 2, 6, skinHi);
    this.rect(14, 19 + yDrop, 4, 2, skinShd);
    this.rect(14, 20 + yDrop, 1, 1, skinDeep);
    this.rect(17, 20 + yDrop, 1, 1, skinDeep);

    // Mouth by expression
    const my = 23 + yDrop;
    switch (expr) {
      case 'grin': {
        // Iconic wicked weapon-pickup grin
        this.rect(10, my - 1, 2, 1, '#2a1510');
        this.rect(20, my - 1, 2, 1, '#2a1510');
        this.rect(11, my, 10, 3, '#2a1510');
        this.rect(12, my, 8, 2, '#f5efe6');
        this.rect(14, my + 1, 1, 1, '#c8beb0');
        this.rect(17, my + 1, 1, 1, '#c8beb0');
        break;
      }
      case 'ouch': {
        this.rect(13, my - 1, 6, 5, '#260b0b');
        this.rect(14, my - 1, 4, 1, '#e8dfd5');
        this.rect(14, my + 2, 4, 2, '#9e2424');
        break;
      }
      case 'rampage':
      case 'pain': {
        // Clenched teeth battle snarl
        this.rect(11, my, 10, 3, '#2b1210');
        this.rect(12, my, 8, 1, '#ede5da');
        this.rect(12, my + 2, 8, 1, '#dfd4c6');
        break;
      }
      case 'dead': {
        this.rect(12, my + 1, 8, 2, '#3a1414');
        this.rect(17, my + 3, 2, 3, '#a81818');
        break;
      }
      case 'idle':
      default: {
        this.rect(12, my + 1, 8, 1, '#5a3222');
        this.rect(13, my + 2, 6, 1, skinShd);
        break;
      }
    }

    // Progressive Battle Damage & Blood Overlays (Tiers 1..5)
    if (tier >= 1) {
      // Scuffed cheek & brow bruise
      this.rect(9, 18 + yDrop, 3, 2, '#8b4e3c');
      this.rect(20, 11 + yDrop, 2, 2, '#7d3a34');
    }
    if (tier >= 2) {
      // Temple cut & trickle of blood
      this.rect(21, 10 + yDrop, 2, 5, '#b81d18');
      this.rect(22, 15 + yDrop, 1, 4, '#8f1310');
      this.rect(10, 22 + yDrop, 2, 2, '#9e1c18');
    }
    if (tier >= 3) {
      // Nosebleed & helmet dent
      this.rect(8, 5 + yDrop, 3, 3, '#1e241e');
      this.rect(15, 20 + yDrop, 2, 4, '#c41e18');
      this.rect(8, 16 + yDrop, 2, 5, '#a31714');
    }
    if (tier >= 4) {
      // Critical condition: heavy blood across forehead & chin
      this.rect(10, 10 + yDrop, 4, 3, '#c91b16');
      this.rect(11, 13 + yDrop, 1, 4, '#99120e');
      this.rect(13, 26 + yDrop, 6, 3, '#b01814');
      this.rect(19, 19 + yDrop, 3, 4, '#a61713');
    }
  }
}
