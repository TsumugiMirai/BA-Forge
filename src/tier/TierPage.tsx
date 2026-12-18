import type { CSSProperties, DragEvent, KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { useAppStore } from '../state/store'
import type { GameDb } from '../data/db'
import type { VariantSelection } from '../data/resolve'
import { resolveCard } from '../data/resolve'
import { gameModSlots, prettyModName } from '../data/gameMods'
import type { UnitRow } from '../data/types'
import { unitVariant } from '../decks/deckModel'
import { UnitCard } from '../card/UnitCard'
import { CardView } from '../card/cardContext'
import { flagUrl, thumbnailUrl } from '../assets'
import { isAdmin } from '../auth/auth'
import { AuthGate } from '../auth/AuthForm'
import { CATEGORIES, categoryName } from '../armory/ArmoryPage'
import { filterBySearch } from '../armory/search'
import { ModificationsPanel } from '../ui/ModificationsPanel'
import { ScaledCard } from '../ui/ScaledCard'
import { confirmDialog, openDialog, promptDialog } from '../ui/dialogs'
import { showToast } from '../ui/ToastHost'
import type { UiStringKey } from '../ui/i18n'
import { t } from '../ui/i18n'
import type { Spot, TierBoard, TierEntry } from './tierStore'
import {
  addBoard,
  addEntry,
  boardSize,
  categoriesOf,
  exportTierBoardsJson,
  findEntry,
  flushTiers,
  importTierBoards,
  loadTiers,
  moveEntry,
  orderBoards,
  parseTierImport,
  PENDING,
  pickBoard,
  redo,
  removeBoard,
  removeEntry,
  renameBoard,
  resetTiers,
  setBoardCategory,
  setCategory,
  setEntryBoard,
  setEntryTier,
  shiftBoard,
  shownBoard,
  TIER_CATEGORIES,
  TIER_COLORS,
  TIER_NAMES,
  undo,
  updateEntry,
  useTiers,
} from './tierStore'
import './tier.css'

const lang = () => useAppStore.getState().lang
const say = (key: UiStringKey) => t(lang(), key)

function failed(e: unknown) {
  showToast(`${say('actionFailed')}: ${e instanceof Error ? e.message : String(e)}`, 'error')
}

/** a category's name in the language shown (the arsenal's names) */
function categoryLabel(db: GameDb, category: string): string {
  const c = TIER_CATEGORIES.find((c) => c.key === category)
  return c ? categoryName(db, c.type) : category || '—'
}

/** the shortlist's colour (the tiers have TIER_COLORS) */
const PENDING_COLOR = '#8b98a5'

/** a menu's open state; it closes on a click outside it or on Escape */
function useMenu(): [boolean, (open: boolean) => void, RefObject<HTMLDivElement | null>] {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  return [open, setOpen, ref]
}

// ── What a tile shows ────────────────────────────────────────────────────

interface TileInfo {
  name: string
  cost: number | null
  thumb: string | null
  /** the options chosen that are not their modification's default */
  config: string
  /** the options rename the unit (its name tells the configuration) */
  renamed: boolean
}

/** names of the options chosen that are not their modification's default */
function configLabel(db: GameDb, unitId: number, selection: VariantSelection): string {
  const names: string[] = []
  const mods = [...(db.unitModifications.get(unitId) ?? [])].sort((a, b) => a.Order - b.Order || a.Id - b.Id)
  for (const mod of mods) {
    const chosen = selection[mod.Id]
    if (chosen == null) continue
    const opts = [...(db.modificationOptions.get(mod.Id) ?? [])].sort((a, b) => a.Order - b.Order || a.Id - b.Id)
    const fallback = opts.find((o) => o.IsDefault) ?? opts[0]
    const opt = opts.find((o) => o.Id === chosen)
    if (opt && opt !== fallback) names.push(prettyModName(db.loc(opt.UIName) || opt.Name || `#${opt.Id}`))
  }
  return names.join(' · ')
}

const infoCache = new WeakMap<GameDb, Map<string, TileInfo>>()

function tileInfo(db: GameDb, unitId: number, selection: VariantSelection): TileInfo {
  let cache = infoCache.get(db)
  if (!cache) infoCache.set(db, (cache = new Map()))
  const key = `${unitId}:${JSON.stringify(selection)}`
  const kept = cache.get(key)
  if (kept) return kept
  const unit = db.units.get(unitId)
  let info: TileInfo
  if (!unit) {
    info = { name: `#${unitId}`, cost: null, thumb: null, config: '', renamed: false }
  } else {
    const v = unitVariant(db, unitId, selection)
    const base = unitVariant(db, unitId, {})
    info = {
      name: v.name || unit.HUDName || unit.Name || `#${unitId}`,
      cost: v.cost,
      thumb: thumbnailUrl(v.thumb),
      config: configLabel(db, unitId, selection),
      renamed: v.name !== base.name,
    }
  }
  cache.set(key, info)
  return info
}

function Thumb({ url }: { url: string | null }) {
  const [broken, setBroken] = useState<string | null>(null)
  if (!url || broken === url) return <span className="tier-tile-img" />
  return <img className="tier-tile-img" src={url} alt="" loading="lazy" draggable={false} onError={() => setBroken(url)} />
}

/** the 原版单位 page's tile (the game's arsenal tile): cost at the top
 *  right, silhouette, name; and the options that tell entries apart */
function UnitFace({ info, label }: { info: TileInfo; label?: string }) {
  return (
    <>
      {info.cost != null && <span className="tier-tile-cost">{info.cost}</span>}
      <Thumb url={info.thumb} />
      <span className="tier-tile-name">{info.name}</span>
      {label && <span className="tier-tile-config">{label}</span>}
    </>
  )
}

// ── Dragging ─────────────────────────────────────────────────────────────

/** what is being dragged (a drag's data cannot be read until the drop) */
type Drag = { kind: 'entry'; entryId: string } | { kind: 'unit'; unitId: number }

const useDrag = create<{ drag: Drag | null; target: Spot | null; overLibrary: boolean }>(() => ({
  drag: null,
  target: null,
  overLibrary: false,
}))

function startDrag(e: DragEvent, drag: Drag, name: string) {
  e.dataTransfer.effectAllowed = drag.kind === 'entry' ? 'move' : 'copy'
  e.dataTransfer.setData('text/plain', name)
  // after the browser has taken its picture of the tile
  setTimeout(() => useDrag.setState({ drag, target: null, overLibrary: false }), 0)
}

function endDrag() {
  useDrag.setState({ drag: null, target: null, overLibrary: false })
}

/** where in a tier the pointer is: before the first tile it is left of
 *  (tiles wrap onto more lines) */
function dropIndex(cells: HTMLElement, x: number, y: number): number {
  const tiles = cells.querySelectorAll<HTMLElement>(':scope > .tier-tile')
  for (let i = 0; i < tiles.length; i++) {
    const r = tiles[i]!.getBoundingClientRect()
    if (y < r.top) return i
    if (y <= r.bottom && x < r.left + r.width / 2) return i
  }
  return tiles.length
}

// ── Page ─────────────────────────────────────────────────────────────────

/**
 * The tier lists (夯拉榜, #tier): boards of units in five tiers, in the
 * arsenal's six categories. One board is shown at a time (picked next to the
 * categories), with the units set aside for it (待选区) below. Only
 * administrators may open them (the server lets no one else read them
 * either). Units are dragged in from the library on the right, between the
 * tiers and the shortlist, and back to the library to remove them; a click
 * opens a unit's card, configuration and note. Every change is saved.
 */
export function TierPage() {
  const lang = useAppStore((s) => s.lang)
  const authed = useAppStore((s) => s.authed)
  const account = useAppStore((s) => s.account)
  if (!authed) return <AuthGate reason="authGateTier" />
  if (!account) return null
  if (!isAdmin(account)) return <div className="tier-denied saved-hint">{t(lang, 'notAllowed')}</div>
  return <TierEditor owner={account.username} />
}

type DialogState = { mode: 'edit'; entryId: string } | { mode: 'add'; unitId: number }

function TierEditor({ owner }: { owner: string }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const status = useTiers((s) => s.status)
  const error = useTiers((s) => s.error)
  const loadedFor = useTiers((s) => s.owner)
  const boards = useTiers((s) => s.boards)
  const category = useTiers((s) => s.category)
  const picked = useTiers((s) => s.picked)
  const canUndo = useTiers((s) => s.past.length > 0)
  const canRedo = useTiers((s) => s.future.length > 0)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // the boards are loaded once (another account's are forgotten first)
  useEffect(() => {
    if (loadedFor === owner && status !== 'idle') return
    if (loadedFor != null && loadedFor !== owner) resetTiers()
    void loadTiers(owner)
  }, [owner, loadedFor, status])

  // Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z), except while typing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) undo()
      else if (k === 'y' || (k === 'z' && e.shiftKey)) redo()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const categories = useMemo(() => categoriesOf(boards), [boards])
  const active = categories.includes(category) ? category : TIER_CATEGORIES[0].key
  const board = shownBoard(boards, active, picked)

  if (boards.length === 0 && status !== 'ready')
    return (
      <div className="tier-loading">
        {status === 'error' ? (
          <>
            <span className="saved-error">
              {t(lang, 'tierLoadFailed')}: {error}
            </span>
            <button className="tier-text-button" onClick={() => void loadTiers(owner)}>
              {t(lang, 'tierRetry')}
            </button>
          </>
        ) : (
          t(lang, 'cloudLoading')
        )}
      </div>
    )

  const newBoard = async () => {
    const name = (await promptDialog({ title: say('tierNewBoard').replace(/^\+\s*/, ''), placeholder: say('tierBoardName'), confirm: say('ok'), cancel: say('cancel') }))?.trim()
    if (name) await addBoard(active, name).catch(failed)
  }

  const doExport = () => {
    const json = exportTierBoardsJson()
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ba-tier-boards-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    showToast(say('tierExportDone'), 'ok')
  }

  const onImportFile = async (file: File | undefined) => {
    if (!file) return
    let parsed: ReturnType<typeof parseTierImport>
    try {
      const text = await file.text()
      parsed = parseTierImport(JSON.parse(text))
    } catch (e) {
      showToast(`${say('tierImportBadFile')}: ${e instanceof Error ? e.message : String(e)}`, 'error')
      return
    }
    const hasExisting = boards.length > 0
    const body = (hasExisting ? say('tierImportBody') : say('tierImportBodyEmpty'))
      .replace('{boards}', String(parsed.boards.length))
      .replace('{entries}', String(parsed.entries))
    const r = await openDialog({
      title: say('tierImportTitle'),
      body,
      choices: hasExisting
        ? [
            { key: 'cancel', label: say('cancel') },
            { key: 'replace', label: say('tierImportReplace'), kind: 'danger' },
            { key: 'merge', label: say('tierImportMerge'), kind: 'primary' },
          ]
        : [
            { key: 'cancel', label: say('cancel') },
            { key: 'merge', label: say('tierImportConfirm'), kind: 'primary' },
          ],
    })
    if (r.key !== 'merge' && r.key !== 'replace') return
    setImporting(true)
    try {
      const res = await importTierBoards(parsed.boards, r.key)
      showToast(
        say('tierImportDone')
          .replace('{created}', String(res.created))
          .replace('{updated}', String(res.updated)),
        'ok',
      )
    } catch (e) {
      failed(e)
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="tier-page">
      <section className="tier-main">
        <div className="tier-bar">
          <div className="tier-cats" role="tablist">
            {categories.map((c) => (
              <button key={c} role="tab" aria-selected={c === active} className={c === active ? 'active' : ''} onClick={() => setCategory(c)}>
                {categoryLabel(db, c)}
              </button>
            ))}
          </div>
          <span className="tier-bar-sep" />
          <div className="tier-board-tools">
            <BoardPicker category={active} board={board} onNew={() => void newBoard()} />
            {board && <BoardMenu board={board} />}
          </div>
          <span className="tier-spacer" />
          <SaveState />
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              void onImportFile(f)
            }}
          />
          <button
            className="tier-bar-button"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
          >
            {t(lang, importing ? 'tierImporting' : 'tierImport')}
          </button>
          <button
            className="tier-bar-button"
            disabled={importing || boards.length === 0}
            onClick={doExport}
          >
            {t(lang, 'tierExport')}
          </button>
          <button className="tier-icon-button" title={t(lang, 'undo')} aria-label={t(lang, 'undo')} disabled={!canUndo || importing} onClick={undo}>
            ↶
          </button>
          <button className="tier-icon-button" title={t(lang, 'redo')} aria-label={t(lang, 'redo')} disabled={!canRedo || importing} onClick={redo}>
            ↷
          </button>
        </div>
        <div className="tier-boards">
          {board ? (
            <BoardView key={board.id} board={board} onOpen={(entryId) => setDialog({ mode: 'edit', entryId })} />
          ) : (
            <div className="tier-empty">{t(lang, 'tierEmpty')}</div>
          )}
        </div>
      </section>
      <Library category={active} onPick={(unitId) => setDialog({ mode: 'add', unitId })} />
      {dialog && <EntryDialog state={dialog} shown={board} onClose={() => setDialog(null)} />}
    </div>
  )
}

