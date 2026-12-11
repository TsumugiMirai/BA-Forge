import { useEffect, useState } from 'react'
import { useAppStore } from '../state/store'
import { flagUrl, specIllustrationUrl } from '../assets'
import { t } from '../ui/i18n'
import type { Deck } from './deckModel'
import { DECK_CATEGORIES, newId, specName, specPoints } from './deckModel'
import { useDecks } from './deckStore'
import { Flag, PencilIcon, PointBars, SpecIcon, freeName, mixedOrder, useGameText } from './parts'

/** the bars' full width, as in the game */
const BAR_SCALE = 5000

/** The game's "new battlegroup" screen: a name, a nation and two of its
 *  specializations (or, beyond the game, the nations mixed: any two); beside it the pointed-at specialization and the points
 *  it would add. */
export function NewDeck({ onCreate, onCancel }: { onCreate(deck: Deck): void; onCancel(): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const decks = useDecks((s) => s.decks)
  const countries = db.armoryCountries()
  const [name, setName] = useState(() => freeName(g('ui_arsenal_newdeck_default_name', 'New battlegroup'), decks))
  /** the chosen nation; null: mixed */
  const [countryId, setCountryId] = useState<number | null>(countries[0]!.Id)
  const [picked, setPicked] = useState<number[]>([])
  const [pointed, setPointed] = useState<number | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  // mixed: every nation's, nation by nation
  const specs =
    countryId != null
      ? db.armorySpecs(countryId)
      : mixedOrder(countries).flatMap((c) => db.armorySpecs(c.Id))
  const choose = (id: number | null) => {
    if (id === countryId) return
    setCountryId(id)
    setPicked([])
    setPointed(null)
  }
  // the one pointed at last; nothing until then
  const shown = specs.find((s) => s.Id === pointed)
  const toggle = (id: number) => {
    setPointed(id)
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 2 ? [...p, id] : p))
  }
  // what the pointed-at one would add to those picked
  const adds = shown != null && !picked.includes(shown.Id) && picked.length < 2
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
                  onClick={() => choose(c.Id)}
                >
                  <img src={flagUrl(c.FlagFileName) ?? ''} alt="" draggable={false} />
                </button>
              )
            })}
            {countries.length > 1 && (
              <button
                className={`mixed ${countryId == null ? 'active' : ''}`}
                title={t(lang, 'deckMixedHint')}
                aria-label={t(lang, 'deckMixed')}
                aria-pressed={countryId == null}
                onClick={() => choose(null)}
              >
                <Flag countries={countries.slice(0, 2)} />
                <span>{t(lang, 'deckMixed')}</span>
              </button>
            )}
          </div>
          <h3>{g('ui_arsenal_newdeck_specs_choose', 'Choose 2 specializations')}</h3>
          <div className="ba-new-specs">
            {specs.map((s) => (
              <button
                key={s.Id}
                className={picked.includes(s.Id) ? 'picked' : picked.length === 2 ? 'off' : ''}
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
              className="create"
              disabled={!ready}
              onClick={() =>
                onCreate({
                  id: newId(),
                  name: name.trim(),
                  // in the order they were picked, as in the game
                  specs: [picked[0]!, picked[1]!],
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

        {shown && (
          <section className="ba-frame ba-new-info">
            <div className="ba-new-picture" style={{ backgroundImage: `url("${specIllustrationUrl(shown.Illustration) ?? ''}")` }} />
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
        )}
      </div>
    </div>
  )
}
