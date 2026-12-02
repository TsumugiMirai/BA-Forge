// Full library cards kept in memory for the card preview. Each request to
// the server costs about two round trips (the browser's CORS check, then the
// request), so opening a card from far away took over a second; cards
// fetched once (or ahead of time, many in one request) open at once. An
// entry is used only while the library list still shows the same version,
// so a card saved meanwhile is fetched again.

import type { CloudCardRow } from './cloudCards'
import { getCloudCard, getCloudCards } from './cloudCards'

const MAX = 400
const rows = new Map<string, CloudCardRow>()
const pending = new Map<string, Promise<CloudCardRow | null>>()

const key = (id: string) => id.toLowerCase()

function keep(row: CloudCardRow) {
  rows.delete(key(row.id))
  rows.set(key(row.id), row)
  // forget the longest unused ones
  while (rows.size > MAX) rows.delete(rows.keys().next().value!)
}

/** the kept card, if it is still at `version` (any version when unknown) */
export function cachedCard(id: string, version?: number): CloudCardRow | null {
  const row = rows.get(key(id))
  return row && (version == null || row.version === version) ? row : null
}

/** the card from memory, else from the server (one request per card at a time) */
export function fetchCard(id: string, version?: number): Promise<CloudCardRow | null> {
  const kept = cachedCard(id, version)
  if (kept) {
    keep(kept)
    return Promise.resolve(kept)
  }
  const running = pending.get(key(id))
  if (running) return running
  const p = getCloudCard(id)
    .then((row) => {
      if (row) keep(row)
      return row
    })
    .finally(() => pending.delete(key(id)))
  pending.set(key(id), p)
  return p
}

/** Fetch the cards not kept yet (at their listed version), many per request,
 *  in the background; failures are left for fetchCard to retry. */
export async function prefetchCards(cards: { id: string; version?: number }[]): Promise<void> {
  const missing = [...new Set(cards.filter((c) => !cachedCard(c.id, c.version) && !pending.has(key(c.id))).map((c) => c.id))]
  for (let i = 0; i < missing.length; i += 25) {
    const ids = missing.slice(i, i + 25)
    const p = getCloudCards(ids)
    // single fetches of these wait for this request instead of starting their own
    const each = (id: string) => p.then((list) => list.find((r) => key(r.id) === key(id)) ?? null)
    for (const id of ids) pending.set(key(id), each(id))
    try {
      for (const row of await p) keep(row)
    } catch {
      // not fatal: opening the card fetches it
    } finally {
      for (const id of ids) pending.delete(key(id))
    }
  }
}
