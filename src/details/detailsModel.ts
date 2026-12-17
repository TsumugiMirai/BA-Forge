import type { GameDb } from '../data/db'
import type { AbilityRow, AmmunitionRow, WeaponRow } from '../data/types'
import type { ResolvedWeapon, VariantSelection } from '../data/resolve'
import {
  canDisplayDps,
  effRange,
  fmt,
  fmtDuration,
  fmtInt,
  isTopArmorAttack,
  minMax,
  planeSpeed,
  planeTurnRadius,
  rateOfFireSecond,
  refundTimers,
  resolveUnit,
  roundHalfEven,
  roundToMultiple,
  SEEKER_GUIDANCE,
  speedKmh,
  SUPPLY_POINT_COST,
} from '../data/resolve'
import {
  TrajectoryLocKey,
  TrajectoryType,
  UnitCategoryLocKey,
  UnitCategoryType,
  UnitType,
  WeaponType,
  WeaponTypeLocKey,
} from '../data/enums'
import type { Lang } from '../state/store'
import type { DetailTextKey } from './text'
import { dt } from './text'

/** one label and its value */
export interface DetailLine {
  kind: 'line'
  label: string
  value: string
}
/** a small table: a header row, then labelled rows */
export interface DetailGrid {
  kind: 'grid'
  head: string[]
  rows: { label: string; cells: string[] }[]
}
/** a heading inside a block */
export interface DetailSub {
  kind: 'sub'
  text: string
}
export type DetailItem = DetailLine | DetailGrid | DetailSub

export interface DetailBlock {
  title: string
  items: DetailItem[]
  /** yes/no properties that hold */
  tags: string[]
}

export interface AmmoDetails {
  name: string
  icon: string | null
  count: string
  tags: string[]
  items: DetailItem[]
}

export interface WeaponDetails {
  name: string
  icon: string | null
  type: string
  count: string
  tags: string[]
  items: DetailItem[]
  ammo: AmmoDetails[]
}

export interface UnitDetails {
  name: string
  cost: string
  flag: string | null
  blocks: DetailBlock[]
  weapons: WeaponDetails[]
}

// Unit.Type values (one bit each)
const INFANTRY = UnitType.Infantry
const VEHICLE = UnitType.Vehicle
const HELICOPTER = UnitType.Helicopter
const AIRCRAFT = UnitType.Aircraft
const SHIP = UnitType.Ship
// Ammunitions.TargetType bits
const T_GROUND = 1 | UnitType.Infantry | UnitType.Vehicle | UnitType.Ship
const T_AIR = UnitType.Helicopter | UnitType.Aircraft
const T_MISSILES = UnitType.Projectile | UnitType.SEADMissile | UnitType.CruiseMissile | UnitType.BallisticMissile
// bombs have no range lines in the game (Ammunitions.IsBomb)
const BOMB_TRAJECTORIES = new Set([400, 410])
// free-fall and high-drag bombs: no aim time in the game's weapon panel
const BOMB_WEAPONS = new Set([160, 161])
const PLANE_GUN = 116
// weapons whose salvo sizes the game lists: howitzers, mortars, MLRS
const SALVO_WEAPONS = new Set([111, 112, 113])
// a turret this fast turns at once (helicopter door guns and the like)
const INSTANT_TRAVERSE = 999
const SECONDS_PER_MINUTE = 60
const RATE_OF_FIRE_STEP = 5
const PERCENT = 100

/** Every number the game keeps for a unit with these options, in the form the
 *  game would show it where it shows it at all: distances ×2 in metres,
 *  speeds in km/h, missile speeds in steps of 5 km/h, times in seconds. */