function SaveState() {
  const lang = useAppStore((s) => s.lang)
  const busy = useTiers((s) => s.saving || s.dirty.length > 0)
  const error = useTiers((s) => s.saveError)
  if (error)
    return (
      <span className="tier-save error" title={error}>
        {t(lang, 'tierSaveFailed')}
        <button className="tier-text-button" onClick={() => void flushTiers()}>
          {t(lang, 'tierRetry')}
        </button>
      </span>
    )
  return <span className="tier-save">{t(lang, busy ? 'tierSaving' : 'tierSaved')}</span>
}

// ── The board shown ──────────────────────────────────────────────────────

/** the boards of a category, to switch between, and a new one */
function BoardPicker({ category, board, onNew }: { category: string; board: TierBoard | null; onNew(): void }) {
  const lang = useAppStore((s) => s.lang)
  const boards = useTiers((s) => s.boards)
  const mine = useMemo(() => orderBoards(boards).filter((b) => b.category === category), [boards, category])
  const [open, setOpen, ref] = useMenu()

  if (!board)
    return (
      <button className="tier-picker" onClick={onNew}>
        {t(lang, 'tierNewBoard')}
      </button>
    )
  return (
    <div className="tier-menu" ref={ref}>
      <button
        className="tier-picker"
        title={t(lang, 'tierPickBoard')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="tier-picker-name">{board.name}</span>
        <span className="tier-picker-count">{boardSize(board)}</span>
        <span className="tier-picker-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div className="tier-menu-list tier-picker-list" role="menu">
          {mine.map((b) => (
            <button
              key={b.id}
              role="menuitemradio"
              aria-checked={b.id === board.id}
              className={b.id === board.id ? 'active' : ''}
              onClick={() => {
                setOpen(false)
                pickBoard(b.id)
              }}
            >
              <span>{b.name}</span>
              <span className="tier-menu-count">{boardSize(b)}</span>
            </button>
          ))}
          <hr />
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onNew()
            }}
          >
            {t(lang, 'tierNewBoard')}
          </button>
        </div>
      )}
    </div>
  )
}

