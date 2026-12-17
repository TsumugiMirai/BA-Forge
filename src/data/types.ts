// Row types for data/tables/*.json (BA-UnitDump output, mirrors
// BrokenArrow.DataBase.Models). Only fields the card consumes are typed
// strictly; tables carry more columns than listed in some cases.

export interface UnitRow {
  Id: number
  Name: string | null
  HUDName: string | null
  Description: string | null
  CountryId: number
  Cost: number
  Type: number
  CategoryType: number
  Role: number
  Length: number
  Width: number
  Height: number
  Weight: number
  Stealth: number
  InfantrySlots: number
  MaxStress: number
  /** seconds added to the *repurchase* delay of a unit sent back to base alive
   *  (GameConfig RepurchaseDelayFloor + RepurchaseDelayMultiplier × cost) */
  TimeModifierRefund: number
  /** seconds added to the "return to battlegroup delay" the card shows — the
   *  clock+skull stat, i.e. the delay after the unit is DESTROYED (GameConfig
   *  ResurrectDelayFloor + ResurrectDelayMultiplier × cost) */
  TimeModifierResurrect: number
  ContentMembership: number
  DisplayInArmory: boolean
  IsUnitModification: boolean
  ModelFileName: string | null
  PortraitFileName: string | null
  ThumbnailFileName: string | null
  OriginalName: string | null
  OriginalCost: number
  OwnerInfantryID: number
}

export interface CountryRow {
  Id: number
  Name: string
  UIName: string
  FlagFileName: string | null
  /** points of a battlegroup */
  MaxPoints: number
  Hidden: boolean
  ContentMembership: number
}

export interface ArmorRow {
  Id: number
  IsDefault: boolean
  Name: string | null
  ArmorValue: number
  MaxHealthPoints: number
  HeatArmorFront: number
  HeatArmorRear: number
  HeatArmorSides: number
  HeatArmorTop: number
  KinArmorFront: number
  KinArmorRear: number
  KinArmorSides: number
  KinArmorTop: number
}

export interface MobilityRow {
  Id: number
  Name: string | null
  IsDefault: boolean
  IsAmphibious: boolean
  IsAirDroppable: boolean
  Weight: number
  HeavyLiftWeight: number
  TurnRate: number
  Acceleration: number
  MaxCrossCountrySpeed: number
  MaxSpeedRoad: number
  MaxSpeedReverse: number
  MaxSpeedWater: number
  Agility: number
  ClimbRate: number
  IsChangeAltitude: boolean
  LoiteringTime: number
  IsAfterburner: boolean
  AfterBurningLoiteringTime: number
  FlyPresetId: number
}

export interface SensorRow {
  Id: number
  Name: string | null
  IsDefault: boolean
  OpticsGround: number
  OpticsLowAltitude: number
  OpticsHighAltitude: number
}

export interface AbilityRow {
  Id: number
  Name: string | null
  IsDefault: boolean
  ECMAccuracyMultiplier: number
  IsRadar: boolean
  RadarLowAltOpticsModifier: number
  RadarHighAltOpticsModifier: number
  RadarLowAltWeaponRangeModifier: number
  RadarHighAltWeaponRangeModifier: number
  IsRadarStatic: boolean
  IsLaserDesignator: boolean
  LaserMaxRange: number
  IsInfantrySprint: boolean
  IsSmoke: boolean
  SmokeAmmunitionQuantity: number
  IsAPS: boolean
  APSQuantity: number
  IsDecoy: boolean
  DecoyQuantity: number
  /** seconds between switching the radar on and off */
  RadarSwitchCooldown: number
  LaserUsableInMove: boolean
  SprintDuration: number
  SprintCooldown: number
  /** the smoke shell the smoke ability fires (its SmokeRadius/SmokeDuration) */
  SmokeAmmunitionId: number
  SmokeCooldown: number
  APSCooldown: number
  /** incoming missile accuracy × this per decoy in the air */
  DecoyAccuracyMultiplier: number
  DecoyDuration: number
  DecoyCooldown: number
  IsResupplyAbility: boolean
  ResupplyRadius: number
  ResupplyPoints: number
  CanHeal: boolean
  CanRepair: boolean
  CanResupply: boolean
  CanWorkOnMove: boolean
  /** the unit types it supplies (TargetType bits; 2 = infantry) */
  SupplyTargetsMask: number
  IsSneakAbility: boolean
  SneakCoverBonus: number
  SneakVehicleSpeedMultiplier: number
  IsArtilleryAutoFire: boolean
}

