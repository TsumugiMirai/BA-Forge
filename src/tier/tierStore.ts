// The tier lists (夯拉榜, #tier) as edited on the page: the boards loaded
// from the server, the version each was saved at, undo/redo, saving, and
// which board each category shows. Every change is saved half a second
// later; the boards it touched go in one request, so an entry moved from one
// board to another is saved on both or on neither.

import { create } from 'zustand'
import type { VariantSelection } from '../data/resolve'
import type { TierBoardInput, TierBoardRow, TierEntry } from '../cloud/tiers'
import {
  createTierBoard,
  createTierBoards,
  deleteTierBoard,
  deleteTierBoards,
  listTierBoards,
  saveTierBoards,
} from '../cloud/tiers'
import { CloudConflictError } from '../cloud/rest'
import { useAppStore } from '../state/store'
import { showToast } from '../ui/ToastHost'
import { t } from '../ui/i18n'

export type { TierEntry }

/** the tiers, top first */
export const TIER_NAMES = ['夯', '顶级', '人上人', 'NPC', '拉'] as const
export const TIER_COLORS = ['#ff5c57', '#ff9a3c', '#f2cf3a', '#93a4b5', '#5f86d6'] as const
/** the list after the tiers: units set aside for the board (待选区) */
export const PENDING = TIER_NAMES.length

/** the categories, as the arsenal's (原版单位) and in its order: a board's
 *  category is one of these names, `type` is the arsenal category whose
 *  units the library starts with */
export const TIER_CATEGORIES = [
  { key: '侦察', type: 0 },
  { key: '步兵', type: 1 },
  { key: '载具', type: 2 },
  { key: '支援', type: 3 },
  { key: '直升机', type: 5 },
  { key: '飞机', type: 6 },
] as const

/** names the categories had before (the first draft's 战车) */
const CATEGORY_ALIASES: Record<string, string> = { 战车: '载具', 战机: '飞机' }

export function canonicalCategory(category: string): string {
  const c = category.trim()
  return CATEGORY_ALIASES[c] ?? c
}

export interface TierBoard {
  id: number
  category: string
  name: string
  sort: number
  /** the TIER_NAMES.length tiers, then the units set aside (index PENDING) */
  tiers: TierEntry[][]
}

/** a place in a tier (or PENDING): before the entry now at `index` */
export interface Spot {
  boardId: number
  tier: number
  index: number
}

const HISTORY = 200
const SAVE_DELAY = 500

interface TierState {
  /** the account the boards were loaded for */
  owner: string | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  boards: TierBoard[]
  /** each board's version on the server */
  versions: Record<number, number>
  /** boards changed here and not saved yet */
  dirty: number[]
  saving: boolean
  saveError: string | null
  past: TierBoard[][]
  future: TierBoard[][]
  /** the category shown */
  category: string
  /** the board each category shows (category → board id) */
  picked: Record<string, number>
}

// the category and boards shown are remembered in this browser
const VIEW_KEY = 'ba-forge.tier'

function readView(): Pick<TierState, 'category' | 'picked'> {
  const fallback = { category: TIER_CATEGORIES[0].key as string, picked: {} }
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null') as Partial<TierState> | null
    if (!v || typeof v !== 'object') return fallback
    const picked: Record<string, number> = {}
    if (v.picked && typeof v.picked === 'object')
      for (const [c, id] of Object.entries(v.picked)) if (Number.isInteger(id)) picked[c] = id
    return { category: typeof v.category === 'string' && v.category ? v.category : fallback.category, picked }
  } catch {
    return fallback
  }
}

function initialState(): TierState {
  return {
    owner: null,
    status: 'idle',
    error: null,
    boards: [],
    versions: {},
    dirty: [],
    saving: false,
    saveError: null,
    past: [],
    future: [],
    ...readView(),
  }
}

export const useTiers = create<TierState>(() => initialState())
const get = useTiers.getState
const set = useTiers.setState

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function newId(): string {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 10)
  return Math.random().toString(36).slice(2, 12)
}

