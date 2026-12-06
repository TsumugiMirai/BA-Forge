import { useRef } from 'react'
import { useAppStore } from '../state/store'
import { chromeUrl } from '../assets'
import type { VariantSelection } from '../data/resolve'
import { UnitType } from '../data/enums'
import { t } from '../ui/i18n'
import type { Deck, DeckOffer } from './deckModel'
import { categoryOffers, categoryCards, categorySlots, remaining, unitVariant } from './deckModel'
import { CardFace, LinkIcon } from './CardSlot'
import { useGameText } from './parts'

/** a unit of the list, with the transport it would come with (null = on foot) */
export interface Pick {
  unitId: number
  transport: number | null
}

/** the tile a unit was picked by */
export type PickedFrom = 'unit' | 'carrier'

/** modifications chosen for units of the list, by unit, and for transports by
 *  the squad they carry and their own unit (pickKey) */
export type PickOptions = Record<string, VariantSelection>

export function pickKey(unitId: number, transport?: number): string {
  return transport == null ? String(unitId) : `${unitId}/${transport}`
}

/** Below an open category, as in the game: a line per squad with the
 *  transports it can take, then vehicles, then aircraft. Clicking one shows
 *  its card; clicking the shown one again puts it into the battlegroup, or,
 *  for a transport (or going on foot) of a squad already there, gives that
 *  squad this transport. A unit already there shows its card, and takes one
 *  more on a double click. */
export function UnitPicker({ deck, cat, picked, from, chosen, options, onPick, onCard, onAdd, onCarrier }: {
  deck: Deck
  cat: number
  picked: Pick | null
  /** whether it was picked by its own tile or by a transport's */
  from: PickedFrom | null
  /** what the chosen card of the battlegroup is made of, framed here too */
  chosen: Pick | null
  options: PickOptions
  onPick(pick: Pick, from: PickedFrom): void
  /** show the battlegroup's card of this unit; `more`: with one more of it */
  onCard(unitId: number, more: boolean): void
  onAdd(pick: Pick): void
  onCarrier(pick: Pick): void
}) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const offers = categoryOffers(db, deck, cat)
  const squads = offers.filter((o) => o.unit.Type === UnitType.Infantry)
  const groups = [UnitType.Vehicle, UnitType.Helicopter, UnitType.Aircraft]
    .map((type) => offers.filter((o) => o.unit.Type === type))
    .filter((list) => list.length > 0)
  /** the last click put a unit into the battlegroup: a double click's second
   *  one must not add to it as well */
  const justAdded = useRef(false)
  const full = categoryCards(db, deck, cat).length >= categorySlots(db, deck, cat)

  const face = (o: DeckOffer, pick: Pick) => {
    const isPicked = picked?.unitId === o.unit.Id
    const left = remaining(db, deck, o.unit.Id)
    const taken = deck.cards.some((c) => c.unitId === o.unit.Id)
    const v = unitVariant(db, o.unit.Id, options[pickKey(o.unit.Id)] ?? {})
    return (
      <CardFace
        count={`${left}/${o.max}`}
        variant={v}
        className={`${isPicked || chosen?.unitId === o.unit.Id ? 'picked' : ''} ${taken ? 'taken' : ''} ${left === 0 || (full && !taken) ? 'spent' : ''}`}
        title={taken ? (left > 0 ? `${v.name}\n${t(lang, 'deckMoreHint')}` : v.name) : full ? v.name : `${v.name}\n${t(lang, 'deckClickAgain')}`}
        onClick={(e) => {
          const adds = !taken && isPicked && from === 'unit'
          if (taken) onCard(o.unit.Id, e.detail > 0 && e.detail % 2 === 0 && !justAdded.current)
          else if (adds) onAdd(pick)
          else onPick(pick, 'unit')
          justAdded.current = adds && e.detail % 2 === 1
        }}
      />
    )
  }

  return (
    <div className="ba-picker">
      {squads.map((o) => {
        const mine = picked?.unitId === o.unit.Id ? picked : null
        const pick = (transport: number | null): Pick => ({ unitId: o.unit.Id, transport })
        const framed = (id: number | null) =>
          mine?.transport === id || (chosen?.unitId === o.unit.Id && chosen.transport === id) ? 'picked' : ''
        const carrier = (id: number | null) =>
          mine?.transport === id && from === 'carrier' ? onCarrier(pick(id)) : onPick(pick(id), 'carrier')
        const carried = (id: number | null) =>
          deck.cards.some((c) => c.unitId === o.unit.Id && (c.transport?.unitId ?? null) === id) ? 'taken' : ''
        return (
          <div key={o.unit.Id} className="ba-picker-squad">
            {/* by itself a squad comes with its first transport */}
            {face(o, mine ?? pick(o.transports[0]?.Id ?? null))}
            <LinkIcon />
            {o.transports.map((u) => {
              const v = unitVariant(db, u.Id, options[pickKey(o.unit.Id, u.Id)] ?? {})
              return (
                <CardFace
                  key={u.Id}
                  count=""
                  variant={v}
                  className={`carrier ${framed(u.Id)} ${carried(u.Id)}`}
                  title={`${v.name}\n${t(lang, 'deckCarrierHint')}`}
                  onClick={() => carrier(u.Id)}
                />
              )
            })}
            <button
              className={`ba-card-main ba-face carrier foot ${framed(null)} ${carried(null)}`}
              title={t(lang, 'deckCarrierHint')}
              onClick={() => carrier(null)}
            >
              <span className="ba-card-cost">0</span>
              <img className="ba-silhouette" src={chromeUrl('On Foot Icon')} alt="" draggable={false} />
              <span className="ba-card-name">
                <span>{g('ui_deck_unit_on_foot', 'On foot')}</span>
              </span>
            </button>
          </div>
        )
      })}
      {squads.length > 0 && groups.length > 0 && <div className="ba-picker-line" />}
      {groups.map((list, i) => (
        <div key={i} className="ba-picker-units">
          {list.map((o) => (
            <div key={o.unit.Id}>{face(o, { unitId: o.unit.Id, transport: null })}</div>
          ))}
        </div>
      ))}
    </div>
  )
}
