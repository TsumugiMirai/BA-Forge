import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../state/store'
import { chromeUrl, flagUrl } from '../assets'
import { resolveCard } from '../data/resolve'
import type { VariantSelection } from '../data/resolve'
import { gameModSlots } from '../data/gameMods'
import { UnitCard } from '../card/UnitCard'
import { CardView } from '../card/cardContext'
import { ScaledCard } from '../ui/ScaledCard'
import { ModificationsPanel } from '../ui/ModificationsPanel'
import { exportNodePng } from '../export/exportPng'
import { openDialog, promptDialog } from '../ui/dialogs'
import { showToast } from '../ui/ToastHost'
import { t } from '../ui/i18n'
import type { Deck, DeckCard } from './deckModel'
import {
  DECK_CATEGORIES,
  cardCost,
  cardUnitCost,
  categoryCards,
  categoryLoad,
  categorySlots,
  deckCountryId,
  deckLoad,
  deckSpecs,
  newId,
  offerOf,
  remaining,
  specName,
  specOffers,
  unitVariant,
} from './deckModel'
import { isDirty, useDecks } from './deckStore'
import { PencilIcon, Silhouette, SpecIcon, categoryName, shareDeck, useGameText } from './parts'

/** what the right side shows: units to add to a row, or a card's settings */
type Panel = { kind: 'add'; cat: number } | { kind: 'card'; id: string } | null

/** The battlegroup editor, after the game's: the total, name and emblems on
 *  top, a row of card slots per category with its points, and on the right
 *  the units to pick from or the chosen card. */