function cleanEntry(raw: unknown): TierEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Partial<TierEntry>
  const unitId = Number(e.unitId)
  if (!Number.isInteger(unitId)) return null
  const selection: VariantSelection = {}
  if (e.selection && typeof e.selection === 'object')
    for (const [mod, opt] of Object.entries(e.selection)) if (Number.isInteger(Number(opt))) selection[Number(mod)] = Number(opt)
  const entry: TierEntry = { id: typeof e.id === 'string' && e.id ? e.id : newId(), unitId, selection }
  if (typeof e.note === 'string' && e.note) entry.note = e.note
  return entry
}

/** the tiers and the units set aside, as kept here (see TierBoard) */
function readLists(tiersRaw: unknown, pendingRaw: unknown): { lists: TierEntry[][]; count: number } {
  const lists: TierEntry[][] = [...TIER_NAMES.map(() => []), []]
  let count = 0
  const put = (into: TierEntry[], list: unknown) => {
    if (!Array.isArray(list)) return
    for (const e of list) {
      const entry = cleanEntry(e)
      if (entry) {
        into.push(entry)
        count += 1
      }
    }
  }
  // rows past the last tier (none are made here) go into the last
  if (Array.isArray(tiersRaw)) tiersRaw.forEach((list, i) => put(lists[Math.min(i, PENDING - 1)]!, list))
  put(lists[PENDING]!, pendingRaw)
  return { lists, count }
}

function fromRow(r: TierBoardRow): TierBoard {
  const { lists } = readLists(r.tiers, r.pending)
  return { id: r.id, category: canonicalCategory(r.category ?? ''), name: r.name ?? '', sort: r.sort ?? 0, tiers: lists }
}

/** a board as the server keeps it */
function toInput(b: TierBoard, sort = b.sort): TierBoardInput {
  return { category: b.category, name: b.name, sort, tiers: b.tiers.slice(0, PENDING), pending: b.tiers[PENDING] ?? [] }
}

/** place of a category: the arsenal's order, others after */
function categoryRank(category: string): number {
  const i = TIER_CATEGORIES.findIndex((c) => c.key === category)
  return i >= 0 ? i : TIER_CATEGORIES.length
}

/** boards in the order shown: by category, then by place */
export function orderBoards(boards: TierBoard[]): TierBoard[] {
  return [...boards].sort(
    (a, b) =>
      categoryRank(a.category) - categoryRank(b.category) ||
      a.category.localeCompare(b.category) ||
      a.sort - b.sort ||
      a.id - b.id,
  )
}

/** the arsenal's categories, then any other a board has (from an import) */
export function categoriesOf(boards: TierBoard[]): string[] {
  const fixed: string[] = TIER_CATEGORIES.map((c) => c.key)
  const other = orderBoards(boards)
    .map((b) => b.category)
    .filter((c) => !fixed.includes(c))
  return [...new Set([...fixed, ...other])]
}

/** the board a category shows: the one picked there, else its first */
export function shownBoard(boards: TierBoard[], category: string, picked: Record<string, number>): TierBoard | null {
  const mine = orderBoards(boards).filter((b) => b.category === category)
  return mine.find((b) => b.id === picked[category]) ?? mine[0] ?? null
}

/** the boards numbered 1… in this order (only the renumbered ones change) */
function renumber(ordered: TierBoard[]): TierBoard[] {
  return ordered.map((b, i) => (b.sort === i + 1 ? b : { ...b, sort: i + 1 }))
}

export function findEntry(boards: TierBoard[], entryId: string): { board: TierBoard; tier: number; index: number } | null {
  for (const board of boards)
    for (let tier = 0; tier < board.tiers.length; tier++) {
      const index = board.tiers[tier]!.findIndex((e) => e.id === entryId)
      if (index >= 0) return { board, tier, index }
    }
  return null
}

/** the units ranked on a board (not those set aside) */
export function boardSize(board: TierBoard): number {
  return board.tiers.slice(0, PENDING).reduce((n, list) => n + list.length, 0)
}

