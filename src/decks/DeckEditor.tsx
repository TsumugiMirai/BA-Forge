import { useEffect, useState } from 'react'
import { useAppStore } from '../state/store'
import { flagUrl } from '../assets'
import { exportNodePng } from '../export/exportPng'
import { openDialog, promptDialog } from '../ui/dialogs'
import { showToast } from '../ui/ToastHost'
import { t } from '../ui/i18n'
import type { Deck, DeckCard } from './deckModel'
import {
  DECK_CATEGORIES,
  cardCategory,
  categoryCards,
  categoryLoad,
  categorySlots,
  deckCountryId,
  deckLoad,
  deckSpecs,
  newId,
  remaining,
} from './deckModel'
import { isDirty, useDecks } from './deckStore'
import type { Part } from './CardInfo'
import { CardInfo } from './CardInfo'
import { CardSlot } from './CardSlot'
import type { Pick, PickOptions, PickedFrom } from './UnitPicker'
import { UnitPicker, pickKey } from './UnitPicker'
import { PencilIcon, SpecIcon, categoryName, shareDeck, useGameText } from './parts'

/** what the right side shows: a card of the battlegroup, or a unit of the open
 *  category's list */
type Shown = { kind: 'card'; id: string; part: Part } | { kind: 'pick'; pick: Pick; from: PickedFrom; part: Part } | null

/** no modifications chosen */
const PLAIN = {}

/** a card's modifications, as the list keeps them */
function cardOptions(card: DeckCard): PickOptions {
  const t = card.transport
  return { [pickKey(card.unitId)]: card.selection, ...(t ? { [pickKey(card.unitId, t.unitId)]: t.selection } : {}) }
}

/** the window in which the right side covers the sheet (decks.css) */
const COVERED = '(max-width: 1060px)'

/** The battlegroup editor, after the game's: the total, name and emblems on
 *  top and a row of card slots per category with its points. A "+" (or a
 *  category's name) opens that category: only its row stays, with the units
 *  to pick from below. On the right, the chosen card. */
