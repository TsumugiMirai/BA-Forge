import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../state/store'
import { chromeUrl, flagUrl, thumbnailUrl } from '../assets'
import { resolveCard } from '../data/resolve'
import type { VariantSelection } from '../data/resolve'
import { gameModSlots } from '../data/gameMods'
import { UnitCard } from '../card/UnitCard'
import { CardView } from '../card/cardContext'
import { ScaledCard } from '../ui/ScaledCard'
import { exportNodePng } from '../export/exportPng'
import { openDialog, promptDialog } from '../ui/dialogs'
import { showToast } from '../ui/ToastHost'
import { t } from '../ui/i18n'
import type { Deck, DeckCard } from './deckModel'
import {
  DECK_CATEGORIES,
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
  withCount,
} from './deckModel'
import { isDirty, useDecks } from './deckStore'
import { PencilIcon, Silhouette, SpecIcon, categoryName, shareDeck, useGameText } from './parts'

/** a card's unit, or the transport it comes with */
type Part = 'unit' | 'transport'
/** what the right side shows: units to add to a row, or a card */
type Panel = { kind: 'add'; cat: number } | { kind: 'card'; id: string; part: Part } | null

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
  const changeCard = (card: DeckCard) => change({ cards: deck.cards.map((c) => (c.id === card.id ? card : c)) })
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
    setPanel({ kind: 'card', id: card.id, part: 'unit' })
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
                <div key={cat} className={`ba-row ${cards.some((c) => c.transport) ? 'carried' : ''}`}>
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
                        deck={deck}
                        card={c}
                        active={chosen?.id === c.id}
                        onOpen={(part) => setPanel({ kind: 'card', id: c.id, part })}
                        onChange={changeCard}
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
          <button className={`ba-x ${panel.kind === 'card' ? 'of-card' : ''}`} title={t(lang, 'close')} aria-label={t(lang, 'close')} onClick={() => setPanel(null)}>
            ×
          </button>
        )}
        {panel?.kind === 'add' ? (
          <UnitPicker deck={deck} cat={panel.cat} onPick={addCard} />
        ) : chosen && panel?.kind === 'card' ? (
          <CardInfo
            key={chosen.id}
            deck={deck}
            card={chosen}
            part={chosen.transport ? panel.part : 'unit'}
            onPart={(part) => setPanel({ kind: 'card', id: chosen.id, part })}
            onChange={changeCard}
            onRemove={() => removeCard(chosen.id)}
          />
        ) : (
          <div className="ba-side-hint">{t(lang, 'deckPickHint')}</div>
        )}
      </aside>
    </div>
  )
}

/** A card in its slot, as in the game: how many of how many, what one costs,
 *  the silhouette and name, its transports on a line below; the chosen one has
 *  a frame with buttons for more, fewer and none. */
