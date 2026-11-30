// Where cards and specializations live: an account's own space, or a team.
// The server shows each account only its own rows, its teams' rows and (the
// super administrator) everything; the pages pick one space at a time.

import type { Account } from '../auth/auth'
import { isSuper } from '../auth/auth'
import type { Team } from './account'

/** 'mine' = the account's own cards and specializations; a number = a team;
 *  'all' = everything the account can see (the super administrator) */
export type Space = 'mine' | 'all' | number

/** the owner fields every card and specialization row has */
export interface Owned {
  created_by?: string | null
  team_id?: number | null
}

/** whether a row shows in a space */
export function inSpace(row: Owned, space: Space, me: string | null, teams: Team[]): boolean {
  const team = row.team_id ?? null
  if (space === 'all') return true
  if (typeof space === 'number') return team === space
  // mine: the account's own rows, plus ones it made in a team it is no
  // longer in (so they are not lost from sight)
  if (!me || row.created_by !== me) return false
  return team == null || !teams.some((t) => t.id === team && t.member)
}

/** the team new rows in this space go to (null = the account's own space) */
export function spaceTeam(space: Space): number | null {
  return typeof space === 'number' ? space : null
}

/** the teams the account is in, so may put things into */
export function memberTeams(teams: Team[]): Team[] {
  return teams.filter((t) => t.member)
}

/** may delete the row or move it to another space: its maker, the manager
 *  of its team, the super administrator */
export function canManage(row: Owned, account: Account | null, teams: Team[]): boolean {
  if (!account) return false
  if (isSuper(account)) return true
  if (row.created_by && row.created_by === account.username) return true
  const team = row.team_id ?? null
  return team != null && teams.some((t) => t.id === team && t.manages)
}

/** the space a remembered choice stands for, if it is still one this account has */
export function validSpace(space: unknown, account: Account | null, teams: Team[]): Space | null {
  if (space === 'mine') return 'mine'
  if (space === 'all') return isSuper(account) ? 'all' : null
  if (typeof space === 'number' && teams.some((t) => t.id === space && (t.member || isSuper(account)))) return space
  return null
}

const SPACE_KEY = 'ba-forge.space'

/** the space last chosen by this account in this browser */
export function rememberedSpace(username: string): unknown {
  try {
    const all = JSON.parse(localStorage.getItem(SPACE_KEY) ?? '{}') as Record<string, unknown>
    return all[username]
  } catch {
    return undefined
  }
}

export function rememberSpace(username: string, space: Space): void {
  try {
    const all = JSON.parse(localStorage.getItem(SPACE_KEY) ?? '{}') as Record<string, unknown>
    all[username] = space
    localStorage.setItem(SPACE_KEY, JSON.stringify(all))
  } catch {
    // not remembered
  }
}
