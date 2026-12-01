import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { assetSrc, thumbnailUrl } from '../assets'
import type { GameDb } from '../data/db'
import { UnitCategoryLocKey, UnitCategoryType } from '../data/enums'
import type { CloudCardMeta } from '../cloud/cloudCards'
import { cardCategory, costNumber } from '../cloud/cloudCards'
import { cloudEnabled } from '../cloud/config'
import type { SpecRow } from '../cloud/specs'
import { specsByCard } from '../cloud/specs'
import type { Owned, Space } from '../cloud/spaces'
import { canManage, inSpace } from '../cloud/spaces'
import { parseSavedCardFile } from '../state/savedCards'
import type { SavedCard } from '../state/savedCards'
import { exportSavedCardJson } from '../export/exportJson'
import { AuthGate } from '../auth/AuthForm'
import { SpecBadge, SpecChips } from '../ui/SpecChips'
import { SpaceSwitch } from '../ui/SpaceSwitch'
import { CardPreview } from '../ui/CardPreview'
import { alertDialog, confirmDialog } from '../ui/dialogs'
import { t } from '../ui/i18n'
import './library.css'

type Tab = 'online' | 'local'
/** 'all', a specialization id, or the cards in none */
type SpecFilter = 'all' | 'none' | number
/** the game's arsenal order (category, then name), or newest first */
type Sort = 'game' | 'updated'

const TAB_KEY = 'ba-recard.libraryTab'

function initialTab(): Tab {
  try {
    if (localStorage.getItem(TAB_KEY) === 'local') return 'local'
  } catch {
    // fall through
  }
  return 'online'
}

/** the game unit a card is built on: its name, category and arsenal picture */
function unitInfo(db: GameDb, unitId: number | null) {
  const unit = unitId != null ? db.units.get(unitId) : undefined
  return {
    unitName: unit?.HUDName ?? unit?.Name ?? '',
    category: unit?.CategoryType ?? OTHER,
    thumb: thumbnailUrl(unit?.ThumbnailFileName ?? null),
    cost: unit?.Cost ?? null,
  }
}

/** arsenal categories in the game's order: recon first, aircraft last */
const CATEGORY_ORDER = [0, 1, 2, 3, 4, 5, 6]
/** cards whose game unit is unknown go last */
const OTHER = 99

/** a specialization a card can be put into: one of the same space */
export function sameSpace(spec: Owned, card: Owned): boolean {
  const team = card.team_id ?? null
  return (spec.team_id ?? null) === team && (team != null || spec.created_by === card.created_by)
}

interface Group<T> {
  /** category id, or null for one ungrouped list */
  category: number | null
  items: T[]
}

/** Lay cards out like the game's arsenal (by category, then by name, with a
 *  heading per category), or newest first in one list. */
function arrange<T>(
  db: GameDb,
  items: T[],
  sort: Sort,
  key: (item: T) => { unitId: number | null; name: string; time: number; category?: number | null },
): Group<T>[] {
  if (sort === 'updated') return [{ category: null, items: [...items].sort((a, b) => key(b).time - key(a).time) }]
  const groups = new Map<number, T[]>()
  for (const item of items) {
    const k0 = key(item)
    const cat = k0.category ?? unitInfo(db, k0.unitId).category
    const k = CATEGORY_ORDER.includes(cat) ? cat : OTHER
    const list = groups.get(k)
    if (list) list.push(item)
    else groups.set(k, [item])
  }
  return [...CATEGORY_ORDER, OTHER]
    .filter((cat) => groups.has(cat))
    .map((cat) => ({
      category: cat,
      items: groups.get(cat)!.sort((a, b) => key(a).name.localeCompare(key(b).name, 'zh-Hans-CN', { numeric: true })),
    }))
}

function GroupHeading({ db, category, count }: { db: GameDb; category: number | null; count: number }) {
  const lang = useAppStore((s) => s.lang)
  if (category == null) return null
  const name =
    category === OTHER ? t(lang, 'categoryOther') : db.locOr(UnitCategoryLocKey[category], UnitCategoryType[category] ?? '')
  return (
    <div className="library-group">
      {name} <span>{count}</span>
    </div>
  )
}

