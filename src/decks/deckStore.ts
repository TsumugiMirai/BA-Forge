// The battlegroups kept in this browser, and the one being edited. The edited
// one is a working copy (Save / Reset, as in the game); it is kept too, so a
// reload or a look at another page does not lose it.

import { create } from 'zustand'
import type { GameDb } from '../data/db'
import type { Deck } from './deckModel'
import { cleanDeck } from './deckModel'
import { codeFromHash } from './share'

const DECKS_KEY = 'ba-forge.decks'
const DRAFT_KEY = 'ba-forge.deckDraft'

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

function write(key: string, value: unknown): boolean {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

/** the game data, to read kept decks with */
let gameDb: GameDb | null = null

/** The decks as kept right now. Another tab of the site may have changed them,
 *  so every change starts from these, not from what this tab last saw
 *  (`seen`, which is all there is when the browser keeps nothing). */
function keptDecks(seen: Deck[]): Deck[] {
  const raw = read(DECKS_KEY)
  const db = gameDb
  return db && Array.isArray(raw) ? raw.map((d) => cleanDeck(db, d)).filter((d): d is Deck => !!d) : seen
}

const content = (d: Deck) => JSON.stringify([d.name, d.specs, d.cards])

interface DeckState {
  loaded: boolean
  decks: Deck[]
  /** shown beside the list */
  selectedId: string | null
  /** working copy of the deck open in the editor */
  editing: Deck | null
  /** code of a shared deck's link, waiting to be taken in */
  incoming: string | null
  load(db: GameDb): void
  select(id: string | null): void
  /** add or replace a deck; false when the browser cannot keep it */
  put(deck: Deck): boolean
  remove(id: string): void
  edit(deck: Deck | null): void
  setIncoming(code: string | null): void
}

export const useDecks = create<DeckState>((set, get) => ({
  loaded: false,
  decks: [],
  selectedId: null,
  editing: null,
  incoming: null,

  load(db) {
    if (get().loaded) return
    gameDb = db
    const decks = keptDecks([])
    // decks saved, changed or deleted in another tab
    window.addEventListener('storage', (e) => {
      if (e.key === DECKS_KEY || e.key === null) set((s) => ({ decks: keptDecks(s.decks) }))
    })
    const draft = cleanDeck(db, read(DRAFT_KEY))
    set({ loaded: true, decks, editing: draft, selectedId: decks[0]?.id ?? null })
  },

  select(id) {
    set({ selectedId: id })
  },

  put(deck) {
    const decks = keptDecks(get().decks)
    const next = decks.some((d) => d.id === deck.id) ? decks.map((d) => (d.id === deck.id ? deck : d)) : [...decks, deck]
    set({ decks: next, selectedId: deck.id })
    return write(DECKS_KEY, next)
  },

  remove(id) {
    const { selectedId, decks } = get()
    const next = keptDecks(decks).filter((d) => d.id !== id)
    set({ decks: next, selectedId: selectedId === id ? (next[0]?.id ?? null) : selectedId })
    write(DECKS_KEY, next)
  },

  edit(deck) {
    set({ editing: deck })
    write(DRAFT_KEY, deck)
  },

  setIncoming(code) {
    set({ incoming: code })
  },
}))

/** the edited deck differs from the kept one */
export function isDirty(editing: Deck | null, decks: Deck[]): boolean {
  if (!editing) return false
  const kept = decks.find((d) => d.id === editing.id)
  return !kept || content(kept) !== content(editing)
}

/** Take a shared deck's code out of the page address (it is asked about once
 *  the deck page shows), leaving the deck page's plain address. */
export function captureSharedDeck() {
  const code = codeFromHash(location.hash)
  if (!code) return
  history.replaceState(null, '', `${location.pathname}${location.search}#decks`)
  useDecks.getState().setIncoming(code)
}
