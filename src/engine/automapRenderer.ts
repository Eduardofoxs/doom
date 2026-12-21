import { DOOR_CODE, PlayerState, TextureId } from '../types';
import { MAX_STEP_HEIGHT, World } from './world';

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
      '<span style="color:#c86bff">■ PORTAL</span>' +
      '<span style="color:#9ac0dc">≡ ESCALERA</span>' +
      '<span style="color:#526b84">▒ DESNIVEL</span>';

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
    const floorHeightGrid = map.floorHeightGrid;
    const stairGrid = map.stairGrid;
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
          // Explored walkable floor with subtle 2.5D elevation & basement tinting
          const fl = floorGrid[idx];
          const fH = floorHeightGrid[idx];
          if (fl === TextureId.ACID) {
            ctx.fillStyle = fH < -0.25 ? '#123820' : '#1c542d';
          } else if (fl === TextureId.LAVA) {
            ctx.fillStyle = fH < -0.25 ? '#591a0d' : '#782514';
          } else if (fH < -0.05) {
            // Sunken basements & trenches: cooler darker abyssal slate
            const depth = Math.min(1, -fH / 0.85);
            const r = Math.round(21 - depth * 9);
            const g = Math.round(26 - depth * 11);
            const b = Math.round(37 - depth * 9);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
          } else if (fH > 0.05) {
            // Elevated catwalks, platforms & balconies: subtly brighter steel tint
            const elev = Math.min(1, fH / 0.85);
            const r = Math.round(28 + elev * 24);
            const g = Math.round(36 + elev * 30);
            const b = Math.round(47 + elev * 35);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
          } else {
            ctx.fillStyle = '#191f28';
          }
          ctx.fillRect(px, py, CELL_PX, CELL_PX);

          // Subtle stair tread hatch lines (1 = E/W treads, 2 = N/S treads)
          const stairDir = stairGrid[idx];
          if (stairDir === 1) {
            ctx.fillStyle = 'rgba(155, 200, 228, 0.34)';
            ctx.fillRect(px + 1, py + 1, 1, CELL_PX - 2);
            ctx.fillRect(px + 4, py + 1, 1, CELL_PX - 2);
            ctx.fillRect(px + 6, py + 1, 1, CELL_PX - 2);
          } else if (stairDir === 2) {
            ctx.fillStyle = 'rgba(155, 200, 228, 0.34)';
            ctx.fillRect(px + 1, py + 1, CELL_PX - 2, 1);
            ctx.fillRect(px + 1, py + 4, CELL_PX - 2, 1);
            ctx.fillRect(px + 1, py + 6, CELL_PX - 2, 1);
          }

          // Subtle contour rims along height drops / ledges facing explored walkable neighbors
          const checkContourEdge = (nx: number, ny: number, rx: number, ry: number, rw: number, rh: number): void => {
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) return;
            const nIdx = (ny << shift) + nx;
            if (!explored[nIdx] || wallGrid[nIdx] !== TextureId.NONE) return;
            const drop = fH - floorHeightGrid[nIdx];
            if (drop > MAX_STEP_HEIGHT) {
              // Steep ledge / un-climbable drop edge
              ctx.fillStyle = 'rgba(220, 182, 108, 0.42)';
              ctx.fillRect(rx, ry, rw, rh);
            } else if (drop > 0.12 && stairDir === 0 && stairGrid[nIdx] === 0) {
              // Subtle platform or recessed-pit step rim
              ctx.fillStyle = 'rgba(135, 172, 200, 0.2)';
              ctx.fillRect(rx, ry, rw, rh);
            }
          };

          checkContourEdge(x, y - 1, px, py, CELL_PX, 1);
          checkContourEdge(x, y + 1, px, py + CELL_PX - 1, CELL_PX, 1);
          checkContourEdge(x - 1, y, px, py, 1, CELL_PX);
          checkContourEdge(x + 1, y, px + CELL_PX - 1, py, 1, CELL_PX);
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
