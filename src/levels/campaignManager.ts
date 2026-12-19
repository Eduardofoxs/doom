import {
  CAMPAIGN_INTRO_TEXT,
  CAMPAIGN_VICTORY_EPILOGUE,
  LEVEL_NARRATIVES,
  LevelNarrative
} from '../story/campaignStory';
import { AmmoPool, LevelMap, PlayerState, WeaponId } from '../types';
import { createCampaignLevels } from './campaignLevels';

export interface SectorStatsSummary {
  levelNumber: number;
  levelTitle: string;
  kills: number;
  totalEnemies: number;
  killPct: number;
  items: number;
  totalItems: number;
  itemPct: number;
  secrets: number;
  totalSecrets: number;
  secretPct: number;
  timeSec: number;
}

export interface CampaignVictorySummary {
  sectors: SectorStatsSummary[];
  totalKills: number;
  totalEnemies: number;
  killPct: number;
  totalItems: number;
  maxItems: number;
  itemPct: number;
  totalSecrets: number;
  maxSecrets: number;
  secretPct: number;
  totalTimeSec: number;
  epilogueText: string;
}

interface PlayerCarryoverSnapshot {
  health: number;
  armor: number;
  ammo: AmmoPool;
  unlockedWeapons: Record<WeaponId, boolean>;
  activeWeaponSlot: WeaponId;
}

function pct(value: number, total: number): number {
  if (total <= 0) return 100;
  return Math.min(100, Math.round((value / total) * 100));
}

