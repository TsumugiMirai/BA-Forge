import type { GameDb } from '../data/db'

/** lowercase, without spaces and punctuation: "T-90 M" and "t90m" match */
export function normalizeSearch(s: string): string {
  return s.toLowerCase().replace(/[\s\-_.·'’/()（）]+/g, '')
}

const searchCache = new WeakMap<GameDb, Map<number, string>>()

/** every name a unit goes by (variants too), normalized, one per line */
function searchText(db: GameDb, id: number): string {
  let map = searchCache.get(db)
  if (!map) searchCache.set(db, (map = new Map()))
  let text = map.get(id)
  if (text == null) {
    text = db
      .unitSearchText(id)
      .split('\n')
      .map(normalizeSearch)
      .join('\n')
    map.set(id, text)
  }
  return text
}

/** the whole query (spaces and dashes ignored: "su 34" = "Su-34") is part
 *  of one of the unit's names */
export function matchesWhole(db: GameDb, id: number, query: string): boolean {
  const q = normalizeSearch(query)
  return !q || searchText(db, id).includes(q)
}

/** every word of the query is part of the unit's names */
export function matchesWords(db: GameDb, id: number, query: string): boolean {
  const words = query.split(/\s+/).map(normalizeSearch).filter(Boolean)
  const text = searchText(db, id)
  return words.every((w) => text.includes(w))
}

/** the units whose names contain the query as a whole; only when none does,
 *  those whose names contain all its words ("vdv kornet") */
export function filterBySearch<T extends { Id: number }>(db: GameDb, units: T[], query: string): T[] {
  if (!query.trim()) return units
  const whole = units.filter((u) => matchesWhole(db, u.Id, query))
  return whole.length > 0 ? whole : units.filter((u) => matchesWords(db, u.Id, query))
}
