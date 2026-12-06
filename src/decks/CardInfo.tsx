import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { isOptionPicture } from '../assets'
import type { VariantSelection } from '../data/resolve'
import { resolveCard } from '../data/resolve'
import { gameModSlots } from '../data/gameMods'
import { UnitCard } from '../card/UnitCard'
import { CardView } from '../card/cardContext'
import { ScaledCard } from '../ui/ScaledCard'
import { t } from '../ui/i18n'
import type { Deck, DeckCard } from './deckModel'
import { remaining, unitVariant, withCount } from './deckModel'
import { useGameText } from './parts'

/** a card's unit, or the transport it comes with */
export type Part = 'unit' | 'transport'

/** The chosen card, as in the game: its unit's (or transport's) info card and
 *  below it the modifications. */
export function CardInfo({ deck, card, part, onChange, onRemove, onAdd, swaps }: {
  deck: Deck
  card: DeckCard
  part: Part
  onChange(card: DeckCard): void
  onRemove?(): void
  /** the card is only picked from the list: put it into the battlegroup */
  onAdd?(): void
  /** …or rather give its transport to the squad already there */
  swaps?: boolean
}) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const [compact, setCompact] = useState(true)
  /** the row whose options are open */
  const [open, setOpen] = useState<string | null>(null)
  const { transport } = card
  const shown = part === 'transport' && transport ? transport : card
  const model = useMemo(() => {
    const card = resolveCard(db, shown.unitId, shown.selection)
    // the sides in the site's language, as in the game
    const side = (key: string, name: string) => db.locOr(`ui_infocard_armor_${key}`, name)
    const armorLabels = { front: side('front', 'Front'), sides: side('side', 'Sides'), rear: side('rear', 'Rear'), top: side('top', 'Top') }
    return { ...card, armorLabels }
    // (`lang`: the texts change within the same db)
  }, [db, lang, shown.unitId, shown.selection])
  const slots = useMemo(() => gameModSlots(db, shown.unitId, shown.selection), [db, shown.unitId, shown.selection])

  const pickOption = (slot: string, option: string) => {
    const selection: VariantSelection = { ...shown.selection, [Number(slot)]: Number(option) }
    onChange(shown === card ? { ...card, selection } : { ...card, transport: { ...transport!, selection } })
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
  for (const s of slots)
    rows.push({
      key: s.key,
      name: s.name,
      icon: s.icon,
      current: s.current,
      options: s.options.map((o) => ({ key: o.key, name: o.name, cost: o.cost, icon: o.icon ?? s.icon, weapon: o.icon != null && !isOptionPicture(o.icon), wide: o.icon != null })),
      onPick: (option) => pickOption(s.key, option),
    })

  // the card may take the height its modifications leave
  const info = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const measure = () => {
      const el = info.current!
      const { paddingTop, paddingBottom } = getComputedStyle(el)
      let left = el.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
      const heads = el.querySelectorAll<HTMLElement>('.ba-options-title, .ba-option-head')
      // (their frame and the gap above it)
      if (heads.length > 0) left -= 8
      for (const head of heads) left -= head.offsetHeight
      setHeight(left)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(info.current!)
    return () => ro.disconnect()
  }, [rows.length])

  return (
    <div className="ba-info" ref={info}>
      {/* in a small window this covers the sheet and its round buttons */}
      <div className="ba-info-bar">
        {onAdd ? (
          <button className="ba-link" onClick={onAdd}>
            {swaps ? t(lang, 'deckSwap') : `+ ${t(lang, 'deckAdd')}`}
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
        <ScaledCard zoom="both" maxHeight={height}>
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
              <rect x="2" y="6" width="20" height="13" rx="6.5" fill="currentColor" />
              <circle cx={compact ? 15.5 : 8.5} cy="12.5" r="5" className="knob" />
            </svg>
          </button>
        </div>
      </div>
      {rows.length > 0 && (
        <div className="ba-options">
          <div className="ba-options-title">{g('ui_infocard_mod_options', 'Custom options')}</div>
          {rows.map((r) => (
            <OptionRow key={`${shown.unitId}:${r.key}`} row={r} open={open === r.key} onOpen={(on) => setOpen(on ? r.key : null)} />
          ))}
        </div>
      )}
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
    `ba-option-icon ${o.wide ? 'wide' : ''} ${o.weapon ? 'weapon' : ''}`
  return (
    <div className={`ba-option-row ${open ? 'open' : ''}`}>
      <button className="ba-option-head" aria-expanded={open} onClick={() => onOpen(!open)}>
        {row.icon && <img src={row.icon} alt="" />}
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
