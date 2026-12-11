// Battlegroups (卡组) and the game's rules for them, from the game tables:
// - two specializations of one nation; their points per category add up
//   (Specializations.ReconPoints…), and so do their card slots, up to seven
//   in a row as on the game's screen;
// - a card is a unit offered by one of the two, with its modifications, how
//   many of it (SpecializationAvailabilities.MaxAvailabilityXp0, shared by
//   all its cards) and, for infantry, a transport (TransportAvailabilities)
//   with its own number, at most one per squad; the transports' points count
//   in the infantry's row (checked against battlegroups made in the game);
// - a category may go over by 10%, the whole not over Countries.MaxPoints
//   (the game's own "army builder rule" hint), and with 9500 points or fewer
//   it counts as incomplete.

import type { GameDb } from '../data/db'
import type { VariantSelection } from '../data/resolve'
import { resolveCard } from '../data/resolve'
import type { CountryRow, OptionRow, SpecializationRow, UnitRow } from '../data/types'
import { costNumber } from '../cloud/cloudCards'

export interface DeckTransport {
  unitId: number
  selection: VariantSelection
  /** at most the card's own count */
  count: number
}

export interface DeckCard {
  id: string
  unitId: number
  count: number
  selection: VariantSelection
  /** null = on foot */
  transport: DeckTransport | null
}

export interface Deck {
  id: string
  name: string
  specs: [number, number]
  /** in the order shown (each card goes to its unit's category row) */
  cards: DeckCard[]
  favorite: boolean
  updatedAt: number
}

/** categories in the game's order (Logistic has no units) */
export const DECK_CATEGORIES = [0, 1, 2, 3, 5, 6] as const
export const MAX_ROW_SLOTS = 7
/** how far a category may go over its points */
const OVERFLOW = 1.1
const DEFAULT_MAX_POINTS = 10000
/** a battlegroup needs more points than this to be played */
const INCOMPLETE_POINTS = 9500

/** the army builder's own row names ("战机" for aircraft) */
export const DECK_CATEGORY_KEY: Record<number, string> = {
  0: 'ui_units_shop_cathegory_rec',
  1: 'ui_units_shop_cathegory_inf',
  2: 'ui_units_shop_cathegory_veh',
  3: 'ui_units_shop_cathegory_sup',
  5: 'ui_units_shop_cathegory_hel',
  6: 'ui_units_shop_cathegory_air',
}

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

// ── Specializations ──────────────────────────────────────────────────────

export function specPoints(s: SpecializationRow, cat: number): number {
  switch (cat) {
    case 0: return s.ReconPoints
    case 1: return s.InfantryPoints
    case 2: return s.CombatPoints
    case 3: return s.SupportPoints
    case 5: return s.HelicoptersPoints
    case 6: return s.AirPoints
    default: return 0
  }
}

function specSlots(s: SpecializationRow, cat: number): number {
  switch (cat) {
    case 0: return s.ReconSlots
    case 1: return s.InfantrySlots
    case 2: return s.CombatSlots
    case 3: return s.SupportSlots
    case 5: return s.HelicoptersSlots
    case 6: return s.AirSlots
    default: return 0
  }
}

export function specName(db: GameDb, s: SpecializationRow): string {
  return db.locOr(s.UIName, s.Name ?? String(s.Id))
}

export function deckSpecs(db: GameDb, deck: Pick<Deck, 'specs'>): SpecializationRow[] {
  return deck.specs.map((id) => db.specializations.get(id)).filter((s): s is SpecializationRow => !!s)
}

export function deckCountryId(db: GameDb, deck: Pick<Deck, 'specs'>): number | null {
  return deckSpecs(db, deck)[0]?.CountryId ?? null
}

/** the nations of a battlegroup's specializations: one, or two for one that
 *  mixes them (which the game does not allow, the site does) */
export function deckCountries(db: GameDb, deck: Pick<Deck, 'specs'>): CountryRow[] {
  const ids = [...new Set(deckSpecs(db, deck).map((s) => s.CountryId))]
  return ids.map((id) => db.countries.get(id)).filter((c): c is CountryRow => !!c)
}

export function categoryPoints(db: GameDb, deck: Pick<Deck, 'specs'>, cat: number): number {
  return deckSpecs(db, deck).reduce((n, s) => n + specPoints(s, cat), 0)
}

export function categorySlots(db: GameDb, deck: Pick<Deck, 'specs'>, cat: number): number {
  return Math.min(MAX_ROW_SLOTS, deckSpecs(db, deck).reduce((n, s) => n + specSlots(s, cat), 0))
}

export function maxPoints(db: GameDb, deck: Pick<Deck, 'specs'>): number {
  const caps = deckCountries(db, deck).map((c) => c.MaxPoints || DEFAULT_MAX_POINTS)
  return caps.length > 0 ? Math.min(...caps) : DEFAULT_MAX_POINTS
}

// ── Units on offer ───────────────────────────────────────────────────────

