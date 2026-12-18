import { getZoneNameAt } from '../assets/testMap';
import { DoorState, LevelMap, TextureId } from '../types';

const DOOR_SPEED = 2.15; // Full slide in ~0.46s
const DOOR_HOLD_SECONDS = 4.2;

const TERMINAL_MESSAGES = [
  'TERMINAL UAC // TELEMETRÍA DE FOBOS: BRECHA EN SECTOR VOLCÁNICO',
  'REGISTRO DE SEGURIDAD // CONTENCIÓN TÉRMICA AL 87% - ESTABLE',
  'ALERTA BIORRADIACTIVA // CANALES DE ÁCIDO ACTIVOS EN ALA ESTE',
  'CONSOLA DE MANDO // PRESIONE [E / USAR] EN PUERTAS BLINDADAS'
];

export class World {
  readonly map: LevelMap;
  /** Direct flat lookup table indexed by (y << widthShift) + x for O(1) DDA access */
  private readonly doorGrid: (DoorState | undefined)[];
  private readonly doors: DoorState[] = [];
  private terminalMsgIndex = 0;

  constructor(map: LevelMap) {
    this.map = map;
    this.doorGrid = new Array(map.width * map.height);

    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const idx = (y << map.widthShift) + x;
        if (map.wallGrid[idx] === TextureId.ARMORED_DOOR) {
          const door: DoorState = {
            gridX: x,
            gridY: y,
            openOffset: 0,
            status: 'closed',
            holdTimer: 0
          };
          this.doorGrid[idx] = door;
          this.doors.push(door);
        }
      }
    }
  }

  getDoorAtIndex(idx: number): DoorState | undefined {
    return this.doorGrid[idx];
  }

  /** Closes all blast doors cleanly on instant mission retry */
  reset(): void {
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      d.openOffset = 0;
      d.status = 'closed';
      d.holdTimer = 0;
    }
  }

  getZoneName(x: number, y: number): string {
    return getZoneNameAt(x, y);
  }

  /** Updates all interactive doors and handles auto-closing safety checks */
  update(dt: number, playerX: number, playerY: number): void {
    for (let i = 0; i < this.doors.length; i++) {
      const door = this.doors[i];
      switch (door.status) {
        case 'opening': {
          door.openOffset += DOOR_SPEED * dt;
          if (door.openOffset >= 1) {
            door.openOffset = 1;
            door.status = 'open';
            door.holdTimer = DOOR_HOLD_SECONDS;
          }
          break;
        }
        case 'open': {
          door.holdTimer -= dt;
          if (door.holdTimer <= 0) {
            const distToPlayer = Math.hypot(
              playerX - (door.gridX + 0.5),
              playerY - (door.gridY + 0.5)
            );
            if (distToPlayer > 0.92) {
              door.status = 'closing';
            } else {
              door.holdTimer = 0.75;
            }
          }
          break;
        }
        case 'closing': {
          // Bounce open if player walks into closing blast door
          const distToPlayer = Math.hypot(
            playerX - (door.gridX + 0.5),
            playerY - (door.gridY + 0.5)
          );
          if (distToPlayer < 0.78) {
            door.status = 'opening';
            break;
          }
          door.openOffset -= DOOR_SPEED * dt;
          if (door.openOffset <= 0) {
            door.openOffset = 0;
            door.status = 'closed';
          }
          break;
        }
        case 'closed':
          break;
      }
    }
  }

  /** Used by Player circle-vs-AABB collision solver */
  isSolidForBody(gx: number, gy: number): boolean {
    if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) {
      return true;
    }
    const idx = (gy << this.map.widthShift) + gx;
    const wall = this.map.wallGrid[idx];
    if (wall === TextureId.NONE) return false;

    if (wall === TextureId.ARMORED_DOOR) {
      const door = this.doorGrid[idx];
      return !door || door.openOffset < 0.76;
    }

    // All solid walls and steel grates block physical movement
    return true;
  }

  /** Ray-probes directly ahead of player for interactive doors or UAC CRT terminals */
  interact(playerX: number, playerY: number, angle: number): string | null {
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const maxReach = 1.75;
    const step = 0.12;

    let lastCheckedIdx = -1;
    for (let d = 0.25; d <= maxReach; d += step) {
      const gx = (playerX + dirX * d) | 0;
      const gy = (playerY + dirY * d) | 0;
      if (gx < 0 || gx >= this.map.width || gy < 0 || gy >= this.map.height) {
        return null;
      }

      const idx = (gy << this.map.widthShift) + gx;
      if (idx === lastCheckedIdx) continue;
      lastCheckedIdx = idx;

      const wall = this.map.wallGrid[idx];
      if (wall === TextureId.NONE) continue;

      if (wall === TextureId.ARMORED_DOOR) {
        const door = this.doorGrid[idx];
        if (!door) return null;
        if (door.status === 'closed' || door.status === 'closing') {
          door.status = 'opening';
          return 'COMPUERTA BLINDADA // ABRIENDO';
        } else {
          const dist = Math.hypot(playerX - (door.gridX + 0.5), playerY - (door.gridY + 0.5));
          if (dist > 0.85) {
            door.status = 'closing';
            return 'COMPUERTA BLINDADA // CERRANDO';
          }
          return 'COMPUERTA BLINDADA // DESPEJE EL UMBRAL';
        }
      }

      if (wall === TextureId.TERMINAL_WALL) {
        const msg = TERMINAL_MESSAGES[this.terminalMsgIndex % TERMINAL_MESSAGES.length];
        this.terminalMsgIndex++;
        return msg;
      }

      if (wall === TextureId.GRATE_WALL) {
        return 'REJILLA DE CONTENCIÓN INDUSTRIAL // SELLADA';
      }

      // Blocked by ordinary wall before reaching any interactive tile
      return null;
    }

    return null;
  }
}