export function DeckEditor({ deck }: { deck: Deck }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const { decks, put, edit } = useDecks()
  const [shown, setShown] = useState<Shown>(null)
  /** the open category */
  const [focus, setFocus] = useState<number | null>(null)
  // the modifications units show with in the list: at first those of the
  // battlegroup's cards
  const [options, setOptions] = useState<PickOptions>(() => Object.assign({}, ...deck.cards.map(cardOptions)) as PickOptions)
  /** the card of the battlegroup shown last */
  const [lastCard, setLastCard] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const dirty = isDirty(deck, decks)
  const kept = decks.find((d) => d.id === deck.id)
  const load = deckLoad(db, deck)
  const country = db.countries.get(deckCountryId(db, deck) ?? -1)
  const chosen = shown?.kind === 'card' ? deck.cards.find((c) => c.id === shown.id) : undefined
  const pick = shown?.kind === 'pick' ? shown.pick : null

  const change = (patch: Partial<Deck>) => edit({ ...deck, ...patch })
  const changeCard = (card: DeckCard) => change({ cards: deck.cards.map((c) => (c.id === card.id ? card : c)) })
  const removeCard = (id: string) => {
    change({ cards: deck.cards.filter((c) => c.id !== id) })
    setShown((s) => (s?.kind === 'card' && s.id === id ? null : s))
  }
  const openCategory = (cat: number | null) => {
    setFocus(cat)
    if (window.matchMedia(COVERED).matches) setShown(null)
  }
  /** modifications chosen for a card or a picked unit: the list follows */
  const keepOptions = (card: DeckCard) => setOptions((o) => ({ ...o, ...cardOptions(card) }))
  /** the picked unit as the card it would become */
  const cardOf = (p: Pick, count: number): DeckCard => ({
    id: '',
    unitId: p.unitId,
    count,
    selection: options[pickKey(p.unitId)] ?? PLAIN,
    transport:
      p.transport == null ? null : { unitId: p.transport, selection: options[pickKey(p.unitId, p.transport)] ?? PLAIN, count },
  })
  const addCard = (p: Pick) => {
    const card = { ...cardOf(p, 1), id: newId() }
    const cat = cardCategory(db, card)
    if (remaining(db, deck, p.unitId) === 0 || categoryCards(db, deck, cat).length >= categorySlots(db, deck, cat)) return
    change({ cards: [...deck.cards, card] })
    // a small window goes back to the list
    if (window.matchMedia(COVERED).matches) setShown(null)
    else showCard(card.id, 'unit')
  }
  const showCard = (id: string, part: Part) => {
    setLastCard(id)
    setShown({ kind: 'card', id, part })
  }
  /** the card a transport picked for a squad goes to: the one shown last, else
   *  the latest with that squad */
  const carrierTarget = (unitId: number): DeckCard | undefined => {
    const cards = deck.cards.filter((c) => c.unitId === unitId)
    return cards.find((c) => c.id === lastCard) ?? cards[cards.length - 1]
  }
  /** give the squad's card the picked transport (as many as it had), or put
   *  the squad into the battlegroup with it */
  const takeCarrier = (p: Pick) => {
    const target = carrierTarget(p.unitId)
    if (!target) return addCard(p)
    const { transport } = cardOf(p, target.transport?.count ?? 1)
    changeCard({ ...target, transport })
    if (window.matchMedia(COVERED).matches) setShown(null)
    else showCard(target.id, transport ? 'transport' : 'unit')
  }
  /** a "+": opens its category; there, it takes the picked unit */
  const plus = (cat: number) => {
    if (focus !== cat) openCategory(cat)
    else if (pick && cardCategory(db, cardOf(pick, 1)) === cat) addCard(pick)
  }

  const save = (): boolean => {
    const saved = { ...deck, updatedAt: Date.now() }
    const ok = put(saved)
    edit(saved)
    showToast(t(lang, ok ? 'deckSaved' : 'deckSaveFailed'), ok ? 'ok' : 'error')
    return ok
  }
  const back = async () => {
    if (dirty) {
      const r = await openDialog({
        title: g('ui_popup_unsaved_deck_title', 'Unsaved changes'),
        body: <p>{g('ui_popup_unsaved_deck_text', 'You have unsaved modifications. Do you want to save them?')}</p>,
        choices: [
          { key: 'cancel', label: t(lang, 'cancel') },
          { key: 'discard', label: t(lang, 'deckDiscard'), kind: 'danger' },
          { key: 'save', label: g('save', 'Save'), kind: 'primary' },
        ],
      })
      if (r.key === 'save') {
        if (!save()) return
      } else if (r.key !== 'discard') return
    }
    edit(null)
  }
  const rename = async () => {
    const name = await promptDialog({
      title: g('ui_arsenal_newdeck_name_enter', 'Type a name'),
      value: deck.name,
      confirm: t(lang, 'ok'),
      cancel: t(lang, 'cancel'),
    })
    if (name?.trim()) change({ name: name.trim().slice(0, 60) })
  }
  const exportPng = async () => {
    setExporting(true)
    // the whole sheet, whatever is open
    setFocus(null)
    setShown(null)
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      await exportNodePng('ba-deck-sheet', deck.name, 'battlegroup')
    } catch (e) {
      showToast(`${t(lang, 'exportFailed')}: ${e instanceof Error ? e.message : String(e)}`, 'error')
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.dialog-overlay')) return
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (dirty) save()
        return
      }
      const el = e.target
      if (el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.isContentEditable)) return
      if (e.key === 'Escape') {
        if (shown) setShown(null)
        else setFocus(null)
      } else if (e.key === 'Delete' && shown?.kind === 'card') removeCard(shown.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className={`ba-editor ${shown ? 'has-panel' : ''} ${focus != null ? 'focused' : ''}`}>
      <section className="ba-sheet-scroll">
        <nav className="ba-crumbs">
          <button onClick={() => void back()}>
            <span className="ba-back" />
            {g('ui_tab_decklist', 'Battlegroups list')}
          </button>
        </nav>
        <div className="ba-sheet" id="ba-deck-sheet">
          <div className="ba-head">
            <div className={`ba-total ${load.state}`}>
              <b>{g('ui_units_shop_total', 'Total')}</b>
              <span>
                {load.used}/{load.cap}
              </span>
            </div>
            <div className="ba-head-id">
              <img className="ba-flag" src={flagUrl(country?.FlagFileName ?? null) ?? ''} alt="" draggable={false} />
              {deckSpecs(db, deck).map((s) => (
                <SpecIcon key={s.Id} spec={s} />
              ))}
              <span className="ba-head-line" />
              <span className="ba-head-name">{deck.name}</span>
              <button className="ba-pencil" title={t(lang, 'deckRename')} aria-label={t(lang, 'deckRename')} onClick={() => void rename()}>
                <PencilIcon />
              </button>
            </div>
            <div className="ba-head-actions">
              <button disabled={exporting} onClick={() => void exportPng()}>
                {t(lang, 'deckExport')}
              </button>
              <button onClick={() => void shareDeck(deck)}>{t(lang, 'deckShare')}</button>
              <button className={dirty ? 'lit' : ''} disabled={!dirty} onClick={save}>
                {g('save', 'Save')}
              </button>
              <button
                disabled={!dirty || !kept}
                onClick={() => {
                  if (kept) edit(kept)
                  setShown(null)
                }}
              >
                {g('reset', 'Reset')}
              </button>
            </div>
          </div>

          <div className="ba-rows">
            {DECK_CATEGORIES.filter((cat) => focus == null || cat === focus).map((cat) => {
              const cards = categoryCards(db, deck, cat)
              const slots = categorySlots(db, deck, cat)
              const row = categoryLoad(db, deck, cat)
              return (
                <div key={cat} className="ba-row">
                  <button className={`ba-row-label ${row.state}`} onClick={() => openCategory(focus == null ? cat : null)}>
                    {focus != null && <span className="ba-back" />}
                    <b>
                      {categoryName(db, cat, true)}
                      {row.state === 'invalid' && <span className="ba-over" />}
                    </b>
                    <span>
                      {row.used}/{row.cap}
                    </span>
                  </button>
                  <div className="ba-slots">
                    {cards.map((c) => (
                      <CardSlot
                        key={c.id}
                        deck={deck}
                        card={c}
                        active={chosen?.id === c.id}
                        focused={focus != null}
                        onOpen={(part) => showCard(c.id, part)}
                        onChange={changeCard}
                        onRemove={() => removeCard(c.id)}
                      />
                    ))}
                    {Array.from({ length: Math.max(0, slots - cards.length) }, (_, i) => (
                      <button
                        key={`empty-${i}`}
                        className="ba-slot"
                        title={t(lang, 'addUnits')}
                        aria-label={`${t(lang, 'addUnits')}: ${categoryName(db, cat, true)}`}
                        onClick={() => plus(cat)}
                      >
                        +
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        {focus != null && (
          <UnitPicker
            deck={deck}
            cat={focus}
            picked={pick}
            from={shown?.kind === 'pick' ? shown.from : null}
            chosen={chosen ? { unitId: chosen.unitId, transport: chosen.transport?.unitId ?? null } : null}
            options={options}
            onPick={(p, from) => setShown({ kind: 'pick', pick: p, from, part: from === 'carrier' && p.transport != null ? 'transport' : 'unit' })}
            onAdd={addCard}
            onCarrier={takeCarrier}
          />
        )}
      </section>

      <aside className="ba-side">
        {shown && (
          <button className="ba-x" title={t(lang, 'close')} aria-label={t(lang, 'close')} onClick={() => setShown(null)}>
            ×
          </button>
        )}
        {chosen && shown ? (
          <CardInfo
            key={chosen.id}
            deck={deck}
            card={chosen}
            part={chosen.transport ? shown.part : 'unit'}
            onChange={(card) => {
              changeCard(card)
              keepOptions(card)
            }}
            onRemove={() => removeCard(chosen.id)}
          />
        ) : pick && shown?.kind === 'pick' ? (
          <CardInfo
            key={pickKey(pick.unitId, pick.transport ?? undefined)}
            deck={deck}
            card={cardOf(pick, 1)}
            part={pick.transport == null ? 'unit' : shown.part}
            onChange={keepOptions}
            onAdd={() => (shown.from === 'carrier' ? takeCarrier(pick) : addCard(pick))}
            swaps={shown.from === 'carrier' && carrierTarget(pick.unitId) != null}
          />
        ) : (
          <div className="ba-side-hint">{t(lang, focus == null ? 'deckPickHint' : 'deckClickAgain')}</div>
        )}
      </aside>
    </div>
  )
}
