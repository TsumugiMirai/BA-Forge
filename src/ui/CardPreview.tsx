import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import type { View } from '../state/store'
import { upgradeCard, useAppStore } from '../state/store'
import type { SpecUnitRef } from '../cloud/specs'
import { fetchCard } from '../cloud/cardCache'
import { parseSavedCardFile } from '../state/savedCards'
import type { VariantSelection } from '../data/resolve'
import { resolveCard, unitThumbnail } from '../data/resolve'
import { gameModSlots, makeGameSlotsCustom } from '../data/gameMods'
import type { CardModel } from '../card/model'
import { chooseModOption } from '../card/model'
import { UnitCard } from '../card/UnitCard'
import { CardView } from '../card/cardContext'
import { cardModSlots } from '../maker/ModsEditor'
import { ScaledCard } from './ScaledCard'
import { ModificationsPanel } from './ModificationsPanel'
import { ArsenalTile } from './ArsenalTile'
import { createPortal } from 'react-dom'
import { cardCategory } from '../cloud/cloudCards'
import { specsByCard } from '../cloud/specs'
import { UnitCategoryLocKey, UnitCategoryType } from '../data/enums'
import { normalizeSearch } from '../armory/search'
import { assetSrc, flagUrl, thumbnailUrl } from '../assets'
import { t } from './i18n'

/**
 * A card looked at on top of the page it was clicked on (the library, a
 * specialization): compact or expanded, and its modification options to try.
 * It has its own copy, so the card being made in the card maker stays as it
 * is; "Edit" opens it there (asking first about unsaved edits).
 */
