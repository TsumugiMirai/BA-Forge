import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../state/store'
import { chromeUrl, isOptionPicture, thumbnailUrl } from '../assets'
import type { VariantSelection } from '../data/resolve'
import { resolveCard } from '../data/resolve'
import { gameModSlots } from '../data/gameMods'
import { UnitCard } from '../card/UnitCard'
import { CardView } from '../card/cardContext'
import { ScaledCard } from '../ui/ScaledCard'
import { t } from '../ui/i18n'
import type { Deck, DeckCard } from './deckModel'
import { offerOf, remaining, unitVariant, withCount } from './deckModel'
import { useGameText } from './parts'

/** a card's unit, or the transport it comes with */
export type Part = 'unit' | 'transport'

/** The chosen card, as in the game: its unit's (or transport's) info card and
 *  below it the modifications, the transport first. */
export function CardInfo({ deck, card, part, onPart, onChange, onRemove, onAdd }: {
  deck: Deck
  card: DeckCard
  part: Part
  onPart(part: Part): void
  onChange(card: DeckCard): void
  onRemove?(): void
  /** the card is not in the battlegroup yet: put it there (no counts or
   *  transport to choose here; those come with the list it was picked from) */
  onAdd?(): void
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
  const carriers = onAdd ? [] : (offerOf(db, deck, card.unitId)?.transports ?? [])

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
      options: s.options.map((o) => ({ key: o.key, name: o.name, cost: o.cost, icon: o.icon ?? s.icon, weapon: o.icon != null && !isOptionPicture(o.icon), wide: o.icon != null })),
      onPick: (option) => pickOption(s.key, option),
    })

  return (
    <div className="ba-info">
      {/* in a small window this covers the sheet and its round buttons */}
      <div className="ba-info-bar">
        {onAdd ? (
          <button className="ba-link" onClick={onAdd}>
            + {t(lang, 'deckAdd')}
          </button>
        ) : (
          <>
            <Stepper
              label={unitVariant(db, card.unitId, card.selection).name}
              value={card.count}
              max={card.count + remaining(db, deck, card.unitId)}
              onChange={(n) => onChange(withCount(card, n))}
            />
            {transport && (
              <Stepper
                label={unitVariant(db, transport.unitId, transport.selection).name}
                value={transport.count}
                max={card.count}
                onChange={(count) => onChange({ ...card, transport: { ...transport, count } })}
              />
            )}
            <button className="ba-link" onClick={onRemove}>
              {t(lang, 'deckRemoveCard')}
            </button>
          </>
        )}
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

function Stepper({ label, value, max, onChange }: { label: string; value: number; max: number; onChange(n: number): void }) {
  const lang = useAppStore((s) => s.lang)
  return (
    <div className="ba-stepper">
      <span>{label}</span>
      <button disabled={value <= 1} aria-label={t(lang, 'deckLess')} onClick={() => onChange(value - 1)}>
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
  options: { key: string; name: string; cost: number; icon: string | null; weapon?: boolean; wide?: boolean }[]
  onPick(key: string): void
}

/** one modification slot; its options open beside it, the dearer ones on top
 *  and "Select an option" at the bottom, as in the game */
function OptionRow({ row, open, onOpen }: { row: OptionRowData; open: boolean; onOpen(on: boolean): void }) {
  const g = useGameText()
  const current = row.options.find((o) => o.key === row.current) ?? row.options[0]
  const signed = (n: number) => (n >= 0 ? `+${n}` : String(n))
  const iconClass = (o: OptionRowData['options'][number]) =>
    `ba-option-icon ${row.silhouette || o.wide ? 'wide' : ''} ${o.weapon ? 'weapon' : ''}`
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
                {o.icon && <img className={iconClass(o)} src={o.icon} alt="" />}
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