export function buildUnitDetails(
  db: GameDb,
  unitId: number,
  selection: VariantSelection,
  lang: Lang,
): UnitDetails | null {
  if (!db.units.has(unitId)) return null
  const { loadout: lo, weapons } = resolveUnit(db, unitId, selection)
  const unit = lo.unit
  const L = (key: string | undefined, fallback: string) => db.cardLocOr(key, fallback)
  const T = (key: DetailTextKey, vars?: Record<string, string | number>) => dt(lang, key, vars)
  const sec = (n: number) => T('seconds', { n: fmt(n) })
  const secRange = (min: number, max: number) => T('seconds', { n: minMax(min, max) })
  const dist = (raw: number) => `${fmt(effRange(raw))} m`
  const kmh = (n: number) => `${fmt(n)} km/h`
  const line = (label: string, value: string): DetailLine => ({ kind: 'line', label, value })

  // abilities: one per kind, the last chosen one wins (as on the card)
  const ability = (has: (a: AbilityRow) => boolean) => [...lo.abilities].reverse().find(has)
  const radar = ability((a) => a.IsRadar)
  const laser = ability((a) => a.IsLaserDesignator)
  const sprint = ability((a) => a.IsInfantrySprint)
  const smoke = ability((a) => a.IsSmoke)
  const aps = ability((a) => a.IsAPS)
  const decoy = ability((a) => a.IsDecoy)
  const ecm = ability((a) => a.ECMAccuracyMultiplier !== 0 && a.ECMAccuracyMultiplier !== 1)
  const resupply = ability((a) => a.IsResupplyAbility)
  const sneak = ability((a) => a.IsSneakAbility)
  const autofire = ability((a) => a.IsArtilleryAutoFire)

  const blocks: DetailBlock[] = []

  // ── overview: category, cost, the delays the card's clock stat lists ──
  const timers = refundTimers(lo, weapons, (id) => db.ammunitions.get(id))
  blocks.push({
    title: T('overview'),
    items: [
      line(T('category'), L(UnitCategoryLocKey[unit.CategoryType], UnitCategoryType[unit.CategoryType] ?? '')),
      line(T('cost'), fmtInt(lo.cost)),
      { kind: 'sub', text: L('ui_infocard_refund', 'Return to battlegroup delay') },
      line(L('ui_infocard_refund_unscathed', 'Unscathed'), fmtDuration(timers.unscathed)),
      line(L('ui_infocard_refund_noammo', 'Out of ammo'), fmtDuration(timers.outOfAmmo)),
      line(L('ui_infocard_refund_death', 'Destroyed'), fmtDuration(timers.destroyed)),
    ],
    tags: [],
  })

  // ── protection ──
  const armor = lo.armor
  const protection: DetailItem[] = []
  if (armor && armor.MaxHealthPoints > 0)
    protection.push(line(L('ui_infocard_health', 'Hit points'), fmtInt(armor.MaxHealthPoints)))
  if (armor && armor.ArmorValue > 0) protection.push(line(L('ui_infocard_armor', 'Armor points'), fmtInt(armor.ArmorValue)))
  if (armor && (armor.KinArmorFront > 0 || armor.HeatArmorFront > 0 || armor.KinArmorSides > 0 || armor.KinArmorTop > 0))
    protection.push({
      kind: 'grid',
      head: [
        '',
        L('ui_infocard_armor_front', 'Front'),
        L('ui_infocard_armor_side', 'Sides'),
        L('ui_infocard_armor_rear', 'Rear'),
        L('ui_infocard_armor_top', 'Top'),
      ],
      rows: [
        {
          label: L('ui_infocard_armor_kinetic', 'Anti-Kinetic armor'),
          cells: [armor.KinArmorFront, armor.KinArmorSides, armor.KinArmorRear, armor.KinArmorTop].map(fmtInt),
        },
        {
          label: L('ui_infocard_armor_heat', 'Anti-Explosive armor'),
          cells: [armor.HeatArmorFront, armor.HeatArmorSides, armor.HeatArmorRear, armor.HeatArmorTop].map(fmtInt),
        },
      ],
    })
  if (lo.stealth > 0)
    protection.push(
      line(
        L('ui_infocard_stealth', 'Stealth'),
        lo.stealth === 1 ? '1' : T('stealthValue', { card: fmt(1 / lo.stealth), raw: fmt(lo.stealth) }),
      ),
    )
  if (ecm)
    protection.push(
      line(L('ui_infocard_ability_ecm', 'Electronic countermeasures'), T('ecmValue', { mult: fmt(ecm.ECMAccuracyMultiplier) })),
    )
  if (aps)
    protection.push(
      line(
        L('ui_infocard_ability_aps', 'Active protection system'),
        T('apsValue', { n: fmtInt(aps.APSQuantity), cd: sec(aps.APSCooldown) }),
      ),
    )
  if (decoy) {
    protection.push(
      line(
        L('ui_infocard_ability_decoys', 'Decoy flares'),
        T('decoyValue', { n: fmtInt(decoy.DecoyQuantity), dur: sec(decoy.DecoyDuration), cd: sec(decoy.DecoyCooldown) }),
      ),
    )
    if (decoy.DecoyAccuracyMultiplier > 0)
      protection.push(line(T('decoyEffect'), T('ecmValue', { mult: fmt(decoy.DecoyAccuracyMultiplier) })))
  }
  if (smoke) {
    protection.push(
      line(
        L('ui_infocard_ability_smoke', 'Smoke grenades'),
        T('smokeValue', { n: fmtInt(smoke.SmokeAmmunitionQuantity), cd: sec(smoke.SmokeCooldown) }),
      ),
    )
    const cloud = db.ammunitions.get(smoke.SmokeAmmunitionId)
    if (cloud && cloud.SmokeRadius > 0)
      protection.push(
        line(T('smokeCloud'), T('smokeCloudValue', { r: dist(cloud.SmokeRadius), dur: sec(cloud.SmokeDuration) })),
      )
  }
  if (protection.length) blocks.push({ title: T('protection'), items: protection, tags: [] })

  // ── mobility ──
  const mob = lo.mobility
  const squad = db.squadMembers.get(unit.Id) ?? []
  const mobility: DetailItem[] = []
  const mobilityTags: string[] = []
  if (mob) {
    if (unit.Type === AIRCRAFT) {
      const preset = mob.FlyPresetId ? db.flyPresets.get(mob.FlyPresetId) : undefined
      if (preset) {
        mobility.push(line(T('speed'), kmh(planeSpeed(preset))))
        if (mob.IsAfterburner && preset.AfterburnSpeed > preset.MaxSpeed)
          mobility.push(line(T('afterburnerSpeed'), kmh(speedKmh(preset.AfterburnSpeed))))
        if (preset.MinSpeed > 0) mobility.push(line(T('minSpeed'), kmh(speedKmh(preset.MinSpeed))))
        // the card's turn radius: ×2 like every distance, down to a multiple of 5
        const radius = roundHalfEven(effRange(planeTurnRadius(preset.MaxSpeedYaw, preset.MaxSpeed)))
        mobility.push(line(L('ui_infocard_plane_turn_radius', 'Turn radius'), `${Math.trunc(radius / 5) * 5} m`))
      }
      if (mob.LoiteringTime > 0) mobility.push(line(T('fuel'), sec(mob.LoiteringTime)))
      // with the afterburner on the tank lasts AfterBurningLoiteringTime
      // (UnitEcsBuilder: burn rate LoiteringTime / AfterBurningLoiteringTime)
      if (mob.IsAfterburner && mob.AfterBurningLoiteringTime > 0)
        mobility.push(line(T('afterburnerFuel'), sec(mob.AfterBurningLoiteringTime)))
    } else if (unit.Type === HELICOPTER) {
      mobility.push(line(T('speed'), kmh(mob.MaxSpeedRoad)))
      if (mob.Agility > 0) mobility.push(line(L('ui_infocard_agility', 'Agility'), fmt(mob.Agility)))
    } else if (unit.Type === SHIP) {
      mobility.push(line(T('speed'), kmh(mob.MaxSpeedWater)))
    } else {
      mobility.push(line(T('roadSpeed'), kmh(mob.MaxSpeedRoad)))
      mobility.push(line(T('offroadSpeed'), kmh(mob.MaxCrossCountrySpeed)))
      if (mob.MaxSpeedReverse > 0) mobility.push(line(L('ui_infocard_speed_back', 'Reverse speed'), kmh(mob.MaxSpeedReverse)))
      if (mob.MaxSpeedWater > 0) mobility.push(line(T('waterSpeed'), kmh(mob.MaxSpeedWater)))
    }
    if (mob.IsAmphibious) mobilityTags.push(L('ui_infocard_ability_amphibious', 'Amphibious'))
    if (mob.IsAirDroppable) mobilityTags.push(L('ui_infocard_ability_airdropable', 'Airdroppable'))
  }
  if (sprint)
    mobility.push(
      line(L('ui_infocard_ability_sprint', 'Sprint'), T('sprintValue', { dur: sec(sprint.SprintDuration), cd: sec(sprint.SprintCooldown) })),
    )
  if (unit.Type === INFANTRY) mobility.push(line(L('ui_infocard_squad_count', 'Squad members count'), String(squad.length)))
  if (unit.Type === INFANTRY || unit.Type === VEHICLE)
    mobility.push(line(L('ui_infocard_weight', 'Weight'), fmtInt(unit.Type === INFANTRY ? squad.length * 125 : unit.Weight)))
  if (mob && mob.HeavyLiftWeight > 0)
    mobility.push(line(L('ui_infocard_cargo_capacity', 'Heavy lift capacity'), fmtInt(mob.HeavyLiftWeight)))
  if (unit.InfantrySlots > 0) mobility.push(line(L('ui_infocard_cargo_seats', 'Seating capacity'), fmtInt(unit.InfantrySlots)))
  if (sneak) mobilityTags.push(L('ui_infocard_ability_sneak', 'Sneak'))
  if (mobility.length || mobilityTags.length) blocks.push({ title: T('mobility'), items: mobility, tags: mobilityTags })

  // ── vision: the best sensor per altitude; an active radar multiplies the
  // low and high values (FogOfWarUnit.CalculateVisionRangeForTarget) ──
  const best = (pick: (s: (typeof lo.sensors)[number]) => number) =>
    lo.sensors.length ? Math.max(...lo.sensors.map(pick)) : 0
  const optics = {
    ground: best((s) => s.OpticsGround),
    low: best((s) => s.OpticsLowAltitude),
    high: best((s) => s.OpticsHighAltitude),
  }
  const vision: DetailItem[] = []
  const visionTags: string[] = []
  if (radar)
    vision.push({
      kind: 'grid',
      head: ['', T('radarOff'), T('radarOn')],
      rows: [
        { label: T('ground'), cells: [dist(optics.ground), dist(optics.ground)] },
        { label: T('lowAlt'), cells: [dist(optics.low), dist(optics.low * radar.RadarLowAltOpticsModifier)] },
        { label: T('highAlt'), cells: [dist(optics.high), dist(optics.high * radar.RadarHighAltOpticsModifier)] },
      ],
    })
  else
    vision.push(
      line(T('ground'), dist(optics.ground)),
      line(T('lowAlt'), dist(optics.low)),
      line(T('highAlt'), dist(optics.high)),
    )
  if (radar) {
    if (radar.RadarSwitchCooldown > 0) vision.push(line(T('radarSwitch'), sec(radar.RadarSwitchCooldown)))
    if (radar.IsRadarStatic) visionTags.push(T('radarStatic'))
  }
  if (laser) {
    if (laser.LaserMaxRange > 0) vision.push(line(T('laserRange'), dist(laser.LaserMaxRange)))
    if (laser.LaserUsableInMove) visionTags.push(T('laserMoving'))
  }
  blocks.push({ title: T('recon'), items: vision, tags: visionTags })

  // ── supply ──
  if (resupply) {
    const tags: string[] = []
    if (resupply.CanHeal) tags.push(T('heals'))
    if (resupply.CanRepair) tags.push(T('repairs'))
    if (resupply.CanResupply) tags.push(T('rearms'))
    if (resupply.CanWorkOnMove) tags.push(T('worksOnMove'))
    blocks.push({
      title: T('supply'),
      items: [
        line(T('supplyTargets'), unitTypeNames(resupply.SupplyTargetsMask, L).join(' · ')),
        line(T('resupplyRadius'), dist(resupply.ResupplyRadius)),
        line(T('resupplyPoints'), fmtInt(resupply.ResupplyPoints)),
      ],
      tags,
    })
  }
  if (autofire) blocks[0]!.tags.push(L('ui_infocard_ability_autofire', 'Auto-fire'))

  const radarRange = radar
    ? { low: radar.RadarLowAltWeaponRangeModifier, high: radar.RadarHighAltWeaponRangeModifier }
    : null
  const weaponDetails = weapons.map((rw) =>
    buildWeapon(db, rw, unit.Type, radarRange, { L, T, sec, secRange, dist, line }),
  )

  const country = db.countries.get(unit.CountryId)
  return {
    name: lo.name,
    cost: fmtInt(lo.cost),
    flag: country?.FlagFileName ?? null,
    blocks,
    weapons: weaponDetails,
  }
}

