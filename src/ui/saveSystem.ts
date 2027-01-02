import {
  AmmoPool,
  DifficultyLevel,
  DifficultyProfile,
  WeaponId
} from '../types';
import { SectorStatsSummary } from '../levels/campaignManager';

const SAVE_GAME_KEY = 'phobos_breach_save_v1';
const PROGRESS_KEY = 'phobos_breach_progress_v1';
const HIGHSCORES_KEY = 'phobos_breach_highscores_v1';
const MAX_HIGHSCORES = 8;

export const DIFFICULTY_PROFILES: Record<DifficultyLevel, DifficultyProfile> = {
  recruit: {
    id: 'recruit',
    label: 'RECLUTA',
    tagline: 'Terror táctico accesible: daño hostil reducido (-38%) y menor presión.',
    enemyDamageMult: 0.62,
    enemyHealthMult: 0.86,
    enemySpeedMult: 0.9,
    enemyCooldownMult: 1.25,
    enemyWindupMult: 1.16,
    playerDamageMult: 1.12,
    scoreMult: 1.0
  },
  veteran: {
    id: 'veteran',
    label: 'VETERANO',
    tagline: 'Survival horror táctico UAC. Hostiles blindados y cada error cuesta caro.',
    enemyDamageMult: 1.0,
    enemyHealthMult: 1.0,
    enemySpeedMult: 1.0,
    enemyCooldownMult: 1.0,
    enemyWindupMult: 1.0,
    playerDamageMult: 1.0,
    scoreMult: 1.35
  },
  nightmare: {
    id: 'nightmare',
    label: 'PESADILLA',
    tagline: 'Letalidad extrema (+52% daño, +28% blindaje hostil): dos impactos son mortales.',
    enemyDamageMult: 1.52,
    enemyHealthMult: 1.28,
    enemySpeedMult: 1.08,
    enemyCooldownMult: 0.78,
    enemyWindupMult: 0.88,
    playerDamageMult: 1.0,
    scoreMult: 1.85
  }
};

export const DIFFICULTY_ORDER: readonly DifficultyLevel[] = [
  'recruit',
  'veteran',
  'nightmare'
];

export interface SavedCampaignState {
  version: 1;
  levelIndex: number;
  difficulty: DifficultyLevel;
  health: number;
  armor: number;
  ammo: AmmoPool;
  unlockedWeapons: Record<WeaponId, boolean>;
  activeWeaponSlot: WeaponId;
  completedStats: SectorStatsSummary[];
  savedAtIso: string;
}

interface StoredProgress {
  highestUnlockedLevel: number;
  preferredDifficulty: DifficultyLevel;
}

export interface HighScoreEntry {
  score: number;
  difficulty: DifficultyLevel;
  outcomeLabel: string;
  killPct: number;
  secretPct: number;
  totalTimeSec: number;
  dateStr: string;
}

export class SaveSystem {
  static getDifficultyProfile(diff: DifficultyLevel): DifficultyProfile {
    return DIFFICULTY_PROFILES[diff] ?? DIFFICULTY_PROFILES.veteran;
  }

  // =========================================================================
  // CAMPAIGN SAVE / CONTINUE
  // =========================================================================

  static hasSavedCampaign(): boolean {
    return this.loadSavedCampaign() !== null;
  }