export function formatTimeMMSS(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Manages the 4-Sector PHOBOS BREACH Campaign:
 * - Validates and serves all 4 handcrafted sector maps
 * - Preserves weapons, ammo, health & armor across sector transitions
 * - Stores sector-entry checkpoints so retrying a level keeps your earned arsenal
 * - Aggregates Intermission and Total Campaign Victory statistics
 */
export class CampaignManager {
  private readonly levels: LevelMap[];
  private currentIndex = 0;
  private sectorElapsedSec = 0;
  private readonly completedStats: SectorStatsSummary[] = [];
  private sectorEntryCheckpoint: PlayerCarryoverSnapshot | null = null;

  constructor() {
    this.levels = createCampaignLevels();
  }

  getIntroText(): string {
    return CAMPAIGN_INTRO_TEXT;
  }

  getCurrentIndex(): number {
    return this.currentIndex;
  }

  getTotalLevels(): number {
    return this.levels.length;
  }

  getCurrentMap(): LevelMap {
    return this.levels[this.currentIndex];
  }

  getCurrentNarrative(): LevelNarrative {
    return LEVEL_NARRATIVES[this.currentIndex];
  }

  tickSectorTime(dt: number): void {
    this.sectorElapsedSec += dt;
  }

  getSectorElapsedSec(): number {
    return this.sectorElapsedSec;
  }

  /** Saves player arsenal/vitals at the start of a sector for fair instant retries */
  saveSectorCheckpoint(player: PlayerState): void {
    this.sectorEntryCheckpoint = {
      health: Math.max(50, player.health), // Ensure at least 50 HP floor if entering wounded
      armor: player.armor,
      ammo: { ...player.ammo },
      unlockedWeapons: { ...player.unlockedWeapons },
      activeWeaponSlot: player.activeWeaponSlot
    };
  }

  /** Applies saved sector-entry arsenal & vitals onto a freshly reset PlayerState */
  applyCheckpointToPlayer(player: PlayerState): void {
    if (!this.sectorEntryCheckpoint) return;
    const snap = this.sectorEntryCheckpoint;
    player.health = snap.health;
    player.armor = snap.armor;
    player.ammo = { ...snap.ammo };
    player.unlockedWeapons = { ...snap.unlockedWeapons };
    player.activeWeaponSlot = snap.activeWeaponSlot;
    player.keys = { blue: false, yellow: false, red: false };
  }

  /** Records current sector completion and builds Intermission summary */
  completeCurrentSector(
    kills: number,
    totalEnemies: number,
    items: number,
    totalItems: number,
    secrets: number,
    totalSecrets: number
  ): { stats: SectorStatsSummary; nextBriefing: string; hasNextSector: boolean } {
    const narrative = this.getCurrentNarrative();
    const summary: SectorStatsSummary = {
      levelNumber: narrative.levelNumber,
      levelTitle: `${narrative.code} — ${narrative.title}`,
      kills,
      totalEnemies,
      killPct: pct(kills, totalEnemies),
      items,
      totalItems,
      itemPct: pct(items, totalItems),
      secrets,
      totalSecrets,
      secretPct: pct(secrets, totalSecrets),
      timeSec: this.sectorElapsedSec
    };

    this.completedStats[this.currentIndex] = summary;

    return {
      stats: summary,
      nextBriefing: narrative.intermissionNextText,
      hasNextSector: this.currentIndex + 1 < this.levels.length
    };
  }

  /** Advances to the next sector, preserving player weapons, ammo, health & armor */
  advanceToNextSector(player: PlayerState): LevelMap {
    if (this.currentIndex + 1 < this.levels.length) {
      this.currentIndex++;
    }
    this.sectorElapsedSec = 0;

    // Carry over player inventory, resetting only sector security keycards and position
    const nextMap = this.getCurrentMap();
    player.x = nextMap.spawnX;
    player.y = nextMap.spawnY;
    player.angle = nextMap.spawnAngle;
    player.velX = 0;
    player.velY = 0;
    player.keys = { blue: false, yellow: false, red: false };
    player.health = Math.max(50, player.health);
    player.isDead = false;
    player.deathTimer = 0;
    player.deathTiltRad = 0;

    this.saveSectorCheckpoint(player);
    return nextMap;
  }

  /** Directly warps to any campaign sector (0..3), cleanly resetting sector timer & player vitals if dead */
  jumpToSector(levelIndex: number, player: PlayerState): LevelMap {
    const clamped = Math.max(0, Math.min(this.levels.length - 1, levelIndex | 0));
    this.currentIndex = clamped;
    this.sectorElapsedSec = 0;

    const targetMap = this.getCurrentMap();
    player.x = targetMap.spawnX;
    player.y = targetMap.spawnY;
    player.angle = targetMap.spawnAngle;
    player.velX = 0;
    player.velY = 0;
    player.keys = { blue: false, yellow: false, red: false };
    player.health = player.isDead ? 100 : Math.max(50, player.health);
    player.isDead = false;
    player.deathTimer = 0;
    player.deathTiltRad = 0;
    player.killerX = null;
    player.killerY = null;
    player.killedByText = '';

    this.saveSectorCheckpoint(player);
    return targetMap;
  }

  /** Records final boss sector stats and produces full 4-sector Campaign Victory totals */
  buildVictorySummary(
    kills: number,
    totalEnemies: number,
    items: number,
    totalItems: number,
    secrets: number,
    totalSecrets: number
  ): CampaignVictorySummary {
    this.completeCurrentSector(
      kills,
      totalEnemies,
      items,
      totalItems,
      secrets,
      totalSecrets
    );

    let sumKills = 0;
    let sumEnemies = 0;
    let sumItems = 0;
    let sumMaxItems = 0;
    let sumSecrets = 0;
    let sumMaxSecrets = 0;
    let sumTime = 0;

    const sectors = this.completedStats.filter(Boolean);
    for (const s of sectors) {
      sumKills += s.kills;
      sumEnemies += s.totalEnemies;
      sumItems += s.items;
      sumMaxItems += s.totalItems;
      sumSecrets += s.secrets;
      sumMaxSecrets += s.totalSecrets;
      sumTime += s.timeSec;
    }

    return {
      sectors,
      totalKills: sumKills,
      totalEnemies: sumEnemies,
      killPct: pct(sumKills, sumEnemies),
      totalItems: sumItems,
      maxItems: sumMaxItems,
      itemPct: pct(sumItems, sumMaxItems),
      totalSecrets: sumSecrets,
      maxSecrets: sumMaxSecrets,
      secretPct: pct(sumSecrets, sumMaxSecrets),
      totalTimeSec: sumTime,
      epilogueText: CAMPAIGN_VICTORY_EPILOGUE
    };
  }

  /** Resets back to Sector 01 for a fresh campaign run */
  resetWholeCampaign(): LevelMap {
    this.currentIndex = 0;
    this.sectorElapsedSec = 0;
    this.completedStats.length = 0;
    this.sectorEntryCheckpoint = null;
    return this.getCurrentMap();
  }
}
