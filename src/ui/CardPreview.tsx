import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import type { View } from '../state/store'
import { upgradeCard, useAppStore } from '../state/store'
import type { SpecUnitRef } from '../cloud/specs'
import { getCloudCard } from '../cloud/cloudCards'
import { parseSavedCardFile } from '../state/savedCards'
import type { VariantSelection } from '../data/resolve'
import { resolveCard } from '../data/resolve'
import { gameModSlots, makeGameSlotsCustom } from '../data/gameMods'
import type { CardModel } from '../card/model'
import { chooseModOption } from '../card/model'
import { UnitCard } from '../card/UnitCard'
import { CardView } from '../card/cardContext'
import { cardModSlots } from '../maker/ModsEditor'
import { ScaledCard } from './ScaledCard'
import { ModificationsPanel } from './ModificationsPanel'
import { ArsenalTile } from './ArsenalTile'
import type { PickerItem } from './PickerDialog'
import { PickerDialog } from './PickerDialog'
import { assetSrc, thumbnailUrl } from '../assets'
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
  const lang = useAppStore((s) => s.lang)
  const openInMaker = useAppStore((s) => s.openInMaker)
  const openCloudInMaker = useAppStore((s) => s.openCloudInMaker)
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
                  <ArsenalTile card={card} />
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
    getCloudCard(ref.id)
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

  return { card, failed: failed || missing, slots, pick, selection }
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

/** pick the card to compare with: an online library card or a game unit */
function ComparePicker({ onPick, onCancel }: { onPick(ref: SpecUnitRef): void; onCancel(): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const cloudCards = useAppStore((s) => s.cloudCards)
  const items = useMemo<PickerItem[]>(
    () => [
      ...cloudCards.map((c) => {
        const unit = c.unit_id != null ? db.units.get(c.unit_id) : undefined
        return {
          key: `card:${c.id}`,
          label: c.name,
          sub: c.cost ?? undefined,
          url: assetSrc(c.icon) || thumbnailUrl(unit?.ThumbnailFileName ?? null),
          group: 'cards',
        }
      }),
      ...db.armoryUnits().map((u) => ({
        key: `unit:${u.Id}`,
        label: u.HUDName ?? u.Name ?? `#${u.Id}`,
        sub: String(u.Cost ?? ''),
        url: thumbnailUrl(u.ThumbnailFileName),
        group: 'units',
        search: db.unitSearchText(u.Id),
      })),
    ],
    [cloudCards, db],
  )
  return (
    <PickerDialog
      title={t(lang, 'compareWith')}
      items={items}
      groups={[
        { key: 'cards', label: t(lang, 'cloudTitle') },
        { key: 'units', label: t(lang, 'navUnits') },
      ]}
      onPick={(key) => {
        const id = key.slice(key.indexOf(':') + 1)
        onPick(key.startsWith('card:') ? { source: 'card', id } : { source: 'unit', id: Number(id) })
      }}
      onCancel={onCancel}
    />
  )
}
