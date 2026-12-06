import { useEffect, useState } from 'react'
import { useAppStore } from '../state/store'
import { flagUrl, portraitUrl } from '../assets'
import type { GameDb } from '../data/db'
import type { SpecializationRow } from '../data/types'
import { t } from '../ui/i18n'
import type { Deck } from './deckModel'
import { DECK_CATEGORIES, newId, specName, specOffers, specPoints } from './deckModel'
import { useDecks } from './deckStore'
import { PencilIcon, PointBars, SpecIcon, useGameText } from './parts'

/** the bars' full width, as in the game */
const BAR_SCALE = 5000

/** a unit standing for each specialization in its picture */
const FACE: Record<number, string> = {
  3: 'M1A1 FEP',
  4: 'M1A2 SEP v3',
  5: 'CH-47 Chinook',
  6: 'Stryker MGS',
  7: 'Ka-52 Alligator',
  8: 'T-14 Armata',
  9: 'BRDM-3',
  10: 'Ka-29',
  12: 'S-400 Triumph',
  13: 'AH-6 Killer Egg',
  15: 'T-72B3',
  16: 'Leopard 2A8',
}

function specPicture(db: GameDb, spec: SpecializationRow): string | null {
  const offers = specOffers(db, spec.Id)
  const offer = offers.find((o) => o.unit.HUDName === FACE[spec.Id]) ?? offers[offers.length - 1]
  return portraitUrl(offer?.unit.PortraitFileName ?? null)
}

/** "New battlegroup", or "New battlegroup (2)" when that is taken */
function freeName(base: string, decks: Deck[]): string {
  const taken = new Set(decks.map((d) => d.name))
  if (!taken.has(base)) return base
  for (let i = 1; ; i++) if (!taken.has(`${base} (${i})`)) return `${base} (${i})`
}

/** The game's "new battlegroup" screen: a name, a nation and two of its
 *  specializations; beside it the pointed-at specialization and the points
 *  it would add. */
export function NewDeck({ onCreate, onCancel }: { onCreate(deck: Deck): void; onCancel(): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const decks = useDecks((s) => s.decks)
  const countries = db.armoryCountries()
  const [name, setName] = useState(() => freeName(g('ui_arsenal_newdeck_default_name', 'New battlegroup'), decks))
  const [countryId, setCountryId] = useState(countries[0]!.Id)
  const [picked, setPicked] = useState<number[]>([])
  const [pointed, setPointed] = useState<number | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const specs = db.armorySpecs(countryId)
  const shown = specs.find((s) => s.Id === pointed) ?? specs.find((s) => s.Id === picked[picked.length - 1]) ?? specs[0]!
  const toggle = (id: number) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 2 ? [...p, id] : [p[0]!, id]))
  // what the pointed-at one would add to those picked
  const adds = !picked.includes(shown.Id) && picked.length < 2
  const base = (cat: number) =>
    specs.filter((s) => picked.includes(s.Id)).reduce((n, s) => n + specPoints(s, cat), 0)
  const ready = picked.length === 2 && name.trim() !== ''

  return (
    <div className="ba-overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="ba-new" role="dialog" aria-modal="true" aria-label={g('ui_arsenal_newdeck_create', 'New battlegroup')}>
        <section className="ba-frame ba-new-form">
          <button className="ba-x" title={t(lang, 'close')} aria-label={t(lang, 'close')} onClick={onCancel}>
            ×
          </button>
          <h3>{g('ui_arsenal_newdeck_name_enter', 'Type a name')}</h3>
          <label className="ba-new-name">
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
            <PencilIcon />
          </label>
          <h3>{g('ui_arsenal_newdeck_nation_choose', 'Choose a nation')}</h3>
          <div className="ba-new-flags">
            {countries.map((c) => {
              const label = db.locOr(`nation_${c.Name.toLowerCase()}`, c.UIName || c.Name)
              return (
                <button
                  key={c.Id}
                  className={c.Id === countryId ? 'active' : ''}
                  title={label}
                  aria-label={label}
                  aria-pressed={c.Id === countryId}
                  onClick={() => {
                    if (c.Id === countryId) return
                    setCountryId(c.Id)
                    setPicked([])
                    setPointed(null)
                  }}
                >
                  <img src={flagUrl(c.FlagFileName) ?? ''} alt="" draggable={false} />
                </button>
              )
            })}
          </div>
          <h3>{g('ui_arsenal_newdeck_specs_choose', 'Choose 2 specializations')}</h3>
          <div className="ba-new-specs" onPointerLeave={() => setPointed(null)}>
            {specs.map((s) => (
              <button
                key={s.Id}
                className={picked.includes(s.Id) ? 'picked' : ''}
                aria-pressed={picked.includes(s.Id)}
                onPointerEnter={() => setPointed(s.Id)}
                onFocus={() => setPointed(s.Id)}
                onClick={() => toggle(s.Id)}
              >
                <SpecIcon spec={s} />
              </button>
            ))}
          </div>
          <div className="ba-new-actions">
            <button
              disabled={!ready}
              onClick={() =>
                onCreate({
                  id: newId(),
                  name: name.trim(),
                  // in the nation's order, whichever was picked first
                  specs: specs.filter((s) => picked.includes(s.Id)).map((s) => s.Id) as [number, number],
                  cards: [],
                  favorite: false,
                  updatedAt: Date.now(),
                })
              }
            >
              {g('ui_scenarios_screen_create', 'Create')}
            </button>
            <button onClick={onCancel}>{g('ui_scenarios_screen_cancel', 'Cancel')}</button>
          </div>
        </section>

        <section className="ba-frame ba-new-info">
          <div className="ba-new-picture" style={{ backgroundImage: `url("${specPicture(db, shown) ?? ''}")` }} />
          <div className="ba-new-title">
            <SpecIcon spec={shown} />
            {specName(db, shown)}
          </div>
          <p>{db.loc(shown.UIDescription)}</p>
          <h3>{g('ui_arsenal_newdeck_deck_size', 'Battlegroup size')}</h3>
          <PointBars
            scale={BAR_SCALE}
            values={DECK_CATEGORIES.map((cat) => ({ cat, base: base(cat), add: adds ? specPoints(shown, cat) : 0 }))}
          />
        </section>
      </div>
    </div>
  )
}
