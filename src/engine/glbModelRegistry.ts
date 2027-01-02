import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinnedObject } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ENEMY_SPECS } from '../entities/enemyDefs';
import { EnemyAiState, EnemyArchetype } from '../types';

export type GlbModelKey =
  | EnemyArchetype
  | 'marine_corpse'
  | 'barrel'
  | 'barrel_destroyed'
  | 'medkit_small'
  | 'medkit_large'
  | 'armor_light'
  | 'armor_heavy'
  | 'ammo_bullets'
  | 'ammo_shells'
  | 'ammo_cells'
  | 'keycard'
  | 'weapon_chainsaw'
  | 'weapon_shotgun'
  | 'weapon_chaingun'
  | 'weapon_plasma'
  | 'weapon_bfg';

export type GlbClipRole = 'idle' | 'walk' | 'attack' | 'pain' | 'death';

export interface GlbModelManifestEntry {
  /** Path under `public/` (resolved relative to Vite `BASE_URL`), e.g. `'models/overlord.glb'` */
  path: string;
  /**
   * Disabled (`false`) by default so procedural 3D articulated rigs run immediately
   * with zero 404 console noise when `public/models/` is empty.
   * Set to `true` after placing the corresponding `.glb` file in `public/models/`.
   */
  enabled: boolean;
  /** Desired world-space height (Three.js Y units) aligned 1:1 with gameplay hitboxes */
  targetHeight: number;
  /** Yaw rotation offset in radians applied to align authored model forward with `+Z` */
  yawOffsetRad?: number;
  /** Optional case-insensitive substring hints for mapping `AnimationClip` names */
  clipHints?: Partial<Record<GlbClipRole, readonly string[]>>;
}

const DEFAULT_CLIP_HINTS: Record<GlbClipRole, readonly string[]> = {
  idle: ['idle', 'stand', 'breath', 'wait'],
  walk: ['walk', 'run', 'chase', 'move', 'locomotion'],
  attack: ['attack', 'shoot', 'fire', 'slash', 'melee', 'cast', 'strike'],
  pain: ['pain', 'hit', 'hurt', 'damage', 'flinch', 'stagger'],
  death: ['death', 'die', 'dead', 'fall', 'collapse']
};

/**
 * Optional External `.glb / .gltf` Asset Manifest (`public/models/`).
 * Flip `enabled: true` for any entry once its `.glb` file is placed in `public/models/`
 * and `EntityModels3D` will automatically load it, bind `AnimationMixer`, and replace
 * the procedural articulated rig at runtime.
 */