/**
 * The card library page (#library): the online library (needs a login) of
 * the chosen space (the account's own cards, a team's), filtered by
 * specialization, and cards an older version saved in this browser. A card
 * opens in a preview; Edit takes it to the card maker.
 */
export function LibraryPage() {
  const lang = useAppStore((s) => s.lang)
  const authed = useAppStore((s) => s.authed)
  const cloudCards = useAppStore((s) => s.cloudCards)
  const savedCards = useAppStore((s) => s.savedCards)
  const [tab, setTabState] = useState<Tab>(() => initialTab())
  const setTab = (next: Tab) => {
    setTabState(next)
    try {
      localStorage.setItem(TAB_KEY, next)
    } catch {
      // not remembered
    }
  }
  // cards are kept online now; cards an older version saved in this browser
  // stay reachable (to upload or export) until they are all gone
  const hasLocal = savedCards.length > 0
  const shownTab = hasLocal && (tab === 'local' || !cloudEnabled()) ? 'local' : 'online'

  return (
    <div className="library-page">
      {hasLocal && (
        <div className="library-head">
          <div className="library-tabs" role="tablist">
            <button
              role="tab"
              aria-selected={shownTab === 'online'}
              className={shownTab === 'online' ? 'active' : ''}
              onClick={() => setTab('online')}
            >
              {t(lang, 'cloudTitle')}
              {authed && <span className="library-tab-count">{cloudCards.length}</span>}
            </button>
            <button
              role="tab"
              aria-selected={shownTab === 'local'}
              className={shownTab === 'local' ? 'active' : ''}
              onClick={() => setTab('local')}
            >
              {t(lang, 'libraryLocal')}
              <span className="library-tab-count">{savedCards.length}</span>
            </button>
          </div>
        </div>
      )}
      {shownTab === 'online' ? (
        authed ? (
          <OnlineLibrary />
        ) : (
          <AuthGate reason="authGateLibrary" />
        )
      ) : (
        <LocalLibrary />
      )}
    </div>
  )
}

function Notice() {
  const lang = useAppStore((s) => s.lang)
  const notice = useAppStore((s) => s.cloudNotice)
  if (!notice) return null
  return (
    <div className={`library-notice ${notice.kind === 'error' ? 'saved-error' : 'cloud-ok'}`}>
      {t(lang, notice.key)}
      {notice.detail ? `: ${notice.detail}` : ''}
    </div>
  )
}

