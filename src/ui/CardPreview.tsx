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
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const openInMaker = useAppStore((s) => s.openInMaker)
  const openCloudInMaker = useAppStore((s) => s.openCloudInMaker)
  const [compact, setCompact] = useState(true)
  // a game unit: its variant; an online card: the card, once loaded
  const [selection, setSelection] = useState<VariantSelection>({})
  const [loaded, setLoaded] = useState<{ card: CardModel; selection: VariantSelection } | null>(null)
  const [failed, setFailed] = useState(false)
  // a second card shown beside this one, to compare numbers
  const [comparing, setComparing] = useState<SpecUnitRef | null>(null)
  const [picking, setPicking] = useState(false)
  const other = useLoadedCard(comparing)

  useEffect(() => {
    setSelection({})
  }, [unitRef])

  useEffect(() => {
    if (unitRef.source !== 'card') return
    let live = true
    setLoaded(null)
    setFailed(false)
    getCloudCard(unitRef.id)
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
  }, [unitRef, db])

  const unitCard = useMemo(
    () => (unitRef.source === 'unit' && db.units.has(unitRef.id) ? resolveCard(db, unitRef.id, selection) : null),
    [unitRef, db, selection],
  )
  const card = unitRef.source === 'unit' ? unitCard : (loaded?.card ?? null)

  const slots = useMemo(() => {
    if (!card) return []
    if (unitRef.source === 'unit') return gameModSlots(db, unitRef.id, selection)
    if (card.mods) return cardModSlots(card.mods)
    return card.unitId != null && db.units.has(card.unitId) ? gameModSlots(db, card.unitId, loaded?.selection ?? {}) : []
  }, [card, unitRef, db, selection, loaded])

  const pick = (slotKey: string, optionKey: string) => {
    if (unitRef.source === 'unit') return setSelection((s) => ({ ...s, [Number(slotKey)]: Number(optionKey) }))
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

  const edit = () => {
    onClose()
    if (unitRef.source === 'card') openCloudInMaker(unitRef.id, returnTo)
    else openInMaker(unitRef.id, selection, returnTo)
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

  return (
    <div className="crop-overlay card-viewer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card-viewer" role="dialog" aria-modal="true" aria-label={card?.name}>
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
          {comparing ? (
            <button className="active" title={t(lang, 'compareStop')} onClick={() => setComparing(null)}>
              {t(lang, 'compare')} ×
            </button>
          ) : (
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
        <div className="card-viewer-body">
          {card ? (
            <>
              <ScaledCard className="card-viewer-card" zoom="both" max={1.5}>
                <CardView value={{ readOnly: true, compact, colors: card.textColors ?? {} }}>
                  <UnitCard card={card} />
                </CardView>
              </ScaledCard>
              {comparing &&
                (other.card ? (
                  <ScaledCard className="card-viewer-card compare" zoom="both" max={1.5}>
                    <CardView value={{ readOnly: true, compact, colors: other.card.textColors ?? {} }}>
                      <UnitCard card={other.card} />
                    </CardView>
                  </ScaledCard>
                ) : (
                  <div className={`card-viewer-card compare compare-wait ${other.failed ? 'saved-error' : 'saved-hint'}`}>
                    {t(lang, other.failed ? 'cloudMissing' : 'cloudLoading')}
                  </div>
                ))}
              <div className="card-viewer-side">
                <ArsenalTile card={card} />
                {slots.length > 0 && <ModificationsPanel slots={slots} onSelect={pick} />}
              </div>
            </>
          ) : failed ? (
            <div className="saved-error">{t(lang, 'cloudMissing')}</div>
          ) : (
            <div className="saved-hint">{t(lang, 'cloudLoading')}</div>
          )}
        </div>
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

/** a library card (loaded from the server) or a game unit, for comparing */
function useLoadedCard(ref: SpecUnitRef | null): { card: CardModel | null; failed: boolean } {
  const db = useAppStore((s) => s.db)!
  const [state, setState] = useState<{ card: CardModel | null; failed: boolean }>({ card: null, failed: false })
  useEffect(() => {
    setState({ card: null, failed: false })
    if (!ref) return
    if (ref.source === 'unit') {
      setState(db.units.has(ref.id) ? { card: resolveCard(db, ref.id, {}), failed: false } : { card: null, failed: true })
      return
    }
    let live = true
    getCloudCard(ref.id)
      .then((row) => {
        const entry = row ? parseSavedCardFile(JSON.stringify(row.data)) : null
        if (live) setState(entry ? { card: upgradeCard(db, entry.card), failed: false } : { card: null, failed: true })
      })
      .catch(() => live && setState({ card: null, failed: true }))
    return () => {
      live = false
    }
  }, [ref, db])
  return state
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
