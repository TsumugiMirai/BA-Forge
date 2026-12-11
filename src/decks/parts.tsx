// Pieces the army builder's screens share.

import { useEffect, useRef, useState } from 'react'
import { flagUrl, specIconUrl, thumbnailUrl } from '../assets'
import { useAppStore } from '../state/store'
import type { GameDb } from '../data/db'
import { UnitCategoryLocKey, UnitCategoryType } from '../data/enums'
import type { CountryRow, SpecializationRow } from '../data/types'
import type { Deck } from './deckModel'
import { DECK_CATEGORY_KEY, specName } from './deckModel'
import { deckLink } from './share'
import { promptDialog } from '../ui/dialogs'
import { showToast } from '../ui/ToastHost'
import { t } from '../ui/i18n'

/** a game text by its key, in the site's language */
export function useGameText(): (key: string, fallback: string) => string {
  const db = useAppStore((s) => s.db)!
  return (key, fallback) => db.locOr(key, fallback)
}

export function SpecIcon({ spec }: { spec: SpecializationRow }) {
  const db = useAppStore((s) => s.db)!
  const url = specIconUrl(spec.Icon)
  const name = specName(db, spec)
  return url ? <img className="ba-spec-icon" src={url} alt={name} title={name} draggable={false} /> : null
}

/** the nations in the order a mixed battlegroup shows them: the US first */
export function mixedOrder(countries: CountryRow[]): CountryRow[] {
  return [...countries].sort((a, b) => Number(b.Name === 'USA') - Number(a.Name === 'USA'))
}

/** a nation's flag; two halves of two for a mixed battlegroup, the US left */
export function Flag({ countries, className }: { countries: CountryRow[]; className?: string }) {
  countries = mixedOrder(countries)
  const img = (c: CountryRow | undefined) => (
    <img className={className} src={flagUrl(c?.FlagFileName ?? null) ?? ''} alt="" draggable={false} />
  )
  if (countries.length < 2) return img(countries[0])
  return (
    <span className="ba-flag-mixed">
      {img(countries[0])}
      {img(countries[1])}
    </span>
  )
}

export function Silhouette({ file, className = '' }: { file: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const url = thumbnailUrl(file)
  if (!url || failed === url) return <span className={`ba-silhouette ${className}`} />
  return <img className={`ba-silhouette ${className}`} src={url} alt="" draggable={false} onError={() => setFailed(url)} />
}

export function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path fill="currentColor" d="M4.5 17.5l1-4.2 9.3-9.3 3.2 3.2-9.3 9.3zM15.7 3.1l1.6-1.6a1.2 1.2 0 0 1 1.7 0l1.5 1.5a1.2 1.2 0 0 1 0 1.7l-1.6 1.6zM1.5 20.6h21v2h-21z" />
    </svg>
  )
}

export function StarIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <path
        fill={on ? '#ffd400' : 'none'}
        stroke={on ? '#ffd400' : 'currentColor'}
        strokeWidth="1.4"
        strokeLinejoin="miter"
        d="M12 2.6l2.8 6.6 7.1.6-5.4 4.7 1.6 7L12 17.8l-6.1 3.7 1.6-7-5.4-4.7 7.1-.6z"
      />
    </svg>
  )
}

/** arsenal's category names; `builder`: the army builder's rows ("战机"; its
 *  English ones are only "rec", "inf"…, so the arsenal's stay) */
export function categoryName(db: GameDb, cat: number, builder = false): string {
  if (useAppStore.getState().lang === 'eng') builder = false
  return db.locOr(builder ? DECK_CATEGORY_KEY[cat] : UnitCategoryLocKey[cat], UnitCategoryType[cat] ?? '')
}

/** Numbers that run from what they last were (at first 0) to `targets`. */
function useRunning(targets: number[], ms: number): number[] {
  const [shown, setShown] = useState(() => targets.map(() => 0))
  const now = useRef(shown)
  const key = targets.join()
  useEffect(() => {
    const to = key.split(',').map(Number)
    const from = now.current
    const start = performance.now()
    let frame = 0
    const step = (time: number) => {
      const t = Math.min(1, Math.max(0, (time - start) / ms))
      const eased = 1 - (1 - t) ** 3
      now.current = to.map((n, i) => Math.round((from[i] ?? 0) + (n - (from[i] ?? 0)) * eased))
      setShown(now.current)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [key, ms])
  return shown
}

/** how long the bars take to their new length */
const BAR_MS = 350

/** points per category as bars: what is there in white, what would come on
 *  top in green (the game's "battlegroup size"); they run to their length */
export function PointBars({ values, scale }: { values: { cat: number; base: number; add: number }[]; scale: number }) {
  const db = useAppStore((s) => s.db)!
  const count = values.length
  const running = useRunning([...values.map((v) => v.base), ...values.map((v) => v.add)], BAR_MS)
  const pct = (n: number) => `${Math.min(100, (n / scale) * 100)}%`
  return (
    <div className="ba-bars">
      {values.map((v, i) => {
        const [base, add] = [running[i] ?? 0, running[count + i] ?? 0]
        return (
          <div key={v.cat}>
            <div className="ba-bar-name">{categoryName(db, v.cat)}</div>
            <div className="ba-bar-line">
              <div className="ba-bar">
                <span className="ba-bar-base" style={{ width: pct(base) }} />
                <span className="ba-bar-add" style={{ width: pct(add) }} />
              </div>
              <span className="ba-bar-value">{base}</span>
              <span className="ba-bar-plus">{add ? `+${add}` : ''}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** a name no deck has yet: "New battlegroup", else "New battlegroup (1)"… */
export function freeName(base: string, decks: Deck[]): string {
  const taken = new Set(decks.map((d) => d.name))
  const stem = base.replace(/ \(\d+\)$/, '')
  if (!taken.has(base)) return base
  for (let i = 1; ; i++) if (!taken.has(`${stem} (${i})`)) return `${stem} (${i})`
}

/** put a deck's link on the clipboard (or show it, to copy by hand) */
export async function shareDeck(deck: Deck) {
  const { lang } = useAppStore.getState()
  const link = deckLink(deck)
  try {
    await navigator.clipboard.writeText(link)
    showToast(t(lang, 'deckLinkCopied'), 'ok')
  } catch {
    await promptDialog({ title: t(lang, 'deckLinkTitle'), value: link, confirm: t(lang, 'ok'), cancel: t(lang, 'cancel') })
  }
}