// ── Loading ──────────────────────────────────────────────────────────────

export async function loadTiers(owner: string): Promise<void> {
  set({ owner, status: 'loading', error: null })
  try {
    const rows = await listTierBoards()
    if (get().owner !== owner) return
    const boards = rows.map(fromRow)
    const keep = get().category
    set({
      status: 'ready',
      boards,
      versions: Object.fromEntries(rows.map((r) => [r.id, r.version])),
      dirty: [],
      saveError: null,
      past: [],
      future: [],
      category: categoriesOf(boards).includes(keep) ? keep : TIER_CATEGORIES[0].key,
    })
  } catch (e) {
    if (get().owner === owner) set({ status: 'error', error: message(e) })
  }
}

/** forget the boards (signed out, or another account) */
export function resetTiers(): void {
  if (timer) clearTimeout(timer)
  timer = null
  set(initialState())
}

function saveView(): void {
  const { category, picked } = get()
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify({ category, picked }))
  } catch {
    // private mode: not remembered
  }
}

export function setCategory(category: string): void {
  set({ category })
  saveView()
}

/** show a board (and its category) */
export function pickBoard(id: number): void {
  const board = get().boards.find((b) => b.id === id)
  if (!board) return
  set((s) => ({ category: board.category, picked: { ...s.picked, [board.category]: id } }))
  saveView()
}

// ── Changes (undoable) ───────────────────────────────────────────────────

function union(a: number[], b: number[]): number[] {
  return [...new Set([...a, ...b])]
}

/** boards of `next` that differ from the board with their id in `prev`
 *  (boards only in `next` were just made on the server: nothing to save) */
function changedIds(prev: TierBoard[], next: TierBoard[]): number[] {
  const before = new Map(prev.map((b) => [b.id, b]))
  return next.filter((b) => before.has(b.id) && before.get(b.id) !== b).map((b) => b.id)
}

function commit(next: TierBoard[], extra: Partial<TierState> = {}): void {
  const prev = get().boards
  const changed = changedIds(prev, next)
  if (changed.length === 0) return
  set((s) => ({
    boards: next,
    past: [...s.past, prev].slice(-HISTORY),
    future: [],
    dirty: union(s.dirty, changed),
    ...extra,
  }))
  scheduleSave()
}

function withTier(list: TierEntry[][], tier: number, change: (entries: TierEntry[]) => TierEntry[]): TierEntry[][] {
  return list.map((entries, i) => (i === tier ? change(entries) : entries))
}

/** move an entry to another place (any tier of any board) */
export function moveEntry(entryId: string, to: Spot): void {
  const boards = get().boards
  const from = findEntry(boards, entryId)
  if (!from) return
  const entry = from.board.tiers[from.tier]![from.index]!
  let index = to.index
  if (from.board.id === to.boardId && from.tier === to.tier) {
    if (index > from.index) index -= 1
    if (index === from.index) return
  }
  const next = boards.map((b) => {
    let tiers = b.tiers
    if (b.id === from.board.id) tiers = withTier(tiers, from.tier, (list) => list.filter((e) => e.id !== entryId))
    if (b.id === to.boardId) tiers = withTier(tiers, to.tier, (list) => [...list.slice(0, index), entry, ...list.slice(index)])
    return tiers === b.tiers ? b : { ...b, tiers }
  })
  commit(next)
}

/** put a unit on a board (default options unless chosen) */
export function addEntry(to: Spot, unitId: number, selection: VariantSelection = {}): TierEntry {
  const entry: TierEntry = { id: newId(), unitId, selection }
  commit(
    get().boards.map((b) =>
      b.id === to.boardId
        ? { ...b, tiers: withTier(b.tiers, to.tier, (list) => [...list.slice(0, to.index), entry, ...list.slice(to.index)]) }
        : b,
    ),
  )
  return entry
}