  static loadSavedCampaign(): SavedCampaignState | null {
    try {
      const raw = localStorage.getItem(SAVE_GAME_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<SavedCampaignState>;
      if (
        parsed.version !== 1 ||
        typeof parsed.levelIndex !== 'number' ||
        parsed.levelIndex < 0 ||
        parsed.levelIndex > 3 ||
        !parsed.ammo ||
        !parsed.unlockedWeapons
      ) {
        return null;
      }
      const diff: DifficultyLevel =
        parsed.difficulty && parsed.difficulty in DIFFICULTY_PROFILES
          ? parsed.difficulty
          : 'veteran';

      return {
        version: 1,
        levelIndex: parsed.levelIndex | 0,
        difficulty: diff,
        health: Math.max(25, Math.min(200, Number(parsed.health) || 100)),
        armor: Math.max(0, Math.min(200, Number(parsed.armor) || 0)),
        ammo: {
          bullets: Math.max(0, Number(parsed.ammo.bullets) || 0),
          shells: Math.max(0, Number(parsed.ammo.shells) || 0),
          cells: Math.max(0, Number(parsed.ammo.cells) || 0),
          maxBullets: Number(parsed.ammo.maxBullets) || 200,
          maxShells: Number(parsed.ammo.maxShells) || 50,
          maxCells: Number(parsed.ammo.maxCells) || 300
        },
        unlockedWeapons: {
          [WeaponId.CHAINSAW]: Boolean(parsed.unlockedWeapons[WeaponId.CHAINSAW]),
          [WeaponId.PISTOL]: true,
          [WeaponId.SHOTGUN]: Boolean(parsed.unlockedWeapons[WeaponId.SHOTGUN]),
          [WeaponId.CHAINGUN]: Boolean(parsed.unlockedWeapons[WeaponId.CHAINGUN]),
          [WeaponId.PLASMA]: Boolean(parsed.unlockedWeapons[WeaponId.PLASMA]),
          [WeaponId.BFG]: Boolean(parsed.unlockedWeapons[WeaponId.BFG])
        },
        activeWeaponSlot: (parsed.activeWeaponSlot as WeaponId) || WeaponId.PISTOL,
        completedStats: Array.isArray(parsed.completedStats) ? parsed.completedStats : [],
        savedAtIso: typeof parsed.savedAtIso === 'string' ? parsed.savedAtIso : new Date().toISOString()
      };
    } catch {
      return null;
    }
  }

  static saveCampaign(state: Omit<SavedCampaignState, 'version' | 'savedAtIso'>): void {
    try {
      const payload: SavedCampaignState = {
        ...state,
        version: 1,
        savedAtIso: new Date().toISOString()
      };
      localStorage.setItem(SAVE_GAME_KEY, JSON.stringify(payload));
      this.unlockLevel(state.levelIndex);
    } catch {
      // Ignore private browsing / quota errors
    }
  }

  static clearSavedCampaign(): void {
    try {
      localStorage.removeItem(SAVE_GAME_KEY);
    } catch {
      // Ignore
    }
  }

  // =========================================================================
  // UNLOCKED LEVELS & PREFERRED DIFFICULTY
  // =========================================================================

  private static readProgress(): StoredProgress {
    const fallback: StoredProgress = {
      highestUnlockedLevel: 0,
      preferredDifficulty: 'veteran'
    };
    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<StoredProgress>;
      const highest =
        typeof parsed.highestUnlockedLevel === 'number'
          ? Math.max(0, Math.min(3, parsed.highestUnlockedLevel | 0))
          : 0;
      const diff: DifficultyLevel =
        parsed.preferredDifficulty && parsed.preferredDifficulty in DIFFICULTY_PROFILES
          ? parsed.preferredDifficulty
          : 'veteran';
      return {
        highestUnlockedLevel: highest,
        preferredDifficulty: diff
      };
    } catch {
      return fallback;
    }
  }

  private static writeProgress(p: StoredProgress): void {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
    } catch {
      // Ignore
    }
  }

  static getHighestUnlockedLevel(): number {
    return this.readProgress().highestUnlockedLevel;
  }

  static unlockLevel(levelIndex: number): void {
    const cur = this.readProgress();
    const clamped = Math.max(0, Math.min(3, levelIndex | 0));
    if (clamped > cur.highestUnlockedLevel) {
      cur.highestUnlockedLevel = clamped;
      this.writeProgress(cur);
    }
  }

  static getPreferredDifficulty(): DifficultyLevel {
    return this.readProgress().preferredDifficulty;
  }

  static setPreferredDifficulty(difficulty: DifficultyLevel): void {
    const cur = this.readProgress();
    cur.preferredDifficulty = difficulty;
    this.writeProgress(cur);
  }

  // =========================================================================
  // LOCAL HIGH SCORES LEADERBOARD
  // =========================================================================

  static computeCampaignScore(params: {
    sectorsCompleted: number;
    victory: boolean;
    totalKills: number;
    totalSecrets: number;
    totalItems: number;
    totalTimeSec: number;
    difficulty: DifficultyLevel;
  }): number {
    const profile = this.getDifficultyProfile(params.difficulty);
    const killPts = params.totalKills * 150;
    const secretPts = params.totalSecrets * 600;
    const itemPts = params.totalItems * 65;
    const sectorPts = params.sectorsCompleted * 1200;
    const victoryBonus = params.victory ? 6500 : 0;

    // Par time bonus (~210s per completed sector)
    const parSec = Math.max(120, params.sectorsCompleted * 210);
    const speedBonus = Math.max(0, Math.round((parSec - params.totalTimeSec) * 9));

    const raw = killPts + secretPts + itemPts + sectorPts + victoryBonus + speedBonus;
    return Math.max(100, Math.round(raw * profile.scoreMult));
  }

  static loadHighScores(): HighScoreEntry[] {
    try {
      const raw = localStorage.getItem(HIGHSCORES_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr
        .filter((e) => e && typeof e.score === 'number')
        .slice(0, MAX_HIGHSCORES);
    } catch {
      return [];
    }
  }

  static recordHighScore(entry: Omit<HighScoreEntry, 'dateStr'>): {
    rank: number;
    isNewRecord: boolean;
  } {
    const list = this.loadHighScores();
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yy = String(now.getFullYear()).slice(-2);

    const fullEntry: HighScoreEntry = {
      ...entry,
      dateStr: `${dd}/${mm}/${yy}`
    };

    const prevBest = list.length > 0 ? list[0].score : 0;
    list.push(fullEntry);
    list.sort((a, b) => b.score - a.score);
    const trimmed = list.slice(0, MAX_HIGHSCORES);

    try {
      localStorage.setItem(HIGHSCORES_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore
    }

    const rank = trimmed.indexOf(fullEntry) + 1;
    return {
      rank,
      isNewRecord: fullEntry.score > prevBest
    };
  }

  static clearHighScores(): void {
    try {
      localStorage.removeItem(HIGHSCORES_KEY);
    } catch {
      // Ignore
    }
  }
}