function OnlineLibrary() {
  const lang = useAppStore((s) => s.lang)
  const db = useAppStore((s) => s.db)
  const account = useAppStore((s) => s.account)
  const teams = useAppStore((s) => s.teams)
  const space = useAppStore((s) => s.space)
  const cloudCards = useAppStore((s) => s.cloudCards)
  const cloudListing = useAppStore((s) => s.cloudListing)
  const cloudBusy = useAppStore((s) => s.cloudBusy)
  const cloudLinked = useAppStore((s) => s.cloudLinked)
  const specs = useAppStore((s) => s.specs)
  const specsNotice = useAppStore((s) => s.specsNotice)
  const refreshCloud = useAppStore((s) => s.refreshCloud)
  const refreshSpecs = useAppStore((s) => s.refreshSpecs)
  const refreshTeams = useAppStore((s) => s.refreshTeams)
  const removeCloudCard = useAppStore((s) => s.removeCloudCard)
  const uploadCardFile = useAppStore((s) => s.uploadCardFile)
  const exportCloudCard = useAppStore((s) => s.exportCloudCard)
  const [query, setQuery] = useState('')
  const [specFilter, setSpecFilter] = useState<SpecFilter>('all')
  const [mine, setMine] = useState(false)
  const [sort, setSort] = useState<Sort>('game')
  const [viewing, setViewing] = useState<CloudCardMeta | null>(null)
  const importInput = useRef<HTMLInputElement>(null)
  const me = account?.username ?? null

  useEffect(() => {
    void refreshTeams()
    void refreshCloud()
    void refreshSpecs()
  }, [refreshTeams, refreshCloud, refreshSpecs])
  // a specialization of another space is no filter here
  useEffect(() => setSpecFilter('all'), [space])

  const bySpec = useMemo(() => specsByCard(specs), [specs])
  const specsOf = (c: CloudCardMeta) => bySpec.get(c.id.toLowerCase()) ?? []
  const spaceSpecs = useMemo(() => (specs ?? []).filter((s) => inSpace(s, space, me, teams)), [specs, space, me, teams])

  const spaceCounts = useMemo(() => {
    const m = new Map<Space, number>([['all', cloudCards.length]])
    const mineCount = cloudCards.filter((c) => inSpace(c, 'mine', me, teams)).length
    m.set('mine', mineCount)
    for (const team of teams) m.set(team.id, cloudCards.filter((c) => c.team_id === team.id).length)
    return m
  }, [cloudCards, me, teams])

  // the space, search and "mine" narrow the pool; the spec chips show counts within it
  const pool = useMemo(() => {
    if (!db) return []
    const q = query.trim().toLowerCase()
    return cloudCards.filter((c) => {
      if (!inSpace(c, space, me, teams)) return false
      if (mine && c.created_by !== me) return false
      if (!q) return true
      const { unitName } = unitInfo(db, c.unit_id)
      return `${c.name}\n${c.author}\n${c.editor}\n${unitName}`.toLowerCase().includes(q)
    })
  }, [db, cloudCards, query, mine, me, space, teams])

  const counts = useMemo(() => {
    const m = new Map<SpecFilter, number>([['all', pool.length], ['none', 0]])
    for (const c of pool) {
      const ids = bySpec.get(c.id.toLowerCase()) ?? []
      if (ids.length === 0) m.set('none', (m.get('none') ?? 0) + 1)
      for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1)
    }
    return m
  }, [pool, bySpec])

  const shown = useMemo(
    () =>
      pool.filter((c) => {
        if (specFilter === 'all') return true
        const ids = bySpec.get(c.id.toLowerCase()) ?? []
        return specFilter === 'none' ? ids.length === 0 : ids.includes(specFilter)
      }),
    [pool, specFilter, bySpec],
  )
  const groups = useMemo(
    () =>
      db
        ? arrange(db, shown, sort, (c) => ({
            unitId: c.unit_id,
            name: c.name,
            time: Date.parse(c.updated_at),
            category: cardCategory(c, c.unit_id != null ? db.units.get(c.unit_id)?.CategoryType : undefined),
          }))
        : [],
    [db, shown, sort],
  )
  const ordered = useMemo(() => groups.flatMap((g) => g.items), [groups])
  const viewIdx = viewing ? ordered.findIndex((c) => c.id === viewing.id) : -1

  if (!db) return null

  const remove = async (c: CloudCardMeta) => {
    const ok = await confirmDialog({
      title: t(lang, 'cloudDeleteTitle'),
      body: <p>{c.name}</p>,
      confirm: t(lang, 'delete'),
      cancel: t(lang, 'cancel'),
      danger: true,
    })
    if (ok) {
      setViewing(null)
      void removeCloudCard(c.id)
    }
  }

  return (
    <div className="library-body">
      <SpaceSwitch counts={spaceCounts} />
      <div className="library-toolbar">
        <input
          className="picker-search library-search"
          placeholder={t(lang, 'libraryFilter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {space !== 'mine' && (
          <label className="library-check">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
            {t(lang, 'filterMine')}
          </label>
        )}
        <SortSelect sort={sort} onChange={setSort} />
        <span className="library-spacer" />
        <span className="library-count">
          {shown.length} {t(lang, 'cardsUnit')}
        </span>
        <button className="library-button" disabled={cloudBusy} onClick={() => importInput.current?.click()}>
          {t(lang, 'importJson')}
        </button>
        <input
          ref={importInput}
          type="file"
          accept="application/json,.json"
          multiple
          hidden
          onChange={async (e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            const bad: string[] = []
            for (const f of files) {
              const entry = parseSavedCardFile(await f.text())
              if (entry) await uploadCardFile(entry)
              else bad.push(f.name)
            }
            if (bad.length > 0)
              await alertDialog({ title: t(lang, 'importFailed'), body: <p>{bad.join('、')}</p>, ok: t(lang, 'ok') })
          }}
        />
        <button
          className="library-button"
          disabled={cloudListing}
          onClick={() => {
            void refreshTeams()
            void refreshCloud()
            void refreshSpecs()
          }}
        >
          {cloudListing ? t(lang, 'cloudLoading') : t(lang, 'refresh')}
        </button>
      </div>

      {spaceSpecs.length > 0 && (
        <div className="library-specs" role="group" aria-label={t(lang, 'cardSpecsTitle')}>
          <SpecFilterChip active={specFilter === 'all'} count={counts.get('all') ?? 0} onClick={() => setSpecFilter('all')}>
            {t(lang, 'filterAll')}
          </SpecFilterChip>
          {spaceSpecs.map((s) => (
            <SpecFilterChip
              key={s.id}
              active={specFilter === s.id}
              count={counts.get(s.id) ?? 0}
              title={s.description || s.name}
              onClick={() => setSpecFilter(s.id)}
            >
              <SpecBadge spec={s} />
              {s.name || `#${s.id}`}
            </SpecFilterChip>
          ))}
          <SpecFilterChip active={specFilter === 'none'} count={counts.get('none') ?? 0} onClick={() => setSpecFilter('none')}>
            {t(lang, 'filterUnassigned')}
          </SpecFilterChip>
        </div>
      )}
      {specsNotice && (
        <div className="saved-error">
          {t(lang, specsNotice.key)}
          {specsNotice.detail ? `: ${specsNotice.detail}` : ''}
        </div>
      )}
      <Notice />

      {cloudListing && cloudCards.length === 0 && <div className="saved-hint">{t(lang, 'cloudLoading')}</div>}
      {!cloudListing && pool.length === 0 && !query && !mine && (
        <div className="saved-hint">{t(lang, space === 'mine' ? 'cloudEmptyMine' : 'cloudEmpty')}</div>
      )}
      {shown.length === 0 && (query || mine || specFilter !== 'all') && (
        <div className="saved-hint">{t(lang, 'libraryNoMatch')}</div>
      )}

      {groups.map((g) => (
        <div key={g.category ?? 'all'} className="library-section">
          <GroupHeading db={db} category={g.category} count={g.items.length} />
          <div className="library-grid">
            {g.items.map((c) => (
              <OnlineTile
                key={c.id}
                card={c}
                db={db}
                specs={specs}
                specIds={specsOf(c)}
                linked={cloudLinked?.id === c.id}
                busy={cloudBusy}
                canDelete={canManage(c, account, teams)}
                onOpen={() => setViewing(c)}
                onExport={() => void exportCloudCard(c.id)}
                onDelete={() => void remove(c)}
              />
            ))}
          </div>
        </div>
      ))}

      {viewing && (
        <CardPreview
          unitRef={{ source: 'card', id: viewing.id }}
          returnTo="library"
          onClose={() => setViewing(null)}
          position={viewIdx >= 0 ? { index: viewIdx, total: ordered.length } : undefined}
          onPrev={viewIdx > 0 ? () => setViewing(ordered[viewIdx - 1]!) : undefined}
          onNext={viewIdx >= 0 && viewIdx < ordered.length - 1 ? () => setViewing(ordered[viewIdx + 1]!) : undefined}
          actions={
            <>
              <button onClick={() => void exportCloudCard(viewing.id)}>{t(lang, 'exportJson')}</button>
              {canManage(viewing, account, teams) && (
                <button className="danger" onClick={() => void remove(viewing)}>
                  {t(lang, 'delete')}
                </button>
              )}
            </>
          }
        />
      )}
    </div>
  )
}