export function removeEntry(entryId: string): void {
  const from = findEntry(get().boards, entryId)
  if (!from) return
  commit(
    get().boards.map((b) =>
      b.id === from.board.id ? { ...b, tiers: withTier(b.tiers, from.tier, (list) => list.filter((e) => e.id !== entryId)) } : b,
    ),
  )
}

export function updateEntry(entryId: string, patch: Partial<Pick<TierEntry, 'selection' | 'note'>>): void {
  const from = findEntry(get().boards, entryId)
  if (!from) return
  const old = from.board.tiers[from.tier]![from.index]!
  const same =
    (patch.note === undefined || (patch.note || undefined) === old.note) &&
    (patch.selection === undefined || JSON.stringify(patch.selection) === JSON.stringify(old.selection))
  if (same) return
  commit(
    get().boards.map((b) =>
      b.id === from.board.id
        ? {
            ...b,
            tiers: withTier(b.tiers, from.tier, (list) =>
              list.map((e) => {
                if (e.id !== entryId) return e
                const next = { ...e, ...patch }
                if (!next.note) delete next.note
                return next
              }),
            ),
          }
        : b,
    ),
  )
}

/** move an entry to the end of another tier (or PENDING) of its board */
export function setEntryTier(entryId: string, tier: number): void {
  const from = findEntry(get().boards, entryId)
  if (!from || from.tier === tier) return
  moveEntry(entryId, { boardId: from.board.id, tier, index: from.board.tiers[tier]!.length })
}

/** move an entry to the end of the same tier of another board */
export function setEntryBoard(entryId: string, boardId: number): void {
  const from = findEntry(get().boards, entryId)
  const to = get().boards.find((b) => b.id === boardId)
  if (!from || !to || from.board.id === boardId) return
  moveEntry(entryId, { boardId, tier: from.tier, index: to.tiers[from.tier]!.length })
}

export function renameBoard(id: number, name: string): void {
  commit(get().boards.map((b) => (b.id === id && b.name !== name ? { ...b, name } : b)))
}

/** move a board up or down among its category's boards */
export function shiftBoard(id: number, delta: -1 | 1): void {
  const ordered = orderBoards(get().boards)
  const i = ordered.findIndex((b) => b.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= ordered.length || ordered[j]!.category !== ordered[i]!.category) return
  ;[ordered[i], ordered[j]] = [ordered[j]!, ordered[i]!]
  commit(renumber(ordered))
}

/** move a board to the end of another category (and go along) */
export function setBoardCategory(id: number, category: string): void {
  const board = get().boards.find((b) => b.id === id)
  if (!board || board.category === category) return
  const ordered = orderBoards(get().boards).filter((b) => b.id !== id)
  const last = ordered.map((b) => b.category).lastIndexOf(category)
  ordered.splice(last >= 0 ? last + 1 : ordered.length, 0, { ...board, category })
  commit(renumber(ordered), { category, picked: { ...get().picked, [category]: id } })
  saveView()
}

/** a board's contents as in `snap`; boards made since then stay as they are,
 *  boards deleted since then stay deleted */
function restore(snap: TierBoard[], current: TierBoard[]): TierBoard[] {
  const now = new Set(current.map((b) => b.id))
  const then = new Set(snap.map((b) => b.id))
  return [...snap.filter((b) => now.has(b.id)), ...current.filter((b) => !then.has(b.id))]
}

export function undo(): void {
  const { past, future, boards, dirty } = get()
  const snap = past[past.length - 1]
  if (!snap) return
  const next = restore(snap, boards)
  set({ past: past.slice(0, -1), future: [...future, boards], boards: next, dirty: union(dirty, changedIds(boards, next)) })
  scheduleSave()
}

export function redo(): void {
  const { past, future, boards, dirty } = get()
  const snap = future[future.length - 1]
  if (!snap) return
  const next = restore(snap, boards)
  set({ future: future.slice(0, -1), past: [...past, boards], boards: next, dirty: union(dirty, changedIds(boards, next)) })
  scheduleSave()
}

// ── Boards made and deleted (on the server at once, not undoable) ───────