/** rename, reorder, move to another category, delete */
function BoardMenu({ board }: { board: TierBoard }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const boards = useTiers((s) => s.boards)
  const [open, setOpen, ref] = useMenu()
  const mine = orderBoards(boards).filter((b) => b.category === board.category)
  const at = mine.findIndex((b) => b.id === board.id)

  const act = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }

  const rename = async () => {
    const name = (await promptDialog({ title: say('tierBoardName'), value: board.name, confirm: say('ok'), cancel: say('cancel') }))?.trim()
    if (name) renameBoard(board.id, name)
  }

  const move = async () => {
    const to = TIER_CATEGORIES.map((c) => c.key as string).filter((c) => c !== board.category)
    const r = await openDialog({
      title: say('tierChangeCategory').replace(/…$/, ''),
      body: say('tierMoveBoardBody').replace('{name}', board.name),
      // Enter presses the last button: cancel
      choices: [...to.map((c) => ({ key: c, label: categoryLabel(db, c) })), { key: 'cancel', label: say('cancel') }],
    })
    if (r.key && r.key !== 'cancel') setBoardCategory(board.id, r.key)
  }

  const remove = async () => {
    const count = board.tiers.reduce((n, list) => n + list.length, 0)
    const ok = await confirmDialog({
      title: say('tierDeleteBoard'),
      body: say('tierDeleteBoardBody').replace('{name}', board.name).replace('{count}', String(count)),
      confirm: say('delete'),
      cancel: say('cancel'),
      danger: true,
    })
    if (ok) await removeBoard(board.id).catch(failed)
  }

  return (
    <div className="tier-menu" ref={ref}>
      <button
        className="tier-icon-button"
        title={t(lang, 'tierBoardMenu')}
        aria-label={t(lang, 'tierBoardMenu')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        ⋯
      </button>
      {open && (
        <div className="tier-menu-list" role="menu">
          <button role="menuitem" onClick={act(() => void rename())}>
            {t(lang, 'deckRename')}
          </button>
          <button role="menuitem" disabled={at <= 0} onClick={act(() => shiftBoard(board.id, -1))}>
            {t(lang, 'moveUp')}
          </button>
          <button role="menuitem" disabled={at < 0 || at >= mine.length - 1} onClick={act(() => shiftBoard(board.id, 1))}>
            {t(lang, 'moveDown')}
          </button>
          <button role="menuitem" onClick={act(() => void move())}>
            {t(lang, 'tierChangeCategory')}
          </button>
          <button role="menuitem" className="danger" onClick={act(() => void remove())}>
            {t(lang, 'tierDeleteBoard')}
          </button>
        </div>
      )}
    </div>
  )
}

