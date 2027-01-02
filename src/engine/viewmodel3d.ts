import * as THREE from 'three';
import {
  ControlSettings,
  PlayerState,
  WeaponId,
  WeaponRuntimeState
} from '../types';

const BFG_CHARGE_DURATION = 0.38;
const MAX_SHELL_CASINGS = 14;
const MAX_SAW_SPARKS = 14;
const CHAINSAW_TEETH_COUNT = 20;

export interface ViewmodelLightEnv {
  sectorLum: number;
  tintR: number;
  tintG: number;
  tintB: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  flashlightPower: number;
  nearLight1Active: boolean;
  nearLight1PosCam: THREE.Vector3;
  nearLight1Color: THREE.Color;
  nearLight1Intensity: number;
  nearLight2Active: boolean;
  nearLight2PosCam: THREE.Vector3;
  nearLight2Color: THREE.Color;
  nearLight2Intensity: number;
}

interface DualMaterialEntry {
  pbr: THREE.MeshStandardMaterial;
  basic: THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
}

interface MeshMaterialBinding {
  mesh: THREE.Mesh;
  entry: DualMaterialEntry;
}

interface ShellCasingSlot {
  active: boolean;
  isShotgun: boolean;
  life: number;
  maxLife: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  brassMesh: THREE.Mesh;
  shotgunGroup: THREE.Group;
}

interface SawSparkSlot {
  active: boolean;
  isBlood: boolean;
  life: number;
  maxLife: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  mesh: THREE.Mesh;
}