export async function addBoard(category: string, name: string): Promise<TierBoard> {
  const ordered = orderBoards(get().boards)
  const last = ordered.map((b) => b.category).lastIndexOf(category)
  const at = last >= 0 ? last + 1 : ordered.length
  const row = await createTierBoard({ category, name, sort: at + 1, tiers: TIER_NAMES.map(() => []), pending: [] })
  const board = fromRow(row)
  set((s) => ({
    boards: [...s.boards, board],
    versions: { ...s.versions, [row.id]: row.version },
    category,
    picked: { ...s.picked, [category]: board.id },
  }))
  saveView()
  // after its category's last board; the boards after it move down a place
  const now = orderBoards(get().boards).filter((b) => b.id !== board.id)
  const end = now.map((b) => b.category).lastIndexOf(category)
  const pos = end >= 0 ? end + 1 : now.length
  commit(renumber([...now.slice(0, pos), board, ...now.slice(pos)]))
  return board
}

export async function removeBoard(id: number): Promise<void> {
  // a save on its way that has this board would fail once it is gone
  await settle()
  await deleteTierBoard(id)
  set((s) => {
    const versions = { ...s.versions }
    delete versions[id]
    return {
      boards: s.boards.filter((b) => b.id !== id),
      versions,
      dirty: s.dirty.filter((d) => d !== id),
      // older states may have its entries in other boards' places
      past: [],
      future: [],
    }
  })
}

// ── Import / Export JSON ─────────────────────────────────────────────────

export interface ParsedTierImport {
  boards: TierBoardInput[]
  entries: number
}

/** Validate and normalize an imported JSON value into TierBoardInput[]. */
export function parseTierImport(raw: unknown): ParsedTierImport {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { boards?: unknown }).boards)
      ? (raw as { boards: unknown[] }).boards
      : null
  if (!list) throw new Error('Expected an array of boards')
  const boards: TierBoardInput[] = []
  let entries = 0
  list.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return
    const b = item as Partial<TierBoardInput>
    const name = typeof b.name === 'string' ? b.name.trim() : ''
    if (!name) return
    const category = canonicalCategory(typeof b.category === 'string' ? b.category : '')
    const sort = typeof b.sort === 'number' && Number.isFinite(b.sort) ? Math.round(b.sort) : idx + 1
    const { lists, count } = readLists(b.tiers, b.pending)
    entries += count
    boards.push({ category, name, sort, tiers: lists.slice(0, PENDING), pending: lists[PENDING]! })
  })
  if (boards.length === 0) throw new Error('No valid boards found')
  return { boards, entries }
}

/** Serialize current boards in display order as TierBoardInput[] JSON. */
export function exportTierBoardsJson(): string {
  const payload: TierBoardInput[] = orderBoards(get().boards).map((b, i) => toInput(b, i + 1))
  return JSON.stringify(payload, null, 2)
}

/**
 * Import boards into the server:
 * - 'merge': update boards matching (category, name) and create new ones; untouched boards remain.
 * - 'replace': create all imported boards first, then remove old boards.
 */
