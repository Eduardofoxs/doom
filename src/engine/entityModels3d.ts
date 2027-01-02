import * as THREE from 'three';
import { BossHudInfo } from '../entities/bossController';
import { ENEMY_SPECS } from '../entities/enemyDefs';
import {
  BarrelEntity,
  ControlSettings,
  EnemyArchetype,
  EnemyEntity,
  FlashlightShadowMode,
  GraphicsPreset,
  HorrorPropEntity,
  HorrorPropKind,
  LevelMap,
  MaterialLightQuality,
  PickupEntity,
  PickupKind,
  PlayerState
} from '../types';
import { GlbModelInstance, GlbModelKey, GlbModelRegistry } from './glbModelRegistry';

export interface EntityRender3DSource {
  readonly enemies: readonly EnemyEntity[];
  readonly showEnemies: boolean;
  readonly bossHudInfo: BossHudInfo;
  readonly barrels: readonly BarrelEntity[];
  readonly pickups: readonly PickupEntity[];
  readonly props: readonly HorrorPropEntity[];
}

export interface EntityWorldLightSampler {
  sampleVisualFloorOffset(map: LevelMap, wx: number, wz: number): number;
  sampleSectorTint(
    map: LevelMap,
    cellX: number,
    cellY: number,
    cellIdx: number,
    ambientLightBias: number,
    out: { r: number; g: number; b: number }
  ): void;
}

type PbrTemplateKind =
  | 'flesh_ash'
  | 'flesh_demon'
  | 'flesh_knight'
  | 'flesh_overlord'
  | 'chitin_bone'
  | 'dark_horn'
  | 'tactical_cloth'
  | 'uac_armor'
  | 'uac_armor_heavy'
  | 'biomech_iron'
  | 'hell_blade'
  | 'barrel_drum'
  | 'barrel_charred'
  | 'medkit_polymer'
  | 'ammo_olive'
  | 'ammo_red_shell'
  | 'brass_metal'
  | 'wet_blood'
  | 'wet_blood_violet'
  | 'wet_blood_ichor'
  | 'wet_organ'
  | 'spectre_smoke'
  | 'emissive_amber_eye'
  | 'emissive_volcanic'
  | 'emissive_crimson'
  | 'emissive_spectre_core'
  | 'emissive_visor_cyan'
  | 'emissive_med_red'
  | 'emissive_plasma_cyan'
  | 'emissive_bfg_green'
  | 'emissive_key_blue'
  | 'emissive_key_yellow'
  | 'emissive_key_red';

interface MaterialTemplate {
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  ignoreSectorDarkening: boolean;
  isTranslucentSmoke: boolean;
  pbrProto: THREE.MeshStandardMaterial;
  basicProto: THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
}

interface SlotMaterialChannel {
  template: MaterialTemplate;
  pbr: THREE.MeshStandardMaterial;
  basic: THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
  meshes: THREE.Mesh[];
}

interface SharedGeometryBank {
  box: THREE.BoxGeometry;
  bevelBox: THREE.BoxGeometry;
  cyl6: THREE.CylinderGeometry;
  cyl8: THREE.CylinderGeometry;
  cyl12: THREE.CylinderGeometry;
  cone5: THREE.ConeGeometry;
  cone6: THREE.ConeGeometry;
  sphere8: THREE.SphereGeometry;
  ico0: THREE.IcosahedronGeometry;
  ico1: THREE.IcosahedronGeometry;
  dodeca: THREE.DodecahedronGeometry;
  torusRib: THREE.TorusGeometry;
  torusHoop: THREE.TorusGeometry;
  disc10: THREE.CircleGeometry;
  planeQuad: THREE.PlaneGeometry;
}

interface PooledEnemyRigSlot {
  archetype: EnemyArchetype;
  root: THREE.Group;
  proceduralRoot: THREE.Group;
  pelvisGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  jawGroup: THREE.Group | null;
  leftArmGroup: THREE.Group;
  leftForearmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  rightForearmGroup: THREE.Group;
  leftLegGroup: THREE.Group;
  leftShinGroup: THREE.Group;
  rightLegGroup: THREE.Group;
  rightShinGroup: THREE.Group;
  muzzleFlashMesh: THREE.Mesh | null;
  spectreSmokeOuter: THREE.Mesh | null;
  spectreSmokeInner: THREE.Mesh | null;
  spectreRibLeft: THREE.Group | null;
  spectreRibRight: THREE.Group | null;
  spectreCoreMesh: THREE.Mesh | null;
  spectreTendrils: THREE.Group[];
  goreGroup: THREE.Group;
  bloodPoolMesh: THREE.Mesh;
  gibRemainsGroup: THREE.Group;
  secondaryDetails: THREE.Object3D[];
  shadowMeshes: THREE.Mesh[];
  primaryChannel: SlotMaterialChannel;
  secondaryChannel: SlotMaterialChannel;
  goreChannel: SlotMaterialChannel;
  emissiveChannel: SlotMaterialChannel;
  smokeChannel: SlotMaterialChannel | null;
  hipRestY: number;
  corpseRestY: number;
  boundEnemyId: number;
  smoothYaw: number;
  corpseSettled: boolean;
  lastTintR: number;
  lastTintG: number;
  lastTintB: number;
  lastPain: number;
  lastEmissiveMult: number;
  lastCastShadow: boolean;
  glbInstance: GlbModelInstance | null;
  checkedGlbVersion: number;
}

interface PooledPropSlot {
  kind: HorrorPropKind;
  isMateo: boolean;
  root: THREE.Group;
  proceduralRoot: THREE.Group;
  secondaryDetails: THREE.Object3D[];
  shadowMeshes: THREE.Mesh[];
  litChannels: SlotMaterialChannel[];
  visorChannel: SlotMaterialChannel | null;
  lastTintR: number;
  lastTintG: number;
  lastTintB: number;
  lastVisorEmit: number;
  lastCastShadow: boolean;
  glbInstance: GlbModelInstance | null;
  checkedGlbVersion: number;
}

interface PooledBarrelSlot {
  root: THREE.Group;
  intactGroup: THREE.Group;
  drumBodyGroup: THREE.Group;
  wreckageGroup: THREE.Group;
  secondaryDetails: THREE.Object3D[];
  shadowMeshes: THREE.Mesh[];
  drumChannel: SlotMaterialChannel;
  charredChannel: SlotMaterialChannel;
  fissureGlowChannel: SlotMaterialChannel;
  lastTintR: number;
  lastTintG: number;
  lastTintB: number;
  lastGlow: number;
  lastHitFlash: number;
  lastCastShadow: boolean;
  destroyedAge: number;
  boundBarrelId: number;
  glbIntact: GlbModelInstance | null;
  glbDestroyed: GlbModelInstance | null;
  checkedGlbVersion: number;
}

interface PooledPickupSlot {
  kind: PickupKind;
  root: THREE.Group;
  spinGroup: THREE.Group;
  proceduralRoot: THREE.Group;
  secondaryDetails: THREE.Object3D[];
  shadowMeshes: THREE.Mesh[];
  litChannels: SlotMaterialChannel[];
  emissiveChannel: SlotMaterialChannel | null;
  lastTintR: number;
  lastTintG: number;
  lastTintB: number;
  lastPulse: number;
  lastCastShadow: boolean;
  glbInstance: GlbModelInstance | null;
  checkedGlbVersion: number;
}

const INITIAL_ENEMY_POOL_COUNTS: Record<EnemyArchetype, number> = {
  trooper: 14,
  imp: 14,
  demon: 10,
  spectre: 10,
  hellknight: 8,
  overlord: 2
};

