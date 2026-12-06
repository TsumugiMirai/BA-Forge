import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../state/store'
import { portraitUrl } from '../assets'
import type { GameDb } from '../data/db'
import { confirmDialog } from '../ui/dialogs'
import { showToast } from '../ui/ToastHost'
import { t } from '../ui/i18n'
import type { Deck } from './deckModel'
import { deckCountryId, deckSpecs, newId, specName } from './deckModel'
import { deckFromText } from './share'
import { useDecks } from './deckStore'
import { DeckList } from './DeckList'
import { DeckEditor } from './DeckEditor'
import { NewDeck } from './NewDeck'
import './decks.css'

/** units whose picture stands behind the screens, like the one in the game's
 *  hangar, by nation id */
const BACKDROP: Record<number, string> = { 1: 'MiG-29SMT', 2: 'F-16V Viper' }

function backdropUrl(db: GameDb, countryId: number | null): string | null {
  const name = BACKDROP[countryId ?? 1] ?? BACKDROP[1]
  return portraitUrl(db.armoryUnits().find((u) => u.HUDName === name)?.PortraitFileName ?? null)
}

/**
 * The army builder (卡组): the list of battlegroups, a new one (nation and
 * two specializations), and the editor with its six category rows, after the
 * game's own screens.
 */
export function DecksPage() {
  const db = useAppStore((s) => s.db)
  const lang = useAppStore((s) => s.lang)
  const { loaded, load, decks, selectedId, editing, incoming, put, edit, setIncoming } = useDecks()
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (db) load(db)
  }, [db, load])

  // a shared battlegroup's link: shown, and added when wanted
  useEffect(() => {
    if (!db || !loaded || !incoming) return
    setIncoming(null)
    const deck = deckFromText(db, incoming)
    if (!deck) {
      showToast(t(lang, 'deckImportBad'), 'error')
      return
    }
    void confirmDialog({
      title: t(lang, 'deckIncomingTitle'),
      body: (
        <p>
          {deck.name} · {deckSpecs(db, deck).map((s) => specName(db, s)).join(' + ')}
        </p>
      ),
      confirm: t(lang, 'deckAdd'),
      cancel: t(lang, 'cancel'),
    }).then((ok) => {
      if (!ok) return
      if (put({ ...deck, id: newId(), updatedAt: Date.now() })) showToast(t(lang, 'deckAdded'), 'ok')
      else showToast(t(lang, 'deckSaveFailed'), 'error')
    })
  }, [db, loaded, incoming, lang, put, setIncoming])

  const shown = editing ?? decks.find((d) => d.id === selectedId) ?? null
  const country = db && shown ? deckCountryId(db, shown) : null
  const backdrop = useMemo(() => (db ? backdropUrl(db, country) : null), [db, country])

  if (!db || !loaded) return null

  const create = (deck: Deck) => {
    setCreating(false)
    if (!put(deck)) showToast(t(lang, 'deckSaveFailed'), 'error')
    edit(deck)
  }

  return (
    <div className={`ba-page ${lang}`}>
      {backdrop && <div className="ba-backdrop" style={{ backgroundImage: `url("${backdrop}")` }} />}
      {editing ? <DeckEditor deck={editing} /> : <DeckList creating={creating} onNew={() => setCreating(true)} />}
      {creating && <NewDeck onCreate={create} onCancel={() => setCreating(false)} />}
    </div>
  )
}