/** the five tiers, and the units set aside below them */
const BoardView = memo(function BoardView({ board, onOpen }: { board: TierBoard; onOpen(entryId: string): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  // a configuration is named on its tile when its name does not tell it
  // apart: the options keep the unit's name, or two entries share the name
  const sharedNames = useMemo(() => {
    const seen = new Map<string, number>()
    for (const list of board.tiers)
      for (const e of list) {
        const name = tileInfo(db, e.unitId, e.selection).name
        seen.set(name, (seen.get(name) ?? 0) + 1)
      }
    return new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name))
  }, [db, board.tiers])

  return (
    <>
      <section className="tier-board">
        {TIER_NAMES.map((name, tier) => (
          <TierRow key={name} board={board} tier={tier} label={name} color={TIER_COLORS[tier]} sharedNames={sharedNames} onOpen={onOpen} />
        ))}
      </section>
      <section className="tier-board tier-pending">
        <TierRow
          board={board}
          tier={PENDING}
          label={t(lang, 'tierPending')}
          color={PENDING_COLOR}
          hint={t(lang, 'tierPendingHint')}
          sharedNames={sharedNames}
          onOpen={onOpen}
        />
      </section>
    </>
  )
})

function TierRow({
  board,
  tier,
  label,
  color,
  hint,
  sharedNames,
  onOpen,
}: {
  board: TierBoard
  tier: number
  label: string
  color: string
  /** shown while the row is empty */
  hint?: string
  sharedNames: Set<string>
  onOpen(entryId: string): void
}) {
  const entries = board.tiers[tier]!
  const mark = useDrag((s) => (s.target && s.target.boardId === board.id && s.target.tier === tier ? s.target.index : -1))
  const cellsRef = useRef<HTMLDivElement>(null)

  const onDragOver = (e: DragEvent) => {
    const { drag, target } = useDrag.getState()
    if (!drag || !cellsRef.current) return
    e.preventDefault()
    e.dataTransfer.dropEffect = drag.kind === 'entry' ? 'move' : 'copy'
    const index = dropIndex(cellsRef.current, e.clientX, e.clientY)
    if (!target || target.boardId !== board.id || target.tier !== tier || target.index !== index)
      useDrag.setState({ target: { boardId: board.id, tier, index }, overLibrary: false })
  }
  const onDragLeave = (e: DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    const { target } = useDrag.getState()
    if (target && target.boardId === board.id && target.tier === tier) useDrag.setState({ target: null })
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    const { drag, target } = useDrag.getState()
    endDrag()
    if (!drag || !target) return
    if (drag.kind === 'entry') moveEntry(drag.entryId, target)
    else addEntry(target, drag.unitId)
  }

  return (
    <div className={`tier-row ${mark >= 0 ? 'over' : ''}`} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="tier-label" style={{ '--tier': color } as CSSProperties}>
        {label}
        {tier === PENDING && entries.length > 0 && <span className="tier-label-count">{entries.length}</span>}
      </div>
      <div className="tier-cells" ref={cellsRef}>
        {entries.map((e, i) => (
          <EntryTile
            key={e.id}
            entry={e}
            mark={mark === i ? 'before' : mark === entries.length && i === entries.length - 1 ? 'after' : null}
            sharedNames={sharedNames}
            onOpen={onOpen}
          />
        ))}
        {hint && entries.length === 0 && <span className="tier-cells-hint">{hint}</span>}
      </div>
    </div>
  )
}

