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
  MAX_ROW_SLOTS,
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
import { Silhouette, SpecIcon, StarIcon, categoryName, freeName, shareDeck, useGameText } from './parts'

/** The list of battlegroups (the game's 卡组列表), with the chosen one's
 *  content and points beside it. */
export function DeckList({ creating, onNew }: { creating: boolean; onNew(): void }) {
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
            const status = deckStatus(db, d)
            return (
              <div
                key={d.id}
                className={`ba-list-row ${d.id === selectedId ? 'active' : ''}`}
                onClick={() => select(d.id)}
                onDoubleClick={() => edit(d)}
              >
                <span className={`ba-col-flag ${status}`}>
                  <img src={flagUrl(country?.FlagFileName ?? null) ?? ''} alt="" draggable={false} />
                  {status !== 'ok' && (
                    <span
                      className={`ba-warn ${status}`}
                      title={
                        status === 'invalid'
                          ? g('ui_arsenal_deckpreview_invalid', 'Points limit exceeded.')
                          : g('ui_arsenal_deckpreview_incomplete', 'This battlegroup is incomplete.')
                      }
                    >
                      !
                    </span>
                  )}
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
                {d.id === selectedId && (
                  <span className="ba-list-actions" onDoubleClick={(e) => e.stopPropagation()}>
                    <RowAction icon="modify" label={g('ui_actionbutton_hint_modifydeck', 'Modify battlegroup')} onClick={() => edit(d)} />
                    <RowAction icon="share" label={g('ui_actionbutton_hint_sharedeck', 'Share battlegroup')} onClick={() => void shareDeck(d)} />
                    <RowAction
                      icon="clone"
                      label={g('ui_actionbutton_hint_clonedeck', 'Clone battlegroup')}
                      onClick={() =>
                        keep({ ...structuredClone(d), id: newId(), name: freeName(d.name, decks), favorite: false, updatedAt: Date.now() })
                      }
                    />
                    <RowAction icon="delete" label={g('ui_actionbutton_hint_deletedeck', 'Delete battlegroup')} onClick={() => void removeDeck(d)} />
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* a new battlegroup's screen takes its place */}
      {selected && !creating && <DeckPreview deck={selected} onEdit={() => edit(selected)} onClose={() => select(null)} />}
    </div>
  )
}

const ACTION_ICON = {
  modify:
    'M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7ZM10.3 2h3.4l.5 2.6 1.9.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.9 2.6.5v3.4l-2.6.5-.8 1.9 1.5 2.2-2.4 2.4-2.2-1.5-1.9.8-.5 2.6h-3.4l-.5-2.6-1.9-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.9L2 14.3v-3.4l2.6-.5.8-1.9-1.5-2.2 2.4-2.4 2.2 1.5 1.9-.8Z',
  share: 'M18 2.5a3.2 3.2 0 1 1-2.5 5.2L9 11a3.3 3.3 0 0 1 0 2l6.5 3.3a3.2 3.2 0 1 1-.7 1.5L8.200 14.600a3.2 3.2 0 1 1 0-5.2l6.600-3.200A3.200 3.200 0 0 1 18 2.500Z',
  clone: 'M8 6h12v16H8ZM4 2h12v2.500H6.500V18H4Z',
  delete: 'M9 2h6l1 2h5v2.500H3V4h5ZM4.500 8h15L18.500 22h-13ZM8.500 11v8h1.600v-8ZM11.200 11v8h1.600v-8ZM13.900 11v8h1.600v-8Z',
}

function RowAction({ icon, label, onClick }: { icon: keyof typeof ACTION_ICON; label: string; onClick(): void }) {
  return (
    <button
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    >
      <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
        <path fill="currentColor" fillRule="evenodd" d={ACTION_ICON[icon]} />
      </svg>
    </button>
  )
}

/** the chosen battlegroup beside the list: every card, row by row */
function DeckPreview({ deck, onEdit, onClose }: { deck: Deck; onEdit(): void; onClose(): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const g = useGameText()
  const total = deckLoad(db, deck)
  const status = deckStatus(db, deck)
  const country = db.countries.get(deckCountryId(db, deck) ?? -1)
  const text = {
    ok: g('ui_arsenal_deckpreview_ok', 'This battlegroup is valid.'),
    incomplete: g('ui_arsenal_deckpreview_incomplete', 'This battlegroup is incomplete.'),
    invalid: g('ui_arsenal_deckpreview_invalid', 'Points limit exceeded.'),
  }[status]

  return (
    <section className="ba-preview">
      <div className="ba-frame ba-preview-head">
        <img className="ba-flag" src={flagUrl(country?.FlagFileName ?? null) ?? ''} alt="" draggable={false} />
        {deckSpecs(db, deck).map((s) => (
          <SpecIcon key={s.Id} spec={s} />
        ))}
        <span className="ba-head-line" />
        <span className="ba-head-name">{deck.name}</span>
        <button className="ba-preview-x" title={t(lang, 'close')} aria-label={t(lang, 'close')} onClick={onClose}>
          ×
        </button>
      </div>
      <div className="ba-frame ba-preview-body">
        {DECK_CATEGORIES.map((cat) => {
          const row = categoryLoad(db, deck, cat)
          const cards = categoryCards(db, deck, cat)
          return (
            <div key={cat} className="ba-mini-row">
              <div className={`ba-row-label ${row.state}`}>
                <b>{categoryName(db, cat, true)}</b>
                <span>
                  {row.used}/{row.cap}
                </span>
              </div>
              {Array.from({ length: MAX_ROW_SLOTS }, (_, i) => {
                const c = cards[i]
                return c ? (
                  <MiniCard key={c.id} card={c} onOpen={onEdit} />
                ) : (
                  <button key={i} className="ba-mini-empty" aria-label={g('ui_actionbutton_hint_modifydeck', 'Modify battlegroup')} onClick={onEdit}>
                    +
                  </button>
                )
              })}
            </div>
          )
        })}
        <div className="ba-mini-total">
          <div className={`ba-row-label ${total.state}`}>
            <b>{g('ui_units_shop_total', 'Total')}</b>
            <span>
              {total.used}/{total.cap}
            </span>
          </div>
          <div className={`ba-preview-status ${status}`}>{text}</div>
        </div>
      </div>
    </section>
  )
}

function MiniCard({ card, onOpen }: { card: Deck['cards'][number]; onOpen(): void }) {
  const db = useAppStore((s) => s.db)!
  const v = unitVariant(db, card.unitId, card.selection)
  const carrier = card.transport ? unitVariant(db, card.transport.unitId, card.transport.selection) : null
  return (
    <button className="ba-mini" title={carrier ? `${v.name}\n${carrier.name}` : v.name} onClick={onOpen}>
      <span className="ba-mini-line">
        <span>x{card.count}</span>
        <i>{v.cost}</i>
      </span>
      <Silhouette file={v.thumb} />
      {carrier && (
        <span className="ba-mini-line carrier">
          <span>x{card.transport!.count}</span>
          <Silhouette file={carrier.thumb} />
          <i>{carrier.cost}</i>
        </span>
      )}
    </button>
  )
}
