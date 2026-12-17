// Resolves sprite/portrait names from game data to URLs under public/assets/,
// as laid out by scripts/extract-assets.mjs (see docs/extracted/ASSETS.md).
// Missing files should fail gracefully in the renderer.
//
// The pictures are kept as PNG in the repository (other tools read them);
// the published site also has a WebP copy of each (made at build time by
// vite.config.ts), which is much smaller, so built pages ask for those.

const BASE = import.meta.env.BASE_URL
/** extension of the game pictures that are PNG in the repository */
const IMG = import.meta.env.PROD ? 'webp' : 'png'
const ASSETS = `${BASE}assets/`

/** An image URL stored on a card (a game picture's address, or an uploaded
 *  data URL): the game pictures' PNG addresses become their WebP copies on
 *  the published site. */
export function assetSrc(url: string | null | undefined): string | null {
  if (!url) return null
  if (IMG === 'webp' && url.startsWith(ASSETS) && url.endsWith('.png') && !url.startsWith(`${ASSETS}portraits/`))
    return `${url.slice(0, -4)}.webp`
  return url
}

function passthrough(name: string): boolean {
  return name.startsWith('data:') || name.startsWith('blob:')
}

/** True for user-uploaded images (data/blob URLs) vs. game sprite names.
 *  Callers use this to skip sprite-only styling like the weapon mirror. */
export function isUploadedImage(name: string | null): boolean {
  return !!name && passthrough(name)
}

function enc(name: string): string {
  return encodeURIComponent(name)
}

/** Infocard stat/trait/ability icons (InfocardConfig names, e.g. "Forward speed.car"). */
export function iconUrl(name: string | null): string | null {
  if (!name) return null
  if (passthrough(name)) return name
  return `${BASE}assets/icons/${enc(name)}.${IMG}`
}

/** Card chrome sprites (gradient strips, borders, badges). */
export function chromeUrl(name: string): string {
  return `${BASE}assets/chrome/${enc(name)}.${IMG}`
}

// Weapons.HUDIcon values with no matching sprite file in the export: three
// case mismatches (the game resolves sprites case-insensitively; our static
// host does not). Build 1.2.0.3 now supplies VEH_MilanER itself.
const WEAPON_ICON_FIXES: Record<string, string> = {
  INF_Mk46: 'INF_MK46',
  Stinger_x4: 'STINGER_x4',
  Kh_101: 'KH_101',
}

/** Weapon silhouettes; Weapons.HUDIcon, e.g. "2A72". */
export function weaponIconUrl(name: string | null): string | null {
  if (!name) return null
  if (passthrough(name)) return name
  return `${BASE}assets/weapons/${enc(WEAPON_ICON_FIXES[name] ?? name)}.${IMG}`
}

const OPTIONS = `${ASSETS}options/`

/** Pictures of modification options; Options.OptionPicture, e.g. "ARMOR2". */
export function optionPictureUrl(name: string): string {
  return `${OPTIONS}${enc(name)}.${IMG}`
}

/** An option picture is drawn as it is shown ("x4" on it), while weapon
 *  silhouettes are mirrored. */
export function isOptionPicture(url: string | null): boolean {
  return !!url && url.startsWith(OPTIONS)
}

/** Ammo silhouettes; Ammunitions.HUDIcon, e.g. "AMMO_TOW_2A". */
export function ammoIconUrl(name: string | null): string | null {
  if (!name) return null
  if (passthrough(name)) return name
  return `${BASE}assets/ammo/${enc(name)}.${IMG}`
}

/** Country flags; Countries.FlagFileName, e.g. "usa flag". */
export function flagUrl(name: string | null): string | null {
  if (!name) return null
  if (passthrough(name)) return name
  return `${BASE}assets/flags/${enc(name)}.${IMG}`
}

/** Specialization emblems; Specializations.Icon, e.g. "SPEC_RU_VDV". */
export function specIconUrl(name: string | null): string | null {
  return name ? `${BASE}assets/specs/${enc(name)}.${IMG}` : null
}

/** The picture of a specialization; Specializations.Illustration, e.g.
 *  "RU_SPEC_VDV" (one DLC's is a whole path). */
export function specIllustrationUrl(name: string | null): string | null {
  const file = name?.split('/').pop()?.replace(/\.png$/i, '')
  return file ? `${BASE}assets/specs/illustrations/${enc(file)}.webp` : null
}

// These DLC3/DLC4 rows store bare names instead of exported directory paths.
const PORTRAIT_FIXES: Record<string, string> = {
  TOS2_TOSOCHKA: 'DLC3/TOS2_TOSOCHKA/TOS2_TOSOCHKA',
  YAK130: 'DLC3/YAK130/YAK130',
  SHCHUKA: 'DLC3/SHCHUKA/SHCHUKA',
  '2S43_MALVA': 'DLC3/2S43_MALVA/2S43_MALVA',
  CRRC: 'DLC4/CRRC/CRRC',
}

/** Unit portraits; PortraitFileName like "US\\HIMARS\\HIMARS" (816×550, webp). */
export function portraitUrl(name: string | null): string | null {
  if (!name) return null
  if (passthrough(name)) return name
  const path = (PORTRAIT_FIXES[name] ?? name).replace(/\\/g, '/').split('/').map(enc).join('/')
  return `${BASE}assets/portraits/${path}.webp`
}

/** Unit thumbnails (Arsenal grid labels), e.g. "US_HIMARS-Label" (416×216). */
export function thumbnailUrl(name: string | null): string | null {
  if (!name) return null
  if (passthrough(name)) return name
  const path = name.replace(/\\/g, '/').split('/').map(enc).join('/')
  return `${BASE}assets/thumbnails/${path}.${IMG}`
}

/** A unit thumbnail's address as a card stores it: the PNG, which assetSrc
 *  shows as the published WebP copy. */
export function thumbnailRef(name: string | null): string | null {
  if (!name) return null
  if (passthrough(name)) return name
  const path = name.replace(/\\/g, '/').split('/').map(enc).join('/')
  return `${BASE}assets/thumbnails/${path}.png`
}
