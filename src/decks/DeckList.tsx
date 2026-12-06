import { useState } from 'react'
import { useAppStore } from '../state/store'
import { flagUrl } from '../assets'
import { normalizeSearch } from '../armory/search'
import { confirmDialog, promptDialog } from '../ui/dialogs'
import { showToast } from '../ui/ToastHost'
import { t } from '../ui/i18n'
import type { Deck } from './deckModel'
import {
  DECK_CATEGORIES,
  categoryCards,
  categoryLoad,
  deckCountryId,
  deckLoad,
  deckSpecs,
  deckStatus,
  newId,
  unitVariant,
} from './deckModel'
import { deckFromText } from './share'
import { useDecks } from './deckStore'
import { PointBars, Silhouette, SpecIcon, StarIcon, shareDeck, useGameText } from './parts'

/** The list of battlegroups (the game's 卡组列表), with the chosen one's
 *  content and points beside it. */
export function DeckList({ onNew }: { onNew(): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const { decks, selectedId, select, put, remove, edit } = useDecks()
  const [nation, setNation] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)

  const countries = db.armoryCountries()
  const q = normalizeSearch(query)
  const shown = decks
    .filter((d) => nation == null || deckCountryId(db, d) === nation)
    .filter((d) => !q || normalizeSearch(d.name).includes(q))
    // favorites on top, as in the game; otherwise in the order they were made
    .sort((a, b) => Number(b.favorite) - Number(a.favorite))
  const selected = shown.find((d) => d.id === selectedId) ?? null
  const keep = (deck: Deck) => {
    if (put(deck)) return true
    showToast(t(lang, 'deckSaveFailed'), 'error')
    return false
  }

  const importDeck = async () => {
    const text = await promptDialog({
      title: t(lang, 'deckImportTitle'),
      placeholder: t(lang, 'deckImportHint'),
      confirm: t(lang, 'deckImport'),
      cancel: t(lang, 'cancel'),
    })
    if (text == null) return
    const deck = deckFromText(db, text)
    if (!deck) showToast(t(lang, 'deckImportBad'), 'error')
    else if (keep(deck)) showToast(t(lang, 'deckAdded'), 'ok')
  }
  const removeDeck = async (deck: Deck) => {
    const ok = await confirmDialog({
      title: g('ui_popup_deck_delete_text', 'Are you sure you want to delete the deck?'),
      body: <p>{deck.name}</p>,
      confirm: t(lang, 'delete'),
      cancel: t(lang, 'cancel'),
      danger: true,
    })
    if (ok) remove(deck.id)
  }
  /** the nation filter steps through all → each nation */
  const nextNation = () => {
    const i = countries.findIndex((c) => c.Id === nation)
    setNation(nation == null ? countries[0]!.Id : (countries[i + 1]?.Id ?? null))
  }
  const nationFlag = countries.find((c) => c.Id === nation)?.FlagFileName

  return (
    <div className="ba-list-page">
      <section className="ba-list">
        <div className="ba-list-head">
          <button className="ba-col-flag" onClick={nextNation}>
            {g('ui_arsenal_column_nation', 'Nation')}
            {nationFlag ? <img src={flagUrl(nationFlag) ?? ''} alt="" /> : <span className="ba-chevron" />}
          </button>
          <span className="ba-col-specs">{g('ui_arsenal_column_spec', 'Specialization')}</span>
          <span className="ba-col-name">
            {searching ? (
              <input
                autoFocus
                value={query}
                placeholder={t(lang, 'search')}
                onChange={(e) => setQuery(e.target.value)}
                onBlur={() => !query && setSearching(false)}
              />
            ) : (
              g('ui_arsenal_column_deckname', 'Name')
            )}
            <button
              className="ba-search-button"
              title={t(lang, 'search')}
              aria-label={t(lang, 'search')}
              onClick={() => {
                setQuery('')
                setSearching(!searching)
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path fill="none" stroke="currentColor" strokeWidth="2.6" d="M10 3a7 7 0 1 1 0 14a7 7 0 0 1 0-14ZM15.2 15.2L22 22" />
              </svg>
            </button>
          </span>
          <button className="ba-import" onClick={() => void importDeck()}>
            {t(lang, 'deckImport')}
          </button>
          <button className="ba-new-button" onClick={onNew}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path fill="none" stroke="#19d36b" strokeWidth="1.7" d="M12 2.5a9.5 9.5 0 1 1 0 19a9.5 9.5 0 0 1 0-19ZM12 7v10M7 12h10" />
            </svg>
            {g('ui_arsenal_newdeck_create', 'New battlegroup')}
          </button>
        </div>
        <div className="ba-list-rows">
          {shown.length === 0 && <div className="ba-list-empty">{t(lang, decks.length === 0 ? 'deckEmpty' : 'deckNoMatch')}</div>}
          {shown.map((d) => {
            const country = db.countries.get(deckCountryId(db, d) ?? -1)
            const invalid = deckStatus(db, d) === 'invalid'
            return (
              <div
                key={d.id}
                className={`ba-list-row ${d.id === selectedId ? 'active' : ''}`}
                onClick={() => select(d.id)}
                onDoubleClick={() => edit(d)}
              >
                <span className="ba-col-flag">
                  <img src={flagUrl(country?.FlagFileName ?? null) ?? ''} alt="" draggable={false} />
                  {invalid && <span className="ba-warn" title={g('ui_arsenal_deckpreview_invalid', 'Points limit exceeded')}>!</span>}
                </span>
                <button
                  className="ba-star"
                  title={g('ui_arsenal_deck_favorite_title', 'Mark as favorite')}
                  aria-pressed={d.favorite}
                  onClick={(e) => {
                    e.stopPropagation()
                    keep({ ...d, favorite: !d.favorite })
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <StarIcon on={d.favorite} />
                </button>
                <span className="ba-col-icons">
                  {deckSpecs(db, d).map((s) => (
                    <SpecIcon key={s.Id} spec={s} />
                  ))}
                </span>
                <button className="ba-list-name" onClick={() => select(d.id)}>
                  {d.name}
                </button>
              </div>
            )
          })}
        </div>
      </section>

      {selected && (
        <section className="ba-frame ba-preview">
          <DeckPreview deck={selected} />
          <div className="ba-preview-actions">
            <button className="main" onClick={() => edit(selected)}>
              {g('ui_actionbutton_hint_modifydeck', 'Modify battlegroup')}
            </button>
            <button onClick={() => void shareDeck(selected)}>{g('ui_actionbutton_hint_sharedeck', 'Share battlegroup')}</button>
            <button
              onClick={() => keep({ ...structuredClone(selected), id: newId(), name: `${selected.name} (2)`, favorite: false, updatedAt: Date.now() })}
            >
              {g('ui_actionbutton_hint_clonedeck', 'Clone battlegroup')}
            </button>
            <button onClick={() => void removeDeck(selected)}>{g('ui_actionbutton_hint_deletedeck', 'Delete battlegroup')}</button>
          </div>
        </section>
      )}
    </div>
  )
}

function DeckPreview({ deck }: { deck: Deck }) {
  const db = useAppStore((s) => s.db)!
  const g = useGameText()
  const load = deckLoad(db, deck)
  const status = deckStatus(db, deck)
  const text = {
    ok: g('ui_arsenal_deckpreview_ok', 'This battlegroup is valid.'),
    incomplete: g('ui_arsenal_deckpreview_incomplete', 'This battlegroup is incomplete.'),
    invalid: g('ui_arsenal_deckpreview_invalid', 'Points limit exceeded.'),
  }[status]

  return (
    <div className="ba-preview-body">
      <div className="ba-preview-title">
        {deckSpecs(db, deck).map((s) => (
          <SpecIcon key={s.Id} spec={s} />
        ))}
        <span>{deck.name}</span>
      </div>
      <div className={`ba-preview-status ${status}`}>{text}</div>
      <div className="ba-preview-total">
        {g('ui_units_shop_total', 'Total')} <b>{load.used}/{load.cap}</b>
      </div>
      <h3>{g('ui_arsenal_newdeck_deck_size', 'Battlegroup size')}</h3>
      <div className="ba-preview-cats">
        {DECK_CATEGORIES.map((cat) => {
          const row = categoryLoad(db, deck, cat)
          return (
            <div key={cat} className="ba-preview-cat">
              <PointBars
                scale={row.cap || 1}
                values={[{ cat, base: row.used, text: `${row.used}/${row.cap}`, state: row.state }]}
              />
              <div className="ba-preview-units">
                {categoryCards(db, deck, cat).map((c) => {
                  const v = unitVariant(db, c.unitId, c.selection)
                  return (
                    <span key={c.id} className="ba-preview-unit" title={`${v.name} ×${c.count}`}>
                      <Silhouette file={v.thumb} />
                      <i>×{c.count}</i>
                    </span>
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