function SortSelect({ sort, onChange }: { sort: Sort; onChange(next: Sort): void }) {
  const lang = useAppStore((s) => s.lang)
  return (
    <select className="library-sort" aria-label={t(lang, 'sortLabel')} value={sort} onChange={(e) => onChange(e.target.value as Sort)}>
      <option value="game">{t(lang, 'sortGame')}</option>
      <option value="updated">{t(lang, 'sortUpdated')}</option>
    </select>
  )
}

function SpecFilterChip(props: {
  active: boolean
  count: number
  title?: string
  onClick(): void
  children: ReactNode
}) {
  return (
    <button
      className={`library-spec-filter ${props.active ? 'active' : ''} ${props.count === 0 ? 'empty' : ''}`}
      aria-pressed={props.active}
      title={props.title}
      onClick={props.onClick}
    >
      {props.children}
      <span className="library-spec-count">{props.count}</span>
    </button>
  )
}

function OnlineTile(props: {
  card: CloudCardMeta
  db: GameDb
  specs: SpecRow[] | null
  specIds: number[]
  linked: boolean
  busy: boolean
  canDelete: boolean
  onOpen(): void
  onExport(): void
  onDelete(): void
}) {
  const { card: c, db, specs, specIds } = props
  const lang = useAppStore((s) => s.lang)
  const specBusy = useAppStore((s) => s.specBusy)
  const setCardSpecs = useAppStore((s) => s.setCardSpecs)
  const [picking, setPicking] = useState(false)
  const pickRef = useRef<HTMLDivElement>(null)
  const info = unitInfo(db, c.unit_id)
  const thumb = assetSrc(c.icon) || info.thumb
  const cost = costNumber(c.cost) ?? info.cost
  const mySpecs = (specs ?? []).filter((s) => specIds.includes(s.id))
  // the specializations it can go into: those of its own space
  const choices = (specs ?? []).filter((s) => sameSpace(s, c))

  useEffect(() => {
    if (!picking) return
    const close = (e: MouseEvent) => {
      if (!pickRef.current?.contains(e.target as Node)) setPicking(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [picking])

  return (
    <div className={`library-tile ${props.linked ? 'linked' : ''}`}>
      <button className="library-tile-main" title={t(lang, 'openCard')} onClick={props.onOpen}>
        <span className="library-thumb">
          {thumb ? <img src={thumb} alt="" loading="lazy" /> : <span className="library-thumb-empty" />}
          {cost != null && <span className="library-cost">{cost}</span>}
        </span>
        <span className="library-tile-name">{c.name}</span>
      </button>
      {mySpecs.length > 0 && (
        <div className="library-tile-specs">
          {mySpecs.map((s) => (
            <span key={s.id} className="library-spec-tag" title={s.name}>
              <SpecBadge spec={s} size={14} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <div className="library-tile-foot">
        <span className="library-tile-meta" title={c.editor && c.editor !== c.author ? `${t(lang, 'lastSavedBy')} ${c.editor}` : undefined}>
          {c.author || '—'} · {new Date(c.updated_at).toLocaleDateString()}
        </span>
        <div className="library-tile-actions" ref={pickRef}>
          {choices.length > 0 && (
            <button className="library-icon-button" title={t(lang, 'assignSpecs')} onClick={() => setPicking(!picking)}>
              {t(lang, 'assignSpecs')}
            </button>
          )}
          <button className="library-icon-button" title={t(lang, 'exportJson')} aria-label={t(lang, 'exportJson')} onClick={props.onExport}>
            ⤓
          </button>
          {props.canDelete && (
            <button
              className="library-icon-button danger"
              title={t(lang, 'delete')}
              aria-label={t(lang, 'delete')}
              disabled={props.busy}
              onClick={props.onDelete}
            >
              ×
            </button>
          )}
          {picking && (
            <div className="library-spec-pop">
              <SpecChips
                specs={choices}
                selected={specIds}
                disabled={specBusy}
                onToggle={(id) =>
                  void setCardSpecs(c.id, specIds.includes(id) ? specIds.filter((x) => x !== id) : [...specIds, id])
                }
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function LocalLibrary() {
  const lang = useAppStore((s) => s.lang)
  const db = useAppStore((s) => s.db)
  const authed = useAppStore((s) => s.authed)
  const savedCards = useAppStore((s) => s.savedCards)
  const cloudBusy = useAppStore((s) => s.cloudBusy)
  const loadSavedCard = useAppStore((s) => s.loadSavedCard)
  const deleteSavedCard = useAppStore((s) => s.deleteSavedCard)
  const uploadSavedCard = useAppStore((s) => s.uploadSavedCard)
  const guardEdits = useAppStore((s) => s.guardEdits)
  const setView = useAppStore((s) => s.setView)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('game')

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q || !db) return savedCards
    return savedCards.filter((s) => `${s.name}\n${unitInfo(db, s.card.unitId).unitName}`.toLowerCase().includes(q))
  }, [savedCards, query, db])
  const groups = useMemo(
    () => (db ? arrange(db, shown, sort, (s) => ({ unitId: s.card.unitId, name: s.name, time: s.savedAt })) : []),
    [db, shown, sort],
  )
  const waiting = savedCards.filter((s) => !s.uploadedId)

  if (!db) return null

  const open = (s: SavedCard) =>
    guardEdits(() => {
      loadSavedCard(s.id)
      setView('card')
    })
  const upload = async (s: SavedCard) => {
    if (
      s.uploadedId &&
      !(await confirmDialog({
        title: t(lang, 'uploadAgainTitle'),
        body: <p>{s.name}</p>,
        confirm: t(lang, 'uploadAgain'),
        cancel: t(lang, 'cancel'),
      }))
    )
      return
    await uploadSavedCard(s.id)
  }
  const remove = async (s: SavedCard) => {
    if (
      await confirmDialog({
        title: t(lang, 'deleteConfirm'),
        body: <p>{s.name}</p>,
        confirm: t(lang, 'delete'),
        cancel: t(lang, 'cancel'),
        danger: true,
      })
    )
      deleteSavedCard(s.id)
  }

  return (
    <div className="library-body">
      <div className="library-toolbar">
        <input
          className="picker-search library-search"
          placeholder={t(lang, 'search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <SortSelect sort={sort} onChange={setSort} />
        <span className="library-spacer" />
        <span className="library-count">
          {shown.length} {t(lang, 'cardsUnit')}
        </span>
        {authed && (
          <button
            className="library-button"
            disabled={cloudBusy || waiting.length === 0}
            onClick={async () => {
              // only the ones not uploaded yet, one after another
              for (const c of waiting) await uploadSavedCard(c.id)
            }}
          >
            {t(lang, 'uploadAll')}
          </button>
        )}
      </div>
      <Notice />
      {savedCards.length === 0 && <div className="saved-hint">{t(lang, 'savedEmpty')}</div>}
      {groups.map((g) => (
        <div key={g.category ?? 'all'} className="library-section">
          <GroupHeading db={db} category={g.category} count={g.items.length} />
          <div className="library-grid">
            {g.items.map((s) => {
              const { thumb } = unitInfo(db, s.card.unitId)
              return (
                <div key={s.id} className="library-tile">
                  <button className="library-tile-main" title={t(lang, 'openCard')} onClick={() => open(s)}>
                    <span className="library-thumb">
                      {thumb ? <img src={thumb} alt="" loading="lazy" /> : <span className="library-thumb-empty" />}
                    </span>
                    <span className="library-tile-name">{s.name}</span>
                  </button>
                  <div className="library-tile-foot">
                    <span className="library-tile-meta">
                      {new Date(s.savedAt).toLocaleDateString()}
                      {s.uploadedId && <span className="library-uploaded"> · {t(lang, 'uploaded')}</span>}
                    </span>
                    <div className="library-tile-actions">
                      {authed && (
                        <button
                          className="library-icon-button"
                          title={t(lang, 'uploadToCloud')}
                          aria-label={t(lang, 'uploadToCloud')}
                          disabled={cloudBusy}
                          onClick={() => void upload(s)}
                        >
                          ⤒
                        </button>
                      )}
                      <button
                        className="library-icon-button"
                        title={t(lang, 'exportJson')}
                        aria-label={t(lang, 'exportJson')}
                        onClick={() => exportSavedCardJson(s)}
                      >
                        ⤓
                      </button>
                      <button
                        className="library-icon-button danger"
                        title={t(lang, 'delete')}
                        aria-label={t(lang, 'delete')}
                        onClick={() => void remove(s)}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
