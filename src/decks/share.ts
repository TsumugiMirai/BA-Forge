// A battlegroup as text: "BA1." and its content, short enough for a chat
// message, and a link (…/BA-Forge/#decks=<code>) that opens it on this site.

import type { GameDb } from '../data/db'
import type { VariantSelection } from '../data/resolve'
import type { Deck } from './deckModel'
import { cleanDeck } from './deckModel'

const PREFIX = 'BA1.'
const LINK = '#decks='

/** options as a flat [slot, option, slot, option…] list */
type Options = number[]
type PackedCard = [unit: number, count: number, options: Options, transport?: number, transportOptions?: Options, transports?: number]

const pack = (s: VariantSelection): Options => Object.entries(s).flatMap(([k, v]) => [Number(k), v])

function unpack(list: unknown): VariantSelection {
  const out: VariantSelection = {}
  if (Array.isArray(list)) for (let i = 0; i + 1 < list.length; i += 2) out[Number(list[i])] = Number(list[i + 1])
  return out
}

export function deckCode(deck: Deck): string {
  const cards = deck.cards.map((c): PackedCard =>
    c.transport
      ? [c.unitId, c.count, pack(c.selection), c.transport.unitId, pack(c.transport.selection), c.transport.count]
      : [c.unitId, c.count, pack(c.selection)],
  )
  const bytes = new TextEncoder().encode(JSON.stringify([deck.name, deck.specs, cards]))
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return PREFIX + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function deckLink(deck: Deck): string {
  return `${location.origin}${location.pathname}${LINK}${deckCode(deck)}`
}

/** the deck of a code or link (anywhere in the text), as a new deck */
export function deckFromText(db: GameDb, text: string): Deck | null {
  const m = /BA1\.([A-Za-z0-9_-]+)/.exec(text)
  if (!m) return null
  try {
    const binary = atob(m[1]!.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
    const [name, specs, cards] = JSON.parse(new TextDecoder().decode(bytes)) as [string, [number, number], PackedCard[]]
    return cleanDeck(db, {
      name,
      specs,
      cards: cards.map(([unitId, count, options, transport, transportOptions, transports]) => ({
        unitId,
        count,
        selection: unpack(options),
        transport: transport ? { unitId: transport, selection: unpack(transportOptions), count: transports ?? count } : null,
      })),
    })
  } catch {
    return null
  }
}

/** the code in a page address, if it is a shared deck's */
export function codeFromHash(hash: string): string | null {
  return hash.startsWith(LINK) ? decodeURIComponent(hash.slice(LINK.length)) : null
}