interface Fmt {
  L(key: string | undefined, fallback: string): string
  T(key: DetailTextKey, vars?: Record<string, string | number>): string
  sec(n: number): string
  secRange(min: number, max: number): string
  dist(raw: number): string
  line(label: string, value: string): DetailLine
}

function buildWeapon(
  db: GameDb,
  rw: ResolvedWeapon,
  unitType: number,
  radarRange: { low: number; high: number } | null,
  f: Fmt,
): WeaponDetails {
  const { L, T, sec, secRange, line } = f
  const w = rw.weapon
  const items: DetailItem[] = []
  const tags: string[] = []
  if (!w.CanShootOnTheMove) tags.push(L('ui_infocard_weapon_static', "Can't shoot whilst moving"))
  if (w.AutoLoaded) tags.push(L('ui_infocard_weapon_autoloader', 'Autoloading'))
  if (w.Silent) tags.push(L('ui_infocard_weapon_silent', 'Suppressed'))
  if (w.CQC) tags.push(L('ui_infocard_weapon_cqc', 'Close quarter'))
  if (w.IsRadarDependent) tags.push(L('ui_infocard_weapon_radar_dependent', 'Radar required'))
  if (w.IsVerticalLauncher) tags.push(T('verticalLauncher'))

  const firstAmmo = rw.ammo.length ? db.ammunitions.get(rw.ammo[0]!.ammunitionId) : undefined
  const bombs = BOMB_WEAPONS.has(w.Type) || (firstAmmo != null && BOMB_TRAJECTORIES.has(firstAmmo.TrajectoryType))
  if (w.AimTimeMax > 0 && !bombs)
    items.push(line(L('ui_infocard_weapon_aimtime', 'Aim time'), secRange(w.AimTimeMin, w.AimTimeMax)))
  // an aircraft's racks and rails hold what they carry and never reload, so
  // the game lists magazine, reload and rate of fire for its gun alone
  const cycles = unitType !== UnitType.Aircraft || w.Type === PLANE_GUN
  // a shot of small arms and cannon fires HUDMultiplier rounds; the game
  // counts ammunition and rate of fire in rounds, so the magazine is given
  // in rounds too, bursts in shots
  const perShot = firstAmmo?.HUDMultiplier || 1
  if (cycles && perShot > 1) items.push(line(T('roundsPerShot'), fmtInt(perShot)))
  // a magazine bigger than all the ammunition carried (aircraft guns) never
  // reloads: it simply holds everything
  const carried = rw.ammo.reduce((n, r) => n + r.quantity, 0)
  const reloads = carried === 0 || w.MagazineSize * rw.count <= carried
  if (cycles && reloads && w.MagazineSize > 0)
    items.push(line(L('ui_infocard_weapon_magazinesize', 'Magazine size'), fmtInt(w.MagazineSize * perShot)))
  if (cycles && reloads && w.MagazineReloadTimeMax > 0)
    items.push(line(L('ui_infocard_weapon_reloadtime', 'Reload time'), secRange(w.MagazineReloadTimeMin, w.MagazineReloadTimeMax)))
  if (cycles && w.MagazineSize > 1) {
    // one shot per burst: the pause between bursts is the pause between shots
    if (w.ShotsPerBurstMax > 1) {
      items.push(line(T('burstShots'), minMax(w.ShotsPerBurstMin, w.ShotsPerBurstMax)))
      if (w.TimeBetweenShotsInBurst > 0) items.push(line(T('shotInterval'), sec(w.TimeBetweenShotsInBurst)))
      if (w.TimeBetweenBurstsMax > 0) items.push(line(T('burstInterval'), secRange(w.TimeBetweenBurstsMin, w.TimeBetweenBurstsMax)))
    } else if (w.TimeBetweenBurstsMax > 0)
      items.push(line(T('fireInterval'), secRange(w.TimeBetweenBurstsMin, w.TimeBetweenBurstsMax)))
  }
  const rof = bombs || !cycles ? 0 : rateOfFireSecond(w, 1) * SECONDS_PER_MINUTE * perShot
  if (rof > 0) {
    // where the game's weapon panel lists it (UnitInfoCard.OnWeaponButtonSelected:
    // direct-fire magazines other than main guns and rocket pods, and
    // grenade launchers) it is rounded to 5; elsewhere keep the decimals
    const gameShows =
      (w.MagazineSize > 1 && firstAmmo?.TrajectoryType === 10 && w.Type !== 110 && w.Type !== 140) || w.Type === 60
    const value = gameShows ? roundToMultiple(rof, RATE_OF_FIRE_STEP) : roundToMultiple(rof)
    items.push(line(T('rateOfFire'), T('perMinute', { n: fmt(value) })))
  }
  // the game lists these for ground units only; aircraft carry placeholders (20)
  if (unitType !== UnitType.Aircraft && unitType !== UnitType.Helicopter) {
    if (w.MultiTargetTracking > 1)
      items.push(line(L('ui_infocard_weapon_multitarget', 'Multi-targets'), fmtInt(w.MultiTargetTracking)))
    if (w.SimultaneousTracking > 1)
      items.push(line(L('ui_infocard_weapon_simtracking', 'Missiles per target'), fmtInt(w.SimultaneousTracking)))
  }
  if (SALVO_WEAPONS.has(w.Type) && w.NormalGroundAttackBurst > 0)
    items.push(
      line(T('salvo'), [w.ShortGroundAttackBurst, w.NormalGroundAttackBurst, w.LongGroundAttackBurst].map(fmtInt).join(' / ')),
    )
  const turret = rw.turretId != null ? db.turrets.get(rw.turretId) : undefined
  if (turret && unitType !== UnitType.Infantry) {
    const fixed = !turret.FullRotation && turret.LeftHorizontalAngle === 0 && turret.RightHorizontalAngle === 0
    if (!fixed && turret.HorizontalRotationSpeed > 0 && turret.HorizontalRotationSpeed < INSTANT_TRAVERSE)
      items.push(line(T('turretTraverse'), `${fmt(turret.HorizontalRotationSpeed)}°/s`))
    if (turret.FullRotation) items.push(line(T('traverseArc'), '360°'))
    else if (!fixed) items.push(line(T('traverseArc'), angleRange(turret.LeftHorizontalAngle, turret.RightHorizontalAngle)))
  }
  if (unitType !== UnitType.Infantry && (w.LowerVerticalAngle !== 0 || w.UpperVerticalAngles !== 0)) {
    items.push(line(T('elevation'), angleRange(w.LowerVerticalAngle, w.UpperVerticalAngles)))
    if (w.VerticalRotationSpeed > 0) items.push(line(T('elevationSpeed'), `${fmt(w.VerticalRotationSpeed)}°/s`))
  }

  return {
    name: db.cardLoc(w.HUDName) || w.Name || '',
    icon: w.HUDIcon,
    type: L(WeaponTypeLocKey[w.Type], WeaponType[w.Type] ?? ''),
    count: rw.count > 1 ? `×${rw.count}` : '',
    tags,
    items,
    ammo: rw.ammo.flatMap((r) => {
      const a = db.ammunitions.get(r.ammunitionId)
      return a ? [buildAmmo(db, a, r.quantity, w, radarRange, f)] : []
    }),
  }
}