export interface TurretRow {
  Id: number
  Name: string | null
  IsDefault: boolean
  ParentTurretId: number
  FullRotation: boolean
  LeftHorizontalAngle: number
  RightHorizontalAngle: number
  HorizontalRotationSpeed: number
}

export interface WeaponRow {
  Id: number
  Name: string | null
  HUDName: string | null
  Type: number
  HUDIcon: string | null
  IsLowAltDirectWeapon: boolean
  AutoLoaded: boolean
  /** suppressed weapon — degrades stealth slower (Silent Icon trait) */
  Silent: boolean
  /** close-quarters weapon — usable against enemies in the same building (CQC Icon trait) */
  CQC: boolean
  CanBeMerged: boolean
  AimTimeMin: number
  AimTimeMax: number
  CanShootOnTheMove: boolean
  StabilizerQuality: number
  MagazineSize: number
  MagazineReloadTimeMin: number
  MagazineReloadTimeMax: number
  ShotsPerBurstMin: number
  ShotsPerBurstMax: number
  TimeBetweenBurstsMin: number
  TimeBetweenBurstsMax: number
  TimeBetweenShotsInBurst: number
  LowerVerticalAngle: number
  UpperVerticalAngles: number
  /** degrees per second */
  VerticalRotationSpeed: number
  IsUnderbarrel: boolean
  /** cannot fire while the unit's radar is off (no weapon has it in 1.5.0) */
  IsRadarDependent: boolean
  IsVerticalLauncher: boolean
  /** targets engaged at once (the card's Multi-targets) */
  MultiTargetTracking: number
  /** missiles guided onto one target at once (Missiles per target) */
  SimultaneousTracking: number
  /** artillery salvo sizes the fire orders use (Salvo length) */
  ShortGroundAttackBurst: number
  NormalGroundAttackBurst: number
  LongGroundAttackBurst: number
}

export interface AmmunitionRow {
  Id: number
  Name: string | null
  HUDName: string | null
  HUDIcon: string | null
  HUDMultiplier: number
  SupplyCost: number
  ResupplyTime: number
  Damage: number
  StressDamage: number
  /** burn time of napalm-type munitions (Ammunitions.IsNapalm vs IsClusterAmmo) */
  DamageOverTimeDuration: number
  TargetType: number
  ArmorTargeted: number
  PenetrationAtMinRange: number
  PenetrationAtGroundRange: number
  NoDamageFalloff: boolean
  TopArmorAttack: boolean
  HealthAOERadius: number
  StressAOERadius: number
  MinimalRange: number
  GroundRange: number
  LowAltRange: number
  HighAltRange: number
  MuzzleVelocity: number
  MaxSpeed: number
  DispersionHorizontalRadius: number
  DispersionVerticalRadius: number
  DispersionMinimal: number
  GenerateSmoke: boolean
  /** guidance-type code: 0 none, 10 IR/FF, 50 active-radar/FF, 100 semi-active, 200 anti-radar */
  Seeker: number
  LaserGuided: boolean
  /** an active protection system can destroy it ("Destroyed by APS") */
  CanBeIntercepted: boolean
  /** air defence can shoot it down ("Interceptable") */
  CanBeTargeted: boolean
  /** share of cover protection ignored, 0–1 */
  IgnoreCover: number
  /** proximity fuse distance (raw, shown ×2 like every distance) */
  RadioFuseDistance: number
  Airburst: boolean
  SmokeRadius: number
  SmokeDuration: number
  /** seeker field of view in degrees, the whole cone (±half off the axis) */
  SeekerAngle: number
  MaxSeekerDistance: number
  CanReaquire: boolean
  /** degrees per second */
  RotationSpeed: number
  /** rocket motor burn time in seconds */
  BurnTime: number
  AimTimeMinOverride: number
  AimTimeMaxOverride: number
  TrajectoryType: number
  /** with OverflyHeight, part of the game's IsTopArmorArmorAttack getter */
  LoftAngle: number
  OverflyHeight: number
}

export interface ModificationRow {
  Id: number
  UnitId: number
  Name: string | null
  Type: number
  UIName: string | null
  ThumbnailFileName: string | null
  Order: number
}