function CardSlot({ deck, card, active, onOpen, onChange, onRemove }: {
  deck: Deck
  card: DeckCard
  active: boolean
  onOpen(part: Part): void
  onChange(card: DeckCard): void
  onRemove(): void
}) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const v = unitVariant(db, card.unitId, card.selection)
  const max = offerOf(db, deck, card.unitId)?.max ?? card.count
  const t2 = card.transport
  const carrier = t2 ? unitVariant(db, t2.unitId, t2.selection) : null
  const step = (by: number) => onChange(withCount(card, card.count + by))
  const stepCarrier = (by: number) =>
    onChange({ ...card, transport: t2 && t2.count + by > 0 ? { ...t2, count: t2.count + by } : null })

  return (
    <div className={`ba-card ${active ? 'active' : ''}`}>
      <div className="ba-card-unit">
        <button className="ba-card-main" title={v.name} onClick={() => onOpen('unit')}>
          <span className="ba-card-count">
            {card.count}/{max}
          </span>
          <span className="ba-card-cost">{v.cost}</span>
          <Silhouette file={v.thumb} />
          <span className="ba-card-name">
            <span>{v.name}</span>
          </span>
        </button>
        {active && (
          <>
            <Round kind="minus" label={t(lang, 'deckLess')} disabled={card.count <= 1} onClick={() => step(-1)} />
            <Round kind="plus" label={t(lang, 'deckMore')} disabled={remaining(db, deck, card.unitId) === 0} onClick={() => step(1)} />
            <Round kind="remove" label={t(lang, 'deckRemoveCard')} onClick={onRemove} />
          </>
        )}
      </div>
      {t2 && carrier && (
        <div className="ba-card-carrier">
          <button className="ba-card-main" title={carrier.name} onClick={() => onOpen('transport')}>
            <span>
              {t2.count}/{card.count}
            </span>
            <Silhouette file={carrier.thumb} />
            <span className="ba-card-cost">{carrier.cost}</span>
          </button>
          {active && (
            <>
              <Round kind="minus" label={t(lang, 'deckLess')} onClick={() => stepCarrier(-1)} />
              <Round kind="plus" label={t(lang, 'deckMore')} disabled={t2.count >= card.count} onClick={() => stepCarrier(1)} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** the small round buttons on a chosen card's frame */
function Round({ kind, label, disabled, onClick }: { kind: 'minus' | 'plus' | 'remove'; label: string; disabled?: boolean; onClick(): void }) {
  const sign = { minus: 'M4 8h8', plus: 'M4 8h8M8 4v8', remove: 'M5 5l6 6M11 5l-6 6' }[kind]
  return (
    <button className={`ba-round ${kind}`} title={label} aria-label={label} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path fill="none" stroke="currentColor" strokeWidth="2" d={sign} />
      </svg>
    </button>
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
                      className="ba-pick"
                      disabled={full || left === 0}
                      title={left === 0 ? `${v.name}\n${t(lang, 'deckFull')}` : v.name}
                      onClick={() => onPick(o.unit.Id)}
                    >
                      <span className="ba-card-count">x{left}</span>
                      <span className="ba-card-cost">{v.cost}</span>
                      <Silhouette file={v.thumb} />
                      <span className="ba-card-name">
                        <span>{v.name}</span>
                      </span>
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

/** The chosen card, as in the game: its unit's (or transport's) info card and
 *  below it the modifications, the transport first. */
function CardInfo({ deck, card, part, onPart, onChange, onRemove }: {
  deck: Deck
  card: DeckCard
  part: Part
  onPart(part: Part): void
  onChange(card: DeckCard): void
  onRemove(): void
}) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const [compact, setCompact] = useState(true)
  /** the row whose options are open */
  const [open, setOpen] = useState<string | null>(null)
  const { transport } = card
  const shown = part === 'transport' && transport ? transport : card
  const model = useMemo(() => resolveCard(db, shown.unitId, shown.selection), [db, shown.unitId, shown.selection])
  const slots = useMemo(() => gameModSlots(db, shown.unitId, shown.selection), [db, shown.unitId, shown.selection])
  const carriers = offerOf(db, deck, card.unitId)?.transports ?? []

  const pickOption = (slot: string, option: string) => {
    const selection: VariantSelection = { ...shown.selection, [Number(slot)]: Number(option) }
    onChange(shown === card ? { ...card, selection } : { ...card, transport: { ...transport!, selection } })
  }
  const pickCarrier = (key: string) => {
    if (key === 'foot') {
      onChange({ ...card, transport: null })
      onPart('unit')
    } else {
      const unitId = Number(key)
      if (unitId !== transport?.unitId) onChange({ ...card, transport: { unitId, selection: {}, count: card.count } })
      onPart('transport')
    }
  }

  // Esc closes an open option list before it closes the card
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      setOpen(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  const rows: OptionRowData[] = []
  if (carriers.length > 0)
    rows.push({
      key: 'transport',
      name: t(lang, 'deckTransport'),
      icon: chromeUrl('On Foot Icon'),
      silhouette: true,
      current: transport ? String(transport.unitId) : 'foot',
      options: [
        { key: 'foot', name: g('ui_deck_unit_on_foot', 'On foot'), cost: 0, icon: chromeUrl('On Foot Icon') },
        ...carriers.map((u) => {
          const v = unitVariant(db, u.Id, transport?.unitId === u.Id ? transport.selection : {})
          return { key: String(u.Id), name: v.name, cost: v.cost, icon: thumbnailUrl(v.thumb) }
        }),
      ],
      onPick: pickCarrier,
    })
  for (const s of slots)
    rows.push({
      key: s.key,
      name: s.name,
      icon: s.icon,
      current: s.current,
      options: s.options.map((o) => ({ key: o.key, name: o.name, cost: o.cost, icon: o.icon ?? s.icon, weapon: o.icon != null })),
      onPick: (option) => pickOption(s.key, option),
    })

  return (
    <div className="ba-info">
      {/* in a small window this covers the sheet and its round buttons */}
      <div className="ba-info-bar">
        <Stepper
          label={unitVariant(db, card.unitId, card.selection).name}
          value={card.count}
          min={1}
          max={card.count + remaining(db, deck, card.unitId)}
          onChange={(n) => onChange(withCount(card, n))}
        />
        {transport && (
          <Stepper
            label={unitVariant(db, transport.unitId, transport.selection).name}
            value={transport.count}
            min={0}
            max={card.count}
            onChange={(count) => onChange({ ...card, transport: count > 0 ? { ...transport, count } : null })}
          />
        )}
        <button className="ba-link" onClick={onRemove}>
          {t(lang, 'deckRemoveCard')}
        </button>
      </div>
      <div className="ba-info-card">
        <ScaledCard zoom="both" max={1.15}>
          <CardView value={{ readOnly: true, compact, colors: {} }}>
            <UnitCard card={model} />
          </CardView>
        </ScaledCard>
        <div className="ba-info-tools">
          <button
            className={compact ? 'on' : ''}
            title={t(lang, compact ? 'expanded' : 'compact')}
            aria-label={t(lang, compact ? 'expanded' : 'compact')}
            onClick={() => setCompact(!compact)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <rect x="2" y="6" width="20" height="12" rx="6" fill="none" stroke="currentColor" strokeWidth="2" />
              <circle cx={compact ? 16 : 8} cy="12" r="4" fill="currentColor" />
            </svg>
          </button>
        </div>
      </div>
      <div className="ba-options">
        <div className="ba-options-title">{g('ui_infocard_mod_options', 'Custom options')}</div>
        {rows.map((r) => (
          <OptionRow key={`${shown.unitId}:${r.key}`} row={r} open={open === r.key} onOpen={(on) => setOpen(on ? r.key : null)} />
        ))}
      </div>
    </div>
  )
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange(n: number): void }) {
  const lang = useAppStore((s) => s.lang)
  return (
    <div className="ba-stepper">
      <span>{label}</span>
      <button disabled={value <= min} aria-label={t(lang, 'deckLess')} onClick={() => onChange(value - 1)}>
        −
      </button>
      <b>
        {value}/{max}
      </b>
      <button disabled={value >= max} aria-label={t(lang, 'deckMore')} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  )
}

interface OptionRowData {
  key: string
  name: string
  icon: string | null
  /** the icons are arsenal silhouettes */
  silhouette?: boolean
  current: string
  options: { key: string; name: string; cost: number; icon: string | null; weapon?: boolean }[]
  onPick(key: string): void
}

/** one modification slot; its options open beside it, the dearer ones on top
 *  and "Select an option" at the bottom, as in the game */
function OptionRow({ row, open, onOpen }: { row: OptionRowData; open: boolean; onOpen(on: boolean): void }) {
  const g = useGameText()
  const current = row.options.find((o) => o.key === row.current) ?? row.options[0]
  const signed = (n: number) => (n >= 0 ? `+${n}` : String(n))
  const iconClass = (weapon?: boolean) => `ba-option-icon ${row.silhouette || weapon ? 'wide' : ''} ${weapon ? 'weapon' : ''}`
  return (
    <div className={`ba-option-row ${open ? 'open' : ''}`}>
      <button className="ba-option-head" aria-expanded={open} onClick={() => onOpen(!open)}>
        {row.icon && <img className={row.silhouette ? 'wide' : ''} src={row.icon} alt="" />}
        <span className="ba-option-slot">{row.name}</span>
        <span className="ba-option-current">{current?.name}</span>
        <span className="ba-option-cost">{signed(current?.cost ?? 0)}</span>
      </button>
      {open && (
        <div className="ba-option-pop">
          <div className="ba-option-list">
            {[...row.options].reverse().map((o) => (
              <button key={o.key} className={`ba-option ${o.key === current?.key ? 'active' : ''}`} onClick={() => row.onPick(o.key)}>
                <span className="ba-option-cost">{signed(o.cost)}</span>
                {o.icon && <img className={iconClass(o.weapon)} src={o.icon} alt="" />}
                <span className="ba-option-name">{o.name}</span>
              </button>
            ))}
          </div>
          <button className="ba-option-close" onClick={() => onOpen(false)}>
            {g('ui_infocard_select_mod_label', 'Select an option')}
            <span>×</span>
          </button>
        </div>
      )}
    </div>
  )
}
