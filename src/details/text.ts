import type { Lang } from '../state/store'

// Labels of the unit details page that the game's language files have no key
// for (the ones they have come from db.cardLocOr).
const TEXT = {
  notFound: { eng: 'No such unit', chi: '没有这个单位' },

  overview: { eng: 'Overview', chi: '概况' },
  protection: { eng: 'Protection', chi: '防护' },
  mobility: { eng: 'Mobility', chi: '机动' },
  recon: { eng: 'Vision', chi: '视野' },
  supply: { eng: 'Supply', chi: '补给' },
  weapons: { eng: 'Weapons', chi: '武器' },

  category: { eng: 'Category', chi: '类别' },
  cost: { eng: 'Cost', chi: '价格' },

  stealthValue: { eng: '{card} (enemy detection range ×{raw})', chi: '{card}（敌方对它的探测距离 ×{raw}）' },
  ecmValue: { eng: 'incoming missile accuracy ×{mult}', chi: '来袭导弹精度 ×{mult}' },
  apsValue: { eng: '{n} charges, cooldown {cd}', chi: '{n} 次，冷却 {cd}' },
  decoyValue: { eng: '{n} charges, each lasts {dur}, cooldown {cd}', chi: '{n} 次，每次持续 {dur}，冷却 {cd}' },
  decoyEffect: { eng: 'Each decoy', chi: '每个诱饵' },
  smokeValue: { eng: '{n} charges, cooldown {cd}', chi: '{n} 次，冷却 {cd}' },
  smokeCloud: { eng: 'Smoke screen', chi: '烟幕' },
  smokeCloudValue: { eng: 'radius {r}, lasts {dur}', chi: '半径 {r}，持续 {dur}' },

  roadSpeed: { eng: 'Road speed', chi: '公路速度' },
  offroadSpeed: { eng: 'Off-road speed', chi: '越野速度' },
  speed: { eng: 'Speed', chi: '速度' },
  waterSpeed: { eng: 'Water speed', chi: '水上速度' },
  afterburnerSpeed: { eng: 'Afterburner speed', chi: '加力速度' },
  minSpeed: { eng: 'Minimum speed', chi: '最低速度' },
  fuel: { eng: 'Fuel (time in the air)', chi: '燃油（滞空时间）' },
  afterburnerFuel: { eng: 'Time in the air on full afterburner', chi: '全程开加力滞空时间' },
  sprintValue: { eng: 'lasts {dur}, cooldown {cd}', chi: '持续 {dur}，冷却 {cd}' },

  ground: { eng: 'Ground', chi: '地面' },
  lowAlt: { eng: 'Low altitude', chi: '低空' },
  highAlt: { eng: 'High altitude', chi: '高空' },
  radarOff: { eng: 'Radar off', chi: '不开雷达' },
  radarOn: { eng: 'Radar on', chi: '开雷达' },
  cantFire: { eng: 'can’t fire', chi: '不能开火' },
  radarSwitch: { eng: 'Radar on/off cooldown', chi: '雷达开关冷却' },
  radarStatic: { eng: 'Radar switches off when moving', chi: '移动时雷达自动关闭' },
  laserRange: { eng: 'Laser designation range', chi: '激光指示距离' },
  laserMoving: { eng: 'Designates on the move', chi: '行进间可激光指示' },

  resupplyRadius: { eng: 'Resupply radius', chi: '补给半径' },
  resupplyPoints: { eng: 'Supply carried', chi: '携带补给' },
  supplyTargets: { eng: 'Supplies', chi: '补给对象' },
  heals: { eng: 'Heals', chi: '可治疗' },
  repairs: { eng: 'Repairs', chi: '可维修' },
  rearms: { eng: 'Rearms', chi: '可补充弹药' },
  worksOnMove: { eng: 'Works on the move', chi: '行进间可补给' },

  fireInterval: { eng: 'Time between shots', chi: '射击间隔' },
  roundsPerShot: { eng: 'Rounds per shot', chi: '每次射击发数' },
  burstShots: { eng: 'Shots per burst', chi: '每轮射击次数' },
  shotInterval: { eng: 'Time between shots in a burst', chi: '轮内射击间隔' },
  burstInterval: { eng: 'Time between bursts', chi: '每轮间隔' },
  rateOfFire: { eng: 'Rate of fire (with pauses and reloads)', chi: '实际射速（含间隔和装填）' },
  perMinute: { eng: '{n} rounds/min', chi: '{n} 发/分钟' },
  salvo: { eng: 'Salvo size (short / normal / long)', chi: '齐射发数（短 / 中 / 长）' },
  turretTraverse: { eng: 'Turret traverse speed', chi: '炮塔转速' },
  traverseArc: { eng: 'Traverse arc', chi: '水平射界' },
  elevation: { eng: 'Elevation', chi: '俯仰角' },
  elevationSpeed: { eng: 'Elevation speed', chi: '俯仰速度' },
  verticalLauncher: { eng: 'Vertical launch', chi: '垂直发射' },

  targets: { eng: 'Targets', chi: '可攻击目标' },
  range: { eng: 'Range', chi: '射程' },
  groundRange: { eng: 'Ground range', chi: '地面射程' },
  lowRange: { eng: 'Low-altitude range', chi: '低空射程' },
  highRange: { eng: 'High-altitude range', chi: '高空射程' },
  groundPosition: { eng: 'ground position', chi: '地面位置' },
  minRange: { eng: 'Minimum range', chi: '最小射程' },
  stressDamage: { eng: 'Suppression damage', chi: '压制伤害' },
  penFar: { eng: 'Penetration at max range', chi: '穿深（最大射程处）' },
  penNear: { eng: 'Penetration at point blank', chi: '穿深（贴近）' },
  damageType: { eng: 'Damage type', chi: '伤害类型' },
  stressRadius: { eng: 'Suppression radius', chi: '压制半径' },
  fuse: { eng: 'Proximity fuse distance', chi: '近炸距离' },
  dispersionValue: { eng: 'vertical {v}, horizontal {h}', chi: '纵向 {v}，横向 {h}' },
  seekerAngle: { eng: 'Seeker field of view', chi: '导引头视场角' },
  seekerAngleValue: { eng: '{full}° (±{half}° off the axis)', chi: '{full}°（偏离弹轴 ±{half}°）' },
  seekerRange: { eng: 'Seeker range', chi: '导引头距离' },
  muzzleVelocity: { eng: 'Muzzle velocity', chi: '初速' },
  turnRate: { eng: 'Turn rate', chi: '转向速度' },
  burnTime: { eng: 'Motor burn time', chi: '发动机工作时间' },
  ammoAimTime: { eng: 'Aim time with this ammunition', chi: '瞄准时间（用此弹药时）' },
  dotTime: { eng: 'Burn duration', chi: '燃烧持续时间' },
  airburst: { eng: 'Airburst', chi: '空爆' },
  shotDown: { eng: 'Can be shot down by air defence', chi: '可被防空武器拦截' },
  antiRadiationMissiles: { eng: 'anti-radiation missiles', chi: '反辐射导弹' },
  reacquire: { eng: 'Can reacquire its target', chi: '丢失目标后可重新锁定' },
  perRound: { eng: '{label} (per round)', chi: '{label}（每发）' },
  perShot: { eng: '{label} (per shot)', chi: '{label}（每次射击）' },
  points: { eng: '{n} pts', chi: '{n} 点' },

  seconds: { eng: '{n} s', chi: '{n} 秒' },
} satisfies Record<string, Record<Lang, string>>

export type DetailTextKey = keyof typeof TEXT

/** a details label in the UI language, `{name}` placeholders filled in */
export function dt(lang: Lang, key: DetailTextKey, vars?: Record<string, string | number>): string {
  let s: string = TEXT[key][lang]
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v))
  return s
}