export function CardPreview({
  unitRef,
  returnTo,
  onClose,
  onPrev,
  onNext,
  position,
  actions,
}: {
  unitRef: SpecUnitRef
  /** the page the card maker's back button leads to */
  returnTo: View
  onClose(): void
  /** switch to the previous / next card in the caller's list */
  onPrev?(): void
  onNext?(): void
  position?: { index: number; total: number }
  /** more buttons for the bar (export, delete…) */
  actions?: ReactNode
}) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const openInMaker = useAppStore((s) => s.openInMaker)
  const openCloudInMaker = useAppStore((s) => s.openCloudInMaker)
  const openDetails = useAppStore((s) => s.openDetails)
  const [compact, setCompact] = useState(true)
  const main = usePreviewCard(unitRef)
  const card = main.card
  // a second card shown beside this one, to compare numbers; it stays while
  // paging through the list, so several cards can be held against it
  const [comparing, setComparing] = useState<SpecUnitRef | null>(null)
  const [picking, setPicking] = useState(false)
  const other = usePreviewCard(comparing)

  const edit = () => {
    onClose()
    if (unitRef.source === 'card') openCloudInMaker(unitRef.id, returnTo)
    else openInMaker(unitRef.id, main.selection, returnTo)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // a dialog on top (the compare picker…) handles its own keys
      if (document.querySelector('.dialog-overlay') || document.querySelectorAll('.crop-overlay').length > 1) return
      if (e.key === 'Escape') {
        onClose()
        return
      }
      const target = e.target
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      )
        return
      if (e.key === 'ArrowLeft' && onPrev) {
        e.preventDefault()
        onPrev()
      } else if (e.key === 'ArrowRight' && onNext) {
        e.preventDefault()
        onNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onPrev, onNext])

  const shown = (c: CardModel) => (
    <CardView value={{ readOnly: true, compact, colors: c.textColors ?? {} }}>
      <UnitCard card={c} />
    </CardView>
  )
  const waiting = (failed: boolean) => (
    <div className={failed ? 'saved-error' : 'saved-hint'}>{t(lang, failed ? 'cloudMissing' : 'cloudLoading')}</div>
  )

  return (
    <div className="crop-overlay card-viewer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`card-viewer ${comparing ? 'comparing' : ''}`} role="dialog" aria-modal="true" aria-label={card?.name}>
        <div className="card-viewer-bar">
          <div className="seg">
            <button className={compact ? 'active' : ''} onClick={() => setCompact(true)}>
              {t(lang, 'compact')}
            </button>
            <button className={!compact ? 'active' : ''} onClick={() => setCompact(false)}>
              {t(lang, 'expanded')}
            </button>
          </div>
          {position && position.total > 1 && (
            <div className="card-viewer-nav">
              <div className="seg">
                <button
                  disabled={!onPrev}
                  title={t(lang, 'prevCard')}
                  aria-label={t(lang, 'prevCard')}
                  onClick={onPrev}
                >
                  ‹
                </button>
                <button
                  disabled={!onNext}
                  title={t(lang, 'nextCard')}
                  aria-label={t(lang, 'nextCard')}
                  onClick={onNext}
                >
                  ›
                </button>
              </div>
              <span className="card-viewer-pos">
                {position.index + 1} / {position.total}
              </span>
            </div>
          )}
          <span className="card-viewer-spacer" />
          {actions}
          {!comparing && (
            <button disabled={!card} title={t(lang, 'compareHint')} onClick={() => setPicking(true)}>
              {t(lang, 'compare')}
            </button>
          )}
          {unitRef.source === 'unit' && db.units.has(unitRef.id) && (
            <button
              onClick={() => {
                onClose()
                openDetails(unitRef.id, main.selection, returnTo)
              }}
            >
              {t(lang, 'unitDetails')}
            </button>
          )}
          <button className="primary" disabled={!card} onClick={edit}>
            {t(lang, 'edit')}
          </button>
          <button className="card-viewer-close" title={t(lang, 'close')} aria-label={t(lang, 'close')} onClick={onClose}>
            ×
          </button>
        </div>
        {comparing ? (
          <div className="card-viewer-body compare">
            <div className="compare-col">
              <div className="compare-head">
                <span className="compare-tag">{t(lang, 'compareThis')}</span>
                <span className="compare-name">{card?.name}</span>
              </div>
              {card ? (
                <ScaledCard className="card-viewer-card" zoom="both" max={1.5}>
                  {shown(card)}
                </ScaledCard>
              ) : (
                waiting(main.failed)
              )}
              {main.slots.length > 0 && (
                <div className="compare-mods">
                  <ModificationsPanel slots={main.slots} onSelect={main.pick} />
                </div>
              )}
            </div>
            <div className="compare-col">
              <div className="compare-head">
                <span className="compare-tag other">{t(lang, 'compareOther')}</span>
                <span className="compare-name">{other.card?.name}</span>
                <span className="compare-head-fill" />
                <button title={t(lang, 'compareWith')} onClick={() => setPicking(true)}>
                  {t(lang, 'compareChange')}
                </button>
                <button title={t(lang, 'compareStop')} aria-label={t(lang, 'compareStop')} onClick={() => setComparing(null)}>
                  ×
                </button>
              </div>
              {other.card ? (
                <ScaledCard className="card-viewer-card" zoom="both" max={1.5}>
                  {shown(other.card)}
                </ScaledCard>
              ) : (
                waiting(other.failed)
              )}
              {other.slots.length > 0 && (
                <div className="compare-mods">
                  <ModificationsPanel slots={other.slots} onSelect={other.pick} />
                </div>
              )}
            </div>
            {card && other.card && (
              <div className="card-viewer-side compare-side">
                <CompareTable a={card} b={other.card} />
              </div>
            )}
          </div>
        ) : (
          <div className="card-viewer-body">
            {card ? (
              <>
                <ScaledCard className="card-viewer-card" zoom="both" max={1.5}>
                  {shown(card)}
                </ScaledCard>
                <div className="card-viewer-side">
                  <ArsenalTile card={card} selection={main.tileSelection} />
                  {main.slots.length > 0 && <ModificationsPanel slots={main.slots} onSelect={main.pick} />}
                </div>
              </>
            ) : (
              waiting(main.failed)
            )}
          </div>
        )}
      </div>
      {picking && (
        <ComparePicker
          category={card ? (card.category ?? (card.unitId != null ? (db.units.get(card.unitId)?.CategoryType ?? null) : null)) : null}
          onPick={(ref) => {
            setPicking(false)
            setComparing(ref)
          }}
          onCancel={() => setPicking(false)}
        />
      )}
    </div>
  )
}

/** A card to preview (a library card loaded from the server, or a game unit)
 *  with its modification slots; picking an option changes only this copy. */