export interface DeckOffer {
  unit: UnitRow
  specId: number
  /** most of this unit in the whole battlegroup */
  max: number
  /** transports it can be given */
  transports: UnitRow[]
}

const offerCache = new WeakMap<GameDb, Map<number, DeckOffer[]>>()

/** what a specialization offers */
export function specOffers(db: GameDb, specId: number): DeckOffer[] {
  let bySpec = offerCache.get(db)
  if (!bySpec) {
    bySpec = new Map()
    const transports = new Map<number, UnitRow[]>()
    for (const r of db.tables.TransportAvailabilities) {
      const unit = db.units.get(r.UnitId)
      if (!unit) continue
      const list = transports.get(r.SpecializationAvailabilityId)
      if (list) list.push(unit)
      else transports.set(r.SpecializationAvailabilityId, [unit])
    }
    for (const r of db.tables.SpecializationAvailabilities) {
      const unit = db.units.get(r.UnitId)
      if (!unit) continue
      const offer: DeckOffer = {
        unit,
        specId: r.SpecializationId,
        max: r.MaxAvailabilityXp0,
        transports: transports.get(r.Id) ?? [],
      }
      const list = bySpec.get(r.SpecializationId)
      if (list) list.push(offer)
      else bySpec.set(r.SpecializationId, [offer])
    }
    offerCache.set(db, bySpec)
  }
  return bySpec.get(specId) ?? []
}

/** what a battlegroup can take of a category, by name as in the game */
export function categoryOffers(db: GameDb, deck: Pick<Deck, 'specs'>, cat: number): DeckOffer[] {
  return deck.specs
    .flatMap((id) => specOffers(db, id))
    .filter((o) => o.unit.CategoryType === cat)
    .sort((a, b) => {
      const [x, y] = [a.unit.HUDName ?? '', b.unit.HUDName ?? '']
      return x < y ? -1 : x > y ? 1 : 0 // letter by letter: 2S23 before 2S9
    })
}

export function offerOf(db: GameDb, deck: Pick<Deck, 'specs'>, unitId: number): DeckOffer | null {
  for (const id of deck.specs) {
    const offer = specOffers(db, id).find((o) => o.unit.Id === unitId)
    if (offer) return offer
  }
  return null
}

/** how many more of a unit the battlegroup may take */
export function remaining(db: GameDb, deck: Deck, unitId: number): number {
  const used = deck.cards.reduce((n, c) => n + (c.unitId === unitId ? c.count : 0), 0)
  return Math.max(0, (offerOf(db, deck, unitId)?.max ?? 0) - used)
}

// ── A unit with its modifications ────────────────────────────────────────

/** the chosen option of each of a unit's modification slots */
function chosenOptions(db: GameDb, unitId: number, selection: VariantSelection): OptionRow[] {
  const mods = [...(db.unitModifications.get(unitId) ?? [])].sort((a, b) => a.Order - b.Order || a.Id - b.Id)
  const out: OptionRow[] = []
  for (const mod of mods) {
    const opts = [...(db.modificationOptions.get(mod.Id) ?? [])].sort((a, b) => a.Order - b.Order || a.Id - b.Id)
    const opt = opts.find((o) => o.Id === selection[mod.Id]) ?? opts.find((o) => o.IsDefault) ?? opts[0]
    if (opt) out.push(opt)
  }
  return out
}

export interface UnitVariant {
  name: string
  cost: number
  /** arsenal silhouette file */
  thumb: string | null
}

const variantCache = new WeakMap<GameDb, Map<string, UnitVariant>>()

export function unitVariant(db: GameDb, unitId: number, selection: VariantSelection): UnitVariant {
  let cache = variantCache.get(db)
  if (!cache) variantCache.set(db, (cache = new Map()))
  const key = `${unitId}:${JSON.stringify(selection)}`
  let v = cache.get(key)
  if (!v) {
    const unit = db.units.get(unitId)!
    const options = chosenOptions(db, unitId, selection)
    let thumb = unit.ThumbnailFileName
    for (const o of options) {
      thumb = (o.ReplaceUnitId && db.units.get(o.ReplaceUnitId)?.ThumbnailFileName) || thumb
      thumb = o.ThumbnailOverride || thumb
    }
    const card = resolveCard(db, unitId, selection)
    v = { name: card.name.trim(), cost: costNumber(card.cost) ?? unit.Cost, thumb }
    cache.set(key, v)
  }
  return v
}

// ── Points ───────────────────────────────────────────────────────────────

/** a card's points, its transports included */
export function cardCost(db: GameDb, card: DeckCard): number {
  const t = card.transport
  return (
    unitVariant(db, card.unitId, card.selection).cost * card.count +
    (t ? unitVariant(db, t.unitId, t.selection).cost * t.count : 0)
  )
}

/** a card with another number of units (no more transports than that) */
export function withCount(card: DeckCard, count: number): DeckCard {
  const t = card.transport
  return { ...card, count, transport: t && t.count > count ? { ...t, count } : t }
}