export interface OptionRow {
  Id: number
  IsDefault: boolean
  ModificationId: number
  Name: string | null
  Order: number
  UIName: string | null
  ConcatenateWithUnitName: string | null
  ReplaceUnitName: string | null
  ReplaceUnitId: number
  Cost: number
  /** deltas on the unit's own offsets; only a couple of options carry them
   *  (AAVP MICLIC's CATFAE loadout, MT-LB's mortar turret) */
  TimeModifierRefund: number
  TimeModifierResurrect: number
  OptionPicture: string | null
  ThumbnailOverride: string | null
  PortraitOverride: string | null
  ArmorId: number
  MobilityId: number
  MainSensorId: number
  ExtraSensorId: number
  StealthOverride: number
  Ability1Id: number
  Ability2Id: number
  Ability3Id: number
  // Turret0Id .. Turret20Id accessed dynamically
  [key: `Turret${number}Id`]: number
}

export interface UnitArmorRow {
  Id: number
  UnitId: number
  ArmorId: number
}
export interface UnitPropulsionRow {
  Id: number
  UnitId: number
  MobilityId: number
}
export interface SensorUnitRow {
  Id: number
  UnitId: number
  SensorId: number
}
export interface UnitAbilityRow {
  Id: number
  UnitId: number
  AbilityId: number
}
export interface TurretUnitRow {
  Id: number
  UnitId: number
  TurretId: number
  Order: number
}
export interface TurretWeaponRow {
  Id: number
  WeaponId: number
  TurretId: number
  Order: number
  WeaponChannel: number
  WeaponPriority: number
}
export interface WeaponAmmunitionRow {
  Id: number
  UnitId: number
  WeaponId: number
  AmmunitionId: number
  Order: number
  Quantity: number
}
export interface SquadWeaponRow {
  Id: number
  WeaponId: number
  UnitId: number
}
export interface SquadMemberRow {
  Id: number
  UnitId: number
  ModelFileName: string | null
  PrimaryWeaponId: number
  SpecialWeaponId: number
  DeathPriority: number
}

export interface SpecializationRow {
  Id: number
  CountryId: number
  Name: string | null
  /** localization key, e.g. "ui_spec_usmc_name" */
  UIName: string | null
  UIDescription: string | null
  Icon: string | null
  Illustration: string | null
  ShowInHangar: boolean
  /** card slots and points per category in the army builder */
  ReconSlots: number
  InfantrySlots: number
  CombatSlots: number
  SupportSlots: number
  HelicoptersSlots: number
  AirSlots: number
  ReconPoints: number
  InfantryPoints: number
  CombatPoints: number
  SupportPoints: number
  HelicoptersPoints: number
  AirPoints: number
}
/** a unit's slot in a specialization's arsenal */
export interface SpecializationAvailabilityRow {
  Id: number
  SpecializationId: number
  UnitId: number
  /** how many of it a battlegroup may take (higher experience: always 0) */
  MaxAvailabilityXp0: number
}
/** a transport offered with an availability row (BTR, Humvee, Bradley…) */
export interface TransportAvailabilityRow {
  Id: number
  SpecializationAvailabilityId: number
  UnitId: number
}
/** flight model of a plane (Mobility.FlyPresetId); MaxSpeed is in m/s */
export interface PlaneFlyPresetRow {
  Id: number
  Name: string | null
  MinSpeed: number
  MaxSpeed: number
  AfterburnSpeed: number
  MaxSpeedYaw: number
}

export interface Tables {
  Units: UnitRow[]
  Countries: CountryRow[]
  Specializations: SpecializationRow[]
  SpecializationAvailabilities: SpecializationAvailabilityRow[]
  TransportAvailabilities: TransportAvailabilityRow[]
  PlaneFlyPresets: PlaneFlyPresetRow[]
  Armors: ArmorRow[]
  Mobility: MobilityRow[]
  Sensors: SensorRow[]
  Abilities: AbilityRow[]
  Turrets: TurretRow[]
  Weapons: WeaponRow[]
  Ammunitions: AmmunitionRow[]
  Modifications: ModificationRow[]
  Options: OptionRow[]
  UnitArmors: UnitArmorRow[]
  UnitPropulsions: UnitPropulsionRow[]
  SensorUnits: SensorUnitRow[]
  UnitAbilities: UnitAbilityRow[]
  TurretUnits: TurretUnitRow[]
  TurretWeapons: TurretWeaponRow[]
  WeaponAmmunitions: WeaponAmmunitionRow[]
  SquadMembers: SquadMemberRow[]
  SquadWeapons: SquadWeaponRow[]
}