/** the game's "Target - infantry" without its "Target - " */
function targetLabel(L: Fmt['L'], key: string, fallback: string): string {
  return L(key, fallback).replace(/^.*?-\s*/, '')
}

/** infantry, vehicles, helicopters, aircraft in a TargetType mask */
function unitTypeNames(mask: number, L: Fmt['L']): string[] {
  const names: string[] = []
  if (mask & UnitType.Infantry) names.push(targetLabel(L, 'ui_infocard_ammo_target_infantry', 'Target - infantry'))
  if (mask & UnitType.Vehicle) names.push(targetLabel(L, 'ui_infocard_ammo_target_vehicles', 'Target - vehicles'))
  if (mask & UnitType.Helicopter) names.push(targetLabel(L, 'ui_infocard_ammo_target_helicopters', 'Target - helicopters'))
  if (mask & UnitType.Aircraft) names.push(targetLabel(L, 'ui_infocard_ammo_target_air', 'Target - aircraft'))
  return names
}

/** two decimals, or two significant digits below 0.01 (never a bare 0) */
function fmtSmall(n: number): string {
  return n > 0 && n < 0.01 ? String(Number(n.toPrecision(2))) : fmt(n)
}

function angleRange(from: number, to: number): string {
  const signed = (n: number) => (n > 0 ? `+${fmt(n)}°` : `${fmt(n)}°`)
  return `${signed(Math.min(from, to))} ~ ${signed(Math.max(from, to))}`
}