type ArmGripPose = 'pistol_main' | 'pistol_support' | 'rifle_trigger' | 'forend_cradle' | 'top_bar' | 'side_brace';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function hash2D(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Hardware-accelerated 3D First-Person Weapon & Tactical Hands Viewmodel Renderer (Phase 3D-2).
 * Renders over the main 3D scene after a depth clear so weapons never clip into walls or enemies,
 * while receiving synchronized real-time sector lighting, emergency/flicker coloration, flashlight
 * bounce, dynamic 3D recoil, articulated mechanical parts, volumetric 3D muzzle flashes, and shell ejection.
 */
export class Viewmodel3DRenderer {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly rigRoot: THREE.Group;
  private readonly recoilPivot: THREE.Group;

  // Fixed light rig (never toggles .visible during gameplay -> zero shader recompilations)
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly envLight1: THREE.PointLight;
  private readonly envLight2: THREE.PointLight;
  private readonly flashlightBounce: THREE.PointLight;
  private readonly muzzleLight: THREE.PointLight;

  // Procedural PBR micro-detail textures & volumetric flash textures
  private readonly ownedTextures: THREE.DataTexture[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly dualMaterials: DualMaterialEntry[] = [];
  private readonly meshBindings: MeshMaterialBinding[] = [];

  // Shared material presets
  private matBluedSteel!: DualMaterialEntry;
  private matHeavyIron!: DualMaterialEntry;
  private matDarkTitanium!: DualMaterialEntry;
  private matMachinedChrome!: DualMaterialEntry;
  private matHazardOchre!: DualMaterialEntry;
  private matCopperCoil!: DualMaterialEntry;
  private matMattePolymer!: DualMaterialEntry;
  private matGloveFabric!: DualMaterialEntry;
  private matGloveLeather!: DualMaterialEntry;
  private matUacArmor!: DualMaterialEntry;
  private matBrass!: DualMaterialEntry;
  private matShotgunHull!: DualMaterialEntry;
  private matBloodiedSteel!: DualMaterialEntry;
  private matTritium!: DualMaterialEntry;

  // Dynamic reactive weapon materials
  private matChaingunThermal!: DualMaterialEntry;
  private matPlasmaCore!: DualMaterialEntry;
  private matPlasmaRailGlow!: DualMaterialEntry;
  private matPlasmaGlass!: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  private matBfgCore!: DualMaterialEntry;
  private matBfgVents!: DualMaterialEntry;

  // Volumetric 3D muzzle flash materials
  private muzzleStarMat!: THREE.MeshBasicMaterial;
  private muzzleConeMat!: THREE.MeshBasicMaterial;
  private muzzleCoreMat!: THREE.MeshBasicMaterial;
  private sawSparkMat!: THREE.MeshBasicMaterial;
  private sawBloodMistMat!: THREE.MeshBasicMaterial;
  private bfgArcMat!: THREE.MeshBasicMaterial;

  // 6 Weapon root groups & animated sub-assemblies
  private readonly weaponGroups: Partial<Record<WeaponId, THREE.Group>> = {};
  private displayedWeapon: WeaponId = WeaponId.PISTOL;

  // 1. Chainsaw animated parts
  private readonly chainsawTeeth: THREE.Mesh[] = [];
  private chainsawChassisGroup!: THREE.Group;

  // 2. Tactical Pistol animated parts
  private pistolSlideGroup!: THREE.Group;
  private pistolTriggerMesh!: THREE.Mesh;

  // 3. Combat Shotgun animated parts
  private shotgunPumpGroup!: THREE.Group;
  private shotgunBoltMesh!: THREE.Mesh;
  private shotgunShellEjectedThisCycle = false;

  // 4. Rotary Chaingun animated parts
  private chaingunBarrelCluster!: THREE.Group;
  private readonly chaingunBeltLinks: THREE.Mesh[] = [];
  private chaingunSpinAngle = 0;
  private chaingunSpinVel = 0;

  // 5. DOOM-3 Tactical Plasma Rifle animated parts
  private plasmaCoreMesh!: THREE.Mesh;
  private plasmaUpperRail!: THREE.Group;
  private plasmaLowerRail!: THREE.Group;
  private plasmaLeftVent!: THREE.Group;
  private plasmaRightVent!: THREE.Group;

  // 6. BFG-X 9000 Dreadnought animated parts
  private bfgCoreGroup!: THREE.Group;
  private bfgInnerSphere!: THREE.Mesh;
  private bfgGyroRingA!: THREE.Mesh;
  private bfgGyroRingB!: THREE.Mesh;
  private readonly bfgHeatsinkFins: THREE.Group[] = [];
  private readonly bfgEnergyArcs: THREE.Mesh[] = [];

  // Shared 3D Volumetric Muzzle Flash rig (repositioned to active weapon's exact barrel crown)
  private readonly muzzleFlashGroup: THREE.Group;
  private readonly muzzleAnchors: Record<WeaponId, THREE.Vector3> = {
    [WeaponId.CHAINSAW]: new THREE.Vector3(-0.015, -0.135, -0.86),
    [WeaponId.PISTOL]: new THREE.Vector3(0.085, -0.115, -0.58),
    [WeaponId.SHOTGUN]: new THREE.Vector3(0.094, -0.12, -0.88),
    [WeaponId.CHAINGUN]: new THREE.Vector3(0.105, -0.145, -0.93),
    [WeaponId.PLASMA]: new THREE.Vector3(0.095, -0.142, -0.86),
    [WeaponId.BFG]: new THREE.Vector3(0.108, -0.158, -0.85)
  };
  private readonly ejectAnchors: Partial<Record<WeaponId, THREE.Vector3>> = {
    [WeaponId.PISTOL]: new THREE.Vector3(0.106, -0.11, -0.43),
    [WeaponId.SHOTGUN]: new THREE.Vector3(0.136, -0.132, -0.425),
    [WeaponId.CHAINGUN]: new THREE.Vector3(0.215, -0.165, -0.46)
  };

  // Zero-GC pools for ejected 3D brass/shotgun casings & chainsaw impact sparks
  private readonly casingGroup: THREE.Group;
  private readonly casingPool: ShellCasingSlot[] = [];
  private casingCursor = 0;

  private readonly sawSparkGroup: THREE.Group;
  private readonly sawSparkPool: SawSparkSlot[] = [];
  private sawSparkCursor = 0;
  private sawSparkTimer = 0;

  // Smooth 60 FPS procedural animation state
  private initializedPose = false;
  private prevPlayerAngle = 0;
  private prevPlayerPitch = 0;
  private prevPlayerX = 0;
  private prevPlayerY = 0;
  private prevCooldownTimer = 0;
  private prevMuzzleTimer = 0;
  private swayYaw = 0;
  private swayPitch = 0;
  private swayRoll = 0;
  private verticalBobLag = 0;
  private sprintBlend = 0;

  // Spring-damper physical recoil state
  private recoilPosZ = 0;
  private recoilVelZ = 0;
  private recoilPitch = 0;
  private recoilPitchVel = 0;
  private recoilRoll = 0;
  private recoilRollVel = 0;
  private slideBlowback = 0;
  private muzzleRollSeed = 0;
  private muzzleScaleJitter = 1.0;

  // Quality flags
  private useBasicMaterials = false;
  private lowEffectsMode = false;

  // Scratch objects (zero per-frame heap allocations)
  private readonly tempColor = new THREE.Color();

  constructor(maxAnisotropy = 4, initialSettings?: ControlSettings) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.015, 5.5);
    this.camera.position.set(0, 0, 0);
    this.camera.lookAt(0, 0, -1);
    this.scene.add(this.camera);

    // 1. Real-time World-Synchronized Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(0x9cb0cc, 0x382620, 1.15);
    this.hemiLight.position.set(0, 2.5, 0);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xdce8f8, 1.15);
    this.keyLight.position.set(-0.65, 1.45, 0.75);
    this.scene.add(this.keyLight);

    this.envLight1 = new THREE.PointLight(0xff4422, 0, 5.5, 1.5);
    this.envLight1.position.set(-0.8, 0.6, -0.5);
    this.scene.add(this.envLight1);

    this.envLight2 = new THREE.PointLight(0x88ccff, 0, 5.5, 1.5);
    this.envLight2.position.set(0.8, 0.5, -0.5);
    this.scene.add(this.envLight2);

    // Subtle warm bounce from the player's tactical SpotLight reflecting back onto front metal bevels
    this.flashlightBounce = new THREE.PointLight(0xfff1dc, 0.6, 2.6, 1.6);
    this.flashlightBounce.position.set(0.06, -0.04, -1.25);
    this.scene.add(this.flashlightBounce);

    // High-intensity metallic flash light positioned right at the active weapon's muzzle / energy core
    this.muzzleLight = new THREE.PointLight(0xffaa44, 0, 2.4, 1.6);
    this.muzzleLight.position.set(0.1, -0.08, -0.75);
    this.scene.add(this.muzzleLight);

    // 2. Transform Hierarchy
    this.rigRoot = new THREE.Group();
    this.recoilPivot = new THREE.Group();
    this.rigRoot.add(this.recoilPivot);
    this.scene.add(this.rigRoot);

    // 3. Build Procedural PBR Micro-Textures & Differentiated Materials
    this.initMaterials(maxAnisotropy);

    // 4. Build All 6 Detailed Polygonal 3D Weapons + Articulated Tactical Hands
    this.buildChainsaw();
    this.buildTacticalPistol();
    this.buildCombatShotgun();
    this.buildRotaryChaingun();
    this.buildPlasmaRifle();
    this.buildBfgCannon();

    // 5. Build Volumetric 3D Multi-Plane + Cone Muzzle Flash
    this.muzzleFlashGroup = this.buildVolumetricMuzzleFlash();
    this.muzzleFlashGroup.visible = false;
    this.recoilPivot.add(this.muzzleFlashGroup);

    // 6. Build Zero-Allocation 3D Shell Casing & Chainsaw Spark Pools
    this.casingGroup = new THREE.Group();
    this.scene.add(this.casingGroup);
    this.initShellCasingPool();

    this.sawSparkGroup = new THREE.Group();
    this.scene.add(this.sawSparkGroup);
    this.initSawSparkPool();

    this.setDisplayedWeapon(WeaponId.PISTOL);

    if (initialSettings) {
      this.applyGraphicsSettings(initialSettings);
    }
  }

  applyGraphicsSettings(settings: ControlSettings): void {
    const wantBasic =
      settings.graphicsPreset === 'low' || settings.materialQuality === 'basic';
    this.lowEffectsMode =
      settings.graphicsPreset === 'low' || settings.particleDensity === 'low';

    if (wantBasic !== this.useBasicMaterials) {
      this.useBasicMaterials = wantBasic;
      for (let i = 0; i < this.meshBindings.length; i++) {
        const b = this.meshBindings[i];
        b.mesh.material = wantBasic ? b.entry.basic : b.entry.pbr;
      }
    }
  }

  resize(width: number, height: number): void {
    const aspect = Math.max(0.25, width / Math.max(1, height));
    if (Math.abs(this.camera.aspect - aspect) > 0.001) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Updates weapon animations, real-time world lighting coupling, physical recoil, shell casings,
   * and renders the 3D viewmodel pass over the main framebuffer after `webgl.clearDepth()`.
   */
  render(
    webgl: THREE.WebGLRenderer,
    dt: number,
    elapsedSeconds: number,
    player: PlayerState,
    weaponState: WeaponRuntimeState,
    lightEnv: ViewmodelLightEnv
  ): void {
    // Advance independent shell casings & sparks even while lowering weapon
    const safeDt = dt > 0 && dt < 0.12 ? dt : 0;
    if (safeDt > 0) {
      this.updateShellCasings(safeDt);
      this.updateSawSparks(safeDt);
    }

    // Hide cleanly during Level 4 Boss Cinematic (switchOffset = 1) or when fully collapsed on death
    if (weaponState.switchOffset >= 0.99 || (player.isDead && weaponState.switchOffset >= 0.96)) {
      this.rigRoot.visible = false;
      this.muzzleLight.intensity = 0;
      if (this.hasActiveCasingsOrSparks()) {
        this.syncWorldLighting(lightEnv);
        webgl.render(this.scene, this.camera);
      }
      return;
    }

    this.rigRoot.visible = true;

    // 1. Ensure active weapon mesh is displayed
    if (weaponState.activeWeapon !== this.displayedWeapon) {
      this.setDisplayedWeapon(weaponState.activeWeapon);
      this.recoilPosZ = 0;
      this.recoilVelZ = 0;
      this.recoilPitch = 0;
      this.recoilPitchVel = 0;
      this.slideBlowback = 0;
      this.shotgunShellEjectedThisCycle = false;
    }

    // 2. Adapt viewmodel FOV subtly to ultrawide/portrait aspect & sprint boost without distorting hands
    const aspect = this.camera.aspect;
    const portraitComp = aspect < 1.15 ? (1.15 - aspect) * 14 : 0;
    const targetFov = 50 + portraitComp + player.fovBoost * 22;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // 3. Coupling with real sector lighting, emergency red strobes, broken fluorescents & nearby PointLights
    this.syncWorldLighting(lightEnv);

    // 4. Detect discrete shot discharge edges for crisp spring recoil impulse & 3D shell ejection
    this.detectAndTriggerShotEvents(weaponState);

    // 5. Update 60 FPS Camera Sway, Figure-8 Walk/Sprint Bobbing, Breathing, Switch Holster & Recoil
    this.updateRigKinematics(safeDt, elapsedSeconds, player, weaponState);

    // 6. Update Per-Weapon Mechanical Animations & Volumetric 3D Muzzle Flash / Core Lights
    this.updateWeaponMechanics(safeDt, elapsedSeconds, weaponState);

    // 7. Render 3D Viewmodel over cleared depth buffer
    webgl.render(this.scene, this.camera);
  }

  dispose(): void {
    for (let i = 0; i < this.ownedGeometries.length; i++) {
      this.ownedGeometries[i].dispose();
    }
    this.ownedGeometries.length = 0;

    for (let i = 0; i < this.dualMaterials.length; i++) {
      this.dualMaterials[i].pbr.dispose();
      this.dualMaterials[i].basic.dispose();
    }
    this.dualMaterials.length = 0;

    this.matPlasmaGlass.dispose();
    this.muzzleStarMat.dispose();
    this.muzzleConeMat.dispose();
    this.muzzleCoreMat.dispose();
    this.sawSparkMat.dispose();
    this.sawBloodMistMat.dispose();
    this.bfgArcMat.dispose();

    for (let i = 0; i < this.ownedTextures.length; i++) {
      this.ownedTextures[i].dispose();
    }
    this.ownedTextures.length = 0;
  }

  // ===========================================================================
  // REAL-TIME WORLD LIGHTING & DYNAMIC MUZZLE ILLUMINATION
  // ===========================================================================

  private syncWorldLighting(env: ViewmodelLightEnv): void {
    // Keep minimum tactical readability in pitch-black sectors while honoring blackout/strobe mood
    const baseLum = Math.max(0.08, env.sectorLum);

    this.hemiLight.color.copy(env.hemiSkyColor);
    this.hemiLight.groundColor.copy(env.hemiGroundColor);
    this.hemiLight.intensity = (0.36 + baseLum * 1.05) * ((env.tintR + env.tintG + env.tintB) / 3);

    this.keyLight.color.setRGB(
      Math.min(1.5, 0.88 * env.tintR),
      Math.min(1.5, 0.93 * env.tintG),
      Math.min(1.5, 1.0 * env.tintB)
    );
    this.keyLight.intensity = 0.24 + baseLum * 1.32;

    // Subtle warm bounce from player's tactical flashlight onto front metal bevels & sights
    this.flashlightBounce.intensity = env.flashlightPower * (0.48 + (1.0 - Math.min(1, baseLum)) * 0.42);

    // Closest 2 world lights (red klaxons, lava/acid, flying plasma/fireballs, broken fluorescents)
    if (env.nearLight1Active && env.nearLight1Intensity > 0.05) {
      this.envLight1.position.copy(env.nearLight1PosCam);
      this.envLight1.color.copy(env.nearLight1Color);
      this.envLight1.intensity = Math.min(5.5, env.nearLight1Intensity * 0.42);
    } else {
      this.envLight1.intensity = 0;
    }

    if (env.nearLight2Active && env.nearLight2Intensity > 0.05) {
      this.envLight2.position.copy(env.nearLight2PosCam);
      this.envLight2.color.copy(env.nearLight2Color);
      this.envLight2.intensity = Math.min(4.2, env.nearLight2Intensity * 0.34);
    } else {
      this.envLight2.intensity = 0;
    }
  }

  // ===========================================================================
  // SHOT DETECTION, 60 FPS SWAY/BOB/SWITCH KINEMATICS & MECHANICAL ANIMATIONS
  // ===========================================================================

  private setDisplayedWeapon(id: WeaponId): void {
    this.displayedWeapon = id;
    const allIds: WeaponId[] = [
      WeaponId.CHAINSAW,
      WeaponId.PISTOL,
      WeaponId.SHOTGUN,
      WeaponId.CHAINGUN,
      WeaponId.PLASMA,
      WeaponId.BFG
    ];
    for (let i = 0; i < allIds.length; i++) {
      const wid = allIds[i];
      const grp = this.weaponGroups[wid];
      if (grp) {
        grp.visible = wid === id;
      }
    }
  }

  private detectAndTriggerShotEvents(ws: WeaponRuntimeState): void {
    const justFired =
      ws.muzzleTimer > this.prevMuzzleTimer + 0.015 ||
      (ws.cooldownTimer > this.prevCooldownTimer + 0.03 && !ws.bfgCharging);

    if (justFired) {
      this.muzzleRollSeed = Math.random() * Math.PI * 2;
      this.muzzleScaleJitter = 0.88 + Math.random() * 0.28;
      const rollSign = Math.random() < 0.5 ? -1 : 1;

      switch (ws.activeWeapon) {
        case WeaponId.PISTOL:
          this.recoilVelZ = Math.max(this.recoilVelZ, 0.82);
          this.recoilPitchVel = Math.max(this.recoilPitchVel, 2.35);
          this.recoilRollVel += rollSign * 0.65;
          this.slideBlowback = 1.0;
          this.spawnShellCasing(WeaponId.PISTOL, false);
          break;
        case WeaponId.SHOTGUN:
          this.recoilVelZ = Math.max(this.recoilVelZ, 1.48);
          this.recoilPitchVel = Math.max(this.recoilPitchVel, 3.65);
          this.recoilRollVel += rollSign * 1.15;
          this.shotgunShellEjectedThisCycle = false;
          break;
        case WeaponId.CHAINGUN:
          this.recoilVelZ = Math.min(0.95, this.recoilVelZ + 0.55);
          this.recoilPitchVel = Math.min(1.6, this.recoilPitchVel + 0.95);
          this.recoilRollVel += (Math.random() - 0.5) * 1.35;
          this.chaingunSpinVel = 26.0;
          this.spawnShellCasing(WeaponId.CHAINGUN, false);
          break;
        case WeaponId.PLASMA:
          // Crisp dry electromagnetic rail kick
          this.recoilVelZ = Math.min(0.88, this.recoilVelZ + 0.62);
          this.recoilPitchVel = Math.min(1.35, this.recoilPitchVel + 0.82);
          this.recoilRollVel += (Math.random() - 0.5) * 0.55;
          this.slideBlowback = 1.0;
          break;
        case WeaponId.BFG:
          // Massive hydraulic dreadnought setback
          this.recoilVelZ = 1.95;
          this.recoilPitchVel = 4.1;
          this.recoilRollVel += rollSign * 1.45;
          this.slideBlowback = 1.0;
          break;
        case WeaponId.CHAINSAW:
          if (ws.sawCutting) {
            this.recoilVelZ = Math.min(0.35, this.recoilVelZ + 0.16);
          }
          break;
      }
    }

    this.prevMuzzleTimer = ws.muzzleTimer;
    this.prevCooldownTimer = ws.cooldownTimer;
  }

  private updateRigKinematics(
    dt: number,
    elapsedSeconds: number,
    player: PlayerState,
    ws: WeaponRuntimeState
  ): void {
    // Detect teleport / level reset so camera turn sway never snaps violently
    const movedSq =
      (player.x - this.prevPlayerX) * (player.x - this.prevPlayerX) +
      (player.y - this.prevPlayerY) * (player.y - this.prevPlayerY);
    if (!this.initializedPose || movedSq > 9.0) {
      this.initializedPose = true;
      this.prevPlayerAngle = player.angle;
      this.prevPlayerPitch = player.pitch;
      this.swayYaw = 0;
      this.swayPitch = 0;
      this.swayRoll = 0;
      this.verticalBobLag = 0;
    }
    this.prevPlayerX = player.x;
    this.prevPlayerY = player.y;

    // 1. Damped Weapon Sway from horizontal & vertical camera rotation
    let dAngle = player.angle - this.prevPlayerAngle;
    while (dAngle > Math.PI) dAngle -= Math.PI * 2;
    while (dAngle < -Math.PI) dAngle += Math.PI * 2;
    const dPitch = player.pitch - this.prevPlayerPitch;
    this.prevPlayerAngle = player.angle;
    this.prevPlayerPitch = player.pitch;

    if (dt > 0) {
      const swayImpulseYaw = Math.max(-0.085, Math.min(0.085, -dAngle * 0.55));
      const swayImpulsePitch = Math.max(-0.075, Math.min(0.075, -dPitch * 0.48));
      this.swayYaw += swayImpulseYaw;
      this.swayPitch += swayImpulsePitch;
      this.swayRoll += swayImpulseYaw * 0.72;

      this.swayYaw = Math.max(-0.095, Math.min(0.095, this.swayYaw));
      this.swayPitch = Math.max(-0.08, Math.min(0.08, this.swayPitch));
      this.swayRoll = Math.max(-0.09, Math.min(0.09, this.swayRoll));

      const damp = Math.exp(-13.5 * dt);
      this.swayYaw *= damp;
      this.swayPitch *= damp;
      this.swayRoll *= damp;

      // Smooth vertical inertia on jumps, drops & stairs
      const targetVertLag = Math.max(-0.032, Math.min(0.032, -player.vz * 0.0065 + player.viewZOffset * 0.09));
      this.verticalBobLag += (targetVertLag - this.verticalBobLag) * (1 - Math.exp(-15 * dt));

      // Sprint tuck blend (relaxes immediately while shooting)
      const isFiringNow = ws.muzzleTimer > 0 || ws.cooldownTimer > 0.12 || ws.bfgCharging || ws.sawCutting;
      const targetSprint = player.isSprinting && !isFiringNow && player.bobAmplitude > 0.01 ? 1.0 : 0.0;
      this.sprintBlend += (targetSprint - this.sprintBlend) * (1 - Math.exp(-9.5 * dt));

      // 2. Physical 3D Spring-Damper Recoil Integration
      const stiffnessZ = 185;
      const dampingZ = 23;
      const accZ = -stiffnessZ * this.recoilPosZ - dampingZ * this.recoilVelZ;
      this.recoilVelZ += accZ * dt;
      this.recoilPosZ += this.recoilVelZ * dt;
      this.recoilPosZ = Math.max(-0.012, Math.min(0.115, this.recoilPosZ));

      const stiffnessP = 165;
      const dampingP = 20;
      const accP = -stiffnessP * this.recoilPitch - dampingP * this.recoilPitchVel;
      this.recoilPitchVel += accP * dt;
      this.recoilPitch += this.recoilPitchVel * dt;
      this.recoilPitch = Math.max(-0.03, Math.min(0.32, this.recoilPitch));

      const accR = -150 * this.recoilRoll - 19 * this.recoilRollVel;
      this.recoilRollVel += accR * dt;
      this.recoilRoll += this.recoilRollVel * dt;

      this.slideBlowback = Math.max(0, this.slideBlowback - dt * 13.5);
    }

    // 3. Subtle Idle Breathing
    const breathX = Math.sin(elapsedSeconds * 1.35) * 0.0022;
    const breathY = Math.sin(elapsedSeconds * 2.15) * 0.0032;
    const breathPitch = Math.cos(elapsedSeconds * 2.15) * 0.0045;

    // 4. Organic Figure-8 Walk & Sprint Bobbing synchronized with player footsteps (`bobPhase`)
    const bobNorm = clamp01(player.bobAmplitude / 0.044);
    const fig8X = Math.cos(player.bobPhase) * 0.016 * bobNorm;
    const fig8Y = -Math.abs(Math.sin(player.bobPhase)) * 0.015 * bobNorm;
    const fig8Roll = -Math.cos(player.bobPhase) * 0.024 * bobNorm;
    const fig8Yaw = Math.cos(player.bobPhase) * 0.016 * bobNorm;

    // 5. Smooth Weapon Switch Lower/Raise Curve (`switchOffset` 0..1)
    const sw = clamp01(ws.switchOffset);
    const swEase = sw * sw * (3 - 2 * sw);
    const switchDropY = -swEase * 0.34;
    const switchBackZ = swEase * 0.11;
    const switchPitch = -swEase * 0.58;
    const switchRoll = swEase * 0.22;

    // Sprint tactical ready cant
    const sprintX = -0.022 * this.sprintBlend;
    const sprintY = -0.014 * this.sprintBlend;
    const sprintYaw = 0.11 * this.sprintBlend;
    const sprintPitch = -0.05 * this.sprintBlend;
    const sprintRoll = 0.07 * this.sprintBlend;

    this.rigRoot.position.set(
      breathX + fig8X + this.swayYaw * 0.38 + sprintX,
      breathY + fig8Y + this.verticalBobLag + this.swayPitch * 0.34 + switchDropY + sprintY,
      switchBackZ
    );
    this.rigRoot.rotation.set(
      breathPitch + this.swayPitch * 0.65 + switchPitch + sprintPitch,
      this.swayYaw * 0.82 + fig8Yaw + sprintYaw,
      fig8Roll + this.swayRoll + switchRoll + sprintRoll - player.deathTiltRad * 0.45,
      'YXZ'
    );

    // Apply 3D recoil + high-frequency mechanical vibration (Chainsaw / BFG Charge)
    let vibX = 0;
    let vibY = 0;
    let vibZ = 0;
    let vibRoll = 0;

    if (ws.activeWeapon === WeaponId.CHAINSAW) {
      const cutBoost = ws.sawCutting ? 4.2 : 1.0;
      vibX = Math.sin(elapsedSeconds * 67.0) * 0.0018 * cutBoost;
      vibY = Math.cos(elapsedSeconds * 83.0) * 0.0018 * cutBoost;
      vibZ = ws.sawCutting ? -0.024 + Math.sin(elapsedSeconds * 53.0) * 0.004 : 0;
      vibRoll = Math.sin(elapsedSeconds * 59.0) * 0.008 * cutBoost;
    } else if (ws.activeWeapon === WeaponId.BFG && ws.bfgCharging) {
      const chargeT = 1 - clamp01(ws.bfgChargeTimer / BFG_CHARGE_DURATION);
      const mag = 0.0015 + chargeT * 0.0065;
      vibX = Math.sin(elapsedSeconds * 91.0) * mag;
      vibY = Math.cos(elapsedSeconds * 107.0) * mag;
      vibRoll = Math.sin(elapsedSeconds * 79.0) * chargeT * 0.025;
    }

    this.recoilPivot.position.set(
      vibX,
      vibY + this.recoilPitch * 0.035,
      this.recoilPosZ + vibZ
    );
    this.recoilPivot.rotation.set(
      this.recoilPitch,
      0,
      this.recoilRoll + vibRoll,
      'YXZ'
    );
  }

  private updateWeaponMechanics(
    dt: number,
    elapsedSeconds: number,
    ws: WeaponRuntimeState
  ): void {
    const active = ws.activeWeapon;

    // 1. CHAINSAW: Continuously orbiting 3D chain cutter teeth around guide bar + cutting sparks/blood
    if (active === WeaponId.CHAINSAW) {
      const barStartZ = -0.34;
      const barLen = 0.44;
      const noseRadius = 0.038;
      const straightLen = barLen;
      const arcLen = Math.PI * noseRadius;
      const totalPerim = straightLen * 2 + arcLen;
      const chainOffset = (ws.sawBuzzPhase * 0.55) % 1;

      for (let i = 0; i < this.chainsawTeeth.length; i++) {
        const tooth = this.chainsawTeeth[i];
        let u = ((i / this.chainsawTeeth.length) + chainOffset) % 1;
        if (u < 0) u += 1;
        const s = u * totalPerim;

        let localY = 0;
        let localZ = 0;
        let pitchAngle = 0;

        if (s < straightLen) {
          // Top track advancing forward toward nose (-Z)
          localZ = barStartZ - s;
          localY = noseRadius;
          pitchAngle = 0;
        } else if (s < straightLen + arcLen) {
          // Semicircular nose sprocket turn
          const theta = ((s - straightLen) / arcLen) * Math.PI;
          localZ = barStartZ - straightLen - Math.sin(theta) * noseRadius;
          localY = Math.cos(theta) * noseRadius;
          pitchAngle = -theta;
        } else {
          // Bottom return track heading back toward motor (+Z)
          const backS = s - straightLen - arcLen;
          localZ = barStartZ - straightLen + backS;
          localY = -noseRadius;
          pitchAngle = Math.PI;
        }

        tooth.position.set(0, localY, localZ);
        tooth.rotation.set(pitchAngle, 0, 0);
      }

      if (this.chainsawChassisGroup) {
        this.chainsawChassisGroup.rotation.z = ws.sawCutting ? -0.18 : -0.11;
      }

      // Emit 3D sparks & dark blood droplets off the blade tip while actively cutting
      if (ws.sawCutting && dt > 0) {
        this.sawSparkTimer -= dt;
        if (this.sawSparkTimer <= 0) {
          this.sawSparkTimer = this.lowEffectsMode ? 0.045 : 0.018;
          this.spawnChainsawContactSparks();
        }
      }
    }

    // 2. TACTICAL PISTOL: Physical upper slide blowback exposing inner chrome barrel & trigger pull
    if (active === WeaponId.PISTOL && this.pistolSlideGroup) {
      const slideBack = Math.max(this.slideBlowback, clamp01(ws.recoil * 1.45)) * 0.056;
      this.pistolSlideGroup.position.z = slideBack;
      if (this.pistolTriggerMesh) {
        this.pistolTriggerMesh.rotation.x = -0.32 * clamp01(slideBack * 18);
      }
    }

    // 3. COMBAT SHOTGUN: Left-hand pump forend stroke synced to `pumpProgress` + 12ga shell ejection
    if (active === WeaponId.SHOTGUN && this.shotgunPumpGroup) {
      let rackT = 0;
      if (ws.pumpProgress > 0.01) {
        // Map cooldown curve into smooth out-and-back pump cycle [0 -> 1 -> 0]
        const cycle = clamp01((1.0 - ws.pumpProgress) / 0.86);
        rackT = Math.sin(cycle * Math.PI);

        if (cycle >= 0.34 && !this.shotgunShellEjectedThisCycle) {
          this.shotgunShellEjectedThisCycle = true;
          this.spawnShellCasing(WeaponId.SHOTGUN, true);
        }
      } else {
        this.shotgunShellEjectedThisCycle = false;
      }

      const pumpTravelZ = rackT * 0.096;
      this.shotgunPumpGroup.position.z = pumpTravelZ;
      if (this.shotgunBoltMesh) {
        this.shotgunBoltMesh.position.z = pumpTravelZ * 0.72;
      }

      const sgGroup = this.weaponGroups[WeaponId.SHOTGUN];
      if (sgGroup) {
        // Subtle tactile cant inward while racking the heavy action
        sgGroup.rotation.z = rackT * 0.095;
        sgGroup.rotation.x = rackT * 0.055;
      }
    }

    // 4. ROTARY CHAINGUN: Smooth 6-barrel rotation, jittering feed belt & thermal barrel glow (`heat`)
    if (active === WeaponId.CHAINGUN && this.chaingunBarrelCluster) {
      if (dt > 0) {
        if (ws.muzzleTimer > 0 || ws.cooldownTimer > 0.01) {
          this.chaingunSpinVel = Math.max(this.chaingunSpinVel, 25.0);
        } else {
          this.chaingunSpinVel *= Math.exp(-4.2 * dt);
        }
        this.chaingunSpinAngle = (this.chaingunSpinAngle + this.chaingunSpinVel * dt) % (Math.PI * 2);
      }
      const combinedSpin = this.chaingunSpinAngle + ws.spinPhase * Math.PI * 0.4;
      this.chaingunBarrelCluster.rotation.z = combinedSpin;

      // Feed belt link oscillation
      const beltWave = (combinedSpin * 1.8) % 1;
      for (let i = 0; i < this.chaingunBeltLinks.length; i++) {
        const link = this.chaingunBeltLinks[i];
        const t = (i + beltWave * 0.45) / this.chaingunBeltLinks.length;
        link.position.x = 0.068 + t * 0.115;
        link.position.y = -0.012 - Math.sin(t * Math.PI) * 0.022 - t * 0.032;
      }

      // Thermal orange-cherry barrel glow strictly driven by `ws.heat` (0 = cold steel)
      const heat = clamp01(ws.heat);
      const glow = heat * heat;
      this.tempColor.setRGB(glow * 1.0, glow * 0.28 * heat, glow * 0.04 * heat);
      this.matChaingunThermal.pbr.emissive.copy(this.tempColor);
      this.matChaingunThermal.pbr.emissiveIntensity = glow * 2.6;
      if (this.matChaingunThermal.basic instanceof THREE.MeshLambertMaterial) {
        this.matChaingunThermal.basic.emissive.copy(this.tempColor);
        this.matChaingunThermal.basic.emissiveIntensity = glow * 2.2;
      }
    }

    // 5. DOOM-3 PLASMA RIFLE: Contained cyan coil chamber reactive to `heat` + dry magnetic rail recoil
    if (active === WeaponId.PLASMA && this.plasmaCoreMesh) {
      const heat = clamp01(ws.heat + (ws.muzzleTimer > 0 ? 0.45 : 0));
      const hum = 0.72 + 0.14 * Math.sin(elapsedSeconds * 8.5) + heat * 1.25;

      this.matPlasmaCore.pbr.emissiveIntensity = hum * 1.65;
      if (this.matPlasmaCore.basic instanceof THREE.MeshBasicMaterial) {
        const c = Math.min(1, 0.45 + hum * 0.35);
        this.matPlasmaCore.basic.color.setRGB(0.12 * c, 0.82 * c, 1.0 * c);
      }
      this.matPlasmaRailGlow.pbr.emissiveIntensity = 0.45 + heat * 1.85;

      const railKick = this.slideBlowback * 0.028;
      this.plasmaUpperRail.position.z = railKick;
      this.plasmaLowerRail.position.z = railKick * 0.75;

      // Side radiator vents flare slightly open as plasma chamber heats up
      const ventFlare = heat * 0.012;
      this.plasmaLeftVent.position.x = -0.046 - ventFlare;
      this.plasmaRightVent.position.x = 0.046 + ventFlare;
      this.plasmaCoreMesh.rotation.z = elapsedSeconds * (2.2 + heat * 8.0);
    }

    // 6. BFG-X 9000: Brutalist heatsink fins open + emerald singularity core swells & vibrates on charge
    if (active === WeaponId.BFG && this.bfgCoreGroup) {
      const chargeT = ws.bfgCharging
        ? 1.0 - clamp01(ws.bfgChargeTimer / BFG_CHARGE_DURATION)
        : clamp01(ws.muzzleTimer * 4.5) * 0.5;

      const corePulse =
        1.0 +
        0.08 * Math.sin(elapsedSeconds * 6.2) +
        chargeT * (0.62 + 0.14 * Math.sin(elapsedSeconds * 54.0));
      this.bfgInnerSphere.scale.setScalar(corePulse);

      const spinRate = 1.6 + chargeT * 18.5;
      this.bfgGyroRingA.rotation.x += (dt > 0 ? dt : 0.016) * spinRate;
      this.bfgGyroRingA.rotation.y += (dt > 0 ? dt : 0.016) * spinRate * 0.7;
      this.bfgGyroRingB.rotation.y -= (dt > 0 ? dt : 0.016) * spinRate * 1.15;
      this.bfgGyroRingB.rotation.z += (dt > 0 ? dt : 0.016) * spinRate * 0.85;

      const coreEmissive = 1.35 + chargeT * 3.8;
      this.matBfgCore.pbr.emissiveIntensity = coreEmissive;
      this.matBfgVents.pbr.emissiveIntensity = 0.55 + chargeT * 2.9;

      // Spread open the 4 brutalist heatsink jaws during charge & discharge
      const finAngle = chargeT * 0.24 + this.slideBlowback * 0.16;
      const finDirs: readonly [number, number][] = [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1]
      ];
      for (let i = 0; i < this.bfgHeatsinkFins.length; i++) {
        const fin = this.bfgHeatsinkFins[i];
        const [sx, sy] = finDirs[i];
        fin.rotation.y = -sx * finAngle * 0.75;
        fin.rotation.x = sy * finAngle * 0.65;
      }

      // Flashing plasma arcs bridging core to open containment rails during charge
      for (let i = 0; i < this.bfgEnergyArcs.length; i++) {
        const arc = this.bfgEnergyArcs[i];
        if (chargeT > 0.12) {
          arc.visible = ((Math.floor(elapsedSeconds * 38) + i) & 1) === 0;
          arc.rotation.z = (i * Math.PI * 0.5) + Math.sin(elapsedSeconds * 43 + i * 2.1) * 0.35;
          arc.scale.setScalar(0.75 + chargeT * 0.55);
        } else {
          arc.visible = false;
        }
      }
    }

    // 7. Volumetric 3D Muzzle Flash & Instantaneous Gunmetal Muzzle PointLight
    this.updateMuzzleFlashAndCoreLight(elapsedSeconds, ws);
  }

  private updateMuzzleFlashAndCoreLight(
    elapsedSeconds: number,
    ws: WeaponRuntimeState
  ): void {
    const active = ws.activeWeapon;
    const anchor = this.muzzleAnchors[active];

    if (active === WeaponId.CHAINSAW) {
      this.muzzleFlashGroup.visible = false;
      if (ws.sawCutting) {
        const flicker = 0.55 + 0.45 * Math.sin(elapsedSeconds * 74.0);
        this.muzzleLight.position.copy(anchor);
        this.muzzleLight.color.setHex(0xff7b24);
        this.muzzleLight.intensity = 3.2 * flicker;
      } else {
        this.muzzleLight.intensity = 0;
      }
      return;
    }

    if (active === WeaponId.BFG && ws.bfgCharging) {
      this.muzzleFlashGroup.visible = false;
      const chargeT = 1.0 - clamp01(ws.bfgChargeTimer / BFG_CHARGE_DURATION);
      const pulse = 0.8 + 0.2 * Math.sin(elapsedSeconds * 48.0);
      this.muzzleLight.position.set(0.12, -0.11, -0.58);
      this.muzzleLight.color.setHex(0x28ff68);
      this.muzzleLight.intensity = (1.2 + chargeT * 6.8) * pulse;
      return;
    }

    if (ws.muzzleTimer > 0.001) {
      const maxDur = active === WeaponId.BFG ? 0.18 : 0.075;
      const flashAlpha = clamp01(ws.muzzleTimer / maxDur);

      this.muzzleFlashGroup.visible = true;
      this.muzzleFlashGroup.position.copy(anchor);
      this.muzzleFlashGroup.rotation.z = this.muzzleRollSeed;

      let baseScale = 1.0;
      let starHex = 0xffaa38;
      let coreHex = 0xfff6d6;
      let lightHex = 0xffa844;
      let peakLight = 6.5;

      switch (active) {
        case WeaponId.PISTOL:
          baseScale = 0.72;
          starHex = 0xff9e2c;
          coreHex = 0xfff4d2;
          lightHex = 0xffaa48;
          peakLight = 5.4;
          break;
        case WeaponId.SHOTGUN:
          baseScale = 1.28;
          starHex = 0xff8c22;
          coreHex = 0xfff7dc;
          lightHex = 0xff9c38;
          peakLight = 8.5;
          break;
        case WeaponId.CHAINGUN:
          baseScale = 1.05;
          starHex = 0xffa030;
          coreHex = 0xfff6d8;
          lightHex = 0xffa642;
          peakLight = 7.2;
          break;
        case WeaponId.PLASMA:
          baseScale = 0.96;
          starHex = 0x18c8ff;
          coreHex = 0xdffcff;
          lightHex = 0x2ad4ff;
          peakLight = 7.0;
          break;
        case WeaponId.BFG:
          baseScale = 1.85;
          starHex = 0x22ff62;
          coreHex = 0xe8ffef;
          lightHex = 0x32ff6e;
          peakLight = 12.5;
          break;
      }

      const s = baseScale * this.muzzleScaleJitter * (0.65 + 0.45 * flashAlpha);
      this.muzzleFlashGroup.scale.set(s, s, s * 1.18);

      this.muzzleStarMat.color.setHex(starHex);
      this.muzzleStarMat.opacity = flashAlpha * 0.95;
      this.muzzleConeMat.color.setHex(starHex);
      this.muzzleConeMat.opacity = flashAlpha * 0.82;
      this.muzzleCoreMat.color.setHex(coreHex);
      this.muzzleCoreMat.opacity = Math.min(1, flashAlpha * 1.15);

      this.muzzleLight.position.copy(anchor);
      this.muzzleLight.position.z += 0.08;
      this.muzzleLight.color.setHex(lightHex);
      this.muzzleLight.intensity = peakLight * flashAlpha;
    } else {
      this.muzzleFlashGroup.visible = false;

      // Subtle idle core spill on Plasma & BFG metal chassis
      if (active === WeaponId.PLASMA) {
        this.muzzleLight.position.set(0.11, -0.09, -0.54);
        this.muzzleLight.color.setHex(0x1cbfff);
        this.muzzleLight.intensity = 0.45 + ws.heat * 1.1;
      } else if (active === WeaponId.BFG) {
        this.muzzleLight.position.set(0.12, -0.11, -0.58);
        this.muzzleLight.color.setHex(0x20ff5a);
        this.muzzleLight.intensity = 0.65;
      } else {
        this.muzzleLight.intensity = 0;
      }
    }
  }

  // ===========================================================================
  // 3D SPINNING SHELL CASINGS & CHAINSAW SPARKS (ZERO-ALLOCATION POOLS)
  // ===========================================================================

  private initShellCasingPool(): void {
    const brassGeo = this.trackGeo(new THREE.CylinderGeometry(0.0052, 0.0052, 0.022, 8));
    brassGeo.rotateX(Math.PI * 0.5);

    const sgHullGeo = this.trackGeo(new THREE.CylinderGeometry(0.0092, 0.0092, 0.036, 8));
    sgHullGeo.rotateX(Math.PI * 0.5);
    const sgBaseGeo = this.trackGeo(new THREE.CylinderGeometry(0.0098, 0.0098, 0.012, 8));
    sgBaseGeo.rotateX(Math.PI * 0.5);
    sgBaseGeo.translate(0, 0, 0.021);

    for (let i = 0; i < MAX_SHELL_CASINGS; i++) {
      const brassMesh = this.createBoundMesh(brassGeo, this.matBrass);
      brassMesh.visible = false;
      this.casingGroup.add(brassMesh);

      const shotgunGroup = new THREE.Group();
      shotgunGroup.visible = false;
      const hull = this.createBoundMesh(sgHullGeo, this.matShotgunHull);
      const rim = this.createBoundMesh(sgBaseGeo, this.matBrass);
      shotgunGroup.add(hull, rim);
      this.casingGroup.add(shotgunGroup);

      this.casingPool.push({
        active: false,
        isShotgun: false,
        life: 0,
        maxLife: 0.65,
        px: 0,
        py: 0,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        brassMesh,
        shotgunGroup
      });
    }
  }

  private spawnShellCasing(weaponId: WeaponId, isShotgun: boolean): void {
    if (this.lowEffectsMode) return;
    const anchor = this.ejectAnchors[weaponId];
    if (!anchor) return;

    const slot = this.casingPool[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % MAX_SHELL_CASINGS;

    slot.active = true;
    slot.isShotgun = isShotgun;
    slot.maxLife = isShotgun ? 0.72 : 0.52;
    slot.life = slot.maxLife;

    // Start at weapon's ejection port including current rig offset
    slot.px = anchor.x + this.rigRoot.position.x;
    slot.py = anchor.y + this.rigRoot.position.y;
    slot.pz = anchor.z + this.rigRoot.position.z + this.recoilPosZ;

    slot.vx = (isShotgun ? 0.72 : 0.98) + Math.random() * 0.36;
    slot.vy = (isShotgun ? 0.58 : 0.74) + Math.random() * 0.32;
    slot.vz = 0.22 + Math.random() * 0.35;

    slot.rx = Math.random() * Math.PI;
    slot.ry = Math.random() * Math.PI;
    slot.rz = Math.random() * Math.PI;
    slot.vrx = (Math.random() - 0.5) * 28;
    slot.vry = 16 + Math.random() * 18;
    slot.vrz = (Math.random() - 0.5) * 24;

    slot.brassMesh.visible = !isShotgun;
    slot.shotgunGroup.visible = isShotgun;
  }

  private updateShellCasings(dt: number): void {
    for (let i = 0; i < MAX_SHELL_CASINGS; i++) {
      const c = this.casingPool[i];
      if (!c.active) continue;

      c.life -= dt;
      if (c.life <= 0 || c.py < -0.65) {
        c.active = false;
        c.brassMesh.visible = false;
        c.shotgunGroup.visible = false;
        continue;
      }

      c.vy -= 4.2 * dt;
      c.px += c.vx * dt;
      c.py += c.vy * dt;
      c.pz += c.vz * dt;
      c.rx += c.vrx * dt;
      c.ry += c.vry * dt;
      c.rz += c.vrz * dt;

      const target = c.isShotgun ? c.shotgunGroup : c.brassMesh;
      target.position.set(c.px, c.py, c.pz);
      target.rotation.set(c.rx, c.ry, c.rz);
    }
  }

  private initSawSparkPool(): void {
    const sparkGeo = this.trackGeo(new THREE.PlaneGeometry(0.052, 0.01));
    const dropGeo = this.trackGeo(new THREE.PlaneGeometry(0.022, 0.022));

    for (let i = 0; i < MAX_SAW_SPARKS; i++) {
      const isBlood = i % 3 === 0;
      const mesh = new THREE.Mesh(
        isBlood ? dropGeo : sparkGeo,
        isBlood ? this.sawBloodMistMat : this.sawSparkMat
      );
      mesh.visible = false;
      this.sawSparkGroup.add(mesh);

      this.sawSparkPool.push({
        active: false,
        isBlood,
        life: 0,
        maxLife: 0.16,
        px: 0,
        py: 0,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        mesh
      });
    }
  }

  private spawnChainsawContactSparks(): void {
    const count = this.lowEffectsMode ? 1 : 2;
    const base = this.muzzleAnchors[WeaponId.CHAINSAW];

    for (let n = 0; n < count; n++) {
      const s = this.sawSparkPool[this.sawSparkCursor];
      this.sawSparkCursor = (this.sawSparkCursor + 1) % MAX_SAW_SPARKS;

      s.active = true;
      s.maxLife = s.isBlood ? 0.18 : 0.13;
      s.life = s.maxLife;
      s.px = base.x + (Math.random() - 0.5) * 0.04;
      s.py = base.y + (Math.random() - 0.5) * 0.04;
      s.pz = base.z + (Math.random() - 0.5) * 0.05;

      s.vx = -0.35 + Math.random() * 1.45;
      s.vy = 0.25 + Math.random() * 1.25;
      s.vz = 0.65 + Math.random() * 1.4;
      s.mesh.visible = true;
    }
  }

  private updateSawSparks(dt: number): void {
    for (let i = 0; i < MAX_SAW_SPARKS; i++) {
      const s = this.sawSparkPool[i];
      if (!s.active) continue;

      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }

      s.vy -= 3.8 * dt;
      s.px += s.vx * dt;
      s.py += s.vy * dt;
      s.pz += s.vz * dt;

      s.mesh.position.set(s.px, s.py, s.pz);
      s.mesh.rotation.z = Math.atan2(s.vy, s.vx);
      const scale = Math.max(0.25, s.life / s.maxLife);
      s.mesh.scale.setScalar(scale);
    }
  }

  private hasActiveCasingsOrSparks(): boolean {
    for (let i = 0; i < MAX_SHELL_CASINGS; i++) {
      if (this.casingPool[i].active) return true;
    }
    for (let i = 0; i < MAX_SAW_SPARKS; i++) {
      if (this.sawSparkPool[i].active) return true;
    }
    return false;
  }

  // ===========================================================================
  // PROCEDURAL PBR MICRO-DETAIL TEXTURES & INDUSTRIAL HORROR MATERIALS
  // ===========================================================================

  private initMaterials(maxAnisotropy: number): void {
    const size = 64;
    const metalAlbedo = new Uint8Array(size * size * 4);
    const metalBump = new Uint8Array(size * size * 4);
    const metalRough = new Uint8Array(size * size * 4);
    const polyAlbedo = new Uint8Array(size * size * 4);
    const polyBump = new Uint8Array(size * size * 4);

    for (let y = 0; y < size; y++) {
      const rowNoise = hash2D(0, y, 911);
      for (let x = 0; x < size; x++) {
        const o = (y * size + x) * 4;
        const nFine = hash2D(x, y, 107);
        const nScratch = hash2D(x >> 2, y, 313);
        const streak = rowNoise * 0.52 + nScratch * 0.32 + nFine * 0.16;

        // Brushed gunmetal grain with subtle edge wear & oil variation
        const mLum = clampByte(178 + (streak - 0.5) * 68);
        metalAlbedo[o] = mLum;
        metalAlbedo[o + 1] = clampByte(mLum + 2);
        metalAlbedo[o + 2] = clampByte(mLum + 6);
        metalAlbedo[o + 3] = 255;

        const mBump = clampByte(120 + (streak - 0.5) * 110);
        metalBump[o] = mBump;
        metalBump[o + 1] = mBump;
        metalBump[o + 2] = mBump;
        metalBump[o + 3] = 255;

        const rVal = clampByte(128 + (0.5 - streak) * 85);
        metalRough[o] = rVal;
        metalRough[o + 1] = rVal;
        metalRough[o + 2] = 235;
        metalRough[o + 3] = 255;

        // Tactical stippled polymer & ballistic glove weave
        const weave = ((x + y) & 1) * 0.38 + nFine * 0.62;
        const pLum = clampByte(182 + (weave - 0.5) * 48);
        polyAlbedo[o] = pLum;
        polyAlbedo[o + 1] = pLum;
        polyAlbedo[o + 2] = pLum;
        polyAlbedo[o + 3] = 255;

        const pBump = clampByte(110 + weave * 120);
        polyBump[o] = pBump;
        polyBump[o + 1] = pBump;
        polyBump[o + 2] = pBump;
        polyBump[o + 3] = 255;
      }
    }

    const makeTex = (data: Uint8Array, srgb: boolean, repeat: number): THREE.DataTexture => {
      const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat, repeat);
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = maxAnisotropy;
      tex.needsUpdate = true;
      this.ownedTextures.push(tex);
      return tex;
    };

    const gunMap = makeTex(metalAlbedo, true, 2);
    const gunBump = makeTex(metalBump, false, 2);
    const gunRough = makeTex(metalRough, false, 2);
    const polyMap = makeTex(polyAlbedo, true, 4);
    const polyBumpTex = makeTex(polyBump, false, 4);

    const regMat = (
      colorHex: number,
      metalness: number,
      roughness: number,
      isPolymer: boolean,
      bumpScale: number,
      emissiveHex = 0x000000,
      emissiveIntensity = 0
    ): DualMaterialEntry => {
      const pbr = new THREE.MeshStandardMaterial({
        color: colorHex,
        map: isPolymer ? polyMap : gunMap,
        bumpMap: isPolymer ? polyBumpTex : gunBump,
        bumpScale,
        roughnessMap: isPolymer ? null : gunRough,
        metalness,
        roughness,
        emissive: emissiveHex,
        emissiveIntensity
      });

      const basic =
        emissiveIntensity > 1.35
          ? new THREE.MeshBasicMaterial({ color: emissiveHex || colorHex })
          : new THREE.MeshLambertMaterial({
              color: colorHex,
              map: isPolymer ? polyMap : gunMap,
              emissive: emissiveHex,
              emissiveIntensity: emissiveIntensity * 0.85
            });

      const entry: DualMaterialEntry = { pbr, basic };
      this.dualMaterials.push(entry);
      return entry;
    };

    this.matBluedSteel = regMat(0x2a3038, 0.88, 0.36, false, 0.005);
    this.matHeavyIron = regMat(0x3a4048, 0.82, 0.46, false, 0.007);
    this.matDarkTitanium = regMat(0x1f242b, 0.84, 0.42, false, 0.005);
    this.matMachinedChrome = regMat(0x8a94a0, 0.94, 0.24, false, 0.003);
    this.matHazardOchre = regMat(0x7d5820, 0.44, 0.62, false, 0.007);
    this.matCopperCoil = regMat(0x8c522e, 0.88, 0.32, false, 0.005);
    this.matMattePolymer = regMat(0x171a1f, 0.06, 0.88, true, 0.007);
    this.matGloveFabric = regMat(0x20252c, 0.04, 0.91, true, 0.008);
    this.matGloveLeather = regMat(0x141619, 0.06, 0.76, true, 0.005);
    this.matUacArmor = regMat(0x2d362e, 0.56, 0.50, false, 0.006);
    this.matBrass = regMat(0xc49a45, 0.90, 0.28, false, 0.003);
    this.matShotgunHull = regMat(0x74181c, 0.08, 0.74, true, 0.004);
    this.matBloodiedSteel = regMat(0x4a1618, 0.42, 0.32, false, 0.008);
    this.matTritium = regMat(0x2aff70, 0.1, 0.2, false, 0, 0x2eff78, 1.9);

    this.matChaingunThermal = regMat(0x2e343d, 0.88, 0.36, false, 0.005, 0x000000, 0);
    this.matPlasmaCore = regMat(0x26d8ff, 0.15, 0.18, false, 0, 0x12b8ff, 1.55);
    this.matPlasmaRailGlow = regMat(0x1f3a48, 0.65, 0.3, false, 0.003, 0x14b4ff, 0.65);
    this.matBfgCore = regMat(0x2aff68, 0.1, 0.15, false, 0, 0x18ff56, 1.65);
    this.matBfgVents = regMat(0x1d3826, 0.6, 0.34, false, 0.004, 0x16f050, 0.65);

    this.matPlasmaGlass = new THREE.MeshStandardMaterial({
      color: 0x8ce8ff,
      metalness: 0.18,
      roughness: 0.12,
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    });

    // Procedural Radial / Flame Volumetric Muzzle Flash Texture (64x64 RGBA)
    const flashData = new Uint8Array(size * size * 4);
    const sparkData = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const nx = (x / (size - 1)) * 2 - 1;
        const o = (y * size + x) * 4;

        const r = Math.hypot(nx, ny);
        const ang = Math.atan2(ny, nx);
        const spikes =
          0.72 +
          0.18 * Math.cos(ang * 5.0) +
          0.12 * Math.sin(ang * 9.0 + 1.1);
        const falloff = clamp01(1.0 - r / Math.max(0.25, spikes));
        const alpha = Math.pow(falloff, 1.85);
        const coreBoost = clamp01(1.0 - r * 2.3);

        flashData[o] = clampByte(215 + coreBoost * 40);
        flashData[o + 1] = clampByte(190 + coreBoost * 65);
        flashData[o + 2] = clampByte(155 + coreBoost * 100);
        flashData[o + 3] = clampByte(alpha * 255);

        // Tapered incandescent needle streak for sparks & BFG arcs
        const taperX = clamp01(1.0 - Math.abs(nx));
        const taperY = clamp01(1.0 - Math.abs(ny) / Math.max(0.12, taperX * 0.85));
        const spA = Math.pow(taperX * taperY, 1.4);
        sparkData[o] = 255;
        sparkData[o + 1] = clampByte(210 + taperY * 45);
        sparkData[o + 2] = clampByte(145 + taperY * 110);
        sparkData[o + 3] = clampByte(spA * 255);
      }
    }

    const flashTex = new THREE.DataTexture(flashData, size, size, THREE.RGBAFormat);
    flashTex.colorSpace = THREE.SRGBColorSpace;
    flashTex.wrapS = THREE.ClampToEdgeWrapping;
    flashTex.wrapT = THREE.ClampToEdgeWrapping;
    flashTex.magFilter = THREE.LinearFilter;
    flashTex.minFilter = THREE.LinearFilter;
    flashTex.needsUpdate = true;
    this.ownedTextures.push(flashTex);

    const sparkTex = new THREE.DataTexture(sparkData, size, size, THREE.RGBAFormat);
    sparkTex.colorSpace = THREE.SRGBColorSpace;
    sparkTex.wrapS = THREE.ClampToEdgeWrapping;
    sparkTex.wrapT = THREE.ClampToEdgeWrapping;
    sparkTex.magFilter = THREE.LinearFilter;
    sparkTex.minFilter = THREE.LinearFilter;
    sparkTex.needsUpdate = true;
    this.ownedTextures.push(sparkTex);

    this.muzzleStarMat = new THREE.MeshBasicMaterial({
      map: flashTex,
      color: 0xffa030,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.muzzleConeMat = new THREE.MeshBasicMaterial({
      map: flashTex,
      color: 0xff9224,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.muzzleCoreMat = new THREE.MeshBasicMaterial({
      map: flashTex,
      color: 0xfff8e2,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.sawSparkMat = new THREE.MeshBasicMaterial({
      map: sparkTex,
      color: 0xffa838,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.sawBloodMistMat = new THREE.MeshBasicMaterial({
      map: flashTex,
      color: 0x4c0508,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.bfgArcMat = new THREE.MeshBasicMaterial({
      map: sparkTex,
      color: 0x58ff8a,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.ownedGeometries.push(geo);
    return geo;
  }

  private createBoundMesh(geo: THREE.BufferGeometry, entry: DualMaterialEntry): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, this.useBasicMaterials ? entry.basic : entry.pbr);
    this.meshBindings.push({ mesh, entry });
    return mesh;
  }

  /** Creates a chamfered 8-sided octagonal prism oriented along Z (length = lenZ) for machined receivers */
  private addOctagonalPrism(
    parent: THREE.Object3D,
    radiusX: number,
    radiusY: number,
    lenZ: number,
    x: number,
    y: number,
    z: number,
    mat: DualMaterialEntry
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.CylinderGeometry(1, 1, lenZ, 8));
    geo.rotateY(Math.PI / 8);
    geo.rotateX(Math.PI * 0.5);
    geo.scale(radiusX, radiusY, 1);
    const m = this.createBoundMesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  private addBox(
    parent: THREE.Object3D,
    sx: number,
    sy: number,
    sz: number,
    x: number,
    y: number,
    z: number,
    mat: DualMaterialEntry,
    rx = 0,
    ry = 0,
    rz = 0
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.BoxGeometry(sx, sy, sz));
    const m = this.createBoundMesh(geo, mat);
    m.position.set(x, y, z);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      m.rotation.set(rx, ry, rz);
    }
    parent.add(m);
    return m;
  }

  private addCylinderZ(
    parent: THREE.Object3D,
    rFront: number,
    rBack: number,
    lenZ: number,
    segs: number,
    x: number,
    y: number,
    z: number,
    mat: DualMaterialEntry
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.CylinderGeometry(rFront, rBack, lenZ, segs));
    geo.rotateX(Math.PI * 0.5);
    const m = this.createBoundMesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  /** Appends machined 3D Picatinny rail lugs along Z */
  private addPicatinnyRail(
    parent: THREE.Object3D,
    x: number,
    y: number,
    zCenter: number,
    length: number,
    width: number,
    lugCount: number,
    isBottom = false
  ): void {
    const dir = isBottom ? -1 : 1;
    this.addBox(parent, width, 0.005, length, x, y, zCenter, this.matDarkTitanium);
    const step = length / Math.max(1, lugCount);
    const lugGeo = this.trackGeo(new THREE.BoxGeometry(width * 1.12, 0.0045, step * 0.56));
    for (let i = 0; i < lugCount; i++) {
      const lz = zCenter - length * 0.5 + step * (i + 0.5);
      const lug = this.createBoundMesh(lugGeo, this.matBluedSteel);
      lug.position.set(x, y + dir * 0.0042, lz);
      parent.add(lug);
    }
  }

  // ===========================================================================
  // ARTICULATED TACTICAL HANDS & UAC FOREARM VAMBRACES
  // ===========================================================================

  /**
   * Builds an anatomical gloved tactical hand + armored UAC forearm vambrace.
   * Local origin `(0, 0, 0)` sits at the center of the palm grip so it anchors cleanly onto any handle!
   */
  private buildTacticalArm(side: 'left' | 'right', pose: ArmGripPose): THREE.Group {
    const s = side === 'right' ? 1 : -1;
    const arm = new THREE.Group();

    // 1. Gloved Palm & Dorsal Hand Block
    this.addBox(arm, 0.056, 0.064, 0.066, 0, 0, 0.012, this.matGloveFabric);
    // Leather padded inner palm
    this.addBox(arm, 0.014, 0.056, 0.056, -s * 0.024, -0.002, 0.01, this.matGloveLeather);
    // Beveled armored tactical knuckle plate on outer back of hand
    this.addBox(arm, 0.015, 0.054, 0.044, s * 0.027, 0.006, -0.002, this.matUacArmor, 0, 0, -s * 0.08);

    // 2. Articulated 2-Segment Thumb
    const thumbGroup = new THREE.Group();
    thumbGroup.position.set(-s * 0.012, 0.032, -0.006);
    if (pose === 'pistol_support') {
      // Thumbs-forward tactical pistol lock
      this.addBox(thumbGroup, 0.017, 0.018, 0.034, 0, 0.006, -0.016, this.matGloveFabric, 0.12, 0, 0);
      this.addBox(thumbGroup, 0.015, 0.016, 0.026, -s * 0.003, 0.008, -0.042, this.matGloveLeather, 0.05, 0, 0);
    } else if (pose === 'forend_cradle') {
      // Thumb wrapping up left side of shotgun pump / plasma forend
      this.addBox(thumbGroup, 0.018, 0.028, 0.022, s * 0.012, 0.014, -0.008, this.matGloveFabric, 0.25, 0, -s * 0.35);
      this.addBox(thumbGroup, 0.015, 0.024, 0.018, s * 0.018, 0.032, -0.016, this.matGloveLeather, 0.35, 0, -s * 0.55);
    } else {
      // Standard wrapped grip thumb locking over top/side of handle
      this.addBox(thumbGroup, 0.018, 0.019, 0.03, -s * 0.008, 0.006, -0.014, this.matGloveFabric, 0.18, -s * 0.38, 0);
      this.addBox(thumbGroup, 0.015, 0.016, 0.024, -s * 0.022, 0.002, -0.03, this.matGloveLeather, 0.22, -s * 0.72, 0);
    }
    arm.add(thumbGroup);

    // 3. Four Distinct Articulated Fingers (Index, Middle, Ring, Pinky)
    for (let f = 0; f < 4; f++) {
      const fy = 0.022 - f * 0.015;
      const lenScale = f === 0 ? 0.96 : f === 1 ? 1.04 : f === 2 ? 0.98 : 0.84;

      if (f === 0 && (pose === 'pistol_main' || pose === 'rifle_trigger')) {
        // Trigger index finger extending forward onto trigger blade
        this.addBox(
          arm,
          0.016,
          0.013,
          0.034 * lenScale,
          s * 0.008,
          fy + 0.004,
          -0.032,
          this.matGloveFabric,
          0,
          -s * 0.18,
          0
        );
        this.addBox(
          arm,
          0.014,
          0.012,
          0.024 * lenScale,
          -s * 0.006,
          fy + 0.003,
          -0.052,
          this.matGloveLeather,
          0,
          -s * 0.68,
          0
        );
      } else {
        // Curled grip fingers wrapping tightly around grip/forend
        this.addBox(
          arm,
          0.024,
          0.013,
          0.028 * lenScale,
          -s * 0.006,
          fy,
          -0.028,
          this.matGloveFabric,
          0,
          -s * 0.48,
          0
        );
        this.addBox(
          arm,
          0.024 * lenScale,
          0.012,
          0.018,
          -s * 0.022,
          fy,
          -0.032,
          this.matGloveLeather,
          0,
          0,
          0
        );
      }
    }

    // 4. Wrist Cuff & Armored UAC Forearm Exo-Vambrace extending back toward player elbow
    const wrist = new THREE.Group();
    wrist.position.set(s * 0.006, -0.008, 0.048);
    if (pose === 'forend_cradle') {
      wrist.rotation.set(0.32, s * 0.24, -s * 0.42);
    } else if (pose === 'top_bar') {
      wrist.rotation.set(-0.22, s * 0.34, s * 0.36);
    } else if (pose === 'side_brace') {
      wrist.rotation.set(0.18, s * 0.32, -s * 0.25);
    } else if (pose === 'pistol_support') {
      wrist.rotation.set(0.24, s * 0.36, -s * 0.18);
    } else {
      wrist.rotation.set(0.22, -s * 0.12, s * 0.08);
    }

    // Polymer wrist strap + metal clasp
    this.addOctagonalPrism(wrist, 0.033, 0.036, 0.032, 0, 0, 0.012, this.matMattePolymer);
    this.addBox(wrist, 0.014, 0.024, 0.022, s * 0.031, 0.005, 0.012, this.matHeavyIron);

    // Tapered UAC armored gauntlet sleeve
    this.addOctagonalPrism(wrist, 0.041, 0.045, 0.24, s * 0.008, -0.012, 0.145, this.matGloveFabric);
    this.addOctagonalPrism(wrist, 0.044, 0.034, 0.19, s * 0.014, 0.006, 0.142, this.matUacArmor);
    // Recessed titanium structural ribs on forearm gauntlet
    this.addBox(wrist, 0.014, 0.042, 0.16, s * 0.038, 0.002, 0.14, this.matBluedSteel);
    this.addBox(wrist, 0.028, 0.012, 0.045, s * 0.014, 0.038, 0.095, this.matHeavyIron);

    arm.add(wrist);
    return arm;
  }

  // ===========================================================================
  // WEAPON 1: HEAVY INDUSTRIAL BREACH CHAINSAW
  // ===========================================================================

  private buildChainsaw(): void {
    const root = new THREE.Group();
    // Angled across lower-right chest into center cutting zone
    root.position.set(0.11, -0.175, -0.14);
    root.rotation.set(0.05, 0.15, -0.11);

    const chassis = new THREE.Group();
    this.chainsawChassisGroup = chassis;
    root.add(chassis);

    // Heavy asymmetric cast-iron motor block & ochre UAC industrial cowling
    this.addOctagonalPrism(chassis, 0.072, 0.076, 0.22, 0.02, -0.01, -0.18, this.matHeavyIron);
    this.addBox(chassis, 0.115, 0.078, 0.165, 0.018, 0.024, -0.175, this.matHazardOchre);
    this.addBox(chassis, 0.128, 0.034, 0.185, 0.02, -0.046, -0.18, this.matDarkTitanium);

    // Cylinder head cooling fins & spark plug boot on top-right
    for (let f = 0; f < 5; f++) {
      this.addBox(
        chassis,
        0.076,
        0.0045,
        0.064,
        0.038,
        0.066 + f * 0.0085,
        -0.155,
        this.matBluedSteel
      );
    }
    // Exhaust muffler cage & dark soot port on left side
    this.addBox(chassis, 0.034, 0.058, 0.078, -0.052, 0.004, -0.225, this.matDarkTitanium);
    this.addCylinderZ(chassis, 0.012, 0.012, 0.028, 8, -0.064, 0.018, -0.24, this.matBluedSteel);
    // Pull-cord recoil starter housing & oil cap on right
    this.addCylinderZ(chassis, 0.044, 0.048, 0.024, 10, 0.078, -0.005, -0.17, this.matHazardOchre);
    this.addCylinderZ(chassis, 0.016, 0.016, 0.018, 8, 0.062, 0.046, -0.095, this.matMattePolymer);

    // Front hand-guard shield plate before the blade
    this.addBox(chassis, 0.118, 0.092, 0.012, -0.005, 0.055, -0.282, this.matMattePolymer, -0.18, 0, 0);

    // Heavy Steel Guide Bar (`espada metálica`) with blood/grime-stained nose & sprocket rivets
    const barGroup = new THREE.Group();
    barGroup.position.set(-0.014, -0.004, 0);
    chassis.add(barGroup);

    this.addBox(barGroup, 0.011, 0.068, 0.44, 0, 0, -0.51, this.matMachinedChrome);
    this.addBox(barGroup, 0.013, 0.036, 0.36, 0, 0, -0.49, this.matBluedSteel);
    // Rounded nose sprocket disc stained with dark arterial gore
    const noseGeo = this.trackGeo(new THREE.CylinderGeometry(0.034, 0.034, 0.012, 14));
    noseGeo.rotateZ(Math.PI * 0.5);
    const noseMesh = this.createBoundMesh(noseGeo, this.matBloodiedSteel);
    noseMesh.position.set(0, 0, -0.73);
    barGroup.add(noseMesh);
    this.addBox(barGroup, 0.0125, 0.064, 0.14, 0, 0, -0.68, this.matBloodiedSteel);

    // Animated Loop of 20 Sharp 3D Metallic Chain Cutter Teeth
    const toothGeo = this.trackGeo(new THREE.BoxGeometry(0.016, 0.015, 0.022));
    this.chainsawTeeth.length = 0;
    for (let i = 0; i < CHAINSAW_TEETH_COUNT; i++) {
      const mat = i % 3 === 0 ? this.matBloodiedSteel : this.matMachinedChrome;
      const tooth = this.createBoundMesh(toothGeo, mat);
      barGroup.add(tooth);
      this.chainsawTeeth.push(tooth);
    }

    // Rear D-Handle Throttle (gripped by Right Tactical Hand)
    this.addBox(chassis, 0.03, 0.026, 0.13, 0.022, -0.018, -0.025, this.matMattePolymer, -0.24, 0, 0);
    this.addBox(chassis, 0.028, 0.082, 0.026, 0.022, -0.055, 0.032, this.matMattePolymer, 0.18, 0, 0);
    this.addBox(chassis, 0.03, 0.022, 0.12, 0.022, -0.088, -0.025, this.matMattePolymer);

    // Tubular Top Wrap-Around Bail Handlebar (gripped by Left Tactical Hand)
    const bailTop = this.trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.155, 8));
    bailTop.rotateZ(Math.PI * 0.5);
    const bailTopMesh = this.createBoundMesh(bailTop, this.matDarkTitanium);
    bailTopMesh.position.set(-0.012, 0.095, -0.215);
    bailTopMesh.rotation.z = 0.18;
    chassis.add(bailTopMesh);

    const bailLeft = this.trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.135, 8));
    const bailLeftMesh = this.createBoundMesh(bailLeft, this.matDarkTitanium);
    bailLeftMesh.position.set(-0.085, 0.034, -0.215);
    chassis.add(bailLeftMesh);

    const bailRightMesh = this.createBoundMesh(bailLeft, this.matDarkTitanium);
    bailRightMesh.position.set(0.062, 0.045, -0.215);
    chassis.add(bailRightMesh);

    // Both Tactical Hands gripping handles
    const rightArm = this.buildTacticalArm('right', 'rifle_trigger');
    rightArm.position.set(0.026, -0.044, 0.018);
    rightArm.rotation.set(-0.22, -0.08, 0.12);
    chassis.add(rightArm);

    const leftArm = this.buildTacticalArm('left', 'top_bar');
    leftArm.position.set(-0.042, 0.092, -0.212);
    leftArm.rotation.set(-0.35, 0.42, -1.18);
    chassis.add(leftArm);

    this.recoilPivot.add(root);
    this.weaponGroups[WeaponId.CHAINSAW] = root;
  }

  // ===========================================================================
  // WEAPON 2: UAC HEAVY TACTICAL PISTOL (SLIDE BLOWBACK + TRITIUM SIGHTS)
  // ===========================================================================

  private buildTacticalPistol(): void {
    const root = new THREE.Group();
    root.position.set(0.092, -0.132, -0.37);
    root.rotation.set(0.015, 0.035, 0);

    // Lower Matte-Polymer & Titanium Tactical Frame + Under-Barrel Picatinny Rail
    this.addBox(root, 0.034, 0.024, 0.188, 0, -0.008, -0.082, this.matMattePolymer);
    this.addPicatinnyRail(root, 0, -0.022, -0.128, 0.082, 0.024, 5, true);

    // Under-barrel tactical LAM / weapon-light module
    this.addBox(root, 0.03, 0.024, 0.068, 0, -0.037, -0.128, this.matDarkTitanium);
    this.addCylinderZ(root, 0.0105, 0.0115, 0.016, 10, 0, -0.037, -0.166, this.matHeavyIron);

    // Trigger guard & moving trigger blade
    this.addBox(root, 0.014, 0.007, 0.056, 0, -0.044, -0.042, this.matMattePolymer);
    this.addBox(root, 0.014, 0.028, 0.007, 0, -0.028, -0.07, this.matMattePolymer);
    this.pistolTriggerMesh = this.addBox(
      root,
      0.007,
      0.022,
      0.008,
      0,
      -0.024,
      -0.038,
      this.matHeavyIron,
      0.22,
      0,
      0
    );

    // Fixed Machined Chrome Inner Barrel & Threaded Compensator Crown (revealed when slide kicks back!)
    this.addCylinderZ(root, 0.0095, 0.0095, 0.195, 10, 0, 0.016, -0.098, this.matMachinedChrome);
    this.addBox(root, 0.021, 0.018, 0.042, 0, 0.017, -0.052, this.matMachinedChrome);
    this.addCylinderZ(root, 0.011, 0.011, 0.016, 10, 0, 0.016, -0.196, this.matDarkTitanium);

    // Angled Stippled Pistol Grip + Extended Metallic Magazine Baseplate
    this.addBox(root, 0.033, 0.108, 0.046, 0, -0.062, 0.008, this.matMattePolymer, 0.24, 0, 0);
    this.addBox(root, 0.036, 0.012, 0.052, 0, -0.116, 0.022, this.matHeavyIron, 0.24, 0, 0);

    // Reciprocating Blued-Steel Upper Slide Group (`pistolSlideGroup`)
    const slide = new THREE.Group();
    this.pistolSlideGroup = slide;
    root.add(slide);

    // Left wall, right wall, front muzzle hood & rear breech block (leaving open right-top ejection port!)
    this.addBox(slide, 0.037, 0.034, 0.095, 0, 0.017, -0.136, this.matBluedSteel);
    this.addBox(slide, 0.037, 0.034, 0.056, 0, 0.017, -0.002, this.matBluedSteel);
    this.addBox(slide, 0.009, 0.034, 0.058, -0.014, 0.017, -0.059, this.matBluedSteel);
    this.addBox(slide, 0.024, 0.008, 0.196, 0, 0.035, -0.072, this.matHeavyIron);

    // Rear diagonal cocking serrations
    for (let s = 0; s < 5; s++) {
      this.addBox(
        slide,
        0.039,
        0.024,
        0.003,
        0,
        0.016,
        -0.018 + s * 0.0075,
        this.matDarkTitanium,
        0.18,
        0,
        0
      );
    }

    // Iron Sights with 3 Subtle Glowing Green Tritium Night-Sight Dots
    this.addBox(slide, 0.007, 0.011, 0.016, 0, 0.043, -0.172, this.matDarkTitanium);
    this.addBox(slide, 0.003, 0.003, 0.002, 0, 0.045, -0.163, this.matTritium);

    this.addBox(slide, 0.009, 0.011, 0.014, -0.01, 0.043, 0.016, this.matDarkTitanium);
    this.addBox(slide, 0.009, 0.011, 0.014, 0.01, 0.043, 0.016, this.matDarkTitanium);
    this.addBox(slide, 0.0028, 0.0028, 0.002, -0.0095, 0.045, 0.0235, this.matTritium);
    this.addBox(slide, 0.0028, 0.0028, 0.002, 0.0095, 0.045, 0.0235, this.matTritium);

    // Two-Handed Tactical Combat Grip (Right Main Hand + Left Thumbs-Forward Support Hand)
    const rightArm = this.buildTacticalArm('right', 'pistol_main');
    rightArm.position.set(0.006, -0.056, 0.016);
    rightArm.rotation.set(-0.18, -0.06, 0.04);
    root.add(rightArm);

    const leftArm = this.buildTacticalArm('left', 'pistol_support');
    leftArm.position.set(-0.018, -0.058, 0.004);
    leftArm.rotation.set(-0.14, 0.22, -0.08);
    root.add(leftArm);

    this.recoilPivot.add(root);
    this.weaponGroups[WeaponId.PISTOL] = root;
  }

  // ===========================================================================
  // WEAPON 3: UAC 12-GAUGE COMBAT SHOTGUN (ANIMATED PUMP + LEFT HAND + BOLT)
  // ===========================================================================

  private buildCombatShotgun(): void {
    const root = new THREE.Group();
    root.position.set(0.115, -0.145, -0.34);
    root.rotation.set(0.01, 0.04, 0);

    // Chamfered Heavy Blued-Steel Receiver + Right-Side Ejection Port Cutout
    this.addOctagonalPrism(root, 0.031, 0.038, 0.235, 0, 0.008, -0.065, this.matBluedSteel);
    this.addBox(root, 0.01, 0.024, 0.072, 0.024, 0.012, -0.085, this.matDarkTitanium);
    // Internal Chrome Bolt Carrier (slides back with pump!)
    this.shotgunBoltMesh = this.addBox(
      root,
      0.018,
      0.02,
      0.068,
      0.016,
      0.013,
      -0.085,
      this.matMachinedChrome
    );

    // Top Picatinny Rail & Ghost-Ring Tactical Iron Sights
    this.addPicatinnyRail(root, 0, 0.045, -0.065, 0.175, 0.022, 9, false);
    const ghostRing = this.trackGeo(new THREE.TorusGeometry(0.009, 0.0022, 6, 12));
    const ringMesh = this.createBoundMesh(ghostRing, this.matDarkTitanium);
    ringMesh.position.set(0, 0.058, 0.012);
    root.add(ringMesh);
    this.addBox(root, 0.003, 0.003, 0.002, 0, 0.058, -0.478, this.matTritium);

    // Heavy Bore Upper Barrel + Perforated Heatshield + Under-Barrel Tubular Magazine
    this.addCylinderZ(root, 0.0155, 0.0165, 0.36, 12, 0, 0.024, -0.355, this.matBluedSteel);
    this.addCylinderZ(root, 0.0195, 0.0195, 0.22, 10, 0, 0.025, -0.285, this.matHeavyIron);
    // Dark bore muzzle recess & front sight tower
    this.addCylinderZ(root, 0.012, 0.012, 0.012, 10, 0, 0.024, -0.533, this.matMattePolymer);
    this.addBox(root, 0.007, 0.026, 0.018, 0, 0.045, -0.485, this.matHeavyIron);

    // Magazine tube & dual barrel clamp bracket
    this.addCylinderZ(root, 0.0135, 0.0135, 0.33, 10, 0, -0.008, -0.34, this.matHeavyIron);
    this.addBox(root, 0.032, 0.054, 0.022, 0, 0.008, -0.465, this.matDarkTitanium);
    // Side-saddle spare 12-gauge shells clipped to left receiver
    for (let k = 0; k < 3; k++) {
      this.addBox(root, 0.008, 0.032, 0.012, -0.032, 0.008, -0.035 - k * 0.022, this.matShotgunHull);
      this.addBox(root, 0.009, 0.009, 0.013, -0.032, -0.008, -0.035 - k * 0.022, this.matBrass);
    }

    // Rear Tactical Pistol-Grip & Composite Buttstock
    this.addBox(root, 0.034, 0.092, 0.044, 0, -0.058, 0.042, this.matMattePolymer, 0.34, 0, 0);
    this.addBox(root, 0.038, 0.068, 0.22, 0, -0.018, 0.16, this.matMattePolymer, -0.08, 0, 0);

    // Right Tactical Hand on Rear Trigger Grip
    const rightArm = this.buildTacticalArm('right', 'rifle_trigger');
    rightArm.position.set(0.006, -0.052, 0.055);
    rightArm.rotation.set(-0.14, -0.08, 0.05);
    root.add(rightArm);

    // Sliding Pump Forend + Left Tactical Hand (`shotgunPumpGroup`)
    const pump = new THREE.Group();
    this.shotgunPumpGroup = pump;
    root.add(pump);

    // Twin chrome action slide bars
    this.addBox(pump, 0.034, 0.006, 0.15, 0, -0.008, -0.23, this.matMachinedChrome);
    // Ribbed tactical polymer pump grip
    this.addOctagonalPrism(pump, 0.026, 0.026, 0.155, 0, -0.012, -0.325, this.matMattePolymer);
    for (let r = 0; r < 6; r++) {
      this.addOctagonalPrism(
        pump,
        0.0285,
        0.0285,
        0.012,
        0,
        -0.012,
        -0.265 - r * 0.023,
        this.matDarkTitanium
      );
    }

    const leftArm = this.buildTacticalArm('left', 'forend_cradle');
    leftArm.position.set(-0.016, -0.034, -0.325);
    leftArm.rotation.set(0.06, 0.38, -0.32);
    pump.add(leftArm);

    this.recoilPivot.add(root);
    this.weaponGroups[WeaponId.SHOTGUN] = root;
  }

  // ===========================================================================
  // WEAPON 4: MULTI-BARREL ROTARY CHAINGUN (6 SPINNING BARRELS + THERMAL GLOW)
  // ===========================================================================

  private buildRotaryChaingun(): void {
    const root = new THREE.Group();
    root.position.set(0.135, -0.185, -0.36);
    root.rotation.set(0.025, 0.055, 0);

    // Heavy Industrial Drive Receiver & Electric Motor Housing
    this.addOctagonalPrism(root, 0.066, 0.068, 0.25, 0, -0.006, -0.06, this.matHeavyIron);
    this.addBox(root, 0.118, 0.048, 0.21, 0, 0.038, -0.065, this.matBluedSteel);
    this.addCylinderZ(root, 0.032, 0.032, 0.18, 10, -0.046, -0.038, -0.075, this.matDarkTitanium);

    // Right-Side Drum Magazine + Articulated Brass/Steel Feed Belt Chute
    const drumGeo = this.trackGeo(new THREE.CylinderGeometry(0.064, 0.064, 0.088, 14));
    drumGeo.rotateX(Math.PI * 0.5);
    const drum = this.createBoundMesh(drumGeo, this.matUacArmor);
    drum.position.set(0.112, -0.056, -0.085);
    root.add(drum);
    this.addCylinderZ(root, 0.028, 0.028, 0.094, 10, 0.112, -0.056, -0.085, this.matHazardOchre);

    this.chaingunBeltLinks.length = 0;
    const cartridgeGeo = this.trackGeo(new THREE.CylinderGeometry(0.005, 0.0055, 0.038, 6));
    cartridgeGeo.rotateX(Math.PI * 0.5);
    for (let b = 0; b < 6; b++) {
      const link = this.createBoundMesh(cartridgeGeo, this.matBrass);
      link.position.set(0.068 + b * 0.018, -0.02 - b * 0.005, -0.09);
      root.add(link);
      this.chaingunBeltLinks.push(link);
    }

    // Rotating 6-Barrel Cluster (`chaingunBarrelCluster`)
    const cluster = new THREE.Group();
    cluster.position.set(0, 0.002, 0);
    this.chaingunBarrelCluster = cluster;
    root.add(cluster);

    // Central rotor axle
    this.addCylinderZ(cluster, 0.015, 0.015, 0.42, 8, 0, 0, -0.37, this.matDarkTitanium);

    const ringRadius = 0.035;
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2;
      const bx = Math.cos(ang) * ringRadius;
      const by = Math.sin(ang) * ringRadius;
      // Rear cold blued-steel barrel section
      this.addCylinderZ(cluster, 0.0095, 0.0095, 0.28, 8, bx, by, -0.31, this.matBluedSteel);
      // Front barrel muzzle tip bound to `matChaingunThermal` (glows cherry -> orange with `ws.heat`!)
      this.addCylinderZ(
        cluster,
        0.0098,
        0.0095,
        0.14,
        8,
        bx,
        by,
        -0.51,
        this.matChaingunThermal
      );
    }

    // Three perforated rotor binder discs (front clamp also picks up thermal glow!)
    this.addCylinderZ(cluster, 0.052, 0.052, 0.018, 12, 0, 0, -0.22, this.matHeavyIron);
    this.addCylinderZ(cluster, 0.052, 0.052, 0.018, 12, 0, 0, -0.39, this.matHeavyIron);
    this.addCylinderZ(cluster, 0.054, 0.054, 0.024, 12, 0, 0, -0.53, this.matChaingunThermal);

    // Angled Top Tubular Carry/Stabilizer Crossbar + Rear Trigger Grip
    const topBarGeo = this.trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.145, 8));
    topBarGeo.rotateZ(Math.PI * 0.5);
    const topBar = this.createBoundMesh(topBarGeo, this.matMattePolymer);
    topBar.position.set(-0.015, 0.092, -0.155);
    topBar.rotation.z = 0.14;
    root.add(topBar);
    this.addBox(root, 0.014, 0.048, 0.018, -0.072, 0.062, -0.155, this.matHeavyIron);
    this.addBox(root, 0.014, 0.056, 0.018, 0.048, 0.066, -0.155, this.matHeavyIron);

    this.addBox(root, 0.036, 0.088, 0.046, 0.01, -0.068, 0.048, this.matMattePolymer, 0.25, 0, 0);

    // Both Tactical Hands
    const rightArm = this.buildTacticalArm('right', 'rifle_trigger');
    rightArm.position.set(0.015, -0.062, 0.062);
    rightArm.rotation.set(-0.16, -0.1, 0.06);
    root.add(rightArm);

    const leftArm = this.buildTacticalArm('left', 'top_bar');
    leftArm.position.set(-0.032, 0.092, -0.152);
    leftArm.rotation.set(-0.28, 0.38, -1.12);
    root.add(leftArm);

    this.recoilPivot.add(root);
    this.weaponGroups[WeaponId.CHAINGUN] = root;
  }

  // ===========================================================================
  // WEAPON 5: DOOM-3 STYLE EXPERIMENTAL PLASMA RIFLE (DARK METAL + COIL CHAMBER)
  // ===========================================================================

  private buildPlasmaRifle(): void {
    const root = new THREE.Group();
    root.position.set(0.118, -0.152, -0.35);
    root.rotation.set(0.015, 0.045, 0);

    // Dark Charcoal Matte Composite Lower Chassis & Brushed Titanium Upper Receiver
    this.addOctagonalPrism(root, 0.042, 0.046, 0.24, 0, -0.008, -0.055, this.matMattePolymer);
    this.addBox(root, 0.072, 0.034, 0.22, 0, 0.032, -0.055, this.matBluedSteel);
    // Top holographic carry shroud & tactical iron-hood sight (zero toy colors!)
    this.addPicatinnyRail(root, 0, 0.052, -0.06, 0.19, 0.026, 8, false);
    this.addBox(root, 0.034, 0.022, 0.058, 0, 0.064, -0.035, this.matDarkTitanium);
    this.addBox(root, 0.004, 0.004, 0.002, 0, 0.064, -0.005, this.matPlasmaCore);

    // Recessed Open Electromagnetic Induction Chamber (`z = -0.17..-0.33`)
    this.addBox(root, 0.046, 0.016, 0.17, 0, -0.032, -0.245, this.matDarkTitanium);
    this.addBox(root, 0.046, 0.014, 0.17, 0, 0.038, -0.245, this.matBluedSteel);

    // Glowing Cyan Plasma Core Rod + 4 Copper Magnetic Toroid Coils + Translucent Containment Glass
    const coreGeo = this.trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.145, 10));
    coreGeo.rotateX(Math.PI * 0.5);
    this.plasmaCoreMesh = this.createBoundMesh(coreGeo, this.matPlasmaCore);
    this.plasmaCoreMesh.position.set(0, 0.004, -0.245);
    root.add(this.plasmaCoreMesh);

    const coilGeo = this.trackGeo(new THREE.TorusGeometry(0.019, 0.0038, 8, 14));
    for (let c = 0; c < 4; c++) {
      const coil = this.createBoundMesh(coilGeo, this.matCopperCoil);
      coil.position.set(0, 0.004, -0.19 - c * 0.036);
      root.add(coil);
    }

    // Smoked translucent armored containment cylinder over the coils
    const glassGeo = this.trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.148, 12, 1, true));
    glassGeo.rotateX(Math.PI * 0.5);
    const glassMesh = new THREE.Mesh(glassGeo, this.matPlasmaGlass);
    glassMesh.position.set(0, 0.004, -0.245);
    root.add(glassMesh);

    // Articulated Side Thermal Vents (flare slightly outward when `heat` rises)
    this.plasmaLeftVent = new THREE.Group();
    this.plasmaLeftVent.position.set(-0.046, 0.004, -0.245);
    this.addBox(this.plasmaLeftVent, 0.01, 0.044, 0.135, 0, 0, 0, this.matHeavyIron, 0, -0.05, 0);
    root.add(this.plasmaLeftVent);

    this.plasmaRightVent = new THREE.Group();
    this.plasmaRightVent.position.set(0.046, 0.004, -0.245);
    this.addBox(this.plasmaRightVent, 0.01, 0.044, 0.135, 0, 0, 0, this.matHeavyIron, 0, 0.05, 0);
    root.add(this.plasmaRightVent);

    // Twin Reciprocating Magnetic Accelerator Containment Rails (`z = -0.32..-0.49`)
    this.plasmaUpperRail = new THREE.Group();
    this.addBox(this.plasmaUpperRail, 0.034, 0.02, 0.195, 0, 0.026, -0.415, this.matBluedSteel);
    this.addBox(this.plasmaUpperRail, 0.018, 0.005, 0.175, 0, 0.014, -0.418, this.matPlasmaRailGlow);
    root.add(this.plasmaUpperRail);

    this.plasmaLowerRail = new THREE.Group();
    this.addBox(this.plasmaLowerRail, 0.038, 0.022, 0.185, 0, -0.018, -0.408, this.matDarkTitanium);
    this.addBox(this.plasmaLowerRail, 0.018, 0.005, 0.168, 0, -0.005, -0.412, this.matPlasmaRailGlow);
    root.add(this.plasmaLowerRail);

    // Forward Angled Tactical Handguard + Under-slung Energy Cell Magazine + Rear Grip
    this.addBox(root, 0.048, 0.032, 0.16, 0, -0.038, -0.31, this.matMattePolymer, 0.08, 0, 0);
    this.addCylinderZ(root, 0.02, 0.02, 0.088, 10, 0, -0.058, -0.145, this.matHeavyIron);
    this.addBox(root, 0.035, 0.094, 0.045, 0, -0.062, 0.035, this.matMattePolymer, 0.28, 0, 0);
    this.addBox(root, 0.042, 0.068, 0.17, 0, -0.016, 0.14, this.matMattePolymer);

    // Both Tactical Hands
    const rightArm = this.buildTacticalArm('right', 'rifle_trigger');
    rightArm.position.set(0.006, -0.055, 0.046);
    rightArm.rotation.set(-0.15, -0.08, 0.04);
    root.add(rightArm);

    const leftArm = this.buildTacticalArm('left', 'forend_cradle');
    leftArm.position.set(-0.018, -0.048, -0.305);
    leftArm.rotation.set(0.05, 0.36, -0.28);
    root.add(leftArm);

    this.recoilPivot.add(root);
    this.weaponGroups[WeaponId.PLASMA] = root;
  }

  // ===========================================================================
  // WEAPON 6: EXPERIMENTAL BRUTALIST BFG-X 9000 CANNON (OPEN HEATSINKS + ABYSSAL CORE)
  // ===========================================================================

  private buildBfgCannon(): void {
    const root = new THREE.Group();
    root.position.set(0.132, -0.172, -0.36);
    root.rotation.set(0.02, 0.05, 0);

    // Brutalist Heavy Armored Rear Dreadnought Chassis & Twin Capacitor Pods
    this.addOctagonalPrism(root, 0.082, 0.076, 0.26, 0, -0.006, -0.055, this.matHeavyIron);
    this.addBox(root, 0.148, 0.046, 0.23, 0, 0.048, -0.06, this.matBluedSteel);
    this.addCylinderZ(root, 0.036, 0.038, 0.22, 10, -0.074, -0.018, -0.075, this.matDarkTitanium);
    this.addCylinderZ(root, 0.036, 0.038, 0.22, 10, 0.074, -0.018, -0.075, this.matDarkTitanium);
    this.addBox(root, 0.095, 0.014, 0.085, 0, 0.074, -0.085, this.matHazardOchre);

    // Copper high-voltage busbars feeding into the central singularity chamber
    this.addCylinderZ(root, 0.009, 0.009, 0.18, 8, -0.052, 0.036, -0.22, this.matCopperCoil);
    this.addCylinderZ(root, 0.009, 0.009, 0.18, 8, 0.052, 0.036, -0.22, this.matCopperCoil);

    // Central Open Singularity Containment Chamber (`bfgCoreGroup` at `z = -0.27`)
    const coreGroup = new THREE.Group();
    coreGroup.position.set(0, 0.004, -0.275);
    this.bfgCoreGroup = coreGroup;
    root.add(coreGroup);

    const sphereGeo = this.trackGeo(new THREE.IcosahedronGeometry(0.034, 2));
    this.bfgInnerSphere = this.createBoundMesh(sphereGeo, this.matBfgCore);
    coreGroup.add(this.bfgInnerSphere);

    const gyroGeoA = this.trackGeo(new THREE.TorusGeometry(0.052, 0.0045, 8, 18));
    this.bfgGyroRingA = this.createBoundMesh(gyroGeoA, this.matMachinedChrome);
    coreGroup.add(this.bfgGyroRingA);

    const gyroGeoB = this.trackGeo(new THREE.TorusGeometry(0.064, 0.004, 8, 18));
    this.bfgGyroRingB = this.createBoundMesh(gyroGeoB, this.matBfgVents);
    coreGroup.add(this.bfgGyroRingB);

    // 4 Radial Energy Arc Planes (flash violently during BFG charge!)
    this.bfgEnergyArcs.length = 0;
    const arcGeo = this.trackGeo(new THREE.PlaneGeometry(0.13, 0.022));
    for (let a = 0; a < 4; a++) {
      const arc = new THREE.Mesh(arcGeo, this.bfgArcMat);
      arc.position.set(0, 0, -0.08);
      arc.visible = false;
      coreGroup.add(arc);
      this.bfgEnergyArcs.push(arc);
    }

    // 4 Articulated Brutalist Open Heatsink Radiator Jaws (`bfgHeatsinkFins`) around the maw
    this.bfgHeatsinkFins.length = 0;
    const finOffsets: readonly [number, number][] = [
      [0.054, 0.044],
      [-0.054, 0.044],
      [0.054, -0.038],
      [-0.054, -0.038]
    ];
    for (let i = 0; i < 4; i++) {
      const [ox, oy] = finOffsets[i];
      const finPivot = new THREE.Group();
      finPivot.position.set(ox, oy, -0.22);

      // Heavy beveled titanium jaw beam extending forward
      this.addBox(finPivot, 0.034, 0.028, 0.27, 0, 0, -0.135, this.matBluedSteel);
      // Glowing emerald emitter channel facing inward toward the core axis
      this.addBox(
        finPivot,
        0.012,
        0.01,
        0.23,
        ox > 0 ? -0.014 : 0.014,
        oy > 0 ? -0.011 : 0.011,
        -0.14,
        this.matBfgVents
      );
      // Stacked brutalist radiator heatsink ribs along outer edges
      for (let r = 0; r < 6; r++) {
        this.addBox(
          finPivot,
          0.046,
          0.038,
          0.012,
          ox > 0 ? 0.005 : -0.005,
          oy > 0 ? 0.004 : -0.004,
          -0.045 - r * 0.038,
          this.matDarkTitanium
        );
      }

      root.add(finPivot);
      this.bfgHeatsinkFins.push(finPivot);
    }

    // Rear Grip & Left Side Auxiliary Stabilizer Handle
    this.addBox(root, 0.04, 0.095, 0.048, 0.012, -0.068, 0.048, this.matMattePolymer, 0.25, 0, 0);
    const sideHandleGeo = this.trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.095, 8));
    sideHandleGeo.rotateZ(Math.PI * 0.36);
    const sideHandle = this.createBoundMesh(sideHandleGeo, this.matMattePolymer);
    sideHandle.position.set(-0.112, -0.032, -0.155);
    root.add(sideHandle);

    // Both Tactical Hands gripping the massive cannon
    const rightArm = this.buildTacticalArm('right', 'rifle_trigger');
    rightArm.position.set(0.018, -0.064, 0.062);
    rightArm.rotation.set(-0.16, -0.1, 0.05);
    root.add(rightArm);

    const leftArm = this.buildTacticalArm('left', 'side_brace');
    leftArm.position.set(-0.125, -0.038, -0.15);
    leftArm.rotation.set(-0.08, 0.45, -0.58);
    root.add(leftArm);

    this.recoilPivot.add(root);
    this.weaponGroups[WeaponId.BFG] = root;
  }

  // ===========================================================================
  // 3D VOLUMETRIC MULTI-PLANE STAR + FORWARD BLAST CONE MUZZLE FLASH
  // ===========================================================================

  private buildVolumetricMuzzleFlash(): THREE.Group {
    const grp = new THREE.Group();

    // 3 intersecting axial flame-jet planes at 0°, 60°, 120° around the barrel axis (-Z)
    const axialJetGeo = this.trackGeo(new THREE.PlaneGeometry(0.16, 0.12));
    axialJetGeo.rotateY(Math.PI * 0.5);
    axialJetGeo.translate(0, 0, -0.065);

    for (let i = 0; i < 3; i++) {
      const plane = new THREE.Mesh(axialJetGeo, this.muzzleStarMat);
      plane.rotation.z = (i * Math.PI) / 3;
      plane.renderOrder = 20;
      grp.add(plane);
    }

    // Short open 3D volumetric blast cone expanding out of the muzzle crown
    const coneGeo = this.trackGeo(new THREE.ConeGeometry(0.078, 0.13, 10, 1, true));
    coneGeo.rotateX(Math.PI * 0.5);
    coneGeo.translate(0, 0, -0.055);
    const cone = new THREE.Mesh(coneGeo, this.muzzleConeMat);
    cone.renderOrder = 21;
    grp.add(cone);

    // Incandescent white-hot inner muzzle core cross
    const coreGeo = this.trackGeo(new THREE.PlaneGeometry(0.095, 0.095));
    const core = new THREE.Mesh(coreGeo, this.muzzleCoreMat);
    core.position.set(0, 0, -0.015);
    core.renderOrder = 22;
    grp.add(core);

    return grp;
  }
}
