import type { MouseEvent } from 'react'
import { useAppStore } from '../state/store'
import { t } from '../ui/i18n'
import type { Deck, DeckCard, UnitVariant } from './deckModel'
import { offerOf, remaining, unitVariant, withCount } from './deckModel'
import type { Part } from './CardInfo'
import { Silhouette } from './parts'

/** A card in its slot, as in the game: how many of how many, what one costs,
 *  the silhouette and name, its transports on a line below (as a card of
 *  their own while its category is open); the chosen one has a frame with
 *  buttons for more, fewer and none. */
export function CardSlot({ deck, card, active, focused, onOpen, onChange, onRemove }: {
  deck: Deck
  card: DeckCard
  active: boolean
  focused: boolean
  onOpen(part: Part): void
  onChange(card: DeckCard): void
  onRemove(): void
}) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const v = unitVariant(db, card.unitId, card.selection)
  const max = offerOf(db, deck, card.unitId)?.max ?? card.count
  const left = remaining(db, deck, card.unitId)
  const t2 = card.transport
  const carrier = t2 ? unitVariant(db, t2.unitId, t2.selection) : null
  const step = (by: number) => onChange(withCount(card, card.count + by))
  const stepCarrier = (by: number) => onChange({ ...card, transport: { ...t2!, count: t2!.count + by } })
  const carrierButtons = active && t2 && (
    <>
      <Round kind="minus" label={t(lang, 'deckLess')} disabled={t2.count <= 1} onClick={() => stepCarrier(-1)} />
      <Round kind="plus" label={t(lang, 'deckMore')} disabled={t2.count >= card.count} onClick={() => stepCarrier(1)} />
    </>
  )

  return (
    <div className={`ba-card ${active ? 'active' : ''} ${focused ? 'focused' : ''}`}>
      <div className="ba-card-unit">
        <CardFace count={`${card.count}/${max}`} variant={v} onClick={() => onOpen('unit')} onDoubleClick={() => left > 0 && step(1)} />
        {active && (
          <>
            <Round kind="minus" label={t(lang, 'deckLess')} disabled={card.count <= 1} onClick={() => step(-1)} />
            <Round kind="plus" label={t(lang, 'deckMore')} disabled={left === 0} onClick={() => step(1)} />
            <Round kind="remove" label={t(lang, 'deckRemoveCard')} onClick={onRemove} />
          </>
        )}
      </div>
      {t2 &&
        carrier &&
        (focused ? (
          <>
            <LinkIcon />
            <div className="ba-card-unit">
              <CardFace count={`${t2.count}/${card.count}`} variant={carrier} onClick={() => onOpen('transport')} />
              {carrierButtons}
            </div>
          </>
        ) : (
          <div className="ba-card-carrier">
            <button className="ba-card-main" title={carrier.name} onClick={() => onOpen('transport')}>
              <span>
                {t2.count}/{card.count}
              </span>
              <Silhouette file={carrier.thumb} />
              <span className="ba-card-cost">{carrier.cost}</span>
            </button>
            {carrierButtons}
          </div>
        ))}
    </div>
  )
}

/** how many, what one costs, silhouette and name */
export function CardFace({ count, variant, className = '', title, onClick, onDoubleClick }: {
  count: string
  variant: UnitVariant
  className?: string
  title?: string
  onClick(e: MouseEvent): void
  onDoubleClick?(): void
}) {
  return (
    <button className={`ba-card-main ba-face ${className}`} title={title ?? variant.name} onClick={onClick} onDoubleClick={onDoubleClick}>
      <span className="ba-card-count">{count}</span>
      <span className="ba-card-cost">{variant.cost}</span>
      <Silhouette file={variant.thumb} />
      <span className="ba-card-name">
        <span>{variant.name}</span>
      </span>
    </button>
  )
}

/** between a squad and its transports */
export function LinkIcon() {
  return (
    <svg className="ba-link-icon" viewBox="0 0 24 18" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" d="M10 5H6a4 4 0 0 0 0 8h3M14 5h4a4 4 0 0 1 3.500 6M8 9h8M18 11v6M15 14h6" />
    </svg>
  )
}

/** the small round buttons on a chosen card's frame */
function Round({ kind, label, disabled, onClick }: { kind: 'minus' | 'plus' | 'remove'; label: string; disabled?: boolean; onClick(): void }) {
  const sign = { minus: 'M3.5 8h9', plus: 'M3.5 8h9M8 3.5v9', remove: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }[kind]
  return (
    <button className={`ba-round ${kind}`} title={label} aria-label={label} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path fill="none" stroke="currentColor" strokeWidth="2" d={sign} />
      </svg>
    </button>
  )
}