export const GLB_MODEL_MANIFEST: Record<GlbModelKey, GlbModelManifestEntry> = {
  trooper: {
    path: 'models/trooper.glb',
    enabled: false,
    targetHeight: ENEMY_SPECS.trooper.scale * 0.88,
    yawOffsetRad: 0
  },
  imp: {
    path: 'models/imp.glb',
    enabled: false,
    targetHeight: ENEMY_SPECS.imp.scale * 0.89,
    yawOffsetRad: 0
  },
  demon: {
    path: 'models/demon.glb',
    enabled: false,
    targetHeight: ENEMY_SPECS.demon.scale * 0.79,
    yawOffsetRad: 0
  },
  spectre: {
    path: 'models/spectre.glb',
    enabled: false,
    targetHeight: ENEMY_SPECS.spectre.scale * 0.76,
    yawOffsetRad: 0
  },
  hellknight: {
    path: 'models/hellknight.glb',
    enabled: false,
    targetHeight: ENEMY_SPECS.hellknight.scale * 0.96,
    yawOffsetRad: 0
  },
  overlord: {
    path: 'models/overlord.glb',
    enabled: false,
    targetHeight: ENEMY_SPECS.overlord.scale * 0.98,
    yawOffsetRad: 0
  },
  marine_corpse: {
    path: 'models/marine_corpse.glb',
    enabled: false,
    targetHeight: 0.24,
    yawOffsetRad: 0
  },
  barrel: {
    path: 'models/barrel.glb',
    enabled: false,
    targetHeight: 0.75,
    yawOffsetRad: 0
  },
  barrel_destroyed: {
    path: 'models/barrel_destroyed.glb',
    enabled: false,
    targetHeight: 0.24,
    yawOffsetRad: 0
  },
  medkit_small: {
    path: 'models/medkit_small.glb',
    enabled: false,
    targetHeight: 0.16,
    yawOffsetRad: 0
  },
  medkit_large: {
    path: 'models/medkit_large.glb',
    enabled: false,
    targetHeight: 0.22,
    yawOffsetRad: 0
  },
  armor_light: {
    path: 'models/armor_light.glb',
    enabled: false,
    targetHeight: 0.36,
    yawOffsetRad: 0
  },
  armor_heavy: {
    path: 'models/armor_heavy.glb',
    enabled: false,
    targetHeight: 0.42,
    yawOffsetRad: 0
  },
  ammo_bullets: {
    path: 'models/ammo_bullets.glb',
    enabled: false,
    targetHeight: 0.22,
    yawOffsetRad: 0
  },
  ammo_shells: {
    path: 'models/ammo_shells.glb',
    enabled: false,
    targetHeight: 0.18,
    yawOffsetRad: 0
  },
  ammo_cells: {
    path: 'models/ammo_cells.glb',
    enabled: false,
    targetHeight: 0.24,
    yawOffsetRad: 0
  },
  keycard: {
    path: 'models/keycard.glb',
    enabled: false,
    targetHeight: 0.22,
    yawOffsetRad: 0
  },
  weapon_chainsaw: {
    path: 'models/weapon_chainsaw.glb',
    enabled: false,
    targetHeight: 0.24,
    yawOffsetRad: 0
  },
  weapon_shotgun: {
    path: 'models/weapon_shotgun.glb',
    enabled: false,
    targetHeight: 0.22,
    yawOffsetRad: 0
  },
  weapon_chaingun: {
    path: 'models/weapon_chaingun.glb',
    enabled: false,
    targetHeight: 0.28,
    yawOffsetRad: 0
  },
  weapon_plasma: {
    path: 'models/weapon_plasma.glb',
    enabled: false,
    targetHeight: 0.25,
    yawOffsetRad: 0
  },
  weapon_bfg: {
    path: 'models/weapon_bfg.glb',
    enabled: false,
    targetHeight: 0.32,
    yawOffsetRad: 0
  }
};

interface CachedGlbTemplate {
  key: GlbModelKey;
  gltf: GLTF;
  normalizedScale: number;
  groundOffsetY: number;
  yawOffsetRad: number;
  clipsByRole: Partial<Record<GlbClipRole, THREE.AnimationClip>>;
}

export interface GlbModelInstance {
  readonly key: GlbModelKey;
  readonly root: THREE.Group;
  readonly mixer: THREE.AnimationMixer | null;
  readonly actions: Partial<Record<GlbClipRole, THREE.AnimationAction>>;
  activeRole: GlbClipRole | null;
  boundEntityId: number;
}

/**
 * Lightweight `.glb / .gltf` Registry & Skinned Clone / `AnimationMixer` Factory.
 * Never performs network requests for disabled manifest entries (zero 404 console spam).
 */
export class GlbModelRegistry {
  private loader: GLTFLoader | null = null;
  private readonly templates = new Map<GlbModelKey, CachedGlbTemplate>();
  private readonly loadingKeys = new Set<GlbModelKey>();
  private readonly failedKeys = new Set<GlbModelKey>();
  private readyVersion = 0;

  constructor() {
    this.preloadEnabledModels();
  }

  /** Monotonically increments whenever an enabled `.glb` finishes loading */
  getVersion(): number {
    return this.readyVersion;
  }

  isEnabled(key: GlbModelKey): boolean {
    return GLB_MODEL_MANIFEST[key].enabled && !this.failedKeys.has(key);
  }

  isReady(key: GlbModelKey): boolean {
    return this.templates.has(key);
  }