const EntryTile = memo(function EntryTile({
  entry,
  mark,
  sharedNames,
  onOpen,
}: {
  entry: TierEntry
  mark: 'before' | 'after' | null
  sharedNames: Set<string>
  onOpen(entryId: string): void
}) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const dragging = useDrag((s) => s.drag?.kind === 'entry' && s.drag.entryId === entry.id)
  const info = tileInfo(db, entry.unitId, entry.selection)
  const label = info.config && (!info.renamed || sharedNames.has(info.name)) ? info.config : ''
  const tip = [info.cost != null ? `${info.name} · ${info.cost}` : info.name, info.config, entry.note].filter(Boolean).join('\n')

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen(entry.id)
    } else if (e.key === 'Delete') removeEntry(entry.id)
  }

  return (
    <div
      className={`tier-tile ${dragging ? 'dragging' : ''} ${mark ? `mark-${mark}` : ''}`}
      role="button"
      tabIndex={0}
      draggable
      title={tip}
      onDragStart={(e) => startDrag(e, { kind: 'entry', entryId: entry.id }, info.name)}
      onDragEnd={endDrag}
      onClick={() => onOpen(entry.id)}
      onKeyDown={onKeyDown}
    >
      <UnitFace info={info} label={label} />
      <button
        className="tier-tile-remove"
        title={t(lang, 'tierRemove')}
        aria-label={t(lang, 'tierRemove')}
        draggable={false}
        onClick={(e) => {
          e.stopPropagation()
          removeEntry(entry.id)
        }}
      >
        ×
      </button>
    </div>
  )
})