export async function importTierBoards(
  inputs: TierBoardInput[],
  mode: 'merge' | 'replace',
): Promise<{ created: number; updated: number; deleted: number }> {
  await settle()
  const state = get()
  if (mode === 'replace') {
    const oldIds = state.boards.map((b) => b.id)
    const createdRows = await createTierBoards(inputs)
    if (oldIds.length > 0) await deleteTierBoards(oldIds)
    const boards = createdRows.map(fromRow)
    set({
      boards,
      versions: Object.fromEntries(createdRows.map((r) => [r.id, r.version])),
      dirty: [],
      saveError: null,
      past: [],
      future: [],
      category: orderBoards(boards)[0]?.category ?? TIER_CATEGORIES[0].key,
      picked: {},
    })
    saveView()
    return { created: createdRows.length, updated: 0, deleted: oldIds.length }
  }

  const keyOf = (category: string, name: string) => `${category}\0${name}`
  const existingByKey = new Map(state.boards.map((b) => [keyOf(b.category, b.name), b]))
  const toUpdate: (TierBoardInput & { id: number; version: number })[] = []
  const toCreate: TierBoardInput[] = []
  const seenKeys = new Set<string>()
  for (const input of inputs) {
    const k = keyOf(input.category, input.name)
    const hit = !seenKeys.has(k) ? existingByKey.get(k) : undefined
    seenKeys.add(k)
    if (hit) {
      toUpdate.push({ ...input, id: hit.id, version: state.versions[hit.id] ?? 1 })
    } else {
      toCreate.push(input)
    }
  }

  let updatedRows: TierBoardRow[] = []
  if (toUpdate.length > 0) {
    try {
      updatedRows = await saveTierBoards(toUpdate)
    } catch (e) {
      if (e instanceof CloudConflictError) {
        showToast(t(useAppStore.getState().lang, 'tierConflict'), 'error')
        const owner = get().owner
        if (owner) await loadTiers(owner)
      }
      throw e
    }
  }
  const createdRows = toCreate.length > 0 ? await createTierBoards(toCreate) : []

  const updatedMap = new Map(updatedRows.map((r) => [r.id, r]))
  const nextBoards = [
    ...state.boards.map((b) => (updatedMap.has(b.id) ? fromRow(updatedMap.get(b.id)!) : b)),
    ...createdRows.map(fromRow),
  ]
  const nextVersions: Record<number, number> = { ...state.versions }
  for (const r of updatedRows) nextVersions[r.id] = r.version
  for (const r of createdRows) nextVersions[r.id] = r.version
  // show the first board imported
  const first = inputs[0] && nextBoards.find((b) => b.category === inputs[0]!.category && b.name === inputs[0]!.name)
  set({
    boards: nextBoards,
    versions: nextVersions,
    dirty: [],
    saveError: null,
    past: [],
    future: [],
    ...(first ? { category: first.category, picked: { ...state.picked, [first.category]: first.id } } : {}),
  })
  saveView()
  return { created: createdRows.length, updated: updatedRows.length, deleted: 0 }
}

// ── Saving ───────────────────────────────────────────────────────────────

let timer: ReturnType<typeof setTimeout> | null = null

function scheduleSave(delay = SAVE_DELAY): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void flushTiers()
  }, delay)
}

/** save the changed boards now */
export async function flushTiers(): Promise<void> {
  const s = get()
  if (s.saving || s.dirty.length === 0 || s.status !== 'ready') return
  const ids = s.dirty
  const payload = ids.flatMap((id) => {
    const b = s.boards.find((x) => x.id === id)
    return b ? [{ id, version: s.versions[id] ?? 1, ...toInput(b) }] : []
  })
  set({ saving: true, dirty: [], saveError: null })
  try {
    const rows = await saveTierBoards(payload)
    set((st) => ({ saving: false, versions: { ...st.versions, ...Object.fromEntries(rows.map((r) => [r.id, r.version])) } }))
  } catch (e) {
    set({ saving: false })
    if (e instanceof CloudConflictError) {
      // saved elsewhere meanwhile (another tab): show what is on the server
      showToast(t(useAppStore.getState().lang, 'tierConflict'), 'error')
      const owner = get().owner
      if (owner) await loadTiers(owner)
      return
    }
    set((st) => ({ saveError: message(e), dirty: union(st.dirty, ids) }))
    return
  }
  if (get().dirty.length) scheduleSave(0)
}

/** wait for the save on its way, then save what is left */
async function settle(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = null
  while (get().saving) await new Promise((r) => setTimeout(r, 50))
  await flushTiers()
}

/** unsaved changes, or a save on its way */
export function tiersPending(): boolean {
  const s = get()
  return s.dirty.length > 0 || s.saving
}

// closing or reloading the page before the last change is saved asks first
if (typeof window !== 'undefined')
  window.addEventListener('beforeunload', (e) => {
    if (!tiersPending()) return
    e.preventDefault()
    e.returnValue = ''
  })