export function DeckEditor({ deck }: { deck: Deck }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const { decks, put, edit } = useDecks()
  const [panel, setPanel] = useState<Panel>(null)
  const [exporting, setExporting] = useState(false)
  const dirty = isDirty(deck, decks)
  const kept = decks.find((d) => d.id === deck.id)
  const load = deckLoad(db, deck)
  const country = db.countries.get(deckCountryId(db, deck) ?? -1)
  const chosen = panel?.kind === 'card' ? deck.cards.find((c) => c.id === panel.id) : undefined

  const change = (patch: Partial<Deck>) => edit({ ...deck, ...patch })
  const changeCard = (id: string, patch: Partial<DeckCard>) =>
    change({ cards: deck.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)) })
  const removeCard = (id: string) => {
    change({ cards: deck.cards.filter((c) => c.id !== id) })
    setPanel((p) => (p?.kind === 'card' && p.id === id ? null : p))
  }
  const addCard = (unitId: number) => {
    const offer = offerOf(db, deck, unitId)
    const count = remaining(db, deck, unitId)
    if (!offer || count === 0) return
    const cat = offer.unit.CategoryType
    if (categoryCards(db, deck, cat).length >= categorySlots(db, deck, cat)) return
    const card: DeckCard = { id: newId(), unitId, count, selection: {}, transport: null }
    change({ cards: [...deck.cards, card] })
    setPanel({ kind: 'card', id: card.id })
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
    try {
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
      if (e.key === 'Escape') setPanel(null)
      else if (e.key === 'Delete' && panel?.kind === 'card') removeCard(panel.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className={`ba-editor ${panel ? 'has-panel' : ''}`}>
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
                  setPanel(null)
                }}
              >
                {g('reset', 'Reset')}
              </button>
            </div>
          </div>

          <div className="ba-rows">
            {DECK_CATEGORIES.map((cat) => {
              const cards = categoryCards(db, deck, cat)
              const slots = categorySlots(db, deck, cat)
              const row = categoryLoad(db, deck, cat)
              return (
                <div key={cat} className="ba-row">
                  <div className={`ba-row-label ${row.state}`}>
                    <b>{categoryName(db, cat, true)}</b>
                    <span>
                      {row.used}/{row.cap}
                    </span>
                  </div>
                  <div className="ba-slots">
                    {cards.map((c) => (
                      <CardSlot
                        key={c.id}
                        card={c}
                        active={chosen?.id === c.id}
                        onOpen={() => setPanel({ kind: 'card', id: c.id })}
                        onRemove={() => removeCard(c.id)}
                      />
                    ))}
                    {Array.from({ length: Math.max(0, slots - cards.length) }, (_, i) => (
                      <button
                        key={`empty-${i}`}
                        className={`ba-slot empty ${panel?.kind === 'add' && panel.cat === cat && i === 0 ? 'active' : ''}`}
                        title={t(lang, 'addUnits')}
                        aria-label={`${t(lang, 'addUnits')}: ${categoryName(db, cat, true)}`}
                        onClick={() => setPanel({ kind: 'add', cat })}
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
      </section>

      <aside className="ba-side">
        {panel && (
          <button className="ba-x" title={t(lang, 'close')} aria-label={t(lang, 'close')} onClick={() => setPanel(null)}>
            ×
          </button>
        )}
        {panel?.kind === 'add' ? (
          <UnitPicker deck={deck} cat={panel.cat} onPick={addCard} />
        ) : chosen ? (
          <CardSettings
            key={chosen.id}
            deck={deck}
            card={chosen}
            onChange={(patch) => changeCard(chosen.id, patch)}
            onRemove={() => removeCard(chosen.id)}
          />
        ) : (
          <div className="ba-side-hint">{t(lang, 'deckPickHint')}</div>
        )}
      </aside>
    </div>
  )
}

function CardSlot({ card, active, onOpen, onRemove }: { card: DeckCard; active: boolean; onOpen(): void; onRemove(): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const v = unitVariant(db, card.unitId, card.selection)
  const carrier = card.transport ? unitVariant(db, card.transport.unitId, card.transport.selection) : null
  return (
    <div className={`ba-slot filled ${active ? 'active' : ''}`}>
      <button className="ba-slot-main" title={carrier ? `${v.name}\n${carrier.name}` : v.name} onClick={onOpen}>
        <span className="ba-slot-count">×{card.count}</span>
        <span className="ba-slot-cost">{cardCost(db, card)}</span>
        <Silhouette file={v.thumb} className={carrier ? 'with-carrier' : ''} />
        {carrier && <Silhouette file={carrier.thumb} className="carrier" />}
        <span className="ba-slot-name">{v.name}</span>
      </button>
      <button className="ba-slot-x" title={t(lang, 'deckRemoveCard')} aria-label={`${t(lang, 'deckRemoveCard')}: ${v.name}`} onClick={onRemove}>
        ×
      </button>
    </div>
  )
}

/** the two specializations' units of one category */
function UnitPicker({ deck, cat, onPick }: { deck: Deck; cat: number; onPick(unitId: number): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const full = categoryCards(db, deck, cat).length >= categorySlots(db, deck, cat)
  return (
    <div className="ba-picker">
      <h2>{categoryName(db, cat, true)}</h2>
      <div className="ba-picker-scroll">
        {deckSpecs(db, deck).map((s) => {
          const offers = specOffers(db, s.Id).filter((o) => o.unit.CategoryType === cat)
          if (offers.length === 0) return null
          return (
            <div key={s.Id} className="ba-picker-spec">
              <div className="ba-picker-head">
                <SpecIcon spec={s} />
                {specName(db, s)}
              </div>
              <div className="ba-picker-grid">
                {offers.map((o) => {
                  const left = remaining(db, deck, o.unit.Id)
                  const v = unitVariant(db, o.unit.Id, {})
                  return (
                    <button
                      key={o.unit.Id}
                      className="ba-slot filled pick"
                      disabled={full || left === 0}
                      title={left === 0 ? `${v.name}\n${t(lang, 'deckFull')}` : v.name}
                      onClick={() => onPick(o.unit.Id)}
                    >
                      <span className="ba-slot-count">×{left}</span>
                      <span className="ba-slot-cost">{v.cost}</span>
                      <Silhouette file={v.thumb} />
                      <span className="ba-slot-name">{v.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** a card of the battlegroup: how many, its transport, its modifications,
 *  and the unit's info card */
function CardSettings({ deck, card, onChange, onRemove }: {
  deck: Deck
  card: DeckCard
  onChange(patch: Partial<DeckCard>): void
  onRemove(): void
}) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const [compact, setCompact] = useState(true)
  // whose info card and modifications are shown
  const [view, setView] = useState<'unit' | 'transport'>('unit')
  const offer = offerOf(db, deck, card.unitId)!
  const max = card.count + remaining(db, deck, card.unitId)
  const own = unitVariant(db, card.unitId, card.selection)
  const { transport } = card
  const showsTransport = view === 'transport' && transport != null
  const unitId = showsTransport ? transport.unitId : card.unitId
  const selection = showsTransport ? transport.selection : card.selection
  const model = useMemo(() => resolveCard(db, unitId, selection), [db, unitId, selection])
  const slots = useMemo(() => gameModSlots(db, unitId, selection), [db, unitId, selection])
  const pickOption = (slot: string, option: string) => {
    const next: VariantSelection = { ...selection, [Number(slot)]: Number(option) }
    onChange(showsTransport ? { transport: { ...transport, selection: next } } : { selection: next })
  }
  const pickTransport = (id: number | null) => {
    if (id === (transport?.unitId ?? null)) {
      if (id != null) setView('transport')
      return
    }
    onChange({ transport: id == null ? null : { unitId: id, selection: {} } })
    setView('unit')
  }

  return (
    <div className="ba-settings">
      <h2>{own.name}</h2>
      <div className="ba-settings-bar">
        <div className="ba-stepper">
          <button disabled={card.count <= 1} title={t(lang, 'deckLess')} aria-label={t(lang, 'deckLess')} onClick={() => onChange({ count: card.count - 1 })}>
            −
          </button>
          <span>
            {card.count}/{offer.max}
          </span>
          <button disabled={card.count >= max} title={t(lang, 'deckMore')} aria-label={t(lang, 'deckMore')} onClick={() => onChange({ count: card.count + 1 })}>
            +
          </button>
        </div>
        <span className="ba-settings-cost">
          {cardCost(db, card)} <i>{t(lang, 'deckEach')} {cardUnitCost(db, card)}</i>
        </span>
        <button className="ba-link danger" onClick={onRemove}>
          {t(lang, 'deckRemoveCard')}
        </button>
      </div>
      <div className="ba-settings-scroll">
        {offer.transports.length > 0 && (
          <div className="ba-transports">
            <h3>{t(lang, 'deckTransport')}</h3>
            <div className="ba-picker-grid small">
              <button className={`ba-slot filled pick ${transport == null ? 'active' : ''}`} onClick={() => pickTransport(null)}>
                <img className="ba-silhouette" src={chromeUrl('On Foot Icon')} alt="" draggable={false} />
                <span className="ba-slot-name">{g('ui_deck_unit_on_foot', 'On foot')}</span>
              </button>
              {offer.transports.map((u) => {
                const v = unitVariant(db, u.Id, transport?.unitId === u.Id ? transport.selection : {})
                return (
                  <button
                    key={u.Id}
                    className={`ba-slot filled pick ${transport?.unitId === u.Id ? 'active' : ''}`}
                    title={v.name}
                    onClick={() => pickTransport(u.Id)}
                  >
                    <span className="ba-slot-cost">+{v.cost}</span>
                    <Silhouette file={v.thumb} />
                    <span className="ba-slot-name">{v.name}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div className="ba-settings-view">
          <div className="ba-tabs">
            <button className={compact ? 'active' : ''} onClick={() => setCompact(true)}>
              {t(lang, 'compact')}
            </button>
            <button className={!compact ? 'active' : ''} onClick={() => setCompact(false)}>
              {t(lang, 'expanded')}
            </button>
          </div>
          {transport && (
            <div className="ba-tabs">
              <button className={!showsTransport ? 'active' : ''} onClick={() => setView('unit')}>
                {t(lang, 'deckShowUnit')}
              </button>
              <button className={showsTransport ? 'active' : ''} onClick={() => setView('transport')}>
                {t(lang, 'deckTransport')}
              </button>
            </div>
          )}
        </div>
        <ModificationsPanel slots={slots} onSelect={pickOption} />
        <ScaledCard zoom="width" max={1.1}>
          <CardView value={{ readOnly: true, compact, colors: {} }}>
            <UnitCard card={model} />
          </CardView>
        </ScaledCard>
      </div>
    </div>
  )
}
