// Client for the tier lists (夯拉榜): the `tier_boards` table on the same
// server, which only administrators may read or change (row-level security,
// server/schema.sql). Each row is one board: its category, name, place, the
// units in each of its five tiers and those set aside (待选区).

import type { VariantSelection } from '../data/resolve'
import { CloudConflictError, CloudHttpError, endpoint, headers, request, rpc } from './rest'

/** a unit on a board, in one configuration */
export interface TierEntry {
  /** made in the browser; stays the same when the entry moves */
  id: string
  /** the arsenal unit */
  unitId: number
  /** the options chosen in its modifications (modification id → option id);
   *  modifications left out have their default option */
  selection: VariantSelection
  note?: string
}

export interface TierBoardRow {
  id: number
  category: string
  name: string
  /** place among all boards (smaller first) */
  sort: number
  /** one list per tier, top (夯) first */
  tiers: TierEntry[][]
  /** set aside, not ranked yet (待选区); missing on rows of an older server */
  pending?: TierEntry[]
  /** bumped by a trigger on every save; saves name the one they started from */
  version: number
  updated_at: string
  updated_by: string | null
}

export type TierBoardInput = Pick<TierBoardRow, 'category' | 'name' | 'sort' | 'tiers'> & { pending: TierEntry[] }

const TABLE = 'tier_boards'

export function listTierBoards(): Promise<TierBoardRow[]> {
  return request<TierBoardRow[]>(endpoint(TABLE, '?select=*&order=sort.asc,id.asc'), { headers: headers() }, TABLE)
}

export async function createTierBoard(input: TierBoardInput): Promise<TierBoardRow> {
  const rows = await request<TierBoardRow[]>(
    endpoint(TABLE, ''),
    { method: 'POST', headers: headers({ Prefer: 'return=representation' }), body: JSON.stringify(input) },
    TABLE,
  )
  if (!rows[0]) throw new Error('empty response')
  return rows[0]
}

export async function createTierBoards(inputs: TierBoardInput[]): Promise<TierBoardRow[]> {
  if (inputs.length === 0) return []
  return await request<TierBoardRow[]>(
    endpoint(TABLE, ''),
    { method: 'POST', headers: headers({ Prefer: 'return=representation' }), body: JSON.stringify(inputs) },
    TABLE,
  )
}

export async function deleteTierBoard(id: number): Promise<void> {
  await request<null>(endpoint(TABLE, `?id=eq.${id}`), { method: 'DELETE', headers: headers() }, TABLE)
}

export async function deleteTierBoards(ids: number[]): Promise<void> {
  if (ids.length === 0) return
  await request<null>(endpoint(TABLE, `?id=in.(${ids.join(',')})`), { method: 'DELETE', headers: headers() }, TABLE)
}

/** Save several boards in one go (all or nothing), each only if nobody saved
 *  it since `version`: else CloudConflictError and nothing is saved. */
export async function saveTierBoards(boards: (TierBoardInput & { id: number; version: number })[]): Promise<TierBoardRow[]> {
  try {
    return await rpc<TierBoardRow[]>('save_tier_boards', { boards })
  } catch (e) {
    if (e instanceof CloudHttpError && e.status === 409) throw new CloudConflictError()
    throw e
  }
}
