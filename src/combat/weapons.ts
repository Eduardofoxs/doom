import { AmmoPool, WeaponId, WeaponRuntimeState, WeaponSpec } from '../types';

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  [WeaponId.CHAINSAW]: {
    id: WeaponId.CHAINSAW,
    name: 'MOTOSIERRA DE PLASMA',
    shortName: 'SIERRA',
    ammoType: 'none',
    ammoPerShot: 0,
    fireInterval: 0.085,
    automatic: true,
    damage: 18,
    pellets: 1,
    spreadRad: 0.05,
    range: 1.72,
    recoilKick: 0.16,
    screenShake: 0.2,
    flashLightRadius: 3.4,
    flashLightIntensity: 6
  },
  [WeaponId.PISTOL]: {
    id: WeaponId.PISTOL,
    name: 'PISTOLA TÁCTICA UAC',
    shortName: 'PISTOLA',
    ammoType: 'bullets',
    ammoPerShot: 1,
    fireInterval: 0.27,
    automatic: true,
    damage: 22,
    pellets: 1,
    spreadRad: 0.012,
    range: 28,
    recoilKick: 0.52,
    screenShake: 0.18,
    flashLightRadius: 5.8,
    flashLightIntensity: 9
  },
  [WeaponId.SHOTGUN]: {
    id: WeaponId.SHOTGUN,
    name: 'ESCOPETA DE COMBATE',
    shortName: 'ESCOPETA',
    ammoType: 'shells',
    ammoPerShot: 1,
    fireInterval: 0.78,
    automatic: true,
    damage: 16,
    pellets: 7,
    spreadRad: 0.095,
    range: 24,
    recoilKick: 1.0,
    screenShake: 0.55,
    flashLightRadius: 7.4,
    flashLightIntensity: 13
  },
  [WeaponId.CHAINGUN]: {
    id: WeaponId.CHAINGUN,
    name: 'AMETRALLADORA ROTATORIA',
    shortName: 'CHAINGUN',
    ammoType: 'bullets',
    ammoPerShot: 1,
    fireInterval: 0.085,
    automatic: true,
    damage: 15,
    pellets: 1,
    spreadRad: 0.04,
    range: 26,
    recoilKick: 0.34,
    screenShake: 0.26,
    flashLightRadius: 6.6,
    flashLightIntensity: 11
  },
  [WeaponId.PLASMA]: {
    id: WeaponId.PLASMA,
    name: 'RIFLE DE PLASMA',
    shortName: 'PLASMA',
    ammoType: 'cells',
    ammoPerShot: 1,
    fireInterval: 0.11,
    automatic: true,
    damage: 36,
    pellets: 1,
    spreadRad: 0.02,
    range: 32,
    recoilKick: 0.38,
    screenShake: 0.22,
    flashLightRadius: 6.4,
    flashLightIntensity: 10
  },
  [WeaponId.BFG]: {
    id: WeaponId.BFG,
    name: 'CAÑÓN BFG-X 9000',
    shortName: 'BFG-X',
    ammoType: 'cells',
    ammoPerShot: 40,
    fireInterval: 1.35,
    automatic: true,
    damage: 320,
    pellets: 1,
    spreadRad: 0,
    range: 32,
    recoilKick: 1.25,
    screenShake: 1.15,
    flashLightRadius: 11.5,
    flashLightIntensity: 18
  }
};

export const ALL_WEAPON_IDS: readonly WeaponId[] = [
  WeaponId.CHAINSAW,
  WeaponId.PISTOL,
  WeaponId.SHOTGUN,
  WeaponId.CHAINGUN,
  WeaponId.PLASMA,
  WeaponId.BFG
];

export function createInitialWeaponRuntime(startWeapon = WeaponId.PISTOL): WeaponRuntimeState {
  return {
    activeWeapon: startWeapon,
    pendingWeapon: null,
    switchPhase: 'ready',
    switchOffset: 0,
    cooldownTimer: 0,
    muzzleTimer: 0,
    recoil: 0,
    pumpProgress: 0,
    spinPhase: 0,
    heat: 0,
    sawBuzzPhase: 0,
    sawCutting: false,
    bfgChargeTimer: 0,
    bfgCharging: false
  };
}

export function hasEnoughAmmo(spec: WeaponSpec, ammo: AmmoPool): boolean {
  switch (spec.ammoType) {
    case 'none':
      return true;
    case 'bullets':
      return ammo.bullets >= spec.ammoPerShot;
    case 'shells':
      return ammo.shells >= spec.ammoPerShot;
    case 'cells':
      return ammo.cells >= spec.ammoPerShot;
  }
}

export function consumeAmmo(spec: WeaponSpec, ammo: AmmoPool): void {
  switch (spec.ammoType) {
    case 'none':
      return;
    case 'bullets':
      ammo.bullets = Math.max(0, ammo.bullets - spec.ammoPerShot);
      break;
    case 'shells':
      ammo.shells = Math.max(0, ammo.shells - spec.ammoPerShot);
      break;
    case 'cells':
      ammo.cells = Math.max(0, ammo.cells - spec.ammoPerShot);
      break;
  }
}

export function getAmmoCountForWeapon(weaponId: WeaponId, ammo: AmmoPool): number | null {
  const spec = WEAPON_SPECS[weaponId];
  switch (spec.ammoType) {
    case 'none':
      return null;
    case 'bullets':
      return ammo.bullets;
    case 'shells':
      return ammo.shells;
    case 'cells':
      return ammo.cells;
  }
}