const INITIAL_BARREL_POOL = 24;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2D(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function shortestAngleDelta(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function pickupKindToGlbKey(kind: PickupKind): GlbModelKey {
  if (kind === 'key_blue' || kind === 'key_yellow' || kind === 'key_red') {
    return 'keycard';
  }
  return kind;
}

/**
 * Phase 3D-3 Articulated 3D Entity & PBR World Object Renderer:
 * - 6 Hierarchical 3D Enemy Archetypes + Overlord Malakor with 60 FPS continuous procedural animation,
 *   localized emissive telegraphing, physical pain recoil, articulated 3D death collapse, expanding wet
 *   3D blood pools, and 3D dismembered gib remains — aligned 1:1 with `classifyEnemyHitZone()` headshots.
 * - 3D Fallen UAC Marines, Corporal Mateo Reyes's severed Level 4 aftermath, 3D Explosive Barrels
 *   (with detonation bulge/vibration/glow and charred floor wreckage), and levitating 3D Pickups.
 * - Connected to `GlbModelRegistry` for drop-in `.glb / .gltf` + `AnimationMixer` external overrides.
 */
export class EntityModels3D {
  private readonly container: THREE.Group;
  private readonly maxAnisotropy: number;
  readonly glbRegistry: GlbModelRegistry;

  private graphicsPreset: GraphicsPreset = 'auto';
  private flashlightShadows: FlashlightShadowMode = 'medium';
  private materialQuality: MaterialLightQuality = 'full';
  private isMobile = false;

  private readonly ownedTextures: THREE.DataTexture[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly templates = new Map<PbrTemplateKind, MaterialTemplate>();
  private readonly allSlotChannels: SlotMaterialChannel[] = [];
  private readonly geo: SharedGeometryBank;

  // Reusable zero-GC pools
  private readonly enemyPools: Record<EnemyArchetype, PooledEnemyRigSlot[]> = {
    trooper: [],
    imp: [],
    demon: [],
    spectre: [],
    hellknight: [],
    overlord: []
  };
  private readonly activeEnemyCounts: Record<EnemyArchetype, number> = {
    trooper: 0,
    imp: 0,
    demon: 0,
    spectre: 0,
    hellknight: 0,
    overlord: 0
  };
  private readonly prevEnemyCounts: Record<EnemyArchetype, number> = {
    trooper: 0,
    imp: 0,
    demon: 0,
    spectre: 0,
    hellknight: 0,
    overlord: 0
  };

  private readonly barrelPool: PooledBarrelSlot[] = [];
  private activeBarrelCount = 0;

  private readonly propPools = new Map<string, PooledPropSlot[]>();
  private readonly activePropCounts = new Map<string, number>();
  private readonly prevPropCounts = new Map<string, number>();

  private readonly pickupPools = new Map<PickupKind, PooledPickupSlot[]>();
  private readonly activePickupCounts = new Map<PickupKind, number>();
  private readonly prevPickupCounts = new Map<PickupKind, number>();

  private readonly tintScratch = { r: 1, g: 1, b: 1 };
  private readonly painCrimsonColor = new THREE.Color(0x6e100c);
  private readonly painKineticColor = new THREE.Color(0x6e5442);
  private readonly trooperMuzzleFlashMat = new THREE.MeshBasicMaterial({
    color: 0xffb24a,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  constructor(
    scene: THREE.Scene,
    maxAnisotropy: number,
    isMobile: boolean,
    initialSettings?: ControlSettings
  ) {
    this.container = new THREE.Group();
    scene.add(this.container);
    this.maxAnisotropy = maxAnisotropy;
    this.isMobile = isMobile;
    this.glbRegistry = new GlbModelRegistry();

    this.geo = this.buildSharedGeometryBank();
    this.buildMaterialTemplates();

    if (initialSettings) {
      this.graphicsPreset = initialSettings.graphicsPreset;
      this.flashlightShadows = initialSettings.flashlightShadows;
      this.materialQuality = initialSettings.materialQuality;
    }

    this.prewarmPools();
    this.applyGraphicsSettingsToPools(true);
  }

  applyGraphicsSettings(settings: ControlSettings): void {
    const matChanged = this.materialQuality !== settings.materialQuality;
    this.graphicsPreset = settings.graphicsPreset;
    this.flashlightShadows = settings.flashlightShadows;
    this.materialQuality = settings.materialQuality;
    this.applyGraphicsSettingsToPools(matChanged);
  }

  private isLowDetailMode(): boolean {
    return this.graphicsPreset === 'low';
  }

  private applyGraphicsSettingsToPools(swapMaterials: boolean): void {
    const usePbr = this.materialQuality === 'full';
    const showSecondary = !this.isLowDetailMode();

    if (swapMaterials) {
      for (let i = 0; i < this.allSlotChannels.length; i++) {
        const ch = this.allSlotChannels[i];
        const activeMat = usePbr ? ch.pbr : ch.basic;
        for (let m = 0; m < ch.meshes.length; m++) {
          ch.meshes[m].material = activeMat;
        }
      }
    }

    const archetypes: EnemyArchetype[] = [
      'trooper',
      'imp',
      'demon',
      'spectre',
      'hellknight',
      'overlord'
    ];
    for (let a = 0; a < archetypes.length; a++) {
      const pool = this.enemyPools[archetypes[a]];
      for (let i = 0; i < pool.length; i++) {
        const s = pool[i];
        for (let d = 0; d < s.secondaryDetails.length; d++) {
          s.secondaryDetails[d].visible = showSecondary;
        }
      }
    }

    for (let i = 0; i < this.barrelPool.length; i++) {
      const b = this.barrelPool[i];
      for (let d = 0; d < b.secondaryDetails.length; d++) {
        b.secondaryDetails[d].visible = showSecondary;
      }
    }

    for (const pool of this.propPools.values()) {
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        for (let d = 0; d < p.secondaryDetails.length; d++) {
          p.secondaryDetails[d].visible = showSecondary;
        }
      }
    }

    for (const pool of this.pickupPools.values()) {
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        for (let d = 0; d < p.secondaryDetails.length; d++) {
          p.secondaryDetails[d].visible = showSecondary;
        }
      }
    }
  }

  private prewarmPools(): void {
    const archetypes: EnemyArchetype[] = [
      'trooper',
      'imp',
      'demon',
      'spectre',
      'hellknight',
      'overlord'
    ];
    for (let a = 0; a < archetypes.length; a++) {
      const arch = archetypes[a];
      const target = INITIAL_ENEMY_POOL_COUNTS[arch];
      for (let i = 0; i < target; i++) {
        const slot = this.createEnemyRigSlot(arch);
        slot.root.visible = false;
        this.enemyPools[arch].push(slot);
      }
    }

    for (let i = 0; i < INITIAL_BARREL_POOL; i++) {
      const slot = this.createBarrelSlot();
      slot.root.visible = false;
      this.barrelPool.push(slot);
    }
  }

  // ===========================================================================
  // SHARED GEOMETRIES & PROCEDURAL PBR MICRO-DETAIL TEXTURES
  // ===========================================================================

  private regGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeometries.push(g);
    return g;
  }

  private buildSharedGeometryBank(): SharedGeometryBank {
    const disc = new THREE.CircleGeometry(0.5, 10);
    disc.rotateX(-Math.PI * 0.5);

    return {
      box: this.regGeo(new THREE.BoxGeometry(1, 1, 1)),
      bevelBox: this.regGeo(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2)),
      cyl6: this.regGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 6)),
      cyl8: this.regGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 8)),
      cyl12: this.regGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 12)),
      cone5: this.regGeo(new THREE.ConeGeometry(0.5, 1, 5)),
      cone6: this.regGeo(new THREE.ConeGeometry(0.5, 1, 6)),
      sphere8: this.regGeo(new THREE.SphereGeometry(0.5, 10, 8)),
      ico0: this.regGeo(new THREE.IcosahedronGeometry(0.5, 0)),
      ico1: this.regGeo(new THREE.IcosahedronGeometry(0.5, 1)),
      dodeca: this.regGeo(new THREE.DodecahedronGeometry(0.5, 0)),
      torusRib: this.regGeo(new THREE.TorusGeometry(0.5, 0.11, 6, 12, Math.PI * 1.25)),
      torusHoop: this.regGeo(new THREE.TorusGeometry(0.5, 0.045, 6, 14)),
      disc10: this.regGeo(disc),
      planeQuad: this.regGeo(new THREE.PlaneGeometry(1, 1))
    };
  }

  private makeDataTex(
    size: number,
    rgba: Uint8Array,
    srgb: boolean,
    clampWrap = false
  ): THREE.DataTexture {
    const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = clampWrap ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clampWrap ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    this.ownedTextures.push(tex);
    return tex;
  }

  private buildMaterialTemplates(): void {
    const S = 64;
    const fleshAlbedo = new Uint8Array(S * S * 4);
    const fleshBump = new Uint8Array(S * S * 4);

    const chitinAlbedo = new Uint8Array(S * S * 4);
    const chitinBump = new Uint8Array(S * S * 4);

    const clothAlbedo = new Uint8Array(S * S * 4);
    const clothBump = new Uint8Array(S * S * 4);

    const armorAlbedo = new Uint8Array(S * S * 4);
    const armorBump = new Uint8Array(S * S * 4);
    const armorRough = new Uint8Array(S * S * 4);

    const barrelAlbedo = new Uint8Array(S * S * 4);
    const barrelBump = new Uint8Array(S * S * 4);
    const barrelRough = new Uint8Array(S * S * 4);

    const goreAlbedo = new Uint8Array(S * S * 4);
    const goreBump = new Uint8Array(S * S * 4);

    const smokeAlpha = new Uint8Array(S * S * 4);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const o = (y * S + x) * 4;
        const n1 = hash2D(x, y, 101);
        const n2 = hash2D(x >> 1, y >> 1, 211);
        const n4 = hash2D(x >> 2, y >> 2, 307);

        // 1. Matte Organic Flesh / Scarred Hide (dirty tonal variation & pores)
        const vein = Math.sin(u * Math.PI * 6 + n4 * 3.1) * Math.cos(v * Math.PI * 4 + n2 * 2.2);
        const dirt = n4 < 0.28 ? 0.76 : 1.0;
        const fTone = clampByte((182 + (n1 - 0.5) * 34 + (n2 - 0.5) * 28 + vein * 18) * dirt);
        const fRedShift = vein > 0.45 ? 14 : 0;
        fleshAlbedo[o] = clampByte(fTone + fRedShift);
        fleshAlbedo[o + 1] = clampByte(fTone - fRedShift * 0.4);
        fleshAlbedo[o + 2] = clampByte(fTone - fRedShift * 0.5);
        fleshAlbedo[o + 3] = 255;

        const fH = clampByte(128 + (n1 - 0.5) * 56 + vein * 36);
        fleshBump[o] = fH;
        fleshBump[o + 1] = fH;
        fleshBump[o + 2] = fH;
        fleshBump[o + 3] = 255;

        // 2. Striated Chitin / Bone / Horn
        const ridge = Math.sin(v * Math.PI * 14 + (n2 - 0.5) * 1.4);
        const cVal = clampByte(190 + ridge * 26 + (n1 - 0.5) * 24 - (1 - v) * 24);
        chitinAlbedo[o] = cVal;
        chitinAlbedo[o + 1] = clampByte(cVal * 0.96);
        chitinAlbedo[o + 2] = clampByte(cVal * 0.9);
        chitinAlbedo[o + 3] = 255;

        const cH = clampByte(128 + ridge * 58 + (n1 - 0.5) * 30);
        chitinBump[o] = cH;
        chitinBump[o + 1] = cH;
        chitinBump[o + 2] = cH;
        chitinBump[o + 3] = 255;

        // 3. Tattered Tactical Cloth (ripstop weave + dark dried grime blotches)
        const weave = ((x ^ y) & 1) * 14;
        const stain = n4 < 0.24 ? 0.68 : 1.0;
        const clVal = clampByte((188 + weave + (n2 - 0.5) * 26) * stain);
        clothAlbedo[o] = clVal;
        clothAlbedo[o + 1] = clampByte(clVal * (stain < 1 ? 0.88 : 0.98));
        clothAlbedo[o + 2] = clampByte(clVal * (stain < 1 ? 0.86 : 0.96));
        clothAlbedo[o + 3] = 255;

        const clH = clampByte(120 + weave * 2.4 + (n1 - 0.5) * 26);
        clothBump[o] = clH;
        clothBump[o + 1] = clH;
        clothBump[o + 2] = clH;
        clothBump[o + 3] = 255;

        // 4. Battle-Damaged Tactical Metal / Biomech Armor
        const brush = (hash2D(x >> 2, y, 509) - 0.5) * 28;
        const scratch = Math.abs(((x * 3 + y * 5) % 29) - 14) === 0 && n2 > 0.52 ? 38 : 0;
        const seam = x % 32 === 0 || y % 32 === 0 ? -42 : 0;
        const rust = n4 > 0.82;
        const mVal = clampByte(186 + brush + scratch + seam + (n1 - 0.5) * 16);
        armorAlbedo[o] = rust ? clampByte(mVal * 0.86 + 24) : mVal;
        armorAlbedo[o + 1] = rust ? clampByte(mVal * 0.68) : mVal;
        armorAlbedo[o + 2] = rust ? clampByte(mVal * 0.54) : clampByte(mVal * 1.02);
        armorAlbedo[o + 3] = 255;

        const aH = clampByte(132 + brush * 1.1 + scratch * 1.4 + seam * 1.8);
        armorBump[o] = aH;
        armorBump[o + 1] = aH;
        armorBump[o + 2] = aH;
        armorBump[o + 3] = 255;

        const aRough = rust ? 215 : clampByte(112 - scratch * 0.9 + (n1 - 0.5) * 26);
        const aMetal = rust ? 45 : 235;
        armorRough[o] = aRough;
        armorRough[o + 1] = aRough;
        armorRough[o + 2] = aMetal;
        armorRough[o + 3] = 255;

        // 5. Industrial Explosive Barrel Drum (rusted olive-steel + dirty ochre/black hazard symbol band)
        const inHazardBand = y >= 23 && y <= 40;
        const rustStreak = hash2D(x >> 1, y >> 3, 701) > 0.72 || y < 5 || y > 58;
        let brR = clampByte(96 + brush * 0.8 + (n1 - 0.5) * 18);
        let brG = clampByte(102 + brush * 0.8 + (n1 - 0.5) * 18);
        let brB = clampByte(92 + brush * 0.7 + (n1 - 0.5) * 16);
        let brRough = 114;
        let brMetal = 210;

        if (inHazardBand) {
          // Dirty industrial hazard band with diagonal caution chevrons & dark diamond symbol
          const bandY = y - 23;
          const border = bandY <= 1 || bandY >= 16;
          const dxSym = Math.abs(((x + 16) % 32) - 16);
          const dySym = Math.abs(bandY - 8.5);
          const inDiamond = dxSym + dySym <= 7.5;
          const inInnerCore = dxSym + dySym <= 3.4;
          const chevron = ((x + bandY * 2) >> 3) & 1;

          if (border) {
            brR = 34;
            brG = 30;
            brB = 26;
          } else if (inDiamond) {
            if (inInnerCore) {
              brR = 196;
              brG = 72;
              brB = 18;
            } else {
              brR = 28;
              brG = 24;
              brB = 20;
            }
          } else if (chevron === 0) {
            brR = clampByte(178 + (n2 - 0.5) * 24);
            brG = clampByte(132 + (n2 - 0.5) * 20);
            brB = 34;
          } else {
            brR = 44;
            brG = 40;
            brB = 34;
          }
          brRough = 186;
          brMetal = 60;
        }

        if (rustStreak && (n2 > 0.36 || !inHazardBand)) {
          brR = clampByte(brR * 0.55 + 58);
          brG = clampByte(brG * 0.45 + 31);
          brB = clampByte(brB * 0.4 + 19);
          brRough = 218;
          brMetal = 42;
        }

        barrelAlbedo[o] = brR;
        barrelAlbedo[o + 1] = brG;
        barrelAlbedo[o + 2] = brB;
        barrelAlbedo[o + 3] = 255;

        const bH = clampByte(128 + (inHazardBand ? 10 : 0) + (rustStreak ? -18 : 8) + (n1 - 0.5) * 28);
        barrelBump[o] = bH;
        barrelBump[o + 1] = bH;
        barrelBump[o + 2] = bH;
        barrelBump[o + 3] = 255;

        barrelRough[o] = brRough;
        barrelRough[o + 1] = brRough;
        barrelRough[o + 2] = brMetal;
        barrelRough[o + 3] = 255;

        // 6. Wet Coagulated Arterial Blood & Glossy Visceral Tissue
        const clot = Math.sin(u * Math.PI * 4 + n2 * 2.5) * Math.cos(v * Math.PI * 4 + n4 * 2.5);
        const gTone = clampByte(172 + clot * 38 + (n1 - 0.5) * 24);
        goreAlbedo[o] = gTone;
        goreAlbedo[o + 1] = clampByte(gTone * 0.72);
        goreAlbedo[o + 2] = clampByte(gTone * 0.74);
        goreAlbedo[o + 3] = 255;

        const gH = clampByte(128 + clot * 52 + (n1 - 0.5) * 22);
        goreBump[o] = gH;
        goreBump[o + 1] = gH;
        goreBump[o + 2] = gH;
        goreBump[o + 3] = 255;

        // 7. Translucent Dark Void Smoke Veil (Spectre)
        const nx = (x / (S - 1)) * 2 - 1;
        const ny = (y / (S - 1)) * 2 - 1;
        const rad = Math.hypot(nx, ny);
        const wisp = 0.62 + 0.38 * Math.sin(nx * 5.2 + n4 * 3.8) * Math.cos(ny * 5.4 + n2 * 3.2);
        const alpha = clamp01((1.05 - rad) * 1.15) * wisp;
        smokeAlpha[o] = clampByte(150 + n2 * 55);
        smokeAlpha[o + 1] = clampByte(132 + n2 * 45);
        smokeAlpha[o + 2] = clampByte(162 + n2 * 55);
        smokeAlpha[o + 3] = clampByte(alpha * 235);
      }
    }

    const fleshMap = this.makeDataTex(S, fleshAlbedo, true);
    const fleshBumpMap = this.makeDataTex(S, fleshBump, false);
    const chitinMap = this.makeDataTex(S, chitinAlbedo, true);
    const chitinBumpMap = this.makeDataTex(S, chitinBump, false);
    const clothMap = this.makeDataTex(S, clothAlbedo, true);
    const clothBumpMap = this.makeDataTex(S, clothBump, false);
    const armorMap = this.makeDataTex(S, armorAlbedo, true);
    const armorBumpMap = this.makeDataTex(S, armorBump, false);
    const armorRoughMap = this.makeDataTex(S, armorRough, false);
    const barrelMap = this.makeDataTex(S, barrelAlbedo, true);
    const barrelBumpMap = this.makeDataTex(S, barrelBump, false);
    const barrelRoughMap = this.makeDataTex(S, barrelRough, false);
    const goreMap = this.makeDataTex(S, goreAlbedo, true);
    const goreBumpMap = this.makeDataTex(S, goreBump, false);
    const smokeTex = this.makeDataTex(S, smokeAlpha, true);

    const addStd = (
      key: PbrTemplateKind,
      colorHex: number,
      opts: {
        map?: THREE.DataTexture;
        bumpMap?: THREE.DataTexture;
        bumpScale?: number;
        roughnessMap?: THREE.DataTexture;
        metalnessMap?: THREE.DataTexture;
        roughness: number;
        metalness: number;
        emissiveHex?: number;
        emissiveIntensity?: number;
        ignoreSectorDarkening?: boolean;
        doubleSided?: boolean;
      }
    ): void => {
      const baseColor = new THREE.Color(colorHex);
      const baseEmissive = new THREE.Color(opts.emissiveHex ?? 0x000000);
      const baseEmissiveIntensity = opts.emissiveIntensity ?? 0;
      const side = opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide;

      const pbrProto = new THREE.MeshStandardMaterial({
        color: baseColor.clone(),
        map: opts.map ?? null,
        bumpMap: opts.bumpMap ?? null,
        bumpScale: opts.bumpScale ?? 0.016,
        roughnessMap: opts.roughnessMap ?? null,
        metalnessMap: opts.metalnessMap ?? null,
        roughness: opts.roughness,
        metalness: opts.metalness,
        emissive: baseEmissive.clone(),
        emissiveIntensity: baseEmissiveIntensity,
        side
      });

      const basicProto = new THREE.MeshLambertMaterial({
        color: baseColor.clone(),
        map: opts.map ?? null,
        emissive: baseEmissive.clone(),
        emissiveIntensity: baseEmissiveIntensity * 0.92,
        side
      });

      this.templates.set(key, {
        baseColor,
        baseEmissive,
        baseEmissiveIntensity,
        ignoreSectorDarkening: Boolean(opts.ignoreSectorDarkening),
        isTranslucentSmoke: false,
        pbrProto,
        basicProto
      });
    };

    // 1. Matte Organic Skins, Corrupted Flesh, Chitin & Cloth (metalness: 0.0, roughness: 0.85..0.96)
    addStd('flesh_ash', 0x67605c, {
      map: fleshMap,
      bumpMap: fleshBumpMap,
      bumpScale: 0.019,
      roughness: 0.9,
      metalness: 0.0
    });
    addStd('flesh_demon', 0x6b3a36, {
      map: fleshMap,
      bumpMap: fleshBumpMap,
      bumpScale: 0.022,
      roughness: 0.91,
      metalness: 0.0
    });
    addStd('flesh_knight', 0x5c5247, {
      map: fleshMap,
      bumpMap: fleshBumpMap,
      bumpScale: 0.02,
      roughness: 0.88,
      metalness: 0.0
    });
    addStd('flesh_overlord', 0x4c3938, {
      map: fleshMap,
      bumpMap: fleshBumpMap,
      bumpScale: 0.024,
      roughness: 0.9,
      metalness: 0.0
    });
    addStd('chitin_bone', 0x8b7e6d, {
      map: chitinMap,
      bumpMap: chitinBumpMap,
      bumpScale: 0.022,
      roughness: 0.87,
      metalness: 0.0
    });
    addStd('dark_horn', 0x2d2724, {
      map: chitinMap,
      bumpMap: chitinBumpMap,
      bumpScale: 0.024,
      roughness: 0.86,
      metalness: 0.0
    });
    addStd('tactical_cloth', 0x444941, {
      map: clothMap,
      bumpMap: clothBumpMap,
      bumpScale: 0.015,
      roughness: 0.94,
      metalness: 0.0
    });

    // 2. Tactical Armor Plates, Biomechanical Implants, Hell-Blade & Industrial Barrels (metalness: 0.65..0.85, roughness: 0.35..0.55)
    addStd('uac_armor', 0x586257, {
      map: armorMap,
      bumpMap: armorBumpMap,
      roughnessMap: armorRoughMap,
      metalnessMap: armorRoughMap,
      bumpScale: 0.017,
      roughness: 0.45,
      metalness: 0.74
    });
    addStd('uac_armor_heavy', 0x46586e, {
      map: armorMap,
      bumpMap: armorBumpMap,
      roughnessMap: armorRoughMap,
      metalnessMap: armorRoughMap,
      bumpScale: 0.016,
      roughness: 0.38,
      metalness: 0.82
    });
    addStd('biomech_iron', 0x35373c, {
      map: armorMap,
      bumpMap: armorBumpMap,
      roughnessMap: armorRoughMap,
      metalnessMap: armorRoughMap,
      bumpScale: 0.019,
      roughness: 0.42,
      metalness: 0.8
    });
    addStd('hell_blade', 0x4c484a, {
      map: armorMap,
      bumpMap: armorBumpMap,
      bumpScale: 0.016,
      roughness: 0.36,
      metalness: 0.84,
      doubleSided: true
    });
    addStd('barrel_drum', 0xffffff, {
      map: barrelMap,
      bumpMap: barrelBumpMap,
      roughnessMap: barrelRoughMap,
      metalnessMap: barrelRoughMap,
      bumpScale: 0.02,
      roughness: 0.46,
      metalness: 0.74
    });
    addStd('barrel_charred', 0x262220, {
      map: armorMap,
      bumpMap: armorBumpMap,
      bumpScale: 0.024,
      roughness: 0.54,
      metalness: 0.66,
      doubleSided: true
    });
    addStd('medkit_polymer', 0xb8bcb6, {
      map: clothMap,
      bumpMap: clothBumpMap,
      bumpScale: 0.01,
      roughness: 0.85,
      metalness: 0.05
    });
    addStd('ammo_olive', 0x525b46, {
      map: armorMap,
      bumpMap: armorBumpMap,
      bumpScale: 0.015,
      roughness: 0.48,
      metalness: 0.7
    });
    addStd('ammo_red_shell', 0x8e241e, {
      roughness: 0.52,
      metalness: 0.1
    });
    addStd('brass_metal', 0xb58d3d, {
      roughness: 0.36,
      metalness: 0.82
    });

    // 3. Fresh Wet Arterial Blood, Gore Pools & Exposed Organs (roughness: 0.14..0.24, dark crimson wet sheen)
    addStd('wet_blood', 0x4a060a, {
      map: goreMap,
      bumpMap: goreBumpMap,
      bumpScale: 0.014,
      roughness: 0.16,
      metalness: 0.0
    });
    addStd('wet_blood_violet', 0x350924, {
      map: goreMap,
      bumpMap: goreBumpMap,
      bumpScale: 0.014,
      roughness: 0.17,
      metalness: 0.0
    });
    addStd('wet_blood_ichor', 0x253418, {
      map: goreMap,
      bumpMap: goreBumpMap,
      bumpScale: 0.014,
      roughness: 0.18,
      metalness: 0.0
    });
    addStd('wet_organ', 0x620c12, {
      map: goreMap,
      bumpMap: goreBumpMap,
      bumpScale: 0.02,
      roughness: 0.18,
      metalness: 0.0
    });

    // 4. Spectre Translucent Dark Biomechanical Smoke Shroud
    const smokeColor = new THREE.Color(0x140d18);
    const smokePbr = new THREE.MeshStandardMaterial({
      color: smokeColor.clone(),
      map: smokeTex,
      roughness: 0.94,
      metalness: 0.0,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const smokeBasic = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x1a1120),
      map: smokeTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.templates.set('spectre_smoke', {
      baseColor: smokeColor,
      baseEmissive: new THREE.Color(0x180514),
      baseEmissiveIntensity: 0.25,
      ignoreSectorDarkening: false,
      isTranslucentSmoke: true,
      pbrProto: smokePbr,
      basicProto: smokeBasic
    });

    // 5. Controlled Localized Emissives (Abyssal Eyes, Cores, Infernal Veins, Visors & Tactical Pickups)
    addStd('emissive_amber_eye', 0x441608, {
      roughness: 0.24,
      metalness: 0.1,
      emissiveHex: 0xb8360c,
      emissiveIntensity: 1.45,
      ignoreSectorDarkening: true
    });
    addStd('emissive_volcanic', 0x4a1206, {
      roughness: 0.26,
      metalness: 0.05,
      emissiveHex: 0xd4380a,
      emissiveIntensity: 1.35,
      ignoreSectorDarkening: true
    });
    addStd('emissive_crimson', 0x42060b, {
      map: goreMap,
      roughness: 0.18,
      metalness: 0.05,
      emissiveHex: 0xb5141c,
      emissiveIntensity: 1.65,
      ignoreSectorDarkening: true
    });
    addStd('emissive_spectre_core', 0x36071c, {
      map: goreMap,
      roughness: 0.16,
      metalness: 0.0,
      emissiveHex: 0x941242,
      emissiveIntensity: 1.7,
      ignoreSectorDarkening: true
    });
    addStd('emissive_visor_cyan', 0x163846, {
      roughness: 0.2,
      metalness: 0.2,
      emissiveHex: 0x348fb2,
      emissiveIntensity: 1.25,
      ignoreSectorDarkening: true
    });
    addStd('emissive_med_red', 0x5c0c10, {
      roughness: 0.32,
      metalness: 0.0,
      emissiveHex: 0xb81d24,
      emissiveIntensity: 1.15,
      ignoreSectorDarkening: true
    });
    addStd('emissive_plasma_cyan', 0x14485c, {
      roughness: 0.2,
      metalness: 0.1,
      emissiveHex: 0x2ca2cc,
      emissiveIntensity: 1.45,
      ignoreSectorDarkening: true
    });
    addStd('emissive_bfg_green', 0x144824, {
      roughness: 0.2,
      metalness: 0.1,
      emissiveHex: 0x2eb85c,
      emissiveIntensity: 1.5,
      ignoreSectorDarkening: true
    });
    addStd('emissive_key_blue', 0x143866, {
      roughness: 0.24,
      metalness: 0.2,
      emissiveHex: 0x2478d8,
      emissiveIntensity: 1.35,
      ignoreSectorDarkening: true
    });
    addStd('emissive_key_yellow', 0x5c420c, {
      roughness: 0.24,
      metalness: 0.2,
      emissiveHex: 0xd4961a,
      emissiveIntensity: 1.35,
      ignoreSectorDarkening: true
    });
    addStd('emissive_key_red', 0x5c1014, {
      roughness: 0.24,
      metalness: 0.2,
      emissiveHex: 0xcc2228,
      emissiveIntensity: 1.35,
      ignoreSectorDarkening: true
    });
  }

  private createSlotChannel(kind: PbrTemplateKind): SlotMaterialChannel {
    const tpl = this.templates.get(kind)!;
    const pbr = tpl.pbrProto.clone();
    const basic = tpl.basicProto.clone();
    const ch: SlotMaterialChannel = {
      template: tpl,
      pbr,
      basic,
      meshes: []
    };
    this.allSlotChannels.push(ch);
    return ch;
  }

  private addPart(
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    channel: SlotMaterialChannel,
    px: number,
    py: number,
    pz: number,
    sx: number,
    sy: number,
    sz: number,
    shadowList: THREE.Mesh[] | null,
    rx = 0,
    ry = 0,
    rz = 0
  ): THREE.Mesh {
    const usePbr = this.materialQuality === 'full';
    const mesh = new THREE.Mesh(geometry, usePbr ? channel.pbr : channel.basic);
    mesh.position.set(px, py, pz);
    mesh.scale.set(sx, sy, sz);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      mesh.rotation.set(rx, ry, rz);
    }
    mesh.receiveShadow = true;
    channel.meshes.push(mesh);
    if (shadowList) {
      shadowList.push(mesh);
    }
    parent.add(mesh);
    return mesh;
  }

  private applyChannelLighting(
    ch: SlotMaterialChannel,
    sr: number,
    sg: number,
    sb: number,
    painWeight = 0,
    painIsWhite = false,
    emissiveMult = 1.0
  ): void {
    const tpl = ch.template;
    if (tpl.ignoreSectorDarkening) {
      const inten = tpl.baseEmissiveIntensity * emissiveMult;
      ch.pbr.emissiveIntensity = inten;
      if (ch.basic instanceof THREE.MeshLambertMaterial) {
        ch.basic.emissiveIntensity = inten * 0.92;
      }
      return;
    }

    const r = tpl.baseColor.r * sr;
    const g = tpl.baseColor.g * sg;
    const b = tpl.baseColor.b * sb;
    ch.pbr.color.setRGB(r, g, b);
    ch.basic.color.setRGB(r, g, b);

    if (painWeight > 0.01) {
      const pCol = painIsWhite ? this.painKineticColor : this.painCrimsonColor;
      ch.pbr.emissive.copy(pCol);
      ch.pbr.emissiveIntensity = painWeight * 0.72;
      if (ch.basic instanceof THREE.MeshLambertMaterial) {
        ch.basic.emissive.copy(pCol);
        ch.basic.emissiveIntensity = painWeight * 0.62;
      }
    } else if (tpl.baseEmissiveIntensity > 0) {
      ch.pbr.emissive.copy(tpl.baseEmissive);
      ch.pbr.emissiveIntensity = tpl.baseEmissiveIntensity * emissiveMult;
      if (ch.basic instanceof THREE.MeshLambertMaterial) {
        ch.basic.emissive.copy(tpl.baseEmissive);
        ch.basic.emissiveIntensity = tpl.baseEmissiveIntensity * emissiveMult * 0.9;
      }
    } else {
      ch.pbr.emissiveIntensity = 0;
      if (ch.basic instanceof THREE.MeshLambertMaterial) {
        ch.basic.emissiveIntensity = 0;
      }
    }
  }

  // ===========================================================================
  // 6 ARTICULATED 3D ENEMY ARCHETYPE RIGS (ALIGNED 1:1 WITH HITSCAN HEADSHOTS)
  // ===========================================================================

  private createEnemyRigSlot(archetype: EnemyArchetype): PooledEnemyRigSlot {
    const root = new THREE.Group();
    const proceduralRoot = new THREE.Group();
    root.add(proceduralRoot);

    const pelvisGroup = new THREE.Group();
    const torsoGroup = new THREE.Group();
    const headGroup = new THREE.Group();
    const leftArmGroup = new THREE.Group();
    const leftForearmGroup = new THREE.Group();
    const rightArmGroup = new THREE.Group();
    const rightForearmGroup = new THREE.Group();
    const leftLegGroup = new THREE.Group();
    const leftShinGroup = new THREE.Group();
    const rightLegGroup = new THREE.Group();
    const rightShinGroup = new THREE.Group();

    proceduralRoot.add(pelvisGroup);
    pelvisGroup.add(torsoGroup, leftLegGroup, rightLegGroup);
    torsoGroup.add(headGroup, leftArmGroup, rightArmGroup);
    leftArmGroup.add(leftForearmGroup);
    rightArmGroup.add(rightForearmGroup);
    leftLegGroup.add(leftShinGroup);
    rightLegGroup.add(rightShinGroup);

    const shadowMeshes: THREE.Mesh[] = [];
    const secondaryDetails: THREE.Object3D[] = [];

    // Choose archetype-differentiated PBR material channels
    let primaryKind: PbrTemplateKind = 'tactical_cloth';
    let secondaryKind: PbrTemplateKind = 'uac_armor';
    let goreKind: PbrTemplateKind = 'wet_blood';
    let emissiveKind: PbrTemplateKind = 'emissive_amber_eye';

    switch (archetype) {
      case 'trooper':
        primaryKind = 'tactical_cloth';
        secondaryKind = 'uac_armor';
        goreKind = 'wet_blood';
        emissiveKind = 'emissive_amber_eye';
        break;
      case 'imp':
        primaryKind = 'flesh_ash';
        secondaryKind = 'dark_horn';
        goreKind = 'wet_blood';
        emissiveKind = 'emissive_volcanic';
        break;
      case 'demon':
        primaryKind = 'flesh_demon';
        secondaryKind = 'chitin_bone';
        goreKind = 'wet_blood';
        emissiveKind = 'emissive_amber_eye';
        break;
      case 'spectre':
        primaryKind = 'chitin_bone';
        secondaryKind = 'biomech_iron';
        goreKind = 'wet_blood_violet';
        emissiveKind = 'emissive_spectre_core';
        break;
      case 'hellknight':
        primaryKind = 'flesh_knight';
        secondaryKind = 'dark_horn';
        goreKind = 'wet_blood_ichor';
        emissiveKind = 'emissive_volcanic';
        break;
      case 'overlord':
        primaryKind = 'flesh_overlord';
        secondaryKind = 'biomech_iron';
        goreKind = 'wet_blood';
        emissiveKind = 'emissive_crimson';
        break;
    }

    const primaryChannel = this.createSlotChannel(primaryKind);
    const secondaryChannel = this.createSlotChannel(secondaryKind);
    const goreChannel = this.createSlotChannel(goreKind);
    const emissiveChannel = this.createSlotChannel(emissiveKind);
    const smokeChannel = archetype === 'spectre' ? this.createSlotChannel('spectre_smoke') : null;

    let hipRestY = 0.27;
    let corpseRestY = 0.095;
    let jawGroup: THREE.Group | null = null;
    let muzzleFlashMesh: THREE.Mesh | null = null;
    let spectreSmokeOuter: THREE.Mesh | null = null;
    let spectreSmokeInner: THREE.Mesh | null = null;
    let spectreRibLeft: THREE.Group | null = null;
    let spectreRibRight: THREE.Group | null = null;
    let spectreCoreMesh: THREE.Mesh | null = null;
    const spectreTendrils: THREE.Group[] = [];

    switch (archetype) {
      case 'trooper': {
        // Total height 0.722m (scale 0.82 * 0.88), Head in [0.525..0.722]
        hipRestY = 0.265;
        corpseRestY = 0.09;
        pelvisGroup.position.set(0, hipRestY, 0);

        // Pelvis & combat belt
        this.addPart(pelvisGroup, this.geo.box, primaryChannel, 0, 0.01, 0, 0.22, 0.08, 0.14, shadowMeshes);
        this.addPart(pelvisGroup, this.geo.box, secondaryChannel, 0, 0.03, 0, 0.235, 0.035, 0.155, shadowMeshes);

        // Torso & damaged UAC tactical chestplate + bloody gut wound
        torsoGroup.position.set(0, 0.035, 0);
        this.addPart(torsoGroup, this.geo.box, primaryChannel, 0, 0.125, 0, 0.23, 0.22, 0.145, shadowMeshes);
        this.addPart(
          torsoGroup,
          this.geo.bevelBox,
          secondaryChannel,
          0,
          0.145,
          0.012,
          0.255,
          0.175,
          0.17,
          shadowMeshes,
          0.04,
          0,
          -0.03
        );
        // Visceral bloody rupture across lower right chestplate
        this.addPart(torsoGroup, this.geo.dodeca, goreChannel, -0.055, 0.085, 0.082, 0.085, 0.068, 0.045, null);
        // Dorsal oxygen/comms pack
        const pack = this.addPart(
          torsoGroup,
          this.geo.box,
          secondaryChannel,
          0,
          0.15,
          -0.098,
          0.15,
          0.15,
          0.065,
          shadowMeshes
        );
        secondaryDetails.push(pack);

        // Neck & Cracked Tactical Helmet [Y_world = 0.53..0.72]
        headGroup.position.set(0, 0.245, 0.015);
        this.addPart(headGroup, this.geo.cyl8, primaryChannel, 0, 0.02, 0, 0.075, 0.045, 0.075, shadowMeshes);
        // Helmet dome & jawline
        this.addPart(headGroup, this.geo.ico1, secondaryChannel, 0, 0.105, -0.005, 0.185, 0.175, 0.205, shadowMeshes);
        this.addPart(headGroup, this.geo.box, secondaryChannel, 0, 0.135, 0.035, 0.175, 0.045, 0.15, shadowMeshes, 0.12);
        // Opaque blood-smeared visor + faint corrupted ocular slit
        this.addPart(headGroup, this.geo.box, goreChannel, 0.022, 0.098, 0.088, 0.13, 0.052, 0.035, null);
        this.addPart(headGroup, this.geo.box, emissiveChannel, -0.032, 0.102, 0.098, 0.044, 0.016, 0.02, null, 0, 0, -0.18);

        // Left & Right Arms + Asymmetric Damaged Pauldrons + 3D UAC Assault Rifle
        leftArmGroup.position.set(0.155, 0.205, 0.01);
        this.addPart(leftArmGroup, this.geo.sphere8, secondaryChannel, 0.015, 0.01, 0, 0.095, 0.085, 0.095, shadowMeshes);
        this.addPart(leftArmGroup, this.geo.cyl8, primaryChannel, 0.01, -0.065, 0.02, 0.068, 0.13, 0.068, shadowMeshes);
        leftForearmGroup.position.set(0.01, -0.125, 0.02);
        this.addPart(leftForearmGroup, this.geo.cyl8, secondaryChannel, 0, -0.055, 0.04, 0.062, 0.12, 0.062, shadowMeshes, 0.65);

        rightArmGroup.position.set(-0.155, 0.21, 0.01);
        this.addPart(rightArmGroup, this.geo.bevelBox, secondaryChannel, -0.02, 0.018, 0, 0.105, 0.09, 0.105, shadowMeshes, 0, 0, 0.2);
        this.addPart(rightArmGroup, this.geo.cyl8, primaryChannel, -0.01, -0.065, 0.02, 0.068, 0.13, 0.068, shadowMeshes);
        rightForearmGroup.position.set(-0.01, -0.125, 0.02);
        this.addPart(rightForearmGroup, this.geo.cyl8, secondaryChannel, 0.015, -0.05, 0.045, 0.062, 0.12, 0.062, shadowMeshes, 0.72);

        // 3D UAC Assault Rifle mounted on right forearm pointing forward (+Z)
        const rifleGroup = new THREE.Group();
        rifleGroup.position.set(0.055, -0.075, 0.12);
        rightForearmGroup.add(rifleGroup);
        this.addPart(rifleGroup, this.geo.box, secondaryChannel, 0, 0, 0.04, 0.044, 0.068, 0.26, shadowMeshes);
        this.addPart(rifleGroup, this.geo.cyl8, secondaryChannel, 0, 0.014, 0.22, 0.022, 0.16, 0.022, shadowMeshes, Math.PI * 0.5);
        this.addPart(rifleGroup, this.geo.box, primaryChannel, 0, -0.055, 0.05, 0.032, 0.085, 0.048, null, 0.22);
        muzzleFlashMesh = new THREE.Mesh(this.geo.cone6, this.trooperMuzzleFlashMat);
        muzzleFlashMesh.rotation.x = Math.PI * 0.5;
        muzzleFlashMesh.position.set(0, 0.014, 0.34);
        muzzleFlashMesh.scale.set(0.09, 0.16, 0.09);
        muzzleFlashMesh.visible = false;
        rifleGroup.add(muzzleFlashMesh);

        // Legs (Cloth thighs + armored combat greave/boots)
        leftLegGroup.position.set(0.072, -0.01, 0);
        this.addPart(leftLegGroup, this.geo.cyl8, primaryChannel, 0, -0.068, 0, 0.085, 0.135, 0.085, shadowMeshes);
        leftShinGroup.position.set(0, -0.13, 0);
        this.addPart(leftShinGroup, this.geo.cyl8, primaryChannel, 0, -0.062, 0, 0.072, 0.125, 0.072, shadowMeshes);
        this.addPart(leftShinGroup, this.geo.box, secondaryChannel, 0, -0.118, 0.02, 0.078, 0.042, 0.12, shadowMeshes);

        rightLegGroup.position.set(-0.072, -0.01, 0);
        this.addPart(rightLegGroup, this.geo.cyl8, primaryChannel, 0, -0.068, 0, 0.085, 0.135, 0.085, shadowMeshes);
        rightShinGroup.position.set(0, -0.13, 0);
        this.addPart(rightShinGroup, this.geo.cyl8, secondaryChannel, 0, -0.062, 0.005, 0.078, 0.125, 0.08, shadowMeshes);
        this.addPart(rightShinGroup, this.geo.box, secondaryChannel, 0, -0.118, 0.02, 0.08, 0.042, 0.12, shadowMeshes);
        break;
      }

      case 'imp': {
        // Total height 0.748m (scale 0.84 * 0.89), Head in [0.546..0.748]
        hipRestY = 0.275;
        corpseRestY = 0.085;
        pelvisGroup.position.set(0, hipRestY, 0);

        // Sinewy gaunt pelvis
        this.addPart(pelvisGroup, this.geo.dodeca, primaryChannel, 0, 0.005, 0, 0.18, 0.085, 0.13, shadowMeshes);

        // Muscular ash-flesh torso + dorsal spines
        torsoGroup.position.set(0, 0.03, 0);
        this.addPart(torsoGroup, this.geo.cyl8, primaryChannel, 0, 0.075, 0, 0.165, 0.12, 0.125, shadowMeshes);
        this.addPart(torsoGroup, this.geo.dodeca, primaryChannel, 0, 0.18, 0.015, 0.255, 0.165, 0.165, shadowMeshes);
        // Searing infernal sternum scar
        this.addPart(torsoGroup, this.geo.box, goreChannel, 0, 0.165, 0.08, 0.045, 0.095, 0.02, null);

        // 4 Jagged dorsal spines along hunched spine
        for (let sp = 0; sp < 4; sp++) {
          const sy = 0.08 + sp * 0.052;
          const sz = -0.068 - Math.sin((sp / 3) * Math.PI) * 0.025;
          const spine = this.addPart(
            torsoGroup,
            this.geo.cone5,
            secondaryChannel,
            0,
            sy,
            sz,
            0.034,
            0.095 + (sp === 2 ? 0.025 : 0),
            0.04,
            null,
            -0.92
          );
          if (sp === 0 || sp === 3) secondaryDetails.push(spine);
        }

        // Horned Cranium & Volcanic Eyes [Y_world = 0.55..0.748]
        headGroup.position.set(0, 0.255, 0.028);
        this.addPart(headGroup, this.geo.dodeca, primaryChannel, 0, 0.085, 0.01, 0.16, 0.165, 0.185, shadowMeshes);
        this.addPart(headGroup, this.geo.box, primaryChannel, 0, 0.038, 0.05, 0.105, 0.055, 0.11, shadowMeshes, 0.15);
        // Swept-back obsidian horns + shoulder spikes
        this.addPart(headGroup, this.geo.cone5, secondaryChannel, 0.062, 0.168, -0.03, 0.036, 0.12, 0.036, null, -0.62, 0, -0.32);
        this.addPart(headGroup, this.geo.cone5, secondaryChannel, -0.062, 0.168, -0.03, 0.036, 0.12, 0.036, null, -0.62, 0, 0.32);
        // Sunken volcanic eyes
        this.addPart(headGroup, this.geo.sphere8, emissiveChannel, 0.038, 0.095, 0.086, 0.03, 0.022, 0.025, null);
        this.addPart(headGroup, this.geo.sphere8, emissiveChannel, -0.038, 0.095, 0.086, 0.03, 0.022, 0.025, null);

        // Long Clawed Arms + Volcanic Palms that ignite during ATK_WINDUP!
        const buildImpArm = (armG: THREE.Group, foreG: THREE.Group, side: number): void => {
          armG.position.set(side * 0.15, 0.205, 0.015);
          const shoulderSpike = this.addPart(
            armG,
            this.geo.cone5,
            secondaryChannel,
            side * 0.03,
            0.045,
            -0.01,
            0.034,
            0.085,
            0.034,
            null,
            -0.2,
            0,
            -side * 0.55
          );
          secondaryDetails.push(shoulderSpike);
          this.addPart(armG, this.geo.cyl8, primaryChannel, side * 0.015, -0.07, 0.01, 0.062, 0.145, 0.062, shadowMeshes);
          foreG.position.set(side * 0.015, -0.14, 0.01);
          this.addPart(foreG, this.geo.cyl8, primaryChannel, 0, -0.07, 0.03, 0.054, 0.15, 0.054, shadowMeshes, 0.38);
          // Volcanic ember core nestled in palm
          this.addPart(foreG, this.geo.ico0, emissiveChannel, -side * 0.012, -0.145, 0.068, 0.058, 0.058, 0.058, null);
          // 3 Long curved dark claws
          for (let c = -1; c <= 1; c++) {
            this.addPart(
              foreG,
              this.geo.cone5,
              secondaryChannel,
              c * 0.018,
              -0.175,
              0.085,
              0.016,
              0.075,
              0.018,
              null,
              0.78
            );
          }
        };
        buildImpArm(leftArmGroup, leftForearmGroup, 1);
        buildImpArm(rightArmGroup, rightForearmGroup, -1);

        // Agile muscular legs & taloned feet
        const buildImpLeg = (legG: THREE.Group, shinG: THREE.Group, side: number): void => {
          legG.position.set(side * 0.074, -0.005, 0);
          this.addPart(legG, this.geo.cyl8, primaryChannel, 0, -0.07, -0.01, 0.078, 0.14, 0.082, shadowMeshes, -0.15);
          shinG.position.set(0, -0.135, -0.015);
          this.addPart(shinG, this.geo.cyl8, primaryChannel, 0, -0.065, 0.015, 0.06, 0.135, 0.064, shadowMeshes, 0.14);
          this.addPart(shinG, this.geo.cone5, secondaryChannel, 0, -0.128, 0.055, 0.058, 0.09, 0.04, null, Math.PI * 0.5);
        };
        buildImpLeg(leftLegGroup, leftShinGroup, 1);
        buildImpLeg(rightLegGroup, rightShinGroup, -1);
        break;
      }

      case 'demon': {
        // Massive Hunched Butcher Beast: height 0.679m (scale 0.86 * 0.79), Head in [0.482..0.679], wide armored shoulders
        hipRestY = 0.235;
        corpseRestY = 0.135;
        pelvisGroup.position.set(0, hipRestY, -0.04);

        this.addPart(pelvisGroup, this.geo.dodeca, primaryChannel, 0, 0.02, 0, 0.3, 0.15, 0.24, shadowMeshes);

        // Massive hunched barrel-chest & bone/chitin shoulder armor
        torsoGroup.position.set(0, 0.045, 0.02);
        this.addPart(torsoGroup, this.geo.ico1, primaryChannel, 0, 0.155, 0.055, 0.42, 0.27, 0.34, shadowMeshes, 0.36);
        // Raw exposed muscle fissures along flanks
        this.addPart(torsoGroup, this.geo.box, goreChannel, 0.15, 0.14, 0.08, 0.09, 0.05, 0.16, null, 0.3, 0.2, 0.4);
        this.addPart(torsoGroup, this.geo.box, goreChannel, -0.15, 0.14, 0.08, 0.09, 0.05, 0.16, null, 0.3, -0.2, -0.4);
        // Heavy dorsal chitin carapace ridge
        this.addPart(torsoGroup, this.geo.dodeca, secondaryChannel, 0, 0.245, -0.02, 0.28, 0.12, 0.28, shadowMeshes, 0.32);
        for (let r = 0; r < 3; r++) {
          const ridge = this.addPart(
            torsoGroup,
            this.geo.cone5,
            secondaryChannel,
            0,
            0.27 - r * 0.05,
            -0.02 - r * 0.08,
            0.06,
            0.1,
            0.07,
            null,
            -0.75
          );
          if (r === 2) secondaryDetails.push(ridge);
        }

        // Thrust-forward Brutal Skull & Articulated Fang Jaw [Y_world = 0.485..0.675]
        headGroup.position.set(0, 0.255, 0.195);
        this.addPart(headGroup, this.geo.bevelBox, primaryChannel, 0, 0.065, 0.03, 0.235, 0.145, 0.22, shadowMeshes);
        this.addPart(headGroup, this.geo.dodeca, secondaryChannel, 0, 0.125, 0.01, 0.245, 0.085, 0.2, shadowMeshes);
        // Forward-curving bull ram horns
        this.addPart(headGroup, this.geo.cone6, secondaryChannel, 0.13, 0.11, 0.04, 0.062, 0.18, 0.062, shadowMeshes, 1.05, 0, -0.42);
        this.addPart(headGroup, this.geo.cone6, secondaryChannel, -0.13, 0.11, 0.04, 0.062, 0.18, 0.062, shadowMeshes, 1.05, 0, 0.42);
        // Bloodshot abyssal eyes
        this.addPart(headGroup, this.geo.sphere8, emissiveChannel, 0.072, 0.082, 0.13, 0.032, 0.024, 0.024, null);
        this.addPart(headGroup, this.geo.sphere8, emissiveChannel, -0.072, 0.082, 0.13, 0.032, 0.024, 0.024, null);

        // Prominent Hinged Lower Jaw with Bone Fangs
        jawGroup = new THREE.Group();
        jawGroup.position.set(0, 0.005, 0.01);
        headGroup.add(jawGroup);
        this.addPart(jawGroup, this.geo.bevelBox, primaryChannel, 0, -0.028, 0.055, 0.21, 0.072, 0.19, shadowMeshes);
        this.addPart(jawGroup, this.geo.box, goreChannel, 0, 0.005, 0.055, 0.16, 0.024, 0.14, null);
        for (let f = -1; f <= 1; f += 2) {
          this.addPart(jawGroup, this.geo.cone5, secondaryChannel, f * 0.072, 0.032, 0.125, 0.028, 0.068, 0.028, null, 0.12);
          const innerFang = this.addPart(
            jawGroup,
            this.geo.cone5,
            secondaryChannel,
            f * 0.03,
            0.025,
            0.135,
            0.02,
            0.048,
            0.02,
            null,
            0.12
          );
          secondaryDetails.push(innerFang);
        }

        // Chitin-Armored Gorilla Shoulders & Bruiser Forearms
        const buildDemonArm = (armG: THREE.Group, foreG: THREE.Group, side: number): void => {
          armG.position.set(side * 0.235, 0.195, 0.075);
          // Massive bone/chitin pauldron
          this.addPart(armG, this.geo.dodeca, secondaryChannel, side * 0.035, 0.035, 0, 0.165, 0.155, 0.175, shadowMeshes);
          this.addPart(armG, this.geo.cone5, secondaryChannel, side * 0.09, 0.085, -0.01, 0.045, 0.11, 0.045, null, 0, 0, -side * 0.65);
          this.addPart(armG, this.geo.cyl8, primaryChannel, side * 0.02, -0.085, 0.015, 0.115, 0.17, 0.115, shadowMeshes);
          foreG.position.set(side * 0.02, -0.16, 0.02);
          this.addPart(foreG, this.geo.cyl8, primaryChannel, 0, -0.085, 0.035, 0.12, 0.18, 0.125, shadowMeshes, 0.35);
          this.addPart(foreG, this.geo.cone5, secondaryChannel, 0, -0.165, 0.085, 0.085, 0.1, 0.06, null, 0.75);
        };
        buildDemonArm(leftArmGroup, leftForearmGroup, 1);
        buildDemonArm(rightArmGroup, rightForearmGroup, -1);

        // Heavy Hind Charger Legs
        const buildDemonLeg = (legG: THREE.Group, shinG: THREE.Group, side: number): void => {
          legG.position.set(side * 0.135, 0.0, -0.01);
          this.addPart(legG, this.geo.dodeca, primaryChannel, 0, -0.06, -0.01, 0.135, 0.145, 0.15, shadowMeshes);
          shinG.position.set(0, -0.115, -0.01);
          this.addPart(shinG, this.geo.cyl8, primaryChannel, 0, -0.055, 0.015, 0.098, 0.115, 0.105, shadowMeshes, 0.16);
          this.addPart(shinG, this.geo.box, secondaryChannel, 0, -0.105, 0.04, 0.11, 0.045, 0.135, shadowMeshes);
        };
        buildDemonLeg(leftLegGroup, leftShinGroup, 1);
        buildDemonLeg(rightLegGroup, rightShinGroup, -1);
        break;
      }

      case 'spectre': {
        // Threshold Biomechanical Wraith (scale 0.90, floating):
        // Tendrils u in [0.12..0.34] -> Y in [0.11..0.31]
        // Suspended Fractured Ribcage & Skull u in [0.29..0.88] -> Y in [0.26..0.79]
        // Pulsating Crimson-Violet Core Weakpoint u in [0.50..0.75] -> Y center = 0.562!
        hipRestY = 0.54;
        corpseRestY = 0.14;
        pelvisGroup.position.set(0, hipRestY, 0);

        torsoGroup.position.set(0, 0, 0);

        // Translucent Dark Void Smoke Shroud (Outer & Inner Counter-Drifting Mantles)
        if (smokeChannel) {
          spectreSmokeOuter = this.addPart(
            torsoGroup,
            this.geo.ico1,
            smokeChannel,
            0,
            0.01,
            -0.02,
            0.62,
            0.56,
            0.56,
            null
          );
          spectreSmokeOuter.renderOrder = 3;
          spectreSmokeInner = this.addPart(
            torsoGroup,
            this.geo.dodeca,
            smokeChannel,
            0,
            0.02,
            0.01,
            0.46,
            0.44,
            0.44,
            null
          );
          spectreSmokeInner.renderOrder = 3;
        }

        // Biomechanical Dorsal Spine Column & Iron Restraint Collar
        this.addPart(torsoGroup, this.geo.cyl8, secondaryChannel, 0, -0.02, -0.135, 0.068, 0.42, 0.068, shadowMeshes, 0.16);
        this.addPart(torsoGroup, this.geo.torusHoop, secondaryChannel, 0, 0.02, 0.01, 0.34, 0.34, 0.34, null, Math.PI * 0.38, 0.22);

        // Pulsating Oppressive Crimson-Violet Heart Core at exact Headshot Bullseye (Y = 0.562 = 0.54 + 0.022)
        spectreCoreMesh = this.addPart(
          torsoGroup,
          this.geo.ico1,
          emissiveChannel,
          0,
          0.022,
          0.025,
          0.195,
          0.215,
          0.185,
          null
        );
        // Wet visceral arterial vessels wrapping the core
        this.addPart(torsoGroup, this.geo.torusRib, goreChannel, 0, 0.022, 0.03, 0.215, 0.215, 0.215, null, 0.5, 0.4);

        // Split Pried-Open Fractured Thoracic Ribcage Halves (articulated to flare open on ATK_WINDUP!)
        spectreRibLeft = new THREE.Group();
        spectreRibLeft.position.set(0.04, 0.01, -0.11);
        torsoGroup.add(spectreRibLeft);

        spectreRibRight = new THREE.Group();
        spectreRibRight.position.set(-0.04, 0.01, -0.11);
        torsoGroup.add(spectreRibRight);

        for (let r = 0; r < 4; r++) {
          const ry = 0.11 - r * 0.072;
          const rScale = 0.25 - Math.abs(r - 1.3) * 0.032;
          this.addPart(
            spectreRibLeft,
            this.geo.torusRib,
            primaryChannel,
            0.05,
            ry,
            0.1,
            rScale,
            rScale * 0.85,
            0.18,
            shadowMeshes,
            Math.PI * 0.5,
            0,
            -0.55
          );
          this.addPart(
            spectreRibRight,
            this.geo.torusRib,
            primaryChannel,
            -0.05,
            ry,
            0.1,
            rScale,
            rScale * 0.85,
            0.18,
            shadowMeshes,
            Math.PI * 0.5,
            Math.PI,
            0.55
          );
        }

        // Suspended Fractured Skull Crown above the Ribcage [Y_world = 0.64..0.79]
        headGroup.position.set(0, 0.165, 0.02);
        this.addPart(headGroup, this.geo.dodeca, primaryChannel, 0, 0.045, 0, 0.19, 0.15, 0.2, shadowMeshes);
        // Split skull fissure glowing dimly from within + biomechanical iron brow clamp
        this.addPart(headGroup, this.geo.box, emissiveChannel, 0, 0.035, 0.088, 0.026, 0.095, 0.03, null, 0, 0, 0.14);
        this.addPart(headGroup, this.geo.box, secondaryChannel, 0, 0.068, 0.055, 0.205, 0.035, 0.12, shadowMeshes);

        // 6 Animated Biomechanical Tendrils / Zarcillos dangling in Y_world = [0.11..0.35]
        const tendrilOffsets: readonly [number, number][] = [
          [0.09, 0.05],
          [-0.09, 0.05],
          [0.14, -0.04],
          [-0.14, -0.04],
          [0.05, -0.11],
          [-0.05, -0.11]
        ];
        for (let t = 0; t < tendrilOffsets.length; t++) {
          const rootT = new THREE.Group();
          rootT.position.set(tendrilOffsets[t][0], -0.175, tendrilOffsets[t][1]);
          torsoGroup.add(rootT);

          const matCh = t % 2 === 0 ? secondaryChannel : goreChannel;
          this.addPart(rootT, this.geo.cyl6, matCh, 0, -0.065, 0, 0.032, 0.13, 0.032, null);

          const tipGroup = new THREE.Group();
          tipGroup.position.set(0, -0.125, 0);
          rootT.add(tipGroup);
          this.addPart(tipGroup, this.geo.cone5, matCh, 0, -0.065, 0, 0.024, 0.135, 0.024, null, Math.PI);

          spectreTendrils.push(rootT);
          if (t >= 4) {
            secondaryDetails.push(rootT);
          }
        }
        break;
      }

      case 'hellknight': {
        // Towering Demon Gladiator: height 0.960m (scale 1.00 * 0.96), Head in [0.710..0.960]
        hipRestY = 0.355;
        corpseRestY = 0.125;
        pelvisGroup.position.set(0, hipRestY, 0);

        // Biomechanical war-girdle & armored faulds
        this.addPart(pelvisGroup, this.geo.bevelBox, secondaryChannel, 0, 0.015, 0, 0.29, 0.1, 0.2, shadowMeshes);
        this.addPart(pelvisGroup, this.geo.cone5, goreChannel, 0, -0.03, 0.105, 0.09, 0.11, 0.03, null, Math.PI);

        // Broad Scarred Muscular Torso [Y_world = 0.36..0.72]
        torsoGroup.position.set(0, 0.045, 0);
        this.addPart(torsoGroup, this.geo.cyl8, primaryChannel, 0, 0.11, 0, 0.26, 0.18, 0.19, shadowMeshes);
        this.addPart(torsoGroup, this.geo.dodeca, primaryChannel, 0, 0.24, 0.01, 0.39, 0.22, 0.25, shadowMeshes);
        // Raised diagonal battle scars & dark chitin pectoral plates
        this.addPart(torsoGroup, this.geo.box, goreChannel, 0.04, 0.22, 0.122, 0.18, 0.018, 0.02, null, 0, 0, 0.48);
        this.addPart(torsoGroup, this.geo.box, goreChannel, -0.05, 0.15, 0.108, 0.14, 0.016, 0.02, null, 0, 0, -0.36);
        this.addPart(torsoGroup, this.geo.bevelBox, secondaryChannel, 0.095, 0.26, 0.06, 0.14, 0.09, 0.14, shadowMeshes, 0, 0, -0.18);
        this.addPart(torsoGroup, this.geo.bevelBox, secondaryChannel, -0.095, 0.26, 0.06, 0.14, 0.09, 0.14, shadowMeshes, 0, 0, 0.18);

        // Horned Gladiator Skull [Y_world = 0.71..0.96]
        headGroup.position.set(0, 0.335, 0.02);
        this.addPart(headGroup, this.geo.cyl8, primaryChannel, 0, 0.025, 0, 0.11, 0.06, 0.11, shadowMeshes);
        this.addPart(headGroup, this.geo.dodeca, primaryChannel, 0, 0.12, 0.015, 0.205, 0.19, 0.225, shadowMeshes);
        this.addPart(headGroup, this.geo.bevelBox, secondaryChannel, 0, 0.155, 0.055, 0.195, 0.05, 0.15, shadowMeshes, 0.15);
        // Sweeping dark horns reaching Y_world = 0.96
        this.addPart(headGroup, this.geo.cone6, secondaryChannel, 0.105, 0.195, -0.01, 0.052, 0.19, 0.052, shadowMeshes, -0.32, 0, -0.45);
        this.addPart(headGroup, this.geo.cone6, secondaryChannel, -0.105, 0.195, -0.01, 0.052, 0.19, 0.052, shadowMeshes, -0.32, 0, 0.45);
        // Recessed smoldering eyes
        this.addPart(headGroup, this.geo.sphere8, emissiveChannel, 0.048, 0.128, 0.11, 0.032, 0.022, 0.024, null);
        this.addPart(headGroup, this.geo.sphere8, emissiveChannel, -0.048, 0.128, 0.11, 0.032, 0.022, 0.024, null);

        // Massive Arms with Burning Infernal Veins along Forearms
        const buildKnightArm = (armG: THREE.Group, foreG: THREE.Group, side: number): void => {
          armG.position.set(side * 0.225, 0.285, 0.01);
          this.addPart(armG, this.geo.dodeca, secondaryChannel, side * 0.025, 0.02, 0, 0.135, 0.125, 0.14, shadowMeshes);
          this.addPart(armG, this.geo.cyl8, primaryChannel, side * 0.02, -0.095, 0, 0.105, 0.19, 0.105, shadowMeshes);

          foreG.position.set(side * 0.02, -0.185, 0.01);
          this.addPart(foreG, this.geo.cyl8, primaryChannel, 0, -0.09, 0.03, 0.1, 0.2, 0.105, shadowMeshes, 0.28);
          // Glowing burning infernal vascular veins inlaid along forearm & fist!
          this.addPart(foreG, this.geo.box, emissiveChannel, side * 0.042, -0.085, 0.045, 0.022, 0.165, 0.028, null, 0.28, 0, 0.14);
          const innerVein = this.addPart(
            foreG,
            this.geo.box,
            emissiveChannel,
            0,
            -0.1,
            0.075,
            0.024,
            0.145,
            0.022,
            null,
            0.28
          );
          secondaryDetails.push(innerVein);
          this.addPart(foreG, this.geo.ico0, emissiveChannel, 0, -0.185, 0.062, 0.072, 0.065, 0.072, null);
          this.addPart(foreG, this.geo.cone5, secondaryChannel, 0, -0.215, 0.085, 0.068, 0.085, 0.045, null, 0.65);
        };
        buildKnightArm(leftArmGroup, leftForearmGroup, 1);
        buildKnightArm(rightArmGroup, rightForearmGroup, -1);

        // Heavy Armored Hooved Legs
        const buildKnightLeg = (legG: THREE.Group, shinG: THREE.Group, side: number): void => {
          legG.position.set(side * 0.1, -0.01, 0);
          this.addPart(legG, this.geo.cyl8, primaryChannel, 0, -0.095, 0, 0.115, 0.19, 0.12, shadowMeshes);
          shinG.position.set(0, -0.185, 0);
          this.addPart(shinG, this.geo.cyl8, secondaryChannel, 0, -0.085, 0.01, 0.098, 0.175, 0.105, shadowMeshes);
          this.addPart(shinG, this.geo.bevelBox, secondaryChannel, 0, -0.158, 0.03, 0.105, 0.05, 0.145, shadowMeshes);
        };
        buildKnightLeg(leftLegGroup, leftShinGroup, 1);
        buildKnightLeg(rightLegGroup, rightShinGroup, -1);
        break;
      }

      case 'overlord': {
        // Colossal OVERLORD MALAKOR (scale 1.68 -> height 1.65m, Head in [1.21..1.65]):
        // Asymmetric horns, exposed black metallic ribs over pulsating crimson furnace core,
        // armored pauldrons, 3 incandescent abyssal eyes in shadow & Great Serrated Hell-Blade!
        hipRestY = 0.605;
        corpseRestY = 0.21;
        pelvisGroup.position.set(0, hipRestY, 0);

        // Colossal biomechanical pelvis & hydraulic spine girdle
        this.addPart(pelvisGroup, this.geo.bevelBox, secondaryChannel, 0, 0.02, 0, 0.5, 0.17, 0.34, shadowMeshes);
        this.addPart(pelvisGroup, this.geo.cone5, secondaryChannel, 0, -0.08, 0.17, 0.16, 0.2, 0.06, shadowMeshes, Math.PI);

        // Massive Torso [Y_world = 0.61..1.23] with Open Furnace Cavity & Black Metallic Ribs
        torsoGroup.position.set(0, 0.075, 0);
        // Back & flank biomechanical chassis
        this.addPart(torsoGroup, this.geo.bevelBox, primaryChannel, 0, 0.28, -0.045, 0.62, 0.52, 0.34, shadowMeshes);
        this.addPart(torsoGroup, this.geo.cyl8, secondaryChannel, 0.24, 0.26, 0.03, 0.16, 0.48, 0.24, shadowMeshes);
        this.addPart(torsoGroup, this.geo.cyl8, secondaryChannel, -0.24, 0.26, 0.03, 0.16, 0.48, 0.24, shadowMeshes);

        // Pulsating Crimson Furnace Core + Wet Arterial Tissue inside Open Chest
        this.addPart(torsoGroup, this.geo.dodeca, goreChannel, 0, 0.27, 0.075, 0.34, 0.38, 0.18, null);
        spectreCoreMesh = this.addPart(
          torsoGroup,
          this.geo.ico1,
          emissiveChannel,
          0,
          0.28,
          0.115,
          0.25,
          0.3,
          0.17,
          null
        );

        // 4 Pairs of Exposed Black Metallic Ribs arching across the Crimson Core
        for (let r = 0; r < 4; r++) {
          const ry = 0.41 - r * 0.085;
          const rw = 0.28 - r * 0.02;
          this.addPart(
            torsoGroup,
            this.geo.torusRib,
            secondaryChannel,
            0.09,
            ry,
            0.08,
            rw,
            0.16,
            0.16,
            shadowMeshes,
            Math.PI * 0.5,
            0,
            -0.45
          );
          this.addPart(
            torsoGroup,
            this.geo.torusRib,
            secondaryChannel,
            -0.09,
            ry,
            0.08,
            rw,
            0.16,
            0.16,
            shadowMeshes,
            Math.PI * 0.5,
            Math.PI,
            0.45
          );
        }

        // Dorsal Steam/Exhaust Furnace Pipes on Upper Back
        for (let side = -1; side <= 1; side += 2) {
          const pipe = this.addPart(
            torsoGroup,
            this.geo.cyl8,
            secondaryChannel,
            side * 0.19,
            0.52,
            -0.19,
            0.085,
            0.28,
            0.085,
            shadowMeshes,
            -0.38,
            0,
            -side * 0.18
          );
          secondaryDetails.push(pipe);
        }

        // Recessed Biomechanical Crown, Asymmetric Horns & 3 Blazing Abyssal Eyes [Y_world = 1.22..1.65]
        headGroup.position.set(0, 0.555, 0.035);
        this.addPart(headGroup, this.geo.cyl8, secondaryChannel, 0, 0.04, 0, 0.2, 0.1, 0.2, shadowMeshes);
        // Hooded dark skull casting deep shadow over face
        this.addPart(headGroup, this.geo.dodeca, primaryChannel, 0, 0.18, 0.01, 0.32, 0.27, 0.34, shadowMeshes);
        this.addPart(headGroup, this.geo.bevelBox, secondaryChannel, 0, 0.255, 0.075, 0.35, 0.09, 0.26, shadowMeshes, 0.18);
        this.addPart(headGroup, this.geo.bevelBox, secondaryChannel, 0, 0.085, 0.075, 0.24, 0.085, 0.22, shadowMeshes);

        // 3 Incandescent Abyssal Eyes recessed under the armored brow hood
        this.addPart(headGroup, this.geo.sphere8, emissiveChannel, 0.078, 0.185, 0.158, 0.052, 0.03, 0.035, null, 0, 0, -0.18);
        this.addPart(headGroup, this.geo.sphere8, emissiveChannel, -0.078, 0.185, 0.158, 0.052, 0.03, 0.035, null, 0, 0, 0.18);
        this.addPart(headGroup, this.geo.box, emissiveChannel, 0, 0.228, 0.165, 0.026, 0.068, 0.03, null);

        // ASYMMETRIC HORNS:
        // Left (+X): Colossal intact sweeping obsidian/iron sovereign horn reaching Y_world = 1.65!
        this.addPart(headGroup, this.geo.cyl8, secondaryChannel, 0.165, 0.28, 0.0, 0.095, 0.18, 0.095, shadowMeshes, 0.15, 0, -0.68);
        this.addPart(headGroup, this.geo.cone6, secondaryChannel, 0.255, 0.41, 0.04, 0.082, 0.28, 0.082, shadowMeshes, 0.32, 0, -0.22);
        // Right (-X): Brutal thicker battle-shattered horn with iron clamp band & glowing fracture!
        this.addPart(headGroup, this.geo.cyl8, secondaryChannel, -0.175, 0.27, 0.01, 0.11, 0.19, 0.11, shadowMeshes, 0.22, 0, 0.78);
        this.addPart(headGroup, this.geo.dodeca, goreChannel, -0.255, 0.33, 0.03, 0.09, 0.055, 0.09, null);

        // Massive Tiered Armored Pauldrons & Arms
        const buildOverlordArm = (armG: THREE.Group, foreG: THREE.Group, side: number): void => {
          armG.position.set(side * 0.385, 0.465, 0.01);
          // Tiered fortress pauldron + iron spike
          this.addPart(armG, this.geo.bevelBox, secondaryChannel, side * 0.055, 0.045, 0, 0.24, 0.2, 0.26, shadowMeshes, 0, 0, -side * 0.22);
          this.addPart(armG, this.geo.cone5, secondaryChannel, side * 0.13, 0.17, -0.01, 0.065, 0.17, 0.065, shadowMeshes, 0, 0, -side * 0.48);
          this.addPart(armG, this.geo.cyl8, primaryChannel, side * 0.03, -0.15, 0, 0.165, 0.3, 0.165, shadowMeshes);

          foreG.position.set(side * 0.035, -0.29, 0.02);
          this.addPart(foreG, this.geo.bevelBox, secondaryChannel, 0, -0.14, 0.04, 0.165, 0.31, 0.175, shadowMeshes, 0.25);
          this.addPart(foreG, this.geo.box, emissiveChannel, side * 0.078, -0.14, 0.05, 0.024, 0.22, 0.035, null, 0.25);
        };
        buildOverlordArm(leftArmGroup, leftForearmGroup, 1);
        buildOverlordArm(rightArmGroup, rightForearmGroup, -1);

        // Left Hand: Brutal Biomechanical Claw Gauntlet
        for (let c = -1; c <= 1; c++) {
          this.addPart(
            leftForearmGroup,
            this.geo.cone5,
            secondaryChannel,
            c * 0.042,
            -0.31,
            0.105,
            0.034,
            0.13,
            0.038,
            null,
            0.65
          );
        }

        // Right Hand: GREAT SERRATED HELL-BLADE (Cuchilla Infernal Serrada — 1.05m long!)
        const bladeChannel = this.createSlotChannel('hell_blade');
        const bladeGroup = new THREE.Group();
        bladeGroup.position.set(-0.01, -0.28, 0.11);
        rightForearmGroup.add(bladeGroup);

        // Heavy crossguard & hilt
        this.addPart(bladeGroup, this.geo.box, secondaryChannel, 0, 0, -0.06, 0.065, 0.065, 0.24, shadowMeshes);
        this.addPart(bladeGroup, this.geo.bevelBox, secondaryChannel, 0, 0, 0.06, 0.09, 0.22, 0.065, shadowMeshes);
        // Main broad blackened-steel cleaver blade extending forward (+Z)
        this.addPart(bladeGroup, this.geo.box, bladeChannel, 0, 0.01, 0.46, 0.034, 0.155, 0.76, shadowMeshes);
        this.addPart(bladeGroup, this.geo.cone5, bladeChannel, 0, 0.015, 0.94, 0.155, 0.24, 0.036, shadowMeshes, Math.PI * 0.5, 0, Math.PI * 0.5);
        // Incandescent crimson fuller vein dripping energy down the blade
        this.addPart(bladeGroup, this.geo.box, emissiveChannel, 0, 0.012, 0.48, 0.042, 0.032, 0.72, null);
        // 5 Cruel serrated teeth along the lower cutting edge
        for (let t = 0; t < 5; t++) {
          const tooth = this.addPart(
            bladeGroup,
            this.geo.cone5,
            bladeChannel,
            0,
            -0.095,
            0.19 + t * 0.145,
            0.032,
            0.095,
            0.075,
            null,
            -2.45
          );
          if (t % 2 === 1) secondaryDetails.push(tooth);
        }

        // Colossal Hydraulic Biomech Legs & Armored Greaves
        const buildOverlordLeg = (legG: THREE.Group, shinG: THREE.Group, side: number): void => {
          legG.position.set(side * 0.175, -0.02, 0);
          this.addPart(legG, this.geo.cyl8, primaryChannel, 0, -0.15, 0, 0.195, 0.31, 0.205, shadowMeshes);
          this.addPart(legG, this.geo.box, secondaryChannel, side * 0.08, -0.14, 0.02, 0.06, 0.25, 0.14, shadowMeshes);
          shinG.position.set(0, -0.295, 0);
          this.addPart(shinG, this.geo.bevelBox, secondaryChannel, 0, -0.145, 0.015, 0.18, 0.29, 0.2, shadowMeshes);
          this.addPart(shinG, this.geo.bevelBox, secondaryChannel, 0, -0.27, 0.05, 0.2, 0.08, 0.27, shadowMeshes);
        };
        buildOverlordLeg(leftLegGroup, leftShinGroup, 1);
        buildOverlordLeg(rightLegGroup, rightShinGroup, -1);
        break;
      }
    }

    // Persistent 3D Floor Gore Container (Expanding Wet Blood Pool + 3D Gib Remains on Overkill)
    const goreGroup = new THREE.Group();
    root.add(goreGroup);

    const poolBaseRadius =
      archetype === 'overlord' ? 1.48 : archetype === 'hellknight' ? 0.98 : 0.84;
    const bloodPoolMesh = this.addPart(
      goreGroup,
      this.geo.disc10,
      goreChannel,
      0,
      0.005,
      0,
      poolBaseRadius,
      1,
      poolBaseRadius * 0.92,
      null
    );
    bloodPoolMesh.visible = false;

    const gibRemainsGroup = new THREE.Group();
    gibRemainsGroup.visible = false;
    goreGroup.add(gibRemainsGroup);

    // 3D Visceral Gib Chunks (shattered rib/bone, wet dark organs, torn armor/horn fragment)
    const organCh = this.createSlotChannel('wet_organ');
    const boneCh = this.createSlotChannel('chitin_bone');
    this.addPart(gibRemainsGroup, this.geo.dodeca, organCh, -0.06, 0.055, 0.03, 0.19, 0.11, 0.16, null, 0.2, 0.5);
    this.addPart(gibRemainsGroup, this.geo.ico0, organCh, 0.12, 0.042, -0.08, 0.14, 0.085, 0.13, null, 0.6, -0.3);
    this.addPart(gibRemainsGroup, this.geo.torusRib, boneCh, 0.02, 0.068, 0.02, 0.18, 0.15, 0.14, null, 1.18, 0.4, 0.5);
    this.addPart(gibRemainsGroup, this.geo.cyl6, boneCh, -0.16, 0.032, -0.09, 0.042, 0.21, 0.042, null, 1.48, 0.3, 0.72);
    const gibScrap = this.addPart(
      gibRemainsGroup,
      this.geo.dodeca,
      secondaryChannel,
      0.15,
      0.048,
      0.13,
      0.13,
      0.09,
      0.12,
      null,
      0.4,
      1.1
    );
    secondaryDetails.push(gibScrap);

    this.container.add(root);

    return {
      archetype,
      root,
      proceduralRoot,
      pelvisGroup,
      torsoGroup,
      headGroup,
      jawGroup,
      leftArmGroup,
      leftForearmGroup,
      rightArmGroup,
      rightForearmGroup,
      leftLegGroup,
      leftShinGroup,
      rightLegGroup,
      rightShinGroup,
      muzzleFlashMesh,
      spectreSmokeOuter,
      spectreSmokeInner,
      spectreRibLeft,
      spectreRibRight,
      spectreCoreMesh,
      spectreTendrils,
      goreGroup,
      bloodPoolMesh,
      gibRemainsGroup,
      secondaryDetails,
      shadowMeshes,
      primaryChannel,
      secondaryChannel,
      goreChannel,
      emissiveChannel,
      smokeChannel,
      hipRestY,
      corpseRestY,
      boundEnemyId: -1,
      smoothYaw: 0,
      corpseSettled: false,
      lastTintR: -1,
      lastTintG: -1,
      lastTintB: -1,
      lastPain: -1,
      lastEmissiveMult: -1,
      lastCastShadow: false,
      glbInstance: null,
      checkedGlbVersion: -1
    };
  }

  private acquireEnemySlot(archetype: EnemyArchetype): PooledEnemyRigSlot {
    const pool = this.enemyPools[archetype];
    const idx = this.activeEnemyCounts[archetype]++;
    if (idx < pool.length) {
      return pool[idx];
    }
    const created = this.createEnemyRigSlot(archetype);
    const showSecondary = !this.isLowDetailMode();
    for (let d = 0; d < created.secondaryDetails.length; d++) {
      created.secondaryDetails[d].visible = showSecondary;
    }
    pool.push(created);
    return created;
  }

  // ===========================================================================
  // 3D FALLEN MARINES, CORPORAL MATEO'S REMAINS & HORROR GORE PROPS
  // ===========================================================================

  private getPropPoolKey(kind: HorrorPropKind, isMateo: boolean): string {
    return isMateo && kind === 'marine_gear' ? 'mateo_aftermath' : kind;
  }

  private createPropSlot(kind: HorrorPropKind, isMateo: boolean): PooledPropSlot {
    const root = new THREE.Group();
    const proceduralRoot = new THREE.Group();
    root.add(proceduralRoot);

    const shadowMeshes: THREE.Mesh[] = [];
    const secondaryDetails: THREE.Object3D[] = [];
    const litChannels: SlotMaterialChannel[] = [];
    let visorChannel: SlotMaterialChannel | null = null;

    const bloodCh = this.createSlotChannel('wet_blood');
    litChannels.push(bloodCh);

    if (kind === 'blood_pool') {
      const r = isMateo ? 1.32 : 0.92;
      this.addPart(proceduralRoot, this.geo.disc10, bloodCh, 0, 0.004, 0, r, 1, r * 0.88, null);
      const lobe = this.addPart(
        proceduralRoot,
        this.geo.disc10,
        bloodCh,
        0.18,
        0.005,
        -0.12,
        r * 0.56,
        1,
        r * 0.48,
        null
      );
      secondaryDetails.push(lobe);
    } else if (kind === 'gib_pile') {
      const organCh = this.createSlotChannel('wet_organ');
      const boneCh = this.createSlotChannel('chitin_bone');
      const armorCh = this.createSlotChannel('uac_armor');
      litChannels.push(organCh, boneCh, armorCh);

      this.addPart(proceduralRoot, this.geo.disc10, bloodCh, 0, 0.004, 0, 0.72, 1, 0.66, null);
      this.addPart(proceduralRoot, this.geo.dodeca, organCh, -0.05, 0.055, 0.02, 0.2, 0.11, 0.17, shadowMeshes, 0.3, 0.6);
      this.addPart(proceduralRoot, this.geo.ico0, organCh, 0.11, 0.042, -0.07, 0.14, 0.085, 0.13, null);
      this.addPart(proceduralRoot, this.geo.torusRib, boneCh, 0.02, 0.068, 0.03, 0.17, 0.14, 0.14, null, 1.25, 0.4, 0.6);
      this.addPart(proceduralRoot, this.geo.cyl6, boneCh, -0.14, 0.03, -0.08, 0.038, 0.22, 0.038, null, 1.48, 0.2, 0.8);
      if (isMateo) {
        // Severed UAC Marine boot & shin greave from Corporal Mateo Reyes
        this.addPart(proceduralRoot, this.geo.cyl8, armorCh, 0.16, 0.048, 0.1, 0.08, 0.16, 0.08, shadowMeshes, 1.42, 0.5, 0.4);
        this.addPart(proceduralRoot, this.geo.box, armorCh, 0.24, 0.04, 0.14, 0.082, 0.05, 0.125, null, 0.2, 0.6);
      }
    } else if (kind === 'marine_gear' && isMateo) {
      // CORPORAL MATEO REYES'S SEVERED UPPER REMAINS (Level 4 Boss Cinematic Aftermath!)
      const clothCh = this.createSlotChannel('tactical_cloth');
      const armorCh = this.createSlotChannel('uac_armor');
      const organCh = this.createSlotChannel('wet_organ');
      visorChannel = this.createSlotChannel('emissive_visor_cyan');
      litChannels.push(clothCh, armorCh, organCh);

      // Arterial blood pool beneath Mateo's severed torso
      this.addPart(proceduralRoot, this.geo.disc10, bloodCh, 0.04, 0.005, 0.02, 0.96, 1, 0.84, null);

      // Diagonally sliced UAC armored upper torso & limp arms
      const torsoG = new THREE.Group();
      torsoG.position.set(0, 0.085, 0);
      torsoG.rotation.set(Math.PI * 0.48, 0.18, 0.12);
      proceduralRoot.add(torsoG);
      this.addPart(torsoG, this.geo.bevelBox, armorCh, 0, 0.04, 0, 0.26, 0.18, 0.165, shadowMeshes);
      this.addPart(torsoG, this.geo.dodeca, organCh, 0, -0.065, 0, 0.22, 0.09, 0.14, null);
      this.addPart(torsoG, this.geo.cyl8, clothCh, 0.17, 0.02, 0.02, 0.068, 0.21, 0.068, shadowMeshes, 0.3, 0, -0.85);
      this.addPart(torsoG, this.geo.cyl8, armorCh, -0.18, 0.04, -0.01, 0.068, 0.22, 0.068, shadowMeshes, -0.2, 0, 0.65);

      // Mateo's battle-damaged UAC combat helmet rolled beside him with dying cyan HUD visor spark
      const helmG = new THREE.Group();
      helmG.position.set(-0.28, 0.082, 0.16);
      helmG.rotation.set(0.38, 0.72, -0.52);
      proceduralRoot.add(helmG);
      this.addPart(helmG, this.geo.ico1, armorCh, 0, 0, 0, 0.185, 0.17, 0.205, shadowMeshes);
      this.addPart(helmG, this.geo.box, bloodCh, 0.02, 0.01, 0.088, 0.12, 0.048, 0.03, null);
      this.addPart(helmG, this.geo.box, visorChannel, -0.025, 0.008, 0.096, 0.065, 0.026, 0.022, null);

      // Mateo's dropped blood-streaked UAC assault rifle
      const rifleG = new THREE.Group();
      rifleG.position.set(0.28, 0.028, -0.14);
      rifleG.rotation.set(0, 0.64, Math.PI * 0.48);
      proceduralRoot.add(rifleG);
      this.addPart(rifleG, this.geo.box, armorCh, 0, 0, 0, 0.042, 0.068, 0.28, shadowMeshes);
      this.addPart(rifleG, this.geo.cyl8, armorCh, 0, 0.014, 0.21, 0.022, 0.16, 0.022, null, Math.PI * 0.5);
    } else if (kind === 'marine_gear') {
      // Standard Scattered UAC Marine Gear (cracked helmet on side, dropped rifle, pauldron & blood stain)
      const armorCh = this.createSlotChannel('uac_armor');
      const oliveCh = this.createSlotChannel('ammo_olive');
      litChannels.push(armorCh, oliveCh);

      this.addPart(proceduralRoot, this.geo.disc10, bloodCh, -0.04, 0.004, 0.02, 0.64, 1, 0.52, null);
      this.addPart(proceduralRoot, this.geo.ico1, armorCh, -0.14, 0.078, 0.06, 0.175, 0.16, 0.195, shadowMeshes, 0.35, 0.5, -0.6);
      this.addPart(proceduralRoot, this.geo.box, bloodCh, -0.11, 0.08, 0.14, 0.1, 0.045, 0.03, null);
      this.addPart(proceduralRoot, this.geo.box, armorCh, 0.14, 0.026, -0.05, 0.042, 0.066, 0.27, shadowMeshes, 0, -0.45, Math.PI * 0.48);
      this.addPart(proceduralRoot, this.geo.cyl8, armorCh, 0.05, 0.026, -0.22, 0.02, 0.15, 0.02, null, Math.PI * 0.5, 0, 0.45);
      const pouch = this.addPart(
        proceduralRoot,
        this.geo.bevelBox,
        oliveCh,
        0.04,
        0.042,
        0.16,
        0.12,
        0.08,
        0.09,
        null,
        0.1,
        0.8
      );
      secondaryDetails.push(pouch);
    } else {
      // 3D FALLEN UAC MARINE COMRADE (`marine_slumped` & `marine_flicker`)
      const clothCh = this.createSlotChannel('tactical_cloth');
      const armorCh = this.createSlotChannel('uac_armor');
      const organCh = this.createSlotChannel('wet_organ');
      litChannels.push(clothCh, armorCh, organCh);

      const hasFlicker = kind === 'marine_flicker';
      if (hasFlicker) {
        visorChannel = this.createSlotChannel('emissive_visor_cyan');
      }

      // Wet arterial blood pool beneath the fallen Marine
      this.addPart(proceduralRoot, this.geo.disc10, bloodCh, 0.02, 0.004, -0.02, 0.96, 1, 0.82, null);

      // Sprawled 3D Marine Torso & Pelvis
      const bodyG = new THREE.Group();
      bodyG.position.set(0, 0.082, -0.02);
      bodyG.rotation.set(-Math.PI * 0.47, 0, hasFlicker ? 0.14 : -0.22);
      proceduralRoot.add(bodyG);

      this.addPart(bodyG, this.geo.bevelBox, armorCh, 0, 0.12, 0.01, 0.255, 0.185, 0.165, shadowMeshes);
      this.addPart(bodyG, this.geo.box, clothCh, 0, -0.03, 0, 0.22, 0.12, 0.14, shadowMeshes);
      // Visceral chest wound
      this.addPart(bodyG, this.geo.dodeca, organCh, 0.03, 0.11, 0.085, 0.12, 0.095, 0.055, null);

      // Splayed 3D Arms
      this.addPart(bodyG, this.geo.cyl8, clothCh, 0.19, 0.11, -0.01, 0.068, 0.22, 0.068, shadowMeshes, 0.1, 0, -0.95);
      this.addPart(bodyG, this.geo.cyl8, armorCh, -0.18, 0.09, 0.02, 0.068, 0.23, 0.068, shadowMeshes, 0.25, 0, 0.72);

      // Splayed 3D Legs & Armored Boots
      this.addPart(bodyG, this.geo.cyl8, clothCh, 0.085, -0.19, -0.01, 0.08, 0.24, 0.08, shadowMeshes, 0.08, 0, -0.18);
      this.addPart(bodyG, this.geo.box, armorCh, 0.11, -0.32, 0.02, 0.08, 0.048, 0.125, shadowMeshes);
      this.addPart(bodyG, this.geo.cyl8, armorCh, -0.09, -0.18, 0.01, 0.08, 0.23, 0.08, shadowMeshes, -0.12, 0, 0.26);
      this.addPart(bodyG, this.geo.box, armorCh, -0.13, -0.3, 0.03, 0.08, 0.048, 0.125, shadowMeshes);

      if (hasFlicker) {
        // Helmet still on tilted head with sparking cracked cyan HUD visor
        this.addPart(bodyG, this.geo.ico1, armorCh, 0.01, 0.28, 0.01, 0.18, 0.17, 0.2, shadowMeshes, -0.2, 0.35);
        this.addPart(bodyG, this.geo.box, visorChannel!, 0.03, 0.285, 0.096, 0.105, 0.038, 0.025, null, -0.2, 0.35);
        this.addPart(bodyG, this.geo.box, bloodCh, -0.02, 0.275, 0.094, 0.07, 0.04, 0.026, null);
      } else {
        // Exposed slumped head + bloodied helmet knocked to the floor beside the corpse!
        this.addPart(bodyG, this.geo.sphere8, clothCh, -0.02, 0.265, -0.01, 0.145, 0.15, 0.155, shadowMeshes);
        const looseHelm = this.addPart(
          proceduralRoot,
          this.geo.ico1,
          armorCh,
          0.29,
          0.078,
          -0.18,
          0.175,
          0.16,
          0.195,
          shadowMeshes,
          0.4,
          -0.6,
          0.55
        );
        secondaryDetails.push(looseHelm);
      }
    }

    this.container.add(root);

    return {
      kind,
      isMateo,
      root,
      proceduralRoot,
      secondaryDetails,
      shadowMeshes,
      litChannels,
      visorChannel,
      lastTintR: -1,
      lastTintG: -1,
      lastTintB: -1,
      lastVisorEmit: -1,
      lastCastShadow: false,
      glbInstance: null,
      checkedGlbVersion: -1
    };
  }

  private acquirePropSlot(kind: HorrorPropKind, isMateo: boolean): PooledPropSlot {
    const key = this.getPropPoolKey(kind, isMateo);
    let pool = this.propPools.get(key);
    if (!pool) {
      pool = [];
      this.propPools.set(key, pool);
    }
    const used = this.activePropCounts.get(key) ?? 0;
    this.activePropCounts.set(key, used + 1);

    if (used < pool.length) {
      return pool[used];
    }

    const created = this.createPropSlot(kind, isMateo);
    const showSecondary = !this.isLowDetailMode();
    for (let d = 0; d < created.secondaryDetails.length; d++) {
      created.secondaryDetails[d].visible = showSecondary;
    }
    pool.push(created);
    return created;
  }

  // ===========================================================================
  // 3D INDUSTRIAL EXPLOSIVE BARRELS (INTACT, DETONATING SWELL & CHARRED SCRAP)
  // ===========================================================================

  private createBarrelSlot(): PooledBarrelSlot {
    const root = new THREE.Group();
    const intactGroup = new THREE.Group();
    const drumBodyGroup = new THREE.Group();
    intactGroup.add(drumBodyGroup);

    const wreckageGroup = new THREE.Group();
    wreckageGroup.visible = false;
    root.add(intactGroup, wreckageGroup);

    const shadowMeshes: THREE.Mesh[] = [];
    const secondaryDetails: THREE.Object3D[] = [];

    const drumChannel = this.createSlotChannel('barrel_drum');
    const charredChannel = this.createSlotChannel('barrel_charred');
    const fissureGlowChannel = this.createSlotChannel('emissive_volcanic');
    // Start intact barrel fissure glow completely dormant (0.0) until damaged / detonating!
    fissureGlowChannel.pbr.emissiveIntensity = 0;
    if (fissureGlowChannel.basic instanceof THREE.MeshLambertMaterial) {
      fissureGlowChannel.basic.emissiveIntensity = 0;
    }

    // 1. Intact 3D Industrial Steel Drum (height 0.75m, diameter 0.55m -> matches hitscan [0..0.76], radius 0.31)
    this.addPart(drumBodyGroup, this.geo.cyl12, drumChannel, 0, 0.372, 0, 0.54, 0.735, 0.54, shadowMeshes);
    // Top & bottom rolled steel chimes + 2 mid reinforcement hoops
    const hoopHeights = [0.032, 0.245, 0.505, 0.722];
    for (let h = 0; h < hoopHeights.length; h++) {
      this.addPart(
        drumBodyGroup,
        this.geo.torusHoop,
        charredChannel,
        0,
        hoopHeights[h],
        0,
        0.555,
        0.555,
        0.65,
        null,
        Math.PI * 0.5
      );
    }
    // Recessed drum lid & industrial bung cap + volatile pressure seam
    this.addPart(drumBodyGroup, this.geo.cyl8, charredChannel, 0.11, 0.746, 0.06, 0.085, 0.028, 0.085, null);
    this.addPart(drumBodyGroup, this.geo.cyl12, fissureGlowChannel, 0, 0.375, 0, 0.548, 0.045, 0.548, null);
    this.addPart(drumBodyGroup, this.geo.disc10, fissureGlowChannel, -0.04, 0.743, -0.02, 0.26, 1, 0.26, null);

    // 2. Destroyed Charred Scrap Wreckage on the Floor (`status === 'destroyed'`)
    this.addPart(wreckageGroup, this.geo.disc10, charredChannel, 0, 0.004, 0, 0.88, 1, 0.84, null);
    // Ruptured bottom drum stump
    this.addPart(wreckageGroup, this.geo.cyl12, charredChannel, 0, 0.055, 0, 0.54, 0.11, 0.54, null);
    // 5 Jagged outward-peeled blackened steel shrapnel petals
    for (let p = 0; p < 5; p++) {
      const ang = (p / 5) * Math.PI * 2 + 0.3;
      const px = Math.cos(ang) * 0.27;
      const pz = Math.sin(ang) * 0.27;
      const petal = this.addPart(
        wreckageGroup,
        this.geo.cone5,
        charredChannel,
        px,
        0.105,
        pz,
        0.16,
        0.24,
        0.032,
        null,
        0.85,
        -ang + Math.PI * 0.5
      );
      if (p >= 3) secondaryDetails.push(petal);
    }
    // Twisted reinforcement hoop thrown slightly aside + glowing cooling ember core
    const twistedHoop = this.addPart(
      wreckageGroup,
      this.geo.torusHoop,
      charredChannel,
      0.14,
      0.038,
      -0.09,
      0.52,
      0.46,
      0.6,
      null,
      Math.PI * 0.43,
      0.28
    );
    secondaryDetails.push(twistedHoop);
    this.addPart(wreckageGroup, this.geo.disc10, fissureGlowChannel, 0, 0.014, 0, 0.32, 1, 0.32, null);

    this.container.add(root);

    return {
      root,
      intactGroup,
      drumBodyGroup,
      wreckageGroup,
      secondaryDetails,
      shadowMeshes,
      drumChannel,
      charredChannel,
      fissureGlowChannel,
      lastTintR: -1,
      lastTintG: -1,
      lastTintB: -1,
      lastGlow: -1,
      lastHitFlash: -1,
      lastCastShadow: false,
      destroyedAge: 0,
      boundBarrelId: -1,
      glbIntact: null,
      glbDestroyed: null,
      checkedGlbVersion: -1
    };
  }

  private acquireBarrelSlot(): PooledBarrelSlot {
    const idx = this.activeBarrelCount++;
    if (idx < this.barrelPool.length) {
      return this.barrelPool[idx];
    }
    const created = this.createBarrelSlot();
    const showSecondary = !this.isLowDetailMode();
    for (let d = 0; d < created.secondaryDetails.length; d++) {
      created.secondaryDetails[d].visible = showSecondary;
    }
    this.barrelPool.push(created);
    return created;
  }

  // ===========================================================================
  // 3D RECOGNIZABLE PICKUPS (MEDKITS, AMMO, ARMOR, KEYCARDS & WEAPONS)
  // ===========================================================================

  private createPickupSlot(kind: PickupKind): PooledPickupSlot {
    const root = new THREE.Group();
    const spinGroup = new THREE.Group();
    const proceduralRoot = new THREE.Group();
    root.add(spinGroup);
    spinGroup.add(proceduralRoot);

    const shadowMeshes: THREE.Mesh[] = [];
    const secondaryDetails: THREE.Object3D[] = [];
    const litChannels: SlotMaterialChannel[] = [];
    let emissiveChannel: SlotMaterialChannel | null = null;

    switch (kind) {
      case 'medkit_small':
      case 'medkit_large': {
        const isLarge = kind === 'medkit_large';
        const polyCh = this.createSlotChannel('medkit_polymer');
        const trimCh = this.createSlotChannel('biomech_iron');
        emissiveChannel = this.createSlotChannel('emissive_med_red');
        litChannels.push(polyCh, trimCh);

        const w = isLarge ? 0.36 : 0.25;
        const h = isLarge ? 0.14 : 0.1;
        const d = isLarge ? 0.26 : 0.19;

        this.addPart(proceduralRoot, this.geo.bevelBox, polyCh, 0, h * 0.5, 0, w, h, d, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.box, trimCh, 0, h * 0.5, 0, w * 1.03, h * 0.26, d * 1.03, null);
        // Luminous raised medical cross on top & front
        const cw = w * 0.42;
        const ct = w * 0.13;
        this.addPart(proceduralRoot, this.geo.box, emissiveChannel, 0, h + 0.006, 0, cw, 0.014, ct, null);
        this.addPart(proceduralRoot, this.geo.box, emissiveChannel, 0, h + 0.006, 0, ct, 0.014, cw, null);
        if (isLarge) {
          this.addPart(proceduralRoot, this.geo.box, trimCh, 0, h * 0.5, d * 0.54, w * 0.42, 0.028, 0.04, null);
        }
        break;
      }

      case 'ammo_bullets': {
        const oliveCh = this.createSlotChannel('ammo_olive');
        const trimCh = this.createSlotChannel('biomech_iron');
        const brassCh = this.createSlotChannel('brass_metal');
        litChannels.push(oliveCh, trimCh, brassCh);

        this.addPart(proceduralRoot, this.geo.bevelBox, oliveCh, 0, 0.105, 0, 0.27, 0.2, 0.15, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.box, trimCh, 0, 0.205, 0, 0.285, 0.032, 0.165, null);
        this.addPart(proceduralRoot, this.geo.box, trimCh, 0, 0.24, 0, 0.12, 0.035, 0.03, null);
        // Visible brass cartridges racked along side band
        for (let b = -2; b <= 2; b++) {
          this.addPart(proceduralRoot, this.geo.cyl6, brassCh, b * 0.038, 0.12, 0.08, 0.022, 0.085, 0.022, null);
        }
        break;
      }

      case 'ammo_shells': {
        const trayCh = this.createSlotChannel('biomech_iron');
        const hullCh = this.createSlotChannel('ammo_red_shell');
        const brassCh = this.createSlotChannel('brass_metal');
        litChannels.push(trayCh, hullCh, brassCh);

        this.addPart(proceduralRoot, this.geo.bevelBox, trayCh, 0, 0.06, 0, 0.26, 0.11, 0.18, shadowMeshes);
        for (let sx = -1.5; sx <= 1.5; sx += 1) {
          for (let sz = -0.5; sz <= 0.5; sz += 1) {
            this.addPart(proceduralRoot, this.geo.cyl8, hullCh, sx * 0.052, 0.125, sz * 0.058, 0.036, 0.075, 0.036, null);
            this.addPart(proceduralRoot, this.geo.cyl8, brassCh, sx * 0.052, 0.168, sz * 0.058, 0.038, 0.022, 0.038, null);
          }
        }
        break;
      }

      case 'ammo_cells': {
        const frameCh = this.createSlotChannel('biomech_iron');
        emissiveChannel = this.createSlotChannel('emissive_plasma_cyan');
        litChannels.push(frameCh);

        this.addPart(proceduralRoot, this.geo.bevelBox, frameCh, 0, 0.035, 0, 0.24, 0.055, 0.17, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.bevelBox, frameCh, 0, 0.215, 0, 0.24, 0.045, 0.17, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.cyl12, emissiveChannel, -0.058, 0.125, 0, 0.082, 0.14, 0.082, null);
        this.addPart(proceduralRoot, this.geo.cyl12, emissiveChannel, 0.058, 0.125, 0, 0.082, 0.14, 0.082, null);
        break;
      }

      case 'armor_light':
      case 'armor_heavy': {
        const isHeavy = kind === 'armor_heavy';
        const armorCh = this.createSlotChannel(isHeavy ? 'uac_armor_heavy' : 'uac_armor');
        const trimCh = this.createSlotChannel('biomech_iron');
        emissiveChannel = this.createSlotChannel(isHeavy ? 'emissive_plasma_cyan' : 'emissive_bfg_green');
        litChannels.push(armorCh, trimCh);

        // Sculpted upright tactical combat cuirass + shoulder pauldrons
        this.addPart(proceduralRoot, this.geo.bevelBox, armorCh, 0, 0.18, 0, 0.31, 0.26, 0.19, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.box, trimCh, 0, 0.07, 0, 0.27, 0.07, 0.17, null);
        this.addPart(proceduralRoot, this.geo.dodeca, armorCh, 0.185, 0.275, 0, 0.14, 0.12, 0.17, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.dodeca, armorCh, -0.185, 0.275, 0, 0.14, 0.12, 0.17, shadowMeshes);
        this.addPart(
          proceduralRoot,
          this.geo.box,
          emissiveChannel,
          0,
          0.21,
          0.102,
          isHeavy ? 0.11 : 0.07,
          0.035,
          0.018,
          null
        );
        break;
      }

      case 'key_blue':
      case 'key_yellow':
      case 'key_red': {
        const frameCh = this.createSlotChannel('biomech_iron');
        const brassCh = this.createSlotChannel('brass_metal');
        const emitKey: PbrTemplateKind =
          kind === 'key_blue'
            ? 'emissive_key_blue'
            : kind === 'key_yellow'
              ? 'emissive_key_yellow'
              : 'emissive_key_red';
        emissiveChannel = this.createSlotChannel(emitKey);
        litChannels.push(frameCh, brassCh);

        const cardG = new THREE.Group();
        cardG.position.set(0, 0.14, 0);
        cardG.rotation.set(-0.28, 0, 0.22);
        proceduralRoot.add(cardG);

        this.addPart(cardG, this.geo.bevelBox, frameCh, 0, 0, 0, 0.165, 0.23, 0.026, shadowMeshes);
        this.addPart(cardG, this.geo.box, emissiveChannel, 0, 0.065, 0, 0.145, 0.062, 0.032, null);
        this.addPart(cardG, this.geo.box, emissiveChannel, 0, -0.065, 0, 0.125, 0.022, 0.032, null);
        this.addPart(cardG, this.geo.box, brassCh, -0.035, -0.01, 0, 0.045, 0.04, 0.031, null);
        break;
      }

      case 'weapon_chainsaw': {
        const bodyCh = this.createSlotChannel('barrel_drum');
        const bladeCh = this.createSlotChannel('hell_blade');
        const trimCh = this.createSlotChannel('biomech_iron');
        litChannels.push(bodyCh, bladeCh, trimCh);

        this.addPart(proceduralRoot, this.geo.bevelBox, bodyCh, -0.14, 0.12, 0, 0.25, 0.16, 0.16, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.torusHoop, trimCh, -0.1, 0.18, 0, 0.19, 0.19, 0.3, null, 0, Math.PI * 0.5);
        this.addPart(proceduralRoot, this.geo.box, bladeCh, 0.16, 0.11, 0, 0.42, 0.085, 0.024, shadowMeshes);
        break;
      }

      case 'weapon_shotgun': {
        const steelCh = this.createSlotChannel('biomech_iron');
        const gripCh = this.createSlotChannel('tactical_cloth');
        litChannels.push(steelCh, gripCh);

        this.addPart(proceduralRoot, this.geo.box, gripCh, -0.24, 0.1, 0, 0.2, 0.07, 0.045, shadowMeshes, 0, 0, 0.22);
        this.addPart(proceduralRoot, this.geo.bevelBox, steelCh, -0.04, 0.13, 0, 0.22, 0.075, 0.052, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.cyl8, steelCh, 0.2, 0.148, 0, 0.028, 0.36, 0.028, shadowMeshes, 0, 0, Math.PI * 0.5);
        this.addPart(proceduralRoot, this.geo.cyl8, gripCh, 0.15, 0.112, 0, 0.048, 0.18, 0.048, null, 0, 0, Math.PI * 0.5);
        break;
      }

      case 'weapon_chaingun': {
        const steelCh = this.createSlotChannel('biomech_iron');
        const oliveCh = this.createSlotChannel('ammo_olive');
        const brassCh = this.createSlotChannel('brass_metal');
        litChannels.push(steelCh, oliveCh, brassCh);

        this.addPart(proceduralRoot, this.geo.bevelBox, steelCh, -0.15, 0.14, 0, 0.24, 0.15, 0.15, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.cyl8, oliveCh, -0.15, 0.08, 0.09, 0.12, 0.11, 0.12, null);
        this.addPart(proceduralRoot, this.geo.box, brassCh, -0.15, 0.14, 0.08, 0.05, 0.08, 0.05, null);
        this.addPart(proceduralRoot, this.geo.cyl12, steelCh, 0.14, 0.14, 0, 0.12, 0.36, 0.12, shadowMeshes, 0, 0, Math.PI * 0.5);
        this.addPart(proceduralRoot, this.geo.cyl12, steelCh, 0.24, 0.14, 0, 0.135, 0.04, 0.135, null, 0, 0, Math.PI * 0.5);
        break;
      }

      case 'weapon_plasma': {
        const frameCh = this.createSlotChannel('uac_armor_heavy');
        const darkCh = this.createSlotChannel('biomech_iron');
        emissiveChannel = this.createSlotChannel('emissive_plasma_cyan');
        litChannels.push(frameCh, darkCh);

        this.addPart(proceduralRoot, this.geo.bevelBox, frameCh, -0.12, 0.14, 0, 0.3, 0.13, 0.09, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.cyl8, emissiveChannel, -0.02, 0.145, 0, 0.068, 0.15, 0.068, null, 0, 0, Math.PI * 0.5);
        this.addPart(proceduralRoot, this.geo.box, darkCh, 0.18, 0.175, 0, 0.3, 0.036, 0.068, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.box, darkCh, 0.18, 0.11, 0, 0.28, 0.036, 0.068, shadowMeshes);
        break;
      }

      case 'weapon_bfg': {
        const hullCh = this.createSlotChannel('uac_armor');
        const ironCh = this.createSlotChannel('biomech_iron');
        emissiveChannel = this.createSlotChannel('emissive_bfg_green');
        litChannels.push(hullCh, ironCh);

        this.addPart(proceduralRoot, this.geo.bevelBox, hullCh, -0.06, 0.17, 0, 0.44, 0.21, 0.2, shadowMeshes);
        this.addPart(proceduralRoot, this.geo.sphere8, emissiveChannel, 0.02, 0.175, 0, 0.15, 0.15, 0.215, null);
        this.addPart(proceduralRoot, this.geo.cyl12, ironCh, 0.24, 0.17, 0, 0.15, 0.2, 0.15, shadowMeshes, 0, 0, Math.PI * 0.5);
        break;
      }
    }

    this.container.add(root);

    return {
      kind,
      root,
      spinGroup,
      proceduralRoot,
      secondaryDetails,
      shadowMeshes,
      litChannels,
      emissiveChannel,
      lastTintR: -1,
      lastTintG: -1,
      lastTintB: -1,
      lastPulse: -1,
      lastCastShadow: false,
      glbInstance: null,
      checkedGlbVersion: -1
    };
  }

  private acquirePickupSlot(kind: PickupKind): PooledPickupSlot {
    let pool = this.pickupPools.get(kind);
    if (!pool) {
      pool = [];
      this.pickupPools.set(kind, pool);
    }
    const used = this.activePickupCounts.get(kind) ?? 0;
    this.activePickupCounts.set(kind, used + 1);

    if (used < pool.length) {
      return pool[used];
    }

    const created = this.createPickupSlot(kind);
    const showSecondary = !this.isLowDetailMode();
    for (let d = 0; d < created.secondaryDetails.length; d++) {
      created.secondaryDetails[d].visible = showSecondary;
    }
    pool.push(created);
    return created;
  }

  // ===========================================================================
  // MAIN 60 FPS FRAME UPDATE & ARTICULATION ENGINE
  // ===========================================================================

  hideAll(): void {
    const archetypes: EnemyArchetype[] = [
      'trooper',
      'imp',
      'demon',
      'spectre',
      'hellknight',
      'overlord'
    ];
    for (let a = 0; a < archetypes.length; a++) {
      const arch = archetypes[a];
      const pool = this.enemyPools[arch];
      const prev = this.activeEnemyCounts[arch];
      for (let i = 0; i < prev; i++) pool[i].root.visible = false;
      this.activeEnemyCounts[arch] = 0;
    }
    for (let i = 0; i < this.activeBarrelCount; i++) {
      this.barrelPool[i].root.visible = false;
    }
    this.activeBarrelCount = 0;

    for (const [key, pool] of this.propPools.entries()) {
      const prev = this.activePropCounts.get(key) ?? 0;
      for (let i = 0; i < prev; i++) pool[i].root.visible = false;
      this.activePropCounts.set(key, 0);
    }
    for (const [kind, pool] of this.pickupPools.entries()) {
      const prev = this.activePickupCounts.get(kind) ?? 0;
      for (let i = 0; i < prev; i++) pool[i].root.visible = false;
      this.activePickupCounts.set(kind, 0);
    }
  }

  update(
    map: LevelMap,
    player: PlayerState,
    elapsedSeconds: number,
    dt: number,
    ambientLightBias: number,
    source: EntityRender3DSource,
    lightSampler: EntityWorldLightSampler
  ): void {
    this.prevEnemyCounts.trooper = this.activeEnemyCounts.trooper;
    this.prevEnemyCounts.imp = this.activeEnemyCounts.imp;
    this.prevEnemyCounts.demon = this.activeEnemyCounts.demon;
    this.prevEnemyCounts.spectre = this.activeEnemyCounts.spectre;
    this.prevEnemyCounts.hellknight = this.activeEnemyCounts.hellknight;
    this.prevEnemyCounts.overlord = this.activeEnemyCounts.overlord;
    this.activeEnemyCounts.trooper = 0;
    this.activeEnemyCounts.imp = 0;
    this.activeEnemyCounts.demon = 0;
    this.activeEnemyCounts.spectre = 0;
    this.activeEnemyCounts.hellknight = 0;
    this.activeEnemyCounts.overlord = 0;

    const prevBarrelCount = this.activeBarrelCount;
    this.activeBarrelCount = 0;

    const glbVer = this.glbRegistry.getVersion();
    const shadowsEnabled = this.flashlightShadows !== 'off';
    const lowDetail = this.isLowDetailMode();
    const maxEntityShadowDistSq = lowDetail ? 72 : this.isMobile ? 169 : 256;

    // 1. Update 3D Articulated Enemies & Overlord Malakor (respects `source.showEnemies` during Boss Cinematic!)
    if (source.showEnemies) {
      const enemies = source.enemies;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        const dx = e.x - player.x;
        const dz = e.y - player.y;
        const distSq = dx * dx + dz * dz;
        const cullDistSq = e.isBoss ? 2025 : 1156; // 45m for Boss, 34m for standard enemies
        if (distSq > cullDistSq) continue;

        const slot = this.acquireEnemySlot(e.archetype);
        this.updateSingleEnemy(
          slot,
          e,
          source.bossHudInfo,
          map,
          distSq,
          elapsedSeconds,
          dt,
          ambientLightBias,
          shadowsEnabled,
          maxEntityShadowDistSq,
          glbVer,
          lightSampler
        );
      }
    }

    // Hide any enemy slots from the previous frame no longer active
    const archetypes: EnemyArchetype[] = [
      'trooper',
      'imp',
      'demon',
      'spectre',
      'hellknight',
      'overlord'
    ];
    for (let a = 0; a < archetypes.length; a++) {
      const arch = archetypes[a];
      const pool = this.enemyPools[arch];
      for (let i = this.activeEnemyCounts[arch]; i < this.prevEnemyCounts[arch]; i++) {
        pool[i].root.visible = false;
      }
    }

    // 2. Update 3D Fallen Marines, Mateo's Remains & Gore Props
    this.updateProps3D(
      map,
      player,
      elapsedSeconds,
      ambientLightBias,
      source.props,
      shadowsEnabled && !lowDetail,
      glbVer,
      lightSampler
    );

    // 3. Update 3D Industrial Explosive Barrels & Charred Floor Wreckage
    this.updateBarrels3D(
      map,
      player,
      elapsedSeconds,
      dt,
      ambientLightBias,
      source.barrels,
      shadowsEnabled && !lowDetail,
      maxEntityShadowDistSq,
      glbVer,
      lightSampler
    );
    for (let i = this.activeBarrelCount; i < prevBarrelCount; i++) {
      this.barrelPool[i].root.visible = false;
    }

    // 4. Update 3D Levitating & Rotating Pickups
    this.updatePickups3D(
      map,
      player,
      elapsedSeconds,
      ambientLightBias,
      source.pickups,
      shadowsEnabled && !lowDetail,
      glbVer,
      lightSampler
    );
  }

  private syncShadowList(
    meshes: readonly THREE.Mesh[],
    prevFlag: boolean,
    nextFlag: boolean
  ): boolean {
    if (prevFlag === nextFlag) return prevFlag;
    for (let i = 0; i < meshes.length; i++) {
      meshes[i].castShadow = nextFlag;
    }
    return nextFlag;
  }

  private updateSingleEnemy(
    slot: PooledEnemyRigSlot,
    e: EnemyEntity,
    bossHud: BossHudInfo,
    map: LevelMap,
    distSq: number,
    elapsedSeconds: number,
    dt: number,
    ambientLightBias: number,
    shadowsEnabled: boolean,
    maxShadowDistSq: number,
    glbVer: number,
    lightSampler: EntityWorldLightSampler
  ): void {
    slot.root.visible = true;

    const isDead = e.aiState === 'DEAD';
    const isGibbed = Boolean(isDead && e.gibbed && !e.isBoss && e.stateTimer >= 0.07);

    // Living enemies anchor strictly to `e.zOffset` so vertical [zOffset..zOffset+scale] matches hitscan headshots 100%;
    // Dead corpses/gibs sample visual rocky floor lift so bodies and blood puddles sit flush above terrain bumps.
    let baseY = e.zOffset;
    let goreOffsetY = e.floorZ - baseY;
    if (isDead) {
      const terrainLift = Math.max(-0.02, lightSampler.sampleVisualFloorOffset(map, e.x, e.y));
      if (!ENEMY_SPECS[e.archetype].floating || e.zOffset <= e.floorZ + 0.05) {
        baseY = e.floorZ + terrainLift;
        goreOffsetY = 0;
      } else {
        goreOffsetY = e.floorZ + terrainLift - baseY;
      }
    }

    slot.root.position.set(e.x, baseY, e.y);
    slot.goreGroup.position.set(0, goreOffsetY, 0);

    // Smooth yaw orientation toward `e.angle` (local +Z aligns with `(cos(angle), sin(angle))`)
    const targetYaw = Math.PI * 0.5 - e.angle;
    if (slot.boundEnemyId !== e.id) {
      slot.boundEnemyId = e.id;
      slot.smoothYaw = targetYaw;
      slot.corpseSettled = false;
    } else if (!isDead || e.stateTimer < 0.35) {
      const turnRate = e.aiState === 'ATTACK' ? 22 : 14;
      const alpha = dt > 0 ? 1 - Math.exp(-dt * turnRate) : 1;
      slot.smoothYaw += shortestAngleDelta(slot.smoothYaw, targetYaw) * alpha;
    }
    slot.root.rotation.set(0, slot.smoothYaw, 0);

    // Dynamic flashlight shadow casting (disabled on settled corpses and in Low preset at distance)
    const castShadows = shadowsEnabled && !isDead && distSq <= maxShadowDistSq;
    slot.lastCastShadow = this.syncShadowList(slot.shadowMeshes, slot.lastCastShadow, castShadows);

    // Optional external `.glb` hot-swap check
    if (slot.checkedGlbVersion !== glbVer) {
      slot.checkedGlbVersion = glbVer;
      if (!slot.glbInstance && this.glbRegistry.isReady(e.archetype)) {
        slot.glbInstance = this.glbRegistry.tryCreateInstance(e.archetype, castShadows);
        if (slot.glbInstance) {
          slot.root.add(slot.glbInstance.root);
        }
      }
    }

    // Sector lighting, FLICKER & EMERGENCY_RED tint + visceral pain flash + localized emissive intensity
    const cx = (e.x | 0) & (map.width - 1);
    const cy = (e.y | 0) & (map.height - 1);
    const cIdx = (cy << map.widthShift) + cx;
    lightSampler.sampleSectorTint(map, cx, cy, cIdx, ambientLightBias, this.tintScratch);
    const sr = this.tintScratch.r;
    const sg = this.tintScratch.g;
    const sb = this.tintScratch.b;

    const painWeight = !isDead && e.painFlashTimer > 0 ? clamp01(e.painFlashTimer / 0.11) : 0;
    const emissiveMult = this.computeEnemyEmissiveMultiplier(e, bossHud, elapsedSeconds);

    if (
      Math.abs(sr - slot.lastTintR) > 0.012 ||
      Math.abs(sg - slot.lastTintG) > 0.012 ||
      Math.abs(sb - slot.lastTintB) > 0.012 ||
      Math.abs(painWeight - slot.lastPain) > 0.02 ||
      Math.abs(emissiveMult - slot.lastEmissiveMult) > 0.02
    ) {
      slot.lastTintR = sr;
      slot.lastTintG = sg;
      slot.lastTintB = sb;
      slot.lastPain = painWeight;
      slot.lastEmissiveMult = emissiveMult;

      const isWhitePain = e.painTint === 'white';
      this.applyChannelLighting(slot.primaryChannel, sr, sg, sb, painWeight, isWhitePain, 1);
      this.applyChannelLighting(slot.secondaryChannel, sr, sg, sb, painWeight * 0.75, isWhitePain, 1);
      this.applyChannelLighting(slot.goreChannel, sr, sg, sb, painWeight * 0.4, false, 1);
      this.applyChannelLighting(slot.emissiveChannel, sr, sg, sb, 0, false, emissiveMult);
      if (slot.smokeChannel) {
        this.applyChannelLighting(slot.smokeChannel, sr, sg, sb, painWeight * 0.3, false, 1);
      }
    }

    // Persistent 3D Floor Blood Pool & 3D Gibbed Remains
    if (isDead) {
      slot.bloodPoolMesh.visible = true;
      const poolGrow = Math.min(1, 0.24 + e.stateTimer * 1.45);
      const gibBoost = isGibbed ? 1.24 : 1.0;
      const basePool =
        e.archetype === 'overlord' ? 1.52 : e.archetype === 'hellknight' ? 1.0 : 0.85;
      slot.bloodPoolMesh.scale.set(
        basePool * poolGrow * gibBoost,
        1,
        basePool * 0.9 * poolGrow * gibBoost
      );
      slot.gibRemainsGroup.visible = isGibbed;
    } else {
      slot.bloodPoolMesh.visible = false;
      slot.gibRemainsGroup.visible = false;
    }

    // External `.glb` AnimationMixer path (if enabled and loaded)
    if (slot.glbInstance) {
      slot.proceduralRoot.visible = false;
      slot.glbInstance.root.visible = !isGibbed;
      this.glbRegistry.applyShadowSetting(slot.glbInstance, castShadows);
      if (!isGibbed) {
        this.glbRegistry.updateEnemyInstanceAnimation(
          slot.glbInstance,
          e.id,
          e.aiState,
          dt,
          e.speedScale
        );
      }
      return;
    }

    if (isGibbed) {
      slot.proceduralRoot.visible = false;
      return;
    }
    slot.proceduralRoot.visible = true;

    if (isDead) {
      const settleLimit = e.isBoss ? 3.55 : 0.65;
      if (slot.corpseSettled && e.stateTimer > settleLimit) {
        return;
      }
      this.animateEnemyDeathPose(slot, e, elapsedSeconds);
      if (e.stateTimer > settleLimit) {
        slot.corpseSettled = true;
      }
      return;
    }

    slot.corpseSettled = false;
    this.animateLivingEnemyPose(slot, e, bossHud, elapsedSeconds);
  }

  private computeEnemyEmissiveMultiplier(
    e: EnemyEntity,
    bossHud: BossHudInfo,
    elapsedSeconds: number
  ): number {
    if (e.aiState === 'DEAD') {
      if (e.isBoss && e.stateTimer < 2.9) {
        return Math.max(0.1, 1.8 * Math.abs(Math.sin(e.stateTimer * 16)));
      }
      return 0.08;
    }

    const spec = ENEMY_SPECS[e.archetype];
    const pulse = 0.88 + 0.14 * Math.sin(elapsedSeconds * 4.2 + e.aiSeed);

    if (e.aiState === 'ATTACK') {
      const windupDur = Math.max(0.12, spec.windupSec * e.windupScale);
      if (!e.attackDidFire) {
        const w = clamp01(e.stateTimer / windupDur);
        const surge = e.isBoss ? 2.4 + bossHud.furyPulse * 1.4 : 2.15;
        return pulse + w * surge;
      }
      const f = clamp01((e.stateTimer - windupDur) / Math.max(0.12, spec.recoverSec));
      return pulse + (1 - f) * 1.65;
    }

    if (e.isBoss) {
      const phaseBoost = bossHud.phase === 3 ? 1.55 + bossHud.furyPulse * 1.3 : bossHud.phase === 2 ? 1.25 : 1.0;
      return pulse * phaseBoost;
    }

    return pulse;
  }

  private resetLimbRotations(slot: PooledEnemyRigSlot): void {
    slot.pelvisGroup.position.set(0, slot.hipRestY, 0);
    slot.pelvisGroup.rotation.set(0, 0, 0);
    slot.torsoGroup.rotation.set(0, 0, 0);
    slot.headGroup.rotation.set(0, 0, 0);
    slot.leftArmGroup.rotation.set(0, 0, 0);
    slot.leftForearmGroup.rotation.set(0, 0, 0);
    slot.rightArmGroup.rotation.set(0, 0, 0);
    slot.rightForearmGroup.rotation.set(0, 0, 0);
    slot.leftLegGroup.rotation.set(0, 0, 0);
    slot.leftShinGroup.rotation.set(0, 0, 0);
    slot.rightLegGroup.rotation.set(0, 0, 0);
    slot.rightShinGroup.rotation.set(0, 0, 0);
    if (slot.jawGroup) slot.jawGroup.rotation.set(0, 0, 0);
    if (slot.muzzleFlashMesh) slot.muzzleFlashMesh.visible = false;
  }

  private animateLivingEnemyPose(
    slot: PooledEnemyRigSlot,
    e: EnemyEntity,
    bossHud: BossHudInfo,
    t: number
  ): void {
    this.resetLimbRotations(slot);

    const spec = ENEMY_SPECS[e.archetype];
    const seed = e.aiSeed;
    const breath = Math.sin(t * 2.5 + seed);
    const isMoving = e.aiState === 'CHASE' || e.aiState === 'ALERT';
    const stride = e.walkCycle * Math.PI * 2;
    const sinS = isMoving ? Math.sin(stride) : 0;
    const cosS = isMoving ? Math.cos(stride) : 1;

    // Attack progress factors
    let windupT = 0;
    let strikeT = 0;
    let justFiredFlash = false;
    if (e.aiState === 'ATTACK') {
      const effWind = Math.max(0.12, spec.windupSec * e.windupScale);
      if (!e.attackDidFire) {
        windupT = smoothstep(0, 1, e.stateTimer / effWind);
      } else {
        const postSec = Math.max(0, e.stateTimer - effWind);
        strikeT = 1 - smoothstep(0, 1, postSec / Math.max(0.12, spec.recoverSec));
        justFiredFlash = postSec < 0.085;
      }
    }

    // Pain stagger factor
    const painT =
      e.aiState === 'PAIN'
        ? clamp01(e.stateTimer / Math.max(0.1, spec.painDuration))
        : e.painFlashTimer > 0
          ? clamp01(e.painFlashTimer / 0.11) * 0.45
          : 0;
    const painSide = (e.id & 1) === 0 ? 1 : -1;

    // Special floating horror choreography for `spectre`
    if (e.archetype === 'spectre') {
      if (slot.spectreSmokeOuter && slot.spectreSmokeInner && slot.smokeChannel) {
        slot.smokeChannel.pbr.opacity = 0.44;
        slot.smokeChannel.basic.opacity = 0.42;
        slot.spectreSmokeOuter.rotation.set(t * 0.55 + seed, t * 0.72, -t * 0.35);
        slot.spectreSmokeInner.rotation.set(-t * 0.8, -t * 0.62 + seed, t * 0.5);
        const sPulse = 1 + 0.06 * breath + windupT * 0.08;
        slot.spectreSmokeOuter.scale.set(0.62 * sPulse, 0.56 * sPulse, 0.56 * sPulse);
      }

      slot.pelvisGroup.position.y = slot.hipRestY + breath * 0.018;
      slot.torsoGroup.rotation.x =
        (isMoving ? 0.16 : 0.05 * breath) - windupT * 0.18 + strikeT * 0.24 - painT * 0.36;
      slot.torsoGroup.rotation.z = Math.sin(t * 1.8 + seed) * 0.07 + painT * painSide * 0.22;
      slot.headGroup.rotation.x = -0.06 * breath + windupT * 0.15 - painT * 0.28;
      slot.headGroup.rotation.y = Math.sin(t * 1.3 + seed) * 0.12;

      const ribOpen = 0.08 + 0.06 * breath + windupT * 0.42 + strikeT * 0.18;
      if (slot.spectreRibLeft) slot.spectreRibLeft.rotation.y = -ribOpen;
      if (slot.spectreRibRight) slot.spectreRibRight.rotation.y = ribOpen;
      if (slot.spectreCoreMesh) {
        const heartBeat = 1 + 0.11 * Math.sin(t * 7.4 + seed) + windupT * 0.22 + strikeT * 0.15;
        slot.spectreCoreMesh.scale.set(0.195 * heartBeat, 0.215 * heartBeat, 0.185 * heartBeat);
      }

      for (let k = 0; k < slot.spectreTendrils.length; k++) {
        const tr = slot.spectreTendrils[k];
        const waveA = Math.sin(t * 4.4 + k * 1.15 + seed);
        const waveB = Math.cos(t * 3.7 + k * 1.6 + seed);
        tr.rotation.x = 0.18 + waveA * 0.26 - windupT * 0.45 + strikeT * 0.68;
        tr.rotation.z = waveB * 0.22 + (k % 2 === 0 ? 0.14 : -0.14) * (1 + windupT * 0.8);
        const tip = tr.children[1];
        if (tip) {
          tip.rotation.x = Math.sin(t * 5.8 + k * 1.3) * 0.34 + strikeT * 0.4;
        }
      }
      return;
    }

    // Ground Biped & Quadruped-Charger Locomotion + Posture
    switch (e.archetype) {
      case 'trooper': {
        // Hunched spasmodic possessed marine with 3D assault rifle aimed forward
        const twitch = Math.sin(t * 17.3 + seed * 3.1) > 0.92 ? 0.13 : 0;
        const bob = isMoving ? Math.abs(cosS) * 0.026 : 0;
        slot.pelvisGroup.position.y = slot.hipRestY - 0.014 + bob - painT * 0.03;

        slot.torsoGroup.rotation.x = 0.18 + breath * 0.03 - windupT * 0.1 - strikeT * 0.14 - painT * 0.35;
        slot.torsoGroup.rotation.y = -sinS * 0.12 + windupT * 0.12 + painT * painSide * 0.25;
        slot.torsoGroup.rotation.z = (isMoving ? sinS * 0.06 : 0.04) + twitch * 0.4;

        slot.headGroup.rotation.x = -0.1 + breath * 0.04 - painT * 0.38;
        slot.headGroup.rotation.y =
          (e.aiState === 'IDLE' ? Math.sin(t * 1.35 + seed) * 0.26 : 0) + twitch * painSide;
        slot.headGroup.rotation.z = -0.09 + twitch;

        // Both arms cradle and aim the 3D rifle
        const aimLift = 0.56 + windupT * 0.28 - strikeT * 0.22 - painT * 0.35;
        slot.rightArmGroup.rotation.x = -aimLift + sinS * 0.08;
        slot.rightArmGroup.rotation.y = 0.14;
        slot.rightForearmGroup.rotation.x = -0.35 - windupT * 0.12 + strikeT * 0.18;

        slot.leftArmGroup.rotation.x = -aimLift - 0.12 + sinS * 0.08;
        slot.leftArmGroup.rotation.y = -0.44;
        slot.leftForearmGroup.rotation.x = -0.32;

        if (slot.muzzleFlashMesh) {
          slot.muzzleFlashMesh.visible = justFiredFlash;
          if (justFiredFlash) {
            slot.muzzleFlashMesh.rotation.y = t * 37;
          }
        }

        // Asymmetrical dragging possessed leg stride
        slot.leftLegGroup.rotation.x = sinS * 0.56;
        slot.leftShinGroup.rotation.x = isMoving ? Math.max(0, -cosS) * 0.68 : 0.08;
        slot.rightLegGroup.rotation.x = -sinS * 0.46;
        slot.rightShinGroup.rotation.x = isMoving ? Math.max(0, cosS) * 0.52 + 0.08 : 0.12;
        break;
      }

      case 'imp': {
        // Prowling ash-flesh stalker: claws wide, palms igniting & hurling molten fire
        const bob = isMoving ? Math.abs(cosS) * 0.034 : 0;
        slot.pelvisGroup.position.y = slot.hipRestY - 0.022 + bob - windupT * 0.025 - painT * 0.035;

        slot.torsoGroup.rotation.x = 0.24 + breath * 0.04 - windupT * 0.22 + strikeT * 0.38 - painT * 0.38;
        slot.torsoGroup.rotation.y = -sinS * 0.18 + painT * painSide * 0.28;

        slot.headGroup.rotation.x = -0.16 + windupT * 0.14 - strikeT * 0.18 - painT * 0.34;
        slot.headGroup.rotation.y = e.aiState === 'IDLE' ? Math.sin(t * 1.5 + seed) * 0.28 : sinS * 0.08;

        // Clawed arms: wide counter-swing in CHASE, drawn together charging volcanic fire in WINDUP, thrust forward on FIRE!
        slot.leftArmGroup.rotation.x = -0.28 - sinS * 0.48 - windupT * 0.85 - strikeT * 0.62 + painT * 0.35;
        slot.leftArmGroup.rotation.z = 0.24 + breath * 0.04 + windupT * 0.22 - strikeT * 0.32;
        slot.leftArmGroup.rotation.y = windupT * -0.36 + strikeT * -0.18;
        slot.leftForearmGroup.rotation.x = -0.45 - windupT * 0.55 + strikeT * 0.35;

        slot.rightArmGroup.rotation.x = -0.28 + sinS * 0.48 - windupT * 0.85 - strikeT * 0.62 + painT * 0.35;
        slot.rightArmGroup.rotation.z = -0.24 - breath * 0.04 - windupT * 0.22 + strikeT * 0.32;
        slot.rightArmGroup.rotation.y = windupT * 0.36 + strikeT * 0.18;
        slot.rightForearmGroup.rotation.x = -0.45 - windupT * 0.55 + strikeT * 0.35;

        slot.leftLegGroup.rotation.x = sinS * 0.68 - 0.1;
        slot.leftShinGroup.rotation.x = 0.18 + (isMoving ? Math.max(0, -cosS) * 0.78 : 0);
        slot.rightLegGroup.rotation.x = -sinS * 0.68 - 0.1;
        slot.rightShinGroup.rotation.x = 0.18 + (isMoving ? Math.max(0, cosS) * 0.78 : 0);
        break;
      }

      case 'demon': {
        // Heavy bounding charger with roaring hinged jaw & crushing maul lunge
        const boundWave = isMoving ? Math.sin(stride) : 0;
        const bob = isMoving ? Math.abs(cosS) * 0.045 : 0;
        slot.pelvisGroup.position.y = slot.hipRestY - 0.01 + bob + windupT * 0.03 - painT * 0.03;

        slot.torsoGroup.rotation.x =
          0.16 + boundWave * 0.12 + breath * 0.035 - windupT * 0.28 + strikeT * 0.42 - painT * 0.32;
        slot.torsoGroup.rotation.y = -sinS * 0.1 + painT * painSide * 0.22;

        slot.headGroup.rotation.x = -0.08 - windupT * 0.2 + strikeT * 0.28 - painT * 0.34;
        slot.headGroup.rotation.y = e.aiState === 'IDLE' ? Math.sin(t * 1.1 + seed) * 0.18 : 0;

        if (slot.jawGroup) {
          const chomp = isMoving ? Math.max(0, Math.sin(stride * 2)) * 0.16 : 0.05 + breath * 0.04;
          slot.jawGroup.rotation.x = chomp + windupT * 0.56 - strikeT * 0.12 + painT * 0.35;
        }

        slot.leftArmGroup.rotation.x = -0.22 - sinS * 0.58 - windupT * 0.92 - strikeT * 0.3 + painT * 0.25;
        slot.leftArmGroup.rotation.z = 0.18 + windupT * 0.34 - strikeT * 0.42;
        slot.leftForearmGroup.rotation.x = -0.32 - windupT * 0.35;

        slot.rightArmGroup.rotation.x = -0.22 + sinS * 0.58 - windupT * 0.92 - strikeT * 0.3 + painT * 0.25;
        slot.rightArmGroup.rotation.z = -0.18 - windupT * 0.34 + strikeT * 0.42;
        slot.rightForearmGroup.rotation.x = -0.32 - windupT * 0.35;

        slot.leftLegGroup.rotation.x = sinS * 0.72;
        slot.leftShinGroup.rotation.x = 0.14 + (isMoving ? Math.max(0, -cosS) * 0.75 : 0);
        slot.rightLegGroup.rotation.x = -sinS * 0.72;
        slot.rightShinGroup.rotation.x = 0.14 + (isMoving ? Math.max(0, cosS) * 0.75 : 0);
        break;
      }

      case 'hellknight': {
        // Towering demon knight: heavy deliberate stride, raising burning-veined forearms to cleave
        const bob = isMoving ? Math.abs(cosS) * 0.032 : 0;
        slot.pelvisGroup.position.y = slot.hipRestY + bob - painT * 0.025;

        slot.torsoGroup.rotation.x = 0.06 + breath * 0.028 - windupT * 0.18 + strikeT * 0.32 - painT * 0.28;
        slot.torsoGroup.rotation.y = -sinS * 0.14 - windupT * 0.34 + strikeT * 0.42 + painT * painSide * 0.2;

        slot.headGroup.rotation.x = -0.04 + windupT * 0.1 - painT * 0.3;
        slot.headGroup.rotation.y =
          (e.aiState === 'IDLE' ? Math.sin(t * 0.95 + seed) * 0.22 : 0) +
          windupT * 0.28 -
          strikeT * 0.32;

        // Right arm winds up high overhead with blazing forearm veins, then sweeps across
        slot.rightArmGroup.rotation.x = -0.18 + sinS * 0.42 - windupT * 1.45 - strikeT * 0.55 + painT * 0.22;
        slot.rightArmGroup.rotation.z = -0.16 - windupT * 0.38 + strikeT * 0.48;
        slot.rightForearmGroup.rotation.x = -0.38 - windupT * 0.42 + strikeT * 0.25;

        slot.leftArmGroup.rotation.x = -0.18 - sinS * 0.42 - windupT * 0.65 - strikeT * 0.35 + painT * 0.22;
        slot.leftArmGroup.rotation.z = 0.16 + windupT * 0.24 - strikeT * 0.22;
        slot.leftForearmGroup.rotation.x = -0.36 - windupT * 0.35;

        slot.leftLegGroup.rotation.x = sinS * 0.55;
        slot.leftShinGroup.rotation.x = isMoving ? Math.max(0, -cosS) * 0.66 : 0.05;
        slot.rightLegGroup.rotation.x = -sinS * 0.55;
        slot.rightShinGroup.rotation.x = isMoving ? Math.max(0, cosS) * 0.66 : 0.05;
        break;
      }

      case 'overlord': {
        // Colossal OVERLORD MALAKOR: intensifies with `bossHud.phase` & `furyPulse`, wielding Serrated Hell-Blade!
        const phaseAggro = bossHud.phase === 3 ? 1.32 : bossHud.phase === 2 ? 1.15 : 1.0;
        const bob = isMoving ? Math.abs(cosS) * 0.052 * phaseAggro : 0;
        slot.pelvisGroup.position.y = slot.hipRestY + bob - painT * 0.02;

        const furnaceRate = bossHud.phase === 3 ? 8.8 : bossHud.phase === 2 ? 6.2 : 4.2;
        if (slot.spectreCoreMesh) {
          const coreBeat = 1 + (0.09 + bossHud.furyPulse * 0.14) * Math.sin(t * furnaceRate) + windupT * 0.18;
          slot.spectreCoreMesh.scale.set(0.25 * coreBeat, 0.3 * coreBeat, 0.17 * coreBeat);
        }

        slot.torsoGroup.rotation.x =
          (0.08 + breath * 0.03) * phaseAggro - windupT * 0.22 + strikeT * 0.36 - painT * 0.18;
        slot.torsoGroup.rotation.y =
          -sinS * 0.13 * phaseAggro - windupT * 0.44 + strikeT * 0.58 + painT * painSide * 0.14;

        slot.headGroup.rotation.x = -0.05 + windupT * 0.12 - strikeT * 0.16 - painT * 0.22;
        slot.headGroup.rotation.y =
          (e.aiState === 'IDLE' ? Math.sin(t * 0.85) * 0.2 : 0) + windupT * 0.36 - strikeT * 0.46;

        // Right Arm: Wields the Great Serrated Hell-Blade
        slot.rightArmGroup.rotation.x =
          -0.32 + sinS * 0.34 - windupT * 1.42 - strikeT * 0.48 + painT * 0.16;
        slot.rightArmGroup.rotation.z = -0.22 - windupT * 0.42 + strikeT * 0.62;
        slot.rightArmGroup.rotation.y = -windupT * 0.25 + strikeT * 0.52;
        slot.rightForearmGroup.rotation.x = -0.44 - windupT * 0.28 + strikeT * 0.38;

        // Left Arm: Clawed dimensional summoning gauntlet
        slot.leftArmGroup.rotation.x =
          -0.22 - sinS * 0.36 - windupT * 0.78 - strikeT * 0.52 + painT * 0.16;
        slot.leftArmGroup.rotation.z = 0.2 + windupT * 0.32 - strikeT * 0.28;
        slot.leftForearmGroup.rotation.x = -0.38 - windupT * 0.32;

        slot.leftLegGroup.rotation.x = sinS * 0.52;
        slot.leftShinGroup.rotation.x = isMoving ? Math.max(0, -cosS) * 0.62 : 0.04;
        slot.rightLegGroup.rotation.x = -sinS * 0.52;
        slot.rightShinGroup.rotation.x = isMoving ? Math.max(0, cosS) * 0.62 : 0.04;
        break;
      }
    }
  }

  private animateEnemyDeathPose(slot: PooledEnemyRigSlot, e: EnemyEntity, t: number): void {
    this.resetLimbRotations(slot);
    const age = e.stateTimer;

    // 1. Overlord Malakor's 3.3s Multi-Explosion Boss Death Sequence
    if (e.isBoss) {
      if (age < 1.8) {
        // Stage 1: Upright convulsing in chain explosions as core ruptures
        const spasm = Math.sin(age * 26);
        slot.pelvisGroup.position.y = slot.hipRestY - age * 0.04;
        slot.torsoGroup.rotation.x = -0.22 + spasm * 0.14;
        slot.torsoGroup.rotation.y = Math.cos(age * 19) * 0.24;
        slot.headGroup.rotation.x = -0.42 + spasm * 0.16;
        slot.leftArmGroup.rotation.x = -0.95 + spasm * 0.25;
        slot.leftArmGroup.rotation.z = 0.45;
        slot.rightArmGroup.rotation.x = -0.75 - spasm * 0.22;
        slot.rightArmGroup.rotation.z = -0.55;
        return;
      }
      if (age < 2.85) {
        // Stage 2: Drops heavily to his knees clutching rupturing furnace core
        const k = smoothstep(1.8, 2.5, age);
        const tremor = Math.sin(t * 32) * 0.05 * (1 - k * 0.5);
        slot.pelvisGroup.position.y = THREE.MathUtils.lerp(slot.hipRestY - 0.07, 0.31, k);
        slot.torsoGroup.rotation.x = THREE.MathUtils.lerp(-0.18, 0.42, k) + tremor;
        slot.torsoGroup.rotation.y = tremor * 1.5;
        slot.headGroup.rotation.x = THREE.MathUtils.lerp(-0.35, 0.32, k);
        slot.leftLegGroup.rotation.x = -1.25 * k;
        slot.leftShinGroup.rotation.x = 1.55 * k;
        slot.rightLegGroup.rotation.x = -1.2 * k;
        slot.rightShinGroup.rotation.x = 1.52 * k;
        slot.leftArmGroup.rotation.x = -0.75;
        slot.rightArmGroup.rotation.x = -0.62;
        slot.rightArmGroup.rotation.z = -0.35;
        return;
      }
      // Stage 3: Final monumental collapse face-down onto the obsidian cathedral floor
      const f = smoothstep(2.85, 3.38, age);
      slot.pelvisGroup.position.y = THREE.MathUtils.lerp(0.31, slot.corpseRestY, f);
      slot.pelvisGroup.rotation.x = THREE.MathUtils.lerp(0.18, Math.PI * 0.48, f);
      slot.pelvisGroup.rotation.z = 0.14 * f;
      slot.torsoGroup.rotation.x = THREE.MathUtils.lerp(0.42, 0.04, f);
      slot.headGroup.rotation.y = 0.45 * f;
      slot.leftLegGroup.rotation.x = THREE.MathUtils.lerp(-1.25, 0.08, f);
      slot.leftShinGroup.rotation.x = THREE.MathUtils.lerp(1.55, 0.18, f);
      slot.rightLegGroup.rotation.x = THREE.MathUtils.lerp(-1.2, -0.1, f);
      slot.rightShinGroup.rotation.x = THREE.MathUtils.lerp(1.52, 0.24, f);
      slot.leftArmGroup.rotation.z = 0.85 * f;
      slot.rightArmGroup.rotation.z = -0.75 * f;
      slot.rightArmGroup.rotation.x = -0.35 * (1 - f);
      return;
    }

    // 2. Spectre Floating Wraith Collapse (smoke dissipates; shattered skull & ribcage collapse onto floorZ)
    if (e.archetype === 'spectre') {
      const f = smoothstep(0, 0.45, age);
      if (slot.smokeChannel) {
        const fade = Math.max(0.05, 0.44 * (1 - f * 0.88));
        slot.smokeChannel.pbr.opacity = fade;
        slot.smokeChannel.basic.opacity = fade;
      }
      slot.pelvisGroup.position.y = THREE.MathUtils.lerp(slot.hipRestY, slot.corpseRestY, f);
      slot.pelvisGroup.rotation.x = THREE.MathUtils.lerp(-0.2, Math.PI * 0.44, f);
      slot.pelvisGroup.rotation.z = ((e.id & 1) === 0 ? 1 : -1) * 0.35 * f;
      if (slot.spectreRibLeft) slot.spectreRibLeft.rotation.y = -0.52 * f;
      if (slot.spectreRibRight) slot.spectreRibRight.rotation.y = 0.52 * f;
      for (let k = 0; k < slot.spectreTendrils.length; k++) {
        slot.spectreTendrils[k].rotation.x = -1.1 * f;
        slot.spectreTendrils[k].rotation.z = (k % 2 === 0 ? 0.55 : -0.55) * f;
      }
      return;
    }

    // 3. Standard Ground Enemy Fluid 2-Stage Articulated Death Collapse
    // Stage A (0..0.18s): Impact recoil & knees buckle
    // Stage B (0.14..0.48s): Full articulated body pitches/rolls onto 3D floor with natural splay
    const buckle = smoothstep(0, 0.2, age);
    const fall = smoothstep(0.12, 0.48, age);
    const fallForward = e.id % 3 !== 0;
    const rollSign = (e.id & 1) === 0 ? 1 : -1;

    const midY = slot.hipRestY * 0.58;
    const curY =
      age < 0.14
        ? THREE.MathUtils.lerp(slot.hipRestY, midY, buckle)
        : THREE.MathUtils.lerp(midY, slot.corpseRestY, fall);
    slot.pelvisGroup.position.y = curY;

    if (fallForward) {
      slot.pelvisGroup.rotation.x = THREE.MathUtils.lerp(-0.18 * buckle, Math.PI * 0.47, fall);
      slot.pelvisGroup.rotation.z = rollSign * 0.18 * fall;
      slot.torsoGroup.rotation.x = THREE.MathUtils.lerp(-0.28 * buckle, 0.04, fall);
      slot.headGroup.rotation.y = rollSign * 0.52 * fall;
      slot.headGroup.rotation.x = -0.15 * fall;
      slot.leftArmGroup.rotation.x = THREE.MathUtils.lerp(-0.55 * buckle, -1.15, fall);
      slot.leftArmGroup.rotation.z = 0.65 * fall;
      slot.rightArmGroup.rotation.x = THREE.MathUtils.lerp(-0.45 * buckle, -0.35, fall);
      slot.rightArmGroup.rotation.z = -0.82 * fall;
      slot.leftLegGroup.rotation.x = THREE.MathUtils.lerp(-0.65 * buckle, 0.06, fall);
      slot.leftShinGroup.rotation.x = THREE.MathUtils.lerp(1.15 * buckle, 0.22, fall);
      slot.rightLegGroup.rotation.x = THREE.MathUtils.lerp(-0.55 * buckle, -0.08, fall);
      slot.rightShinGroup.rotation.x = THREE.MathUtils.lerp(0.95 * buckle, 0.34, fall);
      slot.rightLegGroup.rotation.z = -0.22 * fall;
    } else {
      // Backward supine collapse
      slot.pelvisGroup.rotation.x = THREE.MathUtils.lerp(-0.26 * buckle, -Math.PI * 0.47, fall);
      slot.pelvisGroup.rotation.z = rollSign * 0.16 * fall;
      slot.torsoGroup.rotation.x = THREE.MathUtils.lerp(-0.32 * buckle, -0.04, fall);
      slot.headGroup.rotation.y = -rollSign * 0.48 * fall;
      slot.headGroup.rotation.x = 0.18 * fall;
      slot.leftArmGroup.rotation.z = 0.92 * fall;
      slot.leftForearmGroup.rotation.x = -0.25 * fall;
      slot.rightArmGroup.rotation.z = -0.85 * fall;
      slot.rightForearmGroup.rotation.x = -0.35 * fall;
      slot.leftLegGroup.rotation.x = THREE.MathUtils.lerp(-0.55 * buckle, -0.06, fall);
      slot.leftShinGroup.rotation.x = THREE.MathUtils.lerp(1.05 * buckle, 0.14, fall);
      slot.leftLegGroup.rotation.z = 0.2 * fall;
      slot.rightLegGroup.rotation.x = THREE.MathUtils.lerp(-0.45 * buckle, -0.1, fall);
      slot.rightShinGroup.rotation.x = THREE.MathUtils.lerp(0.88 * buckle, 0.2, fall);
      slot.rightLegGroup.rotation.z = -0.18 * fall;
    }

    if (slot.jawGroup) {
      slot.jawGroup.rotation.x = 0.38 * fall;
    }
  }

  // ===========================================================================
  // UPDATE 3D PROPS, BARRELS & PICKUPS
  // ===========================================================================

  private updateProps3D(
    map: LevelMap,
    player: PlayerState,
    elapsedSeconds: number,
    ambientLightBias: number,
    props: readonly HorrorPropEntity[],
    shadowsEnabled: boolean,
    glbVer: number,
    lightSampler: EntityWorldLightSampler
  ): void {
    this.prevPropCounts.clear();
    for (const [key, cnt] of this.activePropCounts.entries()) {
      this.prevPropCounts.set(key, cnt);
      this.activePropCounts.set(key, 0);
    }

    for (let i = 0; i < props.length; i++) {
      const mp = props[i];
      const dx = mp.x - player.x;
      const dz = mp.y - player.y;
      const distSq = dx * dx + dz * dz;
      if (distSq > 1156) continue;

      const isMateo = Boolean(mp.isMateoAftermath);
      const slot = this.acquirePropSlot(mp.kind, isMateo);
      slot.root.visible = true;

      const terrainLift = Math.max(-0.02, lightSampler.sampleVisualFloorOffset(map, mp.x, mp.y));
      slot.root.position.set(mp.x, mp.z + terrainLift, mp.y);
      slot.root.rotation.set(0, mp.angle, 0);

      const castShadows = shadowsEnabled && distSq <= 144 && slot.shadowMeshes.length > 0;
      slot.lastCastShadow = this.syncShadowList(slot.shadowMeshes, slot.lastCastShadow, castShadows);

      // Optional `.glb` override for fallen marine corpses
      if (
        (mp.kind === 'marine_slumped' || mp.kind === 'marine_flicker') &&
        slot.checkedGlbVersion !== glbVer
      ) {
        slot.checkedGlbVersion = glbVer;
        if (!slot.glbInstance && this.glbRegistry.isReady('marine_corpse')) {
          slot.glbInstance = this.glbRegistry.tryCreateInstance('marine_corpse', castShadows);
          if (slot.glbInstance) {
            slot.root.add(slot.glbInstance.root);
            slot.proceduralRoot.visible = false;
          }
        }
      }

      const cx = (mp.x | 0) & (map.width - 1);
      const cy = (mp.y | 0) & (map.height - 1);
      const cIdx = (cy << map.widthShift) + cx;
      lightSampler.sampleSectorTint(map, cx, cy, cIdx, ambientLightBias, this.tintScratch);
      const sr = this.tintScratch.r;
      const sg = this.tintScratch.g;
      const sb = this.tintScratch.b;

      if (
        Math.abs(sr - slot.lastTintR) > 0.012 ||
        Math.abs(sg - slot.lastTintG) > 0.012 ||
        Math.abs(sb - slot.lastTintB) > 0.012
      ) {
        slot.lastTintR = sr;
        slot.lastTintG = sg;
        slot.lastTintB = sb;
        for (let c = 0; c < slot.litChannels.length; c++) {
          this.applyChannelLighting(slot.litChannels[c], sr, sg, sb);
        }
      }

      // Synchronize 3D cracked HUD visor spark 1:1 with CombatManager's DynamicLight wave!
      if (slot.visorChannel) {
        let visorEmit = 0.04;
        if (mp.kind === 'marine_flicker') {
          const sparkWave =
            Math.sin(elapsedSeconds * 11.4 + i * 3.1) +
            0.7 * Math.cos(elapsedSeconds * 27.9 + i * 1.7);
          visorEmit = sparkWave > 0.58 ? 1.85 : sparkWave > 0.15 ? 0.22 : 0.03;
        } else if (isMateo) {
          const mateoSpark =
            Math.sin(elapsedSeconds * 8.2 + i * 2.3) +
            0.75 * Math.cos(elapsedSeconds * 21.4 + i * 1.9);
          visorEmit = mateoSpark > 0.78 ? 1.35 : 0.05;
        }

        if (Math.abs(visorEmit - slot.lastVisorEmit) > 0.03) {
          slot.lastVisorEmit = visorEmit;
          this.applyChannelLighting(slot.visorChannel, 1, 1, 1, 0, false, visorEmit);
        }
      }
    }

    for (const [key, pool] of this.propPools.entries()) {
      const used = this.activePropCounts.get(key) ?? 0;
      const prev = this.prevPropCounts.get(key) ?? 0;
      for (let i = used; i < prev; i++) {
        pool[i].root.visible = false;
      }
    }
  }

  private updateBarrels3D(
    map: LevelMap,
    player: PlayerState,
    elapsedSeconds: number,
    dt: number,
    ambientLightBias: number,
    barrels: readonly BarrelEntity[],
    shadowsEnabled: boolean,
    maxShadowDistSq: number,
    glbVer: number,
    lightSampler: EntityWorldLightSampler
  ): void {
    for (let i = 0; i < barrels.length; i++) {
      const b = barrels[i];
      const dx = b.x - player.x;
      const dz = b.y - player.y;
      const distSq = dx * dx + dz * dz;
      if (distSq > 1156) continue;

      const slot = this.acquireBarrelSlot();
      slot.root.visible = true;

      if (slot.boundBarrelId !== b.id) {
        slot.boundBarrelId = b.id;
        slot.destroyedAge = b.status === 'destroyed' ? 10 : 0;
      }

      const terrainLift = Math.max(-0.02, lightSampler.sampleVisualFloorOffset(map, b.x, b.y));
      slot.root.position.set(b.x, b.z + terrainLift, b.y);
      slot.root.rotation.set(0, (b.id * 1.93) % (Math.PI * 2), 0);

      const isWrecked =
        b.status === 'destroyed' || (b.status === 'exploding' && b.timer >= 0.06);

      if (slot.checkedGlbVersion !== glbVer) {
        slot.checkedGlbVersion = glbVer;
        if (!slot.glbIntact && this.glbRegistry.isReady('barrel')) {
          slot.glbIntact = this.glbRegistry.tryCreateInstance('barrel', shadowsEnabled);
          if (slot.glbIntact) slot.intactGroup.add(slot.glbIntact.root);
        }
        if (!slot.glbDestroyed && this.glbRegistry.isReady('barrel_destroyed')) {
          slot.glbDestroyed = this.glbRegistry.tryCreateInstance('barrel_destroyed', false);
          if (slot.glbDestroyed) slot.wreckageGroup.add(slot.glbDestroyed.root);
        }
      }

      const castShadows = shadowsEnabled && !isWrecked && distSq <= maxShadowDistSq;
      slot.lastCastShadow = this.syncShadowList(slot.shadowMeshes, slot.lastCastShadow, castShadows);

      const cx = (b.x | 0) & (map.width - 1);
      const cy = (b.y | 0) & (map.height - 1);
      const cIdx = (cy << map.widthShift) + cx;
      lightSampler.sampleSectorTint(map, cx, cy, cIdx, ambientLightBias, this.tintScratch);
      const sr = this.tintScratch.r;
      const sg = this.tintScratch.g;
      const sb = this.tintScratch.b;

      let fissureGlow = 0;
      let hitFlash = 0;

      if (isWrecked) {
        slot.intactGroup.visible = false;
        slot.wreckageGroup.visible = true;
        if (slot.glbDestroyed) {
          for (let c = 0; c < slot.wreckageGroup.children.length; c++) {
            const child = slot.wreckageGroup.children[c];
            child.visible = child === slot.glbDestroyed.root;
          }
        }
        slot.destroyedAge += dt;
        // Cooling ember glow on charred floor scrap fades smoothly after detonation
        fissureGlow = Math.max(0, 1.45 - slot.destroyedAge * 0.42);
      } else {
        slot.intactGroup.visible = true;
        slot.wreckageGroup.visible = false;
        slot.destroyedAge = 0;

        if (slot.glbIntact) {
          slot.drumBodyGroup.visible = false;
          slot.glbIntact.root.visible = true;
          this.glbRegistry.applyShadowSetting(slot.glbIntact, castShadows);
        } else {
          slot.drumBodyGroup.visible = true;
        }

        const dmgRatio = clamp01(1 - b.hp / 30);
        hitFlash = b.hitFlashTimer > 0 ? clamp01(b.hitFlashTimer / 0.075) : 0;

        if (b.status === 'detonating' || b.status === 'exploding') {
          // Violent pre-blast bulge, high-frequency vibration & surging internal molten orange-red glow!
          const urgency =
            b.status === 'exploding' ? 1.0 : clamp01(1.0 - b.timer / 0.22);
          const swell = 1.0 + urgency * 0.22 + Math.sin(elapsedSeconds * 58 + b.id) * 0.045;
          const jitterX = Math.sin(elapsedSeconds * 92 + b.id * 3.1) * (0.016 + urgency * 0.025);
          const jitterZ = Math.cos(elapsedSeconds * 84 + b.id * 2.7) * (0.016 + urgency * 0.025);
          slot.drumBodyGroup.position.set(jitterX, 0, jitterZ);
          slot.drumBodyGroup.scale.set(swell, 1.0 - urgency * 0.07, swell);
          fissureGlow = 1.6 + urgency * 2.9;
          hitFlash = Math.max(hitFlash, 0.35 + urgency * 0.55);
        } else {
          slot.drumBodyGroup.position.set(0, 0, 0);
          slot.drumBodyGroup.scale.set(1, 1, 1);
          fissureGlow =
            dmgRatio > 0.05
              ? dmgRatio * (0.65 + 0.35 * Math.sin(elapsedSeconds * 9.5 + b.id))
              : 0;
        }
      }

      if (
        Math.abs(sr - slot.lastTintR) > 0.012 ||
        Math.abs(sg - slot.lastTintG) > 0.012 ||
        Math.abs(sb - slot.lastTintB) > 0.012 ||
        Math.abs(hitFlash - slot.lastHitFlash) > 0.02 ||
        Math.abs(fissureGlow - slot.lastGlow) > 0.02
      ) {
        slot.lastTintR = sr;
        slot.lastTintG = sg;
        slot.lastTintB = sb;
        slot.lastHitFlash = hitFlash;
        slot.lastGlow = fissureGlow;

        this.applyChannelLighting(slot.drumChannel, sr, sg, sb, hitFlash, false, 1);
        this.applyChannelLighting(slot.charredChannel, sr, sg, sb, hitFlash * 0.5, false, 1);
        this.applyChannelLighting(slot.fissureGlowChannel, 1, 1, 1, 0, false, fissureGlow);
      }
    }
  }

  private updatePickups3D(
    map: LevelMap,
    player: PlayerState,
    elapsedSeconds: number,
    ambientLightBias: number,
    pickups: readonly PickupEntity[],
    shadowsEnabled: boolean,
    glbVer: number,
    lightSampler: EntityWorldLightSampler
  ): void {
    this.prevPickupCounts.clear();
    for (const [kind, cnt] of this.activePickupCounts.entries()) {
      this.prevPickupCounts.set(kind, cnt);
      this.activePickupCounts.set(kind, 0);
    }

    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (p.collected) continue;

      const dx = p.x - player.x;
      const dz = p.y - player.y;
      const distSq = dx * dx + dz * dz;
      if (distSq > 1089) continue;

      const slot = this.acquirePickupSlot(p.kind);
      slot.root.visible = true;

      const terrainLift = Math.max(-0.02, lightSampler.sampleVisualFloorOffset(map, p.x, p.y));
      const bob = Math.sin(elapsedSeconds * 3.1 + p.bobSeed) * 0.036 + 0.068;
      slot.root.position.set(p.x, p.baseZ + terrainLift + bob, p.y);
      slot.spinGroup.rotation.set(0, elapsedSeconds * 1.45 + p.bobSeed, 0);

      const isMajor = p.kind.startsWith('weapon_') || p.kind.startsWith('armor_');
      const castShadows = shadowsEnabled && isMajor && distSq <= 121;
      slot.lastCastShadow = this.syncShadowList(slot.shadowMeshes, slot.lastCastShadow, castShadows);

      if (slot.checkedGlbVersion !== glbVer) {
        slot.checkedGlbVersion = glbVer;
        const glbKey = pickupKindToGlbKey(p.kind);
        if (!slot.glbInstance && this.glbRegistry.isReady(glbKey)) {
          slot.glbInstance = this.glbRegistry.tryCreateInstance(glbKey, castShadows);
          if (slot.glbInstance) {
            slot.spinGroup.add(slot.glbInstance.root);
            slot.proceduralRoot.visible = false;
          }
        }
      }

      const cx = (p.x | 0) & (map.width - 1);
      const cy = (p.y | 0) & (map.height - 1);
      const cIdx = (cy << map.widthShift) + cx;
      lightSampler.sampleSectorTint(map, cx, cy, cIdx, ambientLightBias, this.tintScratch);
      // Keep pickups subtly readable in pitch-black horror corners while respecting room color/flicker
      const sr = Math.max(0.24, this.tintScratch.r);
      const sg = Math.max(0.24, this.tintScratch.g);
      const sb = Math.max(0.24, this.tintScratch.b);
      const pulse = 0.88 + 0.2 * Math.sin(elapsedSeconds * 3.8 + p.bobSeed);

      if (
        Math.abs(sr - slot.lastTintR) > 0.012 ||
        Math.abs(sg - slot.lastTintG) > 0.012 ||
        Math.abs(sb - slot.lastTintB) > 0.012 ||
        Math.abs(pulse - slot.lastPulse) > 0.025
      ) {
        slot.lastTintR = sr;
        slot.lastTintG = sg;
        slot.lastTintB = sb;
        slot.lastPulse = pulse;

        for (let c = 0; c < slot.litChannels.length; c++) {
          this.applyChannelLighting(slot.litChannels[c], sr, sg, sb);
        }
        if (slot.emissiveChannel) {
          this.applyChannelLighting(slot.emissiveChannel, 1, 1, 1, 0, false, pulse);
        }
      }
    }

    for (const [kind, pool] of this.pickupPools.entries()) {
      const used = this.activePickupCounts.get(kind) ?? 0;
      const prev = this.prevPickupCounts.get(kind) ?? 0;
      for (let i = used; i < prev; i++) {
        pool[i].root.visible = false;
      }
    }
  }

  dispose(): void {
    this.glbRegistry.dispose();
    this.trooperMuzzleFlashMat.dispose();
    for (let i = 0; i < this.allSlotChannels.length; i++) {
      this.allSlotChannels[i].pbr.dispose();
      this.allSlotChannels[i].basic.dispose();
    }
    this.allSlotChannels.length = 0;

    for (const tpl of this.templates.values()) {
      tpl.pbrProto.dispose();
      tpl.basicProto.dispose();
    }
    this.templates.clear();

    for (let i = 0; i < this.ownedGeometries.length; i++) {
      this.ownedGeometries[i].dispose();
    }
    this.ownedGeometries.length = 0;

    for (let i = 0; i < this.ownedTextures.length; i++) {
      this.ownedTextures[i].dispose();
    }
    this.ownedTextures.length = 0;
  }
}