export function cardCategory(db: GameDb, card: DeckCard): number {
  return db.units.get(card.unitId)?.CategoryType ?? -1
}

export function categoryCards(db: GameDb, deck: Deck, cat: number): DeckCard[] {
  return deck.cards.filter((c) => cardCategory(db, c) === cat)
}

/** ok, over its points but within the 10% allowed, or over that */
export type Load = 'ok' | 'over' | 'invalid'

export interface RowLoad {
  used: number
  cap: number
  state: Load
}

export function categoryLoad(db: GameDb, deck: Deck, cat: number): RowLoad {
  const used = categoryCards(db, deck, cat).reduce((n, c) => n + cardCost(db, c), 0)
  const cap = categoryPoints(db, deck, cat)
  // in whole points, so a tenth that floats up by a hair counts as a tenth
  const limit = Math.round(cap * OVERFLOW)
  return { used, cap, state: used <= cap ? 'ok' : used <= limit ? 'over' : 'invalid' }
}

export function deckLoad(db: GameDb, deck: Deck): RowLoad {
  const used = deck.cards.reduce((n, c) => n + cardCost(db, c), 0)
  const cap = maxPoints(db, deck)
  return { used, cap, state: used <= cap ? 'ok' : 'invalid' }
}

/** what the game says about a battlegroup in its list */
export function deckStatus(db: GameDb, deck: Deck): 'ok' | 'incomplete' | 'invalid' {
  const total = deckLoad(db, deck)
  if (total.state === 'invalid') return 'invalid'
  if (DECK_CATEGORIES.some((c) => categoryLoad(db, deck, c).state === 'invalid')) return 'invalid'
  return total.used > INCOMPLETE_POINTS ? 'ok' : 'incomplete'
}

// ── Reading decks back (this browser's, or shared ones) ──────────────────

function cleanSelection(db: GameDb, unitId: number, raw: unknown): VariantSelection {
  const out: VariantSelection = {}
  if (!raw || typeof raw !== 'object') return out
  for (const mod of db.unitModifications.get(unitId) ?? []) {
    const id = Number((raw as Record<string, unknown>)[mod.Id])
    if ((db.modificationOptions.get(mod.Id) ?? []).some((o) => o.Id === id)) out[mod.Id] = id
  }
  return out
}

/** a number read from outside, as a count from 1 to `max` */
function whole(n: unknown, max: number): number {
  return Math.min(max, Math.max(1, Math.round(Number(n)) || 1))
}

/** A deck read from outside, with whatever the game data does not know (or
 *  the rules do not allow) left out; null when it is no deck at all. */
export function cleanDeck(db: GameDb, raw: unknown): Deck | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Partial<Deck>
  if (!Array.isArray(d.specs) || d.specs.length !== 2 || d.specs[0] === d.specs[1]) return null
  const specs = d.specs.map((id) => db.specializations.get(id))
  // of the arsenal's nations; the two may differ (a mixed battlegroup)
  const nations = new Set(db.armoryCountries().map((c) => c.Id))
  if (!specs[0] || !specs[1] || !nations.has(specs[0].CountryId) || !nations.has(specs[1].CountryId)) return null
  const deck: Deck = {
    id: typeof d.id === 'string' && d.id ? d.id : newId(),
    name: typeof d.name === 'string' ? d.name.slice(0, 60) : '',
    specs: [d.specs[0], d.specs[1]],
    cards: [],
    favorite: !!d.favorite,
    updatedAt: Number(d.updatedAt) || Date.now(),
  }
  const ids = new Set<string>()
  for (const c of Array.isArray(d.cards) ? d.cards : []) {
    const offer = c && typeof c === 'object' ? offerOf(db, deck, c.unitId) : null
    if (!offer) continue
    const cat = offer.unit.CategoryType
    const room = remaining(db, deck, c.unitId)
    // a unit has one card only: a second one's go to the first
    const same = deck.cards.find((x) => x.unitId === c.unitId)
    if (same) {
      if (room > 0) same.count += whole(c.count, room)
      if (same.transport && same.transport.unitId === c.transport?.unitId)
        same.transport.count = whole(same.transport.count + whole(c.transport.count ?? c.count, same.count), same.count)
      continue
    }
    if (room === 0 || categoryCards(db, deck, cat).length >= categorySlots(db, deck, cat)) continue
    const t = c.transport
    const carrier = t ? offer.transports.find((u) => u.Id === t.unitId) : undefined
    const id = typeof c.id === 'string' && c.id && !ids.has(c.id) ? c.id : newId()
    ids.add(id)
    const count = whole(c.count, room)
    deck.cards.push({
      id,
      unitId: c.unitId,
      count,
      selection: cleanSelection(db, c.unitId, c.selection),
      transport:
        t && carrier
          ? { unitId: carrier.Id, selection: cleanSelection(db, carrier.Id, t.selection), count: whole(t.count ?? count, count) }
          : null,
    })
  }
  return deck
}