function buildAmmo(
  db: GameDb,
  a: AmmunitionRow,
  quantity: number,
  w: WeaponRow,
  radarRange: { low: number; high: number } | null,
  f: Fmt,
): AmmoDetails {
  const { L, T, sec, secRange, dist, line } = f
  const items: DetailItem[] = []
  const tags: string[] = []

  // targets in the order of AmmoInfoExpansionPanel.SetTargetTraits; all four
  // missile kinds together read "missiles"
  const target = (key: string, fallback: string) => targetLabel(L, key, fallback)
  const targets: string[] = []
  // TargetType.Ground: shells that fire missions and force fire may use
  // (BattleSystemHelpers.SelectBestShellForGroundTarget)
  if (a.TargetType & 1) targets.push(T('groundPosition'))
  targets.push(...unitTypeNames(a.TargetType, L))
  if ((a.TargetType & T_MISSILES) === T_MISSILES) targets.push(target('ui_infocard_ammo_target_missiles', 'Target - missiles'))
  else {
    if (a.TargetType & UnitType.Projectile) targets.push(target('ui_infocard_ammo_target_projectiles', 'Target - projectiles'))
    if (a.TargetType & UnitType.SEADMissile) targets.push(T('antiRadiationMissiles'))
    if (a.TargetType & UnitType.CruiseMissile)
      targets.push(target('ui_infocard_ammo_target_cruise_missiles', 'Target - cruise missiles'))
    if (a.TargetType & UnitType.BallisticMissile)
      targets.push(target('ui_infocard_ammo_target_ballistic_missiles', 'Target - ballistic missiles'))
  }
  if (targets.length) items.push(line(T('targets'), targets.join(' · ')))

  if (a.LaserGuided) tags.push(L('ui_infocard_ammo_laser', 'Laser guided'))
  if (isTopArmorAttack(a)) tags.push(L('ui_infocard_ammo_top_attack', 'Top armor damage'))
  if (a.NoDamageFalloff && a.DamageOverTimeDuration > 0) tags.push(L('ui_infocard_ammo_napalm', 'Incendiary'))
  else if (a.NoDamageFalloff) tags.push(L('ui_infocard_ammo_cluster', 'Cluster'))
  if (a.Seeker === 200) tags.push(L('ui_infocard_ammo_sead', 'Anti-radiation'))
  if (a.Airburst) tags.push(T('airburst'))
  // cruise, ballistic and anti-radiation missiles: air defence may shoot them
  if (a.CanBeTargeted) tags.push(T('shotDown'))
  if (a.CanBeIntercepted) tags.push(L('ui_infocard_ammo_aps_target', 'Destroyed by APS'))
  if (a.CanReaquire) tags.push(T('reacquire'))

  // ranges as BattleSystemHelpers.GetAmmoShootingDistance takes them: low and
  // high fall back to the ground range, an active radar multiplies them
  if (!BOMB_TRAJECTORIES.has(a.TrajectoryType)) {
    const ground = a.GroundRange
    const low = a.LowAltRange || a.GroundRange
    const high = a.HighAltRange || a.GroundRange
    const rows: { label: string; line: string; raw: number; mult: number }[] = []
    if (ground > 0 && (a.TargetType & T_GROUND || !(a.TargetType & T_AIR)))
      rows.push({ label: T('ground'), line: T('groundRange'), raw: ground, mult: 1 })
    if (low > 0 && a.TargetType & T_AIR)
      rows.push({ label: T('lowAlt'), line: T('lowRange'), raw: low, mult: radarRange?.low ?? 1 })
    if (high > 0 && a.TargetType & UnitType.Aircraft)
      rows.push({ label: T('highAlt'), line: T('highRange'), raw: high, mult: radarRange?.high ?? 1 })
    if (radarRange && rows.length)
      items.push({
        kind: 'grid',
        head: [T('range'), T('radarOff'), T('radarOn')],
        rows: rows.map((r) => ({
          label: r.label,
          cells: [w.IsRadarDependent ? T('cantFire') : dist(r.raw), dist(r.raw * r.mult)],
        })),
      })
    else for (const r of rows) items.push(line(r.line, dist(r.raw)))
    if (a.MinimalRange > 0) items.push(line(T('minRange'), dist(a.MinimalRange)))
  }

  if (TrajectoryType[a.TrajectoryType])
    items.push(
      line(
        L('ui_infocard_ammo_trajectory', 'Shell trajectory'),
        L(TrajectoryLocKey[a.TrajectoryType], TrajectoryType[a.TrajectoryType]!),
      ),
    )
  // damage, supply weight and resupply time are per shot (HUDMultiplier rounds)
  const each = (label: string) => ((a.HUDMultiplier || 1) > 1 ? T('perShot', { label }) : T('perRound', { label }))
  const damageLabel = L('ui_infocard_ammo_damage', 'Damage')
  items.push(line((a.HUDMultiplier || 1) > 1 ? each(damageLabel) : damageLabel, fmt(roundToMultiple(a.Damage))))
  if (canDisplayDps(w.Type))
    items.push(
      line(
        L('ui_infocard_ammo_damage_per_second', 'Damage per second'),
        fmt(roundToMultiple(rateOfFireSecond(w) * a.Damage)),
      ),
    )
  if (a.StressDamage > 0)
    items.push(line((a.HUDMultiplier || 1) > 1 ? each(T('stressDamage')) : T('stressDamage'), fmt(a.StressDamage)))
  if (a.PenetrationAtMinRange > 0 || a.PenetrationAtGroundRange > 0) {
    if (a.PenetrationAtMinRange === a.PenetrationAtGroundRange)
      items.push(line(L('ui_infocard_ammo_penetration', 'Penetration'), `${fmt(a.PenetrationAtGroundRange)} mm`))
    else {
      items.push(line(T('penFar'), `${fmt(a.PenetrationAtGroundRange)} mm`))
      items.push(line(T('penNear'), `${fmt(a.PenetrationAtMinRange)} mm`))
    }
  }
  if (a.ArmorTargeted === 1 || a.ArmorTargeted === 2)
    items.push(
      line(
        T('damageType'),
        a.ArmorTargeted === 1 ? L('ui_infocard_ammo_kinetic', 'Kinetic damage') : L('ui_infocard_ammo_heat', 'Explosive damage'),
      ),
    )
  if (a.HealthAOERadius > 0) items.push(line(L('ui_infocard_ammo_radius_blast', 'Blast radius'), dist(a.HealthAOERadius)))
  if (a.StressAOERadius > 0) items.push(line(T('stressRadius'), dist(a.StressAOERadius)))
  if (a.RadioFuseDistance > 0) items.push(line(T('fuse'), dist(a.RadioFuseDistance)))
  if (a.DispersionHorizontalRadius > 0 || a.DispersionVerticalRadius > 0)
    items.push(
      line(
        L('ui_infocard_ammo_dispersion', 'Dispersion'),
        T('dispersionValue', { v: dist(a.DispersionVerticalRadius), h: dist(a.DispersionHorizontalRadius) }),
      ),
    )
  const guidance = (SEEKER_GUIDANCE[a.Seeker] ?? []).map((g) => L(g.key, g.fallback)).join(', ')
  if (guidance) items.push(line(L('ui_infocard_ammo_seeker_type', 'Guidance'), guidance))
  if (a.SeekerAngle > 0)
    items.push(line(T('seekerAngle'), T('seekerAngleValue', { full: fmt(a.SeekerAngle), half: fmt(a.SeekerAngle / 2) })))
  if (a.MaxSeekerDistance > 0) items.push(line(T('seekerRange'), dist(a.MaxSeekerDistance)))
  if (a.MaxSpeed > 0) items.push(line(L('ui_infocard_ammo_max_speed', 'Max speed'), `${fmt(speedKmh(a.MaxSpeed))} km/h`))
  if (a.MuzzleVelocity > 0) items.push(line(T('muzzleVelocity'), `${fmt(a.MuzzleVelocity)} m/s`))
  if (a.TrajectoryType >= 110 && a.RotationSpeed > 0) items.push(line(T('turnRate'), `${fmt(a.RotationSpeed)}°/s`))
  if (a.BurnTime > 0) items.push(line(T('burnTime'), sec(a.BurnTime)))
  if (a.AimTimeMaxOverride > 0) items.push(line(T('ammoAimTime'), secRange(a.AimTimeMinOverride, a.AimTimeMaxOverride)))
  if (a.DamageOverTimeDuration > 0) items.push(line(T('dotTime'), sec(a.DamageOverTimeDuration)))
  if (a.GenerateSmoke && a.SmokeRadius > 0)
    items.push(line(T('smokeCloud'), T('smokeCloudValue', { r: dist(a.SmokeRadius), dur: sec(a.SmokeDuration) })))
  if (a.IgnoreCover > 0) items.push(line(L('ui_infocard_ammo_ignore_cover', 'Ignore cover'), `${fmt(a.IgnoreCover * PERCENT)}%`))
  if (a.SupplyCost > 0) {
    items.push(line(each(L('ui_infocard_ammo_supply_cost', 'Supply weight')), `${fmt(a.SupplyCost)} kg`))
    items.push(
      line(each(L('ui_infocard_ammo_resupply_cost', 'Resupply cost')), T('points', { n: fmtSmall(a.SupplyCost * SUPPLY_POINT_COST) })),
    )
  }
  if (a.ResupplyTime > 0) items.push(line(each(L('ui_infocard_ammo_resupply_time', 'Resupply time')), sec(a.ResupplyTime)))

  return {
    name: db.cardLoc(a.HUDName) || a.Name || '',
    icon: a.HUDIcon,
    count: `×${fmtInt(quantity * (a.HUDMultiplier || 1))}`,
    tags,
    items,
  }
}