  /** Enables or disables a `.glb` model entry at runtime and starts loading it if enabled */
  setModelEnabled(key: GlbModelKey, enabled: boolean, customPath?: string): void {
    const entry = GLB_MODEL_MANIFEST[key];
    if (customPath) {
      entry.path = customPath;
      this.templates.delete(key);
      this.failedKeys.delete(key);
    }
    entry.enabled = enabled;
    if (enabled) {
      this.failedKeys.delete(key);
      this.ensureLoaded(key);
    }
  }

  /** Triggers asynchronous loading for any entry marked `enabled: true` in `GLB_MODEL_MANIFEST` */
  preloadEnabledModels(): void {
    const keys = Object.keys(GLB_MODEL_MANIFEST) as GlbModelKey[];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (GLB_MODEL_MANIFEST[key].enabled) {
        this.ensureLoaded(key);
      }
    }
  }

  private ensureLoaded(key: GlbModelKey): void {
    const entry = GLB_MODEL_MANIFEST[key];
    if (!entry.enabled || this.templates.has(key) || this.loadingKeys.has(key) || this.failedKeys.has(key)) {
      return;
    }

    if (!this.loader) {
      this.loader = new GLTFLoader();
    }

    this.loadingKeys.add(key);
    const baseUrl = import.meta.env.BASE_URL || '/';
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const cleanRel = entry.path.startsWith('/') ? entry.path.slice(1) : entry.path;
    const fullUrl = `${normalizedBase}${cleanRel}`;

    this.loader.load(
      fullUrl,
      (gltf) => {
        this.loadingKeys.delete(key);
        const template = this.prepareTemplate(key, entry, gltf);
        this.templates.set(key, template);
        this.readyVersion++;
      },
      undefined,
      () => {
        // Silently fall back to the procedural articulated 3D rig if the file is missing or invalid
        this.loadingKeys.delete(key);
        this.failedKeys.add(key);
      }
    );
  }

  private prepareTemplate(
    key: GlbModelKey,
    entry: GlbModelManifestEntry,
    gltf: GLTF
  ): CachedGlbTemplate {
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    let normalizedScale = 1.0;
    let groundOffsetY = 0.0;

    if (!box.isEmpty()) {
      const rawHeight = Math.max(0.001, box.max.y - box.min.y);
      normalizedScale = entry.targetHeight / rawHeight;
      groundOffsetY = -box.min.y * normalizedScale;
    }

    const clipsByRole: Partial<Record<GlbClipRole, THREE.AnimationClip>> = {};
    const clips = gltf.animations ?? [];

    if (clips.length > 0) {
      const roles: GlbClipRole[] = ['idle', 'walk', 'attack', 'pain', 'death'];
      for (let r = 0; r < roles.length; r++) {
        const role = roles[r];
        const hints = entry.clipHints?.[role] ?? DEFAULT_CLIP_HINTS[role];
        const matched = this.findMatchingClip(clips, hints);
        if (matched) {
          clipsByRole[role] = matched;
        }
      }
      if (!clipsByRole.idle) {
        clipsByRole.idle = clips[0];
      }
      if (!clipsByRole.walk && clipsByRole.idle) {
        clipsByRole.walk = clipsByRole.idle;
      }
    }

    return {
      key,
      gltf,
      normalizedScale,
      groundOffsetY,
      yawOffsetRad: entry.yawOffsetRad ?? 0,
      clipsByRole
    };
  }

  private findMatchingClip(
    clips: readonly THREE.AnimationClip[],
    hints: readonly string[]
  ): THREE.AnimationClip | null {
    for (let h = 0; h < hints.length; h++) {
      const needle = hints[h].toLowerCase();
      for (let c = 0; c < clips.length; c++) {
        if (clips[c].name.toLowerCase().includes(needle)) {
          return clips[c];
        }
      }
    }
    return null;
  }

  /**
   * Instantiates a cloned, height-normalized 3D `.glb` hierarchy + `AnimationMixer`
   * if the entry is enabled and loaded; otherwise returns `null` (using procedural rig).
   */
  tryCreateInstance(key: GlbModelKey, castShadows: boolean): GlbModelInstance | null {
    if (!this.isEnabled(key)) return null;
    const template = this.templates.get(key);
    if (!template) {
      this.ensureLoaded(key);
      return null;
    }

    const wrapper = new THREE.Group();
    const clonedScene = cloneSkinnedObject(template.gltf.scene);
    clonedScene.scale.setScalar(template.normalizedScale);
    clonedScene.position.set(0, template.groundOffsetY, 0);
    clonedScene.rotation.set(0, template.yawOffsetRad, 0);

    clonedScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = castShadows;
        obj.receiveShadow = castShadows;
      }
    });

    wrapper.add(clonedScene);

    let mixer: THREE.AnimationMixer | null = null;
    const actions: Partial<Record<GlbClipRole, THREE.AnimationAction>> = {};
    const roles: GlbClipRole[] = ['idle', 'walk', 'attack', 'pain', 'death'];

    if (template.gltf.animations && template.gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(clonedScene);
      for (let i = 0; i < roles.length; i++) {
        const role = roles[i];
        const clip = template.clipsByRole[role];
        if (!clip) continue;
        const action = mixer.clipAction(clip);
        if (role === 'pain' || role === 'death' || role === 'attack') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        actions[role] = action;
      }
    }

    return {
      key,
      root: wrapper,
      mixer,
      actions,
      activeRole: null,
      boundEntityId: -1
    };
  }

  /** Drives smooth `AnimationMixer` state transitions and playback for an active `.glb` enemy */
  updateEnemyInstanceAnimation(
    instance: GlbModelInstance,
    entityId: number,
    aiState: EnemyAiState,
    dt: number,
    speedScale = 1.0
  ): void {
    if (!instance.mixer) return;

    let desiredRole: GlbClipRole = 'idle';
    switch (aiState) {
      case 'IDLE':
      case 'ALERT':
        desiredRole = 'idle';
        break;
      case 'CHASE':
        desiredRole = instance.actions.walk ? 'walk' : 'idle';
        break;
      case 'ATTACK':
        desiredRole = instance.actions.attack ? 'attack' : instance.actions.walk ? 'walk' : 'idle';
        break;
      case 'PAIN':
        desiredRole = instance.actions.pain ? 'pain' : 'idle';
        break;
      case 'DEAD':
        desiredRole = instance.actions.death ? 'death' : 'idle';
        break;
    }

    const entityChanged = instance.boundEntityId !== entityId;
    if (entityChanged) {
      instance.boundEntityId = entityId;
      instance.mixer.stopAllAction();
      instance.activeRole = null;
    }

    if (desiredRole !== instance.activeRole) {
      const prevAction = instance.activeRole ? instance.actions[instance.activeRole] : undefined;
      const nextAction = instance.actions[desiredRole] ?? instance.actions.idle;

      if (nextAction) {
        nextAction.reset();
        nextAction.enabled = true;
        nextAction.setEffectiveWeight(1);
        nextAction.setEffectiveTimeScale(desiredRole === 'walk' ? speedScale : 1.0);
        if (prevAction && prevAction !== nextAction && !entityChanged) {
          prevAction.fadeOut(0.14);
          nextAction.fadeIn(0.14);
        }
        nextAction.play();
      }
      instance.activeRole = desiredRole;
    } else if (desiredRole === 'walk' && instance.actions.walk) {
      instance.actions.walk.setEffectiveTimeScale(speedScale);
    }

    instance.mixer.update(dt);
  }

  /** Updates shadow flags across an existing `.glb` instance when graphics settings change */
  applyShadowSetting(instance: GlbModelInstance, castShadows: boolean): void {
    instance.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = castShadows;
        obj.receiveShadow = castShadows;
      }
    });
  }

  dispose(): void {
    for (const tpl of this.templates.values()) {
      tpl.gltf.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) {
            for (let i = 0; i < mat.length; i++) mat[i].dispose();
          } else if (mat) {
            mat.dispose();
          }
        }
      });
    }
    this.templates.clear();
    this.loadingKeys.clear();
    this.failedKeys.clear();
  }
}