function usePreviewCard(ref: SpecUnitRef | null) {
  const db = useAppStore((s) => s.db)!
  // a game unit: its variant; an online card: the card, once loaded
  const [selection, setSelection] = useState<VariantSelection>({})
  const [loaded, setLoaded] = useState<{ card: CardModel; selection: VariantSelection } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setSelection({})
  }, [ref])

  useEffect(() => {
    setLoaded(null)
    setFailed(false)
    if (ref?.source !== 'card') return
    let live = true
    // kept in memory when opened or fetched ahead before (cloud/cardCache)
    const version = useAppStore.getState().cloudCards.find((c) => c.id === ref.id)?.version
    fetchCard(ref.id, version)
      .then((row) => {
        const entry = row ? parseSavedCardFile(JSON.stringify(row.data)) : null
        if (!live) return
        if (!entry) return setFailed(true)
        setLoaded({ card: upgradeCard(db, entry.card), selection: entry.selection ?? {} })
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [ref, db])

  const unitCard = useMemo(
    () => (ref?.source === 'unit' && db.units.has(ref.id) ? resolveCard(db, ref.id, selection) : null),
    [ref, db, selection],
  )
  const card = ref?.source === 'unit' ? unitCard : (loaded?.card ?? null)
  const missing = ref?.source === 'unit' && !db.units.has(ref.id)

  const slots = useMemo(() => {
    if (!card || !ref) return []
    if (ref.source === 'unit') return gameModSlots(db, ref.id, selection)
    if (card.mods) return cardModSlots(card.mods)
    return card.unitId != null && db.units.has(card.unitId) ? gameModSlots(db, card.unitId, loaded?.selection ?? {}) : []
  }, [card, ref, db, selection, loaded])

  const pick = (slotKey: string, optionKey: string) => {
    if (ref?.source === 'unit') return setSelection((s) => ({ ...s, [Number(slotKey)]: Number(optionKey) }))
    setLoaded((l) => {
      if (!l) return l
      const next = structuredClone(l.card)
      let slot = Number(slotKey)
      let option = Number(optionKey)
      // a card still on its game unit's slots takes them as its own first
      // (as in the card maker), then picks the option there
      if (!next.mods && next.unitId != null) {
        const game = gameModSlots(db, next.unitId, l.selection)
        slot = game.findIndex((s) => s.key === slotKey)
        option = game[slot]?.options.findIndex((o) => o.key === optionKey) ?? -1
        makeGameSlotsCustom(db, next, next.unitId, l.selection)
      }
      if (slot >= 0 && option >= 0) chooseModOption(next, slot, option)
      return { ...l, card: next }
    })
  }

  // the game options the shown card's own silhouette comes from
  const tileSelection = ref?.source === 'unit' ? selection : (loaded?.selection ?? {})
  return { card, failed: failed || missing, slots, pick, selection, tileSelection }
}

function plainNumber(text: string): number | null {
  const s = text.trim()
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null
}

/** The two cards' numbers side by side, the rows that differ marked: cost,
 *  armor and the stat row (matched by their icon). */
function CompareTable({ a, b }: { a: CardModel; b: CardModel }) {
  const lang = useAppStore((s) => s.lang)
  const rows: { label: string; a: string; b: string }[] = [
    // (health is the first of the stat row)
    { label: t(lang, 'compareCost'), a: a.cost, b: b.cost },
  ]
  if (a.armor || b.armor)
    for (const facing of ['front', 'sides', 'rear', 'top'] as const)
      rows.push({
        label: (a.armor ? a.armorLabels : b.armorLabels)[facing],
        a: a.armor ? a.armor[facing].kinetic : '',
        b: b.armor ? b.armor[facing].kinetic : '',
      })
  const key = (s: { icon: string | null; label: string }) => s.icon ?? s.label
  const seen = new Set<string>()
  for (const s of [...a.stats, ...b.stats]) {
    const k = key(s)
    if (seen.has(k)) continue
    seen.add(k)
    rows.push({
      label: s.label,
      a: a.stats.find((x) => key(x) === k)?.value ?? '',
      b: b.stats.find((x) => key(x) === k)?.value ?? '',
    })
  }
  if (a.squadSize || b.squadSize) rows.push({ label: t(lang, 'compareSquad'), a: a.squadSize, b: b.squadSize })
  rows.push({
    label: t(lang, 'compareWeapons'),
    a: String(a.weapons.length),
    b: String(b.weapons.length),
  })

  return (
    <table className="compare-table">
      <thead>
        <tr>
          <th />
          <th>{t(lang, 'compareThis')}</th>
          <th>{t(lang, 'compareOther')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const same = r.a.trim() === r.b.trim()
          // a difference only for plain numbers (not "7:15", "2/4"…)
          const na = plainNumber(r.a)
          const nb = plainNumber(r.b)
          return (
            <tr key={i} className={same ? '' : 'diff'}>
              <th>{r.label}</th>
              <td>{r.a || '—'}</td>
              <td>
                {r.b || '—'}
                {!same && na != null && nb != null && nb !== na && (
                  <span className="compare-delta">
                    {nb > na ? '+' : ''}
                    {Math.round((nb - na) * 100) / 100}
                  </span>
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

type CompareSource = 'units' | 'cards'
/** the arsenal's unit categories in game order (Logistic has no units) */
const COMPARE_CATEGORIES = [0, 1, 2, 3, 5, 6]

/** Pick the card to compare with, narrowed like the arsenal: game units or
 *  online library cards, a specialization (the game's, or a custom one) and
 *  a category (at first the shown card's own), plus a search. */
function ComparePicker(props: { category: number | null; onPick(ref: SpecUnitRef): void; onCancel(): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const cloudCards = useAppStore((s) => s.cloudCards)
  const customSpecs = useAppStore((s) => s.specs)
  const { onCancel } = props
  const [source, setSource] = useState<CompareSource>('units')
  // a game specialization id (units) or a custom one (cards); null = all
  const [spec, setSpec] = useState<number | null>(null)
  // a nation: a game country id (units) or a custom specialization's
  // nation text (cards); null = all
  const [nation, setNation] = useState<number | string | null>(null)
  const [category, setCategory] = useState<number | null>(props.category)
  const [query, setQuery] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const gameSpecs = useMemo(() => db.armorySpecs(null), [db])
  const cardSpecs = useMemo(() => specsByCard(customSpecs), [customSpecs])
  const nations: { key: number | string; label: string; flag: string | null }[] =
    source === 'units'
      ? db.armoryCountries().map((c) => ({
          key: c.Id,
          label: db.locOr(`nation_${c.Name.toLowerCase()}`, c.UIName || c.Name),
          flag: flagUrl(c.FlagFileName),
        }))
      : [...new Set((customSpecs ?? []).map((s) => (s.faction ?? '').trim()).filter(Boolean))].map((f) => ({
          key: f,
          label: f,
          flag: null,
        }))
  const specChoices =
    source === 'units'
      ? gameSpecs
          .filter((s) => nation == null || s.CountryId === nation)
          .map((s) => ({ id: s.Id, label: db.locOr(s.UIName, s.Name ?? String(s.Id)) }))
      : (customSpecs ?? [])
          .filter((s) => nation == null || (s.faction ?? '').trim() === nation)
          .map((s) => ({ id: s.id, label: s.name || `#${s.id}` }))
  // the specializations of the chosen nation (a unit or card in none of them
  // is left out; game units also by their own country)
  const nationSpecs = new Set(specChoices.map((s) => s.id))

  const items = useMemo(() => {
    if (source === 'units')
      return db.armoryUnits().map((u) => ({
        ref: { source: 'unit', id: u.Id } as SpecUnitRef,
        label: u.HUDName ?? u.Name ?? `#${u.Id}`,
        sub: String(u.Cost ?? ''),
        url: thumbnailUrl(unitThumbnail(db, u.Id)),
        category: u.CategoryType as number | null,
        country: u.CountryId as number | null,
        specs: [...(db.unitSpecs.get(u.Id) ?? [])],
        search: db.unitSearchText(u.Id),
      }))
    return cloudCards.map((c) => {
      const unit = c.unit_id != null ? db.units.get(c.unit_id) : undefined
      return {
        ref: { source: 'card', id: c.id } as SpecUnitRef,
        label: c.name,
        sub: c.cost ?? '',
        url: assetSrc(c.icon) || thumbnailUrl(unit ? unitThumbnail(db, unit.Id) : null),
        category: cardCategory(c, unit?.CategoryType),
        country: null as number | null,
        specs: cardSpecs.get(c.id.toLowerCase()) ?? [],
        search: `${c.author} ${unit?.HUDName ?? ''}`,
      }
    })
  }, [source, db, cloudCards, cardSpecs])

  const words = query.split(/\s+/).map(normalizeSearch).filter(Boolean)
  const inSpec = items.filter((it) => {
    if (spec != null) return it.specs.includes(spec)
    if (nation == null) return true
    return source === 'units' ? it.country === nation : it.specs.some((id) => nationSpecs.has(id))
  })
  const shown = inSpec
    .filter((it) => category == null || it.category === category)
    .filter((it) => {
      if (words.length === 0) return true
      const hay = normalizeSearch(`${it.label}|${it.sub}|${it.search}`)
      return words.every((w) => hay.includes(w))
    })
    .sort((a, b) => (a.category ?? 99) - (b.category ?? 99) || a.label.localeCompare(b.label, 'zh-Hans-CN', { numeric: true }))
  const catCount = (c: number) => inSpec.filter((it) => it.category === c).length

  return createPortal(
    <div className="crop-overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="picker-dialog compare-picker" role="dialog" aria-modal="true" aria-label={t(lang, 'compareWith')}>
        <div className="picker-dialog-head">
          <h3>{t(lang, 'compareWith')}</h3>
          <button className="picker-dialog-close" onClick={onCancel} title={t(lang, 'close')}>
            ×
          </button>
        </div>
        <input
          className="picker-search"
          placeholder={t(lang, 'search')}
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="picker-groups compare-filter">
          <span className="compare-filter-label">{t(lang, 'compareSource')}</span>
          {(['units', 'cards'] as const).map((k) => (
            <button
              key={k}
              className={source === k ? 'active' : ''}
              onClick={() => {
                setSource(k)
                setNation(null)
                setSpec(null)
              }}
            >
              {t(lang, k === 'units' ? 'navUnits' : 'cloudTitle')}
            </button>
          ))}
        </div>
        {nations.length > 1 && (
          <div className="picker-groups compare-filter">
            <span className="compare-filter-label">{t(lang, 'compareNation')}</span>
            <button
              className={nation == null ? 'active' : ''}
              onClick={() => {
                setNation(null)
                setSpec(null)
              }}
            >
              {t(lang, 'filterAll')}
            </button>
            {nations.map((n) => (
              <button
                key={n.key}
                className={nation === n.key ? 'active' : ''}
                onClick={() => {
                  setNation(nation === n.key ? null : n.key)
                  setSpec(null)
                }}
              >
                {n.flag && <img className="compare-flag" src={n.flag} alt="" />}
                {n.label}
              </button>
            ))}
          </div>
        )}
        {specChoices.length > 0 && (
          <div className="picker-groups compare-filter">
            <span className="compare-filter-label">{t(lang, 'compareSpec')}</span>
            <button className={spec == null ? 'active' : ''} onClick={() => setSpec(null)}>
              {t(lang, 'filterAll')}
            </button>
            {specChoices.map((s) => (
              <button key={s.id} className={spec === s.id ? 'active' : ''} onClick={() => setSpec(spec === s.id ? null : s.id)}>
                {s.label}
              </button>
            ))}
          </div>
        )}
        <div className="picker-groups compare-filter">
          <span className="compare-filter-label">{t(lang, 'compareCategory')}</span>
          <button className={category == null ? 'active' : ''} onClick={() => setCategory(null)}>
            {t(lang, 'allCategories')}
          </button>
          {COMPARE_CATEGORIES.map((c) => (
            <button
              key={c}
              className={`${category === c ? 'active' : ''} ${catCount(c) === 0 ? 'empty' : ''}`}
              onClick={() => setCategory(c)}
            >
              {db.locOr(UnitCategoryLocKey[c], UnitCategoryType[c] ?? '')}
              <span className="picker-count">{catCount(c)}</span>
            </button>
          ))}
        </div>
        <div className="picker-dialog-grid">
          {shown.map((it) => (
            <button
              key={`${it.ref.source}:${it.ref.id}`}
              className="picker-icon-cell"
              title={it.sub ? `${it.label}\n${it.sub}` : it.label}
              onClick={() => props.onPick(it.ref)}
            >
              {it.url ? <img className="picker-icon-img" src={it.url} alt="" loading="lazy" /> : <span className="picker-icon-img" />}
              <span className="picker-icon-label">{it.label}</span>
              {it.sub && <span className="picker-icon-sub">{it.sub}</span>}
            </button>
          ))}
          {shown.length === 0 && <div className="picker-empty">{t(lang, 'noMatches')}</div>}
        </div>
        <div className="picker-dialog-actions">
          <span style={{ flex: 1 }} />
          <span className="picker-count">{shown.length}</span>
          <button onClick={onCancel}>{t(lang, 'cancel')}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