// ── The unit library ─────────────────────────────────────────────────────

const useLibrary = create<{ query: string; countryId: number | null; cat: number | null; unranked: boolean }>(() => ({
  query: '',
  countryId: null,
  cat: null,
  unranked: false,
}))

function Library({ category, onPick }: { category: string; onPick(unitId: number): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const boards = useTiers((s) => s.boards)
  const f = useLibrary()
  const draggingEntry = useDrag((s) => s.drag?.kind === 'entry')
  const over = useDrag((s) => s.overLibrary)

  // the board category picks the arsenal category to start from
  useEffect(() => {
    const c = TIER_CATEGORIES.find((c) => c.key === category)
    if (c) useLibrary.setState({ cat: c.type })
  }, [category])

  // on a board of the category, ranked or set aside
  const ranked = useMemo(() => {
    const ids = new Set<number>()
    for (const b of boards) if (b.category === category) for (const list of b.tiers) for (const e of list) ids.add(e.unitId)
    return ids
  }, [boards, category])

  const units = useMemo(() => {
    const shown = db
      .armoryUnits()
      .filter((u) => f.countryId == null || u.CountryId === f.countryId)
      .filter((u) => f.cat == null || u.CategoryType === f.cat)
      .filter((u) => !f.unranked || !ranked.has(u.Id))
    return filterBySearch(db, shown, f.query).sort(
      (x, y) =>
        CATEGORIES.indexOf(x.CategoryType) - CATEGORIES.indexOf(y.CategoryType) ||
        (x.HUDName ?? '').localeCompare(y.HUDName ?? '', 'en', { numeric: true }),
    )
  }, [db, f.countryId, f.cat, f.unranked, f.query, ranked])

  const onDragOver = (e: DragEvent) => {
    if (useDrag.getState().drag?.kind !== 'entry') return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (!useDrag.getState().overLibrary) useDrag.setState({ overLibrary: true, target: null })
  }
  const onDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) useDrag.setState({ overLibrary: false })
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    const { drag } = useDrag.getState()
    endDrag()
    if (drag?.kind === 'entry') removeEntry(drag.entryId)
  }

  return (
    <aside
      className={`tier-library ${draggingEntry ? 'drop-remove' : ''} ${over ? 'over' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="tier-lib-filters">
        <div className="armory-search">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              fill="currentColor"
              d="M6.5 1a5.5 5.5 0 0 1 4.38 8.83l3.65 3.64-1.06 1.06-3.64-3.65A5.5 5.5 0 1 1 6.5 1Zm0 1.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"
            />
          </svg>
          <input placeholder={t(lang, 'searchUnits')} value={f.query} onChange={(e) => useLibrary.setState({ query: e.target.value })} />
          {f.query && (
            <button className="armory-search-clear" title={t(lang, 'clear')} onClick={() => useLibrary.setState({ query: '' })}>
              ×
            </button>
          )}
          <span className="armory-count">{units.length}</span>
        </div>
        <div className="tier-lib-chips">
          <button className={f.countryId == null ? 'active' : ''} onClick={() => useLibrary.setState({ countryId: null })}>
            {t(lang, 'allNations')}
          </button>
          {db.armoryCountries().map((c) => {
            const name = db.locOr(`nation_${c.Name.toLowerCase()}`, c.UIName || c.Name)
            const flag = flagUrl(c.FlagFileName)
            return (
              <button key={c.Id} className={f.countryId === c.Id ? 'active' : ''} title={name} onClick={() => useLibrary.setState({ countryId: c.Id })}>
                {flag ? <img src={flag} alt={name} /> : name}
              </button>
            )
          })}
        </div>
        <div className="tier-lib-chips">
          <button className={f.cat == null ? 'active' : ''} onClick={() => useLibrary.setState({ cat: null })}>
            {t(lang, 'allNations')}
          </button>
          {CATEGORIES.map((c) => (
            <button key={c} className={f.cat === c ? 'active' : ''} onClick={() => useLibrary.setState({ cat: c })}>
              {categoryName(db, c)}
            </button>
          ))}
        </div>
        <label className="tier-lib-check">
          <input type="checkbox" checked={f.unranked} onChange={(e) => useLibrary.setState({ unranked: e.target.checked })} />
          {t(lang, 'tierOnlyUnranked')}
        </label>
      </div>
      <div className="tier-lib-grid">
        {units.length === 0 && <div className="armory-empty">{t(lang, 'noUnits')}</div>}
        {units.map((u) => (
          <LibraryTile key={u.Id} unit={u} onPick={onPick} />
        ))}
      </div>
      {draggingEntry && <div className="tier-lib-drop">{t(lang, 'tierDropToRemove')}</div>}
    </aside>
  )
}

const LibraryTile = memo(function LibraryTile({ unit, onPick }: { unit: UnitRow; onPick(unitId: number): void }) {
  const db = useAppStore((s) => s.db)!
  const info = tileInfo(db, unit.Id, {})
  return (
    <div
      className="tier-tile"
      role="button"
      tabIndex={0}
      draggable
      title={info.name}
      onDragStart={(e) => startDrag(e, { kind: 'unit', unitId: unit.Id }, info.name)}
      onDragEnd={endDrag}
      onClick={() => onPick(unit.Id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onPick(unit.Id)
        }
      }}
    >
      <UnitFace info={info} />
    </div>
  )
})

// ── A unit's configuration, tier and note ────────────────────────────────

function EntryDialog({ state, shown, onClose }: { state: DialogState; shown: TierBoard | null; onClose(): void }) {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const openDetails = useAppStore((s) => s.openDetails)
  const boards = useTiers((s) => s.boards)
  const found = state.mode === 'edit' ? findEntry(boards, state.entryId) : null
  const entry = found ? found.board.tiers[found.tier]![found.index]! : null

  // every board, by category (to add to, or to move the entry to)
  const groups = useMemo(() => {
    const by = new Map<string, TierBoard[]>()
    for (const b of orderBoards(boards)) by.set(b.category, [...(by.get(b.category) ?? []), b])
    return [...by]
  }, [boards])

  // adding: the options and the board to add to (the one shown)
  const [picked, setPicked] = useState<VariantSelection>({})
  const [boardId, setBoardId] = useState<number | null>(() => shown?.id ?? boards[0]?.id ?? null)
  const [note, setNote] = useState(entry?.note ?? '')
  const [compact, setCompact] = useState(true)

  const unitId = entry ? entry.unitId : state.mode === 'add' ? state.unitId : -1
  const selection = entry ? entry.selection : picked
  const info = tileInfo(db, unitId, selection)
  const card = useMemo(() => (db.units.has(unitId) ? resolveCard(db, unitId, selection) : null), [db, unitId, selection])
  const slots = useMemo(() => (db.units.has(unitId) ? gameModSlots(db, unitId, selection) : []), [db, unitId, selection])

  const saveNote = () => {
    if (entry && note.trim() !== (entry.note ?? '')) updateEntry(entry.id, { note: note.trim() })
  }
  const close = () => {
    saveNote()
    onClose()
  }

  // undone away, or removed elsewhere
  const gone = state.mode === 'edit' && !entry
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.dialog-overlay:not(.tier-dialog-overlay)')) return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (gone) return null

  const pickTier = (tier: number) => {
    if (entry) {
      setEntryTier(entry.id, tier)
      return
    }
    const board = boards.find((b) => b.id === boardId)
    if (!board) return
    addEntry({ boardId: board.id, tier, index: board.tiers[tier]!.length }, unitId, picked)
    showToast(`${t(lang, 'tierAdded')} ${board.name} · ${tier === PENDING ? t(lang, 'tierPending') : TIER_NAMES[tier]}`)
    onClose()
  }

  const boardSelect = (value: number | null, onChange: (id: number) => void) => (
    <select value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))}>
      {groups.map(([cat, list]) => (
        <optgroup key={cat} label={categoryLabel(db, cat)}>
          {list.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )

  return (
    <div className="crop-overlay dialog-overlay tier-dialog-overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="confirm-dialog tier-dialog" role="dialog" aria-modal="true" aria-label={info.name}>
        <div className="tier-dialog-layout">
          <div className="tier-dialog-card-col">
            {card ? (
              <>
                <div className="tier-dialog-card-bar card-viewer-bar">
                  <div className="seg">
                    <button className={compact ? 'active' : ''} onClick={() => setCompact(true)}>
                      {t(lang, 'compact')}
                    </button>
                    <button className={!compact ? 'active' : ''} onClick={() => setCompact(false)}>
                      {t(lang, 'expanded')}
                    </button>
                  </div>
                </div>
                {/* as wide as the column (narrower on a phone) */}
                <ScaledCard zoom="width" max={1} className="tier-dialog-card-frame">
                  <CardView value={{ readOnly: true, compact, colors: card.textColors ?? {} }}>
                    <UnitCard card={card} />
                  </CardView>
                </ScaledCard>
              </>
            ) : (
              <div className="tier-tile static">
                <UnitFace info={info} label={info.config} />
              </div>
            )}
          </div>
          <div className="tier-dialog-panel">
            <h3>{info.name}</h3>
            <label className="tier-dialog-field">
              <span>{t(lang, entry ? 'tierBoard' : 'tierAddTo')}</span>
              {entry && found
                ? boardSelect(found.board.id, (id) => setEntryBoard(entry.id, id))
                : boardSelect(boardId, setBoardId)}
            </label>
            <div className="tier-dialog-tiers">
              {[...TIER_NAMES, t(lang, 'tierPending')].map((name, tier) => (
                <button
                  key={tier}
                  className={found?.tier === tier ? 'active' : ''}
                  style={{ '--tier': tier === PENDING ? PENDING_COLOR : TIER_COLORS[tier] } as CSSProperties}
                  disabled={state.mode === 'add' && boardId == null}
                  onClick={() => pickTier(tier)}
                >
                  {name}
                </button>
              ))}
            </div>
            <ModificationsPanel
              className="tier-dialog-mods"
              slots={slots}
              onSelect={(slot, option) => {
                const next = { ...selection, [Number(slot)]: Number(option) }
                if (entry) updateEntry(entry.id, { selection: next })
                else setPicked(next)
              }}
            />
            {entry && (
              <textarea
                className="cloud-input tier-note"
                rows={8}
                value={note}
                placeholder={t(lang, 'tierNote')}
                onChange={(e) => setNote(e.target.value)}
                onBlur={saveNote}
              />
            )}
            <div className="confirm-actions">
              {db.units.has(unitId) && (
                <button
                  onClick={() => {
                    saveNote()
                    openDetails(unitId, selection, 'tier')
                  }}
                >
                  {t(lang, 'unitDetails')}
                </button>
              )}
              {entry && (
                <button
                  className="danger"
                  onClick={() => {
                    removeEntry(entry.id)
                    onClose()
                  }}
                >
                  {t(lang, 'tierRemove')}
                </button>
              )}
              <button className="primary" onClick={close}>
                {t(lang, 'close')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
