import { DOOR_CODE, PlayerState, TextureId } from '../types';
import { World } from './world';

const CELL_PX = 8; // 32 * 8 = 256x256 crisp tactical Automap

/**
 * Tactical DOOM-style Automap Overlay with Fog-of-War exploration reveal,
 * player directional chevron, hazard highlights, terminals, exit switch,
 * and color-coded security doors (Normal, Blue, Yellow, Red, Discovered Secret).
 */
export class AutomapOverlay {
  private readonly wrapper: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private open = false;

  constructor(container: HTMLElement) {
    this.injectStyles();

    this.wrapper = document.createElement('div');
    this.wrapper.className = 'pb-automap pb-automap-hidden';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'pb-automap-hdr';
    this.titleEl.textContent = 'AUTOMAPA TÁCTICO UAC // [TAB] CERRAR';

    this.canvas = document.createElement('canvas');
    this.canvas.width = 32 * CELL_PX;
    this.canvas.height = 32 * CELL_PX;
    this.canvas.className = 'pb-automap-cv';

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Automap 2D context unavailable');
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;

    const legend = document.createElement('div');
    legend.className = 'pb-automap-leg';
    legend.innerHTML =
      '<span style="color:#4da3ff">■ AZUL</span>' +
      '<span style="color:#ffd43b">■ AMARILLA</span>' +
      '<span style="color:#ff4d4a">■ ROJA</span>' +
      '<span style="color:#66ff99">■ SALIDA</span>' +
      '<span style="color:#c86bff">■ PORTAL</span>';

    this.wrapper.append(this.titleEl, this.canvas, legend);
    container.appendChild(this.wrapper);
  }

  isOpen(): boolean {
    return this.open;
  }

  toggle(): boolean {
    this.setOpen(!this.open);
    return this.open;
  }

  setOpen(show: boolean): void {
    this.open = show;
    this.wrapper.classList.toggle('pb-automap-hidden', !show);
  }

  render(world: World, player: PlayerState): void {
    if (!this.open) return;

    const map = world.map;
    const w = map.width;
    const h = map.height;
    const shift = map.widthShift;
    const explored = world.exploredGrid;
    const wallGrid = map.wallGrid;
    const floorGrid = map.floorGrid;
    const doorKinds = map.doorKindGrid;

    this.titleEl.textContent = `${map.name} // SECRETOS ${world.getSecretsFound()}/${world.getSecretsTotal()}`;

    const ctx = this.ctx;
    ctx.fillStyle = '#07060b';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    for (let y = 0; y < h; y++) {
      const py = y * CELL_PX;
      for (let x = 0; x < w; x++) {
        const idx = (y << shift) + x;
        if (!explored[idx]) continue;

        const px = x * CELL_PX;
        const wall = wallGrid[idx];
        const dCode = doorKinds[idx];

        if (dCode !== DOOR_CODE.NONE) {
          const door = world.getDoorAtIndex(idx);
          const isOpen = door ? door.openOffset > 0.7 : false;

          if (dCode === DOOR_CODE.SECRET) {
            // Keep closed secret walls indistinguishable from normal walls!
            ctx.fillStyle = isOpen ? '#f5b942' : '#6c7a8e';
          } else if (dCode === DOOR_CODE.BLUE) {
            ctx.fillStyle = isOpen ? '#1e4d82' : '#3d9bff';
          } else if (dCode === DOOR_CODE.YELLOW) {
            ctx.fillStyle = isOpen ? '#876f18' : '#ffd43b';
          } else if (dCode === DOOR_CODE.RED) {
            ctx.fillStyle = isOpen ? '#7d1e1e' : '#ff4542';
          } else {
            ctx.fillStyle = isOpen ? '#3a424d' : '#d6cfc4';
          }
          ctx.fillRect(px + 1, py + 1, CELL_PX - 2, CELL_PX - 2);
          continue;
        }

        if (wall !== TextureId.NONE) {
          if (wall === TextureId.EXIT_SWITCH || wall === TextureId.EXIT_SWITCH_ON) {
            ctx.fillStyle = '#5eff96';
          } else if (wall === TextureId.TERMINAL_WALL) {
            ctx.fillStyle = '#3ad6a8';
          } else if (wall === TextureId.PORTAL_WALL) {
            ctx.fillStyle = '#c855ff';
          } else if (wall === TextureId.GRATE_WALL) {
            ctx.fillStyle = '#475261';
          } else if (wall === TextureId.FRAME_BLUE) {
            ctx.fillStyle = '#296bc2';
          } else if (wall === TextureId.FRAME_YELLOW) {
            ctx.fillStyle = '#b89422';
          } else if (wall === TextureId.FRAME_RED) {
            ctx.fillStyle = '#b52b28';
          } else {
            ctx.fillStyle = '#6c7a8e';
          }
          ctx.fillRect(px, py, CELL_PX, CELL_PX);
        } else {
          // Explored walkable floor
          const fl = floorGrid[idx];
          if (fl === TextureId.ACID) {
            ctx.fillStyle = '#1c542d';
          } else if (fl === TextureId.LAVA) {
            ctx.fillStyle = '#782514';
          } else {
            ctx.fillStyle = '#191f28';
          }
          ctx.fillRect(px, py, CELL_PX, CELL_PX);
        }
      }
    }

    // Draw player directional arrow & subtle FOV cone
    const plX = player.x * CELL_PX;
    const plY = player.y * CELL_PX;
    const cosA = Math.cos(player.angle);
    const sinA = Math.sin(player.angle);

    ctx.save();
    ctx.strokeStyle = 'rgba(110, 255, 155, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plX, plY);
    ctx.lineTo(
      plX + Math.cos(player.angle - 0.65) * 28,
      plY + Math.sin(player.angle - 0.65) * 28
    );
    ctx.moveTo(plX, plY);
    ctx.lineTo(
      plX + Math.cos(player.angle + 0.65) * 28,
      plY + Math.sin(player.angle + 0.65) * 28
    );
    ctx.stroke();

    ctx.fillStyle = '#6eff9b';
    ctx.beginPath();
    ctx.moveTo(plX + cosA * 6, plY + sinA * 6);
    ctx.lineTo(
      plX + Math.cos(player.angle + 2.45) * 5,
      plY + Math.sin(player.angle + 2.45) * 5
    );
    ctx.lineTo(
      plX + Math.cos(player.angle - 2.45) * 5,
      plY + Math.sin(player.angle - 2.45) * 5
    );
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private injectStyles(): void {
    if (document.getElementById('pb-automap-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-automap-styles';
    style.textContent = `
      .pb-automap {
        position: absolute;
        left: 50%;
        top: 48%;
        transform: translate(-50%, -50%);
        z-index: 26;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        padding: 10px 12px;
        background: rgba(10, 12, 18, 0.9);
        border: 1.5px solid rgba(110, 235, 155, 0.62);
        border-radius: 5px;
        box-shadow: 0 10px 32px rgba(0, 0, 0, 0.85);
        pointer-events: none;
      }
      .pb-automap-hidden {
        display: none !important;
      }
      .pb-automap-hdr {
        font-size: 10.5px;
        font-weight: 700;
        color: #78ffaa;
        letter-spacing: 0.8px;
      }
      .pb-automap-cv {
        width: min(256px, 66vmin);
        height: min(256px, 66vmin);
        border: 1px solid rgba(120, 160, 140, 0.35);
        image-rendering: pixelated;
      }
      .pb-automap-leg {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 8px;
        font-size: 9px;
        font-weight: 700;
      }
    `;
    document.head.appendChild(style);
  }
}
